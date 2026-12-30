#!/usr/bin/env python3
"""Separate exact 165-migration judge-inspection schema source review. No release authority."""
import argparse
import hashlib
import json
import os
import stat
from pathlib import Path
import sys
import types

ACTIVE_REVIEW_SHA256 = "e653be124642f4bd9ebd9ef1cec4e66d25c47fb62c419c7365f17aff05f83b57"
ACTIVE_PATH = Path(__file__).with_name("country-active-read-bundle-preflight.py")


def load_active():
    try:
        fd = os.open(ACTIVE_PATH, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as stream:
            meta = os.fstat(stream.fileno())
            if not stat.S_ISREG(meta.st_mode) or meta.st_size != 7637:
                raise ValueError
            raw = stream.read(7638)
        if hashlib.sha256(raw).hexdigest() != ACTIVE_REVIEW_SHA256:
            raise ValueError
        module = types.ModuleType("country_active_review")
        module.__file__ = str(ACTIVE_PATH)
        exec(compile(raw, str(ACTIVE_PATH), "exec"), module.__dict__)
        return module
    except (OSError, ValueError):
        raise ValueError("UNTRUSTED_TEN_FILE_REVIEW_SOURCE") from None


try:
    active = load_active()
except ValueError:
    if __name__ == "__main__":
        print("COUNTRY_JUDGE_INSPECTION_SOURCE_REVIEW_REFUSED", file=sys.stderr)
        sys.exit(1)
    raise

base = active.base
JUDGE_PIN = (
    "20261231103000_regional_judge_vehicle_inspection_authority",
    "100644",
    "306ef2ee64ebdeb1958532499b95985f1572be5f",
    "8eff04607178b03c582f5266b039663494c101be8ee712951b98317f568a4ede",
)
JUDGE_SUFFIX = active.ACTIVE_SUFFIX + (JUDGE_PIN,)
TEN_COUNT = active.FULL_COUNT
FULL_COUNT = TEN_COUNT + 1
Refused = base.Refused
require = base.require
filesystem_snapshot = base.filesystem_snapshot
git_snapshot = base.git_snapshot


def ten_prefix(rows, lock):
    require(len(rows) == TEN_COUNT, "INVALID_TEN_FILE_PREDECESSOR_COUNT")
    active.classify(rows[:base.PREDECESSOR_COUNT], rows, lock, lock)


def classify(old_rows, new_rows, lock_before, lock_after, *, after_ten=False):
    """Only explicit 154→165 or 164→165; all other source modes refused."""
    require(type(after_ten) is bool, "INVALID_PREDECESSOR_MODE")
    require(lock_before == lock_after == base.LOCK_SHA256, "MIGRATION_LOCK_CHANGED")
    if after_ten:
        ten_prefix(old_rows, lock_before)
        require(new_rows[:TEN_COUNT] == old_rows, "TEN_FILE_PREDECESSOR_CHANGED")
        require(tuple(new_rows[TEN_COUNT:]) == (JUDGE_PIN,), "UNREVIEWED_JUDGE_INSPECTION_SUFFIX")
        additions = (JUDGE_PIN,)
    else:
        base.valid_prefix(old_rows)
        require(new_rows[:base.PREDECESSOR_COUNT] == old_rows, "HISTORY_CHANGED")
        require(tuple(new_rows[base.PREDECESSOR_COUNT:]) == JUDGE_SUFFIX, "UNREVIEWED_JUDGE_INSPECTION_SUFFIX")
        active.classify(old_rows, new_rows[:TEN_COUNT], lock_before, lock_after)
        additions = JUDGE_SUFFIX
    require(len(new_rows) == FULL_COUNT, "UNEXPECTED_FULL_CANDIDATE_COUNT")
    return {
        "profile": "country-judge-inspection-bundle-source-review-v1",
        "status": "EXACT_ELEVEN_FILE_COUNTRY_BUNDLE_SOURCE_ONLY",
        "predecessor_mode": "EXACT_TEN_SOURCE_PREDECESSOR" if after_ten else "EXACT_ORIGINAL_154",
        "predecessor_count": len(old_rows), "candidate_count": FULL_COUNT,
        "predecessor_sha256": base.digest(base.canonical(old_rows)),
        "historical_sha256": base.PREDECESSOR_SHA256,
        "lock_sha256": base.LOCK_SHA256,
        "ten_profile_sha256": ACTIVE_REVIEW_SHA256,
        "added": [dict(zip(("name", "git_mode", "git_blob", "sha256"), item)) for item in additions],
        "judge_inspection_schema": {"name": JUDGE_PIN[0], "status": "PINNED_SCHEMA_ONLY_SEPARATE_RELEASE_REQUIRED"},
        "live_apply": False, "admit_release": False, "feature_activation": False,
        "production_history_verified": False, "restored_backup_rehearsed": False,
        "legacy_writer_rollback_verified": False,
    }


def verify_prisma_companions(old, new, *, after_ten=False):
    return active.verify_prisma_companions(old, new, after_nine=after_ten)


def verify_normalized_history(before, after, prior_rows, *, after_ten=False):
    require(type(before) is dict and type(after) is dict, "INVALID_PRISMA_HISTORY_MAP")
    judge = JUDGE_PIN[0]
    require(judge not in before and set(after) == set(before) | (
        {judge} if after_ten else {item[0] for item in JUDGE_SUFFIX}), "EXACT_JUDGE_HISTORY_SET_MISMATCH")
    added = after.get(judge)
    require(type(added) is dict and set(added) == set(base.AUDIT_ROW) and added["name"] == judge
            and added["checksum"] == JUDGE_PIN[-1] and added["finished"] is True and added["rolledback"] is False
            and isinstance(added["digest"], str) and base.SHA.fullmatch(added["digest"]), "JUDGE_HISTORY_CHECKSUM_OR_STATE_MISMATCH")
    if after_ten:
        ten_prefix(prior_rows, base.LOCK_SHA256)
        prior_original = prior_rows[:base.PREDECESSOR_COUNT]
        original_names = {item[0] for item in prior_original} | {base.AUDIT_KEY}
        require(original_names <= set(before), "EXACT_ORIGINAL_HISTORY_MISSING")
        active.verify_normalized_history({name: before[name] for name in original_names}, before, prior_original)
        require(all(after.get(name) == value for name, value in before.items()), "TEN_FILE_HISTORICAL_ROW_CHANGED")
    else:
        active.verify_normalized_history(before, {k: v for k, v in after.items() if k != judge}, prior_rows)
    return True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("predecessor_migrations", type=Path)
    parser.add_argument("candidate_migrations", type=Path)
    parser.add_argument("--after-ten", action="store_true", help="Explicit 164→165 source review only")
    args = parser.parse_args()
    try:
        old, old_lock = filesystem_snapshot(args.predecessor_migrations)
        new, new_lock = filesystem_snapshot(args.candidate_migrations)
        report = classify(old, new, old_lock, new_lock, after_ten=args.after_ten)
        report["source"] = "LOCAL_FILES_ONLY_NOT_IMMUTABLE_GIT_EVIDENCE"
        print(json.dumps(report, indent=2))
    except (Refused, OSError):
        print("COUNTRY_JUDGE_INSPECTION_SOURCE_REVIEW_REFUSED", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
