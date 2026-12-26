#!/usr/bin/env python3
"""Read-only Studio #839/#840 source/runtime/receipt review. NEVER authorizes apply.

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
NEW = '5740d7f3c77e2c452fab562262b6d082b496f36a'
OLD_TREE = '7e800ffb506beeb4d10d6d91f2be6d51d2fadc19'
NEW_TREE = 'c539e7edf89b416535580b94984e217f504235c7'
OLD_PRISMA = '99e85d8aa8dbc86d0fd9f3ba078f5a9d15cee0cf'
NEW_PRISMA = '45a6fc58a0f03cac4f9034e9422774cbdd8b0e9a'
OLD_MANIFEST = '1a49ce2650e932691ecf029a42c5eb05c8f82333e6c5885cce933e485699f036'
NEW_MANIFEST = '73472c49349e739f1ec6f00aeda866c99d850aa7f3116401c0bfbea2e4b1d489'
MIGRATION = '20261225200000_studio_catalog_projection'
MIGRATION_PATH = f'backend/prisma/migrations/{MIGRATION}/migration.sql'
MIGRATION_BLOB = '6519d152c6a5abf52bfd527f6120d3411933ce81'
MIGRATION_SHA = 'ff8adf619ec5bf8f1ec4e570744cf31778c07cf94f4cf64c6c62985e2a68d245'
DIGESTS = {
    'api': 'sha256:8dac7207df68bf526b0357d61ae033b9b6680d1061bfb416046b98f1663e983e',
    'frontend': 'sha256:b9c34275355af35f0bb53a835997392e2b6e405b872daff775157677e8b9e18c',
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
# and exact Prisma metadata. The app path independently reads the same DB.
IDENTITY_SQL = """SELECT json_build_object('database', current_database(),
 'user', current_user, 'version', current_setting('server_version_num'),
 'system', (SELECT system_identifier::text FROM pg_control_system()),
 'oid', (SELECT oid::text FROM pg_database WHERE datname=current_database()),
 'recovery', pg_is_in_recovery(), 'readonly', current_setting('transaction_read_only'))"""
HISTORY_SQL = """SELECT coalesce(json_agg(json_build_object('name',migration_name,
 'sha256',checksum,'finished',finished_at IS NOT NULL,'rolled_back',rolled_back_at IS NOT NULL)), '[]')
 FROM public."_prisma_migrations"
"""
ABSENT_SQL = """SELECT to_regclass('public."StudioCatalogEntry"') IS NULL AND NOT EXISTS (
 SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN
 ('usd_studio_search_key','usd_studio_https_certified','usd_studio_profile_certified',
 'usd_studio_catalog_rows','usd_sync_studio_catalog','usd_refresh_studio_catalog')) AND NOT EXISTS (
 SELECT FROM pg_trigger WHERE tgrelid='public."SiteSettings"'::regclass
 AND tgname='SiteSettings_refresh_studio_catalog')"""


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
    require(git('rev-parse', NEW + ':' + MIGRATION_PATH) == MIGRATION_BLOB, 'Reviewed SQL blob mismatch')
    require(set(git('diff', '--no-renames', '--name-status', OLD, NEW, '--', 'backend/prisma').splitlines()) ==
            {'A\t' + MIGRATION_PATH, 'M\tbackend/prisma/schema.prisma'}, 'Unexpected exact Prisma transition')
    old, new = migration_manifest(OLD), migration_manifest(NEW)
    require(len(old) == 118 and len(new) == 119 and manifest_digest(old) == OLD_MANIFEST
            and manifest_digest(new) == NEW_MANIFEST and new.get(MIGRATION) == MIGRATION_SHA
            and {k: v for k, v in new.items() if k != MIGRATION} == old,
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
    require(not os.path.lexists(STATE / 'failed-release-sha'), 'Unresolved previous mutation/release guard; stop for diagnosis')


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
    values = {}
    for line in content.splitlines():
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        key, sep, value = line.partition('=')
        key = key.strip()
        if key not in keys:
            continue
        require(sep and key not in values, 'Malformed or duplicate deployment database entry')
        value = value.strip()
        if value.startswith(('"', "'")):
            require(len(value) >= 2 and value[-1] == value[0], 'Malformed deployment database entry')
            value = value[1:-1]
        else:
            value = re.sub(r'\s+#.*$', '', value).strip()
        values[key] = value
    require(set(values) == keys and values['USD_IMAGE_TAG'] == OLD, 'Deployment environment does not match reviewed previous SHA')
    return values


def verify_db_config(api, db, expected):
    keys = {'POSTGRES_DB', 'POSTGRES_USER', 'POSTGRES_PASSWORD'}
    actual_api = env_values(api['Config']['Env'], {'DATABASE_URL'})
    actual_db = env_values(db['Config']['Env'], keys)
    require(set(actual_api) == {'DATABASE_URL'} and actual_api['DATABASE_URL'] == expected['DATABASE_URL']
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
            {'database', 'user', 'version', 'system', 'oid', 'recovery', 'readonly'} and
            local['database'] == expected['POSTGRES_DB'] and local['user'] == expected['POSTGRES_USER']
            and isinstance(local['version'], str) and re.fullmatch(r'18[0-9]{4}', local['version'])
            and all(isinstance(local[k], str) and local[k].isdigit() for k in ('system', 'oid'))
            and local['recovery'] is False and local['readonly'] == 'on',
            'Database identity/major/read-only path differs between local server and actual API')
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
    require(db_query(db['Id'], ABSENT_SQL) == 't', 'Studio migration objects already exist; no automatic replay or reconciliation')
    # In-memory evidence only; never log identities, credentials or row data.
    return (api['Id'], frontend['Id'], db['Id'], api['Image'], frontend['Image'], volume, identity, expected)


def review(require_receipt):
    validate_environment()
    lock_held()
    require(run('docker', 'context', 'show') == 'default', 'Unexpected Docker context')
    main_tip()
    verify_state()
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
    print('EXISTING_RECEIPT_CHECKED_NO_ADMISSION' if require_receipt else 'BASELINE_CHECKED_NO_ADMISSION')
    print('READ ONLY: no apply, approval or release. Restore/maintenance window and separate supervised apply remain unverified.')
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
