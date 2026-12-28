#!/usr/bin/python3 -I
"""Exact, read-only complex-bundle review planning. Never admits production SQL.

Only the installed root-owned version may inspect the existing local Git/Docker
state and remote main. No Git hydration, image pull, DB connection, production
mutation, lock creation, approvals, receipts, or deployment-state writes.
Optional Ed25519 verification authenticates a PLAN-ONLY document, not a release.
"""
import base64
import binascii
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import selectors
import signal
import stat
import subprocess
import sys
import time

PROFILE='studio-841-dormant-v1'
OLD='3a920f8b85b9fc7368bdfc96a31d57e5484f7b69'
NEW='fc80a81e9aadf204efd586481d784e51c527bb7e'
OLD_TREE='7e800ffb506beeb4d10d6d91f2be6d51d2fadc19'
NEW_TREE='f922376b7a9271b198a45e5ba3e464715b0610c2'
OLD_PRISMA='99e85d8aa8dbc86d0fd9f3ba078f5a9d15cee0cf'
NEW_PRISMA='27d6f5418b8e69c18943ce4d03b46797bb0c8017'
OLD_MANIFEST='1a49ce2650e932691ecf029a42c5eb05c8f82333e6c5885cce933e485699f036'
NEW_MANIFEST='674505ada7719ece3a0b6322a5371219edbae2c3cfc84697785f2a8a17663a7f'
OLD_SCHEMA='82e5f937929eb487b651393fb6e33951eb417d0e03671b100a54a31e38200688'
NEW_SCHEMA='3f6ff7f24a536d5b006377f2935f13190b019277944bbe3faed44a3decddf0b4'
CONFIG_SHA='0b1f514d44e776296ba4a1d1fdb02752656486ff335497652f40f49e66392f8f'
LOCK_SHA='99836963713b4f5b269ad49af0ed3d7b0b2e336115c2f92dc9ac683d139d0900'
SEEDS={'seed.ts':'86f1f87ec73ea03caf0cd51e8c164f342d7540434ec29e414739d13930bbade5',
       'test-seed.ts':'4d0eabe932a152a5c4a8e69335311e43bc6edf3109cce64fc002036d6250a139'}
ADDED={
 '20261225200000_studio_catalog_projection':'ff8adf619ec5bf8f1ec4e570744cf31778c07cf94f4cf64c6c62985e2a68d245',
 '20261225210000_studio_registry_authority':'25b573ad78b490932949b39651cc327eea412eb5fb3b343a3cb9a99993f7eee4',
 '20261225220000_studio_canonical_admission':'010fbe909c15723ef9b3a0e86d62f4ca704506bcd3782932d40564db015b09b7',
 '20261225230000_studio_social_feed':'c79bdafccaef4efd12911681c2a522c57ade31c3b7ae22afd3dccc626959e296',
 '20261225235000_studio_portfolio_stage':'98fe4193299d20250470c6aa925bf8c06dad58f7554bfad48e86c7ee5ae4bc05',
 '20261226000000_studio_portfolio_authority':'7501723b8f4d1cb8467cc0f36b03c8974a32586bdd912e563f1c80b99b7e31f0',
 '20261226001000_studio_portfolio_feed':'ccc32f6ccf85e5ef425f55e631ee1ee6dca7b29c610c1539987e6652b5a92c59',
}
OCI={
 'api':'ghcr.io/kolyagazha89/usd-2.0-api@sha256:e24da73f55fd6845d17207dc4d484a4c07ac1c9ae49ad5a84f11f10367d9d121',
 'frontend':'ghcr.io/kolyagazha89/usd-2.0-frontend@sha256:9b53b5a42a2d0f23228479d68b1cfb2fb52f9211429d5b831576d262ad33e580',
}
REPO='https://github.com/kolyagazha89/Usd-2.0.git'
SOURCE=Path('/opt/usd-release-source')
INSTALLED=Path('/usr/local/libexec/usd-reviewed-schema-plan')
LOCK=Path('/run/lock/usd-home-deploy.lock')
KEY=Path('/etc/usd-deployer/reviewed-signers/bundle-plan-ed25519.pem')
PERMIT_DIR=Path('/var/lib/usd-deployer/reviewed/plans/studio-841')
PERMIT_PURPOSE='usd.reviewed-schema.plan-only.v1'
SIGNED_PLAN_ONLY='SIGNATURE_CHECKED_PLAN_ONLY_NO_ADMISSION'
MAX_PERMIT_AGE=7200
SHA=re.compile(r'[0-9a-f]{40}')
HEX=re.compile(r'[0-9a-f]{64}')
IMAGE_ID=re.compile(r'sha256:[0-9a-f]{64}')
MIGRATION_NAME=re.compile(r'[0-9]{14}_[a-z0-9_]+')
# Fixed known safety checklist, not predicates from the manifest or candidate.
REQUIREMENTS=[
 'INDEPENDENT_SIGNED_OCI_PROOF','EXACT_MAIN_CI','HOST_DB_IDENTITY_AND_HISTORY',
 'WRITER_QUIESCENCE','FRESH_INDEPENDENT_PG18_AND_RUSTFS_BACKUP',
 'EXACT_REAL_ARCHIVE_RESTORE_AND_ROLLBACK_PROOF','DURABLE_OPERATOR_AUTHORIZATION',
 'REVIEWED_LIVE_CONTROLLER_AND_RECOVERY',
]


