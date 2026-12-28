import json, tempfile, time, unittest, runpy
from pathlib import Path
M=runpy.run_path(str(Path(__file__).with_name('reviewed-app-recovery.py')))
canonical,digest,Refused=M['canonical'],M['digest'],M['RecoveryRefused']
NONCE='a'*32;PLAN={'old':{'commit':'1'*40},'new':{'commit':'2'*40,'prisma_tree':'3'*40}};SCOPE=('test-profile','4'*64,'5'*64)
NOW=10000
BOUND=M['common_scope'](PLAN,SCOPE,NONCE)
ANCHOR={k:'6'*64 for k in M['ANCHOR_KEYS']-{'schema_pin'}}|{'schema_pin':'3'*40}
EVIDENCE={'archive':'verified'}

def durable(path,b):
 with path.open('xb') as f:f.write(b)
def read(path):return path.read_bytes()
class Guard:
 def __init__(self,path,ledger,entry):self.path=path;self.ledger=ledger;self.entry=entry
 def phase(self,value,**extra):
  assert read(self.path)==canonical(self.entry)
  self.entry={**self.entry,'phase':value,**extra};self.path.write_bytes(canonical(self.entry))
 def finish(self,value):
  self.phase(value);durable(self.ledger/('finished-'+NONCE+'.json'),canonical(self.entry));self.path.unlink()
class Adapter:
 def __init__(self):self.actions=[];self.fail=None;self.anchor=dict(ANCHOR);self.current=BOUND['old'];self.deployed=BOUND['old']
 def prove_verified_database(self,evidence):
  assert evidence==EVIDENCE;self.actions.append('verified-db');return self.anchor.copy()
 def prove_application_recovery(self,revision,evidence):
  assert evidence==EVIDENCE;self.actions.append('prove-'+revision);assert self.current==revision
  if self.fail=='new-health' and revision==BOUND['new']:raise Refused('NEW_APP_HEALTH_FAILED')
  return self.anchor.copy()
 def switch_application_only(self):
  self.actions.append('switch');self.current=BOUND['new']
  if self.fail in ('switch','rollback'):raise Refused('NEW_APP_SWITCH_FAILED')
 def rollback_application_only(self):
  self.actions.append('rollback')
  if self.fail=='rollback':raise Refused('OLD_APP_ROLLBACK_FAILED')
  self.current=BOUND['old'];self.deployed=BOUND['old']
 def commit_application_release(self):
  self.actions.append('release');self.deployed=BOUND['new']
  if self.fail=='commit':raise Refused('DEPLOYED_MARKER_FAILED')
 def apply(self):raise AssertionError('SQL forbidden')
 def restore(self):raise AssertionError('restore forbidden')
