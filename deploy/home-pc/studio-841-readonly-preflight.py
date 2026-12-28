#!/usr/bin/env python3
"""Read-only Studio #841 source/runtime/blocked-status review. NEVER authorizes apply.

Run only as a reviewed root-owned operator diagnostic with the existing
exclusive USD deploy lock inherited on fd 9. No pull, tag, migration, release,
backup, approval, pin, receipt or deployment-state writes are implemented.
The existing signature verifier may refresh its own trusted cache.
"""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import time
from urllib.parse import parse_qsl, unquote, urlsplit

OLD = '3a920f8b85b9fc7368bdfc96a31d57e5484f7b69'
NEW = 'fc80a81e9aadf204efd586481d784e51c527bb7e'
OLD_TREE = '7e800ffb506beeb4d10d6d91f2be6d51d2fadc19'
NEW_TREE = 'f922376b7a9271b198a45e5ba3e464715b0610c2'
OLD_PRISMA = '99e85d8aa8dbc86d0fd9f3ba078f5a9d15cee0cf'
NEW_PRISMA = '27d6f5418b8e69c18943ce4d03b46797bb0c8017'
OLD_MANIFEST = '1a49ce2650e932691ecf029a42c5eb05c8f82333e6c5885cce933e485699f036'
NEW_MANIFEST = '674505ada7719ece3a0b6322a5371219edbae2c3cfc84697785f2a8a17663a7f'
# Exact ordered added migration name -> Git blob, SHA-256. No generic SQL exception.
MIGRATIONS = {
    '20261225200000_studio_catalog_projection': ('6519d152c6a5abf52bfd527f6120d3411933ce81', 'ff8adf619ec5bf8f1ec4e570744cf31778c07cf94f4cf64c6c62985e2a68d245'),
    '20261225210000_studio_registry_authority': ('76bbc7c9f2751a60496575f493116b92f809921d', '25b573ad78b490932949b39651cc327eea412eb5fb3b343a3cb9a99993f7eee4'),
    '20261225220000_studio_canonical_admission': ('7e389c1ad5122902194cbe15d4ed105e993b5d7d', '010fbe909c15723ef9b3a0e86d62f4ca704506bcd3782932d40564db015b09b7'),
    '20261225230000_studio_social_feed': ('dde1f83759f7a078fed81756593d8db4584e100e', 'c79bdafccaef4efd12911681c2a522c57ade31c3b7ae22afd3dccc626959e296'),
    '20261225235000_studio_portfolio_stage': ('fec59d2d988326db720c1af252c9f2490bcb2626', '98fe4193299d20250470c6aa925bf8c06dad58f7554bfad48e86c7ee5ae4bc05'),
    '20261226000000_studio_portfolio_authority': ('3a0415b838e3de80a27ebd1d5c0c0297b39adf4d', '7501723b8f4d1cb8467cc0f36b03c8974a32586bdd912e563f1c80b99b7e31f0'),
    '20261226001000_studio_portfolio_feed': ('e2f310d3620fd9a78273e83e049e8de34d34aa97', 'ccc32f6ccf85e5ef425f55e631ee1ee6dca7b29c610c1539987e6652b5a92c59'),
}
DIGESTS = {
    'api': 'sha256:e24da73f55fd6845d17207dc4d484a4c07ac1c9ae49ad5a84f11f10367d9d121',
    'frontend': 'sha256:9b53b5a42a2d0f23228479d68b1cfb2fb52f9211429d5b831576d262ad33e580',
}
SOURCE = Path('/opt/usd-release-source')
STATE = Path('/var/lib/usd-deployer')
ENV_FILE = Path('/home/usd/usd-deploy/deploy/home-pc/.env')
LOCK = Path('/run/lock/usd-home-deploy.lock')
REPO = 'https://github.com/kolyagazha89/Usd-2.0.git'
LIBEXEC = Path('/usr/local/libexec')
ID = re.compile(r'[0-9a-f]{64}')
IMAGE_ID = re.compile(r'sha256:[0-9a-f]{64}')
MIGRATION_FILE = re.compile(r'backend/prisma/migrations/([0-9]{14}_[a-z0-9_]+)/migration\.sql')
IDENTIFIER = re.compile(r'[A-Za-z_][A-Za-z0-9_]{0,62}')
# Fixed SQL, no user-provided predicates, no rows other than database identity
# and exact Prisma metadata. No source/backup/worker state is changed. The app path independently reads the same DB.
IDENTITY_SQL = """SELECT json_build_object('database', current_database(),
 'user', current_user, 'version', current_setting('server_version_num'),
 'encoding', current_setting('server_encoding'),
 'system', (SELECT system_identifier::text FROM pg_control_system()),
 'oid', (SELECT oid::text FROM pg_database WHERE datname=current_database()),
 'recovery', pg_is_in_recovery(), 'readonly', current_setting('transaction_read_only'),
 'schemas', current_schemas(false))"""
