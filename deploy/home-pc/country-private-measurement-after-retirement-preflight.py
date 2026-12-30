#!/usr/bin/env python3
"""Future exact retirement168→private-measurement169 source review only. No live authority."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import stat
import sys
import types

HERE=Path(__file__).parent
RETIREMENT_SHA256="e0debc281b80f7f92bd63198627ae14fe41b89c7585f4567f682b6d425f8df1a"
ALTERNATIVE_SHA256="008c47f4c2c5c51e031633989e9fea66eb1364cc60316ed35e35f60bf7f68b33"
OLD_SCHEMA_SHA256="4b194dde125ee95b599ac6fe63540f9ce5b3201c440b63956c3bc6e60c28f01c"
NEW_SCHEMA_SHA256="639dbbb254e1c4588879f1d7cbb1aa281ca663aaafd46366c7aaf00df11af385"
ALTERNATIVE_SCHEMA_SHA256="98c3a91899f3ce5352e75c317e1f26704564addfe39874361d8bef6a188765eb"
RETIREMENT_COMMIT="5f4ae4afc049a90c674d7fbe957709e2a92e70f7"
ALTERNATIVE_COMMIT="a9320d7d3172a699468f950a8d4d672158616be6"
BASE_167_COMMIT="f9187bd1c71f392ea99d7b95298eead5e5261091"

def read_exact(path,size,sha):
    try:
        fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
        with os.fdopen(fd,"rb") as stream:
            meta=os.fstat(stream.fileno())
            if not stat.S_ISREG(meta.st_mode) or meta.st_size!=size:raise ValueError
            raw=stream.read(size+1)
            after=os.fstat(stream.fileno())
        if len(raw)!=size or meta.st_mtime_ns!=after.st_mtime_ns or meta.st_ctime_ns!=after.st_ctime_ns or hashlib.sha256(raw).hexdigest()!=sha:raise ValueError
        return raw
    except (OSError,ValueError):
        raise ValueError("UNTRUSTED_EXACT_SOURCE") from None

def load_profile(filename,size,sha,name):
    path=HERE/filename;raw=read_exact(path,size,sha)
    module=types.ModuleType(name);module.__file__=str(path)
    exec(compile(raw,str(path),"exec"),module.__dict__);return module

try:
    retirement=load_profile("country-season-year-retirement-preflight.py",5994,RETIREMENT_SHA256,"country_retirement168")
    alternative=load_profile("country-private-measurement-alternative-preflight.py",6246,ALTERNATIVE_SHA256,"country_measurement_alt168")
except ValueError:
    if __name__=="__main__":
        print("COUNTRY_PRIVATE_MEASUREMENT_AFTER_RETIREMENT_REFUSED",file=sys.stderr);sys.exit(1)
    raise
base=retirement.base
Refused=base.Refused
require=base.require
filesystem_snapshot=base.filesystem_snapshot
git_snapshot=base.git_snapshot
PIN=alternative.PIN
PRIOR_COUNT=retirement.FULL_COUNT
FULL_COUNT=PRIOR_COUNT+1

def exact_predecessor(old,old_lock):
    require(len(old)==PRIOR_COUNT,"EXACT_RETIREMENT_168_PREDECESSOR_REQUIRED")
    retirement.classify(old[:retirement.PRIOR_COUNT],old,old_lock,old_lock)

def classify(old,new,old_lock,new_lock):
    """Only exact retirement168→169. Never combined 167→169 or alt168→169."""
    require(old_lock==new_lock==base.LOCK_SHA256,"MIGRATION_LOCK_CHANGED")
    exact_predecessor(old,old_lock)
    require(new[:PRIOR_COUNT]==old,"PREDECESSOR_CHANGED")
    require(len(new)==FULL_COUNT and tuple(new[PRIOR_COUNT:])==(PIN,),"UNREVIEWED_ORDERED_MEASUREMENT_SUFFIX")
    # Verify the original alternative's exact independent SQL pin, not a
    # release transition. Its original classifier STILL refuses this full
    # 169 tree and its old source mode remains unchanged.
    try:
        alt_rows=old[:retirement.PRIOR_COUNT]+new[PRIOR_COUNT:]
        alternative.classify(old[:retirement.PRIOR_COUNT],alt_rows,old_lock,new_lock)
    except ValueError:
        raise Refused("UNREVIEWED_ALTERNATIVE_SQL_PIN") from None
    return {"profile":"country-private-measurement-after-retirement-source-only-v1",
            "status":"EXACT_RETIREMENT_168_TO_MEASUREMENT_169_SOURCE_ONLY",
            "predecessor_count":PRIOR_COUNT,"candidate_count":FULL_COUNT,
            "predecessor_sha256":base.digest(base.canonical(old)),"historical_sha256":base.PREDECESSOR_SHA256,
            "lock_sha256":base.LOCK_SHA256,"retirement_profile_sha256":RETIREMENT_SHA256,
            "alternative_profile_sha256":ALTERNATIVE_SHA256,
            "source_lineage":{"common_167":BASE_167_COMMIT,"retirement_168":RETIREMENT_COMMIT,"unreleased_measurement_alternative_168":ALTERNATIVE_COMMIT},
            "added":[dict(zip(("name","git_mode","git_blob","sha256"),PIN))],
            "schema_pair_verified":False,"live_apply":False,"admit_release":False,"feature_activation":False,
            "automatic_167_to_169_authorized":False,"combined_167_to_169_authorized":False,
            "deployed_retirement_168_verified":False,"legacy_writer_retirement_verified":False,
            "foreign_write_rollback_boundary_closed":False,"production_history_verified":False,
            "restored_backup_rehearsed":False,"legacy_writer_rollback_verified":False,
            "future_169_native_ci_verified":False,"country_legal_policy_verified":False,
            "judge_measurement_authority_activation_verified":False,"official_result_conversion_authorized":False,
            "official_record_writer_authorized":False,"registration_write_authorized":False,
            "payment_authorized":False,"source_review_only":True}

def verify_schema_pair(old,new):
    require(type(old) is bytes and type(new) is bytes,"INVALID_SCHEMA_BYTES")
    require(hashlib.sha256(old).hexdigest()==OLD_SCHEMA_SHA256 and hashlib.sha256(new).hexdigest()==NEW_SCHEMA_SHA256,"UNREVIEWED_SCHEMA_BYTES")
    a=b"  year              Int                @unique\n";b=b"  year              Int\n"
    require(old.count(b)==1 and new.count(b)==1 and a not in old and a not in new,"GLOBAL_SEASON_YEAR_CONTRACT_MUST_REMAIN_RETIRED")
    require(hashlib.sha256(new.replace(b,a,1)).hexdigest()==ALTERNATIVE_SCHEMA_SHA256,"UNREVIEWED_MEASUREMENT_SCHEMA_MERGE")
    require(hashlib.sha256(old.replace(b,a,1)).hexdigest()==retirement.OLD_SCHEMA_SHA256,"UNREVIEWED_RETIREMENT_SCHEMA_PREDECESSOR")
    return True

def verify_prisma_companions(old,new):
    require(old.get("schema_sha256")==OLD_SCHEMA_SHA256 and new.get("schema_sha256")==NEW_SCHEMA_SHA256,"UNREVIEWED_SCHEMA_TRANSITION")
    return retirement.previous.verify_prisma_companions(old,new,after_combined=True)

def verify_normalized_history(before,after,old):
    """Only externally authenticated, normalized maps; never a DB connection."""
    require(type(before) is dict and type(after) is dict and len(old)==PRIOR_COUNT,"INVALID_ORDERED_MEASUREMENT_HISTORY")
    exact_predecessor(old,base.LOCK_SHA256)
    name=PIN[0]
    require(name not in before and set(after)==set(before)|{name},"EXACT_MEASUREMENT_169_HISTORY_SET_MISMATCH")
    row=after[name]
    require(type(row) is dict and set(row)==set(base.AUDIT_ROW) and row["name"]==name and row["checksum"]==PIN[-1] and row["finished"] is True and row["rolledback"] is False and isinstance(row["digest"],str) and base.SHA.fullmatch(row["digest"]),"MEASUREMENT_169_HISTORY_CHECKSUM_OR_STATE_MISMATCH")
    prior167=old[:retirement.PRIOR_COUNT];names={x[0] for x in prior167}|{base.AUDIT_KEY}
    require(names<=set(before),"EXACT_167_HISTORY_MISSING")
    retirement.verify_normalized_history({k:before[k] for k in names},before,prior167)
    require(all(after.get(k)==v for k,v in before.items()),"RETIREMENT_168_OR_HISTORICAL_ROW_CHANGED")
    return True

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("predecessor_migrations",type=Path);parser.add_argument("candidate_migrations",type=Path)
    parser.add_argument("--predecessor-schema",type=Path,required=True);parser.add_argument("--candidate-schema",type=Path,required=True)
    args=parser.parse_args()
    try:
        old,ol=filesystem_snapshot(args.predecessor_migrations);new,nl=filesystem_snapshot(args.candidate_migrations)
        report=classify(old,new,ol,nl)
        verify_schema_pair(read_exact(args.predecessor_schema,177243,OLD_SCHEMA_SHA256),read_exact(args.candidate_schema,180310,NEW_SCHEMA_SHA256))
        report["schema_pair_verified"]=True;report["source"]="LOCAL_FILES_ONLY_NOT_IMMUTABLE_GIT_EVIDENCE"
        print(json.dumps(report,indent=2))
    except (ValueError,OSError,TypeError):
        print("COUNTRY_PRIVATE_MEASUREMENT_AFTER_RETIREMENT_REFUSED",file=sys.stderr);return 1
    return 0
if __name__=="__main__":sys.exit(main())
