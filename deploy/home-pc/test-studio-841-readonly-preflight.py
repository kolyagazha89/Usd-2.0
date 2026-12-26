#!/usr/bin/env python3
"""Deterministic Studio preflight tests; NEVER contact actual Docker or DB."""
import contextlib
import copy
import importlib.util
import io
import json
import os
import re
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

MODULE = Path(__file__).with_name('studio-841-readonly-preflight.py')
spec = importlib.util.spec_from_file_location('studio_preflight', MODULE)
p = importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)


def source_repo():
    return Path(os.environ.get('USD_STUDIO_PREFLIGHT_TEST_SOURCE', str(MODULE.parent.parent.parent)))


def local_git(*args, binary=False):
    # Normal CI uses the exact merged commit and requires the real object.
    # A local tree-only fixture may be explicitly used *only in this mock* to
    # exercise source pins when the squash commit object isn't available.
    # Tree, Prisma tree, blob, history and content checks still use real Git.
    alias = os.environ.get('USD_STUDIO_PREFLIGHT_TEST_EQUIVALENT_TREE_OBJECT')
    if alias:
        assert re.fullmatch(r'[0-9a-f]{40}', alias)
        tree = subprocess.check_output(['git','-C',str(source_repo()),'rev-parse',alias+'^{tree}']).decode().strip()
        assert tree == p.NEW_TREE
        if args == ('rev-parse', p.NEW+'^{commit}'):
            return p.NEW
        args = tuple(alias + arg[len(p.NEW):] if arg.startswith(p.NEW) else arg for arg in args)
    out = subprocess.check_output(['git', '-C', str(source_repo()), *args], stderr=subprocess.DEVNULL)
    return out if binary else out.decode().strip()


def migration_path(name):
    return f'backend/prisma/migrations/{name}/migration.sql'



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
            'oid': '16000', 'encoding': 'UTF8', 'recovery': False, 'readonly': 'on', 'schemas': ['public']}


