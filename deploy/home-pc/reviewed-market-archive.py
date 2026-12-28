#!/usr/bin/python3 -I
"""Root-only, isolated lab archive rehearsal. No live SQL or production admission."""
import contextlib
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import stat
import subprocess
import sys
import time
import shutil
import runpy

INSTALL=Path('/usr/local/libexec/usd-reviewed-market-lab')
DIAGNOSTIC_INSTALL=INSTALL/'diagnostic-rehearse.py'
LAB_ROOT=Path('/var/lib/usd841-lab')
ROOT=LAB_ROOT/'reviewed-market'
DOCKER=('/usr/bin/docker','--host','unix:///run/lab.sock')
LAB_CGROUP='/system.slice/usd841-lab.service'
LAB_FLAGS={'--config-file=/var/lib/usd841-lab/daemon.json','--host=unix:///run/lab.sock',
           '--data-root=/var/lib/usd841-lab/store','--exec-root=/run/lab-engine',
           '--pidfile=/run/lab.pid','--bridge=none','--exec-opt','native.cgroupdriver=cgroupfs',
           '--cgroup-parent=/system.slice/usd841-lab.service/containers','--log-driver=none','--userland-proxy=false'}
HIDDEN=('/run/docker.sock','/var/run/docker.sock','/run/containerd/containerd.sock','/root/.docker',
        '/home/usd','/etc/usd-deployer/compose','/srv/usd-s3')
EMPTY=('/var/lib/docker','/var/lib/containerd','/var/lib/usd-deployer','/srv','/etc/usd-deployer','/opt')
KEY=Path('/etc/usd-reviewed-lab/archive-review-ed25519.pem')
PURPOSE='usd.reviewed-market.archive-only.v1'
HEX=re.compile(r'[0-9a-f]{64}')
IMAGE=re.compile(r'sha256:[0-9a-f]{64}')
ENV={'PATH':'/usr/bin:/bin','HOME':'/root','LANG':'C','LC_ALL':'C','OPENSSL_CONF':'/dev/null'}
SMOKE={'/':200,'/studios/public':200,'/studios/public/cities':200,
       '/studio-social/feed':200,'/studio-social/feed/me':401,'/market/status':200,'/market/orders/me':401,'/admin/system-health':401}
SMOKE_JS="""(async()=>{const routes=JSON.parse(process.argv[1]);const expected=process.argv[2];let i=0;for(const [path,status] of Object.entries(routes)){let r;try{r=await fetch('http://127.0.0.1:3000'+path,{signal:AbortSignal.timeout(5000),redirect:'manual'})}catch{process.exit(30+i)}if(r.status!==status)process.exit(40+i);if(path==='/market/status'){let x;try{x=await r.json()}catch{process.exit(60)}if(x.enabled!==false||x.sandbox!==false||x.storefrontOpen!==false||x.commercial===true||x.stockOperations===true||x.offline===true)process.exit(60)}else await r.body?.cancel();i++}let r;try{r=await fetch('http://127.0.0.1:3000/release',{signal:AbortSignal.timeout(5000),redirect:'manual'})}catch{process.exit(61)}if(r.status!==200||(await r.json()).revision!==expected)process.exit(62)})().catch(()=>process.exit(63))"""
# The synthetic app probe never returns response bodies, routes with parameters,
# user records, env or logs. Fixed exit codes identify just failing probe stage.
SMOKE_ROUTE_CODES=('ROOT','STUDIOS','STUDIO_CITIES','STUDIO_FEED','STUDIO_FEED_AUTH','MARKET_STATUS','MARKET_ORDERS_AUTH','ADMIN_HEALTH_AUTH')
SMOKE_EXIT_CODES={**{30+i:name+'_FETCH_FAILED' for i,name in enumerate(SMOKE_ROUTE_CODES)},
                  **{40+i:name+'_HTTP_MISMATCH' for i,name in enumerate(SMOKE_ROUTE_CODES)},
                  60:'MARKET_DORMANCY_FAILED',61:'RELEASE_FETCH_FAILED',62:'RELEASE_REVISION_MISMATCH',63:'PROBE_FAILED'}


class Block(RuntimeError): pass
def require(x,reason):
    if not x:raise Block(reason)

def canonical(value):
    return json.dumps(value,sort_keys=True,separators=(',',':'),ensure_ascii=True,allow_nan=False).encode('ascii')

