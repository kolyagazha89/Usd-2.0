#!/usr/bin/env python3
"""Separate exact partner-alternative / combined-country source review. No release authority."""
import argparse
import hashlib
import json
import os
import stat
from pathlib import Path
import sys
import types

JUDGE_REVIEW_SHA256 = "af4b89aa79e9dfb216fa9b64138b71c6ba788f49d12575d614d35032ce0192ee"
JUDGE_PATH = Path(__file__).with_name("country-judge-inspection-bundle-preflight.py")


def load_judge():
    try:
        fd = os.open(JUDGE_PATH, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as stream:
            meta = os.fstat(stream.fileno())
            if not stat.S_ISREG(meta.st_mode) or meta.st_size != 6377:
                raise ValueError
            raw = stream.read(6378)
        if hashlib.sha256(raw).hexdigest() != JUDGE_REVIEW_SHA256:
            raise ValueError
        module = types.ModuleType("country_judge_review")
        module.__file__ = str(JUDGE_PATH)
        exec(compile(raw, str(JUDGE_PATH), "exec"), module.__dict__)
        return module
    except (OSError, ValueError):
        raise ValueError("UNTRUSTED_ELEVEN_FILE_REVIEW_SOURCE") from None


try:
    judge = load_judge()
except ValueError:
    if __name__ == "__main__":
        print("COUNTRY_PARTNER_PROPOSAL_SOURCE_REVIEW_REFUSED", file=sys.stderr)
        sys.exit(1)
    raise

active = judge.active
base = judge.base
# Immutable SQL pin from the migration author native proof.
PARTNER_PIN = (
    "20261231104000_partner_event_draft_proposal",
    "100644",
    "b807ff3298fd4e3796fb2ee826553c6dcd1d0bac",
    "932e636840c623affab94fec5c6c55f99006d501cf162475df3f0198cc05fca1",
)
ALT_SUFFIX = active.ACTIVE_SUFFIX + (PARTNER_PIN,)
COMBINED_SUFFIX = judge.JUDGE_SUFFIX + (PARTNER_PIN,)
TEN_COUNT = active.FULL_COUNT
JUDGE_COUNT = judge.FULL_COUNT
FULL_COUNT = JUDGE_COUNT + 1
Refused = base.Refused
require = base.require
filesystem_snapshot = base.filesystem_snapshot
git_snapshot = base.git_snapshot

MODES = ("isolated-partner-from-154", "combined-from-154", "combined-after-164", "combined-after-judge-165")


def classify(old_rows, new_rows, lock_before, lock_after, *, mode):
    """Isolated alternative is never a predecessor of a reviewed combined path."""
    require(type(mode) is str and mode in MODES, "INVALID_PREDECESSOR_MODE")
    require(lock_before == lock_after == base.LOCK_SHA256, "MIGRATION_LOCK_CHANGED")
    isolated = mode == MODES[0]
    suffix = ALT_SUFFIX if isolated else COMBINED_SUFFIX
    count = JUDGE_COUNT if isolated else FULL_COUNT
    prior_count = {MODES[0]: base.PREDECESSOR_COUNT, MODES[1]: base.PREDECESSOR_COUNT,
                   MODES[2]: TEN_COUNT, MODES[3]: JUDGE_COUNT}[mode]
    require(len(old_rows) == prior_count, "UNEXPECTED_PREDECESSOR_COUNT")
    require(new_rows[:prior_count] == old_rows, "HISTORY_CHANGED")
    if mode in MODES[:2]:
        base.valid_prefix(old_rows)
    elif mode == MODES[2]:
        judge.ten_prefix(old_rows, lock_before)
    else:
        judge.classify(old_rows[:base.PREDECESSOR_COUNT], old_rows, lock_before, lock_before)
    require(tuple(new_rows[base.PREDECESSOR_COUNT:]) == suffix, "UNREVIEWED_PARTNER_PROPOSAL_SUFFIX")
    require(len(new_rows) == count, "UNEXPECTED_FULL_CANDIDATE_COUNT")
    original = new_rows[:base.PREDECESSOR_COUNT]
    if isolated:
        active.classify(original, new_rows[:TEN_COUNT], lock_before, lock_after)
    else:
        judge.classify(original, new_rows[:JUDGE_COUNT], lock_before, lock_after)
    additions = suffix[prior_count-base.PREDECESSOR_COUNT:]
    return {
        "profile": "country-partner-proposal-alternative-source-review-v1" if isolated else "country-combined-judge-partner-bundle-source-review-v1",
        "status": "EXACT_ISOLATED_PARTNER_165_ALTERNATIVE_SOURCE_ONLY" if isolated else "EXACT_COMBINED_TWELVE_FILE_COUNTRY_BUNDLE_SOURCE_ONLY",
        "predecessor_mode": mode, "predecessor_count": prior_count, "candidate_count": count,
        "predecessor_sha256": base.digest(base.canonical(old_rows)),
        "historical_sha256": base.PREDECESSOR_SHA256,
        "lock_sha256": base.LOCK_SHA256, "judge_profile_sha256": JUDGE_REVIEW_SHA256,
        "added": [dict(zip(("name","git_mode","git_blob","sha256"), item)) for item in additions],
        "partner_proposal_schema":{"name":PARTNER_PIN[0],"status":"PINNED_SCHEMA_ONLY_SEPARATE_RELEASE_REQUIRED"},
        "alternative_not_release_predecessor": isolated,
        "live_apply":False, "admit_release":False, "feature_activation":False,
        "production_history_verified":False, "restored_backup_rehearsed":False,
        "legacy_writer_rollback_verified":False,
    }


def verify_prisma_companions(old, new, *, mode):
    require(type(mode) is str and mode in MODES, "INVALID_PREDECESSOR_MODE")
    return active.verify_prisma_companions(old,new,after_nine=mode in MODES[2:])


def verify_normalized_history(before, after, prior_rows, *, mode):
    require(type(mode) is str and mode in MODES, "INVALID_PREDECESSOR_MODE")
    require(type(before) is dict and type(after) is dict, "INVALID_PRISMA_HISTORY_MAP")
    isolated = mode == MODES[0]
    prior_count={MODES[0]:base.PREDECESSOR_COUNT,MODES[1]:base.PREDECESSOR_COUNT,
                 MODES[2]:TEN_COUNT,MODES[3]:JUDGE_COUNT}[mode]
    require(len(prior_rows)==prior_count,"UNEXPECTED_PREDECESSOR_COUNT")
    suffix = ALT_SUFFIX if isolated else COMBINED_SUFFIX
    partner=PARTNER_PIN[0]
    require(partner not in before and set(after)==set(before)|{item[0] for item in suffix[prior_count-base.PREDECESSOR_COUNT:]},
            "EXACT_PARTNER_HISTORY_SET_MISMATCH")
    added=after.get(partner)
    require(type(added) is dict and set(added)==set(base.AUDIT_ROW) and added["name"]==partner
            and added["checksum"]==PARTNER_PIN[-1] and added["finished"] is True and added["rolledback"] is False
            and isinstance(added["digest"],str) and base.SHA.fullmatch(added["digest"]),"PARTNER_HISTORY_CHECKSUM_OR_STATE_MISMATCH")
    preceding={k:v for k,v in after.items() if k!=partner}
    if isolated:
        active.verify_normalized_history(before, preceding, prior_rows)
    elif mode==MODES[1]:
        judge.verify_normalized_history(before, preceding, prior_rows)
    elif mode==MODES[2]:
        judge.verify_normalized_history(before, preceding, prior_rows, after_ten=True)
    else:
        judge.classify(prior_rows[:base.PREDECESSOR_COUNT],prior_rows,base.LOCK_SHA256,base.LOCK_SHA256)
        prior_original=prior_rows[:base.PREDECESSOR_COUNT]
        names={item[0] for item in prior_original}|{base.AUDIT_KEY}
        require(names <= set(before),"EXACT_ORIGINAL_HISTORY_MISSING")
        judge.verify_normalized_history({name:before[name] for name in names},before,prior_original)
        require(all(after.get(name)==value for name,value in before.items()),"JUDGE_HISTORICAL_ROW_CHANGED")
    return True


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("predecessor_migrations",type=Path)
    parser.add_argument("candidate_migrations",type=Path)
    parser.add_argument("--mode",choices=MODES,required=True)
    args=parser.parse_args()
    try:
        old,old_lock=filesystem_snapshot(args.predecessor_migrations)
        new,new_lock=filesystem_snapshot(args.candidate_migrations)
        report=classify(old,new,old_lock,new_lock,mode=args.mode)
        report["source"]="LOCAL_FILES_ONLY_NOT_IMMUTABLE_GIT_EVIDENCE"
        print(json.dumps(report,indent=2))
    except (Refused,OSError):
        print("COUNTRY_PARTNER_PROPOSAL_SOURCE_REVIEW_REFUSED",file=sys.stderr)
        return 1
    return 0


if __name__=="__main__":
    sys.exit(main())
