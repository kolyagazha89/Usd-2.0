#!/usr/bin/env python3
"""Read-only source-only attestation tests; synthetic Git metadata is not deployment evidence."""
import copy
import importlib.util
import os
from pathlib import Path
import unittest
from unittest.mock import patch

HERE=Path(__file__).parent
SPEC=importlib.util.spec_from_file_location('utc167',HERE/'country-167-utc-runtime-preflight.py')
m=importlib.util.module_from_spec(SPEC);SPEC.loader.exec_module(m)

class Objects:
    def __init__(self):
        self.parent_lines=[b'parent '+m.BASE_COMMIT.encode('ascii')]
        self.old_tree='a'*40;self.new_tree='b'*40;self.new_commit='c'*40
        self.tree={};self.blobs={};self.snapshots={}
    def object(self,oid,kind):
        if kind=='commit' and oid==self.new_commit:
            return b'\n'.join([b'tree '+self.new_tree.encode('ascii'),*self.parent_lines,b'author fixture <fixture@example.invalid> 1 +0000',b'',b'fixture'])
        return self.blobs[oid]
    def entries(self,oid):return self.tree[oid]
    def snapshot_commit(self,commit,expected_tree):
        s=copy.deepcopy(self.snapshots[commit]);assert s['tree']==expected_tree;return s
    def blob(self,data):
        oid=m.identity(data)['git_blob'];self.blobs[oid]=data;return oid

class RuntimePreflightTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.profile,cls.planner=m.load_modules()
        cls.root=Path(os.environ.get('USD_UTC167_SOURCE_ROOT',HERE.parent.parent))
        cls.rows,cls.lock=cls.profile.filesystem_snapshot(cls.root/'backend/prisma/migrations')
        cls.source=Path(os.environ.get('USD_UTC167_BASE_ROOT',cls.root))

    def snapshots(self):
        objects=Objects()
        common={'migrations':[{'name':r[0],'sha256':r[-1]} for r in self.rows],'schema_sha256':m.SCHEMA_SHA,'config_sha256':m.CONFIG_SHA,'lock_sha256':m.LOCK_SHA}
        objects.snapshots={m.BASE_COMMIT:{**common,'tree':objects.old_tree,'prisma_tree':'d'*40,'seeds':dict(m.SEEDS_BEFORE)},objects.new_commit:{**common,'tree':objects.new_tree,'prisma_tree':'e'*40,'seeds':dict(m.SEEDS_AFTER)}}
        return objects

    def expected_delta(self):return {**{r['path']:r for r in m.PINNED_DELTA},**m.trusted_package_files()}

    def verify(self,objects,delta=None):
        with patch.object(self.profile,'git_snapshot',return_value=(self.rows,self.lock)),patch.object(m,'git_changed',return_value=self.expected_delta() if delta is None else delta):
            return m.verify_git(self.profile,objects,m.BASE_COMMIT,objects.old_tree,objects.new_commit,objects.new_tree)

    def test_exact_source_and_immutable_history_pins(self):
        m.migration_pin(self.profile,self.rows,self.lock)
        self.assertEqual(len(self.rows),167)
        for bad in (self.rows[:-1],self.rows+[("20270101000000_unexpected","100644","a"*40,"b"*64)],self.rows[:17]+[(*self.rows[17][:-1],"f"*64)]+self.rows[18:]):
            with self.assertRaises(ValueError):m.migration_pin(self.profile,bad,self.lock)
        with self.assertRaises(ValueError):m.migration_pin(self.profile,self.rows,'f'*64)

    def test_exact_git_source_only_result(self):
        result=self.verify(self.snapshots())
        self.assertEqual(result['migration_delta'],0)
        self.assertEqual(result['migration_count'],167)
        for key in ('admit_release','live_apply','feature_activation','production_runtime_verified','historical_timestamp_integrity_verified','release_authorized'):
            self.assertIs(result[key],False)
        self.assertEqual(len(m.PINNED_DELTA),30)
        self.assertEqual(len(self.expected_delta()),33)

    def test_direct_parent_required_no_merge_or_rebased_parent(self):
        for lines in ([],[b'parent '+b'a'*40],[b'parent '+m.BASE_COMMIT.encode(),b'parent '+b'a'*40]):
            objects=self.snapshots();objects.parent_lines=lines
            with self.assertRaisesRegex(ValueError,'EXACT_DIRECT_RUNTIME_PARENT_REQUIRED'):self.verify(objects)

    def test_exact_companions_prove_seed_only_change(self):
        for key,bad in (('schema_sha256','f'*64),('config_sha256','f'*64),('lock_sha256','f'*64),('seeds',dict(m.SEEDS_BEFORE)),('migrations',[])):
            objects=self.snapshots();objects.snapshots[objects.new_commit][key]=bad
            with self.assertRaises(ValueError):self.verify(objects)
        objects=self.snapshots();objects.snapshots[objects.new_commit]['prisma_tree']=objects.snapshots[m.BASE_COMMIT]['prisma_tree']
        with self.assertRaisesRegex(ValueError,'SAME_SCHEMA_RUNTIME_ONLY_REQUIRED'):self.verify(objects)

    def test_old_release_profiles_still_refuse_same_schema_runtime(self):
        o=self.snapshots();a=o.snapshots[m.BASE_COMMIT];b=o.snapshots[o.new_commit]
        # The production seed pin stays unchanged in the old country migration
        # interface. Same-schema runtime source cannot be admitted by it.
        for mode in (False,True):
            with self.assertRaises(ValueError):self.profile.verify_prisma_companions(a,b,after_combined=mode)
        # Model real exact object snapshots (the original planner's required fields).
        for commit,snap in ((m.BASE_COMMIT,a),(o.new_commit,b)):
            snap['commit']=commit
            snap['classifications']={row['name']:{'dollar':False,'trigger_or_function':False,'backfill':False} for row in snap['migrations']}
        with self.assertRaisesRegex(ValueError,'no bounded append-only bundle'):
            self.planner.build_plan(a,b,{'api':'ghcr.io/kolyagazha89/usd-2.0-api@sha256:'+'1'*64,'frontend':'ghcr.io/kolyagazha89/usd-2.0-frontend@sha256:'+'2'*64})

    def test_changed_path_mismatch_refused(self):
        for kind in ('extra','missing','bytes','mode'):
            delta=copy.deepcopy(self.expected_delta());p='backend/src/prisma/prisma.service.ts'
            if kind=='extra':delta['unknown']={'path':'unknown','before':None,'after':m.identity(b'extra')}
            if kind=='missing':delta.pop(p)
            if kind=='bytes':delta[p]['after']=m.identity(b'different')
            if kind=='mode':delta[p]['after']['mode']='100755'
            with self.assertRaisesRegex(ValueError,'FULL_EXACT_RUNTIME_GIT_DIFF_REQUIRED'):self.verify(self.snapshots(),delta)

    def test_real_tree_diff_detects_regular_changes_and_modes(self):
        o=Objects();x=o.blob(b'before');y=o.blob(b'after');oldsub='f'*40;newsub='0'*40
        o.tree={o.old_tree:{'dir':('40000',oldsub)},o.new_tree:{'dir':('40000',newsub)},oldsub:{'file':('100644',x)},newsub:{'file':('100755',y)}}
        self.assertEqual(m.git_changed(o,o.old_tree,o.new_tree),{'dir/file':{'path':'dir/file','before':m.identity(b'before'),'after':m.identity(b'after','100755')}})
        o.tree[newsub]['file']=('120000',y)
        with self.assertRaisesRegex(ValueError,'CHANGED_NONREGULAR_GIT_ENTRY'):m.git_changed(o,o.old_tree,o.new_tree)
        o.tree[o.new_tree]['dir']=('100644',y)
        with self.assertRaisesRegex(ValueError,'CHANGED_GIT_ENTRY_TYPE'):m.git_changed(o,o.old_tree,o.new_tree)

    def test_local_exact_base_overlay_when_supplied(self):
        # Explicitly supplied predecessor is the real root in the separate overlay lab;
        # the source-only suite in a merged candidate uses the exact Git review instead.
        if 'USD_UTC167_BASE_ROOT' in os.environ:
            result=m.verify_local(self.profile,self.source,HERE.parent.parent)
            self.assertEqual(result['source'],'LOCAL_OVERLAY_ONLY_NOT_IMMUTABLE_GIT_EVIDENCE')
        else:
            self.assertEqual(m.report('UNIT_SOURCE_ONLY')['release_authorized'],False)

if __name__=='__main__':unittest.main()
