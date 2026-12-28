#!/usr/bin/env python3
"""Durable intent filesystem/entrypoint regressions on disposable local fixtures."""
from contextlib import ExitStack, redirect_stdout
import importlib.util
import io
import json
import os
from pathlib import Path
import stat
import subprocess
import tempfile
import unittest
from unittest.mock import patch

PATH = Path(__file__).with_name('safe-schema-migration.py')
spec = importlib.util.spec_from_file_location('usd_schema_intent_test', PATH)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
OLD, NEW, OLD_TREE, NEW_TREE = 'a'*40, 'b'*40, 'c'*40, 'd'*40
API, DB = '1'*64, '2'*64
IMAGE = 'sha256:'+'3'*64


class IntentFixture(unittest.TestCase):
    def setUp(self):
        self.stack=ExitStack(); self.addCleanup(self.stack.close)
        self.uid=os.geteuid()
        self.state=Path(self.stack.enter_context(tempfile.TemporaryDirectory()))
        self.intent=self.state/'schema-mutation-intent.json'
        self.pin=self.state/'schema-pin'; self.pin.write_text(OLD_TREE+'\n'); self.pin.chmod(0o600)
        self.receipt=self.state/'initial-preflight';self.receipt.write_text(f'{NEW}\n{OLD}\n{DB[:12]}\n');self.receipt.chmod(0o600)
        for name,value in [('STATE',self.state),('INTENT',self.intent),('POLICY',self.pin),('RECEIPT',self.receipt),('INTENT_OWNER_UID',os.geteuid())]:
            self.stack.enter_context(patch.object(m,name,value))
        def fixture_private(path, *, directory=False):
            info=path.lstat()
            if info.st_uid!=self.uid or info.st_mode&0o077 or (not stat.S_ISDIR(info.st_mode) if directory else not stat.S_ISREG(info.st_mode)):
                raise ValueError('Untrusted fixture inode')
        self.stack.enter_context(patch.object(m,'private',side_effect=fixture_private))
        self.stack.enter_context(patch.object(m,'locked'))
        self.binding={'old':OLD,'new':NEW,'old_tree':OLD_TREE,'new_tree':NEW_TREE,
                      'api':API,'db':DB,'image':IMAGE,'receipt':'4'*64}

    def prepare(self):
        nonce=m.prepare_intent(self.binding)
        self.assertRegex(nonce,r'^[0-9a-f]{64}$')
        self.assertEqual(self.intent.stat().st_mode&0o777,0o600)
        self.assertEqual(m.read_intent(),{'protocol':1,'phase':'prepared','nonce':nonce,**self.binding})
        return nonce

    def consume(self):
        nonce=self.prepare();m.consume_intent(self.binding,nonce);self.assertEqual(m.read_intent()['phase'],'applying');return nonce

    def mock_complete_runtime(self):
        self.stack.enter_context(patch.object(m,'container',side_effect=lambda name:API[:12] if name=='api' else DB[:12]))
        return self.stack.enter_context(patch.object(m,'bind_database', side_effect=lambda service,short: API if service=='API' else DB))

    def test_prepare_is_durable_and_single_use_even_if_same_transition_retries(self):
        with patch.object(m,'sync_directory',wraps=m.sync_directory) as sync:
            nonce=self.prepare(); sync.assert_called()
            for binding,token in ((self.binding,'0'*64),({**self.binding,'new':'e'*40},nonce),({**self.binding,'db':'e'*64},nonce),({**self.binding,'receipt':'e'*64},nonce)):
                with self.subTest(binding=binding,token=token), self.assertRaises(ValueError): m.consume_intent(binding,token)
            with self.assertRaisesRegex(ValueError,'Unresolved durable'): m.prepare_intent(self.binding)
            m.consume_intent(self.binding,nonce);self.assertEqual(m.read_intent()['phase'],'applying')
            with self.assertRaisesRegex(ValueError,'phase'):m.consume_intent(self.binding,nonce)
            with self.assertRaisesRegex(ValueError,'Unresolved durable'): m.require_no_intent()
            self.assertGreaterEqual(sync.call_count,2)

    def test_existing_untrusted_or_malformed_marker_never_overwritten(self):
        for mode in ('dangling','directory','file'):
            with self.subTest(mode=mode):
                if mode=='dangling': self.intent.symlink_to(self.state/'not-present')
                elif mode=='directory': self.intent.mkdir()
                else: self.intent.write_text('broken'); self.intent.chmod(0o600)
                self.assertTrue(m.intent_exists())
                with self.assertRaisesRegex(ValueError,'Unresolved durable'):m.prepare_intent(self.binding)
                with self.assertRaises((ValueError,OSError)):m.read_intent()
                if mode=='directory':self.intent.rmdir()
                else:self.intent.unlink()
        nonce=self.prepare(); self.intent.chmod(0o644)
        with self.assertRaises(ValueError):m.consume_intent(self.binding,nonce)
        self.intent.chmod(0o600);data=m.read_intent();raw=json.dumps(data)
        for damaged in (raw.replace('"protocol": 1','"protocol": 1, "protocol": 1'),'{'+('x'*5000)):
            self.intent.write_text(damaged)
            with self.assertRaises(ValueError):m.read_intent()

    def test_prepare_fsync_failure_leaves_blocker_and_no_token(self):
        with patch.object(m,'sync_directory',side_effect=OSError('injected fsync failure')):
            with self.assertRaises(OSError):m.prepare_intent(self.binding)
        self.assertTrue(m.intent_exists());self.assertEqual(m.read_intent()['phase'],'prepared')
        with self.assertRaisesRegex(ValueError,'Unresolved durable'):m.prepare_intent(self.binding)

    def test_consume_fsync_failure_leaves_applying_and_cannot_replay(self):
        nonce=self.prepare()
        with patch.object(m,'sync_directory',side_effect=OSError('injected fsync failure')):
            with self.assertRaises(OSError):m.consume_intent(self.binding,nonce)
        self.assertEqual(m.read_intent()['phase'],'applying')
        with self.assertRaises(ValueError):m.consume_intent(self.binding,nonce)

    def test_finish_requires_pin_consumed_receipt_and_matching_runtime(self):
        nonce=self.consume();self.mock_complete_runtime()
        with self.assertRaisesRegex(ValueError,'pin or consumed'):m.finish_intent(self.binding,nonce)
        self.pin.write_text(NEW_TREE+'\n')
        with self.assertRaisesRegex(ValueError,'pin or consumed'):m.finish_intent(self.binding,nonce)
        self.receipt.unlink()
        with patch.object(m,'bind_database',return_value='e'*64), self.assertRaisesRegex(ValueError,'Runtime identity changed'):
            m.finish_intent(self.binding,nonce)
        self.assertEqual(m.read_intent()['phase'],'applying')

    def test_verified_boundary_archives_exact_intent_and_unblocks_only_on_success(self):
        nonce=self.consume();self.mock_complete_runtime();self.pin.write_text(NEW_TREE+'\n');self.receipt.unlink()
        m.finish_intent(self.binding,nonce)
        self.assertFalse(m.intent_exists());m.require_no_intent()
        archived=self.state/f'schema-mutation-verified-{nonce}.json'
        self.assertEqual(json.loads(archived.read_text()),{'protocol':1,'nonce':nonce,'phase':'verified',**self.binding})
        self.assertEqual(archived.stat().st_mode&0o777,0o600)
        self.assertEqual(self.pin.read_text(),NEW_TREE+'\n')

    def test_archive_collision_leaves_verified_active_intent_for_review(self):
        nonce=self.consume();self.mock_complete_runtime();self.pin.write_text(NEW_TREE+'\n');self.receipt.unlink()
        archived=self.state/f'schema-mutation-verified-{nonce}.json';archived.write_text('previous audit')
        with self.assertRaises(FileExistsError):m.finish_intent(self.binding,nonce)
        self.assertEqual(m.read_intent()['phase'],'verified'); self.assertEqual(archived.read_text(),'previous audit')
        with self.assertRaisesRegex(ValueError,'Unresolved durable'):m.require_no_intent()

    def setup_main(self, apply):
        self.stack.enter_context(patch.object(m.os,'geteuid',return_value=0))
        # Fixture SOURCE is a real secure directory but not a production repo.
        source=self.state/'source';source.mkdir(mode=0o700)
        self.stack.enter_context(patch.object(m,'SOURCE',source))
        source_stat=source.stat()
        if source_stat.st_uid!=0:
            from unittest.mock import MagicMock
            fake=MagicMock();fake.is_symlink.return_value=False;fake.lstat.return_value=type('Stat',(),{'st_uid':0,'st_mode':0o40700})()
            self.stack.enter_context(patch.object(m,'SOURCE',fake))
        self.stack.enter_context(patch.object(m,'container',side_effect=lambda name:API[:12] if name=='api' else DB[:12]))
        self.stack.enter_context(patch.object(m,'migration_state',return_value=(['fixture'],{})))
        def command(*args):
            if args[0]=='git' and 'rev-parse' in args:return OLD_TREE if args[-1].startswith(OLD) else NEW_TREE
            if args[0]=='docker' and '{{.Config.Image}}' in args:return 'ghcr.io/kolyagazha89/usd-2.0-api:'+OLD
            if args[0]=='docker' and '{{.Id}}' in args:
                if args[-1]==API[:12]:return API
                if args[-1]==DB[:12]:return DB
                return IMAGE
            if args[0]=='docker' and 'org.opencontainers.image.revision' in args[-2]:return NEW
            if args[0]=='docker' and '{{json .Config.Env}}' in args:return json.dumps(['DATABASE_URL=postgresql://qa:do-not-print@db:5432/fixture'])
            raise AssertionError('Unexpected fixture command')
        self.stack.enter_context(patch.object(m,'run',side_effect=command))
        self.stack.enter_context(patch.object(m,'row_counts',return_value={'Old':2}))
        return self.stack.enter_context(patch.object(m,'apply_or_reconcile',side_effect=apply))

    def invoke(self, mode, token=None):
        with patch.dict(os.environ, {'USD_SCHEMA_MUTATION_TOKEN': token or ''}), redirect_stdout(io.StringIO()) as output:
            status=m.main(['safe-schema-migration.py',mode,NEW,OLD,OLD_TREE])
        self.assertEqual(status,0)
        self.assertNotIn('do-not-print',output.getvalue())
        return output.getvalue().strip()

    def test_full_entrypoint_prepares_then_only_verified_same_candidate_resolves(self):
        def successful(*args):
            self.assertEqual(m.read_intent()['phase'],'applying')
            self.pin.write_text(NEW_TREE+'\n');self.receipt.unlink()
        apply=self.setup_main(successful); nonce=self.invoke('--prepare-intent');self.assertRegex(nonce,r'^[0-9a-f]{64}$');apply.assert_not_called()
        result=self.invoke('--apply',nonce);self.assertNotIn(nonce,result);apply.assert_called_once();self.assertFalse(m.intent_exists())
        self.assertEqual(self.pin.read_text(),NEW_TREE+'\n')

    def test_entrypoint_failure_or_missing_proof_leaves_active_guard(self):
        def failed(*args):raise ValueError('injected SQL failure')
        apply=self.setup_main(failed);nonce=self.invoke('--prepare-intent')
        with self.assertRaisesRegex(ValueError,'injected SQL failure'): self.invoke('--apply',nonce)
        self.assertEqual(m.read_intent()['phase'],'applying');apply.assert_called_once()
        for mode in ('--check','--prepare-intent'):
            with self.assertRaisesRegex(ValueError,'Unresolved durable'): self.invoke(mode)
        with self.assertRaisesRegex(ValueError,'phase'):self.invoke('--apply',nonce)
        apply.assert_called_once()

    def test_entrypoint_missing_or_changed_receipt_token_never_calls_sql(self):
        apply=self.setup_main(lambda *args:None)
        with self.assertRaises(ValueError):self.invoke('--apply')
        nonce=self.invoke('--prepare-intent')
        with self.assertRaises(ValueError):self.invoke('--apply','e'*64)
        # Same exact receipt text and fresh mtime, but a different inode.
        replacement=self.state/'replacement';replacement.write_bytes(self.receipt.read_bytes());replacement.chmod(0o600);os.replace(replacement,self.receipt)
        with self.assertRaisesRegex(ValueError,'does not match exact transition'):self.invoke('--apply',nonce)
        apply.assert_not_called();self.assertEqual(m.read_intent()['phase'],'prepared')

    def test_no_public_clear_command_and_guard_paths_before_shortcuts(self):
        source=PATH.read_text();auto=PATH.with_name('auto-deploy.sh').read_text();release=PATH.with_name('release-approved.sh').read_text();installer=PATH.with_name('install-local-deployer.sh').read_text()
        for mode in ('--clear-intent','--finish-intent','--resolve-intent'):
            with self.assertRaises(ValueError):m.main(['safe-schema-migration.py',mode,NEW,OLD,OLD_TREE])
        self.assertLess(auto.index('finish SCHEMA_MUTATION_UNRESOLVED'),auto.index('fetch --no-tags --depth=1 origin main'))
        self.assertLess(auto.index('finish SCHEMA_MUTATION_UNRESOLVED'),auto.index('finish ALREADY_CURRENT'))
        self.assertLess(auto.index('--prepare-intent'),auto.index('USD_SCHEMA_MUTATION_TOKEN="$mutation_token"'))
        self.assertLess(release.index('Unresolved durable schema mutation intent'),release.index('Already at requested SHA'))
        self.assertLess(installer.index('Unresolved durable schema mutation intent'),installer.index('install -o root'))
        self.assertLess(installer.index('release-approved.sh /usr/local/sbin/usd-release-approved'),installer.index('auto-deploy.sh /usr/local/sbin/usd-auto-deploy'))
        self.assertLess(source.index('consume_intent(binding, nonce)\n    apply_or_reconcile'),source.index('finish_intent(binding, nonce)\n    return 0'))