def digest(value):return hashlib.sha256(canonical(value)).hexdigest()

def validate_scope(permit,plan,profile_sha,lab,now):
    keys={'version','purpose','plan_sha','profile_sha','lab','nonce','issued','expires','archive_sha','media_sha','media_manifest_sha','pair','images'}
    require(type(permit) is dict and type(permit.get('version')) is int and permit['version'] in (1,2) and set(permit)==(keys|({'source_sha'} if permit['version']==2 else set())) and permit['purpose']==PURPOSE,'ARCHIVE_PERMIT_FIELDS')
    if permit['version']==2:require(type(permit['source_sha']) is str and HEX.fullmatch(permit['source_sha']),'ARCHIVE_SOURCE_PROOF_INVALID')
    require(permit['plan_sha']==digest(plan) and permit['profile_sha']==profile_sha and permit['lab']==lab,'ARCHIVE_SCOPE_MISMATCH')
    require(type(permit['issued']) is int and type(permit['expires']) is int and
            0<permit['issued']<=now<permit['expires'] and permit['expires']-permit['issued']<=86400,'ARCHIVE_PERMIT_EXPIRED')
    require(type(permit['nonce']) is str and re.fullmatch(r'[a-f0-9]{32}',permit['nonce']) and
            type(permit['pair']) is str and re.fullmatch(r'[A-Za-z0-9_-]{1,80}',permit['pair']),'ARCHIVE_PAIR_INVALID')
    require(all(type(permit[k]) is str and HEX.fullmatch(permit[k]) for k in ('archive_sha','media_sha','media_manifest_sha','profile_sha')),'ARCHIVE_HASH_INVALID')
    require(type(permit['images']) is dict and set(permit['images'])=={'old_api','new_api','old_frontend','new_frontend','postgres'} and
            all(type(v) is str and IMAGE.fullmatch(v) for v in permit['images'].values()),'ARCHIVE_IMAGE_SCOPE_INVALID')
    require(permit['images']['old_api']!=permit['images']['new_api'],'ARCHIVE_IMAGE_TRANSITION_INVALID')

def cmd(*args,stdin=None,capture=False,timeout=60):
    # Fixed local daemon and no inherited Docker/Compose/Python/loader context.
    command=[*DOCKER,*args]
    p=subprocess.run(command,stdin=stdin if stdin is not None else subprocess.DEVNULL,
                     stdout=subprocess.PIPE if capture else subprocess.DEVNULL,stderr=subprocess.DEVNULL,
                     check=True,timeout=timeout,env=ENV,cwd='/')
    return p.stdout if capture else None

def docker_json(*args):return json.loads(cmd(*args,capture=True))

def validate_boundary(state):
    require(state['pid1']=='dockerd' and state['daemon_executable'] is True and
            set(state['self_ns'])=={'mnt','net','pid'} and state['self_ns']==state['pid1_ns'],'LAB_NAMESPACE_NOT_PRIVATE_DAEMON')
    require(Path(state['argv'][0]).name=='dockerd' and len(state['argv'][1:])==len(LAB_FLAGS)
            and set(state['argv'][1:])==LAB_FLAGS,'LAB_DAEMON_FLAGS_MISMATCH')
    require(state['cgroup']=='0::'+LAB_CGROUP+'/supervisor','LAB_CGROUP_MISMATCH')
    require(state['limits']=={'memory.max':'3221225472','cpu.max':'150000 100000',
                               'memory.swap.max':'0','pids.max':'768'},'LAB_RESOURCE_LIMIT_MISMATCH')
    require(state['sockets']==[True,True] and not state['hidden_visible'] and not state['nonempty_hidden'],'PRODUCTION_PATH_VISIBLE')
    require(state['ipv4_default'] is False and state['ipv6_default'] is False,'LAB_DEFAULT_ROUTE_REFUSED')

