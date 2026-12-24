"""Build-only voice downloads, no network or asset installation."""
import hashlib
import http.client
import importlib.util
import io
from pathlib import Path
import socket
import ssl
import unittest
from unittest.mock import patch
import urllib.error

spec = importlib.util.spec_from_file_location('assets', Path(__file__).with_name('install-assets.py'))
assets = importlib.util.module_from_spec(spec)
spec.loader.exec_module(assets)

SOURCE = 'https://example.invalid/voice'
MIRROR = 'https://mirror.invalid/voice'
DIGEST = hashlib.sha256(b'voice').hexdigest()


def response(data=b'voice', length=5):
    body = io.BytesIO(data)
    body.headers = {'Content-Length': str(length)}
    return body


class AssetDownloadTests(unittest.TestCase):
    def download(self, events, sources=(SOURCE,)):
        with patch('urllib.request.urlopen', side_effect=events) as self.fetch, \
                patch('time.sleep') as self.sleep:
            return assets.verified_download(sources, DIGEST, 5)

    def test_partial_body_and_dns_recover(self):
        temporary = urllib.error.URLError(socket.gaierror(socket.EAI_AGAIN, 'DNS'))
        self.assertEqual(self.download([response(b'vo'), temporary, response()]), b'voice')
        self.assertEqual(self.sleep.call_count, 2)
        self.assertTrue(all(call.kwargs['timeout'] > 90 for call in self.fetch.call_args_list))

    def test_bounded_retries(self):
        errors = [TimeoutError(), http.client.IncompleteRead(b''), ConnectionResetError()]
        with self.assertRaises(RuntimeError):
            self.download(errors)
        self.assertEqual(self.fetch.call_count, 3)
        self.assertEqual(self.sleep.call_count, 2)

    def test_busy_source_tries_verified_mirror_first(self):
        busy = urllib.error.HTTPError(SOURCE, 503, 'busy', {}, None)
        self.assertEqual(self.download([busy, response()], (SOURCE, MIRROR)), b'voice')
        self.assertEqual([call.args[0] for call in self.fetch.call_args_list], [SOURCE, MIRROR])
        self.sleep.assert_not_called()

    def test_refuse_permanent_failures_without_retry(self):
        for event in (response(b'wrong'), response(b'voice!', 6),
                      urllib.error.HTTPError(SOURCE, 403, 'denied', {}, None),
                      urllib.error.URLError(ssl.SSLCertVerificationError())):
            with self.subTest(event=event), self.assertRaises(RuntimeError):
                self.download([event])
            self.assertEqual(self.fetch.call_count, 1)
            self.sleep.assert_not_called()

    def test_same_digest_required_on_both_sources(self):
        with self.assertRaises(RuntimeError):
            self.download([response(b'wrong'), response(b'other')], (SOURCE, MIRROR))
        self.assertEqual(self.fetch.call_count, 2)
        self.sleep.assert_not_called()


if __name__ == '__main__':
    unittest.main()