class Refused(ValueError):
    """Fixed, non-sensitive failure reason."""


def require(condition,reason):
    if not condition:raise Refused(reason)


def sha256(data):return hashlib.sha256(data).hexdigest()


def canonical(obj):
    return json.dumps(obj,sort_keys=True,separators=(',',':'),ensure_ascii=True,allow_nan=False).encode('ascii')


def unique_pairs(items):
    result={}
    for key,value in items:
        require(key not in result,'Duplicate JSON field')
        result[key]=value
    return result


def decode_json(raw,maximum=1024*1024,canonical_only=False):
    require(isinstance(raw,bytes) and 0<len(raw)<=maximum,'Invalid JSON length')
    try:
        value=json.loads(raw,object_pairs_hook=unique_pairs,parse_constant=lambda _:(_ for _ in ()).throw(Refused('Invalid JSON number')))
    except (ValueError,TypeError,UnicodeDecodeError,RecursionError) as exc:
        raise Refused('Invalid JSON document') from exc
    if canonical_only:
        require(canonical(value)==raw,'Noncanonical JSON document')
    return value


def run(*args,maximum=16*1024*1024,pass_fds=(),timeout=60):
    # No inherited shell, Git config/trust/context, arbitrary hooks or proxies.
    env={'PATH':'/usr/bin:/bin','HOME':'/root','LANG':'C','LC_ALL':'C',
         'GIT_CONFIG_NOSYSTEM':'1','GIT_CONFIG_GLOBAL':'/dev/null',
         'GIT_TERMINAL_PROMPT':'0','GIT_NO_LAZY_FETCH':'1','GIT_OPTIONAL_LOCKS':'0',
         'OPENSSL_CONF':'/dev/null'}
    deadline=time.monotonic()+timeout
    with subprocess.Popen(args,stdin=subprocess.DEVNULL,env=env,cwd='/',
        stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,pass_fds=pass_fds,start_new_session=True) as proc:
        completed=False
        try:
            output=bytearray()
            with selectors.DefaultSelector() as selector:
                selector.register(proc.stdout,selectors.EVENT_READ)
                while True:
                    remaining=deadline-time.monotonic()
                    require(remaining>0 and selector.select(remaining),'Trusted read-only command timed out')
                    chunk=os.read(proc.stdout.fileno(),min(65536,maximum+1-len(output)))
                    if not chunk:break
                    output.extend(chunk)
                    require(len(output)<=maximum,'Trusted read-only command output exceeded bound')
            status=proc.wait(timeout=max(0.001,deadline-time.monotonic()))
            completed=True
            require(status==0,'Trusted read-only command refused')
            return bytes(output)
        finally:
            # If output/timeout verification interrupted the command, reap only
            # this process group before returning. Do not poll/reap the parent
            # first: a child may still hold stdout even if its parent exited.
            if not completed:
                try:os.killpg(proc.pid,signal.SIGKILL)
                except ProcessLookupError:pass
                proc.wait()