def boundary_state():
    def root_socket(path):
        st=Path(path).lstat()
        return stat.S_ISSOCK(st.st_mode) and st.st_uid==0 and not st.st_mode&0o002
    def namespaces(pid):return {k:os.readlink('/proc/'+pid+'/ns/'+k) for k in ('mnt','net','pid')}
    cgroup=Path('/sys/fs/cgroup'+LAB_CGROUP)
    ipv4=Path('/proc/net/route').read_text().splitlines()[1:]
    ipv6=Path('/proc/net/ipv6_route').read_text().splitlines()
    root_file(Path('/usr/bin/dockerd'),256*1024*1024)
    daemon=Path('/usr/bin/dockerd').stat();pid1=Path('/proc/1/exe').stat()
    return {'pid1':Path('/proc/1/comm').read_text().strip(),
            'daemon_executable':(daemon.st_dev,daemon.st_ino)==(pid1.st_dev,pid1.st_ino),
            'argv':Path('/proc/1/cmdline').read_bytes().rstrip(b'\0').decode().split('\0'),
            'self_ns':namespaces('self'),'pid1_ns':namespaces('1'),
            'cgroup':Path('/proc/1/cgroup').read_text().strip(),
            'limits':{k:(cgroup/k).read_text().strip() for k in ('memory.max','cpu.max','memory.swap.max','pids.max')},
            'sockets':[root_socket(p) for p in ('/run/lab.sock','/run/lab-engine/containerd/containerd.sock')],
            'hidden_visible':[p for p in HIDDEN if os.path.lexists(p)],
            'nonempty_hidden':[p for p in EMPTY if os.path.lexists(p) and
                               (Path(p).is_symlink() or not Path(p).is_dir() or any(Path(p).iterdir()))],
            'ipv4_default':any(line.split()[1]=='00000000' for line in ipv4),
            'ipv6_default':any(line.split()[0]=='0'*32 and line.split()[1]=='00' and line.split()[-1]!='lo' for line in ipv6),
            'interfaces':{line.split(':',1)[0].strip() for line in Path('/proc/net/dev').read_text().splitlines()[2:]}}

def observe_lab():
    # Verify same-host private namespaces before any Docker command; never
    # accept the production daemon or a generic Docker context.
    state=boundary_state();validate_boundary(state)
    require(not cmd('ps','-a','--format','{{.ID}}',capture=True).strip(),'LAB_CONTAINER_ALREADY_EXISTS')
    info=docker_json('info','--format','{{json .}}')
    root=Path(info['DockerRootDir'])
    require(root==LAB_ROOT/'store' and root.is_dir() and not root.is_symlink() and
            root.stat().st_uid==0 and not root.stat().st_mode&0o022 and
            re.fullmatch(r'[a-zA-Z0-9:-]{16,128}',info['ID']),'LAB_DOCKER_STORAGE_OR_ID_INVALID')
    allowed={'lo'}
    for network in cmd('network','ls','--no-trunc','--format','{{.ID}}',capture=True).decode().splitlines():
        require(HEX.fullmatch(network),'LAB_NETWORK_ID_INVALID')
        records=docker_json('network','inspect',network)
        require(type(records) is list and len(records)==1 and records[0]['Id']==network,'LAB_NETWORK_ID_INVALID')
        item=records[0]
        require(not item['Containers'],'LAB_NETWORK_HAS_PEERS')
        if item['Name'] in ('host','none'):
            require(item['Driver']==('host' if item['Name']=='host' else 'null'),'LAB_BUILTIN_NETWORK_INVALID')
        else:
            require(item['Driver']=='bridge' and item['Internal'] is True and
                    (item.get('Labels') or {}).get('usd.migration.disposable')=='true' and
                    re.fullmatch(r'usd-migration-rehearsal-[0-9]+-[0-9]+',item['Name']),
                    'UNREVIEWED_LAB_NETWORK')
            allowed.add('br-'+network[:12])
    require(state['interfaces']<=allowed and 'lo' in state['interfaces'],'UNREVIEWED_LAB_INTERFACE')
    # No previous private restored data may persist before a new rehearsal.
    require(not cmd('volume','ls','--format','{{.Name}}',capture=True).strip(),'LAB_VOLUME_ALREADY_EXISTS')
    identity=digest({'daemon':info['ID'],'machine':Path('/etc/machine-id').read_text().strip(),
                     'docker_root':str(root),'namespaces':state['self_ns'],'limits':state['limits'],'cgroup':state['cgroup']})
    return identity,root

