#!/usr/bin/env python3
"""Deterministic tests: no Docker, real DB, production data or credentials."""
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import sys
import unittest
from unittest.mock import Mock, patch

SCRIPT = Path(__file__).with_name('qa-studio-841-reviewed-restore.py')
spec = importlib.util.spec_from_file_location('studio_841', SCRIPT)
r = importlib.util.module_from_spec(spec); spec.loader.exec_module(r)
ROOT = SCRIPT.parent.parent


def manifest(tree):
    def checksum(path):
        return hashlib.sha256(
            subprocess.check_output(['git', 'show', tree + ':' + path], cwd=ROOT)).hexdigest()
    paths = subprocess.check_output(['git', 'ls-tree', '-r', '--name-only', tree,
                                     '--', 'backend/prisma'], cwd=ROOT, text=True).splitlines()
    return {'migrations':{p.split('/')[-2]:checksum(p) for p in paths if p.endswith('/migration.sql')},
            'schema':checksum('backend/prisma/schema.prisma'),
            'config':checksum('backend/prisma7.config.ts'),
            'lock':checksum('backend/prisma/migrations/migration_lock.toml')}


class ExactPins(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.payload = manifest(r.NEW_TREE)

    def test_exact_published_tree_and_unchanged_predecessor(self):
        old,new = r.verify_image_manifest(self.payload)
        self.assertEqual(len(old),118); self.assertEqual(len(new),125)
        self.assertEqual(set(new)-set(old),set(r.ADDED_MIGRATIONS))
        self.assertEqual(old, manifest(r.OLD)['migrations'])
        self.assertEqual(r.NEW,'fc80a81e9aadf204efd586481d784e51c527bb7e')
        self.assertEqual(r.API.split('@')[1],'sha256:e24da73f55fd6845d17207dc4d484a4c07ac1c9ae49ad5a84f11f10367d9d121')
        self.assertEqual(r.FRONTEND.split('@')[1],'sha256:9b53b5a42a2d0f23228479d68b1cfb2fb52f9211429d5b831576d262ad33e580')

    def test_no_missing_or_changed_old_or_new_migration_schema_or_config(self):
        for name in [*r.ADDED_MIGRATIONS,next(iter(self.payload['migrations']))]:
            changed={**self.payload,'migrations':{**self.payload['migrations'],name:'a'*64}}
            with self.assertRaises(r.base.Refused): r.verify_image_manifest(changed)
        for key in ['schema','config','lock']:
            with self.assertRaises(r.base.Refused): r.verify_image_manifest({**self.payload,key:'b'*64})
        removed=dict(self.payload['migrations']);removed.pop(next(iter(removed)))
        with self.assertRaises(r.base.Refused):r.verify_image_manifest({**self.payload,'migrations':removed})

    def test_pins_bound_to_docker_profile_and_frontend_checked(self):
        with patch.object(r.base.shutil,'which',return_value='/usr/bin/docker'):
            lab=r.DockerLab841('/tmp/isolated-test-config','postgres@sha256:'+'a'*64)
        self.assertEqual(lab.candidate_api,r.API);self.assertEqual(lab.candidate_revision,r.NEW)
        self.assertEqual(lab.verify_candidate_manifest(self.payload),r.verify_image_manifest(self.payload))
        lab.inspect_image=Mock();lab.require_separate_review_host=Mock()
        with patch.object(r.base.DockerLab,'prepare',return_value='ok'):
            self.assertEqual(lab.prepare(),'ok')
        lab.inspect_image.assert_called_once_with(r.FRONTEND,r.NEW)
        lab.require_separate_review_host.assert_called_once_with()


    def test_recognized_deploy_host_or_resources_refuse_before_container_operations(self):
        with patch.object(r.base.shutil,'which',return_value='/usr/bin/docker'):
            lab=r.DockerLab841('/tmp/isolated-test-config','postgres@sha256:'+'a'*64)
        lab.run=Mock(return_value='')
        with patch.object(r.Path,'exists',return_value=True),self.assertRaises(r.base.Refused):
            lab.require_separate_review_host()
        lab.run.assert_not_called()
        for inventories in [('usd-home-api-1','','','','',''),('','','usd-home_postgres18_data','','',''),
                            ('','','','','usd-home_usd-internal',''),('','','','present',' ','')]:
            lab.run=Mock(side_effect=inventories)
            with patch.object(r.Path,'exists',return_value=False),self.assertRaises(r.base.Refused):
                lab.require_separate_review_host()
        lab.run=Mock(side_effect=['unrelated','','test-volume','','test-net',''])
        with patch.object(r.Path,'exists',return_value=False):
            lab.require_separate_review_host()
        self.assertTrue(all(call.args[0][0] in ('ps','volume','network') for call in lab.run.call_args_list))

    def test_historical_rows_is_a_strict_digest(self):
        with patch.object(r.base.shutil,'which',return_value='/usr/bin/docker'):
            lab=r.DockerLab841('/tmp/isolated-test-config','postgres@sha256:'+'a'*64)
        lab.sql=Mock(return_value='f'*64);self.assertEqual(lab.historical_rows(),'f'*64)
        for value in ('','raw history not exposed','x'*64,'a'*65):
            lab.sql=Mock(return_value=value)
            with self.assertRaises(r.base.Refused):lab.historical_rows()


class Exercise(unittest.TestCase):
    def ready(self):
        lab=Mock();old,new={'old':'a'},{'old':'a','new':'b'}
        lab.prepare.return_value=(old,new); lab.sql.return_value="UTF8"; names=['SiteSettings','StudioApplication','User']
        all_names=sorted(set(names)|r.ADDED_TABLES)
        lab.tables.side_effect=[names,all_names]
        lab.historical_rows.return_value='a'*64
        old_snapshot={n:('1',3,'hash') for n in names}
        all_snapshot={n:('1',3,'hash') for n in all_names}
        lab.snapshot.side_effect=[old_snapshot,old_snapshot,all_snapshot,all_snapshot]
        return lab, old, new, all_names, old_snapshot, all_snapshot

    def test_checks_all_preservation_invariants_and_rolls_back_old_writer(self):
        lab,old,new,*_=self.ready()
        self.assertEqual(r.exercise(lab,io.BytesIO(b'synthetic')),3)
        self.assertEqual([x.args[0] for x in lab.history.call_args_list],[old,new,new])
        self.assertEqual(lab.migrate.call_count,1)
        self.assertEqual(lab.verify_studio_state.call_count,2)
        lab.verify_legacy_writer_rollback.assert_called_once()
        lab.cleanup.assert_called_once()

    def test_unexpected_old_schema_never_migrates(self):
        lab,*_=self.ready();lab.tables.side_effect=[['SiteSettings','StudioCatalogEntry']]
        with self.assertRaises(r.base.Refused):r.exercise(lab,io.BytesIO(b'fixture'))
        lab.migrate.assert_not_called();lab.cleanup.assert_called_once()
        lab,*_=self.ready();lab.sql.return_value='SQL_ASCII'
        with self.assertRaises(r.base.Refused):r.exercise(lab,io.BytesIO(b'fixture'))
        lab.migrate.assert_not_called();lab.cleanup.assert_called_once()

    def test_all_integrity_failures_refuse_and_cleanup(self):
        for name in ['history','historical_rows','verify_studio_state','verify_legacy_writer_rollback']:
            lab,*_=self.ready();getattr(lab,name).side_effect=r.base.Refused(name)
            with self.subTest(name=name),self.assertRaises(r.base.Refused):r.exercise(lab,io.BytesIO(b'fixture'))
            lab.cleanup.assert_called_once()
        lab,*_=self.ready();lab.historical_rows.side_effect=['a'*64,'b'*64]
        with self.assertRaises(r.base.Refused):r.exercise(lab,io.BytesIO(b'fixture'))
        lab.cleanup.assert_called_once()
        lab,_,_,_,old,all_rows=self.ready();lab.snapshot.side_effect=[old,old,all_rows,{**all_rows,'StudioFeedWork':('1',7,'changed')}]
        with self.assertRaises(r.base.Refused):r.exercise(lab,io.BytesIO(b'fixture'))
        lab.cleanup.assert_called_once()

    def test_state_queries_fail_closed(self):
        with patch.object(r.base.shutil,'which',return_value='/usr/bin/docker'):
            lab=r.DockerLab841('/tmp/isolated-test-config','postgres@sha256:'+'a'*64)
        lab.projection=Mock();lab.sql=Mock(return_value='t')
        lab.verify_studio_state();lab.verify_legacy_writer_rollback()
        self.assertIn('BEGIN;',r.WRITER_SQL);self.assertTrue(r.WRITER_SQL.rstrip().endswith('ROLLBACK;'))
        for check in ('REGISTRY_SQL','FEED_SQL','DORMANT_SQL','TRIGGER_SQL'):
            lab.sql=Mock(side_effect=lambda sql: 'f' if sql==getattr(r,check) else 't')
            with self.assertRaises(r.base.Refused):lab.verify_studio_state()
        lab.sql=Mock(return_value='f')
        with self.assertRaises(r.base.Refused):lab.verify_legacy_writer_rollback()


if __name__ == '__main__':
    unittest.main()
