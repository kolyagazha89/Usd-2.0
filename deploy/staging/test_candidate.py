import json
import unittest
from copy import deepcopy

from candidate import API_ORIGIN, FRONTEND_ORIGIN, PROBE_IMAGE, ROOT, BOUNDS, MEMORY, validate


class CandidateTests(unittest.TestCase):
    def setUp(self):
        sha = 'a' * 40
        self.sha = sha
        self.config = {
            'name': 'usd-staging',
            'services': {
                'frontend': {
                    'image': f'usd-staging-frontend:{sha}',
                    'build': {'context': str(ROOT/'frontend'), 'dockerfile': 'Dockerfile', 'args': {'USD_RELEASE_SHA': sha, 'VITE_API_URL': API_ORIGIN,
                                       'VITE_PUBLIC_SITE_ORIGIN': FRONTEND_ORIGIN}},
                    'networks': {'private': None},
                },
                'gateway': {'image': 'nginx:1.27-alpine', 'networks': {'private': None},
                            'depends_on': {'frontend': {'condition': 'service_started', 'required': True}},
                            'volumes': [{'type': 'bind', 'source': str(ROOT/'deploy/staging/gateway.conf'),
                                        'target': '/etc/nginx/conf.d/default.conf', 'read_only': True,
                                        'bind': {}}]},
                'probe': {'image': PROBE_IMAGE, 'networks': {'private': None}, 'profiles': ['probe']},
            },
            'networks': {'private': {'name': 'usd-staging_private', 'internal': True, 'driver': 'bridge'}},
        }

        for name, service in self.config['services'].items():
            service.update(deepcopy(BOUNDS), mem_limit=str(MEMORY[name] * 2**20))

    def test_isolated_config(self):
        validate(self.config, self.sha)

    def test_rejects_bad_revision(self):
        for sha in ('main', 'a' * 39, 'A' * 40, 'b' * 40):
            with self.subTest(sha=sha), self.assertRaises(ValueError):
                validate(self.config, sha)

    def test_rejects_service_escape_hatches(self):
        for key, value in {
            'ports': ['80:80'], 'network_mode': 'host', 'privileged': True,
            'pid': 'host', 'devices': ['/dev/kvm'], 'env_file': ['../home-pc/.env'],
            'environment': {'JWT_SECRET': 'dummy'}, 'extra_hosts': ['host:host-gateway'],
            'cap_add': ['NET_ADMIN'], 'secrets': ['production'],
        }.items():
            with self.subTest(key=key):
                for name in self.config['services']:
                    config = deepcopy(self.config)
                    config['services'][name][key] = value
                    with self.assertRaises(ValueError):
                        validate(config, self.sha)

    def test_rejects_non_staging_origin_or_build_network(self):
        for field in ('VITE_API_URL', 'VITE_PUBLIC_SITE_ORIGIN'):
            config = deepcopy(self.config)
            config['services']['frontend']['build']['args'][field] = 'https://usd-russia.ru'
            with self.subTest(field=field), self.assertRaises(ValueError):
                validate(config, self.sha)
        self.config['services']['frontend']['build']['network'] = 'host'
        with self.assertRaises(ValueError):
            validate(self.config, self.sha)

    def test_rejects_prod_project_other_network_external_and_extra_service(self):
        changes = (
            lambda c: c.update(name='usd-home'),
            lambda c: c['networks']['private'].update(internal=False),
            lambda c: c['networks']['private'].update(external=True),
            lambda c: c['networks']['private'].update(name='usd-home_usd-internal'),
            lambda c: c['services']['gateway']['networks'].update(prod=None),
            lambda c: c['services'].update(db={}),
        )
        for change in changes:
            config = deepcopy(self.config)
            change(config)
            with self.assertRaises(ValueError):
                validate(config, self.sha)

    def test_blocks_socket_surprise_mount_and_host_files(self):
        for source in ('/var/run/docker.sock', '/home/usd/release/.env', '../home-pc'):
            config = deepcopy(self.config)
            config['services']['gateway']['volumes'] = [dict(type='bind', source=source,
                target='/etc/nginx/conf.d/default.conf', read_only=True,
                bind={'create_host_path': False})]
            with self.subTest(source=source), self.assertRaises(ValueError):
                validate(config, self.sha)

    def test_refuses_missing_or_raised_limits_and_extra_entrypoint(self):
        for key, value in [('mem_limit', '9999'), ('pids_limit', 512), ('cpus', 12),
                           ('security_opt', []), ('entrypoint', ['sh']), ('command', ['sh'])]:
            config = deepcopy(self.config)
            config['services']['frontend'][key] = value
            with self.subTest(key=key), self.assertRaises(ValueError):
                validate(config, self.sha)

    def test_input_rejection_never_leaks_value(self):
        self.config['services']['frontend']['environment'] = {'SECRET': 'hidden-marker'}
        with self.assertRaises(ValueError) as error:
            validate(self.config, self.sha)
        self.assertNotIn('hidden-marker', str(error.exception))


if __name__ == '__main__':
    unittest.main()
