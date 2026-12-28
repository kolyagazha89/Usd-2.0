#!/usr/bin/env python3
"""Synthetic marker tests; no Docker, real deployment state or network."""
import os
from pathlib import Path
import runpy
import tempfile
import unittest

h=runpy.run_path(str(Path(__file__).with_name('public-maintenance-flag.py')))
NONCE='a'*32
class Marker(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.directory=Path(self.temp.name);self.directory.chmod(0o755)
        self.path=self.directory/'active';self.uid=os.geteuid()
    def tearDown(self):self.temp.cleanup()
    def observe(self):return 'planned' if self.path.exists() else 'idle'
    def begin(self,probe=None):h['begin'](self.directory,NONCE,probe or self.observe,self.uid,lambda:True,lambda:True)
    def clear(self,local=lambda:True,probe=None,proxy=lambda:True):
        h['clear'](self.directory,NONCE,local,probe or self.observe,proxy,self.uid)
    def test_exact_begin_and_clear(self):
        self.begin();self.assertEqual(h['read_marker'](self.path,self.uid),NONCE)
        self.assertEqual(self.path.stat().st_mode&0o777,0o600)
        self.clear();self.assertFalse(self.path.exists())
    def test_no_flag_if_existing_frontend_has_no_protocol(self):
        with self.assertRaises(h['Refused']):self.begin(lambda:'unknown')
        self.assertFalse(self.path.exists())
    def test_no_flag_if_existing_api_has_no_readiness_protocol(self):
        with self.assertRaises(h['Refused']):h['begin'](self.directory,NONCE,self.observe,self.uid,lambda:False,lambda:True)
        self.assertFalse(self.path.exists())
    def test_begin_failure_reverts_only_own_marker_before_update(self):
        with self.assertRaises(h['Refused']):self.begin(lambda:'idle')
        self.assertFalse(self.path.exists())
    def test_no_overwrite_and_scope_check(self):
        self.begin()
        with self.assertRaises(h['Refused']):self.begin()
        with self.assertRaises(h['Refused']):h['clear'](self.directory,'b'*32,lambda:True,self.observe,lambda:True,self.uid)
        self.assertTrue(self.path.exists())
    def test_no_clear_before_local_ready_and_restore_on_failed_public_ready(self):
        self.begin()
        with self.assertRaises(h['Refused']):self.clear(local=lambda:False)
        self.assertTrue(self.path.exists())
        with self.assertRaises(h['Refused']):self.clear(proxy=lambda:False)
        self.assertEqual(h['read_marker'](self.path,self.uid),NONCE)
        self.clear();self.assertFalse(self.path.exists())
    def test_marker_symlink_refused(self):
        self.path.symlink_to(self.directory/'other')
        with self.assertRaises(h['Refused']):self.begin()
        with self.assertRaises(h['Refused']):self.clear()
        self.assertTrue(self.path.is_symlink())
    def test_group_writable_directory_refused(self):
        self.directory.chmod(0o775)
        with self.assertRaises(h['Refused']):self.begin()
        self.assertFalse(self.path.exists())

if __name__=='__main__':unittest.main()
