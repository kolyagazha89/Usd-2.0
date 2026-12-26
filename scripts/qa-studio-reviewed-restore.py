#!/usr/bin/env python3
"""One exact Studio upgrade rehearsal. Never installs helpers or authorizes deploy.

Only an explicitly supplied, checksum-verified private PostgreSQL dump and a
fresh local, unpublished Docker laboratory are accepted. Run on a separate
review host after reviewing the already signed images; no live DB URL, Docker
context, arbitrary migration path, or production approvals are accepted.
"""
import argparse
import contextlib
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import selectors
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import time

OLD = '3a920f8b85b9fc7368bdfc96a31d57e5484f7b69'
NEW = '5740d7f3c77e2c452fab562262b6d082b496f36a'
API = 'ghcr.io/kolyagazha89/usd-2.0-api@sha256:8dac7207df68bf526b0357d61ae033b9b6680d1061bfb416046b98f1663e983e'
MIGRATION = '20261225200000_studio_catalog_projection'
MIGRATION_SHA = 'ff8adf619ec5bf8f1ec4e570744cf31778c07cf94f4cf64c6c62985e2a68d245'
OLD_MANIFEST = '1a49ce2650e932691ecf029a42c5eb05c8f82333e6c5885cce933e485699f036'
NEW_MANIFEST = '73472c49349e739f1ec6f00aeda866c99d850aa7f3116401c0bfbea2e4b1d489'
NEW_SCHEMA = '54f97521891e2668bf149c3bd7514b5a3b5830decd7568044b4628755ba1998c'
NEW_CONFIG = '0b1f514d44e776296ba4a1d1fdb02752656486ff335497652f40f49e66392f8f'
MIGRATION_LOCK = '99836963713b4f5b269ad49af0ed3d7b0b2e336115c2f92dc9ac683d139d0900'
HEX = re.compile(r'[a-f0-9]{64}')
NAME = re.compile(r'[A-Za-z0-9_]{1,63}')
MIGRATION_NAME = re.compile(r'[0-9]{14}_[A-Za-z0-9_-]+')
CHECK_IMAGE = r'''
const fs=require('node:fs'),crypto=require('node:crypto'),p='/app/prisma';
const sum=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const migrations={};
for(const entry of fs.readdirSync(p+'/migrations',{withFileTypes:true})){
 if(entry.isDirectory()) migrations[entry.name]=sum(p+'/migrations/'+entry.name+'/migration.sql');
 else if(entry.name!=='migration_lock.toml') throw Error('unexpected migration entry');
}
console.log(JSON.stringify({migrations,schema:sum(p+'/schema.prisma'),
 config:sum('/app/prisma7.config.ts'),lock:sum(p+'/migrations/migration_lock.toml')}));
'''
HISTORY_SQL = '''SELECT coalesce(json_agg(json_build_object('name',migration_name,
 'sha256',checksum,'finished',finished_at IS NOT NULL,'rolled_back',rolled_back_at IS NOT NULL)), '[]')
 FROM "_prisma_migrations"'''
TABLES_SQL = '''SELECT coalesce(json_agg(tablename ORDER BY tablename COLLATE "C"), '[]')
 FROM pg_tables WHERE schemaname='public' AND tablename<>'_prisma_migrations';'''
PROJECTION_SQL = '''WITH expected AS (SELECT * FROM public.usd_studio_catalog_rows(
 COALESCE((SELECT partners FROM public."SiteSettings" WHERE id='default'),'[]'::jsonb))),
 diff AS ((SELECT * FROM expected EXCEPT ALL SELECT * FROM public."StudioCatalogEntry")
 UNION ALL (SELECT * FROM public."StudioCatalogEntry" EXCEPT ALL SELECT * FROM expected))
 SELECT NOT EXISTS(SELECT 1 FROM diff) AND EXISTS(
 SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
 WHERE t.tgrelid='public."SiteSettings"'::regclass AND t.tgname='SiteSettings_refresh_studio_catalog'
 AND NOT t.tgisinternal AND t.tgtype=29 AND t.tgenabled IN ('O','A')
 AND p.pronamespace='public'::regnamespace AND p.proname='usd_refresh_studio_catalog');'''


class Refused(ValueError):
    """Fixed, non-sensitive failure reason; no row values or tool diagnostics."""


def require(condition, reason):
    if not condition:
        raise Refused(reason)