class GitObjects:
    """Only locally present SHA-1 Git objects are read; no lazy fetch or checkout."""
    def __init__(self,gitdir):
        self.gitdir=Path(gitdir)
        raw=self.git('cat-file','--batch-all-objects','--batch-check=%(objectname) %(objecttype) %(objectsize)',
                     maximum=64*1024*1024)
        self.inventory={}
        for line in raw.decode('ascii').splitlines():
            parts=line.split()
            require(len(parts)==3 and SHA.fullmatch(parts[0]) and parts[1] in ('blob','tree','commit','tag')
                    and parts[2].isdecimal() and parts[0] not in self.inventory,'Invalid local Git inventory')
            self.inventory[parts[0]]=(parts[1],int(parts[2]))

    def git(self,*args,maximum=8*1024*1024):
        # Even if the installed Git lacks NO_LAZY_FETCH behavior, all protocol
        # transport is prohibited for local object commands and missing objects
        # are refused before cat-file; exact local hashes independently checked.
        return run('/usr/bin/git','--no-replace-objects','--git-dir',str(self.gitdir),
                   '-c','protocol.allow=never','-c','protocol.https.allow=never',
                   '-c','protocol.http.allow=never','-c','protocol.file.allow=never',
                   '-c','protocol.ext.allow=never','-c','protocol.ssh.allow=never',
                   *args,maximum=maximum)

    def object(self,oid,kind,maximum=2*1024*1024):
        require(isinstance(oid,str) and SHA.fullmatch(oid) and kind in ('blob','tree','commit'),'Invalid Git object request')
        metadata=self.inventory.get(oid)
        require(metadata is not None and metadata[0]==kind and metadata[1]<=maximum,'Required exact Git object not available locally')
        data=self.git('cat-file',kind,oid,maximum=maximum)
        require(len(data)==metadata[1] and hashlib.sha1(f'{kind} {len(data)}\0'.encode('ascii')+data).hexdigest()==oid,
                'Local Git object bytes do not match exact object ID')
        return data

    def commit_tree(self,commit):
        data=self.object(commit,'commit')
        line=data.split(b'\n',1)[0].decode('ascii')
        require(line.startswith('tree ') and SHA.fullmatch(line[5:]),'Malformed exact Git commit')
        return line[5:]

    def entries(self,oid):
        data=self.object(oid,'tree'); result={}; cursor=0
        while cursor<len(data):
            mode_end=data.find(b' ',cursor)
            name_end=data.find(b'\0',mode_end+1)
            require(mode_end>cursor and name_end>mode_end+1 and name_end+21<=len(data),'Malformed exact Git tree')
            mode=data[cursor:mode_end].decode('ascii')
            name=data[mode_end+1:name_end].decode('utf-8')
            require(name not in ('','.','..') and '/' not in name and name not in result,'Invalid Git tree entry')
            result[name]=(mode,data[name_end+1:name_end+21].hex())
            cursor=name_end+21
        return result

    @staticmethod
    def select(entries,name,mode):
        entry=entries.get(name)
        require(entry is not None and entry[0]==mode,'Required exact Prisma source file/tree missing or not regular')
        return entry[1]

    def snapshot_commit(self,commit,expected_tree):
        require(self.commit_tree(commit)==expected_tree,'Exact source commit/tree mismatch')
        return self.snapshot_tree(expected_tree,commit)

    def snapshot_tree(self,tree,commit):
        # This method is also used against source-only test tree objects; the
        # installed CLI always uses snapshot_commit, never a caller-provided SHA.
        root=self.entries(tree);backend_tree=self.select(root,'backend','40000')
        backend=self.entries(backend_tree);prisma_tree=self.select(backend,'prisma','40000')
        prisma=self.entries(prisma_tree)
        require(set(prisma)=={'migrations','schema.prisma','seed.ts','test-seed.ts'},'Unexpected Prisma tree entry')
        migration_tree=self.entries(self.select(prisma,'migrations','40000'))
        require(len(migration_tree)<=1000,'Unexpected migration file count')
        lock=self.object(self.select(migration_tree,'migration_lock.toml','100644'),'blob')
        migrations=[];classifications={};total=0
        for name in sorted(set(migration_tree)-{'migration_lock.toml'}):
            require(MIGRATION_NAME.fullmatch(name),'Unexpected migration source name')
            folder=self.entries(self.select(migration_tree,name,'40000'))
            require(set(folder)=={'migration.sql'},'Unexpected migration directory contents')
            data=self.object(self.select(folder,'migration.sql','100644'),'blob')
            total+=len(data);require(total<=32*1024*1024,'Migration source bytes exceed reviewed bounds')
            migrations.append({'name':name,'sha256':sha256(data)})
            if name in ADDED:
                classifications[name]={
                    'dollar':b'$' in data,
                    'trigger_or_function':bool(re.search(rb'\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:CONSTRAINT\s+)?(?:FUNCTION|TRIGGER)\b',data,re.I)),
                    'backfill':bool(re.search(rb'\b(?:INSERT\s+INTO|UPDATE\s+"|DELETE\s+FROM|LOCK\s+TABLE)\b',data,re.I)),
                }
        return {
            'commit':commit,'tree':tree,'prisma_tree':prisma_tree,'migrations':migrations,
            'schema_sha256':sha256(self.object(self.select(prisma,'schema.prisma','100644'),'blob')),
            'config_sha256':sha256(self.object(self.select(backend,'prisma7.config.ts','100644'),'blob')),
            'lock_sha256':sha256(lock),
            'seeds':{name:sha256(self.object(self.select(prisma,name,'100644'),'blob')) for name in ('seed.ts','test-seed.ts')},
            'classifications':classifications,
        }


