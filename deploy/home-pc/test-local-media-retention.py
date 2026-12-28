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
        for k,v in dict(ROOT_UID=os.getuid(),MOUNT=root,DEST=self.dest,MANIFESTS=self.man,POLICY=self.policy,GUARD=root/"guard.json").items():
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
    def test_failed_manifest_sync_remains_fail_closed_after_copy_cleanup(self):
        a,b,c=(self.make(i) for i in range(1,4))
        victim=self.make(4,sealed=False)
        with patch.object(r,"sync_dir",side_effect=OSError("fixture seal interruption")):
            with self.assertRaises(OSError):r.seal(victim)
        self.assertTrue((self.man/(victim+".json")).exists())
        # Only the disposable fixture simulates the original creator's cleanup.
        r.shutil.rmtree(self.dest/victim)
        self.policy_on()
        with contextlib.redirect_stdout(io.StringIO()),self.assertRaises(RuntimeError):r.rotate(True)
        self.assertTrue(all((self.dest/n).exists() for n in (a,b,c)))
    def test_wrong_policy_and_public_policy_refused(self):
        old,k1,k2=(self.make(i) for i in range(1,4))
        self.policy_on()
        self.policy.chmod(0o644)
        with self.assertRaises(RuntimeError):r.rotate(True)
        self.policy.chmod(0o600)
        self.policy.write_text(json.dumps(dict(r.POLICY_BODY,keep_newest_per_group=1)))
        with self.assertRaises(RuntimeError):r.rotate(True)
        self.assertTrue(all((self.dest/n).exists() for n in (old,k1,k2)))
    def test_systemd_templates_installed_inert_and_bounded(self):
        here=Path(__file__).parent
        installer=(here/"install-local-deployer.sh").read_text()
        service=(here/"usd-local-media-retention.service").read_text()
        timer=(here/"usd-local-media-retention.timer").read_text()
        for filename in ("usd-local-media-retention.service","usd-local-media-retention.timer"):
            self.assertIn(f"install -o root -g root -m 0644 {filename} /etc/systemd/system/{filename}",installer)
        self.assertIn("install -o root -g root -m 0750 local-media-retention.py /usr/local/libexec/local-media-retention.py",installer)
        self.assertIn("systemctl is-active --quiet usd-local-media-retention.timer",installer)
        self.assertIn("systemctl is-enabled --quiet usd-local-media-retention.timer",installer)
        self.assertNotRegex(installer,r"systemctl\\s+(enable|start|restart)\\b[^\\n]*usd-local-media-retention")
        self.assertIn("Type=oneshot",service)
        self.assertIn("ExecStart=/usr/bin/python3 -I -B /usr/local/libexec/local-media-retention.py --apply",service)
        self.assertIn("ConditionPathIsMountPoint=/srv/usd-s3",service)
        self.assertIn("TimeoutStartSec=90min",service)
        self.assertIn("CPUQuota=50%",service)
        self.assertIn("ProtectSystem=strict",service)
        self.assertIn("PrivateNetwork=yes",service)
        self.assertIn("OnCalendar=*-*-* 04:45:00 UTC",timer)
        self.assertIn("Persistent=true",timer)
        self.assertIn("Unit=usd-local-media-retention.service",timer)
        self.assertNotIn("OnUnitInactiveSec",timer)
        self.assertNotIn("Restart=",service)
    def test_guard_blocks_rotation_and_reviewed_pair_untouched(self):
        a,b,c=(self.make(i) for i in range(1,4));self.policy_on()
        pair=self.dest.parent/"reviewed"/"nonce";pair.mkdir(parents=True)
        (pair/"rustfs.tar").write_bytes(b"fresh archive")
        (pair/"postgres.dump").write_bytes(b"fresh database")
        (pair/"SHA256SUMS").write_bytes(b"receipt")
        r.GUARD.write_text("guard")
        with contextlib.redirect_stdout(io.StringIO()),self.assertRaises(RuntimeError):r.rotate(True)
        self.assertTrue(all((self.dest/n).exists() for n in (a,b,c)))
        r.GUARD.unlink();r.GUARD.symlink_to(pair/"missing")
        with contextlib.redirect_stdout(io.StringIO()),self.assertRaises(RuntimeError):r.rotate(True)
        r.GUARD.unlink()
        with contextlib.redirect_stdout(io.StringIO()):r.rotate(True)
        self.assertEqual((pair/"rustfs.tar").read_bytes(),b"fresh archive")
        self.assertEqual((pair/"postgres.dump").read_bytes(),b"fresh database")
        self.assertEqual((pair/"SHA256SUMS").read_bytes(),b"receipt")
    def test_daily_allowance_consumed_before_deletion(self):
        labels=[self.make(i) for i in range(23)];self.policy_on()
        with contextlib.redirect_stdout(io.StringIO()):r.rotate(True)
        self.assertEqual(sum((self.dest/n).exists() for n in labels),3)
        with contextlib.redirect_stdout(io.StringIO()),self.assertRaises(FileExistsError):r.rotate(True)
        self.assertEqual(sum((self.dest/n).exists() for n in labels),3)
        with patch.object(r.time,"time",return_value=self.now+86400),contextlib.redirect_stdout(io.StringIO()):r.rotate(True)
        self.assertEqual(sum((self.dest/n).exists() for n in labels),2)
    def test_utc_boundary_stops_old_pass_before_another_retirement(self):
        a,b,c,d=(self.make(i) for i in range(1,5));self.policy_on()
        original=r.os.rename
        # First retirement starts before UTC midnight; the next must NOT use
        # yesterday's reservation on a new day.
        first_day=self.now//86400*86400+86399
        current=[first_day]
        def rename(*args):
            original(*args);current[0]=first_day+1
        with patch.object(r.time,"time",side_effect=lambda:current[0]),patch.object(r.os,"rename",side_effect=rename),contextlib.redirect_stdout(io.StringIO()),self.assertRaises(RuntimeError):r.rotate(True)
        self.assertEqual(sum((self.dest/n).exists() for n in (a,b,c,d)),3)
        with patch.object(r.time,"time",return_value=first_day+1),contextlib.redirect_stdout(io.StringIO()):r.rotate(True)
        self.assertEqual(sum((self.dest/n).exists() for n in (a,b,c,d)),2)
    def test_same_device_nested_mount_and_unreadable_inventory_refused(self):
        a,b,c=(self.make(i) for i in range(1,4));self.policy_on()
        mountinfo=self.dest.parent/"mountinfo"
        base="1 0 8:1 / / rw - ext4 /dev/sdb1 rw\n"
        nested=self.dest/a/"with space"
        nested.mkdir()
        escaped=str(nested).replace(" ",r"\040")
        # Same major:minor as root: device checks alone cannot detect this.
        mountinfo.write_text(base+f"2 1 8:1 /another/path {escaped} rw - ext4 /dev/sdb1 rw\n")
        with patch.object(r,"MOUNTINFO",mountinfo):
            with contextlib.redirect_stdout(io.StringIO()),self.assertRaises(RuntimeError):r.rotate(True)
            with self.assertRaises(RuntimeError):r.inventory(self.dest/a,self.device)
            mountinfo.write_text("malformed\n")
            with self.assertRaises(RuntimeError):r.rotate(True)
            mountinfo.unlink()
            with self.assertRaises(OSError):r.rotate(True)
        self.assertTrue(all((self.dest/n).exists() for n in (a,b,c)))
    def test_docker_nsfs_namespace_roots_are_retained_and_checked(self):
        mountinfo=self.dest.parent/"mountinfo"
        base=f"1 0 8:1 / / rw - ext4 /dev/sda1 rw\n2 1 8:2 / {r.MOUNT} rw - ext4 /dev/sdb1 rw\n"
        namespace="3 1 0:4 net:[4026532299] /run/docker/netns/test rw - nsfs nsfs rw\n"
        mountinfo.write_text(base+namespace)
        with patch.object(r,"MOUNTINFO",mountinfo):
            self.assertIn((Path("/run/docker/netns/test"),Path("net:[4026532299]"),"0:4"),r.mount_entries())
            r.assert_managed_roots()
            # A namespace bind under a backup is still a nested mount, even
            # though its mount root is not a real filesystem pathname.
            mountinfo.write_text(base+namespace.replace("/run/docker/netns/test",str(self.dest/"mounted")))
            with self.assertRaisesRegex(RuntimeError,"nested or bound mount"):
                r.assert_no_mounts(self.dest)
            # Neither the dedicated HDD nor its managed roots may be a
            # namespace bind, even with an otherwise valid nsfs record.
            mountinfo.write_text(base.splitlines()[0]+"\n"+namespace.replace("/run/docker/netns/test",str(r.MOUNT)))
            with self.assertRaisesRegex(RuntimeError,"unexpected backup disk mount root"):
                r.assert_managed_roots()

    def test_mountinfo_rejects_noncanonical_namespace_roots_and_paths(self):
        mountinfo=self.dest.parent/"mountinfo"
        base="1 0 8:1 / / rw - ext4 /dev/sda1 rw\n"
        normal="3 1 0:4 net:[4026532299] /run/docker/netns/test rw - nsfs nsfs rw\n"
        invalid=(
            normal.replace("nsfs nsfs","ext4 nsfs"),
            normal.replace("net:[4026532299]","pid:[4026532299]"),
            normal.replace("net:[4026532299]","net:[123x]"),
            normal.replace("net:[4026532299]","net:[0]"),
            normal.replace("net:[4026532299]",r"net:[\06023]"),
            normal.replace("/run/docker/netns/test","run/docker/netns/test"),
            normal.replace("/run/docker/netns/test","/run/../test"),
            normal.replace("/run/docker/netns/test","/run//test"),
            normal.replace("/run/docker/netns/test",r"/run/\057test"),
            normal.replace("/run/docker/netns/test",r"/run/test\000"),
            normal.replace("/run/docker/netns/test",r"/run/test\999"),
            normal.replace("rw - nsfs","rw - nsfs -"),
            normal.replace("rw - nsfs","rw nsfs"),
            normal.replace("nsfs nsfs rw\n","nsfs nsfs rw extra\n"),
            normal.replace("0:4","untrusted"),
        )
        with patch.object(r,"MOUNTINFO",mountinfo):
            for line in invalid:
                with self.subTest(line=line):
                    mountinfo.write_text(base+line)
                    with self.assertRaises(RuntimeError):r.mount_entries()
            # The documented kernel escapes are decoded, not resolved.
            mountinfo.write_text(base+normal.replace("/run/docker/netns/test",r"/run/test\040space\134name"))
            self.assertIn((Path("/run/test space\\name"),Path("net:[4026532299]"),"0:4"),r.mount_entries())

    def test_exact_systemd_protected_root_mount_is_allowed(self):
        a,b,c=(self.make(i) for i in range(1,4));self.policy_on()
        mountinfo=self.dest.parent/"mountinfo"
        correct=f"1 0 8:1 / / rw - ext4 /dev/sdb1 rw\n2 1 8:2 / {r.MOUNT} rw - ext4 /dev/sdb1 rw\n3 2 8:2 /rustfs {self.dest} rw - ext4 /dev/sdb1 rw\n4 2 8:2 /manifest {self.man} rw - ext4 /dev/sdb1 rw\n"
        mountinfo.write_text(correct)
        with patch.object(r,"MOUNTINFO",mountinfo),contextlib.redirect_stdout(io.StringIO()):
            r.assert_managed_roots()
            mountinfo.write_text(correct.replace("/rustfs ","/other-source ",1))
            with self.assertRaises(RuntimeError):r.assert_managed_roots()
            mountinfo.write_text(correct)
            r.rotate(True)
        self.assertFalse((self.dest/a).exists())
        self.assertTrue(all((self.dest/n).exists() for n in (b,c)))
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
