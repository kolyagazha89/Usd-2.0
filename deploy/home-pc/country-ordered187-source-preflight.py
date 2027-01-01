#!/usr/bin/env python3
"""Read-only exact ordered 184→187 source append. No SQL or release authority."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import stat
import sys
import types

ORDERED184_PATH = Path(__file__).with_name("country-ordered184-source-preflight.py")
ORDERED184_SHA256 = "2fd81c283d78a6428a87fad1175da35b37e7df7c29cb3f935a25d84f5f12ce4b"
ORDERED184_BYTES = 8386
PREDECESSOR_COUNT = 184
CANDIDATE_COUNT = 187
PREDECESSOR_ROWS_SHA256 = "e6735b126f2fc44b2b78ff1bb6b57d9e7f0807956a808c1dca919c1345066541"
CANDIDATE_ROWS_SHA256 = "eb191d3c81a5d29f1f88b33d9d7d46c43c9703c25bcd5552e6a1b0e66200023d"
NATIVE_INVENTORY_SHA256 = "737f272cc400af3e44ba655bdfab3bc7d6b7e55f7d93ef5b2281efe7f66a1303"
APPENDS = (
    ("20270101005000_country_official_correction_revision", "100644",
     "284d70fb7bf0f756d5def16636630a879011d926",
     "4a77b4959d107b7575637ea3d8547140834ad2bf738bfbe15c352bb036c2ca8c"),
    ("20270101006000_country_title_provenance", "100644",
     "f9724f6bd195debe84146c507459423ab8e50af7",
     "08fbaf63af9de233cd1f057dcf1a6546524ecb0b61fec13bf0a66ed840b8f040"),
    ("20270101007000_athlete_registration_representation_receipt", "100644",
     "4d039d26f0c448d12b88773b4c39382d4a40e09c",
     "21f76d845f0aa405e7b1122cd0fb100408e268fa1be5294d170c03f6d714cc8e"),
)
PREFIX_PINS = (
    "6baa393e64df7f853b873d4b3cabce92c7233be1cfad0ddc3d5edff10d09bd0c",
    "f6098dcbde3182cec08db6c7a7ce2b99bbaf8acd465eb0e71b49075ca3b391d3",
    CANDIDATE_ROWS_SHA256,
)
OLD_SCHEMA = "8e7096fea22626fe9c2490c4f1138e7bfaed43ace73d3d572e0a4f00fe2dcc0a"
NEW_SCHEMA = "0dd944147045d02e9f95f5c45843af3a84ac22b3ba8f1b39083038ddc20c45cd"


class Refused(ValueError):
    """Fixed redacted reason, no SQL or private paths."""


def require(condition, reason):
    if not condition:
        raise Refused(reason)


def load_ordered184():
    fd = os.open(ORDERED184_PATH, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as stream:
        before = os.fstat(stream.fileno())
        require(stat.S_ISREG(before.st_mode) and before.st_size == ORDERED184_BYTES,
                "PINNED_ORDERED184_SOURCE_INVALID")
        raw = stream.read(ORDERED184_BYTES + 1)
        after = os.fstat(stream.fileno())
    require(len(raw) == before.st_size == after.st_size
            and before.st_mtime_ns == after.st_mtime_ns
            and before.st_ctime_ns == after.st_ctime_ns
            and hashlib.sha256(raw).hexdigest() == ORDERED184_SHA256,
            "PINNED_ORDERED184_SOURCE_INVALID")
    module = types.ModuleType("country_ordered187_pinned_predecessor")
    module.__file__ = str(ORDERED184_PATH)
    exec(compile(raw, str(ORDERED184_PATH), "exec"), module.__dict__)
    require(module.CANDIDATE_COUNT == PREDECESSOR_COUNT
            and module.CANDIDATE_ROWS_SHA256 == PREDECESSOR_ROWS_SHA256
            and module.SCHEMA == OLD_SCHEMA, "PINNED_ORDERED184_CONTRACT_INVALID")
    return module


try:
    ordered184 = load_ordered184()
except (ValueError, OSError, TypeError, KeyError, AttributeError, RecursionError):
    if __name__ == "__main__":
        print("COUNTRY_ORDERED187_SOURCE_REVIEW_REFUSED", file=sys.stderr)
        sys.exit(1)
    raise
ordered183 = ordered184.ordered183
base = ordered184.base


def exact_candidate(rows, lock):
    require(lock == base.LOCK_SHA256, "MIGRATION_LOCK_CHANGED")
    require(type(rows) is list and len(rows) == CANDIDATE_COUNT, "EXACT_187_COUNT_REQUIRED")
    ordered184.exact_candidate(rows[:PREDECESSOR_COUNT], lock)
    require(tuple(rows[PREDECESSOR_COUNT:]) == APPENDS, "UNREVIEWED_187_SOURCE_APPEND")
    for count, digest in enumerate(PREFIX_PINS, PREDECESSOR_COUNT + 1):
        require(base.digest(base.canonical(rows[:count])) == digest, "UNREVIEWED_ORDERED_SOURCE_PREFIX")
    native = [{"name": r[0], "sha256": r[-1]} for r in rows]
    require(base.digest(base.canonical(native)) == NATIVE_INVENTORY_SHA256,
            "NATIVE_SOURCE_INVENTORY_MISMATCH")
    return rows


def classify(old, new, old_lock, new_lock):
    ordered184.exact_candidate(old, old_lock)
    exact_candidate(new, new_lock)
    require(old_lock == new_lock and new[:PREDECESSOR_COUNT] == old,
            "SOURCE_PREFIX_CHANGED")
    return {
        "profile": "country-ordered187-source-only-v1",
        "status": "EXACT_SOURCE_APPEND_ONLY",
        "predecessor_count": PREDECESSOR_COUNT,
        "candidate_count": CANDIDATE_COUNT,
        "predecessor_sha256": PREDECESSOR_ROWS_SHA256,
        "candidate_sha256": CANDIDATE_ROWS_SHA256,
        "native_inventory_sha256": NATIVE_INVENTORY_SHA256,
        "lock_sha256": new_lock,
        "source_checkpoints": [
            {"count": count, "migration": row[0],
             "prefix_sha256": digest, "git_mode": row[1], "git_blob": row[2],
             "sql_sha256": row[3], "review_class": "COMPLEX_REVIEW_REQUIRED"}
            for count, (row, digest) in enumerate(zip(APPENDS, PREFIX_PINS), PREDECESSOR_COUNT + 1)
        ],
        "schema_pair_verified": False, "external_history_shape_consistent": False,
        "source_review_only": True, "live_apply": False, "admit_release": False,
        "automatic_combined_154_to_187_authorized": False,
        "automatic_184_to_187_authorized": False, "feature_activation": False,
        "production_history_verified": False, "restored_backup_rehearsed": False,
        "legacy_writer_rollback_verified": False, "deployed_retirement_168_verified": False,
        "actual_runtime_oci_verified": False, "foreign_write_rollback_boundary_closed": False,
    }


def verify_companions(old, new):
    # Only the independently reviewed integrated Prisma schema may differ.
    # Seeds (including the test seed), config and lock remain exact.
    expected = {"schema_sha256": OLD_SCHEMA, "config_sha256": base.CONFIG_SHA256,
                "lock_sha256": base.LOCK_SHA256,
                "seeds": {"seed.ts": base.SEED_SHA256,
                          "test-seed.ts": base.TEST_SEED_AFTER}}
    require(type(old) is dict and type(new) is dict
            and type(old.get("seeds")) is dict and type(new.get("seeds")) is dict
            and old == expected and new == {**expected, "schema_sha256": NEW_SCHEMA},
            "UNREVIEWED_PRISMA_COMPANIONS")
    return True


def verify_normalized_ordered_history(checkpoints, rows, lock):
    """Compare shape of untrusted 154→187 checkpoints, never attest history."""
    exact_candidate(rows, lock)
    require(type(checkpoints) is list
            and len(checkpoints) == CANDIDATE_COUNT - ordered183.START + 1,
            "EXACT_HISTORY_CHECKPOINTS_REQUIRED")
    prefix_count = PREDECESSOR_COUNT - ordered183.START + 1
    ordered184.verify_normalized_ordered_history(
        checkpoints[:prefix_count], rows[:PREDECESSOR_COUNT], lock)
    previous = checkpoints[prefix_count - 1]["rows"]
    for count, checkpoint in enumerate(checkpoints[prefix_count:], PREDECESSOR_COUNT + 1):
        require(type(checkpoint) is dict and set(checkpoint) == {"count", "rows"}
                and type(checkpoint["count"]) is int and checkpoint["count"] == count
                and type(checkpoint["rows"]) is dict, "HISTORY_CHECKPOINT_OUT_OF_ORDER")
        hist = checkpoint["rows"]
        expected = {r[0]: r[-1] for r in rows[:count]}
        require(set(hist) == set(expected) | {base.AUDIT_KEY}, "EXACT_HISTORY_SET_MISMATCH")
        audit = hist[base.AUDIT_KEY]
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
        previous = hist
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
        print("COUNTRY_ORDERED187_SOURCE_REVIEW_REFUSED", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
