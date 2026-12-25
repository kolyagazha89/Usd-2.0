"""Run the actual release gate with isolated immutable-image and probe fixtures."""
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

SOURCE = Path(__file__).with_name("release-approved.sh").read_text()
GATE = SOURCE[SOURCE.index("assert_final_writer_floor() {"):SOURCE.index("\nassert_final_writer_floor ||")]
DOCKER = """#!/usr/bin/env python3
import json, os, sys
args=sys.argv[1:]
if args[:2]==['image','inspect'] and args[-1] in ('oldid','newid'):
    print(os.environ[args[-1]]); sys.exit(0)
if args[:1]==['exec'] and args[1:5]==['-i','apiid','node','--input-type=commonjs']:
    source=sys.stdin.read()
    assert 'pg_catalog.pg_attribute' in source and 'protectedBassRaceClassIdsV2' in source
    if os.environ['state']=='ERROR': sys.exit(2)
    print(os.environ['state']); sys.exit(0)
if args[:1]==['compose'] and args[-3:]==['config','--format','json']:
    assert os.environ.get('USD_IMAGE_TAG')=='newtag'
    if os.environ['candidate']=='ERROR': sys.exit(2)
    print(json.dumps({'services':{'api':{'environment':{'USD_BASSRACE_FINAL_STRICT_PROGRAMME_WRITER':os.environ['candidate']}}}})); sys.exit(0)
sys.exit(2)
"""
class SportWriterFloor(unittest.TestCase):
    def gate(self, old, new, state, candidate="false"):
        with tempfile.TemporaryDirectory() as temp:
            fake = Path(temp, "docker")
            fake.write_text(DOCKER)
            fake.chmod(0o700)
            env=dict(os.environ,PATH=temp+os.pathsep+os.environ["PATH"],oldid=old,newid=new,state=state,candidate=candidate)
            return subprocess.run(['bash','-c','set -euo pipefail\n'+GATE+
                '\nold_api_id=oldid; new_api_id=newid; api_id=apiid; PROJECT=test; DEPLOY_DIR=/tmp; NEW_TAG=newtag; compose_args=(); assert_final_writer_floor'],
                env=env,capture_output=True).returncode
    def test_legacy_and_reader_only_first_cutover(self):
        for old,new in (('legacy','legacy'),('legacy','2'),('2','legacy')):
            with self.subTest(old=old,new=new): self.assertEqual(self.gate(old,new,'clear'),0)
    def test_no_incompatible_writer_or_rollback_after_live_or_withdrawn_snapshot(self):
        for old,new in (('legacy','legacy'),('legacy','2'),('2','legacy')):
            with self.subTest(old=old,new=new): self.assertNotEqual(self.gate(old,new,'protected'),0)
        self.assertEqual(self.gate('2','2','protected','true'),0)
    def test_bootstrap_disallows_writing_during_the_rollback_window(self):
        for old,new in (('legacy','legacy'),('legacy','2'),('2','legacy')):
            for candidate in ('true','TRUE','ERROR',''):
                with self.subTest(old=old,new=new,candidate=candidate): self.assertNotEqual(self.gate(old,new,'clear',candidate),0)
    def test_absence_of_proof_never_authorises_legacy(self):
        for state in ('ERROR','','maybe','clear\nprotected'):
            with self.subTest(state=state): self.assertNotEqual(self.gate('2','legacy',state),0)
        self.assertNotEqual(self.gate('3','2','clear'),0)
        self.assertNotEqual(self.gate('legacy','unknown','clear'),0)

if __name__ == "__main__":
    unittest.main()
