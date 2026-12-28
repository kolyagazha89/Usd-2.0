#!/usr/bin/env python3
"""Offline checks for the read-only release readiness report."""
import importlib.util
import json
import os
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

MODULE = Path(__file__).with_name("release-readiness.py")
spec = importlib.util.spec_from_file_location("usd_release_readiness", MODULE)
readiness = importlib.util.module_from_spec(spec)
spec.loader.exec_module(readiness)


class ReadinessTests(unittest.TestCase):
    def test_missing_or_untrusted_signature_tools_block_readiness(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            path = root / "usr/local/libexec/usd-cosign"
            path.parent.mkdir(parents=True)
            path.write_text("unreviewed binary")
            path.chmod(0o777)
            with patch.object(readiness.shutil, "which", return_value="/usr/bin/tool"):
                result = readiness.assess(root)
            tools = [item for item in result["checks"] if item["name"].startswith("signature-tool:")]
            self.assertEqual(len(tools), 2)
            self.assertTrue(all(not item["ok"] for item in tools))
            self.assertNotIn("unreviewed binary", json.dumps(result))

    def test_missing_configuration_fails_closed_without_creating_files(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            with patch.object(readiness.shutil, "which", return_value="/usr/bin/tool"):
                result = readiness.assess(root)
            self.assertFalse(result["ready"])
            self.assertTrue(all(not x["ok"] for x in result["checks"] if x["name"].startswith("policy:")))
            self.assertEqual(list(root.iterdir()), [])

    def test_symlink_and_world_writable_policy_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            path = root / "etc/usd-auto-release-schema"
            path.parent.mkdir(parents=True)
            path.write_text("a" * 40)
            path.chmod(0o666)
            self.assertFalse(readiness.check_private_file(root, "etc/usd-auto-release-schema")[0])
            path.unlink()
            path.symlink_to("/etc/passwd")
            self.assertFalse(readiness.check_private_file(root, "etc/usd-auto-release-schema")[0])

    def test_private_policy_disallows_group_read(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            path = root / "etc/usd-deployer/media-backup.conf"
            path.parent.mkdir(parents=True)
            path.write_text("local:media\noffsite:backup\n")
            path.chmod(0o640)
            self.assertFalse(readiness.check_private_file(root, "etc/usd-deployer/media-backup.conf", require_private=True)[0])

    def test_explicit_private_second_disk_approval_required(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            path = root / "etc/usd-deployer/local-second-disk-approved"
            path.parent.mkdir(parents=True)
            path.write_text("SAME_PC_SECOND_DISK_ACCEPTED\n")
            path.chmod(0o600)
            with patch.object(readiness.shutil, "which", return_value="/usr/bin/tool"):
                result = readiness.assess(root)
            item = next(x for x in result["checks"] if x["name"] == "second-disk-risk-accepted")
            self.assertEqual(item["ok"], os.geteuid() == 0)
            path.write_text("NOT_APPROVED\n")
            with patch.object(readiness.shutil, "which", return_value="/usr/bin/tool"):
                result = readiness.assess(root)
            item = next(x for x in result["checks"] if x["name"] == "second-disk-risk-accepted")
            self.assertFalse(item["ok"])

    def test_json_report_has_no_policy_contents_or_secrets(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            path = root / "etc/usd-deployer/media-backup.conf"
            path.parent.mkdir(parents=True)
            path.write_text("local:private-secret-media\noffsite:private-secret-backup\n")
            with patch.object(readiness.shutil, "which", return_value=None):
                report = readiness.assess(root)
            self.assertNotIn("private-secret", json.dumps(report))
            self.assertFalse(report["ready"])

    def test_readiness_uses_current_state_pin_not_immutable_bootstrap(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            current=root/'var/lib/usd-deployer/schema-pin'
            legacy=root/'etc/usd-auto-release-schema'
            current.parent.mkdir(parents=True);legacy.parent.mkdir(parents=True)
            current.write_text('b'*40);legacy.write_text('old-invalid-bootstrap')
            with patch.object(readiness, 'check_private_file', return_value=(True, 'valid')):
                report=readiness.assess(root)
            self.assertTrue(next(x for x in report['checks'] if x['name']=='schema-pin')['ok'])
            current.write_text('invalid-current-pin');legacy.write_text('a'*40)
            with patch.object(readiness, 'check_private_file', return_value=(True, 'valid')):
                report=readiness.assess(root)
            self.assertFalse(next(x for x in report['checks'] if x['name']=='schema-pin')['ok'])

    def test_durable_active_intent_blocks_readiness_but_verified_archive_does_not(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder); state=root/'var/lib/usd-deployer';state.mkdir(parents=True)
            archive=state/('schema-mutation-verified-'+'1'*64+'.json');archive.write_text('private nonce fixture')
            intent=state/'schema-mutation-intent.json'
            def check():
                report=readiness.assess(root)
                self.assertNotIn('private nonce fixture',json.dumps(report))
                return next(x for x in report['checks'] if x['name']=='schema-mutation-intent-clear')['ok']
            self.assertTrue(check())
            intent.write_text('private nonce fixture'); self.assertFalse(check()); intent.unlink()
            intent.symlink_to(state/'absent'); self.assertFalse(check())

    def test_live_rejected_for_synthetic_root(self):
        with tempfile.TemporaryDirectory() as folder:
            with self.assertRaises(SystemExit) as raised:
                readiness.main(["--root", folder, "--live"])
            self.assertEqual(raised.exception.code, 2)


if __name__ == "__main__":
    unittest.main()
