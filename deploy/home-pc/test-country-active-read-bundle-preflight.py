#!/usr/bin/env python3
"""Offline tests against exact 164-migration source exports; no database."""
import copy
import importlib.util
import os
from pathlib import Path
import sys
import subprocess
import shutil
import tempfile
import unittest
from historical_country_fixture import select_historical_fixture

HERE = Path(__file__).parent
spec = importlib.util.spec_from_file_location("active_review", HERE / "country-active-read-bundle-preflight.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class ActiveReadBundleTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.work = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.work.cleanup)
        explicit = os.environ.get("USD_ACTIVE_CANDIDATE_MIGRATIONS")
        cls.source = select_historical_fixture(
            Path(explicit) if explicit is not None else HERE.parent.parent / "backend/prisma/migrations",
            Path(cls.work.name), explicit=explicit is not None,
        )
        cls.rows, cls.lock = m.filesystem_snapshot(cls.source)
        cls.full_judge_rows = None
        original = cls.rows[:m.base.PREDECESSOR_COUNT]
        if len(cls.rows) == m.FULL_COUNT:
            m.classify(original, cls.rows, cls.lock, cls.lock)
        else:
            judge_spec = importlib.util.spec_from_file_location("judge_review_for_active_fixture",HERE / "country-judge-inspection-bundle-preflight.py")
            judge = importlib.util.module_from_spec(judge_spec)
            judge_spec.loader.exec_module(judge)
            if len(cls.rows)==judge.FULL_COUNT:
                judge.classify(original,cls.rows,cls.lock,cls.lock)
            else:
                partner_spec=importlib.util.spec_from_file_location("combined_review_for_ten_fixture",HERE/"country-partner-proposal-bundle-preflight.py")
                partner=importlib.util.module_from_spec(partner_spec)
                partner_spec.loader.exec_module(partner)
                if len(cls.rows)==partner.FULL_COUNT:
                    partner.classify(original,cls.rows,cls.lock,cls.lock,mode=partner.MODES[1])
                else:
                    review_spec=importlib.util.spec_from_file_location("central_review_for_prefix_fixture",HERE/"country-partner-central-review-bundle-preflight.py")
                    review=importlib.util.module_from_spec(review_spec)
                    review_spec.loader.exec_module(review)
                    review.classify(original,cls.rows,cls.lock,cls.lock)
                    with unittest.TestCase().assertRaises(partner.Refused):
                        partner.classify(original,cls.rows,cls.lock,cls.lock,mode=partner.MODES[1])
                with unittest.TestCase().assertRaises(judge.Refused):
                    judge.classify(original,cls.rows,cls.lock,cls.lock)
            with unittest.TestCase().assertRaises(m.Refused):
                m.classify(original,cls.rows,cls.lock,cls.lock)
            cls.full_judge_rows = cls.rows
            prefix = Path(cls.work.name) / "exact-164-prefix-fixture"
            prefix.mkdir()
            shutil.copyfile(cls.source / "migration_lock.toml", prefix / "migration_lock.toml")
            for name, *_ in cls.rows[:m.FULL_COUNT]:
                entry = prefix / name
                entry.mkdir()
                shutil.copyfile(cls.source / name / "migration.sql", entry / "migration.sql")
            cls.source = prefix
            cls.rows, prefix_lock = m.filesystem_snapshot(prefix)
            if prefix_lock != cls.lock or cls.rows != cls.full_judge_rows[:m.FULL_COUNT]:
                raise AssertionError("Exact ten-file prefix fixture changed during copy")
            m.classify(original,cls.rows,cls.lock,cls.lock)
        cls.nine = cls.rows[:-1]
        cls.old = cls.rows[:m.base.PREDECESSOR_COUNT]

    def test_full_judge_tree_never_admitted_by_ten_file_verifier(self):
        if self.full_judge_rows is None:
            self.skipTest("Exact earlier 164-file source export; no eleventh SQL")
        self.assertIn(len(self.full_judge_rows),(165,166,167))
        with self.assertRaises(m.Refused):
            self.classify(self.old,self.full_judge_rows)
        self.assertFalse(self.classify(self.old,self.rows)["admit_release"])

    def classify(self, old, rows, after_nine=False):
        result = m.classify(old, rows, self.lock, self.lock, after_nine=after_nine)
        for key in ("live_apply","admit_release","feature_activation","legacy_writer_rollback_verified",
                    "production_history_verified","restored_backup_rehearsed"):
            self.assertIs(result[key], False)
        return result

    def test_exact_full_and_explicit_incremental(self):
        full = self.classify(self.old, self.rows)
        self.assertEqual(full["predecessor_count"],154)
        self.assertEqual(full["candidate_count"],164)
        self.assertEqual(len(full["added"]),10)
        self.assertEqual(full["added"][-1]["sha256"],m.ACTIVE_PIN[-1])
        later = self.classify(self.nine, self.rows, True)
        self.assertEqual(later["predecessor_count"],163)
        self.assertEqual(later["candidate_count"],164)
        self.assertEqual(len(later["added"]),1)
        self.assertEqual(later["added"][0],full["added"][-1])

    def test_old_nine_profile_behavior_unchanged(self):
        self.assertEqual(m.base.classify(self.old,self.nine,self.lock,self.lock)["status"],
                         "NINE_SQL_FILES_MATCH_SOURCE_PINS")
        with self.assertRaises(m.Refused):
            m.base.classify(self.old,self.rows,self.lock,self.lock)
        for old,rows,mode in ((self.old,self.nine,False),(self.nine,self.rows,False),
                              (self.old,self.rows,True),(self.nine,self.nine,True)):
            with self.assertRaises(m.Refused):
                self.classify(old,rows,mode)

    def test_changed_historical_modes_blobs_and_suffix_refused(self):
        for index in (0,-2,-1):
            for slot,value in ((1,"100755"),(2,"f"*40),(3,"f"*64)):
                changed=list(self.rows)
                row=list(changed[index]);row[slot]=value;changed[index]=tuple(row)
                with self.assertRaises(m.Refused):
                    self.classify(self.old,changed)
                with self.assertRaises(m.Refused):
                    self.classify(self.nine,changed,True)
        changed=list(self.rows);changed.append(m.base.row("20261231103000_unreviewed","100644",b"SELECT 1;"))
        with self.assertRaises(m.Refused):
            self.classify(self.old,changed)

    def test_both_predecessors_modified_refused(self):
        changed=list(self.rows)
        changed[0]=m.base.row(changed[0][0],"100644",b"SELECT 1;")
        with self.assertRaises(m.Refused):
            self.classify(changed[:154],changed)
        changed=list(self.rows)
        changed[-2]=m.base.row(changed[-2][0],"100644",b"SELECT 2;")
        with self.assertRaises(m.Refused):
            self.classify(changed[:-1],changed,True)
        with self.assertRaises(m.Refused):
            m.classify(self.old,self.rows,self.lock,"f"*64)

    def histories(self):
        def row(item):
            return {"name":item[0],"checksum":item[-1],"finished":True,"rolledback":False,"digest":"a"*64}
        old={r[0]:row(r) for r in self.old}
        old[m.base.AUDIT_KEY]=copy.deepcopy(m.base.AUDIT_ROW)
        old[m.base.AUDIT_NAME]["digest"]=m.base.AUDIT_SUCCESS_DIGEST
        nine={**copy.deepcopy(old),**{r[0]:row(r) for r in m.base.PINS}}
        full={**copy.deepcopy(nine),m.ACTIVE_PIN[0]:row(m.ACTIVE_PIN)}
        return old,nine,full

    def test_exact_history_and_rollback_row_in_both_modes(self):
        old,nine,full=self.histories()
        self.assertTrue(m.verify_normalized_history(old,full,self.old))
        self.assertTrue(m.verify_normalized_history(nine,full,self.nine,after_nine=True))
        for mutate in (
            lambda d:d[m.ACTIVE_PIN[0]].update(checksum="f"*64),
            lambda d:d[m.ACTIVE_PIN[0]].update(rolledback=True),
            lambda d:d[m.ACTIVE_PIN[0]].update(finished=False),
            lambda d:d.pop(m.ACTIVE_PIN[0]),
            lambda d:d[m.base.PINS[-1][0]].update(checksum="f"*64),
            lambda d:d.pop(m.base.AUDIT_KEY),
            lambda d:d.update(extra={"checksum":"f"*64}),
        ):
            changed=copy.deepcopy(full);mutate(changed)
            with self.assertRaises(m.Refused):m.verify_normalized_history(old,changed,self.old)
            with self.assertRaises(m.Refused):m.verify_normalized_history(nine,changed,self.nine,after_nine=True)

    def test_history_must_preserve_existing_nine_rows(self):
        old,nine,full=self.histories()
        full[m.base.PINS[-1][0]]["digest"]="f"*64
        # A fresh full deployment may have any new-row finished digest; a
        # sequential release must preserve the already-existing nine rows.
        self.assertTrue(m.verify_normalized_history(old,full,self.old))
        with self.assertRaisesRegex(m.Refused,"NINE_FILE_HISTORICAL_ROW_CHANGED"):
            m.verify_normalized_history(nine,full,self.nine,after_nine=True)

    def test_exact_production_seed_config_and_test_fixture_modes(self):
        old={"config_sha256":m.base.CONFIG_SHA256,"lock_sha256":m.base.LOCK_SHA256,
             "seeds":{"seed.ts":m.base.SEED_SHA256,"test-seed.ts":m.base.TEST_SEED_BEFORE},
             "schema_sha256":"a"*64}
        nine=copy.deepcopy(old);nine["seeds"]["test-seed.ts"]=m.base.TEST_SEED_AFTER;nine["schema_sha256"]="b"*64
        active=copy.deepcopy(nine);active["schema_sha256"]="c"*64
        self.assertTrue(m.verify_prisma_companions(old,active)["config_unchanged"])
        self.assertTrue(m.verify_prisma_companions(nine,active,after_nine=True)["test_seed_unchanged"])
        for key in ("seed.ts","test-seed.ts"):
            changed=copy.deepcopy(active);changed["seeds"][key]="f"*64
            with self.assertRaises(m.Refused):m.verify_prisma_companions(nine,changed,after_nine=True)

    def test_real_offline_git_objects_verify_tenth_mode_and_exact_tree(self):
        reader_path=Path(os.environ.get("USD_ACTIVE_REVIEWED_GIT_READER",HERE/"reviewed-complex-plan.py"))
        spec=importlib.util.spec_from_file_location("active_reviewed_git",reader_path)
        reader=importlib.util.module_from_spec(spec);spec.loader.exec_module(reader)
        with tempfile.TemporaryDirectory() as work:
            gitdir=Path(work)/"fixture.git"
            env={"PATH":"/usr/bin:/bin","HOME":work,"GIT_CONFIG_NOSYSTEM":"1",
                 "GIT_CONFIG_GLOBAL":"/dev/null","GIT_TERMINAL_PROMPT":"0"}
            def git(*args,data=b""):
                return subprocess.run(["/usr/bin/git","--git-dir",str(gitdir),*args],input=data,
                                      stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=env,check=True).stdout.strip()
            git("init","--bare","--quiet")
            lock=git("hash-object","-w","--stdin",data=(self.source/"migration_lock.toml").read_bytes())
            def tree(entries):
                return git("mktree",data=b"".join(mode+b" "+kind+b" "+oid+b"\t"+name+b"\n"
                           for mode,kind,oid,name in entries))
            dirs={}
            for name,mode,blob,_ in self.rows:
                actual=git("hash-object","-w","--stdin",data=(self.source/name/"migration.sql").read_bytes())
                self.assertEqual(actual.decode(),blob)
                dirs[name]=tree([(mode.encode(),b"blob",actual,b"migration.sql")])
            def commit(rows,flip=False):
                entries=[(b"100644",b"blob",lock,b"migration_lock.toml")]
                for name,_,blob,_ in rows:
                    oid=dirs[name]
                    if flip and name==m.ACTIVE_PIN[0]:
                        oid=tree([(b"100755",b"blob",blob.encode(),b"migration.sql")])
                    entries.append((b"040000",b"tree",oid,name.encode()))
                migrations=tree(entries)
                prisma=tree([(b"040000",b"tree",migrations,b"migrations")])
                backend=tree([(b"040000",b"tree",prisma,b"prisma")])
                root=tree([(b"040000",b"tree",backend,b"backend")])
                payload=b"tree "+root+b"\nauthor Test <test@example.invalid> 1 +0000\ncommitter Test <test@example.invalid> 1 +0000\n\nFixture\n"
                sha=git("hash-object","-t","commit","-w","--stdin",data=payload)
                return sha.decode(),root.decode()
            prev,ptree=commit(self.old);nine,ntree=commit(self.nine);new,tree_id=commit(self.rows)
            bad,btree=commit(self.rows,True);objects=reader.GitObjects(gitdir)
            old,old_lock=m.git_snapshot(objects,prev,ptree)
            nine_rows,nine_lock=m.git_snapshot(objects,nine,ntree)
            new_rows,new_lock=m.git_snapshot(objects,new,tree_id)
            self.assertEqual(m.classify(old,new_rows,old_lock,new_lock)["candidate_count"],164)
            self.assertEqual(m.classify(nine_rows,new_rows,nine_lock,new_lock,after_nine=True)["predecessor_count"],163)
            with self.assertRaises(reader.Refused):m.git_snapshot(objects,bad,btree)
            with self.assertRaises(m.Refused):m.git_snapshot(objects,new,ptree)

    def test_existing_general_gate_rejects_exact_tenth(self):
        path=Path(os.environ.get("USD_ACTIVE_GENERAL_GATE",HERE/"safe-schema-migration.py"))
        spec=importlib.util.spec_from_file_location("active_general_gate",path)
        gate=importlib.util.module_from_spec(spec);sys.modules[spec.name]=gate;spec.loader.exec_module(gate)
        with self.assertRaises(ValueError):
            gate.check_additive_sql((self.source/m.ACTIVE_PIN[0]/"migration.sql").read_text())


if __name__ == "__main__":
    unittest.main()
