"""Check exactly one host-only, HttpOnly HTTPS candidate refresh cookie."""
import sys
from pathlib import Path


def valid_refresh_scope(jar):
    prefix = '#HttpOnly_'
    rows = [line.split('\t') for line in jar.splitlines()
            if line and (not line.startswith('#') or line.startswith(prefix))]
    refresh = [row for row in rows if len(row) == 7 and row[5] == 'usd_candidate_refresh']
    if len(refresh) != 1:
        return False
    domain, subdomains, path, secure, _, _, token = refresh[0]
    return (domain, subdomains, path, secure) == (
        prefix + 'usd-staging.invalid', 'FALSE', '/__staging_api/auth', 'TRUE'
    ) and bool(token)


if __name__ == '__main__':
    if not valid_refresh_scope(Path(sys.argv[1]).read_text()):
        sys.exit('Candidate browser session did not receive a host-only secure refresh cookie')
