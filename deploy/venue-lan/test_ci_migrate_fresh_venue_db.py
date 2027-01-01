"""CI-only venue migration wrapper contracts, fake Docker; no real service."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

SOURCE = Path(__file__).with_name("ci-migrate-fresh-venue-db.sh")
SHA = "c" * 40
DB = "d" * 64
APP = "venue-ci-app-" + "A" * 43
ROOT = "venue-ci-root-" + "B" * 54


class VenueFreshMigrationWrapper(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.wrapper = self.root / SOURCE.name
        shutil.copyfile(SOURCE, self.wrapper)
        self.log = self.root / "docker.log"
        self.fake = self.root / "docker"
        self.fake.write_text(
            "#!/usr/bin/env python3\n"
            "import os,sys\n"
            "a=sys.argv[1:]\n"
            "with open(os.environ['FAKE_DOCKER_LOG'],'a') as f:f.write(' '.join(a)+'\\n')\n"
            "if a[:2]==['ps','-aq']:sys.exit(0)\n"
            f"if a[:3]==['compose','-p','usd-venue']:print('{DB}');sys.exit(0)\n"
            "if a[0]=='inspect':print('usd-venue/db');sys.exit(0)\n"
            f"if a[:2]==['image','inspect']:print('{SHA}');sys.exit(0)\n"
            "if a[:2]==['network','inspect']:print('true');sys.exit(0)\n"
            "if a[:2]==['network','create']:print('fresh-network');sys.exit(0)\n"
            "if a[:2] in [['network','connect'],['network','disconnect'],['network','rm']]:sys.exit(0)\n"
            "if a[0]=='run':sys.exit(int(os.environ.get('FAKE_RUN_STATUS','0')))\n"
            "sys.exit(99)\n",
            encoding="utf-8",
        )
        self.fake.chmod(0o700)
        self.env = {
            **os.environ,
            "PATH": str(self.root) + os.pathsep + os.environ["PATH"],
            "CI": "true", "GITHUB_ACTIONS": "true", "GITHUB_RUN_ID": "1234",
            "GITHUB_RUN_ATTEMPT": "2", "GITHUB_SHA": SHA,
            "FAKE_DOCKER_LOG": str(self.log), "FAKE_RUN_STATUS": "0",
        }
        self.config(APP, ROOT)

    def config(self, app, root):
        (self.root / ".env").write_text(
            "\n".join((f"VENUE_IMAGE_TAG={SHA}", "VENUE_DB_NAME=usd_venue",
                       "VENUE_DB_USER=usd_venue", "VENUE_DB_ROOT_USER=usd_venue_root",
                       f"VENUE_DB_PASSWORD={app}", f"VENUE_DB_ROOT_PASSWORD={root}")) + "\n",
            encoding="utf-8",
        )

    def run_mode(self, mode, **edits):
        return subprocess.run(
            ["bash", str(self.wrapper), mode], env={**self.env, **edits},
            capture_output=True, text=True, timeout=10,
        )

    def test_app_and_central_use_private_ephemeral_network_and_no_live_compose_mode(self):
        for mode, user, password, database in [
            ("app", "usd_venue", APP, "usd_venue"),
            ("central", "usd_venue_root", ROOT, "usd_venue_ci"),
        ]:
            with self.subTest(mode=mode):
                self.log.unlink(missing_ok=True)
                result = self.run_mode(mode)
                self.assertEqual(result.returncode, 0, result.stderr)
                lines = self.log.read_text().splitlines()
                self.assertIn(f"network create --driver bridge --internal usd-venue-ci-migrate-1234-2-{mode}", lines)
                self.assertIn(f"network connect --alias usd-venue-ci-db-1234-2 usd-venue-ci-migrate-1234-2-{mode} {DB}", lines)
                cmd = next(x for x in lines if x.startswith("run "))
                self.assertIn(f"DATABASE_URL=postgresql://{user}:{password}@usd-venue-ci-db-1234-2:5432/{database}?schema=public", cmd)
                self.assertIn("-e CI -e GITHUB_ACTIONS -e USD_CI_DISPOSABLE_MIGRATION=1", cmd)
                self.assertNotIn("USD_VENUE_LAN_MODE", cmd)
                self.assertNotIn("@db:", cmd)
                self.assertEqual(lines[-2:], [
                    f"network disconnect usd-venue-ci-migrate-1234-2-{mode} {DB}",
                    f"network rm usd-venue-ci-migrate-1234-2-{mode}",
                ])

    def test_wrong_boundary_refuses_before_docker(self):
        self.assertNotEqual(self.run_mode("app", CI="false").returncode, 0)
        self.assertFalse(self.log.exists())
        self.config("non-synthetic-password-not-authorized", ROOT)
        self.assertNotEqual(self.run_mode("app").returncode, 0)
        self.assertFalse(self.log.exists())

    def test_failed_migration_cleans_network_and_preserves_failure(self):
        result = self.run_mode("central", FAKE_RUN_STATUS="17")
        self.assertEqual(result.returncode, 17)
        lines = self.log.read_text().splitlines()
        self.assertEqual(lines[-2:], [
            f"network disconnect usd-venue-ci-migrate-1234-2-central {DB}",
            "network rm usd-venue-ci-migrate-1234-2-central",
        ])


if __name__ == "__main__":
    unittest.main()
