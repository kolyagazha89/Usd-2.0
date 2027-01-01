#!/usr/bin/env python3
"""Offline exact source/objects, including separate partner alternative. No SQL."""
import copy
import importlib.util
import os
from pathlib import Path
import shutil
import sys
import subprocess
import tempfile
import unittest
from historical_country_fixture import select_historical_fixture

HERE=Path(__file__).parent
spec=importlib.util.spec_from_file_location("partner_review",HERE/"country-partner-proposal-bundle-preflight.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)


class PartnerBundleTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.work = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.work.cleanup)
        explicit = os.environ.get("USD_PARTNER_COMBINED_MIGRATIONS")
        cls.source = select_historical_fixture(
            Path(explicit) if explicit is not None else HERE.parent.parent / "backend/prisma/migrations",
            Path(cls.work.name), explicit=explicit is not None,
        )
        cls.rows,cls.lock=m.filesystem_snapshot(cls.source)
        cls.full_review_rows=None
        if len(cls.rows)!=m.FULL_COUNT:
            review_spec=importlib.util.spec_from_file_location("central_review_for_combined_fixture",HERE/"country-partner-central-review-bundle-preflight.py")
            review=importlib.util.module_from_spec(review_spec);review_spec.loader.exec_module(review)
            review.classify(cls.rows[:154],cls.rows,cls.lock,cls.lock)
            with unittest.TestCase().assertRaises(m.Refused):
                m.classify(cls.rows[:154],cls.rows,cls.lock,cls.lock,mode=m.MODES[1])
            cls.full_review_rows=cls.rows
            prefix=Path(cls.work.name)/"exact-166-prefix"
            prefix.mkdir();shutil.copyfile(cls.source/"migration_lock.toml",prefix/"migration_lock.toml")
            for name,*_ in cls.rows[:m.FULL_COUNT]:
                entry=prefix/name;entry.mkdir();shutil.copyfile(cls.source/name/"migration.sql",entry/"migration.sql")
            cls.source=prefix;cls.rows,lock=m.filesystem_snapshot(prefix)
            if lock!=cls.lock or cls.rows!=cls.full_review_rows[:m.FULL_COUNT]:raise AssertionError("Exact 166 prefix changed during copy")
        cls.original=cls.rows[:154];cls.ten=cls.rows[:164];cls.judge=cls.rows[:165]
        # Verify the full tree before deriving a separate exact alternative
        # fixture, not a way to admit an alternate actual candidate.
        m.classify(cls.original,cls.rows,cls.lock,cls.lock,mode=m.MODES[1])
        path=Path(cls.work.name)/"partner-alternative"
        path.mkdir()
        shutil.copyfile(cls.source/"migration_lock.toml",path/"migration_lock.toml")
        cls.alt_expected=cls.ten+[cls.rows[-1]]
        for name,*_ in cls.alt_expected:
            p=path/name;p.mkdir()
            shutil.copyfile(cls.source/name/"migration.sql",p/"migration.sql")
        cls.alt,lock=m.filesystem_snapshot(path)
        if cls.alt!=cls.alt_expected or lock!=cls.lock:
            raise AssertionError("Alternative fixture changed during copy")

    def classify(self,old,new,mode):
        result=m.classify(old,new,self.lock,self.lock,mode=mode)
        for key in ("live_apply","admit_release","feature_activation","legacy_writer_rollback_verified",
                    "production_history_verified","restored_backup_rehearsed"):
            self.assertIs(result[key],False)
        return result

    def test_full_review_never_admitted_by_existing_profile(self):
        if self.full_review_rows is None:self.skipTest("Exact previous 166 fixture")
        self.assertEqual(len(self.full_review_rows),167)
        with self.assertRaises(m.Refused):self.classify(self.original,self.full_review_rows,m.MODES[1])

    def test_exact_four_modes_and_no_auto_selection(self):
        for old,new,mode,count,n in ((self.original,self.alt,m.MODES[0],165,11),
                                    (self.original,self.rows,m.MODES[1],166,12),
                                    (self.ten,self.rows,m.MODES[2],166,2),
                                    (self.judge,self.rows,m.MODES[3],166,1)):
            r=self.classify(old,new,mode)
            self.assertEqual(r["candidate_count"],count)
            self.assertEqual(len(r["added"]),n)
            self.assertEqual(r["added"][-1]["sha256"],m.PARTNER_PIN[-1])
            self.assertIs(r["alternative_not_release_predecessor"],mode==m.MODES[0])
        with self.assertRaises(TypeError):
            m.classify(self.original,self.rows,self.lock,self.lock)
        for mode in (None,True,"combined-from-partner-165"):
            with self.assertRaises(m.Refused):self.classify(self.original,self.rows,mode)

    def test_alternative_never_combined_predecessor_or_judge(self):
        for old,new,mode in ((self.alt,self.rows,m.MODES[3]),(self.original,self.alt,m.MODES[1]),
                             (self.original,self.rows,m.MODES[0]),(self.ten,self.alt,m.MODES[2]),
                             (self.judge,self.rows,m.MODES[2]),(self.rows[:163],self.rows,m.MODES[2]),
                             (self.original,self.judge,m.MODES[0]),(self.judge,self.judge,m.MODES[3])):
            with self.assertRaises(m.Refused):self.classify(old,new,mode)
        with self.assertRaises(m.Refused):m.judge.classify(self.original,self.alt,self.lock,self.lock)
        with self.assertRaises(m.Refused):m.judge.classify(self.original,self.rows,self.lock,self.lock)
        for rows in (self.alt,self.rows):
            with self.assertRaises(m.Refused):m.active.classify(self.original,rows,self.lock,self.lock)
            with self.assertRaises(m.Refused):m.base.classify(self.original,rows,self.lock,self.lock)

    def test_changed_mode_blob_bytes_order_unknown_suffix(self):
        for index in (0,-3,-2,-1):
            for slot,value in ((1,"100755"),(2,"f"*40),(3,"f"*64)):
                changed=list(self.rows)
                row=list(changed[index]);row[slot]=value;changed[index]=tuple(row)
                for old,mode in ((self.original,m.MODES[1]),(self.ten,m.MODES[2]),(self.judge,m.MODES[3])):
                    with self.assertRaises(m.Refused):self.classify(old,changed,mode)
        changed=list(self.rows);changed[-2:]=reversed(changed[-2:])
        with self.assertRaises(m.Refused):self.classify(self.original,changed,m.MODES[1])
        changed=list(self.rows);changed.append(m.base.row("20261231105000_unknown","100644",b"SELECT 1;"))
        with self.assertRaises(m.Refused):self.classify(self.original,changed,m.MODES[1])
        with self.assertRaises(m.Refused):m.classify(self.original,self.rows,self.lock,"f"*64,mode=m.MODES[1])

    def histories(self):
        def row(r):return {"name":r[0],"checksum":r[-1],"finished":True,"rolledback":False,"digest":"a"*64}
        old={r[0]:row(r) for r in self.original}
        old[m.base.AUDIT_KEY]=copy.deepcopy(m.base.AUDIT_ROW)
        old[m.base.AUDIT_NAME]["digest"]=m.base.AUDIT_SUCCESS_DIGEST
        ten={**copy.deepcopy(old),**{r[0]:row(r) for r in m.active.ACTIVE_SUFFIX}}
        judge={**copy.deepcopy(ten),m.judge.JUDGE_PIN[0]:row(m.judge.JUDGE_PIN)}
        alt={**copy.deepcopy(ten),m.PARTNER_PIN[0]:row(m.PARTNER_PIN)}
        full={**copy.deepcopy(judge),m.PARTNER_PIN[0]:row(m.PARTNER_PIN)}
        return old,ten,judge,alt,full

    def test_history_all_modes_and_mutations(self):
        old,ten,judge,alt,full=self.histories()
        for before,after,rows,mode in ((old,alt,self.original,m.MODES[0]),(old,full,self.original,m.MODES[1]),
                                     (ten,full,self.ten,m.MODES[2]),(judge,full,self.judge,m.MODES[3])):
            self.assertTrue(m.verify_normalized_history(before,after,rows,mode=mode))
            for mutate in (lambda d:d.pop(m.PARTNER_PIN[0]),
                           lambda d:d[m.PARTNER_PIN[0]].update(checksum="f"*64),
                           lambda d:d[m.PARTNER_PIN[0]].update(rolledback=True),
                           lambda d:d[m.PARTNER_PIN[0]].update(finished=False),
                           lambda d:d[m.active.ACTIVE_PIN[0]].update(checksum="f"*64),
                           lambda d:d.pop(m.base.AUDIT_KEY),
                           lambda d:d.update(extra={"checksum":"f"*64})):
                changed=copy.deepcopy(after);mutate(changed)
                with self.assertRaises(m.Refused):m.verify_normalized_history(before,changed,rows,mode=mode)
        changed=copy.deepcopy(full);changed[m.judge.JUDGE_PIN[0]]["digest"]="f"*64
        with self.assertRaises(m.Refused):m.verify_normalized_history(judge,changed,self.judge,mode=m.MODES[3])
        with self.assertRaises(m.Refused):m.verify_normalized_history(alt,full,self.alt,mode=m.MODES[3])

    def test_normalized_prisma_companions_all_modes(self):
        old={"config_sha256":m.base.CONFIG_SHA256,"lock_sha256":m.base.LOCK_SHA256,
             "seeds":{"seed.ts":m.base.SEED_SHA256,"test-seed.ts":m.base.TEST_SEED_BEFORE},"schema_sha256":"a"*64}
        later=copy.deepcopy(old);later["seeds"]["test-seed.ts"]=m.base.TEST_SEED_AFTER;later["schema_sha256"]="b"*64
        final=copy.deepcopy(later);final["schema_sha256"]="c"*64
        for mode in m.MODES:
            previous=old if mode in m.MODES[:2] else later
            self.assertTrue(m.verify_prisma_companions(previous,final,mode=mode)["config_unchanged"])
            changed=copy.deepcopy(final);changed["seeds"]["seed.ts"]="f"*64
            with self.assertRaises(m.Refused):m.verify_prisma_companions(previous,changed,mode=mode)

    def test_real_offline_git_objects_verify_partner_and_combined_mode_and_exact_tree(self):
        reader_path=Path(os.environ.get("USD_JUDGE_REVIEWED_GIT_READER",HERE/"reviewed-complex-plan.py"))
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
                    if flip and name==m.PARTNER_PIN[0]:
                        oid=tree([(b"100755",b"blob",blob.encode(),b"migration.sql")])
                    entries.append((b"040000",b"tree",oid,name.encode()))
                migrations=tree(entries)
                prisma=tree([(b"040000",b"tree",migrations,b"migrations")])
                backend=tree([(b"040000",b"tree",prisma,b"prisma")])
                root=tree([(b"040000",b"tree",backend,b"backend")])
                payload=b"tree "+root+b"\nauthor Test <test@example.invalid> 1 +0000\ncommitter Test <test@example.invalid> 1 +0000\n\nFixture\n"
                sha=git("hash-object","-t","commit","-w","--stdin",data=payload)
                return sha.decode(),root.decode()
            prev,ptree=commit(self.original);nine,ntree=commit(self.judge);new,tree_id=commit(self.rows)
            alt,atree=commit(self.alt)
            bad,btree=commit(self.rows,True);objects=reader.GitObjects(gitdir)
            old,old_lock=m.git_snapshot(objects,prev,ptree)
            nine_rows,nine_lock=m.git_snapshot(objects,nine,ntree)
            new_rows,new_lock=m.git_snapshot(objects,new,tree_id)
            self.assertEqual(m.classify(old,new_rows,old_lock,new_lock,mode=m.MODES[1])["candidate_count"],166)
            self.assertEqual(m.classify(nine_rows,new_rows,nine_lock,new_lock,mode=m.MODES[3])["predecessor_count"],165)
            alt_rows,alt_lock=m.git_snapshot(objects,alt,atree)
            self.assertEqual(m.classify(old,alt_rows,old_lock,alt_lock,mode=m.MODES[0])["candidate_count"],165)
            with self.assertRaises(m.Refused):m.classify(alt_rows,new_rows,alt_lock,new_lock,mode=m.MODES[3])
            with self.assertRaises(reader.Refused):m.git_snapshot(objects,bad,btree)
            with self.assertRaises(m.Refused):m.git_snapshot(objects,new,ptree)

    def test_existing_general_gate_rejects_exact_partner_sql(self):
        spec=importlib.util.spec_from_file_location("partner_gate",HERE/"safe-schema-migration.py")
        gate=importlib.util.module_from_spec(spec);sys.modules[spec.name]=gate;spec.loader.exec_module(gate)
        with self.assertRaises(ValueError):gate.check_additive_sql((self.source/m.PARTNER_PIN[0]/"migration.sql").read_text())


if __name__=="__main__":
    unittest.main()
