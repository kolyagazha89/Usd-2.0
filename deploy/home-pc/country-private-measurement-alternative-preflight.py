#!/usr/bin/env python3
"""Separate exact 167→measurement-alternative168 source review; no live authority."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import stat
import sys
import types

PREVIOUS_PATH=Path(__file__).with_name("country-partner-central-review-bundle-preflight.py")
PREVIOUS_SHA256="e9a2422bfe8dc0d1da798d1e182e2cf07bd52d27e2dfd050c84b1470dcee60e4"
OLD_SCHEMA_SHA256="1d9765172ad428d1366bdc57e9902310864305f6cd8c5aca3226f77d5f3e3c64"
NEW_SCHEMA_SHA256="98c3a91899f3ce5352e75c317e1f26704564addfe39874361d8bef6a188765eb"

def read_exact(path,size,sha):
    try:
        fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
        with os.fdopen(fd,"rb") as stream:
            meta=os.fstat(stream.fileno())
            if not stat.S_ISREG(meta.st_mode) or meta.st_size!=size:raise ValueError
            raw=stream.read(size+1)
        if len(raw)!=size or hashlib.sha256(raw).hexdigest()!=sha:raise ValueError
        return raw
    except (OSError,ValueError):
        raise ValueError("UNTRUSTED_EXACT_SOURCE") from None

def load_previous():
    raw=read_exact(PREVIOUS_PATH,5908,PREVIOUS_SHA256)
    m=types.ModuleType("country_central_review");m.__file__=str(PREVIOUS_PATH)
    exec(compile(raw,str(PREVIOUS_PATH),"exec"),m.__dict__)
    return m
try:
    previous=load_previous()
except ValueError:
    if __name__=="__main__":
        print("COUNTRY_PRIVATE_MEASUREMENT_ALTERNATIVE_REFUSED",file=sys.stderr);sys.exit(1)
    raise
base=previous.base
Refused=base.Refused
require=base.require
filesystem_snapshot=base.filesystem_snapshot
git_snapshot=base.git_snapshot
PIN=("20261231107000_regional_judge_measurement_candidate","100644","e1e1c48283b6cde25fe6e7d594af522ac11e9929","2ecfec1f8a52b29d9fc55d6a3bff23f52ee14e3388fd71b0d23828b08b8a5805")
PRIOR_COUNT=previous.FULL_COUNT
FULL_COUNT=PRIOR_COUNT+1

def classify(old,new,old_lock,new_lock):
    """Only exact 167 predecessor. Neither alternative 168 is a valid predecessor, and no combined path is inferred."""
    require(old_lock==new_lock==base.LOCK_SHA256,"MIGRATION_LOCK_CHANGED")
    require(len(old)==PRIOR_COUNT,"EXACT_167_PREDECESSOR_REQUIRED")
    previous.classify(old[:166],old,old_lock,old_lock,after_combined=True)
    require(new[:PRIOR_COUNT]==old,"PREDECESSOR_CHANGED")
    require(len(new)==FULL_COUNT and tuple(new[PRIOR_COUNT:])==(PIN,),"UNREVIEWED_MEASUREMENT_ALTERNATIVE_SUFFIX")
    return {"profile":"country-private-measurement-alternative-source-only-v1","status":"EXACT_167_TO_MEASUREMENT_ALTERNATIVE_168_SOURCE_ONLY",
            "predecessor_count":PRIOR_COUNT,"candidate_count":FULL_COUNT,
            "predecessor_sha256":base.digest(base.canonical(old)),"historical_sha256":base.PREDECESSOR_SHA256,
            "lock_sha256":base.LOCK_SHA256,"prior_profile_sha256":PREVIOUS_SHA256,
            "added":[dict(zip(("name","git_mode","git_blob","sha256"),PIN))],
            "schema_pair_verified":False,"live_apply":False,"admit_release":False,"feature_activation":False,
            "production_history_verified":False,"restored_backup_rehearsed":False,"legacy_writer_rollback_verified":False,
            "deployed_predecessor_167_verified":False,"country_legal_policy_verified":False,
            "judge_measurement_authority_activation_verified":False,"official_result_conversion_authorized":False,
            "official_record_writer_authorized":False,"season_retirement_combination_authorized":False,
            "alternative_not_release_predecessor":True}

def verify_schema_pair(old,new):
    require(type(old) is bytes and type(new) is bytes,"INVALID_SCHEMA_BYTES")
    require(hashlib.sha256(old).hexdigest()==OLD_SCHEMA_SHA256 and hashlib.sha256(new).hexdigest()==NEW_SCHEMA_SHA256,"UNREVIEWED_SCHEMA_BYTES")
    a=b"year              Int                @unique"
    require(old.count(a)==1 and new.count(a)==1,"SEASON_YEAR_CONTRACT_MUST_REMAIN_UNCHANGED")
    return True

def verify_prisma_companions(old,new):
    require(old.get("schema_sha256")==OLD_SCHEMA_SHA256 and new.get("schema_sha256")==NEW_SCHEMA_SHA256,"UNREVIEWED_SCHEMA_TRANSITION")
    return previous.verify_prisma_companions(old,new,after_combined=True)

def verify_normalized_history(before,after,old):
    require(type(before) is dict and type(after) is dict and len(old)==PRIOR_COUNT,"INVALID_MEASUREMENT_HISTORY")
    previous.classify(old[:166],old,base.LOCK_SHA256,base.LOCK_SHA256,after_combined=True)
    name=PIN[0]
    require(name not in before and set(after)==set(before)|{name},"EXACT_MEASUREMENT_HISTORY_SET_MISMATCH")
    row=after[name]
    require(type(row) is dict and set(row)==set(base.AUDIT_ROW) and row["name"]==name and row["checksum"]==PIN[-1] and row["finished"] is True and row["rolledback"] is False and isinstance(row["digest"],str) and base.SHA.fullmatch(row["digest"]),"MEASUREMENT_HISTORY_CHECKSUM_OR_STATE_MISMATCH")
    prior_combined=old[:166]
    names={x[0] for x in prior_combined}|{base.AUDIT_KEY}
    require(names<=set(before),"EXACT_COMBINED_HISTORY_MISSING")
    previous.verify_normalized_history({k:before[k] for k in names},before,prior_combined,after_combined=True)
    require(all(after.get(k)==v for k,v in before.items()),"PREDECESSOR_HISTORY_CHANGED")
    return True

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("predecessor_migrations",type=Path);parser.add_argument("candidate_migrations",type=Path)
    parser.add_argument("--predecessor-schema",type=Path,required=True);parser.add_argument("--candidate-schema",type=Path,required=True)
    args=parser.parse_args()
    try:
        old,ol=filesystem_snapshot(args.predecessor_migrations);new,nl=filesystem_snapshot(args.candidate_migrations)
        report=classify(old,new,ol,nl)
        verify_schema_pair(read_exact(args.predecessor_schema,177266,OLD_SCHEMA_SHA256),read_exact(args.candidate_schema,180333,NEW_SCHEMA_SHA256))
        report["schema_pair_verified"]=True;report["source"]="LOCAL_FILES_ONLY_NOT_IMMUTABLE_GIT_EVIDENCE"
        print(json.dumps(report,indent=2))
    except (Refused,OSError,ValueError):
        print("COUNTRY_PRIVATE_MEASUREMENT_ALTERNATIVE_REFUSED",file=sys.stderr);return 1
    return 0
if __name__=="__main__":sys.exit(main())
