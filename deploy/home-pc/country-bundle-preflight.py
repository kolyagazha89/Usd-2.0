#!/usr/bin/env python3
"""Offline, exact country SQL source review. No database or release authority."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys

NAME = re.compile(r"[0-9]{14}_[a-z0-9_]+")
SHA = re.compile(r"[0-9a-f]{64}")
PREDECESSOR_COUNT = 154
PREDECESSOR_LAST = "20261228143000_wiki_forum"
# Exact already-reviewed historical exception; the existing history() helper
# independently validates this row, its successful pair and the frozen prefix.
AUDIT_NAME = "20261005160000_site_settings"
AUDIT_KEY = "!audit:" + AUDIT_NAME
AUDIT_ROW = {"name": AUDIT_NAME,
             "checksum": "00370ce9950831fe3f0a217f3a9bf706d490f0c4954550b3bf14c6040bf0444c",
             "finished": False, "rolledback": True,
             "digest": "cb26c103644ab2a50889a55af67675dd17429532568d215aebdca3421022b2c5"}
AUDIT_SUCCESS_DIGEST = "dd25596bc867bdfbe9339de658dba1088b12ad33c6e66f6329e3a43fe30129d0"
# SHA256 of canonical ordered [name, git mode, Git blob SHA1, byte SHA256] rows.
PREDECESSOR_SHA256 = "2f7e959e71fb42ffe87b7688b454c15d085feb0e37c8c6f1940c44fb4850b88e"
LOCK_SHA256 = "99836963713b4f5b269ad49af0ed3d7b0b2e336115c2f92dc9ac683d139d0900"
LEDGER_NAME = "20261231101000_regional_staff_activation_ledger_hold"
PINS = (
    ("20261230130000_country_competition_series_foundation", "100644", "1ba70b6c631e3dca27e243b2fcab770b8ad85e2d", "8898b328447db52a46fe946d487638641fdb2e8ba60f2d6877581b68f0120b8f"),
    ("20261230133000_record_series_provenance_expand", "100644", "47187c76bfbeaad0ae17103a3c17a06ebf44548e", "16c1d0ce5c103dda654a4a3dda399d65c903b6d09cdfafed8ea7ff6e7bd228ad"),
    ("20261230140000_sport_authority_grants_expand", "100644", "752ba96d5a49481e78af850b84bf082aa74646da", "0d14fc021e66819176905508012cd33226ac5bb57fb744c239f2c39720ac8997"),
    ("20261230143000_season_effective_series_year_expand", "100644", "28e61957cb2416e54464566ecee3f3eac0ae8f09", "e8bc361f071f64f41ae5793f790b2a99795334ef6d8ef7b05a90878e2dbe4983"),
    ("20261230150000_entry_fee_tariff_expand", "100644", "b3bad01d479292c26d82fa2c5fc5495f01a2d21d", "b9135e5927e29a32d9da129caa878d5fb5b092898ce2f6b6fd3e9e891cbb1159"),
    ("20261230151000_entry_fee_tariff_operation_expand", "100644", "0da7605c5c6ea7918c2d974a57dbb644313f8c4b", "e784bc83e9e8f824b199363feeeb03b8a4bf2edb886264eeb387292f96b30e61"),
    ("20261230161000_entry_fee_assessment_and_receipts_expand", "100644", "7f756dbfd8f20c9e7faf178b02223f7704970b48", "2e242c12ccd9dea2d66c911e3113e305d6ed557ae963cf14fc93d3e3156e36f1"),
    ("20261231100000_regional_staff_assignment_draft", "100644", "a0cc52af1c388423f58bfde809c561af60d11bff", "b0fa442c34862aa5a0bfb84fc6c73afae65918b59e18eb814b65bf9772c6c059"),
    (LEDGER_NAME, "100644", "e4f728f19290781f1b9599c734115bffef69a5f6", "446ac9b2778e7b4c5a834ae9db76009dc0bfe8fbcc3419114ac5b63e4757173c"),
)
# Existing generic complex planner intentionally rejects any seed/config change.
# This exact source transition only identifies the known test fixture delta;
# an independent reviewer must still establish non-production reachability.
CONFIG_SHA256 = "0b1f514d44e776296ba4a1d1fdb02752656486ff335497652f40f49e66392f8f"
SEED_SHA256 = "86f1f87ec73ea03caf0cd51e8c164f342d7540434ec29e414739d13930bbade5"
TEST_SEED_BEFORE = "4d0eabe932a152a5c4a8e69335311e43bc6edf3109cce64fc002036d6250a139"
TEST_SEED_AFTER = "12f81cd8fdfcde4f87332bdb2d229c895031fc77cebcf9c6675032d3ea18fb51"
MAX_FILE = 2 * 1024 * 1024
MAX_TOTAL = 32 * 1024 * 1024


class Refused(ValueError):
    """Fixed, redacted failure reason."""


def require(condition, reason):
    if not condition:
        raise Refused(reason)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def canonical(rows):
    return json.dumps(rows, separators=(",", ":"), ensure_ascii=True).encode("ascii")


def row(name, mode, data, blob=None):
    computed_blob = hashlib.sha1(f"blob {len(data)}\0".encode("ascii") + data).hexdigest()
    require(blob is None or computed_blob == blob, "GIT_BLOB_IDENTITY_MISMATCH")
    return (name, mode, computed_blob, digest(data))


def valid_prefix(rows):
    require(len(rows) == PREDECESSOR_COUNT and rows[-1][0] == PREDECESSOR_LAST
            and digest(canonical(rows)) == PREDECESSOR_SHA256, "UNRECOGNIZED_HISTORICAL_PREFIX")


def classify(old_rows, new_rows, lock_before, lock_after, *, eight_source_only=False):
    """Fixed pins, no caller-supplied policy; no SQL is executed."""
    require(lock_before == lock_after == LOCK_SHA256, "MIGRATION_LOCK_CHANGED")
    valid_prefix(old_rows)
    require(new_rows[:PREDECESSOR_COUNT] == old_rows, "OLD_SQL_MODE_OR_BLOB_CHANGED")
    added = tuple(new_rows[PREDECESSOR_COUNT:])
    expected = PINS[:-1] if eight_source_only else PINS
    require(added == expected, "UNREVIEWED_SUFFIX_OR_LEDGER_MISSING")
    return {
        "profile": "country-bundle-source-review-v2",
        "status": "EIGHT_SQL_FILES_MATCH_SOURCE_ONLY" if eight_source_only else "NINE_SQL_FILES_MATCH_SOURCE_PINS",
        "historical_count": PREDECESSOR_COUNT,
        "historical_sha256": PREDECESSOR_SHA256,
        "lock_sha256": LOCK_SHA256,
        "added": [dict(zip(("name", "git_mode", "git_blob", "sha256"), item)) for item in added],
        "ledger": {"name": LEDGER_NAME,
                   "status": "MISSING_EIGHT_SOURCE_ONLY" if eight_source_only else "EXACT_PIN_REVIEW_AND_RELEASE_REQUIRED"},
        "live_apply": False, "admit_release": False, "feature_activation": False,
        "production_history_verified": False, "restored_backup_rehearsed": False,
    }


def open_dir(path, parent_fd=None):
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent_fd)
    return fd


def read_regular(parent_fd, name):
    fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=parent_fd)
    try:
        before = os.fstat(fd)
        require(stat.S_ISREG(before.st_mode) and before.st_mode & 0o7777 == 0o644,
                "NONREGULAR_OR_CHANGED_SQL_MODE")
        require(0 < before.st_size <= MAX_FILE, "UNEXPECTED_FILE_SIZE")
        with os.fdopen(os.dup(fd), "rb") as stream:
            data = stream.read(MAX_FILE + 1)
        after = os.fstat(fd)
        require(len(data) == before.st_size == after.st_size
                and before.st_mtime_ns == after.st_mtime_ns and before.st_ctime_ns == after.st_ctime_ns,
                "SOURCE_FILE_CHANGED_DURING_READ")
        return data
    finally:
        os.close(fd)


def filesystem_snapshot(path):
    """For local tests/source exports only; never immutable Git/host evidence."""
    root = open_dir(path)
    try:
        names = sorted(os.listdir(root))
        require("migration_lock.toml" in names and len(names) <= 1000, "UNEXPECTED_MIGRATION_TREE")
        lock = digest(read_regular(root, "migration_lock.toml"))
        rows = []
        total = 0
        for name in names:
            if name == "migration_lock.toml":
                continue
            require(NAME.fullmatch(name), "UNEXPECTED_MIGRATION_TREE_ENTRY")
            folder = open_dir(name, root)
            try:
                require(os.listdir(folder) == ["migration.sql"], "UNEXPECTED_MIGRATION_DIRECTORY_CONTENTS")
                data = read_regular(folder, "migration.sql")
            finally:
                os.close(folder)
            total += len(data)
            require(total <= MAX_TOTAL, "MIGRATION_SOURCE_TOO_LARGE")
            rows.append(row(name, "100644", data))
        require(sorted(os.listdir(root)) == names, "MIGRATION_TREE_CHANGED_DURING_READ")
        return rows, lock
    finally:
        os.close(root)


def git_snapshot(objects, commit, tree):
    """Existing independently reviewed read-only GitObjects reader; no checkout, lazy fetch or SQL."""
    require(objects.commit_tree(commit) == tree, "GIT_COMMIT_TREE_MISMATCH")
    root = objects.entries(tree)
    backend = objects.entries(objects.select(root, "backend", "40000"))
    prisma = objects.entries(objects.select(backend, "prisma", "40000"))
    dirs = objects.entries(objects.select(prisma, "migrations", "40000"))
    require("migration_lock.toml" in dirs and len(dirs) <= 1000, "UNEXPECTED_MIGRATION_TREE")
    lock = digest(objects.object(objects.select(dirs, "migration_lock.toml", "100644"), "blob"))
    rows = []
    total = 0
    for name in sorted(set(dirs) - {"migration_lock.toml"}):
        require(NAME.fullmatch(name), "UNEXPECTED_MIGRATION_TREE_ENTRY")
        folder = objects.entries(objects.select(dirs, name, "40000"))
        require(set(folder) == {"migration.sql"}, "UNEXPECTED_MIGRATION_DIRECTORY_CONTENTS")
        blob = objects.select(folder, "migration.sql", "100644")
        data = objects.object(blob, "blob", MAX_FILE)
        total += len(data)
        require(0 < len(data) and total <= MAX_TOTAL, "MIGRATION_SOURCE_TOO_LARGE")
        rows.append(row(name, "100644", data, blob))
    return rows, lock


def verify_prisma_companions(old, new):
    """For exact GitObjects.snapshot_commit() reports (not filesystem authority)."""
    for snap in (old, new):
        require(snap["config_sha256"] == CONFIG_SHA256 and snap["lock_sha256"] == LOCK_SHA256
                and set(snap["seeds"]) == {"seed.ts", "test-seed.ts"}
                and snap["seeds"]["seed.ts"] == SEED_SHA256, "UNREVIEWED_PRISMA_CONFIG_OR_PRODUCTION_SEED")
        require(isinstance(snap["schema_sha256"], str) and SHA.fullmatch(snap["schema_sha256"]),
                "INVALID_PRISMA_SCHEMA_IDENTITY")
    require(old["seeds"]["test-seed.ts"] == TEST_SEED_BEFORE and
            new["seeds"]["test-seed.ts"] == TEST_SEED_AFTER, "UNREVIEWED_TEST_SEED_TRANSITION")
    require(old["schema_sha256"] != new["schema_sha256"], "SCHEMA_TRANSITION_MISSING")
    return {"old_schema_sha256": old["schema_sha256"], "new_schema_sha256": new["schema_sha256"],
            "test_seed": "EXACT_KNOWN_DELTA_INDEPENDENT_NON_PRODUCTION_REVIEW_REQUIRED",
            "production_seed_unchanged": True, "config_unchanged": True}


def verify_normalized_history(before, after, prior_rows):
    """Consume only previously authenticated/fingerprint-checked history maps.

    The existing rehearse-schema-data-check.history() validates the special
    rolled-back audit pair and frozen prefix. This adds exact bundle checks;
    it deliberately doesn't fetch history or attest its provenance.
    """
    valid_prefix(prior_rows)
    prior = {item[0]: item[-1] for item in prior_rows}
    pinned = {item[0]: item[-1] for item in PINS}
    require(type(before) is dict and type(after) is dict, "INVALID_PRISMA_HISTORY_MAP")
    audit = {AUDIT_KEY}
    require(before.get(AUDIT_KEY) == AUDIT_ROW, "EXACT_HISTORICAL_AUDIT_RECORD_MISSING")
    require(set(before) == set(prior) | audit and set(after) == set(prior) | audit | set(pinned),
            "EXACT_PRISMA_HISTORY_SET_MISMATCH")
    for name, checksum in prior.items():
        r = before[name]
        require(type(r) is dict and set(r) == set(AUDIT_ROW) and r["name"] == name
                and r["checksum"] == checksum and r["finished"] is True and r["rolledback"] is False
                and isinstance(r["digest"], str) and SHA.fullmatch(r["digest"]),
                "PRISMA_PREDECESSOR_CHECKSUM_OR_STATE_MISMATCH")
    require(before[AUDIT_NAME]["digest"] == AUDIT_SUCCESS_DIGEST, "EXACT_AUDIT_SUCCESS_ROW_CHANGED")
    require(all(after[name] == value for name, value in before.items()), "PRISMA_HISTORICAL_ROW_CHANGED")
    for name, checksum in pinned.items():
        r = after[name]
        require(type(r) is dict and set(r) == set(AUDIT_ROW) and r["name"] == name
                and r["checksum"] == checksum and r["finished"] is True and r["rolledback"] is False
                and isinstance(r["digest"], str) and SHA.fullmatch(r["digest"]),
                "PRISMA_NEW_MIGRATION_CHECKSUM_OR_STATE_MISMATCH")
    return True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("predecessor_migrations", type=Path)
    parser.add_argument("candidate_migrations", type=Path)
    parser.add_argument("--eight-source-only", action="store_true", help="Review the earlier eight-file source snapshot only (not the full candidate)")
    args = parser.parse_args()
    try:
        old, old_lock = filesystem_snapshot(args.predecessor_migrations)
        new, new_lock = filesystem_snapshot(args.candidate_migrations)
        report = classify(old, new, old_lock, new_lock, eight_source_only=args.eight_source_only)
        report["source"] = "LOCAL_FILES_ONLY_NOT_IMMUTABLE_GIT_EVIDENCE"
        print(json.dumps(report, indent=2))
    except (Refused, OSError):
        # OSError can contain private paths. Do not echo it.
        print("COUNTRY_SOURCE_REVIEW_REFUSED", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
