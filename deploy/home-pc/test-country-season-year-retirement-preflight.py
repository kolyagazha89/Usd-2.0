#!/usr/bin/env python3
import copy
import importlib.util
import os
from pathlib import Path
import sys
import unittest
HERE=Path(__file__).parent
spec=importlib.util.spec_from_file_location("retirement_review",HERE/"country-season-year-retirement-preflight.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class SeasonRetirementPreflightTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.src=Path(os.environ.get("USD_SEASON_RETIREMENT_MIGRATIONS",HERE.parent.parent/"backend/prisma/migrations"))
        cls.rows,cls.lock=m.filesystem_snapshot(cls.src);cls.old=cls.rows[:-1]
    def classify(self,old,new):
        result=m.classify(old,new,self.lock,self.lock)
        for k in ("live_apply","admit_release","feature_activation","legacy_artifact_retirement_verified","foreign_write_rollback_boundary_closed","deployed_predecessor_167_verified","production_no_duplicate_years_verified","legacy_writer_rollback_verified"):self.assertIs(result[k],False)
        return result
    def test_only_exact_167_predecessor_no_combined_rollout(self):
        result=self.classify(self.old,self.rows)
        self.assertEqual(result["predecessor_count"],167);self.assertEqual(result["candidate_count"],168);self.assertEqual(len(result["added"]),1)
        for old,new in ((self.rows[:154],self.rows),(self.rows[:166],self.rows),(self.old,self.old)):
            with self.assertRaises(m.Refused):self.classify(old,new)
        with self.assertRaises(m.Refused):m.previous.classify(self.old[:166],self.rows,self.lock,self.lock,after_combined=True)
    def test_exact_pins_modes_order_and_unknown_suffix(self):
        for i in (0,-3,-2,-1):
            for slot,value in ((1,"100755"),(2,"f"*40),(3,"f"*64)):
                rows=list(self.rows);row=list(rows[i]);row[slot]=value;rows[i]=tuple(row)
                with self.assertRaises(m.Refused):self.classify(self.old,rows)
        rows=list(self.rows);rows[-2:]=reversed(rows[-2:])
        with self.assertRaises(m.Refused):self.classify(self.old,rows)
        with self.assertRaises(m.Refused):self.classify(self.old,self.rows+[m.base.row("20261231107000_unknown","100644",b"SELECT 1;")])
    def test_schema_exact_only_removes_unique(self):
        src=Path(os.environ.get("USD_SEASON_RETIREMENT_SCHEMA",HERE.parent.parent/"backend/prisma/schema.prisma"))
        new=src.read_bytes();old=new.replace(b"year              Int\n",b"year              Int                @unique\n",1)
        self.assertTrue(m.verify_schema_pair(old,new))
        with self.assertRaises(m.Refused):m.verify_schema_pair(old,new+b" ")
        with self.assertRaises(m.Refused):m.verify_schema_pair(new,new)
    def test_exact_history_and_preserved_rows(self):
        def row(r):return {"name":r[0],"checksum":r[-1],"finished":True,"rolledback":False,"digest":"a"*64}
        old={r[0]:row(r) for r in self.old}
        old[m.base.AUDIT_KEY]=copy.deepcopy(m.base.AUDIT_ROW);old[m.base.AUDIT_NAME]["digest"]=m.base.AUDIT_SUCCESS_DIGEST
        final={**copy.deepcopy(old),m.PIN[0]:row(m.PIN)}
        self.assertTrue(m.verify_normalized_history(old,final,self.old))
        for mutate in (lambda d:d.pop(m.PIN[0]),lambda d:d[m.PIN[0]].update(checksum="f"*64),lambda d:d[m.PIN[0]].update(rolledback=True),lambda d:d.pop(m.base.AUDIT_KEY),lambda d:d[m.previous.REVIEW_PIN[0]].update(digest="f"*64)):
            changed=copy.deepcopy(final);mutate(changed)
            with self.assertRaises(m.Refused):m.verify_normalized_history(old,changed,self.old)
    def test_general_parser_refuses_exact_migration(self):
        spec=importlib.util.spec_from_file_location("retirement_general",HERE/"safe-schema-migration.py")
        gate=importlib.util.module_from_spec(spec);sys.modules[spec.name]=gate;spec.loader.exec_module(gate)
        with self.assertRaises(ValueError):gate.check_additive_sql((self.src/m.PIN[0]/"migration.sql").read_text())
if __name__=="__main__":unittest.main()
