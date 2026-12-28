import copy,runpy,unittest
from pathlib import Path
D=runpy.run_path(str(Path(__file__).with_name('diagnostic-full-replay-v2.py')))
def make():
 common={'columns':[dict(table='Foo',kind='r',name='value',type='text',notnull=True,generated='',identity='',collation='pg_catalog.default')],'history':{'x':dict(name='x',checksum='a'*64,finished=True,rolledback=False,digest='b'*64)},'hashes':{'Foo':dict(rows=2,digest='c'*64)},'constraints':[],'triggers':[]};cur=copy.deepcopy(common);arc=copy.deepcopy(common);details=[]
 for (table,name),(col,values) in D['CHECKS'].items():
  v1=', '.join("'%s'::character varying"%v for v in values);v2=', '.join("'%s'::character varying::text"%v for v in values);plain=', '.join("('%s'::character varying)::text"%v for v in values);expr=f'(({col})::text = ANY (ARRAY[{plain}]))'
  cur['constraints'].append(dict(table=table,name=name,definition=f'CHECK ({col}::text = ANY (ARRAY[{v1}]::text[]))',validated=True));arc['constraints'].append(dict(table=table,name=name,definition=f'CHECK ({col}::text = ANY (ARRAY[{v2}]))',validated=True));details.append(dict(table=table,name=name,definition=f'CHECK ({expr})',expr=expr,type='c',validated=True,enforced=True,noinherit=False,columns=[col]))
 signed=D['digest'](cur);cur['hashes']['Foo']['digest']='d'*64;return cur,arc,details,signed
class Proof(unittest.TestCase):
 def test_exact_fresh_user_row_drift_not_used(self):
  c,a,d,s=make();self.assertEqual(D['exact_replay_proof'](c,a,d,s),D['digest'](a))
 def test_archive_rows_and_schema_changes_fail_closed(self):
  for mut in (lambda c,a,d: a['hashes']['Foo'].update(digest='f'*64),lambda c,a,d: a['columns'][0].update(type='int'),lambda c,a,d: d[0].update(enforced=False),lambda c,a,d: d[0].update(expr='CHECK(FALSE)'),lambda c,a,d: a['constraints'][0].update(definition='CHECK (decision::text = ANY (ARRAY[\'HIDE\'::text]))'),lambda c,a,d: a['constraints'].pop()):
   c,a,d,s=make();mut(c,a,d);self.assertRaises(D['Block'],D['exact_replay_proof'],c,a,d,s)
 def test_closed_stage_route_codes(self):
  class EnhancedBlock(RuntimeError):pass
  enhanced={'Block':EnhancedBlock}
  for code in ('OLD_API_BASELINE_SMOKE_LAB_SERVICE_NOT_READY_ROOT_HTTP_MISMATCH','NEW_API_MIGRATED_SMOKE_LAB_SERVICE_NOT_READY_MARKET_STATUS_HTTP_MISMATCH','OLD_FRONTEND_STATIC_SMOKE_LAB_SERVICE_NOT_READY','POSTGRES_READY_LAB_SERVICE_NOT_READY','CLEANUP_REQUIRED_AFTER_NEW_API_MIGRATED_SMOKE'):
   self.assertEqual(D['safe_replay_code'](EnhancedBlock(code),enhanced),'PRIVATE_FULL_REPLAY_'+code)
  for error in (EnhancedBlock('SECRET_DATA'),ValueError('OLD_API_BASELINE_SMOKE_LAB_SERVICE_NOT_READY_ROOT_HTTP_MISMATCH')):
   self.assertEqual(D['safe_replay_code'](error,enhanced),'PRIVATE_FULL_REPLAY_FAILED')
if __name__=='__main__':unittest.main()
