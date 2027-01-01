#!/usr/bin/env python3
"""Read-only exact 183→184 country migration append. No SQL or release authority."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import stat
import sys
import types

ORDERED183_PATH = Path(__file__).with_name("country-ordered183-source-preflight.py")
ORDERED183_SHA256 = "d064bbd8e1889deb6ef08f940974f744d5a7a21bb2fb95d7499a55e7db24d559"
ORDERED183_BYTES = 9781
PREDECESSOR_COUNT = 183
CANDIDATE_COUNT = 184
PREDECESSOR_ROWS_SHA256 = "dd2e0f6fba58ca413685ea0a9eb0b07456537d866c25d04c2709e0c7a269b9f6"
CANDIDATE_ROWS_SHA256 = "e6735b126f2fc44b2b78ff1bb6b57d9e7f0807956a808c1dca919c1345066541"
APPEND = ("20270101004000_country_sanction_title_retention", "100644",
          "af320be9a042ecc4b2c58ea2d720df4ef4492c33",
          "7a3944a5261709ca3b9d98c36c49897780507362c87977e6c17fb89bc333c3e5")
SCHEMA = "8e7096fea22626fe9c2490c4f1138e7bfaed43ace73d3d572e0a4f00fe2dcc0a"


class Refused(ValueError):
    """Fixed redacted reason, no SQL or private paths."""


def require(condition, reason):
    if not condition:
        raise Refused(reason)


def load_ordered183():
    # Validate immutable bytes before loading the pinned *source-only* helper.
    # It independently validates its own pinned base parser bytes.
    fd = os.open(ORDERED183_PATH, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as stream:
        before = os.fstat(stream.fileno())
        require(stat.S_ISREG(before.st_mode) and before.st_size == ORDERED183_BYTES,
                "PINNED_ORDERED183_SOURCE_INVALID")
        raw = stream.read(ORDERED183_BYTES + 1)
        after = os.fstat(stream.fileno())
    require(len(raw) == before.st_size == after.st_size
            and before.st_mtime_ns == after.st_mtime_ns
            and before.st_ctime_ns == after.st_ctime_ns
            and hashlib.sha256(raw).hexdigest() == ORDERED183_SHA256,
            "PINNED_ORDERED183_SOURCE_INVALID")
    module = types.ModuleType("country_ordered184_pinned_predecessor")
    module.__file__ = str(ORDERED183_PATH)
    exec(compile(raw, str(ORDERED183_PATH), "exec"), module.__dict__)
    require(module.FULL_COUNT == PREDECESSOR_COUNT
            and module.FULL_ROWS_HASH == PREDECESSOR_ROWS_SHA256
            and module.NEW_SCHEMA == SCHEMA, "PINNED_ORDERED183_CONTRACT_INVALID")
    return module


try:
    ordered183 = load_ordered183()
except (ValueError, OSError, TypeError, KeyError, AttributeError, RecursionError):
    if __name__ == "__main__":
        print("COUNTRY_ORDERED184_SOURCE_REVIEW_REFUSED", file=sys.stderr)
        sys.exit(1)
    raise
base = ordered183.base


def exact_candidate(rows, lock):
    require(lock == base.LOCK_SHA256, "MIGRATION_LOCK_CHANGED")
    require(type(rows) is list and len(rows) == CANDIDATE_COUNT, "EXACT_184_COUNT_REQUIRED")
    ordered183.exact_candidate(rows[:PREDECESSOR_COUNT], lock)
    require(rows[-1] == APPEND
            and base.digest(base.canonical(rows)) == CANDIDATE_ROWS_SHA256,
            "UNREVIEWED_184_SOURCE_APPEND")
    return rows


def classify(old, new, old_lock, new_lock):
    ordered183.exact_candidate(old, old_lock)
    exact_candidate(new, new_lock)
    require(old_lock == new_lock and new[:PREDECESSOR_COUNT] == old,
            "SOURCE_PREFIX_CHANGED")
    return {
        "profile": "country-ordered184-source-only-v1",
        "status": "EXACT_SOURCE_APPEND_ONLY",
        "predecessor_count": PREDECESSOR_COUNT,
        "candidate_count": CANDIDATE_COUNT,
        "predecessor_sha256": PREDECESSOR_ROWS_SHA256,
        "candidate_sha256": CANDIDATE_ROWS_SHA256,
        "lock_sha256": new_lock,
        "source_checkpoints": [
            {"count": CANDIDATE_COUNT, "migration": APPEND[0],
             "prefix_sha256": CANDIDATE_ROWS_SHA256,
             "git_mode": APPEND[1], "git_blob": APPEND[2],
             "sql_sha256": APPEND[3], "review_class": "COMPLEX_REVIEW_REQUIRED"}
        ],
        "schema_pair_verified": False, "external_history_shape_consistent": False,
        "source_review_only": True, "live_apply": False, "admit_release": False,
        "automatic_combined_154_to_184_authorized": False,
        "automatic_183_to_184_authorized": False, "feature_activation": False,
        "production_history_verified": False, "restored_backup_rehearsed": False,
        "legacy_writer_rollback_verified": False, "deployed_retirement_168_verified": False,
        "actual_runtime_oci_verified": False, "foreign_write_rollback_boundary_closed": False,
    }


def verify_companions(old, new):
    # The 183→184 migration is SQL functions/triggers only. Every Prisma
    # companion must stay at the exact reviewed 183 side (test seed included).
    expected = {"schema_sha256": SCHEMA, "config_sha256": base.CONFIG_SHA256,
                "lock_sha256": base.LOCK_SHA256,
                "seeds": {"seed.ts": base.SEED_SHA256,
                          "test-seed.ts": base.TEST_SEED_AFTER}}
    require(type(old) is dict and type(new) is dict
            and type(old.get("seeds")) is dict and type(new.get("seeds")) is dict
            and old == expected and new == expected, "UNREVIEWED_PRISMA_COMPANIONS")
    return True


def verify_normalized_ordered_history(checkpoints, rows, lock):
    """Shape-only comparison of untrusted 154→184 checkpoints, not attestation."""
    exact_candidate(rows, lock)
    require(type(checkpoints) is list
            and len(checkpoints) == CANDIDATE_COUNT - ordered183.START + 1,
            "EXACT_HISTORY_CHECKPOINTS_REQUIRED")
    ordered183.verify_normalized_ordered_history(
        checkpoints[:-1], rows[:PREDECESSOR_COUNT], lock)
    previous = checkpoints[-2]["rows"]
    last = checkpoints[-1]
    require(type(last) is dict and set(last) == {"count", "rows"}
            and type(last["count"]) is int and last["count"] == CANDIDATE_COUNT
            and type(last["rows"]) is dict, "HISTORY_CHECKPOINT_OUT_OF_ORDER")
    hist = last["rows"]
    expected = {r[0]: r[-1] for r in rows}
    require(set(hist) == set(expected) | {base.AUDIT_KEY}, "EXACT_HISTORY_SET_MISMATCH")
    audit = hist[base.AUDIT_KEY]
    # Dict equality alone would accept 0/1 as booleans. Revalidate exact types
    # at the newly introduced endpoint, not only in the inherited prefix.
    require(type(audit) is dict and audit == base.AUDIT_ROW
            and audit["finished"] is False and audit["rolledback"] is True,
            "HISTORICAL_AUDIT_RECORD_CHANGED")
    for name, checksum in expected.items():
        r = hist[name]
        require(type(r) is dict and set(r) == set(base.AUDIT_ROW) and r["name"] == name
                and r["checksum"] == checksum and r["finished"] is True
                and r["rolledback"] is False and type(r["digest"]) is str
                and base.SHA.fullmatch(r["digest"]), "HISTORY_CHECKSUM_OR_STATE_MISMATCH")
    require(hist[base.AUDIT_NAME]["digest"] == base.AUDIT_SUCCESS_DIGEST,
            "HISTORICAL_AUDIT_SUCCESS_CHANGED")
    require(all(hist.get(name) == record for name, record in previous.items()),
            "PREVIOUS_HISTORY_ROW_CHANGED")
    return True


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
        verify_companions(ordered183.source_companions(args.predecessor_backend),
                          ordered183.source_companions(args.candidate_backend))
        report["schema_pair_verified"] = True
        report["source"] = "LOCAL_FILES_ONLY_NOT_IMMUTABLE_GIT_OR_HOST_EVIDENCE"
        if args.normalized_history:
            verify_normalized_ordered_history(ordered183.read_history_input(args.normalized_history), new, nl)
            report["external_history_shape_consistent"] = True
        print(json.dumps(report, indent=2))
    except (ValueError, OSError, TypeError, KeyError, RecursionError):
        print("COUNTRY_ORDERED184_SOURCE_REVIEW_REFUSED", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