def migration_entries(rows,count,expected_digest):
    require(isinstance(rows,list) and len(rows)==count,'Reviewed migration manifest count mismatch')
    mapping={}
    for row in rows:
        require(isinstance(row,dict) and set(row)=={'name','sha256'} and isinstance(row['name'],str)
                and isinstance(row['sha256'],str) and MIGRATION_NAME.fullmatch(row['name'])
                and HEX.fullmatch(row['sha256']) and row['name'] not in mapping,'Invalid ordered migration entry')
        mapping[row['name']]=row['sha256']
    require(list(mapping)==sorted(mapping) and sha256(canonical(mapping))==expected_digest,
            'Historical/ordered migration manifest mismatch')
    return mapping


def build_plan(old,new):
    for snapshot,commit,tree,prisma,schema in (
            (old,OLD,OLD_TREE,OLD_PRISMA,OLD_SCHEMA),(new,NEW,NEW_TREE,NEW_PRISMA,NEW_SCHEMA)):
        require(isinstance(snapshot,dict) and set(snapshot)=={'commit','tree','prisma_tree','migrations','schema_sha256',
            'config_sha256','lock_sha256','seeds','classifications'},'Unexpected exact source snapshot fields')
        require((snapshot['commit'],snapshot['tree'],snapshot['prisma_tree'],snapshot['schema_sha256'],
                 snapshot['config_sha256'],snapshot['lock_sha256'])==(commit,tree,prisma,schema,CONFIG_SHA,LOCK_SHA),
                'Exact reviewed source, schema, config or lock mismatch')
    before=migration_entries(old['migrations'],118,OLD_MANIFEST)
    after=migration_entries(new['migrations'],125,NEW_MANIFEST)
    require(new['migrations'][:118]==old['migrations'] and
            {k:v for k,v in after.items() if k not in before}==ADDED and
            old['seeds']==new['seeds']==SEEDS,'Historical Prisma SQL or non-migration source changed')
    observed=new['classifications']
    require(not old['classifications'] and set(observed)==set(ADDED) and
            all(isinstance(v,dict) and set(v)=={'dollar','trigger_or_function','backfill'}
                and all(type(b) is bool for b in v.values()) for v in observed.values()),
            'Missing bounded SQL diagnostic classification')
    reasons=['COUNT_GT_3']
    for key,reason in (('dollar','DOLLAR_SQL'),('trigger_or_function','TRIGGER_OR_FUNCTION'),('backfill','BACKFILL')):
        if any(v[key] for v in observed.values()):reasons.append(reason)
    require(reasons==['COUNT_GT_3','DOLLAR_SQL','TRIGGER_OR_FUNCTION','BACKFILL'],'Unexpected exact complex diagnostic')
    # This classification is descriptive, not a SQL safety checker or allowlist.
    compact=lambda s:{k:v for k,v in s.items() if k!='classifications'}
    return {'protocol':1,'profile':PROFILE,'old':compact(old),'new':compact(new),'oci':dict(OCI),
            'classification':{'kind':'REVIEW_REQUIRED','reasons':reasons,'added_migrations':list(ADDED),
                              'diagnostic_only':True},
            'scope':{'plan_only':True,'live_apply':False,'feature_activation':False},
            'requirements':list(REQUIREMENTS)}