class Recovery(unittest.TestCase):
 def setUp(self):
  self.temp=tempfile.TemporaryDirectory();self.root=Path(self.temp.name);self.folder=self.root/NONCE;self.folder.mkdir();self.now=NOW;self.authority=True;self.original=True;self.adapter=Adapter()
  spent={'version':1,'purpose':'usd.reviewed-complex-host.v1','nonce':NONCE,'plan_sha':digest(PLAN),'old':BOUND['old'],'new':BOUND['new'],'baseline_sha':'7'*64,'phase':'PREPARING'}
  entry={**spent,'phase':'PIN_PROMOTED','evidence_sha':digest(EVIDENCE)};durable(self.root/('spent-'+NONCE+'.json'),canonical(spent));durable(self.root/'guard.json',canonical(entry));durable(self.folder/'evidence.json',canonical(EVIDENCE));self.guard=Guard(self.root/'guard.json',self.root,entry)
  self.receipt=M['record_post_sql_verified'](self.adapter,self.guard,self.folder,PLAN,SCOPE,NONCE,read,durable,lambda:self.original,clock=lambda:self.now)
  self.guard.phase('RECOVERY_REQUIRED');self.grant={'version':1,'purpose':M['PURPOSE'],'authority':M['AUTHORITY'],**BOUND,'guard_sha':digest(self.guard.entry),'proof_sha':digest(self.receipt),'evidence_sha':digest(EVIDENCE),'approved_at':NOW,'expires':NOW+600};self.grant_path=self.folder/'app-recovery-permit.json';durable(self.grant_path,canonical(self.grant));self.adapter.actions.clear()
 def tearDown(self):self.temp.cleanup()
 def recover(self):return M['recover_app_only'](self.adapter,self.guard,self.folder,PLAN,SCOPE,NONCE,read,durable,lambda:self.original,lambda:self.authority,clock=lambda:self.now)
 def reject(self,reason):
  with self.assertRaisesRegex(Refused,reason):self.recover()
  self.assertTrue(self.guard.path.exists());self.assertTrue((self.root/('spent-'+NONCE+'.json')).exists());self.assertNotIn('switch',self.adapter.actions)
 def test_success_only_application(self):
  self.assertEqual(self.recover(),'RELEASED');self.assertFalse(self.guard.path.exists());self.assertEqual(self.adapter.deployed,BOUND['new']);self.assertEqual(self.adapter.actions,['prove-'+BOUND['old'],'switch','prove-'+BOUND['new'],'release']);self.assertTrue((self.root/('finished-'+NONCE+'.json')).exists())
 def test_missing_post_sql_receipt(self):
  (self.folder/'post-sql-verified.json').unlink()
  with self.assertRaisesRegex(Refused,'RECOVERY_RECORD_UNAVAILABLE'):self.recover()
  self.assertNotIn('switch',self.adapter.actions);self.assertTrue(self.guard.path.exists())
 def test_stale_guard_proof(self):
  self.guard.entry['post_sql_proof_sha']='8'*64;self.guard.path.write_bytes(canonical(self.guard.entry));self.reject('POST_SQL_VERIFICATION_PROOF_MISSING_OR_CHANGED')
 def test_evidence_drift(self):
  (self.folder/'evidence.json').write_bytes(canonical({'archive':'changed'}));self.reject('RECOVERY_EVIDENCE_CHANGED')
 def test_runtime_anchor_drift(self):
  self.adapter.anchor['history_sha']='9'*64;self.reject('RECOVERY_DATABASE_ANCHOR_DRIFT')
 def test_expired_grant(self):
  self.now=NOW+600;self.reject('APP_ONLY_OWNER_GRANT_INVALID_OR_EXPIRED')
 def test_wrong_package_grant(self):
  self.grant['package_sha']='9'*64;self.grant_path.write_bytes(canonical(self.grant));self.reject('APP_ONLY_OWNER_GRANT_INVALID_OR_EXPIRED')
 def test_original_authority_revoked(self):self.original=False;self.reject('RECOVERY_AUTHORITY_CHANGED')
 def test_recovery_authority_revoked(self):self.authority=False;self.reject('RECOVERY_AUTHORITY_CHANGED')
 def test_crash_intent_blocks_replay(self):
  durable(self.folder/'app-recovery-intent.json',b'{}');self.reject('APP_ONLY_RECOVERY_ALREADY_ATTEMPTED')
 def test_switch_failure_old_rollback_and_guard(self):
  self.adapter.fail='switch'
  with self.assertRaisesRegex(Refused,'APP_ONLY_RECOVERY_ROLLED_BACK_NEW_APP_SWITCH_FAILED'):self.recover()
  self.assertTrue(self.guard.path.exists());self.assertEqual(self.adapter.current,BOUND['old']);self.assertEqual(self.adapter.deployed,BOUND['old']);self.assertTrue((self.folder/'app-recovery-rolled-back.json').exists())
  with self.assertRaisesRegex(Refused,'APP_ONLY_RECOVERY_ALREADY_ATTEMPTED'):self.recover()
  self.assertEqual(self.adapter.actions.count('switch'),1)
 def test_health_failure_old_rollback(self):
  self.adapter.fail='new-health'
  with self.assertRaisesRegex(Refused,'APP_ONLY_RECOVERY_ROLLED_BACK_NEW_APP_HEALTH_FAILED'):self.recover()
  self.assertTrue(self.guard.path.exists());self.assertEqual(self.adapter.current,BOUND['old'])
 def test_marker_failure_old_rollback(self):
  self.adapter.fail='commit'
  with self.assertRaisesRegex(Refused,'APP_ONLY_RECOVERY_ROLLED_BACK_DEPLOYED_MARKER_FAILED'):self.recover()
  self.assertTrue(self.guard.path.exists());self.assertEqual(self.adapter.deployed,BOUND['old'])
 def test_expiry_during_switch_rolls_back_without_sql(self):
  switch=self.adapter.switch_application_only
  def late():switch();self.now=NOW+600
  self.adapter.switch_application_only=late
  with self.assertRaisesRegex(Refused,'APP_ONLY_RECOVERY_ROLLED_BACK_APP_ONLY_OWNER_GRANT_INVALID_OR_EXPIRED'):self.recover()
  self.assertTrue(self.guard.path.exists());self.assertEqual(self.adapter.current,BOUND['old']);self.assertEqual(self.adapter.deployed,BOUND['old'])
 def test_no_post_sql_proof_can_be_manufactured_from_recovery(self):
  with self.assertRaisesRegex(Refused,'RECOVERY_GUARD_SCOPE_INVALID'):
   M['record_post_sql_verified'](self.adapter,self.guard,self.folder,PLAN,SCOPE,NONCE,read,durable,lambda:self.original,clock=lambda:self.now)
  self.assertNotIn('verified-db',self.adapter.actions)
 def test_rollback_failure_guard_and_intent_retained(self):
  self.adapter.fail='rollback'
  with self.assertRaisesRegex(Refused,'APP_ONLY_ROLLBACK_UNPROVEN_GUARD_RETAINED'):self.recover()
  self.assertTrue(self.guard.path.exists());self.assertTrue((self.folder/'app-recovery-intent.json').exists());self.assertFalse((self.root/('finished-'+NONCE+'.json')).exists())
if __name__=='__main__':unittest.main()
