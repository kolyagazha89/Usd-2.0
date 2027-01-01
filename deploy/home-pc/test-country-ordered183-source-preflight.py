#!/usr/bin/env python3
"""Synthetic exact 154→183 source and history tests; no database or deployment."""
import copy
import importlib.util
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest

HERE = Path(__file__).parent
spec = importlib.util.spec_from_file_location("country_ordered183", HERE / "country-ordered183-source-preflight.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

class Ordered183Test(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.old_backend = Path(os.environ["USD_ORDERED183_OLD_BACKEND"])
        cls.new_backend = Path(os.environ["USD_ORDERED183_NEW_BACKEND"])
        cls.old, cls.ol = m.base.filesystem_snapshot(cls.old_backend / "prisma/migrations")
        cls.new, cls.nl = m.base.filesystem_snapshot(cls.new_backend / "prisma/migrations")
    def classify(self, old=None, new=None, ol=None, nl=None):
        return m.classify(self.old if old is None else old, self.new if new is None else new,
                          self.ol if ol is None else ol, self.nl if nl is None else nl)
    def histories(self):
        def row(r):
            return {"name": r[0], "checksum": r[-1], "finished": True, "rolledback": False, "digest": "a" * 64}
        hist = {r[0]: row(r) for r in self.old}
        hist[m.base.AUDIT_KEY] = copy.deepcopy(m.base.AUDIT_ROW)
        hist[m.base.AUDIT_NAME]["digest"] = m.base.AUDIT_SUCCESS_DIGEST
        frames = [{"count": 154, "rows": copy.deepcopy(hist)}]
        for i, r in enumerate(self.new[154:], 155):
            hist[r[0]] = row(r)
            frames.append({"count": i, "rows": copy.deepcopy(hist)})
        return frames
    def test_exact_pins_and_every_checkpoint_including_168_boundary(self):
        out = self.classify()
        self.assertEqual((out["predecessor_count"], out["candidate_count"]), (154, 183))
        self.assertEqual([x["count"] for x in out["source_checkpoints"]], list(range(155,184)))
        self.assertEqual(out["source_checkpoints"][13]["review_class"], "CONTRACT_RETIREMENT")
        self.assertEqual(out["source_checkpoints"][-1]["prefix_sha256"], m.FULL_ROWS_HASH)
        self.assertIs(out["source_review_only"], True)
        for k in ("live_apply","admit_release","automatic_combined_154_to_183_authorized","feature_activation",
                  "production_history_verified","restored_backup_rehearsed","schema_pair_verified",
                  "external_history_shape_consistent","legacy_writer_rollback_verified","deployed_retirement_168_verified"):
            self.assertIs(out[k], False)
    def test_wrong_predecessor_and_early_or_extra_suffix_refused(self):
        for old,new in ((self.new[:155],self.new),(self.old,self.new[:-1]),(self.old,self.new+[self.new[-1]]),
                        (self.old[:-1],self.new),(self.old,self.old)):
            with self.assertRaises(ValueError): self.classify(old,new)
    def test_changed_historical_and_candidate_bytes_modes_blob_order_lock(self):
        for i in (0,154,167,181,182):
            for slot,value in ((1,"100755"),(2,"e"*40),(3,"f"*64)):
                rows = list(self.new); row = list(rows[i]); row[slot] = value; rows[i] = tuple(row)
                with self.assertRaises(ValueError): self.classify(new=rows)
        a=list(self.new);a[-2:]=reversed(a[-2:])
        with self.assertRaises(ValueError):self.classify(new=a)
        with self.assertRaises(ValueError):self.classify(nl="f"*64)
    def test_exact_schema_and_seed_config_both_endpoints(self):
        old=m.source_companions(self.old_backend);new=m.source_companions(self.new_backend)
        self.assertTrue(m.verify_companions(old,new)["production_seed_unchanged"])
        for target in ("old","new"):
            for key in ("schema_sha256","config_sha256","lock_sha256"):
                o,n=copy.deepcopy(old),copy.deepcopy(new);(o if target=="old" else n)[key]="f"*64
                with self.assertRaises(ValueError):m.verify_companions(o,n)
            for name in ("seed.ts","test-seed.ts"):
                o,n=copy.deepcopy(old),copy.deepcopy(new);(o if target=="old" else n)["seeds"][name]="f"*64
                with self.assertRaises(ValueError):m.verify_companions(o,n)
    def test_prisma_extra_source_entry_and_symlink_refused(self):
        with tempfile.TemporaryDirectory() as directory:
            backend=Path(directory)/"backend";shutil.copytree(self.old_backend,backend)
            (backend/"prisma"/"extra.ts").write_text("export {};")
            with self.assertRaises(ValueError):m.source_companions(backend)
            (backend/"prisma"/"extra.ts").unlink()
            (backend/"prisma"/"test-seed.ts").unlink()
            (backend/"prisma"/"test-seed.ts").symlink_to(self.old_backend/"prisma"/"test-seed.ts")
            with self.assertRaises((ValueError,OSError)):m.source_companions(backend)
    def test_normalized_history_all_ordered_and_no_authority(self):
        h=self.histories()
        self.assertTrue(m.verify_normalized_ordered_history(h,self.new,self.nl))
        # Checking synthetic maps never marks the live gate true.
        self.assertIs(self.classify()["production_history_verified"],False)
        for bad in (h[:-1],h[:1]+h[2:],list(reversed(h))):
            with self.assertRaises(ValueError):m.verify_normalized_ordered_history(bad,self.new,self.nl)
    def test_history_missing_audit_extra_or_unfinished(self):
        for mutate in (
            lambda h:h[0]["rows"].pop(m.base.AUDIT_KEY),
            lambda h:h[-1]["rows"].update({"unexpected":{}}),
            lambda h:h[-1]["rows"][self.new[-1][0]].update(finished=False),
            lambda h:h[-1]["rows"][self.new[-1][0]].update(rolledback=True),
            lambda h:h[-1]["rows"][self.new[-1][0]].update(checksum="f"*64),
            lambda h:h[-1]["rows"][m.base.AUDIT_NAME].update(digest="f"*64),
            lambda h:h[15]["rows"][self.new[154][0]].update(digest="f"*64),
            lambda h:h[17].update(count=True),
            lambda h:h[17]["rows"].pop(self.new[160][0]),
        ):
            h=self.histories();mutate(h)
            with self.assertRaises(ValueError):m.verify_normalized_ordered_history(h,self.new,self.nl)
    def test_rolled_back_audit_booleans_cannot_be_numeric(self):
        for key,value in (("finished",0),("rolledback",1)):
            h=self.histories()
            for frame in h:
                frame["rows"][m.base.AUDIT_KEY][key]=value
            with self.assertRaises(ValueError):m.verify_normalized_ordered_history(h,self.new,self.nl)
    def test_all_29_refused_by_unmodified_ordinary_parser(self):
        p=HERE/"safe-schema-migration.py";s=importlib.util.spec_from_file_location("safe_gate183",p)
        g=importlib.util.module_from_spec(s);sys.modules[s.name]=g;s.loader.exec_module(g)
        for r in self.new[154:]:
            with self.assertRaises(ValueError):g.check_additive_sql((self.new_backend/"prisma/migrations"/r[0]/"migration.sql").read_text())
    def test_cli_source_and_untrusted_history_shape_only(self):
        cmd = [sys.executable,str(HERE/"country-ordered183-source-preflight.py"),str(self.old_backend),str(self.new_backend)]
        out=json.loads(subprocess.check_output(cmd))
        self.assertTrue(out["schema_pair_verified"])
        self.assertFalse(out["production_history_verified"])
        with tempfile.TemporaryDirectory() as directory:
            p=Path(directory)/"history.json";p.write_text(json.dumps(self.histories()))
            out=json.loads(subprocess.check_output(cmd+["--normalized-history",str(p)]))
            self.assertTrue(out["external_history_shape_consistent"])
            self.assertFalse(out["production_history_verified"])
            p.write_text('{"count":154,"count":155}')
            self.assertNotEqual(subprocess.run(cmd+["--normalized-history",str(p)],capture_output=True).returncode,0)
            q=Path(directory)/"link.json";q.symlink_to(p)
            self.assertNotEqual(subprocess.run(cmd+["--normalized-history",str(q)],capture_output=True).returncode,0)
if __name__=="__main__":unittest.main()
