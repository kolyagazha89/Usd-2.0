#!/usr/bin/env python3
"""Exact 183→184 source, companion and normalized history tests; no DB."""
import copy
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = Path(__file__).parent
spec = importlib.util.spec_from_file_location("country_ordered184", HERE / "country-ordered184-source-preflight.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class Ordered184Test(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.old_backend = Path(os.environ["USD_ORDERED184_OLD_BACKEND"])
        cls.new_backend = Path(os.environ["USD_ORDERED184_NEW_BACKEND"])
        cls.old, cls.ol = m.base.filesystem_snapshot(cls.old_backend / "prisma/migrations")
        cls.new, cls.nl = m.base.filesystem_snapshot(cls.new_backend / "prisma/migrations")

    def classify(self, old=None, new=None, ol=None, nl=None):
        return m.classify(self.old if old is None else old, self.new if new is None else new,
                          self.ol if ol is None else ol, self.nl if nl is None else nl)

    def histories(self):
        def row(r):
            return {"name": r[0], "checksum": r[-1], "finished": True,
                    "rolledback": False, "digest": "a" * 64}
        hist = {r[0]: row(r) for r in self.old[:154]}
        hist[m.base.AUDIT_KEY] = copy.deepcopy(m.base.AUDIT_ROW)
        hist[m.base.AUDIT_NAME]["digest"] = m.base.AUDIT_SUCCESS_DIGEST
        frames = [{"count": 154, "rows": copy.deepcopy(hist)}]
        for i, r in enumerate(self.new[154:], 155):
            hist[r[0]] = row(r)
            frames.append({"count": i, "rows": copy.deepcopy(hist)})
        return frames

    def test_exact_append_and_no_authority(self):
        out = self.classify()
        self.assertEqual((out["predecessor_count"], out["candidate_count"]), (183,184))
        self.assertEqual(out["predecessor_sha256"], m.PREDECESSOR_ROWS_SHA256)
        self.assertEqual(out["candidate_sha256"], m.CANDIDATE_ROWS_SHA256)
        self.assertEqual(out["source_checkpoints"], [{
            "count":184, "migration":m.APPEND[0], "prefix_sha256":m.CANDIDATE_ROWS_SHA256,
            "git_mode":m.APPEND[1], "git_blob":m.APPEND[2], "sql_sha256":m.APPEND[3],
            "review_class":"COMPLEX_REVIEW_REQUIRED"}])
        self.assertIs(out["source_review_only"], True)
        for k in ("live_apply","admit_release","automatic_combined_154_to_184_authorized",
                  "automatic_183_to_184_authorized","feature_activation","production_history_verified",
                  "restored_backup_rehearsed","schema_pair_verified","external_history_shape_consistent",
                  "legacy_writer_rollback_verified","deployed_retirement_168_verified",
                  "actual_runtime_oci_verified","foreign_write_rollback_boundary_closed"):
            self.assertIs(out[k], False)

    def test_count_and_append_order_exact(self):
        for old,new in ((self.old[:-1],self.new),(self.old,self.new[:-1]),
                        (self.new,self.new),(self.old,self.new+[self.new[-1]]),
                        (self.old,self.new[:-2]+list(reversed(self.new[-2:])))):
            with self.assertRaises(ValueError):
                self.classify(old,new)

    def test_mode_blob_and_byte_pins_both_endpoints(self):
        for key,rows in (("old",self.old),("new",self.new)):
            for idx in (0,154,182,len(rows)-1):
                for slot,val in ((0,"20270101099999_unreviewed"),(1,"100755"),
                                 (2,"e"*40),(3,"f"*64)):
                    changed=list(rows);r=list(changed[idx]);r[slot]=val;changed[idx]=tuple(r)
                    with self.assertRaises(ValueError):
                        self.classify(**{key:changed})
        for key in ("ol","nl"):
            with self.assertRaises(ValueError):
                self.classify(**{key:"f"*64})

    def test_unchanged_reviewed_prisma_companions(self):
        old=m.ordered183.source_companions(self.old_backend)
        new=m.ordered183.source_companions(self.new_backend)
        self.assertEqual(old,new)
        self.assertTrue(m.verify_companions(old,new))
        for target in ("old","new"):
            for key in ("schema_sha256","config_sha256","lock_sha256","unreviewed_key"):
                a,b=copy.deepcopy(old),copy.deepcopy(new)
                (a if target=="old" else b)[key]="f"*64
                with self.assertRaises(ValueError):
                    m.verify_companions(a,b)
            for name in ("seed.ts","test-seed.ts","unknown_seed.ts"):
                a,b=copy.deepcopy(old),copy.deepcopy(new)
                (a if target=="old" else b)["seeds"][name]="f"*64
                with self.assertRaises(ValueError):
                    m.verify_companions(a,b)

    def test_filesystem_refuses_changed_mode_extra_entry_and_symlink(self):
        with tempfile.TemporaryDirectory() as directory:
            p=Path(directory)/"backend";p.mkdir()
            shutil.copytree(self.new_backend/"prisma",p/"prisma")
            shutil.copy2(self.new_backend/"prisma7.config.ts",p/"prisma7.config.ts")
            appended=p/"prisma/migrations"/m.APPEND[0]/"migration.sql"
            appended.chmod(0o755)
            with self.assertRaises(ValueError):
                m.base.filesystem_snapshot(p/"prisma/migrations")
            appended.chmod(0o644)
            appended.unlink();appended.symlink_to(self.new_backend/"prisma/migrations"/m.APPEND[0]/"migration.sql")
            with self.assertRaises((ValueError,OSError)):
                m.base.filesystem_snapshot(p/"prisma/migrations")
            extra=p/"prisma"/"extra.ts";extra.write_text("export {};")
            with self.assertRaises(ValueError):
                m.ordered183.source_companions(p)
            extra.unlink()
            seed=p/"prisma"/"test-seed.ts";seed.unlink();seed.symlink_to(self.new_backend/"prisma"/"test-seed.ts")
            with self.assertRaises((ValueError,OSError)):
                m.ordered183.source_companions(p)

    def test_exact_154_to_184_normalized_maps_are_shape_only(self):
        h=self.histories()
        self.assertTrue(m.verify_normalized_ordered_history(h,self.new,self.nl))
        self.assertIs(self.classify()["production_history_verified"],False)
        for bad in (h[:-1],h[:1]+h[2:],list(reversed(h)),h[-2:]):
            with self.assertRaises(ValueError):
                m.verify_normalized_ordered_history(bad,self.new,self.nl)

    def test_final_checkpoint_requires_unchanged_rows_and_audit(self):
        for mutate in (
            lambda h:h[-1].update(count=True),
            lambda h:h[-1]["rows"].pop(m.base.AUDIT_KEY),
            lambda h:h[-1]["rows"].update({"unexpected":{}}),
            lambda h:h[-1]["rows"][m.APPEND[0]].update(checksum="f"*64),
            lambda h:h[-1]["rows"][m.APPEND[0]].update(digest="not-sha"),
            lambda h:h[-1]["rows"][self.old[-1][0]].update(digest="f"*64),
            lambda h:h[-1]["rows"][m.base.AUDIT_NAME].update(digest="f"*64),
            lambda h:h[15]["rows"][self.new[154][0]].update(digest="f"*64),
        ):
            h=self.histories();mutate(h)
            with self.assertRaises(ValueError):
                m.verify_normalized_ordered_history(h,self.new,self.nl)

    def test_final_history_booleans_cannot_be_numeric(self):
        for name,field,value in (
            (m.base.AUDIT_KEY,"finished",0),(m.base.AUDIT_KEY,"rolledback",1),
            (self.old[0][0],"finished",1),(self.old[0][0],"rolledback",0),
            (m.APPEND[0],"finished",1),(m.APPEND[0],"rolledback",0),
            (m.APPEND[0],"finished",False),(m.APPEND[0],"rolledback",True),
        ):
            h=self.histories();h[-1]["rows"][name][field]=value
            with self.assertRaises(ValueError):
                m.verify_normalized_ordered_history(h,self.new,self.nl)

    def test_ordinary_additive_parser_refuses_new_sql(self):
        p=HERE/"safe-schema-migration.py"
        s=importlib.util.spec_from_file_location("safe_gate184",p);g=importlib.util.module_from_spec(s)
        sys.modules[s.name]=g;s.loader.exec_module(g)
        with self.assertRaises(ValueError):
            g.check_additive_sql((self.new_backend/"prisma/migrations"/m.APPEND[0]/"migration.sql").read_text())

    def test_cli_source_and_untrusted_history_only(self):
        cmd=[sys.executable,str(HERE/"country-ordered184-source-preflight.py"),str(self.old_backend),str(self.new_backend)]
        out=json.loads(subprocess.check_output(cmd))
        self.assertTrue(out["schema_pair_verified"])
        self.assertFalse(out["production_history_verified"])
        with tempfile.TemporaryDirectory() as directory:
            p=Path(directory)/"history.json";p.write_text(json.dumps(self.histories()))
            with_history=json.loads(subprocess.check_output(cmd+["--normalized-history",str(p)]))
            self.assertTrue(with_history["external_history_shape_consistent"])
            self.assertFalse(with_history["production_history_verified"])
            self.assertFalse(with_history["admit_release"])
            for invalid in ('{"count":154,"count":155}','{"count":NaN}'):
                p.write_text(invalid)
                result=subprocess.run(cmd+["--normalized-history",str(p)],capture_output=True)
                self.assertNotEqual(result.returncode,0)
                self.assertEqual(result.stderr.decode().strip(),"COUNTRY_ORDERED184_SOURCE_REVIEW_REFUSED")
            q=Path(directory)/"link.json";q.symlink_to(p)
            self.assertNotEqual(subprocess.run(cmd+["--normalized-history",str(q)],capture_output=True).returncode,0)

    def test_pinned_predecessor_bytes_refuse_same_size_mutation_or_link(self):
        with tempfile.TemporaryDirectory() as directory:
            p=Path(directory)
            for n in ("country-ordered184-source-preflight.py","country-ordered183-source-preflight.py","country-bundle-preflight.py"):
                shutil.copy2(HERE/n,p/n)
            cmd=[sys.executable,str(p/"country-ordered184-source-preflight.py"),str(self.old_backend),str(self.new_backend)]
            self.assertEqual(subprocess.run(cmd,capture_output=True).returncode,0)
            pin=p/"country-ordered183-source-preflight.py";raw=pin.read_bytes()
            pin.write_bytes(b"X"+raw[1:])
            result=subprocess.run(cmd,capture_output=True)
            self.assertNotEqual(result.returncode,0)
            self.assertEqual(result.stderr.decode().strip(),"COUNTRY_ORDERED184_SOURCE_REVIEW_REFUSED")
            pin.unlink();pin.symlink_to(HERE/pin.name)
            result=subprocess.run(cmd,capture_output=True)
            self.assertNotEqual(result.returncode,0)
            self.assertEqual(result.stderr.decode().strip(),"COUNTRY_ORDERED184_SOURCE_REVIEW_REFUSED")


if __name__=="__main__":
    unittest.main()
