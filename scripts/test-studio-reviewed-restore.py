#!/usr/bin/env python3
"""Deterministic tests; never access Docker, an actual DB, or production archives."""
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

SCRIPT = Path(__file__).with_name('qa-studio-reviewed-restore.py')
spec = importlib.util.spec_from_file_location('studio_rehearsal', SCRIPT)
r = importlib.util.module_from_spec(spec); spec.loader.exec_module(r)
ROOT = SCRIPT.parent.parent


def pinned_payload():
    paths = subprocess.check_output(['git', 'ls-tree', '-r', '--name-only', r.NEW, '--', 'backend/prisma'],
                                    cwd=ROOT, text=True).splitlines()
    def checksum(path):
        return hashlib.sha256(subprocess.check_output(['git', 'show', r.NEW + ':' + path], cwd=ROOT)).hexdigest()
    return {'migrations': {p.split('/')[-2]: checksum(p) for p in paths if p.endswith('/migration.sql')},
            'schema': checksum('backend/prisma/schema.prisma'), 'config': checksum('backend/prisma7.config.ts'),
            'lock': checksum('backend/prisma/migrations/migration_lock.toml')}


def history(expected):
    return [{'name': k, 'sha256': v, 'finished': True, 'rolled_back': False} for k, v in expected.items()]


def fresh_lab():
    with patch.object(r.shutil, 'which', return_value='/usr/bin/docker'):
        return r.DockerLab('/tmp/isolated-test-config', 'postgres@sha256:' + 'a'*64)


