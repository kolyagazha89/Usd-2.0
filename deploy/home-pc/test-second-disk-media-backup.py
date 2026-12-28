import importlib.util
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

script = Path(__file__).with_name("verify-second-disk-media-backup.py")
spec = importlib.util.spec_from_file_location("usd_media_snapshot", script)
media = importlib.util.module_from_spec(spec)
spec.loader.exec_module(media)

class MediaBackupTests(unittest.TestCase):
    def test_detects_corruption(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "object"
            path.write_bytes(b"old")
            before = media.digest(path)
            path.write_bytes(b"new")
            self.assertNotEqual(before, media.digest(path))

    def test_auto_deploy_generates_alphanumeric_media_label(self):
        script = Path(__file__).with_name("auto-deploy.sh").read_text()
        self.assertIn('"media${SHA}$(date -u +%Y%m%dT%H%M%SZ)$$"', script)
        self.assertNotIn('"media${SHA}$(date -u +%Y%m%dT%H%M%SZ)$"', script)
        label = "media" + "a" * 40 + "20261030T180000Z" + "12345"
        self.assertTrue(label.isalnum())
        self.assertLessEqual(len(label), 80)

    def test_rejects_invalid_label_before_copy(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "data").mkdir()
            (root / "data" / "file").write_bytes(b"media")
            with patch.object(media, "MOUNT", root), patch.object(media, "SOURCE", root / "data"), patch.object(media, "DEST", root / "backups" / "rustfs"), patch.object(media.os, "geteuid", return_value=0), patch.object(media.subprocess, "check_output", return_value="/dev/sdb1"), patch.object(Path, "is_mount", return_value=True):
                with self.assertRaisesRegex(RuntimeError, "invalid snapshot label"):
                    media.copy_verified("../escape", lambda _: None)

    def test_existing_snapshot_is_not_removed_on_duplicate_label(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            source=root/"data";source.mkdir()
            (source/"file").write_bytes(b"new")
            dest=root/"backups"/"rustfs";dest.mkdir(parents=True)
            label="media"+"a"*40+"20261201T000000Z1"
            target=dest/label;target.mkdir()
            marker=target/"file";marker.write_bytes(b"old")
            actual_stat=Path.stat
            def pretend_root(path,*args,**kwargs):
                st=actual_stat(path,*args,**kwargs)
                if path==dest:return SimpleNamespace(st_uid=0,st_mode=st.st_mode)
                return st
            with patch.object(media,"MOUNT",root),patch.object(media,"SOURCE",source), \
                 patch.object(media,"DEST",dest),patch.object(media.os,"geteuid",return_value=0), \
                 patch.object(media.subprocess,"check_output",return_value="/dev/sdb1"), \
                 patch.object(Path,"is_mount",return_value=True),patch.object(Path,"stat",pretend_root):
                with self.assertRaises(FileExistsError):media.copy_verified(label,lambda _:None)
            self.assertEqual(marker.read_bytes(),b"old")

    def test_failed_seal_with_nested_mount_preserves_created_target(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory);source=root/"data";source.mkdir()
            (source/"file").write_bytes(b"new")
            dest=root/"backups"/"rustfs";dest.mkdir(parents=True)
            label="media"+"a"*40+"20261201T000000Z1"
            target=dest/label;unsafe=[False]
            def seal(_):
                unsafe[0]=True
                raise RuntimeError("seal refused")
            def no_mounts(path):
                if unsafe[0]:raise RuntimeError("nested mount")
            actual_stat=Path.stat
            def pretend_root(path,*args,**kwargs):
                st=actual_stat(path,*args,**kwargs)
                if path==dest:return SimpleNamespace(st_uid=0,st_mode=st.st_mode)
                return st
            with patch.object(media,"MOUNT",root),patch.object(media,"SOURCE",source),                  patch.object(media,"DEST",dest),patch.object(media.os,"geteuid",return_value=0),                  patch.object(media.subprocess,"check_output",return_value="/dev/sdb1"),                  patch.object(Path,"is_mount",return_value=True),patch.object(Path,"stat",pretend_root),                  patch.object(media.shutil,"disk_usage",return_value=SimpleNamespace(free=2*1024**3)):
                with self.assertRaisesRegex(RuntimeError,"nested mount"):
                    media.copy_verified(label,seal,no_mounts)
            self.assertEqual((target/"file").read_bytes(),b"new")

if __name__ == "__main__":
    unittest.main()
