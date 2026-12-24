"""Verify the resolved Compose graph before starting the private candidate lab."""
import argparse
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[2]
FRONTEND_ORIGIN = 'https://usd-staging.invalid'
API_ORIGIN = FRONTEND_ORIGIN + '/__staging_api'
PROBE_IMAGE = 'curlimages/curl:8.12.1'
LOGGING = {'driver': 'json-file', 'options': {'max-size': '5m', 'max-file': '2'}}
BOUNDS = {'cpus': 0.5, 'pids_limit': 64, 'security_opt': ['no-new-privileges:true'], 'logging': LOGGING}
MEMORY = {'frontend': 128, 'gateway': 96, 'probe': 64}


def require(condition, label):
    if not condition:
        raise ValueError(f'Candidate isolation check failed: {label}')


def validate(config, sha):
    require(isinstance(sha, str) and re.fullmatch(r'[a-f0-9]{40}', sha), 'exact revision')
    require(isinstance(config, dict) and set(config) - {'x-bounds'} == {'name', 'services', 'networks'}
            and config.get('x-bounds', BOUNDS) == BOUNDS,
            'project shape (no imported mounts, secrets, or overrides)')
    require(config.get('name') == 'usd-staging', 'project name')
    services = config.get('services', {})
    require(isinstance(services, dict) and set(services) == {'frontend', 'gateway', 'probe'},
            'service allowlist')
    networks = config.get('networks', {})
    require(isinstance(networks, dict) and set(networks) == {'private'}, 'network allowlist')
    private = networks['private']
    require(isinstance(private, dict)
            and {key: value for key, value in private.items() if key != 'ipam'}
            == {'name': 'usd-staging_private', 'internal': True, 'driver': 'bridge'}
            and private.get('ipam', {}) == {}, 'dedicated internal bridge')
    approved = {
        'frontend': ('build',),
        'gateway': ('volumes', 'depends_on'),
        'probe': ('profiles',),
    }
    for name, service in services.items():
        require(isinstance(service, dict)
                and set(service) <= {'image', 'networks', 'mem_limit', 'pids_limit', 'cpus',
                                     'logging', 'security_opt', 'command', 'entrypoint', *approved[name]},
                f'{name} service options')
        require(service.get('networks') == {'private': None}, f'{name} network attachment')
        require(all(service.get(key) == value for key, value in BOUNDS.items()) and
                service.get('mem_limit') == str(MEMORY[name] * 2**20), f'{name} limits')
        require(service.get('command') is None and service.get('entrypoint') is None,
                f'{name} image entrypoint')

    frontend = services['frontend']
    require(frontend.get('image') == f'usd-staging-frontend:{sha}', 'local image namespace')
    build = frontend.get('build', {})
    require(isinstance(build, dict) and set(build) == {'args', 'context', 'dockerfile'},
            'frontend build options')
    require(build.get('context') == str(ROOT/'frontend')
            and build.get('dockerfile') == 'Dockerfile', 'frontend build source')
    require(build.get('args') == {'USD_RELEASE_SHA': sha, 'VITE_API_URL': API_ORIGIN,
                                 'VITE_PUBLIC_SITE_ORIGIN': FRONTEND_ORIGIN}, 'candidate origins and revision')
    gateway = services['gateway']
    require(gateway.get('image') == 'nginx:1.27-alpine', 'gateway image')
    variants = [[{'type': 'bind', 'source': str(ROOT/'deploy/staging/gateway.conf'),
                  'target': '/etc/nginx/conf.d/default.conf', 'read_only': True, 'bind': bind}]
                for bind in ({}, {'create_host_path': False})]
    require(gateway.get('volumes') in variants, 'gateway read-only config mount')
    require(gateway.get('depends_on') == {'frontend': {
        'condition': 'service_started', 'required': True}}, 'gateway startup dependency')
    probe = services['probe']
    require(probe.get('image') == PROBE_IMAGE and probe.get('profiles') == ['probe'],
            'probe configuration')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('revision')
    args = parser.parse_args()
    try:
        validate(json.load(sys.stdin), args.revision)
    except (ValueError, TypeError, KeyError) as error:
        # An invalid JSON exception can include untrusted input. Never log the config.
        print(str(error) if str(error).startswith('Candidate isolation check failed:') else
              'Candidate isolation check failed: unreadable Compose model', file=sys.stderr)
        return 1
    print('USD candidate graph: isolated and scoped to exact SHA')
    return 0


if __name__ == '__main__':
    sys.exit(main())