def manifest_digest(entries):
    require(isinstance(entries, dict) and all(isinstance(k, str) and MIGRATION_NAME.fullmatch(k) and
            isinstance(v, str) and HEX.fullmatch(v) for k, v in entries.items()), 'Invalid migration manifest')
    return hashlib.sha256(json.dumps(entries, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def verify_image_manifest(payload):
    require(isinstance(payload, dict) and set(payload) == {'migrations', 'schema', 'config', 'lock'}, 'Invalid image manifest')
    entries = payload['migrations']
    require(manifest_digest(entries) == NEW_MANIFEST and len(entries) == 119 and
            entries.get(MIGRATION) == MIGRATION_SHA, 'Candidate migration bytes differ from reviewed source')
    require((payload['schema'], payload['config'], payload['lock']) == (NEW_SCHEMA, NEW_CONFIG, MIGRATION_LOCK),
            'Candidate Prisma schema/config/lock differ from reviewed source')
    old = {k: v for k, v in entries.items() if k != MIGRATION}
    require(len(old) == 118 and manifest_digest(old) == OLD_MANIFEST, 'Unexpected predecessor migration bytes')
    return old, entries


def verify_history(rows, expected):
    require(isinstance(rows, list) and len(rows) == len(expected), 'Unexpected migration history count')
    seen = {}
    for row in rows:
        require(isinstance(row, dict) and set(row) == {'name', 'sha256', 'finished', 'rolled_back'} and
                isinstance(row['name'], str) and row['name'] not in seen and row['finished'] is True and
                row['rolled_back'] is False, 'Unfinished, duplicate, or rolled-back migration history')
        seen[row['name']] = row['sha256']
    require(seen == expected, 'Migration history checksum or name mismatch')


def verify_relation_names(rows):
    require(isinstance(rows, list) and rows and
            all(isinstance(name, str) and NAME.fullmatch(name) for name in rows) and len(set(rows)) == len(rows), 'Invalid application relation inventory')
    require('SiteSettings' in rows, 'Missing canonical settings relation')
    return sorted(rows)


def digest_archive(file):
    file.seek(0)
    checksum = hashlib.sha256()
    while chunk := file.read(1024 * 1024):
        checksum.update(chunk)
    file.seek(0)
    return checksum.hexdigest()


@contextlib.contextmanager
def verified_archive(path, checksum):
    require(HEX.fullmatch(checksum), 'Expected independent SHA-256 of archive')
    # Keep one private descriptor open across hashing and restore; rehash after
    # use as well. A caller must supply a verified and stable private archive.
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as file:
        info = os.fstat(file.fileno())
        require(stat.S_ISREG(info.st_mode) and info.st_size > 0 and info.st_uid == os.geteuid() and
                not info.st_mode & 0o077, 'Archive must be a nonempty caller-owned private regular file')
        require(digest_archive(file) == checksum, 'Archive SHA-256 mismatch')
        yield file
        require(digest_archive(file) == checksum, 'Archive changed during rehearsal')


class DockerLab:
    # Published exact rehearsal profiles share the isolated laboratory only.
    # These are reviewed source constants, never operator CLI overrides.
    candidate_api = API
    candidate_revision = NEW
    verify_candidate_manifest = staticmethod(verify_image_manifest)

    def __init__(self, config, postgres):
        self.token = secrets.token_hex(16)
        self.label = 'usd.studio.restore=' + self.token
        self.network = 'usd-studio-lab-' + self.token
        self.db = self.network + '-db'
        self.volume = self.network + '-data'
        self.reader = self.network + '-reader'
        self.migrator = self.network + '-migrator'
        self.password = secrets.token_hex(24)
        self.url = f'postgresql://usd:{self.password}@{self.db}:5432/usd?schema=public'
        # Explicit local socket and empty CLI config. No inherited remote host,
        # context, token, DOCKER_CONFIG or project production environment.
        binary = shutil.which('docker')
        require(binary is not None, 'Local Docker unavailable')
        self.base = [binary, '--host', 'unix:///var/run/docker.sock', '--config', config]
        self.env = {'PATH': '/usr/bin:/bin:/usr/local/bin', 'HOME': config, 'LANG': 'C'}
        self.postgres_ref = postgres
        self.api_id = None
        self.started = False

    def run(self, args, *, archive=None, timeout=60, capture=False, description='Docker lab operation'):
        result = subprocess.run(self.base + args, env=self.env,
                                stdin=archive if archive is not None else subprocess.DEVNULL,
                                stdout=subprocess.PIPE if capture else subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL, timeout=timeout, check=False)
        require(result.returncode == 0, description + ' failed')
        return result.stdout.decode('utf-8').strip() if capture else None

    def inspect_image(self, reference, revision=None):
        data = json.loads(self.run(['image', 'inspect', reference], capture=True, description='Local immutable image inspection'))
        require(isinstance(data, list) and len(data) == 1 and isinstance(data[0], dict), 'Invalid local image identity')
        obj = data[0]; identity = obj.get('Id', '')
        require(isinstance(identity, str) and re.fullmatch('sha256:[a-f0-9]{64}', identity), 'Invalid local image ID')
        refs = obj.get('RepoDigests') or []
        allowed_refs = {reference}
        if reference.startswith('postgres@'):
            allowed_refs.add('docker.io/library/' + reference)
        require(any(ref in allowed_refs for ref in refs), 'Expected immutable local image digest absent')
        if revision is not None:
            require((obj.get('Config') or {}).get('Labels', {}).get('org.opencontainers.image.revision') == revision,
                    'Local image revision mismatch')
        return identity

    def require_fresh_names(self):
        # docker volume create is idempotent and can otherwise silently reuse
        # an existing name. Do not rely only on randomness here.
        inventories = [(['ps', '-a', '--format', '{{.Names}}'], {self.db, self.reader, self.migrator}),
                       (['volume', 'ls', '--format', '{{.Name}}'], {self.volume}),
                       (['network', 'ls', '--format', '{{.Name}}'], {self.network})]
        for args, names in inventories:
            existing = self.run(args, capture=True, description='Disposable name collision check').splitlines()
            require(not (names & set(existing)), 'Disposable Docker resource name already exists')

    def require_created_isolated(self):
        key, value = self.label.split('=', 1)
        net = json.loads(self.run(['network', 'inspect', self.network], capture=True, description='Internal network inspection'))
        require(isinstance(net, list) and len(net) == 1 and net[0].get('Name') == self.network and
                net[0].get('Internal') is True and not net[0].get('Containers') and
                (net[0].get('Labels') or {}).get(key) == value, 'Disposable network is not fresh/internal')
        volume = json.loads(self.run(['volume', 'inspect', self.volume], capture=True, description='Disposable volume inspection'))
        require(isinstance(volume, list) and len(volume) == 1 and volume[0].get('Name') == self.volume and
                volume[0].get('Driver') == 'local' and not volume[0].get('Options') and
                (volume[0].get('Labels') or {}).get(key) == value, 'Disposable volume is not fresh/local')

    def require_restore_capacity(self, archive_size):
        root = self.run(['info', '--format', '{{.DockerRootDir}}'], capture=True, description='Local Docker storage inspection')
        require(os.path.isabs(root) and Path(root).is_dir(), 'Unknown local Docker storage location')
        available = next((line.split()[1] for line in Path('/proc/meminfo').read_text().splitlines()
                          if line.startswith('MemAvailable:')), '')
        require(available.isdecimal() and int(available) >= 1536 * 1024, 'Insufficient memory for isolated restore')
        require(shutil.disk_usage(root).free > archive_size * 6 + 2 * 1024**3, 'Insufficient disposable restore storage')

    def prepare(self):
        # Never pull or tag an image: operator separately verifies the known
        # published signature and obtains the official PostgreSQL 18 digest.
        self.run(['info', '--format', '{{.ServerVersion}}'], capture=True, description='Local Docker connection')
        pg_id = self.inspect_image(self.postgres_ref)
        self.api_id = self.inspect_image(self.candidate_api, self.candidate_revision)
        self.require_fresh_names()
        self.started = True
        # Hash all embedded Prisma bytes in a networkless, secretless container.
        raw = self.run(['run', '--pull', 'never', '--rm', '--name', self.reader, '--label', self.label,
                        '--network', 'none', '--memory', '512m', '--memory-swap', '512m',
                        '--entrypoint', 'node', self.api_id, '-e', CHECK_IMAGE], capture=True,
                       description='Candidate embedded migration verification')
        old, new = self.verify_candidate_manifest(json.loads(raw))
        self.run(['network', 'create', '--internal', '--label', self.label, self.network], description='Isolated network creation')
        self.run(['volume', 'create', '--driver', 'local', '--label', self.label, self.volume], description='Isolated volume creation')
        self.require_created_isolated()
        self.run(['run', '--pull', 'never', '-d', '--name', self.db, '--label', self.label,
                  '--network', self.network, '--network-alias', self.db, '--memory', '768m', '--memory-swap', '768m',
                  '--mount', f'type=volume,source={self.volume},target=/var/lib/postgresql',
                  '-e', 'POSTGRES_USER=usd', '-e', 'POSTGRES_DB=usd', '-e', 'POSTGRES_PASSWORD=' + self.password, pg_id],
                 description='Disposable PostgreSQL creation')
        for _ in range(60):
            try:
                self.run(['exec', self.db, 'pg_isready', '-h', '127.0.0.1', '-U', 'usd', '-d', 'usd'], timeout=5)
                break
            except Refused:
                time.sleep(2)
        else:
            raise Refused('Disposable PostgreSQL not ready')
        require(re.fullmatch(r'18[0-9]{4}', self.sql('SHOW server_version_num')), 'Disposable PostgreSQL must be version 18')
        return old, new

    def sql_args(self, statement):
        return ['exec', '-e', 'PGTZ=UTC', '-e', 'PGOPTIONS=-c statement_timeout=300000', self.db,
                'psql', '-h', '/var/run/postgresql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-U', 'usd', '-d', 'usd', '-c', statement]

    def sql(self, statement):
        return self.run(self.sql_args(statement), capture=True, timeout=330, description='Disposable PostgreSQL inspection')

    def restore(self, archive):
        self.run(['exec', '-i', self.db, 'pg_restore', '-h', '/var/run/postgresql', '--exit-on-error', '--no-owner', '--no-acl', '-U', 'usd', '-d', 'usd'],
                 archive=archive, timeout=1800, description='Isolated full archive restore')

    def history(self, expected):
        verify_history(json.loads(self.sql(HISTORY_SQL)), expected)

    def tables(self):
        return verify_relation_names(json.loads(self.sql(TABLES_SQL)))

    def hash_relation(self, name):
        require(NAME.fullmatch(name), 'Invalid relation identifier')
        relation = 'public."' + name + '"'
        filenode = self.sql(f"SELECT pg_relation_filenode('{relation}'::regclass)")
        require(filenode.isdecimal(), 'Invalid relation physical identity')
        # Stream sorted SHA-256 row fingerprints (not the rows), without a
        # string_agg of the complete table or dumping private data in logs.
        sql = f'''SELECT d FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') AS d
            FROM {relation} t) q ORDER BY d COLLATE "C"'''
        digest, count = hashlib.sha256(), 0
        with subprocess.Popen(self.base + self.sql_args(sql), env=self.env, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL) as proc:
            deadline = time.monotonic() + 330
            try:
                with selectors.DefaultSelector() as selector:
                    selector.register(proc.stdout, selectors.EVENT_READ)
                    carry = b''
                    while True:
                        require(time.monotonic() < deadline and selector.select(max(0, deadline - time.monotonic())), 'Relation snapshot timeout')
                        chunk = os.read(proc.stdout.fileno(), 65536)
                        if not chunk:
                            break
                        lines = (carry + chunk).split(b'\n')
                        carry = lines.pop()
                        require(len(carry) <= 64, 'Invalid relation fingerprint stream')
                        for line in lines:
                            require(re.fullmatch(rb'[a-f0-9]{64}', line), 'Invalid relation fingerprint stream')
                            digest.update(line + b'\n')
                            count += 1
                    require(not carry and proc.wait(timeout=max(1, deadline-time.monotonic())) == 0,
                            'Relation fingerprint query failed')
            finally:
                if proc.poll() is None:
                    proc.kill()
        return filenode, count, digest.hexdigest()

    def snapshot(self, names):
        return {name: self.hash_relation(name) for name in names}

    def migrate(self):
        # Exact local candidate ID verified above, one disposable target; no app
        # start, no production environment or network, no migrate resolve/reset.
        self.run(['run', '--pull', 'never', '--rm', '--name', self.migrator, '--label', self.label,
                  '--network', self.network, '--memory', '512m', '--memory-swap', '512m',
                  '-e', 'DATABASE_URL=' + self.url, '--entrypoint', '/app/node_modules/.bin/prisma',
                  self.api_id, 'migrate', 'deploy', '--config', '/app/prisma7.config.ts'], timeout=600,
                 description='Exact migration on disposable restore')

    def projection(self):
        require(self.sql(PROJECTION_SQL) == 't', 'Projection mismatch or missing/disabled trigger')

    def cleanup(self):
        with ignore_cleanup_signals():
            return self._cleanup()

    def _cleanup(self):
        if not self.started:
            return
        # Cleanup only resources labelled with this fresh random session, with
        # explicit expected names; never prune, never select other USD resources.
        resources = [('ps', ['-a'], 'container', {self.db, self.reader, self.migrator}),
                     ('volume', ['ls'], 'volume', {self.volume}), ('network', ['ls'], 'network', {self.network})]
        failures = []
        for command, args, kind, expected in resources:
            formatter = '{{.Names}}' if command == 'ps' else '{{.Name}}'
            listing = [command, *args, '--filter', 'label=' + self.label, '--format', formatter]
            try:
                names = set(self.run(listing, capture=True, description='Disposable resource enumeration').splitlines())
                require(names <= expected, 'Unexpected resource with rehearsal label')
                for name in names:
                    args = [kind, 'rm', *(['-f'] if kind == 'container' else []), name]
                    self.run(args, description='Disposable resource removal')
                require(not self.run(listing, capture=True), 'Disposable data or resources remain')
            except (Refused, OSError, subprocess.SubprocessError):
                failures.append(kind)
        require(not failures, 'Cleanup of disposable resources was not verified')


@contextlib.contextmanager
def ignore_cleanup_signals():
    previous = {sig: signal.signal(sig, signal.SIG_IGN) for sig in (signal.SIGINT, signal.SIGTERM)}
    try:
        yield
    finally:
        for sig, handler in previous.items():
            signal.signal(sig, handler)


def exercise(lab, archive):
    try:
        old, new = lab.prepare()
        lab.restore(archive)
        lab.history(old)
        names = lab.tables()
        require('StudioCatalogEntry' not in names, 'Restore is not the exact predecessor schema')
        before = lab.snapshot(names)
        lab.migrate()
        lab.history(new)
        require(set(lab.tables()) == set(names) | {'StudioCatalogEntry'}, 'Unexpected application relation change')
        require(lab.snapshot(names) == before, 'Existing canonical rows, counts or physical relations changed')
        lab.projection()
        return len(names)
    finally:
        lab.cleanup()


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--archive', required=True, type=Path)
    parser.add_argument('--archive-sha256', required=True)
    parser.add_argument('--postgres-image', required=True, help='Previously verified local postgres@sha256:<digest>')
    args = parser.parse_args(argv)
    require(re.fullmatch(r'postgres@sha256:[a-f0-9]{64}', args.postgres_image), 'Expected official immutable PostgreSQL image reference')
    # Signal handlers allow bounded cleanup rather than leaving restored data
    # behind on interruption; SIGKILL/power failure still require local review.
    def interrupted(*_):
        raise InterruptedError('Rehearsal interrupted')
    for sig in (signal.SIGINT, signal.SIGTERM):
        signal.signal(sig, interrupted)
    with verified_archive(args.archive, args.archive_sha256) as archive:
        with tempfile.TemporaryDirectory(prefix='usd-studio-lab-cli-') as config:
            lab = DockerLab(config, args.postgres_image)
            lab.require_restore_capacity(os.fstat(archive.fileno()).st_size)
            relations = exercise(lab, archive)
    print(f'PASS: exact Studio restore {OLD[:7]} -> {NEW[:7]}; 118 -> 119 verified migrations; '
          f'{relations} pre-existing relations unchanged; projection and trigger verified; laboratory removed.')
    print('REHEARSAL ONLY: no production release, receipt or authorization. Verify signed images separately.')
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Refused as exc:
        print('Studio rehearsal refused: ' + str(exc), file=sys.stderr)
        sys.exit(1)
    except (OSError, ValueError, TypeError, KeyError, subprocess.SubprocessError, InterruptedError):
        # Never print raw subprocess output, query results, URL or archive path.
        print('Studio rehearsal refused: local archive/runtime verification failed', file=sys.stderr)
        sys.exit(1)
