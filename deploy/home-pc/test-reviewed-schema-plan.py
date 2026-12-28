#!/usr/bin/env python3
"""Read-only planner tests: no Docker/production, only Git fixture and test key."""
import base64
import copy
import hashlib
import importlib.util
import json
import os
import stat
from types import SimpleNamespace
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

SCRIPT=Path(__file__).with_name('reviewed-schema-plan.py')
spec=importlib.util.spec_from_file_location('usd_plan',SCRIPT)
r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
ROOT=SCRIPT.parent.parent.parent
# The exact authored tree is retained in the integration repository; the public
# squash SHA may not exist locally, so inspect immutable tree objects directly.
GITDIR=ROOT/'.git'
if GITDIR.is_file():
    resolved=subprocess.check_output(['git','rev-parse','--path-format=absolute','--git-common-dir'],cwd=ROOT,text=True).strip()
    GITDIR=Path(resolved)


class SourceManifest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        git=r.GitObjects(GITDIR)
        cls.old=git.snapshot_tree(r.OLD_TREE,r.OLD)
        cls.new=git.snapshot_tree(r.NEW_TREE,r.NEW)
        cls.plan=r.build_plan(cls.old,cls.new)

    def test_exact_118_to_125_and_no_historical_mutations(self):
        self.assertEqual(len(self.plan['old']['migrations']),118)
        self.assertEqual(len(self.plan['new']['migrations']),125)
        self.assertEqual(self.plan['new']['migrations'][:118],self.plan['old']['migrations'])
        self.assertEqual(self.plan['classification']['kind'],'REVIEW_REQUIRED')
        self.assertEqual(self.plan['classification']['reasons'],['COUNT_GT_3','DOLLAR_SQL','TRIGGER_OR_FUNCTION','BACKFILL'])
        self.assertFalse(self.plan['scope']['live_apply'])
        self.assertFalse(self.plan['scope']['feature_activation'])
        self.assertEqual(self.plan['new']['prisma_tree'],r.NEW_PRISMA)
        self.assertEqual(self.plan['oci'],r.OCI)

    def test_exact_profile_refuses_source_or_migration_mutation(self):
        for field in ('commit','tree','prisma_tree','schema_sha256','config_sha256','lock_sha256'):
            changed=copy.deepcopy(self.new);changed[field]='0'*len(changed[field])
            with self.subTest(field=field),self.assertRaises(r.Refused):r.build_plan(self.old,changed)
        for action in ('alter','extra','missing','reorder'):
            changed=copy.deepcopy(self.new)
            rows=changed['migrations']
            if action=='alter':rows[0]['sha256']='0'*64
            if action=='extra':rows.append({'name':'20261227000000_unknown','sha256':'a'*64})
            if action=='missing':rows.pop()
            if action=='reorder':rows[-1],rows[-2]=rows[-2],rows[-1]
            with self.subTest(action=action),self.assertRaises(r.Refused):r.build_plan(self.old,changed)

    def test_inventory_refuses_missing_and_corrupt_objects_without_fetch(self):
        git=r.GitObjects(GITDIR)
        with patch.object(git,'git',return_value=b'wrong content') as wrapped:
            with self.assertRaises(r.Refused):git.object(r.NEW_TREE,'tree')
            self.assertEqual(wrapped.call_count,1)
        with patch.object(git,'git') as wrapped:
            with self.assertRaises(r.Refused):git.object('a'*40,'blob')
            wrapped.assert_not_called()


