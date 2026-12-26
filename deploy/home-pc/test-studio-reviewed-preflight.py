#!/usr/bin/env python3
"""Deterministic Studio preflight tests; NEVER contact actual Docker or DB."""
import contextlib
import copy
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

MODULE = Path(__file__).with_name('studio-reviewed-preflight.py')
spec = importlib.util.spec_from_file_location('studio_preflight', MODULE)
p = importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)


def source_repo():
    return Path(os.environ.get('USD_STUDIO_PREFLIGHT_TEST_SOURCE', str(MODULE.parent.parent.parent)))


def local_git(*args, binary=False):
    out = subprocess.check_output(['git', '-C', str(source_repo()), *args], stderr=subprocess.DEVNULL)
    return out if binary else out.decode().strip()


def container_envs():
    expected = {'USD_IMAGE_TAG': p.OLD, 'POSTGRES_DB': 'fixture_db', 'POSTGRES_USER': 'fixture_user',
                'POSTGRES_PASSWORD': 'synthetic:pass', 'DATABASE_URL':
                'postgresql://fixture_user:synthetic%3Apass@db:5432/fixture_db?schema=public'}
    api = {'Config': {'Env': ['DATABASE_URL=' + expected['DATABASE_URL']]}}
    db = {'Config': {'Env': [key + '=' + expected[key] for key in ('POSTGRES_DB', 'POSTGRES_USER', 'POSTGRES_PASSWORD')]},
          'State': {'Health': {'Status': 'healthy'}}, 'Mounts': [{'Destination': '/var/lib/postgresql',
          'Type': 'volume', 'RW': True, 'Name': 'usd-home_postgres18_data', 'Source': '/disposable-volume'}]}
    return expected, api, db


def identity():
    return {'database': 'fixture_db', 'user': 'fixture_user', 'version': '180007', 'system': '1234567',
            'oid': '16000', 'recovery': False, 'readonly': 'on'}