def plan_digest(plan):return sha256(canonical(plan))


def key_id(pem):
    require(isinstance(pem,bytes) and len(pem)<=512,'Invalid pinned public key size')
    lines=pem.splitlines()
    require(len(lines)>=3 and lines[0]==b'-----BEGIN PUBLIC KEY-----' and lines[-1]==b'-----END PUBLIC KEY-----',
            'Expected Ed25519 public key PEM')
    try:der=base64.b64decode(b''.join(lines[1:-1]),validate=True)
    except binascii.Error as exc:raise Refused('Invalid pinned public key encoding') from exc
    # RFC 8410 Ed25519 SubjectPublicKeyInfo: exact OID 1.3.101.112, no parameters.
    require(len(der)==44 and der.startswith(bytes.fromhex('302a300506032b6570032100')),'Expected Ed25519 SPKI key')
    return sha256(der)


def sealed_memory(label,data):
    # Anonymous RAM only; no files in /tmp, StateDirectory or operator paths.
    fd=os.memfd_create(label,os.MFD_CLOEXEC|os.MFD_ALLOW_SEALING)
    try:
        with os.fdopen(os.dup(fd),'wb') as stream:stream.write(data);stream.flush()
        os.lseek(fd,0,os.SEEK_SET)
        # Linux fcntl UAPI: some Python builds expose memfd but omit seal
        # names. Confirm the kernel actually applied all four seals.
        add_seals=getattr(fcntl,'F_ADD_SEALS',1033)
        get_seals=getattr(fcntl,'F_GET_SEALS',1034)
        seals=0x0f  # F_SEAL_SEAL | SHRINK | GROW | WRITE
        fcntl.fcntl(fd,add_seals,seals)
        require(fcntl.fcntl(fd,get_seals)&seals==seals,'Anonymous signature inputs could not be sealed')
        return fd
    except BaseException:
        os.close(fd);raise


def verify_ed25519(raw,signature,pem):
    key_id(pem)
    require(isinstance(signature,bytes) and len(signature)==64,'Invalid detached Ed25519 signature size')
    fds=[]
    try:
        for label,data in (('usd-plan-public',pem),('usd-plan-payload',raw),('usd-plan-signature',signature)):
            fds.append(sealed_memory(label,data))
        paths=[f'/proc/self/fd/{fd}' for fd in fds]
        run('/usr/bin/openssl','pkeyutl','-verify','-pubin','-inkey',paths[0],'-rawin','-in',paths[1],
            '-sigfile',paths[2],pass_fds=tuple(fds),maximum=1024,timeout=10)
    finally:
        for fd in fds:os.close(fd)


def verify_signed_plan(raw,signature,pem,plan,*,now=None):
    value=decode_json(raw,maximum=4096,canonical_only=True)
    require(isinstance(value,dict) and set(value)=={'protocol','purpose','profile','manifest_sha256','key_id','nonce',
                                                   'issued_at','not_before','expires'},'Unexpected signed plan permit fields')
    require(type(value['protocol']) is int and value['protocol']==1 and value['purpose']==PERMIT_PURPOSE
            and value['profile']==PROFILE and value['manifest_sha256']==plan_digest(plan)
            and value['key_id']==key_id(pem) and isinstance(value['nonce'],str)
            and re.fullmatch(r'[a-f0-9]{32}',value['nonce']),'Signed plan scope, source or trust key mismatch')
    current=int(time.time()) if now is None else now
    issued,start,end=value['issued_at'],value['not_before'],value['expires']
    require(all(type(v) is int for v in (issued,start,end)) and
            0<issued<=start<=current<end and 0<end-issued<=MAX_PERMIT_AGE,'Signed plan permit stale, future or outside reviewed lifetime')
    verify_ed25519(raw,signature,pem)
    # No nonce consumption or live approval implied. Replay protection belongs
    # to future writable durable controller using a distinct authorization.
    return SIGNED_PLAN_ONLY


