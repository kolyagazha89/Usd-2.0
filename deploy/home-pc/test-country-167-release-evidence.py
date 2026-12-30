#!/usr/bin/env python3
"""Synthetic local Git objects and supplied evidence-shape only; no host or SQL."""
import copy
import hashlib
import importlib.util
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

HERE=Path(__file__).parent
spec=importlib.util.spec_from_file_location("country_167_release_evidence",HERE/"country-167-release-evidence.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
SRC=Path(os.environ.get("USD_COUNTRY_167_TEST_BACKEND",HERE.parent.parent/"backend"))
H=lambda c:c*64
NOW=1700001000
OCI={phase:{svc:f"ghcr.io/kolyagazha89/usd-2.0-{svc}@sha256:"+H(ch) for svc,ch in (("api",a),("frontend",b))} for phase,a,b in (("old","a","b"),("new","c","d"))}
class TestCountry167Evidence(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.profile,cls.planner=m.load_modules();cls.tmp=tempfile.TemporaryDirectory();cls.root=Path(cls.tmp.name)
        cls.git("init","-q");cls.git("config","user.name","Synthetic QA");cls.git("config","user.email","qa@example.invalid")
        prisma=cls.root/"backend/prisma";prisma.mkdir(parents=True)
        for name in ("seed.ts","test-seed.ts","schema.prisma"):shutil.copyfile(SRC/"prisma"/name,prisma/name)
        shutil.copyfile(SRC/"prisma7.config.ts",cls.root/"backend/prisma7.config.ts")
        migrations=prisma/"migrations";migrations.mkdir()
        shutil.copyfile(SRC/"prisma/migrations/migration_lock.toml",migrations/"migration_lock.toml")
        dirs=sorted(d for d in (SRC/"prisma/migrations").iterdir() if d.is_dir())
        assert len(dirs)==167
        for path in dirs[:154]:shutil.copytree(path,migrations/path.name)
        # Reconstruct the independently pinned exact *test fixture* predecessor
        # only for this synthetic local Git proof. Never use as host source.
        seed=(prisma/"test-seed.ts").read_text()
        seed=seed.replace("import {ensureRussianSeasonByYear} from '../src/common/season-year-scope';\n","").replace(
          "  const values={name:'USD 2026',status:'ACTIVE' as const,isActive:true,description:'Тестовый сезон USD 2.0 — постоянные dev/test данные.'};\n  const existingSeason=await ensureRussianSeasonByYear(prisma,{year:2026,...values});\n  const season=await prisma.season.update({where:{id:existingSeason.id},data:values});",
          "  const season = await prisma.season.upsert({\n    where: { year: 2026 },\n    update: { name: 'USD 2026', status: 'ACTIVE', isActive: true, description: 'Тестовый сезон USD 2.0 — постоянные dev/test данные.' },\n    create: { name: 'USD 2026', year: 2026, status: 'ACTIVE', isActive: true, description: 'Тестовый сезон USD 2.0 — постоянные dev/test данные.' },\n  });")
        assert hashlib.sha256(seed.encode()).hexdigest()==cls.profile.base.TEST_SEED_BEFORE
        (prisma/"test-seed.ts").write_text(seed);(prisma/"schema.prisma").write_text("model SyntheticOldSchema { id String @id }\n")
        cls.git("add",".");cls.git("commit","-qm","synthetic exact historic SQL and fixture")
        cls.old=cls.git("rev-parse","HEAD").strip();cls.oldtree=cls.git("rev-parse","HEAD^{tree}").strip();cls.pin=cls.git("rev-parse","HEAD:backend/prisma").strip()
        for path in dirs[154:166]:shutil.copytree(path,migrations/path.name)
        shutil.copyfile(SRC/"prisma/test-seed.ts",prisma/"test-seed.ts")
        (prisma/"schema.prisma").write_text("model Synthetic166Schema { id String @id }\n")
        cls.git("add",".");cls.git("commit","-qm","synthetic exact combined 166")
        cls.prior=cls.git("rev-parse","HEAD").strip();cls.priortree=cls.git("rev-parse","HEAD^{tree}").strip();cls.priorpin=cls.git("rev-parse","HEAD:backend/prisma").strip()
        shutil.copytree(dirs[-1],migrations/dirs[-1].name);shutil.copyfile(SRC/"prisma/schema.prisma",prisma/"schema.prisma")
        cls.git("add",".");cls.git("commit","-qm","synthetic exact 167")
        cls.new=cls.git("rev-parse","HEAD").strip();cls.newtree=cls.git("rev-parse","HEAD^{tree}").strip()
        cls.objects=cls.planner.GitObjects(cls.root/".git")
        cls.plan=m.build_plan(cls.profile,cls.objects,"154-to-167",cls.old,cls.oldtree,cls.new,cls.newtree,cls.pin,OCI)
        cls.incremental=m.build_plan(cls.profile,cls.objects,"166-to-167",cls.prior,cls.priortree,cls.new,cls.newtree,cls.priorpin,OCI)
    @classmethod
    def tearDownClass(cls):cls.tmp.cleanup()
    @classmethod
    def git(cls,*a):return subprocess.check_output(["git","-C",str(cls.root),*a],text=True)
    def evidence(self,p):
        old=p["old"];new=p["new"];nonce="a"*32;guard_at=NOW-300;quiesced_at=NOW-290
        def hist(row):return {"name":row[0],"checksum":row[-1],"finished":True,"rolledback":False,"digest":H("a")}
        before={r[0]:hist(r) for r in p["old_rows"]};before[self.profile.base.AUDIT_KEY]=copy.deepcopy(self.profile.base.AUDIT_ROW);before[self.profile.base.AUDIT_NAME]["digest"]=self.profile.base.AUDIT_SUCCESS_DIGEST
        after={**copy.deepcopy(before),**{r[0]:hist(r) for r in p["new_rows"][len(p["old_rows"]):]}}
        signed={phase:{svc:{"oci":p["oci"][phase][svc],"image_id":"sha256:"+H(ch),"revision":p[phase]["commit"],"signature_receipt_sha":H("e")} for svc,ch in (("api",a),("frontend",b))} for phase,a,b in (("old","1","2"),("new","3","4"))}
        marker={"version":1,"candidate":new["commit"],"previous":old["commit"],"schema_pin":p["predecessor_schema_pin"],"attempt":1,"started_at":guard_at-1}
        backup={"nonce":nonce,"backup_started_at":quiesced_at+10,"backup_completed_at":quiesced_at+20,"restored_at":quiesced_at+100,"postgres_sha":H("b"),"rustfs_sha":H("c"),"restore_receipt_sha":H("d"),"source_logical_sha":H("e"),"media_restore_verified":True}
        backup["manifest_sha"]=hashlib.sha256((backup["postgres_sha"]+"  postgres.dump\n"+backup["rustfs_sha"]+"  rustfs.tar\n").encode()).hexdigest()
        backup["copies"]={name:{"device_identity_sha":H(ch),"readback_verified":True,**{k:backup[k] for k in ("postgres_sha","rustfs_sha","manifest_sha")}} for name,ch in (("system","1"),("second_disk","2"))}
        controllers={k:H("f") for k in ("package_sha","host_adapter_sha","lab_adapter_sha","independent_review_sha","ordinary_parser_refusal_sha","cross_controller_budget_integration_sha","maintenance_begin_clear_tests_sha","post_sql_app_recovery_adapter_tests_sha","failure_injection_tests_sha")}
        package={"host_adapter":controllers["host_adapter_sha"],"lab_adapter":controllers["lab_adapter_sha"],"country_db_semantic_profile":H("9"),"source_profile":m.PROFILE_SHA,"trusted_git_reader":m.PLANNER_SHA,"budget_helper":m.BUDGET_SHA,"maintenance_flag":m.MAINTENANCE_SHA,"app_recovery_library":m.RECOVERY_LIBRARY_SHA,"post_sql_app_recovery_adapter":H("8"),"data_check":m.DATA_CHECK_SHA}
        controllers.update(package_manifest=package,package_sha=m.digest(package),country_profile_sha=m.PROFILE_SHA,all_safety_checks={k:True for k in ("fixed_country_adapter","ordinary_parser_unchanged","budget_before_guard_and_copies","durable_guard_before_quiescence","evidence_bound_apply_hold","one_use_owner_approval","maintenance_nonce_begin_clear","post_sql_app_recovery_adapter","no_sql_replay_or_overwrite","no_activation_or_contract_drop")})
        return {"version":1,"purpose":m.PURPOSE,"plan_sha":m.digest(p),"profile_sha":m.PROFILE_SHA,"nonce":nonce,"phase":"RESTORE_VERIFIED_HOLD","guard_started_at":guard_at,"writers_quiesced_at":quiesced_at,"observed_at":NOW-1,"expires_at":NOW+1800,
          "source":{"main_sha":new["commit"],"deployed_sha":old["commit"],"schema_pin":p["predecessor_schema_pin"],"source_review_sha":H("1"),"ci_sha":H("2"),"test_seed_unreachable_in_runtime_sha":H("3"),"signed_images":signed},
          "controllers":controllers,
          "budget":{"nonce":nonce,"helper_sha":m.BUDGET_SHA,"marker":marker,"marker_sha":m.digest(marker),"recent_reserved_count":1,"prior_marker":None,"safe_abort_receipt_sha":None,"shared_lock_and_fsync_verified":True},
          "maintenance":{"nonce":nonce,"marker_sha":hashlib.sha256((nonce+"\n").encode()).hexdigest(),"state":"planned","planned_at":guard_at+1,"begin_receipt_sha":H("1"),"verified_clear_path_test_sha":H("2"),"clear_only_verified_readiness":True},
          "database":{"identity_sha":H("a"),"postgres_major":18,"history_before":before,"history_after":after,"source_old_rows_sha":H("b"),"restored_old_rows_sha":H("b"),"migrated_old_rows_sha":H("b"),"rollback_old_rows_sha":H("b"),"candidate_schema_sha":new["schema_sha256"],"source_logical_sha":H("e"),"restored_logical_sha":H("e"),"catalog_receipt_sha":H("f"),"no_active_writers":True,"no_prepared_transactions":True},
          "backups":backup,
          "writer_rehearsal":{"isolated":True,"synthetic_mutations_only":True,"real_old_rows_sha":H("b"),"phases":[{"phase":label,"started_at":quiesced_at+110+i*20,"finished_at":quiesced_at+120+i*20,"phase_receipt_sha":H(str(i+1)),"revision":p[phase]["commit"],"api_image_id":signed[phase]["api"]["image_id"],"frontend_image_id":signed[phase]["frontend"]["image_id"],"authenticated":True,"scenarios":{k:{"passed":True,"receipt_sha":H("5")} for k in m.WRITER_TESTS}} for i,(phase,label) in enumerate((("old","OLD_BEFORE"),("new","NEW_AFTER"),("old","OLD_AFTER")))]},
          "dormancy":{"backend_gates":dict.fromkeys(m.BACKEND_GATES),"frontend_gates":dict.fromkeys(m.FRONTEND_GATES),"registry":copy.deepcopy(m.REGISTRY),"empty_table_counts":dict.fromkeys(m.EMPTY_TABLES,0),"checks":dict.fromkeys(m.DORMANT_CHECKS,True),"existing_market_configuration_unchanged":True}}
    def test_exact_git_source_pins_and_generic_seed_refusal(self):
        for p,count in ((self.plan,154),(self.incremental,166)):
            self.assertEqual(len(p["old_rows"]),count);self.assertEqual(len(p["new_rows"]),167)
            report=m.evaluate(self.profile,p,now=NOW);self.assertEqual(report["status"],"HOLD_NO_LIVE_CONTROLLER_ADMISSION");self.assertFalse(report["evidence_shape_valid"]);self.assertFalse(report["release_authorized"])
        with self.assertRaises(self.planner.Refused):self.planner.build_plan(self.objects.snapshot_commit(self.old,self.oldtree),self.objects.snapshot_commit(self.new,self.newtree),OCI["new"])
        with self.assertRaises((m.Refused,self.profile.Refused)):m.build_plan(self.profile,self.objects,"154-to-167",self.prior,self.priortree,self.new,self.newtree,self.priorpin,OCI)
    def test_full_and_incremental_only_shape_hold_even_perfect_synthetic_evidence(self):
        for p in (self.plan,self.incremental):
            evidence=self.evidence(p);report=m.evaluate(self.profile,p,evidence,now=NOW)
            self.assertTrue(report["evidence_shape_valid"])
            for key in ("production_evidence_authenticated","release_authorized","admit_release","live_apply","feature_activation"):self.assertIs(report[key],False)
            request=report["approval_request"];self.assertIsNone(request["authorization"]);self.assertTrue(request["one_use_required"]);self.assertEqual(request["evidence_sha"],m.digest(evidence));self.assertEqual(report["approval_request_sha"],m.digest(request))
    def test_source_plan_and_history_tampering_refused(self):
        for mutate in (
            lambda p:p.update(profile="generic"),
            lambda p:p.update(predecessor_schema_pin="f"*40),
            lambda p:p["new"].update(schema_sha256=H("f")),
            lambda p:p["new"]["seeds"].update(**{"test-seed.ts":H("f")}),
            lambda p:p["new_rows"][-1].__setitem__(3,H("f")),
            lambda p:p["scope"].update(live_apply=True),
            lambda p:p["oci"]["new"].update(api="ghcr.io/evil/image@sha256:"+H("f"))):
            p=copy.deepcopy(self.plan);mutate(p)
            with self.assertRaises((m.Refused,self.profile.Refused)):m.evaluate(self.profile,p,now=NOW)
        evidence=self.evidence(self.plan);evidence["database"]["history_after"][self.profile.REVIEW_PIN[0]]["checksum"]=H("f")
        with self.assertRaises((m.Refused,self.profile.Refused)):m.evaluate(self.profile,self.plan,evidence,now=NOW)
    def test_missing_or_mismatched_fresh_evidence_refused(self):
        mutations=(
          lambda e:e.pop("maintenance"),
          lambda e:e["source"].update(main_sha="f"*40),
          lambda e:e["source"]["signed_images"]["new"]["api"].update(image_id="sha256:"+H("1")),
          lambda e:e["controllers"].pop("post_sql_app_recovery_adapter_tests_sha"),
          lambda e:e["controllers"]["package_manifest"].update(maintenance_flag=H("f")),
          lambda e:e["writer_rehearsal"]["phases"][2].update(phase="OLD_BEFORE"),
          lambda e:e["controllers"]["all_safety_checks"].update(evidence_bound_apply_hold=False),
          lambda e:e["budget"].update(recent_reserved_count=4),
          lambda e:e["budget"]["marker"].update(started_at=NOW),
          lambda e:e["budget"]["marker"].update(attempt=2),
          lambda e:e["maintenance"].update(marker_sha=H("f")),
          lambda e:e["maintenance"].update(clear_only_verified_readiness=False),
          lambda e:e["database"].update(no_active_writers=False),
          lambda e:e["database"].update(migrated_old_rows_sha=H("f")),
          lambda e:e["database"]["history_after"].pop(self.profile.base.AUDIT_KEY),
          lambda e:e["backups"].update(backup_started_at=1),
          lambda e:e["backups"]["copies"]["second_disk"].update(device_identity_sha=H("1")),
          lambda e:e["backups"]["copies"]["second_disk"].update(rustfs_sha=H("f")),
          lambda e:e["writer_rehearsal"]["phases"][2].update(authenticated=False),
          lambda e:e["writer_rehearsal"]["phases"][1]["scenarios"]["legacy_inspection"].update(passed=False),
          lambda e:e["dormancy"]["backend_gates"].update(USD_REGIONAL_STAFF_ACTIVE_READ="active-readonly-v1"),
          lambda e:e["dormancy"]["frontend_gates"].pop(m.FRONTEND_GATES[0]),
          lambda e:e["dormancy"]["empty_table_counts"].update(RegionalStaffReadAuthority=1),
          lambda e:e["dormancy"]["checks"].update(both_season_year_unique_indexes_present=False),
          lambda e:e["dormancy"]["registry"]["countries"]["KZ"].update(enabled=True),
          lambda e:e.update(expires_at=NOW+10))
        for mutate in mutations:
            evidence=self.evidence(self.plan);mutate(evidence)
            with self.subTest(mutate=mutate),self.assertRaises((m.Refused,self.profile.Refused)):m.evaluate(self.profile,self.plan,evidence,now=NOW)
    def test_single_reviewed_retry_needs_original_marker_and_safe_abort(self):
        e=self.evidence(self.plan);b=e["budget"];b["prior_marker"]=copy.deepcopy(b["marker"]);b["marker"]["attempt"]=2;b["marker"]["started_at"]+=1;b["marker_sha"]=m.digest(b["marker"]);b["safe_abort_receipt_sha"]=H("f");b["recent_reserved_count"]=2
        self.assertTrue(m.evaluate(self.profile,self.plan,e,now=NOW)["evidence_shape_valid"])
        b["prior_marker"]["schema_pin"]="f"*40
        with self.assertRaises(m.Refused):m.evaluate(self.profile,self.plan,e,now=NOW)
if __name__=="__main__":unittest.main()
