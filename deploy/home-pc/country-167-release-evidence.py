#!/usr/bin/env python3
"""Offline exact 167 plan/evidence shape review. NEVER a live permit or executor."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys
import time
import types

HERE=Path(__file__).parent
PROFILE="country-167-reviewed-plan-hold-v1"
PURPOSE="usd.country-167.restore-evidence-shape.v1"
PROFILE_SHA="e9a2422bfe8dc0d1da798d1e182e2cf07bd52d27e2dfd050c84b1470dcee60e4"
PLANNER_SHA="38ad9e158f24f47eacea752e8f89e11c9305c67f13a7cd84c87e16ec2e43f7ec"
BUDGET_SHA="dff42c063ca6af1aa7eccf999fa2752b7b0554355283a04acf9d697eb6201bb8"
MAINTENANCE_SHA="afe2ada679de61d1001360e16ccb1063cd068880630a497a721dd3c92ddf85b0"
RECOVERY_LIBRARY_SHA="14b341f7f67f7912205e1614bdb2f2893c62196509458b0a88b7d917fe5d54e2"
DATA_CHECK_SHA="b2c373d1b11f5948deedeae13e7486a9be081c5b1a8ee2fe3e9c1cf8859310f8"
CANDIDATE_SCHEMA_SHA="1d9765172ad428d1366bdc57e9902310864305f6cd8c5aca3226f77d5f3e3c64"
SHA=re.compile(r"[a-f0-9]{40}")
HEX=re.compile(r"[a-f0-9]{64}")
NONCE=re.compile(r"[a-f0-9]{32}")
MODES=("154-to-167","166-to-167")
WRITER_TESTS=("legacy_registration","legacy_inspection","legacy_result","legacy_admin_deletion","legacy_historical_import_reset","legacy_stage_resolution","legacy_session_and_profile","foreign_scope_denied")
BACKEND_GATES=("USD_ENTRY_FEES_ENABLED","USD_FOREIGN_SEASON_DRAFT_RELEASE","USD_FOREIGN_STAGE_DRAFT_RELEASE","USD_FOREIGN_STAGE_DRAFT_EDIT_RELEASE","USD_PUBLIC_SCOPE_PREVIEW_RELEASE","USD_PUBLIC_CALENDAR_RELEASE","USD_PUBLIC_CALENDAR_SERIES_CODES","USD_PUBLIC_PERFORMANCE_RELEASE","USD_PUBLIC_PERFORMANCE_SERIES_CODES","USD_REGIONAL_STAFF_DURABLE_HOLD","USD_REGIONAL_STAFF_ACTIVE_READ","USD_REGIONAL_STAFF_ACTIVE_READ_RELEASE_SHA","USD_REGIONAL_JUDGE_INSPECTION_CREATE","USD_REGIONAL_JUDGE_INSPECTION_RELEASE_SHA","USD_PARTNER_EVENT_DRAFT_RELEASE","USD_PARTNER_EVENT_DRAFT_RELEASE_SHA","USD_PARTNER_PROPOSAL_REVIEW_RELEASE","USD_PARTNER_PROPOSAL_REVIEW_RELEASE_SHA","USD_VENUE_LAN_MODE")
FRONTEND_GATES=("VITE_USD_PUBLIC_CALENDAR_RELEASE","VITE_USD_PUBLIC_PERFORMANCE_RELEASE","VITE_USD_REGIONAL_STAFF_ACTIVE_READ_RELEASE","VITE_USD_REGIONAL_JUDGE_INSPECTION_CREATE_RELEASE","VITE_USD_PARTNER_EVENT_DRAFT_RELEASE","VITE_USD_PARTNER_PROPOSAL_REVIEW_RELEASE")
EMPTY_TABLES=("SeasonEligibleCountry","UserSeriesRoleGrant","UserStageRoleGrant","CountryEntryFeeTariffVersion","StageEntryFeeTariffVersion","CountryEntryFeeTariffCurrent","StageEntryFeeTariffCurrent","EntryFeeTariffOperation","EntryFeeParticipationCycle","EntryFeeAssessment","EntryFeeCycleState","EntryFeeReceipt","RegionalStaffAssignmentDraft","RegionalStaffActivationHold","RegionalStaffReadAuthority","RegionalJudgeInspectionAuthority","PartnerEventDraftAuthority","PartnerEventDraftProposal","PartnerEventDraftOperation","PartnerEventDraftReview")
REGISTRY={"countries":{"RU":{"enabled":True,"currency":"RUB","exponent":None},"KZ":{"enabled":False,"currency":"KZT","exponent":None}},"series":{"RU":{"enabled":True,"country":"RU","kind":"NATIONAL"},"KZ":{"enabled":False,"country":"KZ","kind":"NATIONAL"},"INT":{"enabled":False,"country":None,"kind":"INTERNATIONAL"}}}
DORMANT_CHECKS=("old_rows_preserved","all_legacy_users_mode_legacy_ru","all_authority_markers_null","legacy_provenance_fields_null","both_season_year_unique_indexes_present","duplicate_year_rejected","immutable_and_antitruncate_triggers_enabled","all_new_constraints_validated","audit_operation_index_unique","least_privileged_application_role","fixed_trusted_search_path","no_trigger_disable_authority")
SECTIONS=("source","controllers","budget","maintenance","database","backups","writer_rehearsal","dormancy")
class Refused(ValueError): pass
def require(value,reason):
    if not value: raise Refused(reason)
def canonical(value):return json.dumps(value,sort_keys=True,separators=(",",":"),ensure_ascii=True,allow_nan=False).encode("ascii")
def digest(value):return hashlib.sha256(canonical(value)).hexdigest()
def hash_ok(value):return type(value) is str and HEX.fullmatch(value) is not None
def sha_ok(value):return type(value) is str and SHA.fullmatch(value) is not None
def exact(value,keys,reason):
    require(type(value) is dict and set(value)==set(keys),reason);return value
def int_ok(value,lo,hi):return type(value) is int and lo<=value<=hi
def checks(value,names,reason):
    exact(value,names,reason);require(all(x is True for x in value.values()),reason)
def hashes(value,names,reason):
    exact(value,names,reason);require(all(hash_ok(x) for x in value.values()),reason)
def read_regular(path,maximum):
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    with os.fdopen(fd,"rb") as stream:
        st=os.fstat(stream.fileno());require(stat.S_ISREG(st.st_mode) and 0<st.st_size<=maximum,"UNTRUSTED_INPUT_FILE")
        data=stream.read(maximum+1);after=os.fstat(stream.fileno())
        require(len(data)==st.st_size==after.st_size and st.st_mtime_ns==after.st_mtime_ns and st.st_ctime_ns==after.st_ctime_ns,"INPUT_FILE_CHANGED")
    return data
def pinned_module(filename,expected):
    path=HERE/filename;raw=read_regular(path,256*1024)
    require(hashlib.sha256(raw).hexdigest()==expected,"UNTRUSTED_FIXED_MODULE")
    module=types.ModuleType(filename);module.__file__=str(path)
    exec(compile(raw,str(path),"exec"),module.__dict__);return module
def load_modules():
    return pinned_module("country-partner-central-review-bundle-preflight.py",PROFILE_SHA),pinned_module("reviewed-complex-plan.py",PLANNER_SHA)
def validate_snapshot(snap,rows):
    exact(snap,("commit","tree","prisma_tree","migrations","schema_sha256","config_sha256","lock_sha256","seeds","classifications"),"INVALID_EXACT_SOURCE_SNAPSHOT")
    require(all(sha_ok(snap[k]) for k in ("commit","tree","prisma_tree")) and all(hash_ok(snap[k]) for k in ("schema_sha256","config_sha256","lock_sha256")),"INVALID_EXACT_SOURCE_HASH")
    exact(snap["seeds"],("seed.ts","test-seed.ts"),"INVALID_SEED_HASHES")
    require(all(hash_ok(v) for v in snap["seeds"].values()),"INVALID_SEED_HASHES")
    require(snap["migrations"]==[{"name":r[0],"sha256":r[-1]} for r in rows],"SOURCE_MANIFEST_CROSSCHECK_MISMATCH")
    exact(snap["classifications"],[r[0] for r in rows],"INVALID_SOURCE_CLASSIFICATION")
    for row in snap["classifications"].values():
        exact(row,("dollar","trigger_or_function","backfill"),"INVALID_SOURCE_CLASSIFICATION")
        require(all(type(v) is bool for v in row.values()),"INVALID_SOURCE_CLASSIFICATION")
def validate_oci(oci):
    exact(oci,("old","new"),"INVALID_IMMUTABLE_IMAGE_ROOTS")
    for phase in ("old","new"):
        exact(oci[phase],("api","frontend"),"INVALID_IMMUTABLE_IMAGE_ROOTS")
        for svc,value in oci[phase].items():
            require(type(value) is str and re.fullmatch("ghcr.io/kolyagazha89/usd-2\\.0-"+svc+"@sha256:[a-f0-9]{64}",value),"INVALID_IMMUTABLE_IMAGE_ROOTS")
    require(len({v for pair in oci.values() for v in pair.values()})==4,"REUSED_IMAGE_ROOT")
def build_plan(profile,objects,mode,old_commit,old_tree,new_commit,new_tree,schema_pin,oci):
    require(mode in MODES and all(sha_ok(v) for v in (old_commit,old_tree,new_commit,new_tree,schema_pin)) and old_commit!=new_commit and old_tree!=new_tree,"INVALID_EXACT_RELEASE_SCOPE")
    old,old_lock=profile.git_snapshot(objects,old_commit,old_tree);new,new_lock=profile.git_snapshot(objects,new_commit,new_tree)
    before=objects.snapshot_commit(old_commit,old_tree);after=objects.snapshot_commit(new_commit,new_tree)
    require((before["commit"],before["tree"],after["commit"],after["tree"])==(old_commit,old_tree,new_commit,new_tree),"SOURCE_IDENTITY_MISMATCH")
    validate_snapshot(before,old);validate_snapshot(after,new)
    require(before["prisma_tree"]==schema_pin and before["prisma_tree"]!=after["prisma_tree"],"EXACT_PREDECESSOR_SCHEMA_PIN_MISMATCH")
    require(after["schema_sha256"]==CANDIDATE_SCHEMA_SHA,"UNREVIEWED_167_SCHEMA_BYTES")
    review=profile.classify(old,new,old_lock,new_lock,after_combined=mode==MODES[1])
    companions=profile.verify_prisma_companions(before,after,after_combined=mode==MODES[1])
    validate_oci(oci)
    compact=lambda s:{k:v for k,v in s.items() if k!="classifications"}
    return {"version":1,"profile":PROFILE,"profile_sha":PROFILE_SHA,"planner_sha":PLANNER_SHA,"budget_helper_sha":BUDGET_SHA,
            "mode":mode,"old":compact(before),"new":compact(after),"old_rows":[list(r) for r in old],"new_rows":[list(r) for r in new],
            "predecessor_schema_pin":schema_pin,"oci":oci,"source_review":review,"prisma_companions":companions,
            "scope":{"plan_only":True,"release_authorized":False,"admit_release":False,"live_apply":False,"feature_activation":False}}
def validate_source(s,p):
    exact(s,("main_sha","deployed_sha","schema_pin","source_review_sha","ci_sha","test_seed_unreachable_in_runtime_sha","signed_images"),"MISSING_EXACT_SOURCE_EVIDENCE")
    require((s["main_sha"],s["deployed_sha"],s["schema_pin"])==(p["new"]["commit"],p["old"]["commit"],p["predecessor_schema_pin"]),"SOURCE_EVIDENCE_SCOPE_MISMATCH")
    require(all(hash_ok(s[k]) for k in ("source_review_sha","ci_sha","test_seed_unreachable_in_runtime_sha")),"MISSING_SOURCE_EVIDENCE_DIGEST")
    exact(s["signed_images"],("old","new"),"MISSING_IMAGE_SIGNATURE_EVIDENCE")
    ids=[]
    for phase in ("old","new"):
        exact(s["signed_images"][phase],("api","frontend"),"MISSING_IMAGE_SIGNATURE_EVIDENCE")
        for svc,item in s["signed_images"][phase].items():
            exact(item,("oci","image_id","revision","signature_receipt_sha"),"MISSING_IMAGE_SIGNATURE_EVIDENCE")
            require(item["oci"]==p["oci"][phase][svc] and item["revision"]==p[phase]["commit"] and type(item["image_id"]) is str and re.fullmatch(r"sha256:[a-f0-9]{64}",item["image_id"]) and hash_ok(item["signature_receipt_sha"]),"IMAGE_SIGNATURE_EVIDENCE_SCOPE_MISMATCH")
            ids.append(item["image_id"])
    require(len(set(ids))==4,"REUSED_IMAGE_ID")
def validate_controllers(c):
    exact(c,("package_sha","package_manifest","host_adapter_sha","lab_adapter_sha","country_profile_sha","independent_review_sha","ordinary_parser_refusal_sha","cross_controller_budget_integration_sha","maintenance_begin_clear_tests_sha","post_sql_app_recovery_adapter_tests_sha","failure_injection_tests_sha","all_safety_checks"),"MISSING_REVIEWED_CONTROLLER_EVIDENCE")
    require(c["country_profile_sha"]==PROFILE_SHA and all(hash_ok(c[k]) for k in c if k not in ("all_safety_checks","package_manifest")),"CONTROLLER_PROFILE_OR_DIGEST_MISMATCH")
    package=c["package_manifest"]
    hashes(package,("host_adapter","lab_adapter","country_db_semantic_profile","source_profile","trusted_git_reader","budget_helper","maintenance_flag","app_recovery_library","post_sql_app_recovery_adapter","data_check"),"MISSING_EXACT_CONTROLLER_PACKAGE_MANIFEST")
    require(c["package_sha"]==digest(package) and package["host_adapter"]==c["host_adapter_sha"] and package["lab_adapter"]==c["lab_adapter_sha"] and package["source_profile"]==PROFILE_SHA and package["trusted_git_reader"]==PLANNER_SHA and package["budget_helper"]==BUDGET_SHA and package["maintenance_flag"]==MAINTENANCE_SHA and package["app_recovery_library"]==RECOVERY_LIBRARY_SHA and package["data_check"]==DATA_CHECK_SHA,"CONTROLLER_PACKAGE_SCOPE_MISMATCH")
    checks(c["all_safety_checks"],("fixed_country_adapter","ordinary_parser_unchanged","budget_before_guard_and_copies","durable_guard_before_quiescence","evidence_bound_apply_hold","one_use_owner_approval","maintenance_nonce_begin_clear","post_sql_app_recovery_adapter","no_sql_replay_or_overwrite","no_activation_or_contract_drop"),"CONTROLLER_SAFETY_CHECK_MISSING")
def marker(m,p):
    exact(m,("version","candidate","previous","schema_pin","attempt","started_at"),"INVALID_BACKUP_BUDGET_MARKER")
    require(type(m["version"]) is int and m["version"]==1 and (m["candidate"],m["previous"],m["schema_pin"])==(p["new"]["commit"],p["old"]["commit"],p["predecessor_schema_pin"]) and int_ok(m["attempt"],1,2) and int_ok(m["started_at"],1,2**53),"BACKUP_BUDGET_SCOPE_MISMATCH")
def validate_budget(b,p,nonce,guard_at):
    exact(b,("nonce","helper_sha","marker","marker_sha","recent_reserved_count","prior_marker","safe_abort_receipt_sha","shared_lock_and_fsync_verified"),"MISSING_SHARED_BACKUP_BUDGET_EVIDENCE")
    require(b["nonce"]==nonce and b["helper_sha"]==BUDGET_SHA and b["shared_lock_and_fsync_verified"] is True and int_ok(b["recent_reserved_count"],1,3),"BACKUP_BUDGET_NOT_SHARED_OR_EXHAUSTED")
    marker(b["marker"],p);require(digest(b["marker"])==b["marker_sha"] and int_ok(b["marker"]["started_at"],max(1,guard_at-600),guard_at),"BACKUP_RESERVATION_NOT_BEFORE_GUARD")
    if b["marker"]["attempt"]==1:require(b["prior_marker"] is None and b["safe_abort_receipt_sha"] is None,"UNEXPECTED_RETRY_EVIDENCE")
    else:
        marker(b["prior_marker"],p);require(b["prior_marker"]["attempt"]==1 and int_ok(b["prior_marker"]["started_at"],max(1,b["marker"]["started_at"]-86400),b["marker"]["started_at"]) and b["recent_reserved_count"]>=2 and hash_ok(b["safe_abort_receipt_sha"]),"RETRY_WITHOUT_EXACT_SAFE_ABORT")
def validate_maintenance(m,nonce,guard_at,quiesced_at):
    exact(m,("nonce","marker_sha","state","planned_at","begin_receipt_sha","verified_clear_path_test_sha","clear_only_verified_readiness"),"MISSING_MAINTENANCE_EVIDENCE")
    expected=hashlib.sha256((nonce+"\n").encode("ascii")).hexdigest()
    require(m["nonce"]==nonce and m["marker_sha"]==expected and m["state"]=="planned" and int_ok(m["planned_at"],guard_at,quiesced_at) and hash_ok(m["begin_receipt_sha"]) and hash_ok(m["verified_clear_path_test_sha"]) and m["clear_only_verified_readiness"] is True,"MAINTENANCE_SCOPE_OR_CLEAR_PROOF_MISMATCH")
def validate_database(profile,d,p):
    exact(d,("identity_sha","postgres_major","history_before","history_after","source_old_rows_sha","restored_old_rows_sha","migrated_old_rows_sha","rollback_old_rows_sha","candidate_schema_sha","source_logical_sha","restored_logical_sha","catalog_receipt_sha","no_active_writers","no_prepared_transactions"),"MISSING_DATABASE_RESTORE_EVIDENCE")
    require(type(d["postgres_major"]) is int and d["postgres_major"]==18 and d["no_active_writers"] is True and d["no_prepared_transactions"] is True,"WRITERS_OR_DATABASE_MAJOR_UNVERIFIED")
    require(d["candidate_schema_sha"]==p["new"]["schema_sha256"] and all(hash_ok(d[k]) for k in ("identity_sha","source_old_rows_sha","restored_old_rows_sha","migrated_old_rows_sha","rollback_old_rows_sha","source_logical_sha","restored_logical_sha","catalog_receipt_sha")),"DATABASE_DIGEST_OR_SCHEMA_MISMATCH")
    require(len({d[k] for k in ("source_old_rows_sha","restored_old_rows_sha","migrated_old_rows_sha","rollback_old_rows_sha")})==1 and d["source_logical_sha"]==d["restored_logical_sha"],"SOURCE_RESTORE_OR_OLD_ROWS_CHANGED")
    require(profile.verify_normalized_history(d["history_before"],d["history_after"],[tuple(r) for r in p["old_rows"]],after_combined=p["mode"]==MODES[1]) is True,"EXACT_NORMALIZED_HISTORY_REFUSED")
def validate_backups(b,d,nonce,quiesced_at,observed_at):
    exact(b,("nonce","backup_started_at","backup_completed_at","restored_at","postgres_sha","rustfs_sha","manifest_sha","restore_receipt_sha","source_logical_sha","media_restore_verified","copies"),"MISSING_FRESH_BACKUP_PAIR_EVIDENCE")
    require(b["nonce"]==nonce and int_ok(b["backup_started_at"],quiesced_at,observed_at) and int_ok(b["backup_completed_at"],b["backup_started_at"],observed_at) and int_ok(b["restored_at"],b["backup_completed_at"],observed_at) and b["source_logical_sha"]==d["source_logical_sha"] and b["media_restore_verified"] is True,"BACKUP_NOT_FRESH_OR_RESTORED")
    require(all(hash_ok(b[k]) for k in ("postgres_sha","rustfs_sha","manifest_sha","restore_receipt_sha")),"BACKUP_DIGEST_MISSING")
    expected_manifest=hashlib.sha256((b["postgres_sha"]+"  postgres.dump\n"+b["rustfs_sha"]+"  rustfs.tar\n").encode("ascii")).hexdigest()
    require(b["manifest_sha"]==expected_manifest,"BACKUP_MANIFEST_MISMATCH")
    exact(b["copies"],("system","second_disk"),"BACKUP_PAIR_MISSING")
    for item in b["copies"].values():
        exact(item,("device_identity_sha","postgres_sha","rustfs_sha","manifest_sha","readback_verified"),"BACKUP_PAIR_MISSING")
        require(hash_ok(item["device_identity_sha"]) and item["readback_verified"] is True and all(item[k]==b[k] for k in ("postgres_sha","rustfs_sha","manifest_sha")),"BACKUP_PAIR_MISMATCH")
    require(b["copies"]["system"]["device_identity_sha"]!=b["copies"]["second_disk"]["device_identity_sha"],"BACKUP_PAIR_DEVICE_COLLISION")
def validate_writers(w,s,d,restored_at,observed_at):
    exact(w,("isolated","synthetic_mutations_only","real_old_rows_sha","phases"),"MISSING_AUTHENTICATED_ROLLBACK_EVIDENCE")
    require(w["isolated"] is True and w["synthetic_mutations_only"] is True and w["real_old_rows_sha"]==d["source_old_rows_sha"],"WRITER_REHEARSAL_SCOPE_MISMATCH")
    require(type(w["phases"]) is list and len(w["phases"])==3,"OLD_NEW_OLD_REQUIRED")
    previous=restored_at;receipts=set()
    for (phase,label),x in zip((("old","OLD_BEFORE"),("new","NEW_AFTER"),("old","OLD_AFTER")),w["phases"]):
        exact(x,("phase","started_at","finished_at","phase_receipt_sha","revision","api_image_id","frontend_image_id","authenticated","scenarios"),"MISSING_AUTHENTICATED_WRITER_PHASE")
        require(x["phase"]==label and int_ok(x["started_at"],previous,observed_at) and int_ok(x["finished_at"],x["started_at"],observed_at) and hash_ok(x["phase_receipt_sha"]) and x["phase_receipt_sha"] not in receipts,"WRITER_PHASE_ORDER_OR_RECEIPT_MISMATCH")
        previous=x["finished_at"];receipts.add(x["phase_receipt_sha"])
        expected=s["signed_images"][phase]
        require(x["revision"]==expected["api"]["revision"] and x["api_image_id"]==expected["api"]["image_id"] and x["frontend_image_id"]==expected["frontend"]["image_id"] and x["authenticated"] is True,"WRITER_IMAGE_OR_AUTHENTICATION_MISMATCH")
        exact(x["scenarios"],WRITER_TESTS,"MISSING_AUTHENTICATED_WRITER_SCENARIO_RECEIPT")
        for receipt in x["scenarios"].values():
            exact(receipt,("passed","receipt_sha"),"MISSING_AUTHENTICATED_WRITER_SCENARIO_RECEIPT")
            require(receipt["passed"] is True and hash_ok(receipt["receipt_sha"]),"AUTHENTICATED_WRITER_SCENARIO_FAILED")
def validate_dormancy(d):
    exact(d,("backend_gates","frontend_gates","registry","empty_table_counts","checks","existing_market_configuration_unchanged"),"MISSING_DORMANT_167_EVIDENCE")
    for gates,expected in ((d["backend_gates"],BACKEND_GATES),(d["frontend_gates"],FRONTEND_GATES)):
        exact(gates,expected,"MISSING_EXPLICIT_GATE_STATE")
        require(all(v in (None,"") or k in ("USD_ENTRY_FEES_ENABLED","USD_VENUE_LAN_MODE") and v in ("0","false") for k,v in gates.items()),"REGIONAL_FEATURE_GATE_NOT_DORMANT")
    require(canonical(d["registry"])==canonical(REGISTRY),"REGISTRY_SEED_STATE_MISMATCH")
    exact(d["empty_table_counts"],EMPTY_TABLES,"EMPTY_LEDGER_SET_INCOMPLETE")
    require(all(type(v) is int and v==0 for v in d["empty_table_counts"].values()),"NEW_LEDGER_NOT_EMPTY")
    checks(d["checks"],DORMANT_CHECKS,"DORMANT_SCHEMA_CHECK_MISSING")
    require(d["existing_market_configuration_unchanged"] is True,"UNRELATED_MARKET_CONFIGURATION_CHANGED")
def validate_plan_shape(profile,p):
    exact(p,("version","profile","profile_sha","planner_sha","budget_helper_sha","mode","old","new","old_rows","new_rows","predecessor_schema_pin","oci","source_review","prisma_companions","scope"),"INVALID_COUNTRY_167_PLAN")
    require(type(p["version"]) is int and p["version"]==1 and p["profile"]==PROFILE and p["profile_sha"]==PROFILE_SHA and p["planner_sha"]==PLANNER_SHA and p["budget_helper_sha"]==BUDGET_SHA and p["mode"] in MODES,"UNREVIEWED_COUNTRY_167_PLAN_PROFILE")
    require(canonical(p["scope"])==canonical({"plan_only":True,"release_authorized":False,"admit_release":False,"live_apply":False,"feature_activation":False}),"INVALID_PLAN_ONLY_SCOPE")
    rows={}
    for phase in ("old","new"):
        snap=exact(p[phase],("commit","tree","prisma_tree","migrations","schema_sha256","config_sha256","lock_sha256","seeds"),"INVALID_BOUND_SOURCE")
        raw=p[phase+"_rows"];require(type(raw) is list and all(type(r) is list and len(r)==4 and all(type(v) is str for v in r) for r in raw),"INVALID_BOUND_MIGRATION_MANIFEST")
        rows[phase]=[tuple(r) for r in raw]
        require(all(sha_ok(snap[k]) for k in ("commit","tree","prisma_tree")) and all(hash_ok(snap[k]) for k in ("schema_sha256","config_sha256","lock_sha256")) and snap["migrations"]==[{"name":r[0],"sha256":r[-1]} for r in rows[phase]],"BOUND_SOURCE_MANIFEST_MISMATCH")
    require(p["old"]["prisma_tree"]==p["predecessor_schema_pin"] and all(p["old"][k]!=p["new"][k] for k in ("commit","tree","prisma_tree")) and p["new"]["schema_sha256"]==CANDIDATE_SCHEMA_SHA,"BOUND_SCHEMA_OR_PIN_MISMATCH")
    require(profile.classify(rows["old"],rows["new"],p["old"]["lock_sha256"],p["new"]["lock_sha256"],after_combined=p["mode"]==MODES[1])==p["source_review"],"BOUND_SOURCE_PROFILE_MISMATCH")
    require(profile.verify_prisma_companions(p["old"],p["new"],after_combined=p["mode"]==MODES[1])==p["prisma_companions"],"BOUND_PRISMA_COMPANION_MISMATCH")
    validate_oci(p["oci"])
def evaluate(profile,p,evidence=None,*,now=None):
    """Only validates shape of supplied evidence. Cannot authenticate it or grant authority."""
    validate_plan_shape(profile,p)
    now=int(time.time()) if now is None else now
    report={"profile":PROFILE,"status":"HOLD_NO_LIVE_CONTROLLER_ADMISSION","plan_sha":digest(p),"required_evidence_sections":list(SECTIONS),
            "evidence_shape_valid":False,"production_evidence_authenticated":False,"release_authorized":False,"admit_release":False,"live_apply":False,"feature_activation":False}
    if evidence is None:return report
    exact(evidence,("version","purpose","plan_sha","profile_sha","nonce","phase","guard_started_at","writers_quiesced_at","observed_at","expires_at",*SECTIONS),"MISSING_OR_UNEXPECTED_EVIDENCE_FIELD")
    require(type(evidence["version"]) is int and evidence["version"]==1 and evidence["purpose"]==PURPOSE and evidence["plan_sha"]==report["plan_sha"] and evidence["profile_sha"]==PROFILE_SHA and evidence["phase"]=="RESTORE_VERIFIED_HOLD" and type(evidence["nonce"]) is str and NONCE.fullmatch(evidence["nonce"]),"EVIDENCE_PLAN_OR_PHASE_MISMATCH")
    nonce=evidence["nonce"];guard_at=evidence["guard_started_at"];q=evidence["writers_quiesced_at"];obs=evidence["observed_at"];expires=evidence["expires_at"]
    require(type(now) is int and int_ok(guard_at,1,now) and int_ok(q,guard_at,now) and int_ok(obs,q,now) and now-obs<=600 and int_ok(expires,now+660,guard_at+5400),"EVIDENCE_EXPIRED_OR_WINDOW_INVALID")
    validate_source(evidence["source"],p);validate_controllers(evidence["controllers"]);validate_budget(evidence["budget"],p,nonce,guard_at)
    validate_maintenance(evidence["maintenance"],nonce,guard_at,q);validate_database(profile,evidence["database"],p)
    validate_backups(evidence["backups"],evidence["database"],nonce,q,obs);validate_writers(evidence["writer_rehearsal"],evidence["source"],evidence["database"],evidence["backups"]["restored_at"],obs);validate_dormancy(evidence["dormancy"])
    ehash=digest(evidence)
    # This is deliberately not the host permit schema, has no approval or
    # authority signature, and cannot be consumed by an executor.
    request={"purpose":"usd.country-167.one-use-apply-approval-request-only.v1","nonce":nonce,"plan_sha":report["plan_sha"],"evidence_sha":ehash,"package_sha":evidence["controllers"]["package_sha"],"candidate":p["new"]["commit"],"predecessor":p["old"]["commit"],"schema_pin":p["predecessor_schema_pin"],"expires_at":expires,"owner_confirmation_required":True,"one_use_required":True,"authorization":None}
    report.update(evidence_shape_valid=True,evidence_sha=ehash,approval_request=request,approval_request_sha=digest(request))
    return report
def main(argv=None):
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--git-dir",type=Path,required=True);parser.add_argument("--mode",choices=MODES,required=True)
    for k in ("old-commit","old-tree","new-commit","new-tree","schema-pin","old-api","old-frontend","new-api","new-frontend"):parser.add_argument("--"+k,required=True)
    parser.add_argument("--evidence",type=Path);args=parser.parse_args(argv)
    try:
        profile,planner=load_modules()
        objects=planner.GitObjects(args.git_dir.resolve(strict=True))
        plan=build_plan(profile,objects,args.mode,args.old_commit,args.old_tree,args.new_commit,args.new_tree,args.schema_pin,{"old":{"api":args.old_api,"frontend":args.old_frontend},"new":{"api":args.new_api,"frontend":args.new_frontend}})
        evidence=planner.decode_json(read_regular(args.evidence,1024*1024),canonical_only=True) if args.evidence else None
        print(json.dumps({"plan":plan,"review":evaluate(profile,plan,evidence)},indent=2,ensure_ascii=True))
    except (ValueError,OSError,TypeError,KeyError,AttributeError,RuntimeError,UnicodeError):
        print("COUNTRY_167_RELEASE_EVIDENCE_REFUSED_NO_ADMISSION",file=sys.stderr);return 1
    return 0
if __name__=="__main__":sys.exit(main())