HISTORY_SQL = """SELECT coalesce(json_agg(json_build_object('name',migration_name,
 'sha256',checksum,'finished',finished_at IS NOT NULL,'rolled_back',rolled_back_at IS NOT NULL)), '[]')
 FROM public."_prisma_migrations"
"""
# Search *all* schemas for collisions with the new Studio namespace, including
# manually-created types/functions, table relations, associated indexes and
# sequences, and named constraints/triggers. The existing StudioApplication
# and SiteSettings are not new; the specific index/trigger additions are.
# Broad prefixes intentionally refuse unexpected overlapping objects rather
# than treating them as proof that any migration ran safely.
ABSENT_SQL = """WITH prefixes(value) AS (VALUES ('StudioCatalog'), ('StudioRegistry'),
 ('StudioFeedWork'), ('StudioFollow'), ('StudioPortfolio'), ('StudioApplication_state_nameKey_idx'))
 SELECT NOT EXISTS (SELECT FROM pg_class c JOIN prefixes p ON starts_with(c.relname,p.value))
 AND NOT EXISTS (SELECT FROM pg_type t JOIN prefixes p ON starts_with(t.typname,p.value) OR starts_with(t.typname,'_'||p.value))
 AND NOT EXISTS (SELECT FROM pg_constraint c JOIN prefixes p ON starts_with(c.conname,p.value))
 AND NOT EXISTS (SELECT FROM pg_proc WHERE proname ~
 '^(usd_studio_|usd_refresh_studio_|usd_sync_studio_|usd_prepare_studio_|usd_activate_studio_|usd_assert_studio_)')
 AND NOT EXISTS (SELECT FROM pg_trigger t LEFT JOIN prefixes p ON starts_with(t.tgname,p.value)
 WHERE p.value IS NOT NULL OR t.tgname IN ('SiteSettings_refresh_studio_catalog',
 'SiteSettings_studio_registry_floor','StudioApplication_portfolio_floor'))"""
STATUS_FIELDS = {'protocol', 'attempt', 'candidate', 'completed', 'phase', 'reason',
                 'retryable', 'started_at', 'updated_at'}



class Refused(ValueError):
    """Only fixed, non-sensitive failure reasons may be printed."""


def require(value, reason):
    if not value:
        raise Refused(reason)


def trusted(path, *, directory=False, private=False, executable=False):
    info = path.lstat()
    require(info.st_uid == 0 and not info.st_mode & (0o077 if private else 0o022)
            and (stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode)),
            'Untrusted root-owned preflight input')
    require(not executable or os.access(path, os.X_OK), 'Trusted helper is not executable')
    return info


def lock_held():
    require(os.geteuid() == 0 and os.environ.get('USD_DEPLOY_LOCK_HELD') == '1',
            'Operator root and inherited exclusive deploy lock required')
    # Resolve the actual inode as well as the descriptor name. Do not create,
    # replace or silently acquire a different lock path.
    path = LOCK.lstat()
    fd = os.fstat(9)
    require(stat.S_ISREG(path.st_mode) and path.st_uid == 0 and not path.st_mode & 0o022
            and (fd.st_dev, fd.st_ino) == (path.st_dev, path.st_ino)
            and os.readlink('/proc/self/fd/9') == str(LOCK), 'Untrusted deploy lock descriptor')
    fcntl.flock(9, fcntl.LOCK_EX | fcntl.LOCK_NB)


def validate_environment():
    require(not any(k.startswith(('GIT_', 'DOCKER_', 'COSIGN_', 'SIGSTORE_', 'TUF_', 'FULCIO_', 'REKOR_', 'COMPOSE_'))
                    for k in os.environ), 'Untrusted tool or connection override')


def run(*args, binary=False):
    env = {k: v for k, v in os.environ.items() if k.lower() in ('http_proxy', 'https_proxy', 'no_proxy')}
    env.update(PATH='/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin', HOME='/root',
               LANG='C.UTF-8', GIT_TERMINAL_PROMPT='0', GIT_NO_LAZY_FETCH='1')
    # The pinned signature helper rejects trust overrides, including GIT_ keys
    # are harmless there; subprocess output is never forwarded unredacted.
    result = subprocess.run(args, env=env, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                            timeout=100, check=True)
    return result.stdout if binary else result.stdout.decode('utf-8').strip()