def image_identity(items,service):
    require(service in OCI and isinstance(items,list) and len(items)==1 and isinstance(items[0],dict),'Invalid local image metadata')
    item=items[0];identity=item.get('Id'); refs=item.get('RepoDigests'); cfg=item.get('Config')
    repo=OCI[service].split('@')[0]
    require(isinstance(identity,str) and IMAGE_ID.fullmatch(identity) and isinstance(refs,list)
            and all(isinstance(ref,str) for ref in refs) and
            {ref for ref in refs if ref.startswith(repo+'@')}=={OCI[service]}
            and isinstance(cfg,dict) and isinstance(cfg.get('Labels'),dict)
            and cfg['Labels'].get('org.opencontainers.image.revision')==NEW,'Exact reviewed OCI digest, revision or image identity mismatch')
    return identity


def local_images():
    result={}
    for service,ref in OCI.items():
        identities=[]
        for name in (ref,ref.split('@')[0]+':'+NEW):
            raw=run('/usr/bin/docker','--host','unix:///var/run/docker.sock','image','inspect',name,maximum=1024*1024)
            identities.append(image_identity(decode_json(raw),service))
        require(identities[0]==identities[1],'Immutable candidate tag and digest differ')
        result[service]=identities[0]
    return result


def main_tip():
    # Direct exact HTTPS repository, cwd '/', no repository/global config,
    # no redirects or alternate transport. ls-remote doesn't hydrate objects.
    result=run('/usr/bin/git','-c','protocol.allow=never','-c','protocol.https.allow=always',
        '-c','http.followRedirects=false','-c','http.sslVerify=true','ls-remote','--exit-code',
        REPO,'refs/heads/main',maximum=4096,timeout=35)
    require(result==f'{NEW}\trefs/heads/main\n'.encode('ascii'),'Exact current main differs or cannot be verified')


def trusted(path,*,directory=False,private=False,executable=False):
    value=path.lstat()
    require(value.st_uid==0 and not value.st_mode&(0o077 if private else 0o022)
            and (stat.S_ISDIR(value.st_mode) if directory else stat.S_ISREG(value.st_mode))
            and (not executable or bool(value.st_mode&0o100)), 'Untrusted root-owned planner input')
    return value


def trusted_parents(path):
    for parent in reversed(path.parents):trusted(parent,directory=True)


def read_trusted(path,maximum,*,private=False):
    trusted_parents(path)
    initial=trusted(path,private=private)
    require(0<initial.st_size<=maximum,'Unexpected trusted input size')
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC)
    with os.fdopen(fd,'rb') as stream:
        first=os.fstat(stream.fileno())
        identity=lambda s:(s.st_dev,s.st_ino,s.st_uid,s.st_mode,s.st_size,s.st_mtime_ns,s.st_ctime_ns)
        require(identity(first)==identity(initial),'Trusted planner input changed while opening')
        value=stream.read(maximum+1)
        require(len(value)==initial.st_size and identity(os.fstat(stream.fileno()))==identity(initial)
                and identity(path.lstat())==identity(initial),'Trusted planner input changed while reading')
        return value


def check_lock():
    # Verify existing descriptor; never create/replace a lock file or write it.
    require(os.environ.get('USD_DEPLOY_LOCK_HELD')=='1','Existing deploy lock required')
    # /run/lock is commonly root-owned sticky 1777 on Ubuntu; that is safe
    # only for this known lock parent since sticky protects the root-owned file
    # from removal/replacement by unprivileged users.
    trusted_parents(LOCK.parent)
    lock_dir=LOCK.parent.lstat()
    require(stat.S_ISDIR(lock_dir.st_mode) and lock_dir.st_uid==0 and
            (not lock_dir.st_mode&0o022 or bool(lock_dir.st_mode&stat.S_ISVTX)),
            'Untrusted deploy lock directory')
    path=trusted(LOCK)
    fd=os.fstat(9)
    require((fd.st_dev,fd.st_ino)==(path.st_dev,path.st_ino)
            and os.readlink('/proc/self/fd/9')==str(LOCK),'Untrusted inherited deploy lock')
    fcntl.flock(9,fcntl.LOCK_EX|fcntl.LOCK_NB)


