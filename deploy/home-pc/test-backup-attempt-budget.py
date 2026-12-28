import importlib.util
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('budget', Path(__file__).with_name('backup-attempt-budget.py'))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
A, B, C, D, OLD, PIN = (s*40 for s in 'abcdef')

class Budget(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.state = Path(self.tmp.name)
        for key, value in (('STATE', self.state),('ROOT_UID', os.geteuid())):
            mock = patch.object(m,key,value)
            mock.start()
            self.addCleanup(mock.stop)
    def take(self,sha=A,old=OLD,pin=PIN,reviewed=False,now=200000):
        return m.reserve(sha,old,pin,reviewed,now=now)
    def fail(self,code,**kw):
        with self.assertRaisesRegex(m.Denied,'^'+code+'$'):
            self.take(**kw)
    def test_consumed_even_without_snapshot_and_never_ages_out(self):
        self.take()
        self.fail('BACKUP_ATTEMPT_CONSUMED',now=400000)
        row=self.state/'backup-copy-attempts'/f'{A}.1.json'
        self.assertEqual(row.stat().st_mode & 0o777, 0o600)
        self.assertEqual(row.read_bytes(),m.canonical(m.read_record(row,400000)))
    def test_reviewed_retry_exact_once_and_no_auto_retry(self):
        self.fail('BACKUP_ATTEMPT_CONSUMED',reviewed=True)
        self.take()
        self.fail('BACKUP_ATTEMPT_CONSUMED',reviewed=True,old=B)
        self.fail('BACKUP_ATTEMPT_CONSUMED',reviewed=True,pin=B)
        self.take(reviewed=True,now=200001)
        self.fail('BACKUP_ATTEMPT_CONSUMED',reviewed=True,now=200002)
        self.fail('BACKUP_ATTEMPT_CONSUMED',now=400000)
    def test_rolling_utc_global_three_including_failed_and_reviewed(self):
        self.take()
        self.take(reviewed=True,now=200001)
        self.take(B,now=200002)
        self.fail('BACKUP_DAILY_BUDGET',sha=C,now=286400)
        self.take(C,now=286401)
        self.fail('BACKUP_DAILY_BUDGET',sha=D,now=286401)
    def test_clock_rollback_invalidates_budget_without_copy(self):
        self.take()
        self.fail('BACKUP_BUDGET_STATE_INVALID',sha=B,now=199999)
    def test_guard_and_quarantine_can_never_be_cleared(self):
        self.take()
        guard=self.state/'schema-mutation-intent.json'
        guard.symlink_to(self.state/'missing')
        self.fail('SCHEMA_MUTATION_UNRESOLVED',sha=B)
        guard.unlink()
        (self.state/'failed-release-sha').symlink_to(self.state/'missing')
        self.fail('QUARANTINED',reviewed=True)
    def test_torn_crash_marker_never_grants_new_copy(self):
        self.take()
        row=self.state/'backup-copy-attempts'/f'{B}.1.json'
        row.write_bytes(b'{')
        row.chmod(0o600)
        with self.assertRaises(ValueError):
            self.take(C)
    def test_nonprivate_symlink_and_mismatched_metadata_fail_closed(self):
        self.take()
        row=self.state/'backup-copy-attempts'/f'{A}.1.json'
        row.chmod(0o644)
        self.fail('BACKUP_BUDGET_STATE_INVALID',sha=B)
        row.chmod(0o600)
        symlink=row.with_name(f'{B}.1.json')
        symlink.symlink_to(row)
        self.fail('BACKUP_BUDGET_STATE_INVALID',sha=B)
    def test_no_lock_flag_never_consumes(self):
        with patch.dict(os.environ,{},clear=True):
            with self.assertRaises(m.Denied):m.lock()
        self.assertFalse((self.state/'backup-copy-attempts').exists())

if __name__ == '__main__':
    unittest.main()