class Sources(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Source object reads (no remote fetch); exact previous and next reviewed
        # Git objects must exist. A shallow checkout is a real failure.
        with patch.object(p, 'git', side_effect=local_git), patch.object(p, 'trusted'):
            cls.expected = p.reviewed_source()

    def test_exact_seven_pinned_sql_and_history_from_git_objects(self):
        self.assertEqual(len(self.expected), 118)
        self.assertEqual(len(p.MIGRATIONS), 7)
        self.assertEqual(p.manifest_digest(self.expected), p.OLD_MANIFEST)
        for name, (blob, checksum) in p.MIGRATIONS.items():
            with self.subTest(name=name):
                self.assertEqual(local_git('rev-parse', p.NEW + ':' + migration_path(name)), blob)
                self.assertEqual(p.hashlib.sha256(local_git('show', p.NEW + ':' + migration_path(name),binary=True)).hexdigest(),checksum)
        rows = [{'name': k, 'sha256': v, 'finished': True, 'rolled_back': False} for k, v in self.expected.items()]
        p.verify_history(rows, self.expected)
        for name, (_, checksum) in p.MIGRATIONS.items():
            partial={'name':name,'sha256':checksum,'finished':True,'rolled_back':False}
            # Even one previously attempted new migration blocks baseline.
            for row in (partial,{**partial,'finished':False},{**partial,'rolled_back':True}):
                with self.subTest(row=row), self.assertRaises(p.Refused):
                    p.verify_history([*rows,row],self.expected)
        for mutation in (rows[1:], [{**rows[0], 'finished': False}, *rows[1:]], [{**rows[0], 'rolled_back': True}, *rows[1:]],
                         [rows[1], *rows[1:]], [{**rows[0], 'sha256': 'f'*64}, *rows[1:]]):
            with self.subTest(mutation=mutation[0]['name']), self.assertRaises(p.Refused):
                p.verify_history(mutation, self.expected)

    def test_nonreviewed_tree_missing_or_extra_sql_and_hash_refused(self):
        diff_args=('diff', '--no-renames', '--name-status', p.OLD, p.NEW, '--', 'backend/prisma')
        good_diff=local_git(*diff_args)
        cases = [(('rev-parse', p.NEW + '^{tree}'), 'a'*40),
                 (('rev-parse', p.NEW + ':backend/prisma'), 'a'*40),
                 (diff_args,good_diff+'\nA\tbackend/prisma/extra.sql')]
        for name in p.MIGRATIONS:
            path=migration_path(name)
            cases.extend([(('rev-parse',p.NEW+':'+path),'a'*40),
                          (('show',p.NEW+':'+path),b'-- tampered SQL'),
                          (diff_args,'\n'.join(l for l in good_diff.splitlines() if l!='A\t'+path))])
        for sought, changed in cases:
            def git(*args, binary=False):
                return changed if args == sought else local_git(*args, binary=binary)
            with self.subTest(args=sought), patch.object(p, 'git', side_effect=git), patch.object(p, 'trusted'), self.assertRaises(p.Refused):
                p.reviewed_source()

    def test_every_added_sql_named_object_is_covered_by_live_collision_query(self):
        # Verifies exact SQL declarations, including originals replaced by the
        # later migrations. Implicit indexes/types inherit relation prefixes.
        prefix=['StudioCatalog','StudioRegistry','StudioFeedWork','StudioFollow','StudioPortfolio','StudioApplication_state_nameKey_idx']
        functions=re.compile(r'^(usd_studio_|usd_refresh_studio_|usd_sync_studio_|usd_prepare_studio_|usd_activate_studio_|usd_assert_studio_)')
        explicit={'SiteSettings_refresh_studio_catalog','SiteSettings_studio_registry_floor','StudioApplication_portfolio_floor'}
        for name in p.MIGRATIONS:
            sql=local_git('show',p.NEW+':'+migration_path(name))
            objects=re.findall(r'^CREATE (?:OR REPLACE )?(?:UNIQUE |CONSTRAINT )?(TABLE|SEQUENCE|INDEX|VIEW|FUNCTION|TRIGGER) ["\']?([A-Za-z0-9_]+)',sql,re.M)
            self.assertTrue(objects)
            for kind, object_name in objects:
                with self.subTest(migration=name,kind=kind,obj=object_name):
                    if kind=='FUNCTION': self.assertRegex(object_name,functions)
                    else: self.assertTrue(any(object_name.startswith(v) for v in prefix) or object_name in explicit)
        for v in prefix + list(explicit): self.assertIn("'"+v+"'",p.ABSENT_SQL)
        self.assertIn(functions.pattern,p.ABSENT_SQL)
        for catalog in ('pg_class','pg_type','pg_constraint','pg_proc','pg_trigger'):
            self.assertIn(catalog,p.ABSENT_SQL)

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
                           ('version', '160007'), ('encoding', 'SQL_ASCII'), ('recovery', True), ('schemas', ['private','public'])):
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

    def test_canonical_admission_enabled_refused(self):
        expected,api,db=container_envs()
        api['Config']['Env'].append('USD_STUDIO_CANONICAL_ADMISSION_ENABLED=true')
        with self.assertRaises(p.Refused): p.verify_db_config(api,db,expected)
        config='\n'.join(f'{key}={value}' for key,value in expected.items())+'\nUSD_STUDIO_CANONICAL_ADMISSION_ENABLED=true\n'
        with patch.object(p,'read_private',return_value=(config,None)),self.assertRaises(p.Refused): p.read_deploy_env()

    def test_rollback_signature_must_match_running_local_identity(self):
        api={'Config':{'Image':p.service_repo('api')+':'+p.OLD},'Image':'sha256:'+'a'*64}
        front={'Config':{'Image':p.service_repo('frontend')+':'+p.OLD},'Image':'sha256:'+'b'*64}
        def proof(_helper,service,revision):
            image_id=(api if service=='api' else front)['Image']
            return json.dumps({'image':p.service_repo(service)+'@sha256:'+'c'*64,'revision':revision,'id':image_id})
        good=[api['Image'],p.OLD,api['Image'],front['Image'],p.OLD,front['Image']]
        with patch.object(p,'helper',side_effect=proof),patch.object(p,'run',side_effect=good): p.running_images(api,front)
        with patch.object(p,'helper',side_effect=proof),patch.object(p,'run',side_effect=[*good[:2],'sha256:'+'d'*64,*good[3:]]),self.assertRaises(p.Refused): p.running_images(api,front)
        with patch.object(p,'helper',return_value=json.dumps({'image':'evil','revision':p.OLD,'id':api['Image']})),patch.object(p,'run',side_effect=good),self.assertRaises(p.Refused): p.running_images(api,front)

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
        for altered, required in ((None,False),(None,True),('db',True),('receipt',True),('main',True),('image',True),('state',True),('status',True)):
            with self.subTest(altered=altered,required=required), contextlib.ExitStack() as stack:
                def mocked(name, **kwargs): return stack.enter_context(patch.object(p,name,**kwargs))
                mocked('validate_environment'); lock=mocked('lock_held'); mocked('run',return_value='default')
                tip=mocked('main_tip',side_effect=[None,p.Refused('main drift')] if altered=='main' else None)
                state=mocked('verify_state',side_effect=[None,p.Refused('guard changed')] if altered=='state' else None)
                mocked('reviewed_source',return_value={}); mocked('helper')
                status=mocked('blocked_status',side_effect=[{'attempt':1},{'attempt':2}] if altered=='status' else [{'attempt':1},{'attempt':1}])
                mocked('candidate_images',side_effect=[{'a':1},{'a':2}] if altered=='image' else None)
                mocked('live_snapshot',side_effect=[first,('api','front','other',*first[3:])] if altered=='db' else [first,first])
                rec=mocked('receipt',side_effect=[1,2] if altered=='receipt' else None)
                output=io.StringIO(); stack.enter_context(contextlib.redirect_stdout(output))
                if altered:
                    with self.assertRaises(p.Refused): p.review(required)
                    self.assertNotIn('DIAGNOSTIC_ONLY',output.getvalue())
                else:
                    self.assertEqual(p.review(required),0)
                    self.assertIn('REVIEWED_841_EXISTING_RECEIPT_DIAGNOSTIC_ONLY' if required else 'REVIEWED_841_BASELINE_DIAGNOSTIC_ONLY', output.getvalue())
                    self.assertEqual(rec.call_count,2 if required else 0)
                    self.assertEqual(tip.call_count,2); self.assertEqual(lock.call_count,2); self.assertEqual(state.call_count,2); self.assertEqual(status.call_count,2)
        self.assertFalse(hasattr(p,'apply'))
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as e:
            p.main(['--apply'])
        self.assertEqual(e.exception.code,2)

    def test_recent_exact_blocked_status_required(self):
        good={'protocol':1,'attempt':'a'*32,'candidate':p.NEW,'completed':None,'phase':'blocked',
              'reason':'MIGRATION_CHECK_FAILED','retryable':False,'started_at':100,'updated_at':110}
        with patch.object(p,'helper',return_value=json.dumps(good)) as helper:
            self.assertEqual(p.blocked_status(now=120),good)
            helper.assert_called_once_with('usd-deploy-status','read')
        for field,value in (('protocol',True),('attempt','bad'),('candidate',p.OLD),('completed',p.NEW),
                            ('phase','running'),('reason','MIGRATION_APPLY_FAILED'),('retryable',True),
                            ('started_at',111),('updated_at',151),('updated_at',-1)):
            with self.subTest(field=field,value=value),patch.object(p,'helper',return_value=json.dumps({**good,field:value})),self.assertRaises(p.Refused):
                p.blocked_status(now=120)
        with patch.object(p,'helper',return_value=json.dumps(good)),self.assertRaises(p.Refused): p.blocked_status(now=10911)

    def test_candidate_or_unknown_prior_approval_marker_refused(self):
        for marker in (p.NEW,'bad','a'*40):
            with self.subTest(marker=marker),patch.object(p,'trusted'), \
                    patch.object(p,'read_private',side_effect=[(p.OLD_PRISMA,None),(p.NEW,None),(marker,None)]), \
                    patch.object(p.os.path,'lexists',side_effect=[False,False,True]),self.assertRaises(p.Refused): p.verify_state()
        for present in (False,True):
            with patch.object(p,'trusted'),patch.object(p,'read_private',side_effect=[(p.OLD_PRISMA,None),(p.NEW,None),(p.OLD,None),(p.OLD,None)]), \
                    patch.object(p.os.path,'lexists',side_effect=[False,False,present,present]): p.verify_state()

    def test_pending_mutation_guard_blocks_state(self):
        with patch.object(p,'trusted'),patch.object(p,'read_private',side_effect=[(p.OLD_PRISMA,None),(p.NEW,None)]), \
             patch.object(p.os.path,'lexists',side_effect=[False,True]),self.assertRaises(p.Refused):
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