def git(*args, binary=False):
    return run('git', '-C', str(SOURCE), *args, binary=binary)


def main_tip():
    require(git('remote', 'get-url', 'origin') == REPO, 'Unexpected trusted source remote')
    require(git('ls-remote', '--exit-code', 'origin', 'refs/heads/main').split() ==
            [NEW, 'refs/heads/main'], 'Main advanced or is unverifiable; new independent review required')


def migration_manifest(commit):
    files = git('ls-tree', '-r', '--name-only', commit, '--', 'backend/prisma/migrations').splitlines()
    entries = {}
    for file in files:
        match = MIGRATION_FILE.fullmatch(file)
        if not match:
            require(file == 'backend/prisma/migrations/migration_lock.toml', 'Unexpected migration repository entry')
            continue
        require(match[1] not in entries, 'Duplicate migration source name')
        entries[match[1]] = hashlib.sha256(git('show', commit + ':' + file, binary=True)).hexdigest()
    return entries


def manifest_digest(manifest):
    return hashlib.sha256(json.dumps(manifest, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def reviewed_source():
    for path in (SOURCE, SOURCE / '.git'):
        trusted(path, directory=True)
    for commit, tree, prisma in ((OLD, OLD_TREE, OLD_PRISMA), (NEW, NEW_TREE, NEW_PRISMA)):
        require(git('rev-parse', commit + '^{commit}') == commit and git('rev-parse', commit + '^{tree}') == tree
                and git('rev-parse', commit + ':backend/prisma') == prisma, 'Reviewed commit or tree mismatch')
    paths = {name: f'backend/prisma/migrations/{name}/migration.sql' for name in MIGRATIONS}
    for name, path in paths.items():
        require(git('rev-parse', NEW + ':' + path) == MIGRATIONS[name][0], 'Reviewed SQL blob mismatch')
    require(set(git('diff', '--no-renames', '--name-status', OLD, NEW, '--', 'backend/prisma').splitlines()) ==
            {'A\t' + path for path in paths.values()} | {'M\tbackend/prisma/schema.prisma'}, 'Unexpected exact Prisma transition')
    old, new = migration_manifest(OLD), migration_manifest(NEW)
    require(len(old) == 118 and len(new) == 125 and manifest_digest(old) == OLD_MANIFEST
            and manifest_digest(new) == NEW_MANIFEST
            and {k: v for k, v in new.items() if k not in MIGRATIONS} == old
            and {k: new.get(k) for k in MIGRATIONS} == {k: v[1] for k, v in MIGRATIONS.items()},
            'Historical migration manifest or exact Studio SQL checksum mismatch')
    return old


def read_private(path):
    info = trusted(path, private=True)
    require(info.st_size <= 1024 * 1024, 'Unexpected preflight input size')
    # O_NOFOLLOW and fd metadata prevent accidentally following a replaced link.
    descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(descriptor, 'r', encoding='utf-8') as stream:
        actual = os.fstat(stream.fileno())
        require((actual.st_dev, actual.st_ino, actual.st_mtime_ns, actual.st_size, actual.st_uid, actual.st_mode)
                == (info.st_dev, info.st_ino, info.st_mtime_ns, info.st_size, info.st_uid, info.st_mode),
                'Preflight input changed while reading')
        return stream.read(), actual


def verify_state():
    trusted(STATE, directory=True, private=True)
    for name, expected in (('schema-pin', OLD_PRISMA), ('built-sha', NEW)):
        content, _ = read_private(STATE / name)
        require(content.strip() == expected, 'Schema pin or candidate build marker mismatch')
    require(not os.path.lexists(STATE / 'failed-release-sha')
            and not os.path.lexists(STATE / 'schema-mutation-intent.json'),
            'Unresolved previous mutation/release guard; stop for diagnosis')
    for name in ('schema-approved-sha', 'release-approved-sha'):
        if os.path.lexists(STATE / name):
            marker, _ = read_private(STATE / name)
            require(marker.strip() == OLD, 'Unexpected existing approval marker; stop for independent diagnosis')


def blocked_status(now=None):
    """Require a recent exact read-only gate failure, not a prior apply or retry."""
    current = int(time.time()) if now is None else now
    status = json.loads(helper('usd-deploy-status', 'read'))
    require(isinstance(status, dict) and set(status) == STATUS_FIELDS
            and type(status['protocol']) is int and status['protocol'] == 1
            and isinstance(status['attempt'], str) and re.fullmatch(r'[0-9a-f]{32}', status['attempt'])
            and status['candidate'] == NEW and status['completed'] is None
            and status['phase'] == 'blocked' and status['reason'] == 'MIGRATION_CHECK_FAILED'
            and status['retryable'] is False
            and type(status['started_at']) is int and type(status['updated_at']) is int
            and 0 <= status['started_at'] <= status['updated_at'] <= current + 30
            and current - status['updated_at'] <= 3 * 60 * 60,
            'Expected recent read-only migration check failure for the exact candidate')
    return status


def receipt(db_id, now=None):
    content, info = read_private(STATE / 'initial-preflight')
    current = time.time() if now is None else now
    # Existing release-approved.sh uses docker ps -q, i.e. short container ID.
    # Full actual identity is independently checked below, not inferred from it.
    require(ID.fullmatch(db_id) and content.splitlines() == [NEW, OLD, db_id[:12]]
            and 0 <= current - info.st_mtime <= 7200, 'Existing restore receipt missing, stale, future or for a different transition/DB')
    return (info.st_dev, info.st_ino, info.st_mtime_ns, info.st_size)


def helper(name, *args):
    path = LIBEXEC / name
    trusted(LIBEXEC, directory=True)
    trusted(path, executable=True)
    return run(str(path), *args)


def service_repo(service):
    return 'ghcr.io/kolyagazha89/usd-2.0-' + service


def candidate_images():
    images = {}
    for service, digest in DIGESTS.items():
        proof = json.loads(helper('usd-verify-image-signature', service, NEW))
        require(isinstance(proof, dict) and set(proof) == {'image', 'id', 'revision'}
                and proof['image'] == service_repo(service) + '@' + digest
                and proof['revision'] == NEW and isinstance(proof['id'], str) and IMAGE_ID.fullmatch(proof['id']),
                'Signed candidate digest/identity does not match reviewed publication')
        local = run('docker', 'image', 'inspect', '--format', '{{.Id}}', service_repo(service) + '@' + digest)
        require(local == proof['id'], 'Signed local candidate image bytes changed')
        images[service] = local
    return images


def container(service):
    ids = run('docker', 'ps', '--no-trunc', '-q', '--filter', 'label=com.docker.compose.project=usd-home',
              '--filter', 'label=com.docker.compose.service=' + service).splitlines()
    require(len(ids) == 1 and ID.fullmatch(ids[0]), 'Expected one unambiguous running Compose service')
    inspected = json.loads(run('docker', 'inspect', ids[0]))
    require(isinstance(inspected, list) and len(inspected) == 1 and inspected[0].get('Id') == ids[0],
            'Running container identity changed')
    item = inspected[0]
    require(item['State']['Running'] is True and item['Config']['Labels']['com.docker.compose.project'] == 'usd-home'
            and item['Config']['Labels']['com.docker.compose.service'] == service, 'Running Compose service identity mismatch')
    return item


def running_images(api, frontend):
    for service, item in (('api', api), ('frontend', frontend)):
        ref = service_repo(service) + ':' + OLD
        image_id = item['Image']
        require(item['Config']['Image'] == ref and IMAGE_ID.fullmatch(image_id)
                and run('docker', 'image', 'inspect', '--format', '{{.Id}}', ref) == image_id
                and run('docker', 'image', 'inspect', '--format', '{{index .Config.Labels "org.opencontainers.image.revision"}}', image_id) == OLD,
                'Running/rollback image is not the exact reviewed previous revision')
        proof = json.loads(helper('usd-verify-image-signature', service, OLD))
        require(isinstance(proof, dict) and set(proof) == {'image', 'id', 'revision'}
                and isinstance(proof['image'], str)
                and re.fullmatch(re.escape(service_repo(service)) + r'@sha256:[0-9a-f]{64}', proof['image'])
                and proof['id'] == image_id and proof['revision'] == OLD
                and run('docker', 'image', 'inspect', '--format', '{{.Id}}', proof['image']) == image_id,
                'Signed rollback digest/identity does not match running previous revision')


def env_values(lines, relevant=None):
    values = {}
    for line in lines:
        require(isinstance(line, str) and '=' in line, 'Invalid environment metadata')
        key, value = line.split('=', 1)
        if relevant is not None and key not in relevant:
            continue
        require(key not in values and '\r' not in value and '\n' not in value, 'Duplicate or malformed DB environment')
        values[key] = value
    return values


def read_deploy_env():
    # Match the strict documented Compose values; do not source shell text.
    # If the deployed .env is not root-owned, this read-only diagnostic must
    # refuse it until the operator reviews the actual environment trust model.
    content, _ = read_private(ENV_FILE)
    keys = {'USD_IMAGE_TAG', 'DATABASE_URL', 'POSTGRES_DB', 'POSTGRES_USER', 'POSTGRES_PASSWORD'}
    optional = {'USD_STUDIO_CANONICAL_ADMISSION_ENABLED'}
    values = {}
    for line in content.splitlines():
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        key, sep, value = line.partition('=')
        key = key.strip()
        if key not in keys | optional:
            continue
        require(sep and key not in values, 'Malformed or duplicate deployment database entry')
        value = value.strip()
        if value.startswith(('"', "'")):
            require(len(value) >= 2 and value[-1] == value[0], 'Malformed deployment database entry')
            value = value[1:-1]
        else:
            value = re.sub(r'\s+#.*$', '', value).strip()
        values[key] = value
    require(set(values) - optional == keys and values['USD_IMAGE_TAG'] == OLD, 'Deployment environment does not match reviewed previous SHA')
    require(values.get('USD_STUDIO_CANONICAL_ADMISSION_ENABLED', '') in ('', 'false'), 'Canonical Studio admission must remain disabled')
    return values


def verify_db_config(api, db, expected):
    keys = {'POSTGRES_DB', 'POSTGRES_USER', 'POSTGRES_PASSWORD'}
    actual_api = env_values(api['Config']['Env'], {'DATABASE_URL', 'USD_STUDIO_CANONICAL_ADMISSION_ENABLED'})
    require(actual_api.get('USD_STUDIO_CANONICAL_ADMISSION_ENABLED', '') in ('', 'false'), 'Canonical Studio admission must remain disabled')
    actual_db = env_values(db['Config']['Env'], keys)
    require('DATABASE_URL' in actual_api and actual_api['DATABASE_URL'] == expected['DATABASE_URL']
            and actual_db == {key: expected[key] for key in keys}, 'Running API/DB environment drift')
    require(all(IDENTIFIER.fullmatch(actual_db[key]) for key in ('POSTGRES_DB', 'POSTGRES_USER'))
            and bool(actual_db['POSTGRES_PASSWORD']), 'Unsafe database connection identifiers')
    parsed = urlsplit(actual_api['DATABASE_URL'])
    require(parsed.scheme in ('postgresql', 'postgres') and parsed.hostname == 'db' and parsed.port == 5432
            and unquote(parsed.username or '') == actual_db['POSTGRES_USER']
            and unquote(parsed.password or '') == actual_db['POSTGRES_PASSWORD']
            and unquote(parsed.path) == '/' + actual_db['POSTGRES_DB'] and not parsed.fragment
            and parse_qsl(parsed.query, keep_blank_values=True, strict_parsing=True) in ([], [('schema', 'public')]),
            'API connection does not target the exact backed-up local PostgreSQL database')
    require(db['State']['Health']['Status'] == 'healthy', 'Database is not healthy')
    mounts = [m for m in db['Mounts'] if m.get('Destination') == '/var/lib/postgresql']
    require(len(mounts) == 1 and mounts[0].get('Type') == 'volume' and mounts[0].get('RW') is True
            and mounts[0].get('Name') == 'usd-home_postgres18_data', 'Unexpected PostgreSQL volume identity')
    return (mounts[0]['Name'], mounts[0]['Source'])


def db_query(db_id, sql):
    return run('docker', 'exec', '-e', 'PGOPTIONS=-c default_transaction_read_only=on -c statement_timeout=10000 -c lock_timeout=1000',
               db_id, 'sh', '-c', 'exec psql -X -qAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"',
               'usd-studio-read-only-review', sql)


def app_db_identity(api_id):
    # Independently verify the connection used by the real running API, without
    # exporting its DB URL. A local health check alone can inspect the wrong DB.
    code = """const {Client}=require('pg'); const client=new Client({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000});
(async()=>{ try { await client.connect(); await client.query('BEGIN READ ONLY'); await client.query('SET LOCAL statement_timeout = 10000');
const r=await client.query(process.argv[1]); if(r.rows.length!==1)throw Error('identity'); console.log(JSON.stringify(r.rows[0].json_build_object));
} finally { await client.end(); } })().catch(()=>process.exitCode=1);"""
    return json.loads(run('docker', 'exec', api_id, 'node', '-e', code, IDENTITY_SQL))


def verify_identity(local, through_api, expected):
    require(isinstance(local, dict) and local == through_api and set(local) ==
            {'database', 'user', 'version', 'encoding', 'system', 'oid', 'recovery', 'readonly', 'schemas'} and
            local['database'] == expected['POSTGRES_DB'] and local['user'] == expected['POSTGRES_USER']
            and isinstance(local['version'], str) and re.fullmatch(r'18[0-9]{4}', local['version'])
            and all(isinstance(local[k], str) and local[k].isdigit() for k in ('system', 'oid'))
            and local['encoding'] == 'UTF8' and local['recovery'] is False and local['readonly'] == 'on' and local['schemas'] == ['public'],
            'Database identity/major/UTF8/read-only path differs between local server and actual API')
    return local


def verify_history(rows, expected):
    require(isinstance(rows, list) and len(rows) == len(expected), 'Live history is not the exact pending-transition baseline')
    seen = {}
    for row in rows:
        require(isinstance(row, dict) and set(row) == {'name', 'sha256', 'finished', 'rolled_back'}
                and isinstance(row['name'], str) and row['name'] not in seen
                and row['finished'] is True and row['rolled_back'] is False,
                'Unknown, duplicate, unfinished or rolled-back live Prisma history')
        seen[row['name']] = row['sha256']
    require(seen == expected, 'Live history checksum or name mismatch')


def live_snapshot(old_manifest):
    expected = read_deploy_env()
    api, frontend, db = (container(service) for service in ('api', 'frontend', 'db'))
    running_images(api, frontend)
    volume = verify_db_config(api, db, expected)
    identity = verify_identity(json.loads(db_query(db['Id'], IDENTITY_SQL)), app_db_identity(api['Id']), expected)
    verify_history(json.loads(db_query(db['Id'], HISTORY_SQL)), old_manifest)
    require(db_query(db['Id'], ABSENT_SQL) == 't', 'Studio #841 migration objects already exist; no automatic replay or reconciliation')
    # In-memory evidence only; never log identities, credentials or row data.
    return (api['Id'], frontend['Id'], db['Id'], api['Image'], frontend['Image'], volume, identity, expected)


def review(require_receipt):
    validate_environment()
    lock_held()
    require(run('docker', 'context', 'show') == 'default', 'Unexpected Docker context')
    main_tip()
    verify_state()
    status = blocked_status()
    old = reviewed_source()
    helper('usd-verify-main-ci', NEW, '1')
    images = candidate_images()
    first = live_snapshot(old)
    observed_receipt = receipt(first[2]) if require_receipt else None
    # Detect container, source, pin, signature/content and DB drift during the
    # read. This still does NOT demonstrate that writers are quiesced or that
    # the generic existing receipt refers to the stronger reviewed rehearsal.
    require(candidate_images() == images and live_snapshot(old) == first, 'Live candidate or database changed during review')
    if require_receipt:
        require(receipt(first[2]) == observed_receipt, 'Existing restore receipt changed during review')
    verify_state()
    lock_held()
    main_tip()
    require(blocked_status() == status, 'Deployment status changed during review')
    print('REVIEWED_841_EXISTING_RECEIPT_DIAGNOSTIC_ONLY' if require_receipt else 'REVIEWED_841_BASELINE_DIAGNOSTIC_ONLY')
    print('READ ONLY: no apply, approval or release. Seven migration SQL files, live 118-entry baseline only; restore of candidate and writer quiescence remain unverified.')
    return 0


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--baseline', action='store_true', help='read-only baseline review; no restore receipt implied')
    mode.add_argument('--verify-existing-receipt', action='store_true', help='also validate a genuine existing generic receipt; never creates one')
    parsed = parser.parse_args(argv)
    try:
        return review(parsed.verify_existing_receipt)
    except Refused as exc:
        print('Studio read-only preflight refused: ' + str(exc), file=sys.stderr)
    except (OSError, subprocess.SubprocessError, ValueError, TypeError, KeyError, AttributeError):
        # Subprocess outputs and malformed metadata can contain private DB URLs.
        print('Studio read-only preflight refused: trusted source, signature or runtime query unavailable', file=sys.stderr)
    return 1


if __name__ == '__main__':
    sys.exit(main())