class PinsAndHistory(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.payload = pinned_payload()

    def test_exact_published_source_and_predecessor_bytes(self):
        old, new = r.verify_image_manifest(self.payload)
        self.assertEqual(len(old), 118)
        self.assertEqual(len(new), 119)
        self.assertEqual(set(new)-set(old), {r.MIGRATION})
        r.verify_history(history(old), old)
        r.verify_history(history(new), new)
        # Ensure the separately reviewed historical tree is consistent too.
        paths = subprocess.check_output(['git', 'ls-tree', '-r', '--name-only', r.OLD, '--', 'backend/prisma/migrations'], cwd=ROOT, text=True).splitlines()
        original = {p.split('/')[-2]: hashlib.sha256(subprocess.check_output(['git', 'show', r.OLD + ':' + p], cwd=ROOT)).hexdigest()
                    for p in paths if p.endswith('/migration.sql')}
        self.assertEqual(original, old)

    def test_modified_migration_missing_migration_and_config_refused(self):
        bad = {**self.payload, 'migrations': {**self.payload['migrations'], r.MIGRATION: 'a'*64}}
        for candidate in [bad, {**self.payload, 'migrations': {}}, {**self.payload, 'config': 'a'*64},
                          {**self.payload, 'schema': 'b'*64}, {**self.payload, 'lock': 'f'*64}]:
            with self.subTest(candidate=list(candidate)), self.assertRaises(r.Refused):
                r.verify_image_manifest(candidate)

    def test_history_rejects_pending_unknown_duplicate_and_rollback(self):
        old, new = r.verify_image_manifest(self.payload)
        rows = history(old)
        cases = [history(new), rows[1:], [{**rows[0], 'sha256': 'a'*64}, *rows[1:]],
                 [{**rows[0], 'finished': False}, *rows[1:]],
                 [{**rows[0], 'rolled_back': True}, *rows[1:]], [rows[1], *rows[1:]],
                 [{**rows[0], 'name': '20261225235959_unknown'}, *rows[1:]], [{}, *rows[1:]]]
        for index, value in enumerate(cases):
            with self.subTest(index=index), self.assertRaises(r.Refused):
                r.verify_history(value, old)

    def test_relation_identifiers_are_strict(self):
        self.assertEqual(r.verify_relation_names(['User', 'SiteSettings']), ['SiteSettings', 'User'])
        for names in [[], ['SiteSettings', 'SiteSettings'], ['SiteSettings', 'Bad";DROP'], ['User'], ['SiteSettings', 1]]:
            with self.assertRaises(r.Refused): r.verify_relation_names(names)


class ArchiveVerification(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.archive = Path(self.temp.name) / 'fixture.dump'
        self.archive.write_bytes(b'PGDMP synthetic only')
        self.archive.chmod(0o600)
        self.expected = hashlib.sha256(self.archive.read_bytes()).hexdigest()

    def test_private_verified_descriptor_rewound_and_rechecked(self):
        with r.verified_archive(self.archive, self.expected) as file:
            self.assertEqual(file.read(), b'PGDMP synthetic only')

    def test_wrong_digest_refused(self):
        with self.assertRaises(r.Refused), r.verified_archive(self.archive, 'a'*64): pass

    def test_insecure_permissions_symlink_empty_refused(self):
        self.archive.chmod(0o644)
        with self.assertRaises(r.Refused), r.verified_archive(self.archive, self.expected): pass
        self.archive.chmod(0o600)
        link = self.archive.with_name('link.dump'); link.symlink_to(self.archive)
        with self.assertRaises(OSError), r.verified_archive(link, self.expected): pass
        self.archive.write_bytes(b'')
        with self.assertRaises(r.Refused), r.verified_archive(self.archive, self.expected): pass

    def test_changed_during_run_refused(self):
        with self.assertRaisesRegex(r.Refused, 'changed during rehearsal'), r.verified_archive(self.archive, self.expected):
            self.archive.write_bytes(b'changed')


class Laboratory(unittest.TestCase):
    def test_image_local_digest_and_revision_required(self):
        lab = fresh_lab()
        meta = {'Id':'sha256:'+'1'*64, 'RepoDigests':[r.API],
                'Config':{'Labels':{'org.opencontainers.image.revision':r.NEW}}}
        lab.run = Mock(return_value=json.dumps([meta]))
        self.assertEqual(lab.inspect_image(r.API, r.NEW), meta['Id'])
        for image in [{**meta, 'RepoDigests': ['ghcr.io/wrong@sha256:'+'a'*64]},
                      {**meta, 'Config': {'Labels': {'org.opencontainers.image.revision':r.OLD}}}, {**meta, 'Id':r.NEW}]:
            lab.run.return_value=json.dumps([image])
            with self.assertRaises(r.Refused): lab.inspect_image(r.API, r.NEW)
        self.assertEqual(lab.base[1:3], ['--host', 'unix:///var/run/docker.sock'])
        self.assertEqual(set(lab.env), {'PATH', 'HOME', 'LANG'})

    def test_name_conflict_fails_before_resource_creation(self):
        lab=fresh_lab();lab.run=Mock(side_effect=['unrelated',lab.volume])
        with self.assertRaisesRegex(r.Refused, 'name already exists'): lab.require_fresh_names()
        self.assertEqual(lab.run.call_count,2)

    def test_volume_and_network_must_be_isolated_and_fresh(self):
        lab=fresh_lab();key,value=lab.label.split('=',1)
        net={'Name':lab.network,'Internal':True,'Containers':{},'Labels':{key:value}}
        volume={'Name':lab.volume,'Driver':'local','Options':None,'Labels':{key:value}}
        lab.run=Mock(side_effect=[json.dumps([net]),json.dumps([volume])]);lab.require_created_isolated()
        lab.run=Mock(side_effect=[json.dumps([{**net,'Internal':False}])])
        with self.assertRaises(r.Refused): lab.require_created_isolated()
        lab.run=Mock(side_effect=[json.dumps([net]),json.dumps([{**volume,'Options':{'device':'/some/path'}}])])
        with self.assertRaises(r.Refused): lab.require_created_isolated()

    def test_migration_only_exact_candidate_in_private_network(self):
        lab=fresh_lab();lab.api_id='sha256:'+'c'*64; lab.run=Mock();lab.migrate()
        args=lab.run.call_args.args[0]
        self.assertEqual(args[args.index('--pull')+1], 'never')
        self.assertEqual(args[args.index('--network')+1], lab.network)
        self.assertIn('DATABASE_URL='+lab.url,args)
        self.assertIn(lab.api_id,args)
        self.assertEqual(args[-4:], ['migrate','deploy','--config','/app/prisma7.config.ts'])
        for forbidden in ('--privileged','--publish','--env-file','--mount','host','resolve','reset'):
            self.assertNotIn(forbidden,args)

    def test_cleanup_removes_only_labelled_expected_names(self):
        lab=fresh_lab();lab.started=True
        lab.run=Mock(side_effect=[lab.db,None,'',lab.volume,None,'',lab.network,None,''])
        lab.cleanup()
        calls=[c.args[0] for c in lab.run.call_args_list]
        self.assertEqual([x for x in calls if x[1]=='rm'], [['container','rm','-f',lab.db],['volume','rm',lab.volume],['network','rm',lab.network]])
        self.assertTrue(all('label='+lab.label in x for x in calls if x[1]!='rm'))

    def test_cleanup_refuses_unknown_and_verifies_absence(self):
        lab=fresh_lab();lab.started=True
        lab.run=Mock(side_effect=['unrelated-production','','','',''])
        with self.assertRaisesRegex(r.Refused,'Cleanup'): lab.cleanup()
        self.assertFalse(any('unrelated-production' in c.args[0] and 'rm' in c.args[0] for c in lab.run.call_args_list))
        lab.run=Mock(side_effect=[lab.db,None,lab.db,'','','',''])
        with self.assertRaisesRegex(r.Refused,'Cleanup'): lab.cleanup()

    def test_relation_stream_hashes_without_any_database_or_docker(self):
        lab=fresh_lab();lab.sql=Mock(return_value='12345')
        lab.base=[sys.executable];lab.env={}
        lines=['a'*64+'\n','b'*64+'\n']
        # Run only python on synthetic already-hashed strings to exercise actual
        # bounded streaming, line validation and Popen exit handling.
        lab.sql_args=lambda _:['-c',f'import sys;sys.stdout.write({"".join(lines)!r})']
        result=lab.hash_relation('SiteSettings')
        self.assertEqual(result,('12345',2,hashlib.sha256(''.join(lines).encode()).hexdigest()))
        lab.sql_args=lambda _:['-c','print("not a hash")']
        with self.assertRaises(r.Refused): lab.hash_relation('SiteSettings')


class Exercise(unittest.TestCase):
    def ready_lab(self):
        lab=Mock();old,new={'old':'a'},{'old':'a','new':'b'};lab.prepare.return_value=(old,new)
        names=['SiteSettings','User'];lab.tables.side_effect=[names,[*names,'StudioCatalogEntry']]
        snapshot={n: ('1', 42, 'hash') for n in names};lab.snapshot.return_value=snapshot
        return lab, old, new, names, snapshot

    def test_success_only_after_full_verification_and_cleanup(self):
        lab,old,new,names,snapshot=self.ready_lab();archive=io.BytesIO(b'fixture')
        self.assertEqual(r.exercise(lab,archive),2)
        self.assertEqual([x[0] for x in lab.method_calls],['prepare','restore','history','tables','snapshot','migrate','history','tables','snapshot','projection','cleanup'])
        self.assertEqual([c.args[0] for c in lab.history.call_args_list],[old,new])

    def test_real_prepare_commands_never_mount_host_or_publish_ports(self):
        lab=fresh_lab();payload=pinned_payload(); key,value=lab.label.split('=',1)
        net={'Name':lab.network,'Internal':True,'Containers':{},'Labels':{key:value}}
        volume={'Name':lab.volume,'Driver':'local','Options':None,'Labels':{key:value}}
        lab.inspect_image=Mock(side_effect=['sha256:'+'1'*64,'sha256:'+'2'*64])
        lab.run=Mock(side_effect=['28.0','','','',json.dumps(payload),None,None,json.dumps([net]),json.dumps([volume]),None,None,'180007'])
        self.assertEqual(lab.prepare(),r.verify_image_manifest(payload))
        calls=[c.args[0] for c in lab.run.call_args_list]
        docker_runs=[x for x in calls if x[0]=='run']
        self.assertEqual(len(docker_runs),2)
        self.assertEqual(docker_runs[0][docker_runs[0].index('--network')+1],'none')
        self.assertEqual(docker_runs[1][docker_runs[1].index('--network')+1],lab.network)
        self.assertEqual(docker_runs[1][docker_runs[1].index('--mount')+1],f'type=volume,source={lab.volume},target=/var/lib/postgresql')
        self.assertIn('--internal',next(x for x in calls if x[:2]==['network','create']))
        for call in docker_runs:
            self.assertEqual(call[call.index('--pull')+1],'never')
            for forbidden in ('--publish','-p','--privileged','--env-file','--net=host','--network=host'):
                self.assertNotIn(forbidden,call)

    def test_bad_predecessor_history_never_migrates(self):
        lab,*_=self.ready_lab();lab.history.side_effect=r.Refused('history')
        with self.assertRaises(r.Refused): r.exercise(lab,io.BytesIO(b'fixture'))
        lab.migrate.assert_not_called();lab.cleanup.assert_called_once()

    def test_changed_canonical_or_projection_or_cleanup_refuses(self):
        lab,_,_,names,snapshot=self.ready_lab();lab.snapshot.side_effect=[snapshot,{**snapshot,'User':('2',42,'changed')}]
        with self.assertRaisesRegex(r.Refused,'canonical'):r.exercise(lab,io.BytesIO(b'fixture'))
        lab.cleanup.assert_called_once()
        for attr in ('projection','cleanup'):
            lab,*_=self.ready_lab();getattr(lab,attr).side_effect=r.Refused(attr)
            with self.assertRaisesRegex(r.Refused,attr):r.exercise(lab,io.BytesIO(b'fixture'))


if __name__ == '__main__':
    unittest.main()