class Sources(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Source object reads (no remote fetch); exact previous and next reviewed
        # Git objects must exist. A shallow checkout is a real failure.
        with patch.object(p, 'git', side_effect=local_git), patch.object(p, 'trusted'):
            cls.expected = p.reviewed_source()

    def test_exact_pinned_sql_and_history_from_real_git_objects(self):
        self.assertEqual(len(self.expected), 118)
        self.assertEqual(p.manifest_digest(self.expected), p.OLD_MANIFEST)
        self.assertEqual(local_git('rev-parse', p.NEW + ':' + p.MIGRATION_PATH), p.MIGRATION_BLOB)
        rows = [{'name': k, 'sha256': v, 'finished': True, 'rolled_back': False} for k, v in self.expected.items()]
        p.verify_history(rows, self.expected)
        for mutation in (rows[1:], rows + [{'name': p.MIGRATION, 'sha256': p.MIGRATION_SHA, 'finished': True, 'rolled_back': False}],
                         [{**rows[0], 'finished': False}, *rows[1:]], [{**rows[0], 'rolled_back': True}, *rows[1:]],
                         [rows[1], *rows[1:]], [{**rows[0], 'sha256': 'f'*64}, *rows[1:]]):
            with self.subTest(mutation=mutation[0]['name']), self.assertRaises(p.Refused):
                p.verify_history(mutation, self.expected)

    def test_nonreviewed_tree_and_extra_sql_refused(self):
        cases = [(('rev-parse', p.NEW + '^{tree}'), 'a'*40),
                 (('rev-parse', p.NEW + ':backend/prisma'), 'a'*40),
                 (('rev-parse', p.NEW + ':' + p.MIGRATION_PATH), 'a'*40),
                 (('diff', '--no-renames', '--name-status', p.OLD, p.NEW, '--', 'backend/prisma'),
                  'A\t'+p.MIGRATION_PATH+'\nM\tbackend/prisma/schema.prisma\nA\tbackend/prisma/extra.sql')]
        for sought, changed in cases:
            def git(*args, binary=False):
                return changed if args == sought else local_git(*args, binary=binary)
            with self.subTest(args=sought), patch.object(p, 'git', side_effect=git), patch.object(p, 'trusted'), self.assertRaises(p.Refused):
                p.reviewed_source()

    def test_main_drift_fails_closed(self):
        for response in ([p.REPO, p.NEW+'\trefs/heads/main'], [p.REPO, p.OLD+'\trefs/heads/main'],
                         [p.REPO, p.NEW+'\trefs/heads/main\n'+p.OLD+'\trefs/heads/main'], ['wrong-repo']):
            with patch.object(p, 'git', side_effect=response):
                if response == [p.REPO, p.NEW+'\trefs/heads/main']:
                    p.main_tip()
                else:
                    with self.assertRaises(p.Refused):
                        p.main_tip()


class Runtime(unittest.TestCase):
    def test_db_target_and_volume(self):
        expected, api, db = container_envs()
        self.assertEqual(p.verify_db_config(api, db, expected)[0], 'usd-home_postgres18_data')
        for modified in ('?host=remote&schema=public', '?schema=public&schema=public', '?schema=private', '#leak'):
            e, a, d = copy.deepcopy((expected, api, db))
            e['DATABASE_URL'] = e['DATABASE_URL'].split('?')[0]+modified
            a['Config']['Env'] = ['DATABASE_URL='+e['DATABASE_URL']]
            with self.subTest(modified=modified), self.assertRaises(p.Refused):
                p.verify_db_config(a, d, e)
        for field, value in (('Name', 'other-db'), ('RW', False), ('Type', 'bind')):
            e, a, d = copy.deepcopy((expected, api, db))
            d['Mounts'][0][field] = value
            with self.subTest(field=field), self.assertRaises(p.Refused):
                p.verify_db_config(a, d, e)
        e, a, d = copy.deepcopy((expected, api, db))
        a['Config']['Env'] += a['Config']['Env']
        with self.assertRaises(p.Refused):
            p.verify_db_config(a, d, e)
        e, a, d = copy.deepcopy((expected, api, db))
        d['State']['Health']['Status'] = 'unhealthy'
        with self.assertRaises(p.Refused):
            p.verify_db_config(a, d, e)

    def test_identity_requires_local_and_actual_app_readonly_same_pg18(self):
        expected, _, _ = container_envs()
        self.assertEqual(p.verify_identity(identity(), identity(), expected), identity())
        for key, value in (('system', '7654321'), ('oid', '42'), ('database', 'other'), ('readonly', 'off'),
                           ('version', '160007'), ('recovery', True)):
            differing = {**identity(), key: value}
            with self.subTest(key=key), self.assertRaises(p.Refused):
                p.verify_identity(identity(), differing, expected)
            if key not in ('system','oid'):
                with self.assertRaises(p.Refused):
                    p.verify_identity(differing, differing, expected)

    def test_query_helpers_use_actual_readonly_clients(self):
        with patch.object(p, 'run', return_value='t') as execute:
            self.assertEqual(p.db_query('a'*64, p.ABSENT_SQL), 't')
        args = execute.call_args.args
        self.assertIn('PGOPTIONS=-c default_transaction_read_only=on -c statement_timeout=10000 -c lock_timeout=1000', args)
        self.assertIn('-c "$1"', args[-3]); self.assertEqual(args[-1], p.ABSENT_SQL)
        with patch.object(p, 'run', return_value=json.dumps(identity())) as execute:
            self.assertEqual(p.app_db_identity('b'*64), identity())
        self.assertIn("BEGIN READ ONLY", execute.call_args.args[-2]); self.assertEqual(execute.call_args.args[-1], p.IDENTITY_SQL)

    def test_live_snapshot_refuses_existing_projection_even_with_exact_history(self):
        expected, api, db = container_envs()
        api.update(Id='a'*64, Image='sha256:'+'a'*64)
        front={'Id':'b'*64,'Image':'sha256:'+'b'*64}
        db['Id']='c'*64
        for absent in ('t','f'):
            with self.subTest(absent=absent), patch.object(p,'read_deploy_env',return_value=expected), \
                 patch.object(p,'container',side_effect=[api,front,db]), patch.object(p,'running_images'), \
                 patch.object(p,'app_db_identity',return_value=identity()), \
                 patch.object(p,'db_query',side_effect=[json.dumps(identity()),'[]',absent]):
                if absent == 't':
                    self.assertEqual(p.live_snapshot({})[2], db['Id'])
                else:
                    with self.assertRaises(p.Refused): p.live_snapshot({})

    def test_candidate_requires_verified_exact_digest_and_stable_local_id(self):
        def proof(_helper, service, revision):
            return json.dumps({'image': p.service_repo(service)+'@'+p.DIGESTS[service],
                               'revision': revision, 'id': 'sha256:'+'b'*64})
        with patch.object(p, 'helper', side_effect=proof), patch.object(p, 'run', return_value='sha256:'+'b'*64):
            self.assertEqual(p.candidate_images(), {'api':'sha256:'+'b'*64,'frontend':'sha256:'+'b'*64})
        with patch.object(p, 'helper', side_effect=proof), patch.object(p, 'run', return_value='sha256:'+'f'*64), self.assertRaises(p.Refused):
            p.candidate_images()
        bad = {'image': p.service_repo('api')+'@sha256:'+'f'*64, 'revision': p.NEW, 'id': 'sha256:'+'b'*64}
        with patch.object(p, 'helper', return_value=json.dumps(bad)), self.assertRaises(p.Refused):
            p.candidate_images()


class ReceiptAndControl(unittest.TestCase):
    def test_receipt_uses_actual_db_id_and_fails_closed_on_freshness(self):
        db_id = 'a'*64; now = 10000
        def verify(text, mtime):
            info = SimpleNamespace(st_dev=1, st_ino=3, st_mtime_ns=int(mtime*1e9), st_mtime=mtime, st_size=len(text))
            with patch.object(p, 'read_private', return_value=(text,info)):
                return p.receipt(db_id, now)
        good = '\n'.join([p.NEW,p.OLD,db_id[:12]])+'\n'
        self.assertEqual(verify(good, now-10)[:2], (1,3))
        for text, timestamp in ((good,now-7201), (good,now+1), (good.replace(db_id[:12],'b'*12),now),
                                (good.replace(p.NEW,'e'*40),now), (good+'extra\n',now)):
            with self.subTest(timestamp=timestamp), self.assertRaises(p.Refused):
                verify(text,timestamp)
        with patch.object(p, 'read_private', side_effect=FileNotFoundError), self.assertRaises(FileNotFoundError):
            p.receipt(db_id, now)

    def test_lock_conflict_and_descriptor_mismatch_refused(self):
        fake = SimpleNamespace(st_mode=0o100600,st_dev=1,st_ino=3,st_uid=0)
        with patch.dict(os.environ, {'USD_DEPLOY_LOCK_HELD':'1'}, clear=True), patch.object(p.os, 'geteuid', return_value=0), \
             patch.object(p.Path, 'lstat', return_value=fake), patch.object(p.os, 'fstat', return_value=fake), \
             patch.object(p.os, 'readlink', return_value=str(p.LOCK)), patch.object(p.fcntl, 'flock', side_effect=BlockingIOError):
            with self.assertRaises(BlockingIOError): p.lock_held()
        different = SimpleNamespace(st_dev=1,st_ino=4)
        with patch.dict(os.environ, {'USD_DEPLOY_LOCK_HELD':'1'}, clear=True), patch.object(p.os, 'geteuid', return_value=0), \
             patch.object(p.Path, 'lstat', return_value=fake), patch.object(p.os, 'fstat', return_value=different), self.assertRaises(p.Refused):
            p.lock_held()

    def test_no_receipt_creation_no_apply_and_drift_refusal(self):
        first = ('api','front','db','a','f','volume','identity','env')
        for altered, required in ((None,False),(None,True),('db',True),('receipt',True),('main',True),('image',True),('state',True)):
            with self.subTest(altered=altered,required=required), contextlib.ExitStack() as stack:
                def mocked(name, **kwargs): return stack.enter_context(patch.object(p,name,**kwargs))
                mocked('validate_environment'); lock=mocked('lock_held'); mocked('run',return_value='default')
                tip=mocked('main_tip',side_effect=[None,p.Refused('main drift')] if altered=='main' else None)
                state=mocked('verify_state',side_effect=[None,p.Refused('guard changed')] if altered=='state' else None)
                mocked('reviewed_source',return_value={}); mocked('helper')
                mocked('candidate_images',side_effect=[{'a':1},{'a':2}] if altered=='image' else None)
                mocked('live_snapshot',side_effect=[first,('api','front','other',*first[3:])] if altered=='db' else [first,first])
                rec=mocked('receipt',side_effect=[1,2] if altered=='receipt' else None)
                output=io.StringIO(); stack.enter_context(contextlib.redirect_stdout(output))
                if altered:
                    with self.assertRaises(p.Refused): p.review(required)
                    self.assertNotIn('CHECKED_NO_ADMISSION',output.getvalue())
                else:
                    self.assertEqual(p.review(required),0)
                    self.assertIn('EXISTING_RECEIPT_CHECKED_NO_ADMISSION' if required else 'BASELINE_CHECKED_NO_ADMISSION', output.getvalue())
                    self.assertEqual(rec.call_count,2 if required else 0)
                    self.assertEqual(tip.call_count,2); self.assertEqual(lock.call_count,2); self.assertEqual(state.call_count,2)
        self.assertFalse(hasattr(p,'apply'))
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as e:
            p.main(['--apply'])
        self.assertEqual(e.exception.code,2)

    def test_pending_mutation_guard_blocks_state(self):
        with patch.object(p,'trusted'),patch.object(p,'read_private',side_effect=[(p.OLD_PRISMA,None),(p.NEW,None)]), \
             patch.object(p.os.path,'lexists',return_value=True),self.assertRaises(p.Refused):
            p.verify_state()

    def test_failure_does_not_disclose_secret_command_output(self):
        sensitive='postgresql://secret:secret@db:5432/private'
        stderr=io.StringIO()
        with patch.object(p,'review',side_effect=subprocess.CalledProcessError(1,['fake',sensitive],output=sensitive)), \
             contextlib.redirect_stderr(stderr):
            self.assertEqual(p.main(['--baseline']),1)
        self.assertNotIn(sensitive,stderr.getvalue())
        self.assertIn('refused',stderr.getvalue())

    def test_shell_override_refused(self):
        for key in ('DOCKER_HOST','DOCKER_CONTEXT','GIT_CONFIG','COSIGN_REPOSITORY','COMPOSE_FILE'):
            with patch.dict(os.environ,{key:'untrusted'},clear=True), self.assertRaises(p.Refused): p.validate_environment()


if __name__ == '__main__': unittest.main()
