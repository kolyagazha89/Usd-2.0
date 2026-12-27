#!/usr/bin/env python3
"""Synthetic local media fixtures only; no real mounts or user backups."""
import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import tempfile
import time
import unittest
from unittest.mock import patch

spec=importlib.util.spec_from_file_location("retention",Path(__file__).with_name("local-media-retention.py"))
r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)

class RotationTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        root=Path(self.temp.name)
        self.dest=root/"rustfs";self.dest.mkdir(mode=0o700)
        self.man=root/"manifest";self.policy=root/"policy.json"
        self.device=root.stat().st_dev
        self.now=int(time.time())
        self.stack=contextlib.ExitStack();self.addCleanup(self.stack.close)
        for k,v in dict(ROOT_UID=os.getuid(),MOUNT=root,DEST=self.dest,MANIFESTS=self.man,POLICY=self.policy).items():
            self.stack.enter_context(patch.object(r,k,v))
        self.stack.enter_context(patch.object(r,"mount_device",return_value=self.device))
        self.stack.enter_context(patch.object(r,"locked",side_effect=contextlib.nullcontext))
    def make(self,i,body=b"same",sealed=True,age=10):
        label=f"media{'a'*40}20261201T000000Z{i}"
        p=self.dest/label;p.mkdir(mode=0o700)
        f=p/"object";f.write_bytes(body);f.chmod(0o600);os.utime(f,ns=(123456789,123456789))
        if sealed:
            with patch.object(r.time,"time",return_value=self.now-age*86400+i):
                r.seal(label)
        return label
    def policy_on(self):
        self.policy.write_text(json.dumps(r.POLICY_BODY));self.policy.chmod(0o600)
    def test_only_old_duplicate_and_two_keepers(self):
        old=self.make(1);k1=self.make(2);k2=self.make(3)
        unknown=self.make(4,sealed=False);unique=self.make(5,b"unique")
        paired=self.dest.parent/"studio841-paired.tar";paired.write_bytes(b"untouched")
        candidates,n,invalid=r.plan(self.device,self.now)
        self.assertEqual([x[0]["label"] for x in candidates],[old])
        self.assertEqual((n,invalid),(1,0))
        with contextlib.redirect_stdout(io.StringIO()):r.rotate()
        self.assertTrue((self.dest/old).exists())
        with self.assertRaises((RuntimeError,OSError)):r.rotate(True)
        self.policy_on()
        with contextlib.redirect_stdout(io.StringIO()):r.rotate(True)
        self.assertFalse((self.dest/old).exists())
        for label in (k1,k2,unknown,unique):self.assertTrue((self.dest/label).exists())
        self.assertEqual(paired.read_bytes(),b"untouched")
    def test_metadata_mismatch_and_unsealed_not_deleted(self):
        a,b,c=(self.make(i,sealed=False) for i in range(1,4))
        with contextlib.redirect_stdout(io.StringIO()):r.review_legacy([a,b,c])
        (self.dest/a/"object").chmod(0o640)
        with contextlib.redirect_stdout(io.StringIO()),self.assertRaises(RuntimeError):
            r.review_legacy([a,b,c])
        self.policy_on()
        with contextlib.redirect_stdout(io.StringIO()):r.rotate(True)
        self.assertTrue(all((self.dest/n).exists() for n in (a,b,c)))
    def test_corruption_blocks_all_deletion(self):
        a,b,c=(self.make(i) for i in range(1,4))
        (self.dest/b/"object").write_bytes(b"tampered")
        self.policy_on()
        with contextlib.redirect_stdout(io.StringIO()),self.assertRaises(RuntimeError):r.rotate(True)
        self.assertTrue((self.dest/a).exists())
    def test_symlink_and_hardlink_refused(self):
        a=self.make(1,sealed=False)
        p=self.dest/a
        (p/"symlink").symlink_to(p/"object")
        with self.assertRaises(RuntimeError):r.inventory(p,self.device)
        (p/"symlink").unlink();os.link(p/"object",p/"hardlink")
        with self.assertRaises(RuntimeError):r.inventory(p,self.device)
    def test_fresh_group_retained(self):
        for i in range(3):self.make(i,age=1)
        self.assertEqual(r.plan(self.device,self.now)[0],[])
    def test_interrupted_delete_leaves_reviewable_quarantine(self):
        a,b,c=(self.make(i) for i in range(1,4));self.policy_on()
        with patch.object(r.shutil,"rmtree",side_effect=OSError("fixture failure")),contextlib.redirect_stdout(io.StringIO()):
            with self.assertRaises(OSError):r.rotate(True)
        self.assertTrue((self.dest/(".retiring-"+a)).exists())
        self.assertTrue((self.man/(a+".json")).exists())
        self.assertTrue(all((self.dest/n).exists() for n in (b,c)))
        with contextlib.redirect_stdout(io.StringIO()),self.assertRaises(RuntimeError):r.rotate(True)
    def test_candidate_changed_between_plan_and_apply(self):
        a,b,c=(self.make(i) for i in range(1,4));self.policy_on()
        actual_plan=r.plan
        def race(*args):
            result=actual_plan(*args)
            (self.dest/a/"object").write_bytes(b"changed after plan")
            return result
        with patch.object(r,"plan",side_effect=race),contextlib.redirect_stdout(io.StringIO()):
            with self.assertRaises(RuntimeError):r.rotate(True)
        self.assertTrue(all((self.dest/n).exists() for n in (a,b,c)))
    def test_lock_contention(self):
        lock=self.dest.parent/"lock";lock.touch(mode=0o600)
        # Re-enable the actual lock implementation in a separate import.
        module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
        import fcntl
        with patch.object(module,"LOCK",lock),patch.object(module,"ROOT_UID",os.getuid()):
            fd=os.open(lock,os.O_RDONLY)
            try:
                fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
                with self.assertRaises(BlockingIOError):
                    with module.locked():pass
            finally:os.close(fd)

if __name__=="__main__":unittest.main()
