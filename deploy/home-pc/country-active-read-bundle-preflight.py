#!/usr/bin/env python3
"""Separate exact 164-migration active-read schema source review. No release authority."""
import argparse
import hashlib
import json
import os
import stat
from pathlib import Path
import sys
import types

# The existing nine-file verifier is deliberately NOT changed. Read its exact
# reviewed bytes once to reuse only the existing offline Git/tree/history checks.
BASE_REVIEW_SHA256 = "3007ee6ac7aa7bbaff255a593e4d567ea20828655881162fae40c5a71dd1757e"
BASE_PATH = Path(__file__).with_name("country-bundle-preflight.py")


def load_base():
    try:
        fd = os.open(BASE_PATH, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as stream:
            meta = os.fstat(stream.fileno())
            if not stat.S_ISREG(meta.st_mode) or meta.st_size != 12840:
                raise ValueError
            raw = stream.read(12841)
        if hashlib.sha256(raw).hexdigest() != BASE_REVIEW_SHA256:
            raise ValueError
    except (OSError, ValueError):
        raise ValueError("UNTRUSTED_NINE_FILE_REVIEW_SOURCE") from None
    module = types.ModuleType("country_nine_review")
    module.__file__ = str(BASE_PATH)
    exec(compile(raw, str(BASE_PATH), "exec"), module.__dict__)
    return module


try:
    base = load_base()
except ValueError:
    if __name__ == "__main__":
        print("COUNTRY_ACTIVE_READ_SOURCE_REVIEW_REFUSED", file=sys.stderr)
        sys.exit(1)
    raise
# Final immutable SQL pin is supplied only once the migration author confirms
# native proof. The separate 10-file profile still grants no SQL admission.
ACTIVE_PIN = (
    "20261231102000_regional_staff_active_read_authority",
    "100644",
    "03f214271f874b1bb332f1c3607234ad021fcad1",
    "49f343b204a099dd14f9b2f761a36fc85a8697d17d32edcb66ee925ed68650db",
)
ACTIVE_SUFFIX = base.PINS + (ACTIVE_PIN,)
FULL_COUNT = base.PREDECESSOR_COUNT + len(ACTIVE_SUFFIX)
NINE_COUNT = FULL_COUNT - 1
Refused = base.Refused
require = base.require
filesystem_snapshot = base.filesystem_snapshot
git_snapshot = base.git_snapshot


def nine_prefix(rows, lock):
    require(len(rows) == NINE_COUNT, "INVALID_NINE_FILE_PREDECESSOR_COUNT")
    base.classify(rows[:base.PREDECESSOR_COUNT], rows, lock, lock)


def classify(old_rows, new_rows, lock_before, lock_after, *, after_nine=False):
    """No implicit predecessor selection. Default requires full 154→164;
    explicit after_nine requires exact independently reviewed 163→164."""
    require(type(after_nine) is bool, "INVALID_PREDECESSOR_MODE")
    require(lock_before == lock_after == base.LOCK_SHA256, "MIGRATION_LOCK_CHANGED")
    if after_nine:
        nine_prefix(old_rows, lock_before)
        require(new_rows[:NINE_COUNT] == old_rows, "NINE_FILE_PREDECESSOR_CHANGED")
        require(tuple(new_rows[NINE_COUNT:]) == (ACTIVE_PIN,), "UNREVIEWED_ACTIVE_READ_SUFFIX")
        additions = (ACTIVE_PIN,)
    else:
        base.valid_prefix(old_rows)
        require(new_rows[:base.PREDECESSOR_COUNT] == old_rows, "HISTORY_CHANGED")
        # Require the full fixed 10-file suffix; never admit nine or an 11th file.
        require(tuple(new_rows[base.PREDECESSOR_COUNT:]) == ACTIVE_SUFFIX, "UNREVIEWED_ACTIVE_READ_SUFFIX")
        base.classify(old_rows, new_rows[:NINE_COUNT], lock_before, lock_after)
        additions = ACTIVE_SUFFIX
    require(len(new_rows) == FULL_COUNT, "UNEXPECTED_FULL_CANDIDATE_COUNT")
    report = {
        "profile": "country-active-read-bundle-source-review-v1",
        "status": "EXACT_TEN_FILE_COUNTRY_BUNDLE_SOURCE_ONLY",
        "predecessor_mode": "EXACT_NINE_SOURCE_PREDECESSOR" if after_nine else "EXACT_ORIGINAL_154",
        "predecessor_count": len(old_rows), "candidate_count": FULL_COUNT,
        "predecessor_sha256": base.digest(base.canonical(old_rows)),
        "historical_sha256": base.PREDECESSOR_SHA256,
        "lock_sha256": base.LOCK_SHA256,
        "nine_profile_sha256": BASE_REVIEW_SHA256,
        "added": [dict(zip(("name", "git_mode", "git_blob", "sha256"), item)) for item in additions],
        "active_read_schema": {"name": ACTIVE_PIN[0], "status": "PINNED_SCHEMA_ONLY_SEPARATE_RELEASE_REQUIRED"},
        "live_apply": False, "admit_release": False, "feature_activation": False,
        "production_history_verified": False, "restored_backup_rehearsed": False,
        "legacy_writer_rollback_verified": False,
    }
    return report


def verify_prisma_companions(old, new, *, after_nine=False):
    if not after_nine:
        return base.verify_prisma_companions(old, new)
    for snap in (old, new):
        require(snap["config_sha256"] == base.CONFIG_SHA256 and snap["lock_sha256"] == base.LOCK_SHA256
                and snap["seeds"] == {"seed.ts": base.SEED_SHA256, "test-seed.ts": base.TEST_SEED_AFTER}
                and isinstance(snap["schema_sha256"], str) and base.SHA.fullmatch(snap["schema_sha256"]),
                "UNREVIEWED_PRISMA_COMPANIONS")
    require(old["schema_sha256"] != new["schema_sha256"], "SCHEMA_TRANSITION_MISSING")
    return {"old_schema_sha256": old["schema_sha256"], "new_schema_sha256": new["schema_sha256"],
            "production_seed_unchanged": True, "test_seed_unchanged": True, "config_unchanged": True}


def verify_normalized_history(before, after, prior_rows, *, after_nine=False):
    """Only supplementary exact-set checks of independently authenticated
    history() output from the existing isolated restored-backup rehearsal."""
    require(type(before) is dict and type(after) is dict, "INVALID_PRISMA_HISTORY_MAP")
    active = ACTIVE_PIN[0]
    require(active not in before and set(after) == set(before) | (
        {active} if after_nine else {item[0] for item in ACTIVE_SUFFIX}), "EXACT_ACTIVE_HISTORY_SET_MISMATCH")
    added = after.get(active)
    require(type(added) is dict and set(added) == set(base.AUDIT_ROW) and added["name"] == active
            and added["checksum"] == ACTIVE_PIN[-1] and added["finished"] is True and added["rolledback"] is False
            and isinstance(added["digest"], str) and base.SHA.fullmatch(added["digest"]), "ACTIVE_HISTORY_CHECKSUM_OR_STATE_MISMATCH")
    if after_nine:
        nine_prefix(prior_rows, base.LOCK_SHA256)
        prior_original = prior_rows[:base.PREDECESSOR_COUNT]
        original_names = {item[0] for item in prior_original} | {base.AUDIT_KEY}
        require(original_names <= set(before), "EXACT_ORIGINAL_HISTORY_MISSING")
        base.verify_normalized_history({name: before[name] for name in original_names}, before, prior_original)
        require(all(after.get(name) == value for name, value in before.items()), "NINE_FILE_HISTORICAL_ROW_CHANGED")
    else:
        base.verify_normalized_history(before, {k: v for k, v in after.items() if k != active}, prior_rows)
    return True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("predecessor_migrations", type=Path)
    parser.add_argument("candidate_migrations", type=Path)
    parser.add_argument("--after-nine", action="store_true", help="Explicit 163→164 source review only")
    args = parser.parse_args()
    try:
        old, old_lock = filesystem_snapshot(args.predecessor_migrations)
        new, new_lock = filesystem_snapshot(args.candidate_migrations)
        report = classify(old, new, old_lock, new_lock, after_nine=args.after_nine)
        report["source"] = "LOCAL_FILES_ONLY_NOT_IMMUTABLE_GIT_EVIDENCE"
        print(json.dumps(report, indent=2))
    except (Refused, OSError):
        print("COUNTRY_ACTIVE_READ_SOURCE_REVIEW_REFUSED", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
