import copy, runpy, unittest
from pathlib import Path
D=runpy.run_path(str(Path(__file__).with_name('diagnostic-receipt.py')))
report,digest,Block=D['report'],D['digest'],D['Block']
def sample():return {'columns':[dict(table='Foo',kind='r',name='value',type='text',notnull=True,generated='',identity='',collation='pg_catalog.default')],'history':{'x':dict(name='x',checksum='a'*64,finished=True,rolledback=False,digest='b'*64)},'hashes':{'Foo':dict(rows=2,digest='c'*64)},'constraints':[dict(table='Foo',name='foo_nn',definition='NOT NULL secret_value',validated=True)],'triggers':[]}
class Diagnostic(unittest.TestCase):
 def test_mixed_exact_prior_proof(self):
  old=sample();current=copy.deepcopy(old);current['hashes']['Foo']['digest']='d'*64;restored=copy.deepcopy(old);restored['constraints'][0]['definition']='different private_value';out=report(current,restored,digest(old))
  self.assertEqual(out['combinations_checked'],4);self.assertEqual(out['signed_match_choices'],[dict(columns='equal',history='equal',hashes='archive',constraints='current',triggers='equal')]);self.assertTrue(out['archive_row_and_history_proven']);self.assertIn('definition',out['metadata_differences']['constraints']['examples'][0]['fields']);self.assertNotIn('secret_value',str(out));self.assertNotIn('private_value',str(out));self.assertNotIn('c'*64,str(out));self.assertFalse(out['live_apply_allowed'])
 def test_no_proof_does_not_infer(self):
  old=sample();current=copy.deepcopy(old);restored=copy.deepcopy(old);current['hashes']['Foo']['digest']='d'*64;restored['hashes']['Foo']['digest']='e'*64;out=report(current,restored,digest(old));self.assertEqual(out['signed_match_choices'],[]);self.assertFalse(out['archive_row_and_history_proven'])
 def test_same_proof(self):
  old=sample();out=report(old,old,digest(old));self.assertEqual(out['combinations_checked'],1);self.assertTrue(out['archive_row_and_history_proven'])
 def test_malformed_cannot_echo_values(self):
  old=sample();old['hashes']['Foo']['raw']='private';self.assertRaises(Block,report,old,sample(),'a'*64)
if __name__=='__main__':unittest.main()
