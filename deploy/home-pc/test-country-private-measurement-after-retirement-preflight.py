#!/usr/bin/env python3
"""Future exact retirement168→private169 source/object proofs only; no host or SQL."""
import copy
import importlib.util
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

HERE=Path(__file__).parent
spec=importlib.util.spec_from_file_location("measurement_after_retirement",HERE/"country-private-measurement-after-retirement-preflight.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class Ordered169PreflightTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.src=Path(os.environ["USD_MEASUREMENT_ORDERED_169_MIGRATIONS"])
        cls.rows,cls.lock=m.filesystem_snapshot(cls.src);cls.old=cls.rows[:-1];cls.old167=cls.old[:-1]
        cls.alt168=cls.old167+[m.PIN]
        cls.old_schema=Path(os.environ["USD_MEASUREMENT_ORDERED_168_SCHEMA"]).read_bytes()
        cls.new_schema=Path(os.environ["USD_MEASUREMENT_ORDERED_169_SCHEMA"]).read_bytes()
    def classify(self,old,new):
        result=m.classify(old,new,self.lock,self.lock)
        for k in ("live_apply","admit_release","feature_activation","automatic_167_to_169_authorized","combined_167_to_169_authorized",
                  "deployed_retirement_168_verified","legacy_writer_retirement_verified","foreign_write_rollback_boundary_closed","production_history_verified",
                  "restored_backup_rehearsed","legacy_writer_rollback_verified","future_169_native_ci_verified","country_legal_policy_verified",
                  "judge_measurement_authority_activation_verified","official_result_conversion_authorized","official_record_writer_authorized",
                  "registration_write_authorized","payment_authorized"):
            self.assertIs(result[k],False)
        self.assertIs(result["source_review_only"],True)
        return result
    def test_exact_only_retirement168_to169(self):
        r=self.classify(self.old,self.rows);self.assertEqual((r["predecessor_count"],r["candidate_count"]),(168,169))
        self.assertEqual(len(r["added"]),1);self.assertEqual(r["added"][0]["sha256"],m.PIN[-1])
        for old,new in ((self.old167,self.rows),(self.rows[:154],self.rows),(self.alt168,self.rows),
                         (self.alt168,self.alt168+[m.retirement.PIN]),(self.old,self.old),
                         (self.old,self.rows+[m.base.row("20261231108000_extra","100644",b"SELECT 1;")])):
            with self.assertRaises(ValueError):self.classify(old,new)
    def test_historical_profiles_remain_exact_and_reject_ordered169(self):
        # Both profiles still accept only their individually exact historic
        # source alternatives, never the full future ordered tree.
        self.assertEqual(m.retirement.classify(self.old167,self.old,self.lock,self.lock)["candidate_count"],168)
        self.assertEqual(m.alternative.classify(self.old167,self.alt168,self.lock,self.lock)["candidate_count"],168)
        for f,old in ((m.retirement.classify,self.old167),(m.alternative.classify,self.old167),(m.retirement.classify,self.old),(m.alternative.classify,self.alt168)):
            with self.assertRaises(ValueError):f(old,self.rows,self.lock,self.lock)
        with self.assertRaises(ValueError):m.retirement.previous.classify(self.rows[:166],self.rows,self.lock,self.lock,after_combined=True)
    def test_exact_order_bytes_modes_and_history_lock(self):
        for i in (0,-3,-2,-1):
            for slot,value in ((1,"100755"),(2,"e"*40),(3,"f"*64)):
                rows=list(self.rows);mutated=list(rows[i]);mutated[slot]=value;rows[i]=tuple(mutated)
                with self.assertRaises(ValueError):self.classify(self.old,rows)
        swapped=list(self.rows);swapped[-2:]=reversed(swapped[-2:])
        with self.assertRaises(ValueError):self.classify(self.old,swapped)
        with self.assertRaises(ValueError):m.classify(self.old,self.rows,self.lock,"a"*64)
    def test_schema_pair_and_exact_unchanged_companions(self):
        self.assertTrue(m.verify_schema_pair(self.old_schema,self.new_schema))
        for value in (self.new_schema+b" ",self.new_schema.replace(b"  year              Int\n",b"  year              Int                @unique\n",1)):
            with self.assertRaises(ValueError):m.verify_schema_pair(self.old_schema,value)
        old={"schema_sha256":m.OLD_SCHEMA_SHA256,"config_sha256":m.base.CONFIG_SHA256,"lock_sha256":m.base.LOCK_SHA256,"seeds":{"seed.ts":m.base.SEED_SHA256,"test-seed.ts":m.base.TEST_SEED_AFTER}}
        new={**copy.deepcopy(old),"schema_sha256":m.NEW_SCHEMA_SHA256}
        self.assertTrue(m.verify_prisma_companions(old,new)["config_unchanged"])
        for mutation in (lambda d:d.update(schema_sha256=m.ALTERNATIVE_SCHEMA_SHA256),
                         lambda d:d.update(config_sha256="b"*64),lambda d:d["seeds"].update(**{"test-seed.ts":"b"*64})):
            bad=copy.deepcopy(new);mutation(bad)
            with self.assertRaises(ValueError):m.verify_prisma_companions(old,bad)
    def test_exact_history_retirement_row_preserved_and_no_missing_audit(self):
        def row(r):return {"name":r[0],"checksum":r[-1],"finished":True,"rolledback":False,"digest":"a"*64}
        before={r[0]:row(r) for r in self.old};before[m.base.AUDIT_KEY]=copy.deepcopy(m.base.AUDIT_ROW);before[m.base.AUDIT_NAME]["digest"]=m.base.AUDIT_SUCCESS_DIGEST
        after={**copy.deepcopy(before),m.PIN[0]:row(m.PIN)}
        self.assertTrue(m.verify_normalized_history(before,after,self.old))
        for mutate in (lambda d:d.pop(m.PIN[0]),lambda d:d[m.PIN[0]].update(checksum="f"*64),lambda d:d[m.PIN[0]].update(rolledback=True),
                       lambda d:d[m.retirement.PIN[0]].update(digest="f"*64),lambda d:d.pop(m.base.AUDIT_KEY),lambda d:d.update(extra={})):
            changed=copy.deepcopy(after);mutate(changed)
            with self.assertRaises(ValueError):m.verify_normalized_history(before,changed,self.old)
        invalid=copy.deepcopy(before);invalid[m.retirement.PIN[0]]["checksum"]="f"*64
        matched={**copy.deepcopy(invalid),m.PIN[0]:row(m.PIN)}
        with self.assertRaises(ValueError):m.verify_normalized_history(invalid,matched,self.old)
    def test_ordinary_parser_refuses_both_complex_migrations(self):
        spec=importlib.util.spec_from_file_location("ordered169_ordinary",HERE/"safe-schema-migration.py")
        gate=importlib.util.module_from_spec(spec);sys.modules[spec.name]=gate;spec.loader.exec_module(gate)
        for pin in (m.retirement.PIN,m.PIN):
            with self.assertRaises(ValueError):gate.check_additive_sql((self.src/pin[0]/"migration.sql").read_text())
    def test_exact_git_object_source_and_schema_pair(self):
        reader_path=HERE/"reviewed-complex-plan.py";spec=importlib.util.spec_from_file_location("country_ordered169_git",reader_path)
        reader=importlib.util.module_from_spec(spec);spec.loader.exec_module(reader)
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp);gitdir=path/".git"
            def git(*args):return subprocess.check_output(["git","-C",str(path),*args],text=True).strip()
            git("init","-q");git("config","user.name","Synthetic QA");git("config","user.email","qa@example.invalid")
            prisma=path/"backend/prisma";migrations=prisma/"migrations";migrations.mkdir(parents=True)
            (migrations/"migration_lock.toml").write_bytes((self.src/"migration_lock.toml").read_bytes())
            (prisma/"schema.prisma").write_bytes(self.old_schema)
            for row in self.old:
                p=migrations/row[0];p.mkdir();(p/"migration.sql").write_bytes((self.src/row[0]/"migration.sql").read_bytes())
            git("add",".");git("commit","-qm","synthetic exact retirement168")
            old=git("rev-parse","HEAD");oldtree=git("rev-parse","HEAD^{tree}")
            p=migrations/m.PIN[0];p.mkdir();(p/"migration.sql").write_bytes((self.src/m.PIN[0]/"migration.sql").read_bytes())
            (prisma/"schema.prisma").write_bytes(self.new_schema);git("add",".");git("commit","-qm","synthetic exact future169")
            new=git("rev-parse","HEAD");newtree=git("rev-parse","HEAD^{tree}")
            objects=reader.GitObjects(gitdir)
            old_rows,ol=m.git_snapshot(objects,old,oldtree);new_rows,nl=m.git_snapshot(objects,new,newtree)
            self.assertEqual(old_rows,self.old);self.assertEqual(new_rows,self.rows);self.assertEqual(ol,nl)
            self.assertEqual(self.classify(old_rows,new_rows)["status"],"EXACT_RETIREMENT_168_TO_MEASUREMENT_169_SOURCE_ONLY")
            with self.assertRaises(ValueError):m.git_snapshot(objects,old,newtree)
if __name__=="__main__":unittest.main()