def check_root_install():
    require(os.geteuid()==0 and sys.flags.isolated==1 and Path(__file__)==INSTALLED,
            'Only independently reviewed root-installed isolated planner is accepted')
    require(not any(k.startswith(('GIT_','DOCKER_','COMPOSE_','COSIGN_','SIGSTORE_','TUF_','FULCIO_','REKOR_','LD_','OPENSSL_'))
                    for k in os.environ),'Untrusted tool/context override')
    for path in (INSTALLED,Path('/usr/bin/git'),Path('/usr/bin/docker'),Path('/usr/bin/openssl')):
        trusted_parents(path);trusted(path,executable=True)
    trusted_parents(SOURCE);trusted(SOURCE,directory=True);trusted(SOURCE/'.git',directory=True)
    trusted(SOURCE/'.git/config')
    for directory,folders,files in os.walk(SOURCE/'.git/objects',followlinks=False):
        trusted(Path(directory),directory=True)
        for folder in folders:trusted(Path(directory)/folder,directory=True)
        for file in files:trusted(Path(directory)/file)
    trusted(SOURCE/'.git/objects',directory=True)
    # No alternate Git object stores or config includes under the trust boundary.
    require(not os.path.lexists(SOURCE/'.git/objects/info/alternates') and
            not os.path.lexists(SOURCE/'.git/commondir'),'Unexpected Git object store indirection')
    raw=read_trusted(SOURCE/'.git/config',128*1024)
    require(not re.search(rb'^\s*\[\s*(?:include|includeif|url|credential|http|filter|diff|alias|protocol)\b',raw,re.I|re.M),
            'Unexpected local Git configuration overrides')
    check_lock()


def report(plan,permit_status):
    require(permit_status in ('NOT_PROVIDED',SIGNED_PLAN_ONLY),'Unknown plan signature state')
    return {'outcome':'REVIEW_PLAN_ONLY_NO_ADMISSION','plan':plan,'manifest_sha256':plan_digest(plan),
            'permit_status':permit_status,'live_apply_allowed':False,'candidate_image_signature_verified':False,
            'real_backup_rehearsed':False,'nonce_consumed':False,'production_evidence_verified':False}


def main(argv):
    require(argv in (['inspect',PROFILE],['inspect',PROFILE,'--verify-plan-signature']),
            'Only exact read-only Studio #841 inspect is supported')
    check_root_install()
    main_tip()
    git=GitObjects(SOURCE/'.git')
    plan=build_plan(git.snapshot_commit(OLD,OLD_TREE),git.snapshot_commit(NEW,NEW_TREE))
    images=local_images()
    permit_status='NOT_PROVIDED'
    if argv[-1]=='--verify-plan-signature':
        trusted(PERMIT_DIR,directory=True,private=True)
        permit=read_trusted(PERMIT_DIR/'permit.json',4096,private=True)
        signature=read_trusted(PERMIT_DIR/'permit.sig',64,private=True)
        pem=read_trusted(KEY,512)
        permit_status=verify_signed_plan(permit,signature,pem,plan)
        # Re-read trusted immutable evidence after slow crypto/source checks.
        require((permit,signature,pem)==(read_trusted(PERMIT_DIR/'permit.json',4096,private=True),
            read_trusted(PERMIT_DIR/'permit.sig',64,private=True),read_trusted(KEY,512)),'Signed plan inputs changed during inspection')
    main_tip()
    require(local_images()==images,'Candidate local image identities changed during inspection')
    check_lock()
    if argv[-1]=='--verify-plan-signature':
        # Reverify freshness and contents, no replay claim.
        require((permit,signature,pem)==(read_trusted(PERMIT_DIR/'permit.json',4096,private=True),
            read_trusted(PERMIT_DIR/'permit.sig',64,private=True),read_trusted(KEY,512)),'Signed plan inputs changed during inspection')
        permit_status=verify_signed_plan(permit,signature,pem,plan)
    result=report(plan,permit_status)
    result['exact_main_checked']=True
    result['local_oci_digest_metadata_checked']=True
    print(canonical(result).decode('ascii'))
    return 0


if __name__=='__main__':
    try:sys.exit(main(sys.argv[1:]))
    except Refused as exc:
        print('Reviewed schema plan refused: '+str(exc),file=sys.stderr);sys.exit(1)
    except (OSError,ValueError,TypeError,KeyError,AttributeError,UnicodeError,subprocess.SubprocessError):
        print('Reviewed schema plan refused: local trust or exact source verification failed',file=sys.stderr);sys.exit(1)
