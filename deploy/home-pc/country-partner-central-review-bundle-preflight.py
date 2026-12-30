#!/usr/bin/env python3
"""Exact 167 central-review migration source review. No release or activation authority."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import stat
import sys
import types

PARTNER_PATH=Path(__file__).with_name("country-partner-proposal-bundle-preflight.py")
PARTNER_SHA256="9fe91a74c0999e6ea6312f09fa7986f55736ddb59b87eff492e5827ccfb17ecf"
def load_partner():
    try:
        fd=os.open(PARTNER_PATH,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
        with os.fdopen(fd,"rb") as stream:
            meta=os.fstat(stream.fileno())
            if not stat.S_ISREG(meta.st_mode) or meta.st_size!=7649:raise ValueError
            raw=stream.read(7650)
        if hashlib.sha256(raw).hexdigest()!=PARTNER_SHA256:raise ValueError
        m=types.ModuleType("country_partner_review");m.__file__=str(PARTNER_PATH)
        exec(compile(raw,str(PARTNER_PATH),"exec"),m.__dict__)
        return m
    except (OSError,ValueError):
        raise ValueError("UNTRUSTED_COMBINED_PARTNER_REVIEW_SOURCE") from None
try:
    partner=load_partner()
except ValueError:
    if __name__=="__main__":
        print("COUNTRY_PARTNER_CENTRAL_REVIEW_REFUSED",file=sys.stderr);sys.exit(1)
    raise
base=partner.base
Refused=base.Refused
require=base.require
filesystem_snapshot=base.filesystem_snapshot
git_snapshot=base.git_snapshot
REVIEW_PIN=("20261231105000_partner_event_draft_central_review","100644","d120429c4f0768e0a19b77f29dc38606a1464df8","9fd2ac663acc03f0c725b705717914d3e9bdad0f443f715c73e2894b0a2d6442")
FULL_SUFFIX=partner.COMBINED_SUFFIX+(REVIEW_PIN,)
PRIOR_COUNT=partner.FULL_COUNT
FULL_COUNT=PRIOR_COUNT+1

def classify(old,new,old_lock,new_lock,*,after_combined=False):
    require(type(after_combined) is bool,"INVALID_PREDECESSOR_MODE")
    require(old_lock==new_lock==base.LOCK_SHA256,"MIGRATION_LOCK_CHANGED")
    count=PRIOR_COUNT if after_combined else base.PREDECESSOR_COUNT
    require(len(old)==count,"UNEXPECTED_PREDECESSOR_COUNT")
    require(new[:count]==old,"HISTORY_CHANGED")
    require(len(new)==FULL_COUNT and tuple(new[base.PREDECESSOR_COUNT:])==FULL_SUFFIX,"UNREVIEWED_CENTRAL_REVIEW_SUFFIX")
    partner.classify(new[:base.PREDECESSOR_COUNT],new[:PRIOR_COUNT],old_lock,new_lock,mode=partner.MODES[1])
    additions=FULL_SUFFIX[count-base.PREDECESSOR_COUNT:]
    return {"profile":"country-partner-central-review-source-only-v1","status":"EXACT_THIRTEEN_FILE_COUNTRY_BUNDLE_SOURCE_ONLY",
            "predecessor_count":count,"candidate_count":FULL_COUNT,"predecessor_mode":"EXACT_COMBINED_166" if after_combined else "EXACT_ORIGINAL_154",
            "predecessor_sha256":base.digest(base.canonical(old)),"historical_sha256":base.PREDECESSOR_SHA256,
            "lock_sha256":base.LOCK_SHA256,"combined_profile_sha256":PARTNER_SHA256,
            "added":[dict(zip(("name","git_mode","git_blob","sha256"),x)) for x in additions],
            "central_review_schema":{"name":REVIEW_PIN[0],"status":"PINNED_SCHEMA_ONLY_SEPARATE_RELEASE_REQUIRED"},
            "live_apply":False,"admit_release":False,"feature_activation":False,"production_history_verified":False,
            "restored_backup_rehearsed":False,"legacy_writer_rollback_verified":False,
            "production_season_contract_retirement_verified":False}

def verify_prisma_companions(old,new,*,after_combined=False):
    require(type(after_combined) is bool,"INVALID_PREDECESSOR_MODE")
    return partner.verify_prisma_companions(old,new,mode=partner.MODES[3] if after_combined else partner.MODES[1])

def verify_normalized_history(before,after,prior_rows,*,after_combined=False):
    require(type(after_combined) is bool,"INVALID_PREDECESSOR_MODE")
    require(type(before) is dict and type(after) is dict,"INVALID_PRISMA_HISTORY_MAP")
    count=PRIOR_COUNT if after_combined else base.PREDECESSOR_COUNT
    require(len(prior_rows)==count,"UNEXPECTED_PREDECESSOR_COUNT")
    name=REVIEW_PIN[0]
    require(name not in before and set(after)==set(before)|{x[0] for x in FULL_SUFFIX[count-base.PREDECESSOR_COUNT:]},"EXACT_CENTRAL_REVIEW_HISTORY_SET_MISMATCH")
    entry=after.get(name)
    require(type(entry) is dict and set(entry)==set(base.AUDIT_ROW) and entry["name"]==name and entry["checksum"]==REVIEW_PIN[-1] and entry["finished"] is True and entry["rolledback"] is False and isinstance(entry["digest"],str) and base.SHA.fullmatch(entry["digest"]),"CENTRAL_REVIEW_HISTORY_CHECKSUM_OR_STATE_MISMATCH")
    previous={k:v for k,v in after.items() if k!=name}
    if not after_combined:
        partner.verify_normalized_history(before,previous,prior_rows,mode=partner.MODES[1])
    else:
        original=prior_rows[:base.PREDECESSOR_COUNT]
        partner.classify(original,prior_rows,base.LOCK_SHA256,base.LOCK_SHA256,mode=partner.MODES[1])
        names={x[0] for x in original}|{base.AUDIT_KEY}
        require(names<=set(before),"EXACT_ORIGINAL_HISTORY_MISSING")
        partner.verify_normalized_history({k:before[k] for k in names},before,original,mode=partner.MODES[1])
        require(all(after.get(k)==v for k,v in before.items()),"COMBINED_HISTORICAL_ROW_CHANGED")
    return True

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("predecessor_migrations",type=Path);parser.add_argument("candidate_migrations",type=Path)
    parser.add_argument("--after-combined",action="store_true")
    args=parser.parse_args()
    try:
        old,old_lock=filesystem_snapshot(args.predecessor_migrations);new,new_lock=filesystem_snapshot(args.candidate_migrations)
        report=classify(old,new,old_lock,new_lock,after_combined=args.after_combined)
        report["source"]="LOCAL_FILES_ONLY_NOT_IMMUTABLE_GIT_EVIDENCE"
        print(json.dumps(report,indent=2))
    except (Refused,OSError):
        print("COUNTRY_PARTNER_CENTRAL_REVIEW_REFUSED",file=sys.stderr);return 1
    return 0
if __name__=="__main__":sys.exit(main())