def root_file(path,maximum):
    for parent in reversed(path.parents):
        s=parent.lstat();require(stat.S_ISDIR(s.st_mode) and s.st_uid==0 and not s.st_mode&0o022,'UNTRUSTED_PARENT')
    initial=path.lstat()
    require(stat.S_ISREG(initial.st_mode) and initial.st_uid==0 and not initial.st_mode&0o022 and
            initial.st_nlink==1 and 0<initial.st_size<=maximum,'UNTRUSTED_FILE')
    return initial

@contextlib.contextmanager
def archive_file(path):
    initial=root_file(path,64*1024**3)
    require(not initial.st_mode&0o077,'ARCHIVE_NOT_PRIVATE')
    identity=lambda s:(s.st_dev,s.st_ino,s.st_size,s.st_ctime_ns,s.st_mtime_ns,s.st_mode,s.st_uid)
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC)
    with os.fdopen(fd,'rb') as f:
        require(identity(os.fstat(f.fileno()))==identity(initial),'ARCHIVE_CHANGED_OPEN')
        yield f
        require(identity(os.fstat(f.fileno()))==identity(initial) and identity(path.lstat())==identity(initial),'ARCHIVE_CHANGED')

def stream_hash(f):
    f.seek(0);h=hashlib.sha256()
    for block in iter(lambda:f.read(1024*1024),b''):h.update(block)
    f.seek(0);return h.hexdigest()

def check_pair(archive,media,permit,tar=None):
    archive.seek(0)
    require(archive.read(5)==b'PGDMP','NOT_POSTGRES_CUSTOM_ARCHIVE')
    require(stream_hash(archive)==permit['archive_sha'] and stream_hash(media)==permit['media_manifest_sha'],'PAIRED_BACKUP_SHA_MISMATCH')
    raw=media.read(4097);media.seek(0)
    require(len(raw)<=4096,'PAIR_MANIFEST_TOO_LARGE')
    expected={permit['archive_sha']+'  postgres.dump',permit['media_sha']+'  rustfs.tar'}
    try:lines=raw.decode('ascii').splitlines()
    except UnicodeError:raise Block('PAIR_MANIFEST_INVALID')
    require(len(lines)==2 and set(lines)==expected,'PAIR_MANIFEST_CONTENT_MISMATCH')
    if tar is not None:require(stream_hash(tar)==permit['media_sha'],'RUSTFS_TAR_SHA_MISMATCH')
    # Actual byte check (if present) is NOT RustFS restore proof.
    return tar is not None

def image_record(identity):
    result=docker_json('image','inspect',identity)
    require(type(result) is list and len(result)==1 and result[0]['Id']==identity,'PINNED_LOCAL_IMAGE_MISSING')
    return result[0]

def check_images(permit,plan,planner):
    images=permit['images']
    for service,key in (('api','new_api'),('frontend','new_frontend')):
        record=image_record(images[key])
        # Private daemon receives Docker save/load of the verified content IDs.
        # Save/load may omit registry RepoDigests; permit v2 binds host proof
        # to exact image ID, and the host independently verifies signature.
        refs=record.get('RepoDigests') or []
        if permit['version']==1 or refs:
            require(planner['image_identity']([record],service,plan['oci'],plan['new']['commit'])==images[key],'CANDIDATE_OCI_IDENTITY_MISMATCH')
        else:require(record['Config']['Labels']['org.opencontainers.image.revision']==plan['new']['commit'],'CANDIDATE_REVISION_MISMATCH')
    for service in ('api','frontend'):
        old=image_record(images['old_'+service])
        require(old['Config']['Labels']['org.opencontainers.image.revision']==plan['old']['commit'] and
                (any(r.startswith('ghcr.io/kolyagazha89/usd-2.0-'+service+'@sha256:') for r in (old.get('RepoDigests') or [])) or (permit['version']==2 and not old.get('RepoDigests'))),'OLD_IMAGE_IDENTITY_MISMATCH')
    postgres=image_record(images['postgres'])
    require(any(r.startswith(('postgres@sha256:','docker.io/library/postgres@sha256:')) for r in (postgres.get('RepoDigests') or [])) or (permit['version']==2 and not postgres.get('RepoDigests')),'PG_IMAGE_NOT_OFFICIAL_PIN')
    # Exact OCI signatures are verified by the production preflight, not
    # by local image metadata or the archive-only operator permit.

