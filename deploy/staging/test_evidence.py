import unittest
from evidence import build_evidence

SHA = 'a' * 40
TREE = 'b' * 40


class EvidenceTests(unittest.TestCase):
    def test_artifact_describes_only_observed_synthetic_scope(self):
        item = build_evidence('api-browser', SHA, TREE, '730', '49003123456', '2')
        self.assertEqual(item['source'], {'head_sha': SHA, 'tree_sha': TREE, 'pull_request': 730})
        self.assertEqual(item['run'], {'id': 49003123456, 'attempt': 2})
        self.assertEqual(item['environment'], 'synthetic-ci')
        self.assertEqual(item['authorizes_production'], False)
        self.assertIn('synthetic-competition-journey', item['checks'])
        self.assertIn('real-browser-inspection-readback', item['checks'])
        self.assertIn('real-browser-class-readback', item['checks'])
        self.assertIn('real-browser-measurement-readback', item['checks'])
        self.assertIn('real-browser-intake-readback', item['checks'])
        self.assertIn('chromium-390-1440', item['checks'])
        self.assertNotIn('deployed', item['checks'])
        self.assertNotIn('synthetic-competition-journey',
                         build_evidence('frontend', SHA, TREE, '730', '1', '1')['checks'])

    def test_rejects_malformed_or_ambiguous_evidence(self):
        for args in (
            ('production', SHA, TREE, '730', '9', '1'),
            ('frontend', 'main', TREE, '730', '9', '1'),
            ('frontend', SHA, 'deadbeef', '730', '9', '1'),
            ('frontend', SHA, TREE, '0', '9', '1'),
            ('frontend', SHA, TREE, '730', '09', '1'),
            ('frontend', SHA, TREE, '730', '9', '1\nEXTRA'),
        ):
            with self.subTest(args=args), self.assertRaises(ValueError):
                build_evidence(*args)