@unittest.skipUnless(os.geteuid()==0,'run in disposable root user namespace/CI')
class RealRootBoundaries(unittest.TestCase):
    def test_root_private_files_and_inherited_inode_lock(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory); lock=root/'lock'; state=root/'state';state.mkdir(mode=0o700)
            code="""import importlib.util,os,sys
from pathlib import Path
s=importlib.util.spec_from_file_location('fixture',sys.argv[1]);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
m.LOCK=sys.argv[2];m.STATE=Path(sys.argv[3]);m.INTENT=m.STATE/'schema-mutation-intent.json'
b={'old':'a'*40,'new':'b'*40,'old_tree':'c'*40,'new_tree':'d'*40,'api':'1'*64,'db':'2'*64,'image':'sha256:'+'3'*64,'receipt':'4'*64}
n=m.prepare_intent(b);assert m.read_intent()['nonce']==n;assert m.INTENT.stat().st_uid==0
m.consume_intent(b,n);assert m.read_intent()['phase']=='applying'
Path(m.LOCK).rename(m.LOCK+'.original');Path(m.LOCK).touch()
try:m.locked();raise AssertionError('replacement lock must fail')
except (OSError,ValueError):pass
"""
            command='umask 077; exec 9>"$1"; flock -n 9; export USD_DEPLOY_LOCK_HELD=1; python3 -B -c "$2" "$3" "$1" "$4"'
            result=subprocess.run(['bash','-c',command,'fixture',str(lock),code,str(PATH),str(state)],capture_output=True,text=True)
            self.assertEqual(result.returncode,0,result.stderr)
            self.assertEqual((state/'schema-mutation-intent.json').stat().st_mode&0o777,0o600)

    def test_direct_release_and_installer_refuse_even_malformed_or_dangling_marker(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory);state=root/'state';state.mkdir(mode=0o700); lock=root/'lock'
            release=PATH.with_name('release-approved.sh').read_text();installer=PATH.with_name('install-local-deployer.sh').read_text()
            for name,script,args in [('release',release,[NEW]),('installer',installer,[]),('retry-installer',installer,['--review-quarantined-schema-release'])]:
                script=script.replace('/var/lib/usd-deployer',str(state)).replace('/run/lock/usd-home-deploy.lock',str(lock))
                target=root/name;target.write_text(script)
                marker=state/'schema-mutation-intent.json'
                for symlink in (False,True):
                    if symlink: marker.symlink_to(root/'missing')
                    else: marker.write_text('broken intent');marker.chmod(0o600)
                    result=subprocess.run(['bash',str(target),*args],capture_output=True,text=True)
                    self.assertNotEqual(result.returncode,0,(name,symlink,result.stdout,result.stderr))
                    self.assertIn('Unresolved durable schema mutation intent',result.stderr)
                    self.assertTrue(os.path.lexists(marker)); marker.unlink()


if __name__=='__main__':unittest.main()
