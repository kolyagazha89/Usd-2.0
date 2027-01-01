#!/usr/bin/env python3
import copy
import importlib.util
import os
from pathlib import Path
import sys
import tempfile
import unittest
from historical_country_fixture import select_historical_fixture
HERE=Path(__file__).parent
spec=importlib.util.spec_from_file_location("central_review",HERE/"country-partner-central-review-bundle-preflight.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class CentralReviewPreflightTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.work = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.work.cleanup)
        explicit = os.environ.get("USD_PARTNER_REVIEW_CANDIDATE_MIGRATIONS")
        cls.src = select_historical_fixture(
            Path(explicit) if explicit is not None else HERE.parent.parent / "backend/prisma/migrations",
            Path(cls.work.name), explicit=explicit is not None,
        )
        cls.rows,cls.lock=m.filesystem_snapshot(cls.src)
        cls.old=cls.rows[:154];cls.combined=cls.rows[:-1]
    def classify(self,old,new,mode=False):
        result=m.classify(old,new,self.lock,self.lock,after_combined=mode)
        for k in ("live_apply","admit_release","feature_activation","production_history_verified","restored_backup_rehearsed","legacy_writer_rollback_verified","production_season_contract_retirement_verified"):self.assertIs(result[k],False)
        return result
    def test_exact_modes_and_old_refusal(self):
        full=self.classify(self.old,self.rows);delta=self.classify(self.combined,self.rows,True)
        self.assertEqual(full["candidate_count"],167);self.assertEqual(len(full["added"]),13);self.assertEqual(len(delta["added"]),1);self.assertEqual(delta["added"][0],full["added"][-1])
        for old,new,mode in ((self.old,self.combined,False),(self.rows[:165],self.rows,True),(self.combined,self.rows,False),(self.old,self.rows,True),(self.combined,self.combined,True)):
            with self.assertRaises(m.Refused):self.classify(old,new,mode)
        with self.assertRaises(m.Refused):m.partner.classify(self.old,self.rows,self.lock,self.lock,mode=m.partner.MODES[1])
    def test_exact_pins_modes_order_and_unknown_suffix(self):
        for i in (0,-3,-2,-1):
            for slot,value in ((1,"100755"),(2,"f"*40),(3,"f"*64)):
                rows=list(self.rows);row=list(rows[i]);row[slot]=value;rows[i]=tuple(row)
                for old,mode in ((self.old,False),(self.combined,True)):
                    with self.assertRaises(m.Refused):self.classify(old,rows,mode)
        rows=list(self.rows);rows[-2:]=reversed(rows[-2:])
        with self.assertRaises(m.Refused):self.classify(self.old,rows)
        with self.assertRaises(m.Refused):self.classify(self.old,self.rows+[m.base.row("20261231106000_unknown","100644",b"SELECT 1;")])
    def test_exact_history_and_unchanged_incremental(self):
        def row(r):return {"name":r[0],"checksum":r[-1],"finished":True,"rolledback":False,"digest":"a"*64}
        old={r[0]:row(r) for r in self.old};old[m.base.AUDIT_KEY]=copy.deepcopy(m.base.AUDIT_ROW);old[m.base.AUDIT_NAME]["digest"]=m.base.AUDIT_SUCCESS_DIGEST
        prior={**copy.deepcopy(old),**{r[0]:row(r) for r in m.partner.COMBINED_SUFFIX}}
        final={**copy.deepcopy(prior),m.REVIEW_PIN[0]:row(m.REVIEW_PIN)}
        self.assertTrue(m.verify_normalized_history(old,final,self.old));self.assertTrue(m.verify_normalized_history(prior,final,self.combined,after_combined=True))
        for mutate in (lambda d:d.pop(m.REVIEW_PIN[0]),lambda d:d[m.REVIEW_PIN[0]].update(checksum="f"*64),lambda d:d[m.REVIEW_PIN[0]].update(rolledback=True),lambda d:d.pop(m.base.AUDIT_KEY),lambda d:d.update(extra={})):
            changed=copy.deepcopy(final);mutate(changed)
            with self.assertRaises(m.Refused):m.verify_normalized_history(old,changed,self.old)
            with self.assertRaises(m.Refused):m.verify_normalized_history(prior,changed,self.combined,after_combined=True)
        changed=copy.deepcopy(final);changed[m.partner.PARTNER_PIN[0]]["digest"]="f"*64
        with self.assertRaises(m.Refused):m.verify_normalized_history(prior,changed,self.combined,after_combined=True)
    def test_general_parser_refuses_exact_migration(self):
        spec=importlib.util.spec_from_file_location("central_review_general",HERE/"safe-schema-migration.py")
        gate=importlib.util.module_from_spec(spec);sys.modules[spec.name]=gate;spec.loader.exec_module(gate)
        with self.assertRaises(ValueError):gate.check_additive_sql((self.src/m.REVIEW_PIN[0]/"migration.sql").read_text())
if __name__=="__main__":unittest.main()
