"""Describe successful synthetic CI checks; never an approval or deploy input."""
import argparse
import json
import re

CHECKS = {
    'frontend': (
        'exact-image-revision', 'internal-network-and-no-published-ports',
        'candidate-static-metadata-and-configured-api', 'blocked-real-api-in-fixture-lab',
    ),
    'api-browser': (
        'exact-image-revisions', 'isolated-pg18-migrations', 'private-rustfs-owner-roundtrip',
        'internal-https-session-refresh-and-revocation', 'chromium-390-1440',
        'synthetic-competition-journey', 'public-results-privacy', 'real-browser-inspection-readback', 'real-browser-class-readback', 'real-browser-measurement-readback', 'real-browser-intake-readback',
    ),
}


def positive_integer(raw):
    if not re.fullmatch(r'[1-9][0-9]{0,18}', raw):
        raise ValueError('invalid GitHub numeric run metadata')
    return int(raw)


def build_evidence(suite, head, tree, pr, run, attempt):
    if suite not in CHECKS:
        raise ValueError('unsupported synthetic suite')
    if not all(re.fullmatch(r'[a-f0-9]{40}', value) for value in (head, tree)):
        raise ValueError('expected full source and tree SHA')
    return {
        'schema_version': 1,
        'environment': 'synthetic-ci',
        'origin': 'https://usd-staging.invalid',
        'source': {'head_sha': head, 'tree_sha': tree, 'pull_request': positive_integer(pr)},
        'run': {'id': positive_integer(run), 'attempt': positive_integer(attempt)},
        'suite': suite,
        'checks': list(CHECKS[suite]),
        'authorizes_production': False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('suite', 'head', 'tree', 'pr', 'run', 'attempt'):
        parser.add_argument(name)
    args = parser.parse_args()
    try:
        evidence = build_evidence(**vars(args))
    except ValueError as error:
        parser.error(str(error))
    print(json.dumps(evidence, indent=2, sort_keys=True))


if __name__ == '__main__':
    main()