class SignedPlan(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        git=r.GitObjects(GITDIR)
        cls.plan=r.build_plan(git.snapshot_tree(r.OLD_TREE,r.OLD),git.snapshot_tree(r.NEW_TREE,r.NEW))
        cls.now=1798293300

    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
        d=Path(self.temp.name);self.secret=d/'fixture-key.pem';self.public=d/'fixture-public.pem'
        subprocess.run(['/usr/bin/openssl','genpkey','-algorithm','ED25519','-out',str(self.secret)],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        subprocess.run(['/usr/bin/openssl','pkey','-in',str(self.secret),'-pubout','-out',str(self.public)],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        self.key=self.public.read_bytes();self.payload={'protocol':1,'purpose':r.PERMIT_PURPOSE,'profile':r.PROFILE,
            'manifest_sha256':r.plan_digest(self.plan),'key_id':r.key_id(self.key),'nonce':'a'*32,
            'issued_at':self.now-10,'not_before':self.now-5,'expires':self.now+300}

    def sign(self,payload):
        d=Path(self.temp.name);raw=d/'test-payload';sig=d/'test-signature';raw.write_bytes(payload)
        subprocess.run(['/usr/bin/openssl','pkeyutl','-sign','-inkey',str(self.secret),'-rawin','-in',str(raw),'-out',str(sig)],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        return sig.read_bytes()

    def test_real_openssl_ed25519_signature_for_exact_plan_only(self):
        raw=r.canonical(self.payload);sig=self.sign(raw)
        self.assertEqual(r.verify_signed_plan(raw,sig,self.key,self.plan,now=self.now),r.SIGNED_PLAN_ONLY)
        self.assertIn('NO_ADMISSION',r.SIGNED_PLAN_ONLY)

    def test_invalid_freshness_purpose_scope_source_key_and_unknown_fields_refused_even_when_signed(self):
        cases=[{'expires':self.now-1},{'issued_at':self.now+1},{'not_before':self.now+5},
               {'expires':self.now+r.MAX_PERMIT_AGE+1000},{'manifest_sha256':'b'*64},
               {'nonce':'x'*32},{'key_id':'f'*64},{'purpose':'live_apply'},{'profile':'other'},
               {'protocol':True},{'scope':{'live_apply':True}}]
        for patch_fields in cases:
            raw=r.canonical({**self.payload,**patch_fields});sig=self.sign(raw)
            with self.subTest(patch=patch_fields),self.assertRaises(r.Refused):
                r.verify_signed_plan(raw,sig,self.key,self.plan,now=self.now)

    def test_bad_signature_noncanonical_duplicate_and_wrong_key_rejected(self):
        raw=r.canonical(self.payload);sig=self.sign(raw)
        for bad in (b'\0'*64,sig[:-1],bytes([sig[0]^1])+sig[1:]):
            with self.assertRaises(r.Refused):r.verify_signed_plan(raw,bad,self.key,self.plan,now=self.now)
        for malformed in (raw+b'\n',b'{"protocol":1,"protocol":1}',b'["anything"]'):
            with self.assertRaises(r.Refused):r.verify_signed_plan(malformed,self.sign(malformed),self.key,self.plan,now=self.now)
        other=Path(self.temp.name)/'other-key';otherpub=Path(self.temp.name)/'other-pub'
        subprocess.run(['/usr/bin/openssl','genpkey','-algorithm','ED25519','-out',str(other)],check=True)
        subprocess.run(['/usr/bin/openssl','pkey','-in',str(other),'-pubout','-out',str(otherpub)],check=True)
        other_key=otherpub.read_bytes()
        new_raw=r.canonical({**self.payload,'key_id':r.key_id(other_key)})
        with self.assertRaises(r.Refused):r.verify_signed_plan(new_raw,self.sign(new_raw),other_key,self.plan,now=self.now)
        for bad in (b'not PEM',self.key.replace(b'PUBLIC KEY',b'PRIVATE KEY')):
            with self.assertRaises(r.Refused):r.key_id(bad)


class ReadOnlyChecks(unittest.TestCase):
    def test_local_image_metadata_matches_immutable_digest_and_revision(self):
        service='api';ref=r.OCI[service]
        image={'Id':'sha256:'+'1'*64,'RepoDigests':[ref],
               'Config':{'Labels':{'org.opencontainers.image.revision':r.NEW}}}
        self.assertEqual(r.image_identity([image],service),'sha256:'+'1'*64)
        for bad in ({**image,'RepoDigests':['wrong']},{**image,'Config':{'Labels':{}}},
                    {**image,'Id':'wrong'},{**image,'RepoDigests':[ref,ref[:-1]+'0']}):
            with self.assertRaises(r.Refused):r.image_identity([bad],service)

    def test_docker_read_only_path_pinned_socket_and_tag_identity(self):
        ids={s:'sha256:'+str(i)*64 for i,s in enumerate(r.OCI,1)}
        def fake(*args,**kwargs):
            self.assertEqual(args[:4],('/usr/bin/docker','--host','unix:///var/run/docker.sock','image'))
            self.assertEqual(args[4], 'inspect')
            service='frontend' if 'frontend' in args[-1] else 'api'
            return json.dumps([{'Id':ids[service],'RepoDigests':[r.OCI[service]],'Config':{'Labels':{'org.opencontainers.image.revision':r.NEW}}}]).encode()
        with patch.object(r,'run',side_effect=fake):
            self.assertEqual(r.local_images(),ids)

    def test_main_exact_and_redirect_not_accepted(self):
        with patch.object(r,'run',return_value=(r.NEW+'\trefs/heads/main\n').encode()) as run:
            r.main_tip(); self.assertIn(r.REPO,run.call_args.args)
            self.assertNotIn('fetch',run.call_args.args)
        for out in (r.OLD+'\trefs/heads/main\n',r.NEW+'\trefs/heads/main\nextra'):
            with patch.object(r,'run',return_value=out.encode()),self.assertRaises(r.Refused):r.main_tip()

    def test_root_input_and_sticky_lock_validation(self):
        for uid,mode in ((1000,stat.S_IFREG|0o600),(0,stat.S_IFLNK|0o777),(0,stat.S_IFREG|0o666)):
            path=Mock();path.lstat.return_value=SimpleNamespace(st_uid=uid,st_mode=mode)
            with self.assertRaises(r.Refused):r.trusted(path)
        rootlock=SimpleNamespace(st_uid=0,st_mode=stat.S_IFREG|0o644,st_dev=1,st_ino=5)
        for directory_mode,fd_inode,allowed in ((0o1777,5,True),(0o755,5,True),(0o777,5,False),(0o1777,9,False)):
            directory=SimpleNamespace(st_uid=0,st_mode=stat.S_IFDIR|directory_mode)
            with patch.dict(os.environ,{'USD_DEPLOY_LOCK_HELD':'1'}),patch.object(r,'trusted_parents'), \
                 patch.object(r.Path,'lstat',autospec=True,side_effect=lambda path:directory if path==r.LOCK.parent else rootlock), \
                 patch.object(r.os,'fstat',return_value=SimpleNamespace(st_dev=1,st_ino=fd_inode)), \
                 patch.object(r.os,'readlink',return_value=str(r.LOCK)),patch.object(r.fcntl,'flock') as flock:
                if allowed:r.check_lock();flock.assert_called_once()
                else:
                    with self.assertRaises(r.Refused):r.check_lock()
                    flock.assert_not_called()

    def test_cli_refuses_mutating_or_arbitrary_plan_command_before_any_host_operation(self):
        with patch.object(r,'check_root_install') as root:
            for argv in (['apply',r.PROFILE],['inspect','any-profile'],['inspect',r.PROFILE,'--force'],
                         ['inspect',r.PROFILE,'--permit','/arbitrary/path']):
                with self.assertRaises(r.Refused):r.main(argv)
            root.assert_not_called()

    def test_runner_caps_output_and_timeout_and_does_not_log_untrusted_stderr(self):
        self.assertEqual(r.run(sys.executable,'-c','print("ok")',maximum=3),b'ok\n')
        with self.assertRaisesRegex(r.Refused,'bound'):
            r.run(sys.executable,'-c','print("x"*10000)',maximum=16)
        with self.assertRaisesRegex(r.Refused,'timed out'):
            r.run(sys.executable,'-c','import time;time.sleep(5)',timeout=0.1)
        with self.assertRaisesRegex(r.Refused,'command refused'):
            r.run(sys.executable,'-c','import sys;print("secret",file=sys.stderr);sys.exit(1)')

    def test_report_never_grants_live_admission(self):
        git=r.GitObjects(GITDIR)
        plan=r.build_plan(git.snapshot_tree(r.OLD_TREE,r.OLD),git.snapshot_tree(r.NEW_TREE,r.NEW))
        for status in ('NOT_PROVIDED',r.SIGNED_PLAN_ONLY):
            report=r.report(plan,status)
            self.assertEqual(report['outcome'],'REVIEW_PLAN_ONLY_NO_ADMISSION')
            self.assertFalse(report['live_apply_allowed'])
            self.assertFalse(report['candidate_image_signature_verified'])
            self.assertFalse(report['real_backup_rehearsed'])
            self.assertFalse(report['nonce_consumed'])


if __name__=='__main__':unittest.main()
