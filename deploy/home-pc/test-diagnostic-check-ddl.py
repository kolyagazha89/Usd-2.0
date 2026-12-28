import runpy,unittest
from pathlib import Path
D=runpy.run_path(str(Path(__file__).with_name('diagnostic-check-ddl.py')))
class Disclosure(unittest.TestCase):
 def test_all_known_check_forms(self):
  self.assertEqual(len(D['CHECKS']),13)
  for _,rule in D['CHECKS'].items():
   col,values=rule;arr=', '.join("'%s'::character varying"%v for v in values);other=', '.join("'%s'::text"%v for v in values)
   for text in [f'CHECK ((({col})::text = ANY ((ARRAY[{arr}])::text[])))',f'CHECK (({col})::text = ANY (ARRAY[{other}]))',f"CHECK ({col}::text = ANY ('{{{','.join(values)}}}'::text[]))"]:
    self.assertEqual(D['public_definition'](text,rule),text)
 def test_unknown_not_disclosed(self):
  rule=('decision',('DISMISS','HIDE'));self.assertIsNone(D['public_definition']("CHECK (decision::text = ANY (ARRAY['SECRET'::text, 'HIDE'::text]))",rule));self.assertIsNone(D['public_definition']("CHECK (decision::text = ANY (ARRAY['DISMISS'::text, 'HIDE'::text])) AND private_value",rule))
if __name__=='__main__':unittest.main()
