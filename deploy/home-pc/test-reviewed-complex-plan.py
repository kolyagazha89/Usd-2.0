#!/usr/bin/env python3
"""Synthetic exact git objects and Ed25519 verification, no production access."""
import copy
import importlib.util
import pathlib
import subprocess
import tempfile
import unittest

here=pathlib.Path(__file__).parent
spec=importlib.util.spec_from_file_location('plan',here/'reviewed-complex-plan.py')
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)
OCI={svc:f"ghcr.io/kolyagazha89/usd-2.0-{svc}@sha256:"+h*64 for svc,h in [('api','a'),('frontend','b')]}

class ExactPlan(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.root=pathlib.Path(self.temp.name)
        self.git("init","-q")
        self.git("config","user.name","QA")
        self.git("config","user.email","qa@example.invalid")
        for path,body in {
            'backend/prisma/schema.prisma':'model Sample {}',
            'backend/prisma/seed.ts':'// seed',
            'backend/prisma/test-seed.ts':'// test seed',
            'backend/prisma7.config.ts':'// config',
            'backend/prisma/migrations/migration_lock.toml':'provider="postgresql"',
            'backend/prisma/migrations/20260101000000_base/migration.sql':'CREATE TABLE t(id int);'
        }.items():
            f=self.root/path;f.parent.mkdir(parents=True,exist_ok=True);f.write_text(body)
        self.git("add",".");self.git("commit","-qm","old")
        self.old=self.git("rev-parse","HEAD").strip()
        f=self.root/'backend/prisma/migrations/20260101000001_backfill/migration.sql'
        f.parent.mkdir();f.write_text('UPDATE "t" SET id=2; CREATE FUNCTION fixture() RETURNS int AS $$ SELECT 1 $$ LANGUAGE sql;')
        (self.root/'backend/prisma/schema.prisma').write_text('model Sample {id Int @id}')
        self.git("add",".");self.git("commit","-qm","new")
        self.new=self.git("rev-parse","HEAD").strip()
        g=p.GitObjects(self.root/'.git')
        self.before=g.snapshot_commit(self.old,g.commit_tree(self.old))
        self.after=g.snapshot_commit(self.new,g.commit_tree(self.new))
    def tearDown(self):self.temp.cleanup()
    def git(self,*a):
        return subprocess.check_output(['git','-C',str(self.root),*a],text=True)
    def test_exact_complex_diagnostic_and_plan_only(self):
        plan=p.build_plan(self.before,self.after,OCI)
        self.assertEqual(plan['classification']['added_migrations'],['20260101000001_backfill'])
        self.assertEqual(plan['classification']['reasons'],['DOLLAR_SQL','TRIGGER_OR_FUNCTION','BACKFILL'])
        self.assertFalse(p.report(plan,'NOT_PROVIDED')['live_apply_allowed'])
    def test_history_rewrite_reorder_malformed_oci_rejected(self):
        for kind in ('rewrite','reorder','config','missing','oci'):
            after=copy.deepcopy(self.after);oci=copy.deepcopy(OCI)
            if kind=='rewrite':after['migrations'][0]['sha256']='f'*64
            elif kind=='reorder':after['migrations'].reverse()
            elif kind=='config':after['config_sha256']='f'*64
            elif kind=='missing':after['migrations'].pop()
            else:oci['api']='evil.invalid/image@sha256:'+'f'*64
            with self.subTest(kind=kind),self.assertRaises(p.Refused):p.build_plan(self.before,after,oci)
    def test_real_signature_bound_to_exact_plan(self):
        plan=p.build_plan(self.before,self.after,OCI)
        key=self.root/'key.pem';pub=self.root/'pub.pem';body=self.root/'body';sig=self.root/'sig'
        subprocess.run(['openssl','genpkey','-algorithm','ED25519','-out',str(key)],check=True,
                       stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        subprocess.run(['openssl','pkey','-in',str(key),'-pubout','-out',str(pub)],check=True)
        pem=pub.read_bytes()
        permit={'protocol':2,'purpose':p.PERMIT_PURPOSE,'profile':p.PROFILE,
                'manifest_sha256':p.plan_digest(plan),'key_id':p.key_id(pem),'nonce':'a'*32,
                'issued_at':10,'not_before':10,'expires':100}
        body.write_bytes(p.canonical(permit))
        subprocess.run(['openssl','pkeyutl','-sign','-inkey',str(key),'-rawin','-in',str(body),'-out',str(sig)],check=True)
        self.assertEqual(p.verify_signed_plan(body.read_bytes(),sig.read_bytes(),pem,plan,now=30),p.SIGNED_PLAN_ONLY)
        self.assertFalse(p.report(plan,p.SIGNED_PLAN_ONLY)['live_apply_allowed'])
        for altered in (dict(permit,profile='other'),dict(permit,expires=20)):
            with self.assertRaises(p.Refused):p.verify_signed_plan(p.canonical(altered),sig.read_bytes(),pem,plan,now=30)
        with self.assertRaises(p.Refused):p.verify_signed_plan(body.read_bytes(),sig.read_bytes(),pem,dict(plan,profile='other'),now=30)

if __name__=='__main__':unittest.main()