def readiness(root,archive):
    kb=os.fstat(archive.fileno()).st_size
    available=next(int(line.split()[1])*1024 for line in Path('/proc/meminfo').read_text().splitlines() if line.startswith('MemAvailable:'))
    require(available>=1536*1024**2 and shutil.disk_usage(root).free>6*kb+2*1024**3,'LAB_CAPACITY_INSUFFICIENT')

def wait_ready(container,probe,seconds=120,diagnostics=None):
    deadline=time.monotonic()+seconds;last=None
    while time.monotonic()<deadline:
        try:
            cmd('exec',container,*probe,timeout=10)
            return
        except subprocess.CalledProcessError as exc:
            last=(diagnostics or {}).get(exc.returncode,'CONTAINER_EXEC_FAILED');time.sleep(2)
        except subprocess.TimeoutExpired:last='PROBE_TIMEOUT';time.sleep(2)
    raise Block('LAB_SERVICE_NOT_READY'+('_'+last if diagnostics is not None and last else ''))

def smoke_api(image,network,dburl,name,revision):
    # No production env file, no public ports/host mounts, no credentials,
    # no external integrations. Discard logs/body (may contain private data).
    env={'NODE_ENV':'production','PORT':'3000','DATABASE_URL':dburl,
         'JWT_SECRET':secrets.token_hex(32),'JWT_ISSUER':'usd-2.0-api','JWT_AUDIENCE':'usd-2.0-client',
         'AUTH_COOKIE_NAME':'usd_refresh_token','AUTH_COOKIE_SECURE':'true','TRUST_PROXY_HOPS':'1',
         # The actual production build validates its public *link origin* at
         # constructor startup. These exact owner-approved URLs are inert link
         # labels here: the private lab has no default route and the per-replay
         # Docker network is internal, with no production credentials/services.
         'CORS_ORIGINS':'https://usd-russia.ru','CSRF_TRUSTED_ORIGINS':'https://usd-russia.ru',
         'FRONTEND_URL':'https://usd-russia.ru','API_PUBLIC_URL':'https://api.usd-russia.ru',
         'PUBLIC_API_URL':'https://api.usd-russia.ru',
         'S3_ENDPOINT':'http://no-storage.invalid:9000','S3_BUCKET':'archive-no-storage','S3_FORCE_PATH_STYLE':'true',
         'S3_ACCESS_KEY_ID':secrets.token_hex(16),'S3_SECRET_ACCESS_KEY':secrets.token_hex(32),
         'MAIL_PROVIDER':'smtp','MAIL_ACCOUNT_ONLY':'true','SMTP_EGRESS_ALLOWED':'false',
         'MAIL_CRITICAL_STAGE_NOTICES_ENABLED':'false','PUSH_ENABLED':'false',
         **{k:'false' for k in ('USD_MARKET_PILOT_ENABLED','USD_MARKET_STOCK_OPERATIONS_ENABLED','USD_MARKET_PARTIAL_ISSUE_PLANNING_ENABLED','USD_MARKET_SYNTHETIC_OFFLINE_ENABLED','USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED','USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED','USD_MARKET_SHOPPER_SESSIONS',
              'USD_MARKET_SANDBOX_CHECKOUT_ENABLED','USD_MARKET_YOOKASSA_TEST_ENABLED',
              'USD_MARKET_COMMERCIAL_ENABLED','USD_MARKET_COMMERCIAL_CDEK_TRACKING_ENABLED',
              'USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED','USD_MARKET_COMMERCIAL_RECOVERY_ENABLED',
              'USD_MARKET_COMMERCIAL_REFUND_ENABLED','USD_MARKET_PROVIDER_TEST_FULFILLMENT_ENABLED',
              'USD_MARKET_PROVIDER_TEST_MULTI_REFUNDS_ENABLED','USD_MARKET_PROVIDER_TEST_POST_ISSUE_WRITE_ENABLED',
              'USD_MARKET_PROVIDER_TEST_REFUNDS_ENABLED','USD_MARKET_PROVIDER_TEST_RETURN_DISPOSITION_ENABLED',
              'USD_MARKET_PROVIDER_TEST_RETURN_INTAKE_ENABLED','USD_MARKET_PROVIDER_TEST_RETURN_REVIEW_ENABLED',
              'USD_MARKET_PROVIDER_TEST_SPLIT_REFUNDS_ENABLED','USD_MARKET_PROVIDER_TEST_SPLIT_SETTLEMENT_ENABLED')}}
    flags=[item for k,v in env.items() for item in ('-e',k+'='+v)]
    try:
        cmd('run','-d','--pull','never','--name',name,'--network',network,'--memory=896m','--memory-swap=896m',
            '--cap-drop=ALL','--security-opt=no-new-privileges','--log-driver=none',*flags,image,'node','dist/main.js')
        wait_ready(name,['node','-e',SMOKE_JS,json.dumps(SMOKE),revision],diagnostics=SMOKE_EXIT_CODES)
    finally:
        # Cleanup failure blocks proof; existence checked with exact name.
        if cmd('ps','-a','--filter','name=^/'+name+'$','--format','{{.Names}}',capture=True).strip():
            cmd('rm','-f','-v',name)

