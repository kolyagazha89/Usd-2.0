import unittest
from session_probe import valid_refresh_scope

COOKIE = ('#HttpOnly_usd-staging.invalid\tFALSE\t/__staging_api/auth\tTRUE\t0'
          '\tusd_candidate_refresh\tfixture-refresh-token')


class SessionScopeTest(unittest.TestCase):
    def test_scoped_http_only_cookie(self):
        self.assertTrue(valid_refresh_scope('# Netscape HTTP Cookie File\n\n' + COOKIE))

    def test_rejects_misconfigured_scope(self):
        variants = [
            COOKIE.replace('#HttpOnly_', ''),
            COOKIE.replace('usd-staging.invalid', '.usd-staging.invalid'),
            COOKIE.replace('\tFALSE', '\tTRUE'),
            COOKIE.replace('/__staging_api/auth', '/auth'),
            COOKIE.replace('\tTRUE', '\tFALSE'),
            COOKIE.replace('usd_candidate_refresh', 'usd_refresh_token'),
            COOKIE.replace('fixture-refresh-token', ''),
            COOKIE + '\n' + COOKIE,
        ]
        for jar in variants:
            with self.subTest(jar=jar):
                self.assertFalse(valid_refresh_scope(jar))
