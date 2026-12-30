#!/usr/bin/env python3
"""Offline exact source/Prisma pair, no live database."""
import copy
import importlib.util
import os
from pathlib import Path
import sys
import subprocess
import tempfile
import unittest

HERE=Path(__file__).parent
spec=importlib.util.spec_from_file_location("measurement_alt",HERE/"country-private-measurement-alternative-preflight.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
RETIREMENT_PIN=("20261231106000_season_year_key_retirement","100644","7831b21ad1100875dd8fdf265699cb0dc69729d6","dea9d28cd84d897e9379e45e5ff04068f8c566fb6c347605da717395d53d0946")

class MeasurementAlternativeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.src=Path(os.environ["USD_MEASUREMENT_ALTERNATIVE_MIGRATIONS"])
        cls.rows,cls.lock=m.filesystem_snapshot(cls.src);cls.old=cls.rows[:-1]
    def classify(self,old,new):
        result=m.classify(old,new,self.lock,self.lock)
        for k in ("live_apply","admit_release","feature_activation","country_legal_policy_verified",
                  "judge_measurement_authority_activation_verified","official_result_conversion_authorized",
                  "official_record_writer_authorized","season_retirement_combination_authorized",
                  "legacy_writer_rollback_verified","restored_backup_rehearsed","deployed_predecessor_167_verified"):
            self.assertIs(result[k],False)
        self.assertIs(result["alternative_not_release_predecessor"],True)
        return result
    def test_exact_only_predecessor_and_alternative_exclusion(self):
        r=self.classify(self.old,self.rows);self.assertEqual(r["predecessor_count"],167);self.assertEqual(r["candidate_count"],168)
        self.assertEqual(len(r["added"]),1);self.assertEqual(r["added"][0]["sha256"],m.PIN[-1])
        retirement=self.old+[RETIREMENT_PIN];combined=retirement+[m.PIN]
        for old,new in ((self.rows[:154],self.rows),(self.rows[:166],self.rows),(self.old,self.old),
                        (self.old,retirement),(retirement,combined),(self.rows,combined),(self.old,combined)):
            with self.assertRaises(m.Refused):self.classify(old,new)
        with self.assertRaises(m.Refused):m.previous.classify(self.old[:166],self.rows,self.lock,self.lock,after_combined=True)
    def test_all_earlier_profiles_refuse_full_alternative(self):
        p=m.previous.partner
        with self.assertRaises(m.Refused):p.classify(self.rows[:154],self.rows,self.lock,self.lock,mode=p.MODES[1])
        with self.assertRaises(m.Refused):p.judge.classify(self.rows[:154],self.rows,self.lock,self.lock)
        with self.assertRaises(m.Refused):p.active.classify(self.rows[:154],self.rows,self.lock,self.lock)
        with self.assertRaises(m.Refused):p.base.classify(self.rows[:154],self.rows,self.lock,self.lock)
    def test_tampering_and_unreviewed_order(self):
        for i in (0,-3,-2,-1):
            for slot,value in ((1,"100755"),(2,"f"*40),(3,"f"*64)):
                rows=list(self.rows);row=list(rows[i]);row[slot]=value;rows[i]=tuple(row)
                with self.assertRaises(m.Refused):self.classify(self.old,rows)
        rows=list(self.rows);rows[-2:]=reversed(rows[-2:])
        with self.assertRaises(m.Refused):self.classify(self.old,rows)
        with self.assertRaises(m.Refused):self.classify(self.old,self.rows+[m.base.row("20261231108000_unknown","100644",b"SELECT 1;")])
    def test_schema_exact_and_season_unique_preserved(self):
        old=Path(os.environ["USD_MEASUREMENT_ALTERNATIVE_OLD_SCHEMA"]).read_bytes()
        new=Path(os.environ["USD_MEASUREMENT_ALTERNATIVE_NEW_SCHEMA"]).read_bytes()
        self.assertTrue(m.verify_schema_pair(old,new))
        with self.assertRaises(m.Refused):m.verify_schema_pair(old,new+b" ")
        with self.assertRaises(m.Refused):m.verify_schema_pair(old,new.replace(b"year              Int                @unique",b"year              Int",1))
        old_snap={"schema_sha256":m.OLD_SCHEMA_SHA256,"config_sha256":m.base.CONFIG_SHA256,"lock_sha256":m.base.LOCK_SHA256,"seeds":{"seed.ts":m.base.SEED_SHA256,"test-seed.ts":m.base.TEST_SEED_AFTER}}
        new_snap={**old_snap,"schema_sha256":m.NEW_SCHEMA_SHA256}
        self.assertTrue(m.verify_prisma_companions(old_snap,new_snap)["config_unchanged"])
    def test_exact_history_and_preserved_rows(self):
        def row(r):return {"name":r[0],"checksum":r[-1],"finished":True,"rolledback":False,"digest":"a"*64}
        old={r[0]:row(r) for r in self.old}
        old[m.base.AUDIT_KEY]=copy.deepcopy(m.base.AUDIT_ROW);old[m.base.AUDIT_NAME]["digest"]=m.base.AUDIT_SUCCESS_DIGEST
        final={**copy.deepcopy(old),m.PIN[0]:row(m.PIN)}
        self.assertTrue(m.verify_normalized_history(old,final,self.old))
        for mutate in (lambda d:d.pop(m.PIN[0]),lambda d:d[m.PIN[0]].update(checksum="f"*64),lambda d:d[m.PIN[0]].update(rolledback=True),lambda d:d.pop(m.base.AUDIT_KEY),lambda d:d[m.previous.REVIEW_PIN[0]].update(digest="f"*64),lambda d:d.update({RETIREMENT_PIN[0]:row(RETIREMENT_PIN)})):
            changed=copy.deepcopy(final);mutate(changed)
            with self.assertRaises(m.Refused):m.verify_normalized_history(old,changed,self.old)
    def test_exact_git_object_tree_and_mode(self):
        spec=importlib.util.spec_from_file_location("measurement_git_reader",HERE/"reviewed-complex-plan.py")
        reader=importlib.util.module_from_spec(spec);spec.loader.exec_module(reader)
        with tempfile.TemporaryDirectory() as work:
            gitdir=Path(work)/"fixture.git"
            env={"PATH":"/usr/bin:/bin","HOME":work,"GIT_CONFIG_NOSYSTEM":"1","GIT_CONFIG_GLOBAL":"/dev/null","GIT_TERMINAL_PROMPT":"0"}
            def git(*args,data=b""):
                return subprocess.run(["/usr/bin/git","--git-dir",str(gitdir),*args],input=data,stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=env,check=True).stdout.strip()
            git("init","--bare","--quiet")
            lock=git("hash-object","-w","--stdin",data=(self.src/"migration_lock.toml").read_bytes())
            def tree(entries):
                return git("mktree",data=b"".join(mode+b" "+kind+b" "+oid+b"\t"+name+b"\n" for mode,kind,oid,name in entries))
            dirs={}
            for name,mode,blob,_ in self.rows:
                actual=git("hash-object","-w","--stdin",data=(self.src/name/"migration.sql").read_bytes())
                self.assertEqual(actual.decode(),blob)
                dirs[name]=tree([(mode.encode(),b"blob",actual,b"migration.sql")])
            def commit(rows,flip=False):
                entries=[(b"100644",b"blob",lock,b"migration_lock.toml")]
                for name,_,blob,_ in rows:
                    oid=dirs[name]
                    if flip and name==m.PIN[0]:oid=tree([(b"100755",b"blob",blob.encode(),b"migration.sql")])
                    entries.append((b"040000",b"tree",oid,name.encode()))
                migrations=tree(entries);prisma=tree([(b"040000",b"tree",migrations,b"migrations")])
                backend=tree([(b"040000",b"tree",prisma,b"prisma")]);root=tree([(b"040000",b"tree",backend,b"backend")])
                payload=b"tree "+root+b"\nauthor Test <test@example.invalid> 1 +0000\ncommitter Test <test@example.invalid> 1 +0000\n\nFixture\n"
                return git("hash-object","-t","commit","-w","--stdin",data=payload).decode(),root.decode()
            prev,ptree=commit(self.old);new,ntree=commit(self.rows);bad,btree=commit(self.rows,True)
            objects=reader.GitObjects(gitdir)
            old,old_lock=m.git_snapshot(objects,prev,ptree);new_rows,new_lock=m.git_snapshot(objects,new,ntree)
            self.assertEqual(m.classify(old,new_rows,old_lock,new_lock)["candidate_count"],168)
            with self.assertRaises(reader.Refused):m.git_snapshot(objects,bad,btree)
            with self.assertRaises(m.Refused):m.git_snapshot(objects,new,ptree)
    def test_general_parser_refuses_exact_migration(self):
        spec=importlib.util.spec_from_file_location("measurement_general",HERE/"safe-schema-migration.py")
        gate=importlib.util.module_from_spec(spec);sys.modules[spec.name]=gate;spec.loader.exec_module(gate)
        with self.assertRaises(ValueError):gate.check_additive_sql((self.src/m.PIN[0]/"migration.sql").read_text())
if __name__=="__main__":unittest.main()