def smoke_frontend(image,name,revision):
    # Static asset readiness only; no app/network exposure.
    try:
        cmd('run','-d','--pull','never','--name',name,'--network','none','--memory=128m','--memory-swap=128m',
            '--security-opt=no-new-privileges','--log-driver=none',image)
        wait_ready(name,['wget','-q','-O','/dev/null','http://127.0.0.1/index.html'])
        payload=cmd('exec',name,'wget','-q','-O','-','http://127.0.0.1/usd-release.json',capture=True)
        require(json.loads(payload).get('revision')==revision,'FRONTEND_REVISION_MISMATCH')
    finally:
        if cmd('ps','-a','--filter','name=^/'+name+'$','--format','{{.Names}}',capture=True).strip():
            cmd('rm','-f','-v',name)

def rehearse(archive,media,permit,plan,profile,tar=None):
    before,after=profile['manifests_from_plan'](plan)
    nonce=secrets.randbelow(10**12)
    network=f'usd-migration-rehearsal-{int(time.time())}-{nonce}'
    db=network+'-db';volume=network+'-data';api=network+'-api';migration=network+'-migrate';frontend=network+'-front'
    password=secrets.token_hex(24)
    dburl=f'postgresql://usd:{password}@{db}:5432/usd?schema=public'
    created=[]
    # Unlike blindly reusing an existing volume, refuse any exact name collision.
    require(not cmd('network','ls','--filter','name=^'+network+'$','--format','{{.Name}}',capture=True).strip(),'LAB_NAME_COLLISION')
    require(not cmd('volume','ls','--filter','name=^'+volume+'$','--format','{{.Name}}',capture=True).strip(),'LAB_NAME_COLLISION')
    for name in (db,api,migration,frontend):
        require(not cmd('ps','-a','--filter','name=^/'+name+'$','--format','{{.Names}}',capture=True).strip(),'LAB_NAME_COLLISION')
    stage='NETWORK_CREATE'
    failed=None
    try:
        cmd('network','create','--internal','--label','usd.migration.disposable=true',network);created.append(('network',network))
        stage='VOLUME_CREATE';cmd('volume','create','--label','usd.migration.disposable=true',volume);created.append(('volume',volume))
        created.append(('container',db))
        stage='POSTGRES_START';cmd('run','-d','--pull','never','--name',db,'--network',network,'--network-alias',db,
            '--memory=512m','--memory-swap=512m','--log-driver=none','--security-opt=no-new-privileges',
            '--mount',f'type=volume,source={volume},target=/var/lib/postgresql',
            '-e','POSTGRES_USER=usd','-e','POSTGRES_DB=usd','-e','POSTGRES_PASSWORD='+password,
            '--label','usd.migration.disposable=true',permit['images']['postgres'])
        stage='POSTGRES_READY';wait_ready(db,['pg_isready','-h','127.0.0.1','-U','usd','-d','usd'])
        # Existing trusted helper checks exact isolated network and sole DB peer,
        # container label, mount, volume; no production name is accepted.
        def checked_db():return profile['CHECK']['DisposableDatabase'](db,command=DOCKER)
        stage='POSTGRES_IDENTITY';d=checked_db()
        require(d.json("SELECT to_json(current_setting('server_version_num'))").startswith('18'),'NOT_PG18')
        archive.seek(0)
        stage='POSTGRES_RESTORE';cmd('exec','-i',db,'pg_restore','--exit-on-error','--no-owner','--no-acl','-U','usd','-d','usd',stdin=archive,timeout=1800)
        stage='SOURCE_BASELINE';baseline=profile['capture_before'](checked_db(),before,after)
        source_verified=False
        if permit['version']==2:
            stage='SOURCE_LOGICAL_RECEIPT';require(profile['logical_receipt'](checked_db(),baseline)==permit['source_sha'],'SOURCE_TO_RESTORED_LOGICAL_PROOF_MISMATCH')
            source_verified=True
        stage='OLD_API_BASELINE_SMOKE';smoke_api(permit['images']['old_api'],network,dburl,api,plan['old']['commit'])
        stage='OLD_API_BASELINE_CHECK';require(profile['capture_before'](checked_db(),before,after)==baseline,'OLD_API_CHANGED_BASELINE')
        created.append(('container',migration))
        stage='MIGRATE_RESTORE';cmd('run','--rm','--pull','never','--name',migration,'--network',network,'--memory=512m','--memory-swap=512m',
            '--cap-drop=ALL','--security-opt=no-new-privileges','--log-driver=none',
            '-e','DATABASE_URL='+dburl,'--entrypoint','/app/node_modules/.bin/prisma',permit['images']['new_api'],
            'migrate','deploy','--config','/app/prisma7.config.ts',timeout=1800)
        stage='MIGRATED_SEMANTICS';result=profile['verify_after'](checked_db(),baseline,before,after)
        for key in ('new_api','old_api'):
            stage=key.upper()+'_MIGRATED_SMOKE';smoke_api(permit['images'][key],network,dburl,api,plan['new' if key.startswith('new') else 'old']['commit'])
            stage=key.upper()+'_MIGRATED_CHECK';require(profile['verify_after'](checked_db(),baseline,before,after)==result,'API_CHANGED_MIGRATED_BASELINE')
        for key in ('new_frontend','old_frontend'):
            stage=key.upper()+'_STATIC_SMOKE';smoke_frontend(permit['images'][key],frontend,plan['new' if key.startswith('new') else 'old']['commit'])
        stage='PAIR_REVERIFY';media_bytes=check_pair(archive,media,permit,tar)
        outcome={'outcome':'ARCHIVE_REHEARSAL_ONLY_NO_ADMISSION','plan_sha':digest(plan),
                 'archive_sha':permit['archive_sha'],'media_sha':permit['media_sha'],'media_manifest_sha':permit['media_manifest_sha'],
                 'source_verified':source_verified,'source_sha':permit.get('source_sha'),'semantic':result,'unauthenticated_routes':SMOKE,'static_frontend_readiness':True,'live_apply_allowed':False,
                 'media_bytes_verified':media_bytes,'media_restore_verified':False,'image_signature_verified':False,'authenticated_acl_verified':False}
    except BaseException as exc:
        # Never pass Docker args, database output or raw exceptions to the host.
        inner=str(exc) if isinstance(exc,Block) and re.fullmatch(r'[A-Z][A-Z0-9_]{2,100}',str(exc)) else 'TIMEOUT' if isinstance(exc,subprocess.TimeoutExpired) else 'COMMAND_FAILED' if isinstance(exc,subprocess.CalledProcessError) else 'CHECK_FAILED'
        failed=stage+'_'+inner
        raise Block(failed) from None
    finally:
        # Named resources have random names; remove only objects from this
        # invocation. Failed cleanup is never represented as success.
        failures=[]
        for kind,name in reversed(created):
            try:
                if kind=='container':
                    if cmd('ps','-a','--filter','name=^/'+name+'$','--format','{{.Names}}',capture=True).strip():
                        cmd('rm','-f','-v',name)
                else:cmd(kind,'rm',name)
            except Exception:failures.append(name)
        require(not failures,('CLEANUP_REQUIRED_AFTER_'+stage) if failed else 'LAB_CLEANUP_REQUIRED')
    return outcome

