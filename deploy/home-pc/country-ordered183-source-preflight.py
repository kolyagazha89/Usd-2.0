#!/usr/bin/env python3
"""Read-only pinned 154→183 country source/history comparison. Never releases SQL."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import stat
import sys
import types

BASE_PATH = Path(__file__).with_name("country-bundle-preflight.py")
BASE_HASH = "3007ee6ac7aa7bbaff255a593e4d567ea20828655881162fae40c5a71dd1757e"
BASE_BYTES = 12840
OLD_SCHEMA = "11320b7b1db9744b85ed3ed44095f38e361533cabf8a18973ae3366f6eb4fda0"
NEW_SCHEMA = "8e7096fea22626fe9c2490c4f1138e7bfaed43ace73d3d572e0a4f00fe2dcc0a"
OLD_COMMIT = "fd55dcd12ff86f65c33d6a2e320f6f05627fffed"
NEW_COMMIT = "2cbcb3ca2e8f61e35cdba46913780f9fec841458"
FULL_ROWS_HASH = "dd2e0f6fba58ca413685ea0a9eb0b07456537d866c25d04c2709e0c7a269b9f6"
FULL_COUNT = 183
START = 154

class Refused(ValueError):
    """Fixed redacted reason, no SQL or private paths."""

def require(condition, reason):
    if not condition:
        raise Refused(reason)

def read_exact_file(path, size, expected):
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as stream:
            before = os.fstat(stream.fileno())
            require(stat.S_ISREG(before.st_mode) and before.st_size == size, "PINNED_SOURCE_FILE_INVALID")
            raw = stream.read(size + 1)
            after = os.fstat(stream.fileno())
        require(len(raw) == size and before.st_size == after.st_size
                and before.st_mtime_ns == after.st_mtime_ns
                and before.st_ctime_ns == after.st_ctime_ns
                and hashlib.sha256(raw).hexdigest() == expected, "PINNED_SOURCE_FILE_INVALID")
        return raw
    except OSError:
        raise Refused("PINNED_SOURCE_FILE_INVALID") from None

def load_base():
    raw = read_exact_file(BASE_PATH, BASE_BYTES, BASE_HASH)
    module = types.ModuleType("country_ordered183_pinned_base")
    module.__file__ = str(BASE_PATH)
    exec(compile(raw, str(BASE_PATH), "exec"), module.__dict__)
    return module

base = load_base()

# The full ordered row digest includes mode and Git blob identity in addition to
# SHA256. The 168 contract is not an ordinary rollback-compatible additive phase.
def exact_candidate(rows, lock):
    require(lock == base.LOCK_SHA256, "MIGRATION_LOCK_CHANGED")
    require(type(rows) is list and len(rows) == FULL_COUNT, "EXACT_183_COUNT_REQUIRED")
    base.valid_prefix(rows[:START])
    require(base.digest(base.canonical(rows)) == FULL_ROWS_HASH, "UNREVIEWED_183_SOURCE_TREE")
    return rows

def classify(old, new, old_lock, new_lock):
    base.valid_prefix(old)
    exact_candidate(new, new_lock)
    require(old_lock == new_lock and new[:START] == old, "SOURCE_PREFIX_CHANGED")
    checkpoint_rows = [
        {"count": i, "migration": new[i - 1][0], "prefix_sha256": base.digest(base.canonical(new[:i])),
         "sql_sha256": new[i - 1][-1], "review_class": "CONTRACT_RETIREMENT" if i == 168 else "COMPLEX_REVIEW_REQUIRED"}
        for i in range(START + 1, FULL_COUNT + 1)
    ]
    return {
        "profile": "country-ordered183-source-only-v1",
        "status": "EXACT_SOURCE_SEQUENCE_ONLY",
        "predecessor_commit_source_reference": OLD_COMMIT,
        "candidate_commit_source_reference": NEW_COMMIT,
        "predecessor_count": START, "candidate_count": FULL_COUNT,
        "predecessor_sha256": base.PREDECESSOR_SHA256, "candidate_sha256": FULL_ROWS_HASH,
        "lock_sha256": new_lock, "source_checkpoints": checkpoint_rows,
        "schema_pair_verified": False, "external_history_shape_consistent": False,
        "source_review_only": True, "live_apply": False, "admit_release": False,
        "automatic_combined_154_to_183_authorized": False, "feature_activation": False,
        "production_history_verified": False, "restored_backup_rehearsed": False,
        "legacy_writer_rollback_verified": False, "deployed_retirement_168_verified": False,
        "actual_runtime_oci_verified": False, "foreign_write_rollback_boundary_closed": False,
    }

def verify_companions(old, new):
    # The existing base checks exact production seed/config and the one known
    # test-only seed delta, but not the schema hashes; bind both ends here.
    require(type(old) is dict and type(new) is dict, "INVALID_COMPANION_MAP")
    require(old.get("schema_sha256") == OLD_SCHEMA and new.get("schema_sha256") == NEW_SCHEMA,
            "UNREVIEWED_SCHEMA_PAIR")
    return base.verify_prisma_companions(old, new)

def source_companions(path):
    # Walk relative directories without symlinks. All files are regular and
    # read with the pinned base's double-stat race detection.
    backend = base.open_dir(path)
    try:
        prisma = base.open_dir("prisma", backend)
        try:
            expected_entries = {"migrations", "schema.prisma", "seed.ts", "test-seed.ts"}
            require(set(os.listdir(prisma)) == expected_entries, "UNREVIEWED_PRISMA_TREE")
            migrations = base.open_dir("migrations", prisma)
            try:
                lock = base.digest(base.read_regular(migrations, "migration_lock.toml"))
            finally:
                os.close(migrations)
            schema = base.digest(base.read_regular(prisma, "schema.prisma"))
            seeds = {name: base.digest(base.read_regular(prisma, name)) for name in ("seed.ts", "test-seed.ts")}
            require(set(os.listdir(prisma)) == expected_entries, "UNREVIEWED_PRISMA_TREE")
        finally:
            os.close(prisma)
        config = base.digest(base.read_regular(backend, "prisma7.config.ts"))
        return {"schema_sha256": schema, "config_sha256": config, "lock_sha256": lock, "seeds": seeds}
    finally:
        os.close(backend)

def verify_normalized_ordered_history(checkpoints, rows, lock):
    """Compare external normalized maps only; do not authenticate them.

    Requires exactly 154 then each of 155–183, including the exact known
    resolved audit row. It is not a production or restore proof.
    """
    exact_candidate(rows, lock)
    require(type(checkpoints) is list and len(checkpoints) == FULL_COUNT - START + 1,
            "EXACT_HISTORY_CHECKPOINTS_REQUIRED")
    previous = None
    for i, checkpoint in enumerate(checkpoints, START):
        require(type(checkpoint) is dict and set(checkpoint) == {"count", "rows"} and
                type(checkpoint["count"]) is int and checkpoint["count"] == i and
                type(checkpoint["rows"]) is dict, "HISTORY_CHECKPOINT_OUT_OF_ORDER")
        hist = checkpoint["rows"]
        expected = {r[0]: r[-1] for r in rows[:i]}
        require(set(hist) == set(expected) | {base.AUDIT_KEY}, "EXACT_HISTORY_SET_MISMATCH")
        audit = hist[base.AUDIT_KEY]
        require(type(audit) is dict and audit == base.AUDIT_ROW
                and audit["finished"] is False and audit["rolledback"] is True,
                "HISTORICAL_AUDIT_RECORD_CHANGED")
        for name, checksum in expected.items():
            r = hist[name]
            require(type(r) is dict and set(r) == set(base.AUDIT_ROW) and r["name"] == name
                    and r["checksum"] == checksum and r["finished"] is True and r["rolledback"] is False
                    and type(r["digest"]) is str and base.SHA.fullmatch(r["digest"]),
                    "HISTORY_CHECKSUM_OR_STATE_MISMATCH")
        require(hist[base.AUDIT_NAME]["digest"] == base.AUDIT_SUCCESS_DIGEST, "HISTORICAL_AUDIT_SUCCESS_CHANGED")
        if previous is not None:
            require(all(hist.get(name) == record for name, record in previous.items()),
                    "PREVIOUS_HISTORY_ROW_CHANGED")
        previous = hist
    return True

def read_history_input(path):
    # Cap untrusted input; reject duplicate JSON object keys and nonfinite numbers.
    def unique(pairs):
        out = {}
        for key, value in pairs:
            require(key not in out, "DUPLICATE_HISTORY_FIELD")
            out[key] = value
        return out
    def invalid(_):
        raise Refused("INVALID_HISTORY_JSON")
    limit = 8 * 1024 * 1024
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as stream:
        m = os.fstat(stream.fileno())
        require(stat.S_ISREG(m.st_mode) and 0 < m.st_size <= limit, "HISTORY_INPUT_INVALID")
        raw = stream.read(limit + 1)
        n = os.fstat(stream.fileno())
        require(len(raw) == m.st_size == n.st_size and m.st_mtime_ns == n.st_mtime_ns
                and m.st_ctime_ns == n.st_ctime_ns, "HISTORY_INPUT_CHANGED")
    return json.loads(raw, object_pairs_hook=unique, parse_constant=invalid)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("predecessor_backend", type=Path)
    parser.add_argument("candidate_backend", type=Path)
    parser.add_argument("--normalized-history", type=Path)
    args = parser.parse_args()
    try:
        old, ol = base.filesystem_snapshot(args.predecessor_backend / "prisma/migrations")
        new, nl = base.filesystem_snapshot(args.candidate_backend / "prisma/migrations")
        report = classify(old, new, ol, nl)
        verify_companions(source_companions(args.predecessor_backend), source_companions(args.candidate_backend))
        report["schema_pair_verified"] = True
        report["source"] = "LOCAL_FILES_ONLY_NOT_IMMUTABLE_GIT_OR_HOST_EVIDENCE"
        if args.normalized_history:
            verify_normalized_ordered_history(read_history_input(args.normalized_history), new, nl)
            report["external_history_shape_consistent"] = True
        print(json.dumps(report, indent=2))
    except (ValueError, OSError, TypeError, KeyError, RecursionError):
        print("COUNTRY_ORDERED183_SOURCE_REVIEW_REFUSED", file=sys.stderr)
        return 1
    return 0

if __name__ == "__main__":
    sys.exit(main())