def main(argv):
    diagnostic_only=Path(__file__)==DIAGNOSTIC_INSTALL
    require(os.geteuid()==0 and sys.flags.isolated==1 and (diagnostic_only or Path(__file__)==INSTALL/'reviewed-market-archive.py'),'ROOT_REVIEWED_INSTALL_REQUIRED')
    # Separate diagnostic executable cannot load images or amend installed
    # controller package. It runs only the exact existing archive-only permit.
    if diagnostic_only:require(len(argv)==2 and argv[0]=='rehearse','DIAGNOSTIC_ONLY_REHEARSAL_REQUIRED')
    require(argv==['probe'] or (len(argv)==6 and argv[0] in ('image-check','image-load') and len(set(argv[1:]))==5 and all(IMAGE.fullmatch(x) for x in argv[1:])) or (len(argv)==2 and argv[0] in ('preflight','rehearse') and re.fullmatch(r'[a-f0-9]{32}',argv[1])),'USAGE: probe | image-check|image-load FIVE_IDS | preflight|rehearse NONCE')
    require(not any(k.startswith(('DOCKER_','COMPOSE_','LD_','PYTHON','OPENSSL_')) for k in os.environ),'UNTRUSTED_CONTEXT')
    root_file(Path(__file__),1024*1024)
    root_file(Path('/usr/bin/docker'),256*1024*1024)
    if argv[0] in ('probe','image-check','image-load'):
        os.environ.clear();os.environ.update(ENV)
        lab,root=observe_lab()
        if argv[0]!='probe':
            if argv[0]=='image-load':cmd('image','load',stdin=sys.stdin.buffer,timeout=600)
            for i in argv[1:]:image_record(i)
            require(observe_lab()[0]==lab,'LAB_IDENTITY_CHANGED')
        print(canonical({'outcome':'LAB_READINESS_NO_ADMISSION','lab':lab,
                         'docker_free_bytes':shutil.disk_usage(root).free,
                         'live_apply_allowed':False}).decode())
        return 0
    folder=ROOT/argv[1]
    paths={name:INSTALL/name for name in ('reviewed-market-archive.py','reviewed-complex-plan.py','reviewed-market-profile.py','rehearse-schema-data-check.py')}
    for path in paths.values():root_file(path,1024*1024)
    for path in (folder/'plan.json',folder/'permit.json',folder/'permit.sig',KEY):
        info=root_file(path,1024*1024)
        if path!=KEY:require(not info.st_mode&0o077,'PRIVATE_PLAN_REQUIRED')
    os.environ.clear();os.environ.update(ENV)
    planner=runpy.run_path(str(paths['reviewed-complex-plan.py']))
    profile=runpy.run_path(str(paths['reviewed-market-profile.py']))
    plan=planner['decode_json']((folder/'plan.json').read_bytes(),canonical_only=True)
    raw=(folder/'permit.json').read_bytes();permit=planner['decode_json'](raw,maximum=4096,canonical_only=True)
    planner['verify_ed25519'](raw,(folder/'permit.sig').read_bytes(),KEY.read_bytes())
    lab,root=observe_lab()
    validate_scope(permit,plan,hashlib.sha256(paths['reviewed-market-profile.py'].read_bytes()).hexdigest(),lab,int(time.time()))
    require(permit['nonce']==argv[1],'ARCHIVE_NONCE_MISMATCH')
    profile['manifests_from_plan'](plan);check_images(permit,plan,planner)
    with contextlib.ExitStack() as stack:
        archive=stack.enter_context(archive_file(folder/'postgres.dump'))
        media=stack.enter_context(archive_file(folder/'SHA256SUMS'))
        tar=stack.enter_context(archive_file(folder/'rustfs.tar')) if os.path.lexists(folder/'rustfs.tar') else None
        media_bytes=check_pair(archive,media,permit,tar);readiness(root,archive)
        if argv[0]=='preflight':
            outcome={'outcome':'LAB_PREFLIGHT_ONLY_NO_ADMISSION','plan_sha':digest(plan),'lab':lab,
                     'archive_sha':permit['archive_sha'],'media_sha':permit['media_sha'],'media_manifest_sha':permit['media_manifest_sha'],
                     'live_apply_allowed':False,'archive_restored':False,'media_bytes_verified':media_bytes,'media_restore_verified':False,
                     'image_signature_verified':False}
        else:outcome=rehearse(archive,media,permit,plan,profile,tar)
    print(canonical(outcome).decode())
    return 0

if __name__=='__main__':
    try:sys.exit(main(sys.argv[1:]))
    except Block as exc:print(str(exc),file=sys.stderr)
    except Exception:print('LAB_CHECK_FAILED_NO_ADMISSION',file=sys.stderr)
    sys.exit(1)
