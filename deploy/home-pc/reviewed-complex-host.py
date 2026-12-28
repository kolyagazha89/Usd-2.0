#!/usr/bin/python3 -I
"""One-shot reviewed complex transition on the known USD Ubuntu topology.

Never invoked by the timer. Root-installed immutable profile registry; one signed
operator permit covers one exact current-main transition and fresh restore. No
schema reset/resolve, no destructive recovery, no provider/feature activation.
Actual host installation and first rehearsal require independent review.
"""
import contextlib
import fcntl
import hashlib
import json
import os
import pwd
from pathlib import Path
import re
import runpy
import secrets
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import time
from urllib.parse import urlsplit, unquote, parse_qsl

INSTALL=Path('/usr/local/libexec/usd-reviewed-complex-host')
STATE=Path('/var/lib/usd-deployer')
GUARD=STATE/'schema-mutation-intent.json' # blocks ordinary protocol3 path, even SIGKILL
PIN=STATE/'schema-pin'
WORK=STATE/'reviewed'
SOURCE=Path('/opt/usd-release-source')
LOCK=Path('/run/lock/usd-home-deploy.lock')
DEPLOY=Path('/home/usd/usd-deploy/deploy/home-pc')
ENVFILE=DEPLOY/'.env'
COMPOSE=Path('/etc/usd-deployer/compose')
HDD=Path('/srv/usd-s3')
MEDIA=HDD/'data'
LAB=Path('/var/lib/usd841-lab/reviewed-market')
LAB_UNIT='usd841-lab.service'
LAB_CGROUP='/system.slice/usd841-lab.service'
LAB_FLAGS={'--config-file=/var/lib/usd841-lab/daemon.json','--host=unix:///run/lab.sock','--data-root=/var/lib/usd841-lab/store','--exec-root=/run/lab-engine','--pidfile=/run/lab.pid','--bridge=none','--exec-opt','native.cgroupdriver=cgroupfs','--cgroup-parent='+LAB_CGROUP+'/containers','--log-driver=none','--userland-proxy=false'}
APPLY_RESERVE=660
LAB_INSTALL=Path('/usr/local/libexec/usd-reviewed-market-lab')
ARCHIVE_KEY=Path('/etc/usd-deployer/reviewed-signers/archive-local-ed25519.key')
ARCHIVE_PUBLIC=Path('/etc/usd-reviewed-lab/archive-review-ed25519.pem')
NET='usd-home_usd-internal'
PROFILES={'market-125-152-v1':'reviewed-market-profile.py'}
PURPOSE='usd.reviewed-complex-host.v1'
AUTHORITY='root-auth-owner-confirmed-v1'
POLICY='same-machine-two-device-coordinated-v1'
SHA=re.compile(r'[0-9a-f]{40}'); HEX=re.compile(r'[0-9a-f]{64}'); NONCE=re.compile(r'[0-9a-f]{32}')
IMAGE=re.compile(r'sha256:[0-9a-f]{64}'); IDENT=re.compile(r'[A-Za-z_][A-Za-z0-9_]{0,62}')
ENV={'PATH':'/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin','HOME':'/root','LANG':'C','LC_ALL':'C','OPENSSL_CONF':'/dev/null','GIT_TERMINAL_PROMPT':'0'}
DOCKER=('/usr/bin/docker','--host','unix:///var/run/docker.sock')
STORAGE_MARGIN=2*1024**3
# Fixed diagnostic vocabulary from the reviewed private adapter. Even a single
# arbitrary uppercase stderr token is not accepted as a safe diagnostic.
LAB_STAGES=('NETWORK_CREATE','VOLUME_CREATE','POSTGRES_START','POSTGRES_READY','POSTGRES_IDENTITY',
 'POSTGRES_RESTORE','SOURCE_BASELINE','SOURCE_LOGICAL_RECEIPT','OLD_API_BASELINE_SMOKE','OLD_API_BASELINE_CHECK',
 'MIGRATE_RESTORE','MIGRATED_SEMANTICS','NEW_API_MIGRATED_SMOKE','OLD_API_MIGRATED_SMOKE',
 'NEW_API_MIGRATED_CHECK','OLD_API_MIGRATED_CHECK','NEW_FRONTEND_STATIC_SMOKE','OLD_FRONTEND_STATIC_SMOKE','PAIR_REVERIFY')
LAB_REASON_CODES=frozenset('''ARCHIVE_CHANGED ARCHIVE_CHANGED_OPEN ARCHIVE_HASH_INVALID ARCHIVE_IMAGE_SCOPE_INVALID
ARCHIVE_IMAGE_TRANSITION_INVALID ARCHIVE_NONCE_MISMATCH ARCHIVE_NOT_PRIVATE ARCHIVE_PAIR_INVALID ARCHIVE_PERMIT_EXPIRED
ARCHIVE_PERMIT_FIELDS ARCHIVE_SCOPE_MISMATCH ARCHIVE_SOURCE_PROOF_INVALID CANDIDATE_OCI_IDENTITY_MISMATCH
CANDIDATE_REVISION_MISMATCH FRONTEND_REVISION_MISMATCH LAB_BUILTIN_NETWORK_INVALID LAB_CAPACITY_INSUFFICIENT
LAB_CGROUP_MISMATCH LAB_CHECK_FAILED_NO_ADMISSION LAB_CLEANUP_REQUIRED LAB_CONTAINER_ALREADY_EXISTS LAB_DAEMON_FLAGS_MISMATCH
LAB_DEFAULT_ROUTE_REFUSED LAB_DOCKER_STORAGE_OR_ID_INVALID LAB_IDENTITY_CHANGED LAB_NAMESPACE_NOT_PRIVATE_DAEMON
LAB_NAME_COLLISION LAB_NETWORK_HAS_PEERS LAB_NETWORK_ID_INVALID LAB_RESOURCE_LIMIT_MISMATCH LAB_SERVICE_NOT_READY
LAB_VOLUME_ALREADY_EXISTS NOT_PG18 NOT_POSTGRES_CUSTOM_ARCHIVE OLD_API_CHANGED_BASELINE OLD_IMAGE_IDENTITY_MISMATCH
PAIRED_BACKUP_SHA_MISMATCH PAIR_MANIFEST_CONTENT_MISMATCH PAIR_MANIFEST_INVALID PAIR_MANIFEST_TOO_LARGE
PG_IMAGE_NOT_OFFICIAL_PIN PINNED_LOCAL_IMAGE_MISSING PRIVATE_PLAN_REQUIRED PRODUCTION_PATH_VISIBLE ROOT_REVIEWED_INSTALL_REQUIRED
RUSTFS_TAR_SHA_MISMATCH SOURCE_TO_RESTORED_LOGICAL_PROOF_MISMATCH API_CHANGED_MIGRATED_BASELINE UNREVIEWED_LAB_INTERFACE
UNREVIEWED_LAB_NETWORK UNTRUSTED_CONTEXT UNTRUSTED_FILE UNTRUSTED_PARENT CHECK_FAILED COMMAND_FAILED TIMEOUT'''.split())
LAB_SMOKE_NAMES=('ROOT','STUDIOS','STUDIO_CITIES','STUDIO_FEED','STUDIO_FEED_AUTH','MARKET_STATUS','MARKET_ORDERS_AUTH','ADMIN_HEALTH_AUTH')
LAB_SMOKE_REASONS={name+suffix for name in LAB_SMOKE_NAMES for suffix in ('_FETCH_FAILED','_HTTP_MISMATCH')}|{'MARKET_DORMANCY_FAILED','RELEASE_FETCH_FAILED','RELEASE_REVISION_MISMATCH','PROBE_FAILED','CONTAINER_EXEC_FAILED','PROBE_TIMEOUT'}
LAB_REASON_CODES=LAB_REASON_CODES|{'LAB_SERVICE_NOT_READY_'+code for code in LAB_SMOKE_REASONS}
def lab_reason(raw):
    if not re.fullmatch(rb'[A-Z][A-Z0-9_]{2,100}\n',raw):return 'LAB_SUBPROCESS_FAILED'
    code=raw.decode('ascii').strip()
    if code in LAB_REASON_CODES or any(code=='CLEANUP_REQUIRED_AFTER_'+stage or code.startswith(stage+'_') and code[len(stage)+1:] in LAB_REASON_CODES for stage in LAB_STAGES):
        return 'LAB_'+code
    return 'LAB_SUBPROCESS_FAILED'

def safe_reason(exc):
    if isinstance(exc,Refused) and re.fullmatch(r'[A-Z][A-Z0-9_]{2,100}',str(exc)):return str(exc)
    if isinstance(exc,subprocess.TimeoutExpired):return 'SUBPROCESS_TIMEOUT'
    if isinstance(exc,subprocess.CalledProcessError):return 'SUBPROCESS_FAILED'
    return 'UNCLASSIFIED_FAILURE'


class Refused(RuntimeError): pass

def require(value, reason):
    if not value: raise Refused(reason)

def canonical(value):return json.dumps(value,sort_keys=True,separators=(',',':'),ensure_ascii=True,allow_nan=False).encode('ascii')
def digest(value):return hashlib.sha256(canonical(value)).hexdigest()
def file_hash(path):
    with path.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()

def private_dir(path):
    st=path.lstat();require(stat.S_ISDIR(st.st_mode) and st.st_uid==0 and not st.st_mode&0o077 and path.resolve()==path,'UNTRUSTED_PRIVATE_DIRECTORY');return st

def root_file(path,private=False):
    st=path.lstat();require(stat.S_ISREG(st.st_mode) and st.st_uid==0 and st.st_nlink==1 and not st.st_mode&(0o077 if private else 0o022) and path.resolve()==path,'UNTRUSTED_ROOT_FILE');return st

def read_file(path,maximum=1024*1024,private=False):
    st=root_file(path,private);require(0<st.st_size<=maximum,'INVALID_ROOT_FILE_SIZE')
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC)
    with os.fdopen(fd,'rb') as f:
        identity=lambda x:(x.st_dev,x.st_ino,x.st_uid,x.st_gid,x.st_mode,x.st_size,x.st_mtime_ns,x.st_ctime_ns)
        require(identity(os.fstat(f.fileno()))==identity(st),'ROOT_FILE_CHANGED');raw=f.read(maximum+1)
        require(len(raw)==st.st_size and identity(os.fstat(f.fileno()))==identity(st) and identity(path.lstat())==identity(st),'ROOT_FILE_CHANGED');return raw

def runtime_path_trust(path):
    # Match the existing authenticated 'usd' deployment operator home, not an
    # arbitrary non-root writer. Never admit group/world-writable ancestors or
    # change their ownership. Approval/guard/backup artifacts remain root-only.
    uid=pwd.getpwnam('usd').pw_uid;require(uid>0 and path==ENVFILE and path.resolve()==path,'UNREVIEWED_DEPLOY_ENV_PATH')
    home=Path('/home/usd')
    for directory in reversed(path.parents):
        st=directory.lstat();inside=directory==home or home in directory.parents
        require(stat.S_ISDIR(st.st_mode) and not st.st_mode&0o022 and st.st_uid in ((0,uid) if inside else (0,)),'DEPLOY_ENV_ANCESTOR_TRUST_MISMATCH')
    st=path.lstat();require(stat.S_ISREG(st.st_mode) and st.st_uid in (0,uid) and st.st_nlink==1 and not st.st_mode&0o077 and 0<st.st_size<=1024*1024,'UNTRUSTED_RUNTIME_ENV_FILE');return st

def read_runtime_env():
    st=runtime_path_trust(ENVFILE);identity=lambda x:(x.st_dev,x.st_ino,x.st_uid,x.st_gid,x.st_mode,x.st_size,x.st_mtime_ns,x.st_ctime_ns)
    fd=os.open(ENVFILE,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC)
    with os.fdopen(fd,'rb') as f:
        require(identity(os.fstat(f.fileno()))==identity(st),'RUNTIME_ENV_CHANGED');raw=f.read(1024*1024+1)
        require(len(raw)==st.st_size and identity(os.fstat(f.fileno()))==identity(st) and identity(runtime_path_trust(ENVFILE))==identity(st),'RUNTIME_ENV_CHANGED')
    return raw,st

def replace_runtime_env(previous,replacement):
    # Actual existing .env owner/mode is preserved, matching protocol3. Root
    # operator must own this exact path or explicitly trusted usd home above.
    current,st=read_runtime_env();require(current==previous,'RUNTIME_ENV_CHANGED_BEFORE_REPLACE')
    fd,temp=tempfile.mkstemp(prefix='.reviewed-env-',dir=ENVFILE.parent)
    try:
        with os.fdopen(fd,'wb') as f:
            os.fchown(f.fileno(),st.st_uid,st.st_gid);os.fchmod(f.fileno(),stat.S_IMODE(st.st_mode));f.write(replacement);f.flush();os.fsync(f.fileno())
        again,observed=read_runtime_env();require(again==previous and (st.st_dev,st.st_ino,st.st_mtime_ns,st.st_ctime_ns)==(observed.st_dev,observed.st_ino,observed.st_mtime_ns,observed.st_ctime_ns),'RUNTIME_ENV_CHANGED_BEFORE_REPLACE')
        os.replace(temp,ENVFILE);fsync_dir(ENVFILE.parent);require(read_runtime_env()[0]==replacement,'RUNTIME_ENV_CHANGED_AFTER_REPLACE')
    finally:Path(temp).unlink(missing_ok=True)

def fsync_dir(path):
    fd=os.open(path,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:os.fsync(fd)
    finally:os.close(fd)

def durable(path,data,replace=False):
    fd,temp=tempfile.mkstemp(prefix='.'+path.name+'-',dir=path.parent)
    try:
        with os.fdopen(fd,'wb') as f:f.write(data);f.flush();os.fsync(f.fileno())
        if replace:os.replace(temp,path)
        else:os.link(temp,path,follow_symlinks=False)
        fsync_dir(path.parent)
    finally:Path(temp).unlink(missing_ok=True)

def cmd(*args,timeout=60,stdin=None,out=None,pass_fds=(),check=True,safe_lab=False):
    # Never emit DB URLs, account records, raw inspect/backup output or private logs.
    # Kill the whole private process group on timeout, including the default PID-namespace nsenter fork
    # descendants; an actual Docker resource must still pass post-abort probe.
    with contextlib.ExitStack() as stack:
        diagnostic=stack.enter_context(tempfile.TemporaryFile()) if safe_lab else None
        proc=stack.enter_context(subprocess.Popen(args,env=ENV,cwd='/',stdin=stdin if stdin is not None else subprocess.DEVNULL,
       stdout=subprocess.PIPE if out is None else out,stderr=diagnostic if diagnostic else subprocess.DEVNULL,pass_fds=pass_fds,start_new_session=True))
        try:stdout,_=proc.communicate(timeout=timeout)
        except BaseException:
            try:os.killpg(proc.pid,signal.SIGTERM)
            except ProcessLookupError:pass
            try:proc.communicate(timeout=5)
            except subprocess.TimeoutExpired:
                try:os.killpg(proc.pid,signal.SIGKILL)
                except ProcessLookupError:pass
                proc.communicate()
            raise
        if check and proc.returncode:
            if diagnostic:
                diagnostic.seek(0);code=diagnostic.read(256)
                # Private reviewed lab emits only a single sanitized code. Never
                # copy arbitrary child stderr, Docker errors or process argv.
                raise Refused(lab_reason(code))
            raise subprocess.CalledProcessError(proc.returncode,args)
        return stdout if out is None else proc.returncode

def dock(*args,**kw):return cmd(*DOCKER,*args,**kw)
def obj(raw):return json.loads(raw)

def permit_template(p,plan,profile,nonce,now):
    keys={'version','purpose','nonce','plan_sha','profile','profile_sha','package_sha','backup_policy','not_before','expires','window_seconds','retry_of','retry_count'}
    require(type(p) is dict and set(p)==keys and type(p['version']) is int and p['version']==1 and p['purpose']==PURPOSE,'INVALID_HOST_PERMIT')
    require(type(p['nonce']) is str and NONCE.fullmatch(p['nonce']) and p['nonce']==nonce and p['plan_sha']==digest(plan) and p['profile']==profile[0] and p['profile_sha']==profile[1] and p['package_sha']==profile[2] and p['backup_policy']==POLICY,'HOST_PERMIT_SCOPE_MISMATCH')
    require(type(p['retry_count']) is int and p['retry_count'] in (0,1) and ((p['retry_count']==0 and p['retry_of'] is None) or (p['retry_count']==1 and type(p['retry_of']) is str and NONCE.fullmatch(p['retry_of']) and p['retry_of']!=nonce)),'INVALID_SAFE_RETRY_SCOPE')
    a,b,w=p['not_before'],p['expires'],p['window_seconds']
    require(all(type(v) is int for v in (a,b,w)) and 0<a<=now<b and b-a<=86400 and 0<w<=5400 and now+w<=b,'HOST_PERMIT_EXPIRED_OR_WINDOW_INVALID')

def permit_valid(p,plan,profile,nonce,now):
    require(type(p) is dict and p.get('authority')==AUTHORITY and type(p.get('approved_at')) is int and p.get('not_before',now+1)<=p['approved_at']<=now,'EXPLICIT_ROOT_OWNER_AUTHORIZATION_REQUIRED')
    permit_template({k:v for k,v in p.items() if k not in ('authority','approved_at')},plan,profile,nonce,now)

def renewed_permit(previous,finished,old_nonce,new_nonce,plan,profile,now):
    permit_valid(previous,plan,profile,old_nonce,now)
    require(type(finished) is dict and finished.get('purpose')==PURPOSE and finished.get('nonce')==old_nonce and finished.get('phase')=='ABORTED_SAFE' and finished.get('plan_sha')==previous['plan_sha'] and previous['retry_count']==0 and NONCE.fullmatch(new_nonce) and new_nonce!=old_nonce,'SAFE_RETRY_NOT_AUTHORIZED')
    result={**previous,'nonce':new_nonce,'retry_of':old_nonce,'retry_count':1}
    permit_valid(result,plan,profile,new_nonce,now);return result

class Guard:
    """The existing protocol3 path refuses ANY inode. Never erase uncertainty."""
    def __init__(self,path,ledger):self.path=path;self.ledger=ledger;self.entry=None
    def start(self,p,plan,baseline):
        require(not os.path.lexists(self.path),'RECOVERY_REQUIRED')
        self.entry={'version':1,'purpose':PURPOSE,'nonce':p['nonce'],'plan_sha':digest(plan),'old':plan['old']['commit'],'new':plan['new']['commit'],'baseline_sha':digest(baseline),'phase':'PREPARING'}
        durable(self.ledger/('spent-'+p['nonce']+'.json'),canonical(self.entry))
        durable(self.path,canonical(self.entry))
    def owns_current(self):
        # Never act on a missing, foreign, or uncertain guard. This also handles
        # an interrupted atomic phase write without inventing guard ownership.
        try:
            st=self.path.lstat()
            return self.entry is not None and stat.S_ISREG(st.st_mode) and st.st_nlink==1 and self.path.read_bytes()==canonical(self.entry)
        except OSError:return False
    def phase(self,value,**extra):
        require(self.owns_current(),'DURABLE_GUARD_CHANGED')
        self.entry={**self.entry,'phase':value,**extra};durable(self.path,canonical(self.entry),True)
    def finish(self,value):
        self.phase(value);durable(self.ledger/('finished-'+self.entry['nonce']+'.json'),canonical(self.entry));self.path.unlink();fsync_dir(self.path.parent)


def execute(adapter,plan,p,profile,guard,verify,*,clock=time.time,monotonic=time.monotonic):
    """Actual adapter supplies operations; tests drive identical ordering/failure gates."""
    require(verify() is True,'HOST_PERMIT_AUTHORITY_CHANGED');permit_valid(p,plan,profile,p['nonce'],int(clock()))
    require(not os.path.lexists(guard.path),'RECOVERY_REQUIRED')
    require(not os.path.lexists(guard.ledger/('spent-'+p['nonce']+'.json')),'PERMIT_ALREADY_CONSUMED')
    baseline=adapter.preflight()  # no writers stopped or archives created
    require(verify() is True,'HOST_PERMIT_AUTHORITY_CHANGED');permit_valid(p,plan,profile,p['nonce'],int(clock()))
    guard.start(p,plan,baseline)
    deadline=monotonic()+p['window_seconds'];mutated=False;schema_ok=False;attempted=False;app_released=False
    try:
        attempted=True;adapter.quiesce();guard.phase('WRITERS_QUIESCED')
        evidence=adapter.backup_and_rehearse(deadline)
        guard.phase('RESTORE_VERIFIED',evidence_sha=digest(evidence))
        require(monotonic()<deadline and clock()<p['expires'] and verify() is True,'HOST_MAINTENANCE_EXPIRED')
        adapter.final_review(evidence)
        require(deadline-monotonic()>=APPLY_RESERVE and p['expires']-clock()>=APPLY_RESERVE,'INSUFFICIENT_WINDOW_FOR_PINNED_APPLY')
        guard.phase('APPLYING');mutated=True
        adapter.apply();adapter.verify_database();schema_ok=True;guard.phase('DB_VERIFIED')
        adapter.promote_pin();guard.phase('PIN_PROMOTED')
        adapter.record_post_sql_verified(guard,plan,p,profile,verify)
        require(HEX.fullmatch(guard.entry.get('post_sql_proof_sha','')) is not None,'POST_SQL_PROOF_NOT_DURABLE')
        require(monotonic()<deadline and clock()<p['expires'] and verify() is True,'APP_WINDOW_EXPIRED_RECOVERY_REQUIRED')
        adapter.release();app_released=True
        guard.phase('APP_VERIFIED');guard.finish('RELEASED')
        return 'RELEASED'
    except BaseException as original:
        # A healthy released application and durable deployed marker are not an
        # excuse to undo the successful switch if only terminal ledger IO fails.
        # finish() may already have unlinked the guard: never resurrect/clear it.
        if app_released:raise Refused('APP_COMPLETION_LEDGER_UNCERTAIN') from None
        require(guard.owns_current(),'DURABLE_GUARD_OWNERSHIP_UNCERTAIN')
        if not mutated and attempted:
            # Even partially successful quiescence needs restore of original app/media.
            try:adapter.resume_original()
            except BaseException as resume:
                guard.phase('RECOVERY_REQUIRED',failure_code=safe_reason(original),resume_code=safe_reason(resume));raise Refused('PRE_SQL_'+safe_reason(original)+'__RESUME_'+safe_reason(resume)) from None
            try:adapter.verify_abort()
            except BaseException as cleanup:
                guard.phase('ABORTED_LAB_CLEANUP_REQUIRED',failure_code=safe_reason(original),cleanup_code=safe_reason(cleanup));raise Refused('PRE_SQL_'+safe_reason(original)+'__CLEANUP_'+safe_reason(cleanup)) from None
            guard.finish('ABORTED_SAFE')
        else:
            # Once schema mutation is possible, never replay, clear guard, or
            # restore database automatically. App rollback only after exact DB proof.
            try:
                if schema_ok:adapter.rollback_compatible()
            finally:guard.phase('RECOVERY_REQUIRED')
        raise

def recover_pre_sql(adapter,plan,p,scope,helper_sha,guard,folder,verify,*,clock=time.time):
    # This operation NEVER calls quiesce/apply/resume/rollback or deletes archives.
    # Durable evidence_sha is written before APPLYING; its absence is mandatory,
    # even if a failed migration happens to leave a schema with familiar names.
    raw=read_file(guard.path,4096,True);entry=json.loads(raw)
    spentpath=guard.ledger/('spent-'+p['nonce']+'.json')
    spentraw=read_file(spentpath,4096,True);spent=json.loads(spentraw)
    require(type(entry) is dict and type(spent) is dict and type(entry.get('version')) is int and type(spent.get('version')) is int
            and raw==canonical(entry) and spentraw==canonical(spent),'NONCANONICAL_RECOVERY_LEDGER')
    expected={'version':1,'purpose':PURPOSE,'nonce':p['nonce'],'plan_sha':digest(plan),'old':plan['old']['commit'],'new':plan['new']['commit'],'baseline_sha':spent.get('baseline_sha'),'phase':'PREPARING'}
    require(spent==expected and type(spent.get('baseline_sha')) is str and HEX.fullmatch(spent['baseline_sha']),'RECOVERY_SPENT_SCOPE_MISMATCH')
    extras=set(entry)-set(expected)
    require(extras<= {'failure_code','resume_code','cleanup_code'} and all(type(entry[k]) is str and re.fullmatch(r'[A-Z][A-Z0-9_]{2,100}',entry[k]) for k in extras)
            and entry=={**expected,'phase':entry.get('phase'),**{k:entry[k] for k in extras}}
            and entry.get('phase') in ('RECOVERY_REQUIRED','ABORTED_LAB_CLEANUP_REQUIRED'),'PRE_SQL_GUARD_PROOF_REQUIRED')
    # Historical root approval can justify read-only recovery even after expiry.
    # No renewal may use that historical clock; renewal always uses actual now.
    require(type(p.get('approved_at')) is int and p['approved_at']<=int(clock()),'INVALID_HISTORICAL_OWNER_APPROVAL')
    require(type(helper_sha) is str and HEX.fullmatch(helper_sha),'INVALID_RECOVERY_HELPER_IDENTITY')
    permit_valid(p,plan,scope,p['nonce'],p['approved_at'])
    require(p['retry_count']==0 and not os.path.lexists(guard.ledger/('finished-'+p['nonce']+'.json'))
            and not os.path.lexists(guard.ledger/('renewed-'+p['nonce']+'.json')),'PRE_SQL_RECOVERY_SCOPE_CONSUMED')
    def absent():
        require(not any(os.path.lexists(folder/n) for n in ('evidence.json','migration.log','old.env','new.env','runtime.env')),'SQL_OR_RELEASE_ARTIFACT_PRESENT')
    absent();require(verify() is True,'HOST_PERMIT_AUTHORITY_CHANGED')
    baseline=adapter.recovery_baseline()
    require(digest(baseline)==spent['baseline_sha'],'RECOVERY_BASELINE_CHANGED')
    absent();require(verify() is True and read_file(guard.path,4096,True)==raw and read_file(spentpath,4096,True)==spentraw,'RECOVERY_LEDGER_CHANGED')
    # Proof is hash-only, root-private, and retains original guard/spent bytes.
    proof={'version':1,'purpose':PURPOSE,'nonce':p['nonce'],'plan_sha':digest(plan),'baseline_sha':spent['baseline_sha'],
           'guard_sha':hashlib.sha256(raw).hexdigest(),'spent_sha':hashlib.sha256(spentraw).hexdigest(),
           'original_package_sha':scope[2],'recovery_helper_sha':helper_sha,'verified_at':int(clock())}
    durable(folder/'pre-sql-recovery.json',canonical(proof))
    durable(folder/'pre-sql-original-guard.json',raw)
    guard.entry=entry
    guard.phase('ABORTED_SAFE',recovery_proof_sha=digest(proof),original_package_sha=scope[2],recovery_helper_sha=helper_sha)
    guard.finish('ABORTED_SAFE')
    return 'ABORTED_SAFE'


class ReadOnlyDB:
    def __init__(self,db,helper):self.db=db;self.helper=helper
    def lines(self,sql,timeout_seconds=600):
        require(len(sql.encode())<=self.helper['MAX_SQL_BYTES'],'QUERY_OUTSIDE_REVIEWED_SIZE')
        argv=[*DOCKER,'exec','-i','-e','PGOPTIONS='+self.helper['PG_OPTIONS'],self.db,'sh','-c','exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -qAt -F "|"']
        # Read-only result may be a large hash stream, not raw private values.
        with tempfile.TemporaryFile() as inp:
            inp.write(sql.encode());inp.seek(0)
            with subprocess.Popen(['/usr/bin/timeout','--kill-after=5s',str(timeout_seconds)+'s',*argv],env=ENV,cwd='/',stdin=inp,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL) as proc:
                try:
                    while True:
                        line=proc.stdout.readline(self.helper['MAX_SQL_BYTES']+1)
                        if not line:break
                        require(len(line)<=self.helper['MAX_SQL_BYTES'],'QUERY_RESULT_TOO_LARGE');yield line
                    require(proc.wait()==0,'READ_ONLY_QUERY_FAILED')
                finally:
                    if proc.poll() is None:proc.kill();proc.wait()
    def json(self,sql):
        stream=self.lines(sql,30)
        try:
            payload=next(stream);require(next(stream,None) is None,'UNEXPECTED_QUERY_ROWS');return obj(payload)
        finally:stream.close()


def container(project,service,all_states=False):
    args=['ps']+(['-a'] if all_states else [])+['--no-trunc','-q','--filter','label=com.docker.compose.project='+project,'--filter','label=com.docker.compose.service='+service]
    ids=dock(*args).decode().splitlines();require(len(ids)==1 and HEX.fullmatch(ids[0]),'UNEXPECTED_SERVICE_COUNT')
    c=obj(dock('inspect',ids[0]));require(len(c)==1 and c[0]['Id']==ids[0],'CONTAINER_IDENTITY_CHANGED');return c[0]


def env_keys(item,keys):
    values={}
    for row in item['Config']['Env']:
        k,sep,v=row.partition('=')
        if k not in keys:continue
        require(sep and k not in values and '\n' not in v and '\r' not in v,'INVALID_RUNTIME_ENV');values[k]=v
    require(set(values)==set(keys),'MISSING_RUNTIME_ENV');return values


# Same local DB/app trust boundary as protocol3 release-approved.sh. Do not
# treat .env and runtime inspection as independent interchangeable facts.
DB_KEYS=('POSTGRES_USER','POSTGRES_DB','POSTGRES_PASSWORD')
IDENTITY_SQL="SELECT json_build_object('system',(SELECT system_identifier::text FROM pg_control_system()),'oid',(SELECT oid::text FROM pg_database WHERE datname=current_database()),'version',current_setting('server_version_num'),'recovery',pg_is_in_recovery(),'readonly',current_setting('transaction_read_only'))"
APP_IDENTITY_JS="const{Client}=require('pg');const c=new Client({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000});(async()=>{try{await c.connect();await c.query('BEGIN READ ONLY');const r=await c.query(process.argv[1]);console.log(JSON.stringify(r.rows[0].json_build_object))}finally{await c.end()}})().catch(()=>process.exit(1))"

def expected_env(raw):
    mandatory={'APP_DOMAIN','API_DOMAIN','DATABASE_URL',*DB_KEYS};keys=mandatory|{'USD_PUBLIC_FRONTEND_ORIGIN','USD_FRONTEND_ALLOWED_ORIGINS'};v={}
    for line in raw.decode('utf-8').splitlines():
        text=line.strip()
        if not text or text.startswith('#'):continue
        k,sep,value=text.partition('=');k=k.strip()
        if k not in keys:continue
        require(sep and k not in v,'DUPLICATE_OR_INVALID_DEPLOY_ENV')
        value=value.strip()
        if value.startswith(('"',"'")):
            require(len(value)>=2 and value[-1]==value[0],'UNCLOSED_DEPLOY_ENV');value=value[1:-1]
        else:value=re.sub(r'\s+#.*$','',value).strip()
        require(value and '${' not in value and '\n' not in value and '\r' not in value,'INTERPOLATED_OR_EMPTY_DEPLOY_ENV');v[k]=value
    require(mandatory<=set(v) and v['APP_DOMAIN']=='app.usd-russia.ru' and v['API_DOMAIN']=='api.usd-russia.ru','UNAPPROVED_DEPLOY_DOMAIN_OR_MISSING_DB_ENV')
    pre='https://app.usd-russia.ru';apex='https://usd-russia.ru';origin=v.get('USD_PUBLIC_FRONTEND_ORIGIN',pre);allowed=v.get('USD_FRONTEND_ALLOWED_ORIGINS',pre)
    require(origin in (pre,apex) and allowed in (pre,pre+','+apex) and (origin!=apex or allowed==pre+','+apex),'UNAPPROVED_DEPLOY_ORIGINS')
    # This migration must not also undertake the separate public-domain cutover.
    a={'DATABASE_URL':v['DATABASE_URL'],'NODE_ENV':'production','AUTH_COOKIE_SECURE':'true','FRONTEND_URL':origin,'CORS_ORIGINS':allowed,'CSRF_TRUSTED_ORIGINS':allowed,'API_PUBLIC_URL':'https://api.usd-russia.ru','PUBLIC_API_URL':'https://api.usd-russia.ru'}
    return a,{k:v[k] for k in DB_KEYS}

def dormant(values):
    require(isinstance(values,dict),'INVALID_MARKET_RUNTIME_ENV')
    for key,value in values.items():
        if ((key.startswith(('USD_MARKET_','USD_YK_','USD_CDEK_')) and key.endswith('_ENABLED')) or key in ('USD_CDEK_ORDER_PREVIEW','USD_MARKET_SHOPPER_SESSIONS','USD_SYNTHETIC_CANDIDATE','USD_VENUE_LAN_MODE')):
            require(value in ('','false',None),'MARKET_OR_PROVIDER_ACTIVATION_NOT_APPROVED')
        elif key.startswith('USD_MARKET_ACCEPTED_'):
            require(value in ('',None),'MERCHANT_ACCEPTANCE_NOT_APPROVED')

def prospective_env(raw,old,new):
    require(SHA.fullmatch(old) and SHA.fullmatch(new) and len(re.findall(rb'^USD_IMAGE_TAG=',raw,re.M))==1,'DEPLOY_ENV_OLD_TAG_MISMATCH')
    result,n=re.subn(rb'^USD_IMAGE_TAG='+old.encode()+rb'$',b'USD_IMAGE_TAG='+new.encode(),raw,flags=re.M)
    require(n==1,'DEPLOY_ENV_OLD_TAG_MISMATCH');return result

def expected_candidate_config(old_config,stage_config,old,new):
    expected=json.loads(json.dumps(old_config));actual=json.loads(json.dumps(stage_config))
    for svc in ('api','frontend'):
        expected['services'][svc]['image']='ghcr.io/kolyagazha89/usd-2.0-'+svc+':'+new
    # --env-file controls Compose interpolation; env_file:.env may still read
    # the old runtime tag before the actual atomic .env update. Normalize only
    # that one known service environment key; every other field must match.
    for cfg in (expected,actual):
        for svc in cfg['services'].values():
            env=svc.get('environment') or {}
            if env.get('USD_IMAGE_TAG')==old:env['USD_IMAGE_TAG']=new
    require(actual==expected,'PROSPECTIVE_COMPOSE_CHANGED_MORE_THAN_RELEASE_TAG')
    return expected


def validate_rendered(config,raw,rev):
    api,db=expected_env(raw);services=config['services'];a=services['api'];d=services['db'];f=services['frontend']
    dormant(a['environment'])
    require(all(a['environment'].get(k)==v for k,v in api.items()) and all(d['environment'].get(k)==v for k,v in db.items()),'RENDERED_COMPOSE_DATABASE_OR_ORIGIN_CHANGED')
    require(all(services[k]['image']=='ghcr.io/kolyagazha89/usd-2.0-'+k+':'+rev for k in ('api','frontend')),'RENDERED_COMPOSE_IMAGE_MISMATCH')

def verify_runtime_env(raw,api,db):
    a,d=expected_env(raw)
    dormant(dict(row.split('=',1) for row in api['Config']['Env']))
    require(env_keys(api,a)==a and env_keys(db,d)==d,'LIVE_DEPLOY_ENV_DATABASE_OR_ORIGIN_DRIFT')

def actual_app_identity(apiid):return obj(dock('exec',apiid,'node','-e',APP_IDENTITY_JS,IDENTITY_SQL,timeout=15))

def verify_db(api,db):
    keys=('POSTGRES_USER','POSTGRES_DB','POSTGRES_PASSWORD')
    v=env_keys(db,keys);url=env_keys(api,('DATABASE_URL',))['DATABASE_URL'];p=urlsplit(url)
    require(all(IDENT.fullmatch(v[k]) for k in keys[:2]) and v['POSTGRES_PASSWORD'] and p.scheme in ('postgres','postgresql') and p.hostname=='db' and p.port==5432 and unquote(p.username or '')==v['POSTGRES_USER'] and unquote(p.password or '')==v['POSTGRES_PASSWORD'] and unquote(p.path)=='/'+v['POSTGRES_DB'] and not p.fragment and parse_qsl(p.query,strict_parsing=True,keep_blank_values=True) in ([],[('schema','public')]),'WRONG_PRODUCTION_DATABASE_URL')
    mounts=[m for m in db['Mounts'] if m.get('Destination')=='/var/lib/postgresql'];require(len(mounts)==1 and mounts[0]['Type']=='volume' and mounts[0]['Name']=='usd-home_postgres18_data' and mounts[0]['RW'] is True,'WRONG_PRODUCTION_DB_VOLUME')
    require(db['State']['Health']['Status']=='healthy' and set(db['NetworkSettings']['Networks'])=={NET} and 'db' in db['NetworkSettings']['Networks'][NET]['Aliases'] and not db['HostConfig'].get('PortBindings'),'WRONG_PRODUCTION_DB_NETWORK')
    return url,mounts[0]['Name']


# Historical opt-in service definition in 1bc989235cd5057eb56da56aefeeb541bc4b207a
# (deploy/home-pc/compose.yaml), retired by #684. README documents that an
# existing orphan can remain after an API/frontend-only release. It is not a
# generic exception for unknown peers or a request to stop/remove the service.
OLLAMA_REF='ollama/ollama:0.40.17'
# Exact existing host image observed read-only, not a mutable tag allowlist.
OLLAMA_ID='sha256:ccc42bcd3d5fcf7ab0d532b300382154e1a4da56fc666bdb313b78ebdd912754'
OLLAMA_REPODIGEST='ollama/ollama@sha256:ccc42bcd3d5fcf7ab0d532b300382154e1a4da56fc666bdb313b78ebdd912754'
OLLAMA_ENV={'OLLAMA_HOST':'0.0.0.0:11434','OLLAMA_NUM_PARALLEL':'1','OLLAMA_MAX_LOADED_MODELS':'1',
    'OLLAMA_CONTEXT_LENGTH':'6144','OLLAMA_MAX_QUEUE':'2','OLLAMA_KEEP_ALIVE':'1m'}
OLLAMA_IMAGE_ENV={'PATH','LD_LIBRARY_PATH','NVIDIA_DRIVER_CAPABILITIES','NVIDIA_VISIBLE_DEVICES'}|set(OLLAMA_ENV)

def exact_env_map(rows):
    v={}
    for row in rows:
        k,sep,value=row.partition('=')
        require(sep and k and k not in v and '\n' not in value and '\r' not in value,'INVALID_RETIRED_OLLAMA_ENV')
        v[k]=value
    return v

def validate_retired_ollama(item,image,volume,peer_id):
    c=item['Config'];hc=item['HostConfig'];label=c['Labels'];mounts=item['Mounts'];n=item['NetworkSettings']['Networks']
    require(HEX.fullmatch(peer_id) and item['Id']==peer_id and item['Name']=='/usd-home-ollama-1' and
            label.get('com.docker.compose.project')=='usd-home' and label.get('com.docker.compose.service')=='ollama' and
            label.get('com.docker.compose.project.working_dir')==str(DEPLOY) and
            label.get('com.docker.compose.project.config_files')==str(COMPOSE/'compose.yaml')+','+str(COMPOSE/'compose.local.yaml') and
            label.get('com.docker.compose.container-number')=='1' and label.get('com.docker.compose.oneoff','').lower()=='false' and item['State']['Running'] is True and not item['State']['Paused'],
            'UNREVIEWED_RETIRED_OLLAMA_PEER')
    require(c['Image']==OLLAMA_REF and item['Image']==image['Id']==OLLAMA_ID and
            OLLAMA_REF in (image.get('RepoTags') or []) and OLLAMA_REPODIGEST in (image.get('RepoDigests') or []) and c['Entrypoint']==image['Config']['Entrypoint']==['/bin/ollama'] and
            c['Cmd']==image['Config']['Cmd']==['serve'] and c.get('User','')==image['Config'].get('User','') and
            c.get('WorkingDir','')==image['Config'].get('WorkingDir',''),'RETIRED_OLLAMA_IMAGE_OR_COMMAND_CHANGED')
    base=exact_env_map(image['Config']['Env']);live=exact_env_map(c['Env'])
    require(set(base)<=OLLAMA_IMAGE_ENV and {'PATH'}<=set(base) and live==base|OLLAMA_ENV,'RETIRED_OLLAMA_ENV_CHANGED')
    require(len(mounts)==1 and mounts[0]['Type']=='volume' and mounts[0]['Name']=='usd-home_ollama_models' and
            mounts[0]['Destination']=='/root/.ollama' and mounts[0]['RW'] is True and
            mounts[0]['Source']=='/var/lib/docker/volumes/usd-home_ollama_models/_data' and mounts[0]['Driver']=='local' and
            volume['Name']=='usd-home_ollama_models' and volume['Driver']=='local' and volume['Scope']=='local' and
            volume['Mountpoint']==mounts[0]['Source'] and volume.get('Options') in (None,{}),'RETIRED_OLLAMA_MOUNT_CHANGED')
    require(set(n)=={NET} and 'ollama' in n[NET]['Aliases'] and hc['NetworkMode']==NET and
            not hc.get('Privileged') and not hc.get('CapAdd') and hc.get('CapDrop')==['ALL'] and
            set(hc.get('SecurityOpt') or [])=={'no-new-privileges:true'} and not hc.get('Devices') and
            not hc.get('DeviceRequests') and not hc.get('VolumesFrom') and not hc.get('PortBindings') and
            hc.get('PidMode','')=='' and hc.get('IpcMode','') in ('','private') and hc.get('UTSMode','')=='' and
            hc.get('CgroupnsMode','') in ('','private') and not hc.get('ExtraHosts') and
            hc.get('Memory')==3*1024**3 and hc.get('NanoCpus')==2_000_000_000 and hc.get('PidsLimit')==256,
            'RETIRED_OLLAMA_CONFINEMENT_CHANGED')
    return digest({'id':peer_id,'image':item['Image'],'env':live,'mounts':mounts,'network':NET})

def pair_copy(src,dest,deadline=None):
    # Never reuse/overwrite another attempt's backup.
    with src.open('rb') as f,dest.open('xb') as g:
        for block in iter(lambda:f.read(1024*1024),b''):
            require(deadline is None or time.monotonic()<deadline,'BACKUP_WINDOW_EXPIRED');g.write(block)
        g.flush();os.fsync(g.fileno())
    require(file_hash(src)==file_hash(dest),'BACKUP_COPY_HASH_MISMATCH');fsync_dir(dest.parent)


def mountpoints():
    # /proc mountinfo escapes whitespace and backslash. Same-device bind
    # mounts are invisible to os.path.ismount, so inspect mountpoint paths.
    paths=[]
    for line in Path('/proc/self/mountinfo').read_text().splitlines():
        rows=line.split();require(len(rows)>=10,'MOUNT_INVENTORY_INVALID')
        raw=rows[4];decoded=re.sub(r'\\([0-7]{3})',lambda m:chr(int(m.group(1),8)),raw);paths.append(Path(decoded))
    return paths

def nearest_mount(path,inventory):
    actual=path.resolve();parents=[m for m in inventory if actual==m or m in actual.parents];require(parents,'MOUNT_INVENTORY_INVALID');return max(parents,key=lambda m:len(m.parts))

def validate_pair_devices(directories,devices,*,files=False):
    require(len(directories)==len(devices)==2 and devices[0]!=devices[1],'PAIR_MUST_USE_TWO_DEVICES')
    for i,d in enumerate(directories):
        require(private_dir(d).st_dev==devices[i] and not d.is_mount(),'PAIR_EFFECTIVE_DEVICE_MISMATCH')
        if files:
            for name in ('postgres.dump','rustfs.tar','SHA256SUMS'):
                require(root_file(d/name,True).st_dev==devices[i] and not (d/name).is_mount(),'PAIR_FILE_DEVICE_MISMATCH')

def verified_lab_pid():
    main=cmd('/usr/bin/systemctl','show',LAB_UNIT,'-p','MainPID','--value').decode().strip()
    cg=cmd('/usr/bin/systemctl','show',LAB_UNIT,'-p','ControlGroup','--value').decode().strip()
    require(main.isdecimal() and int(main)>1 and cg==LAB_CGROUP,'ISOLATED_LAB_NOT_ACTIVE')
    main_cgroup=Path('/proc')/main/'cgroup'
    require(any(x=='0::'+LAB_CGROUP or x.startswith('0::'+LAB_CGROUP+'/') for x in main_cgroup.read_text().splitlines()),'UNVERIFIED_LAB_SYSTEMD_MAIN_PID')
    daemon=root_file(Path('/usr/bin/dockerd'));pids=[]
    for directory in Path('/proc').iterdir():
        if not directory.name.isdecimal():continue
        try:
            if (directory/'comm').read_text().strip()!='dockerd':continue
            if (directory/'cgroup').read_text().strip()!='0::'+LAB_CGROUP+'/supervisor':continue
            exe=(directory/'exe').stat();require((exe.st_dev,exe.st_ino)==(daemon.st_dev,daemon.st_ino),'UNVERIFIED_LAB_DAEMON_EXE')
            argv=(directory/'cmdline').read_bytes().rstrip(b'\0').decode().split('\0');require(Path(argv[0]).name=='dockerd' and len(argv[1:])==len(LAB_FLAGS) and set(argv[1:])==LAB_FLAGS,'UNVERIFIED_LAB_DAEMON_FLAGS')
            status=(directory/'status').read_text();nspid=re.search(r'^NSpid:\s+([0-9\s]+)$',status,re.M);uid=re.search(r'^Uid:\s+([0-9\s]+)$',status,re.M)
            require(nspid and nspid.group(1).split()[-1]=='1' and uid and set(uid.group(1).split())=={'0'},'LAB_DAEMON_NOT_PRIVATE_PID1')
            require(all(os.readlink(directory/'ns'/k)!=os.readlink('/proc/self/ns/'+k) for k in ('mnt','net','pid')),'LAB_DAEMON_NAMESPACE_NOT_PRIVATE')
            sock=(directory/'root/run/lab.sock').lstat();require(stat.S_ISSOCK(sock.st_mode) and sock.st_uid==0 and not sock.st_mode&0o002,'LAB_PRIVATE_SOCKET_NOT_VERIFIED');pids.append(directory.name)
        except FileNotFoundError:continue # unrelated disappearing PID
    require(len(pids)==1,'UNAMBIGUOUS_PRIVATE_LAB_DAEMON_REQUIRED');return pids[0]

def lab_command(pid,*args):
    # util-linux nsenter forks by default when joining a PID namespace. It
    # exposes --no-fork, not --fork. Keep the PID namespace and never use
    # --no-fork; the inner archive adapter independently verifies PID1.
    require(type(pid) is str and pid.isdecimal() and int(pid)>1,'UNVERIFIED_LAB_PID')
    return ('/usr/bin/nsenter','--target',pid,'--mount','--net','--pid','--','/usr/bin/env','-i','PATH=/usr/bin:/bin','HOME=/root','LANG=C',str(LAB_INSTALL/'reviewed-market-archive.py'),*args)

def restore_deployed_marker(old,new):
    # Only called AFTER the original compatible application and its health
    # have been verified. A failed release may already have written new.
    marker=STATE/'deployed-sha';current=read_file(marker,private=True).decode().strip()
    require(current in (old,new),'ROLLBACK_DEPLOYED_SHA_DRIFT')
    if current!=old:durable(marker,(old+'\n').encode(),True)
    require(read_file(marker,private=True).decode().strip()==old,'ROLLBACK_DEPLOYED_SHA_NOT_VERIFIED')


class UbuntuAdapter:
    def __init__(self,plan,permit,planner,profile,folder):
        self.plan=plan;self.permit=permit;self.planner=planner;self.profile=profile;self.folder=folder
        self.old=plan['old']['commit'];self.new=plan['new']['commit'];self.oldmap,self.newmap=profile['manifests_from_plan'](plan)
        self.dbid=None;self.rustid=None;self.apiid=None;self.env=None;self.original=None
        self.nonce=permit['nonce'];self.backup=folder/'backup';self.other=HDD/'backups'/'reviewed'/self.nonce
        self.local_lab=LAB/self.nonce;self.peer_baseline_seen=False;self.ollama_peer=None;self.pin_changed=False;self.app_changed=False;self.devices=None;self.lab_started=False
    def helper(self,name,*args):
        f=Path('/usr/local/libexec')/name;root_file(f);return cmd(str(f),*args,timeout=120)
    def lab(self,*args,timeout=60):
        pid=verified_lab_pid()
        return cmd(*lab_command(pid,*args),timeout=timeout,safe_lab=True)
    def load_lab_images(self):
        # Every ID derives from independently verified current candidate or
        # running rollback/PG image. The isolated adapter checks namespace
        # inside nsenter *before* opening its private socket on both operations.
        ids=[*self.oldids.values(),*self.newids.values(),self.pgimage];require(len(set(ids))==5 and all(IMAGE.fullmatch(i) for i in ids),'LAB_IMAGE_IDS_INVALID')
        try:
            proof=obj(self.lab('image-check',*ids));require(proof['lab']==self.lab_id,'LAB_IDENTITY_CHANGED');return
        except (subprocess.CalledProcessError,Refused):pass
        initial=obj(self.lab('probe'));require(initial['lab']==self.lab_id,'LAB_IDENTITY_CHANGED')
        pid=verified_lab_pid()
        with subprocess.Popen([*DOCKER,'image','save',*ids],env=ENV,cwd='/',stdout=subprocess.PIPE,stderr=subprocess.DEVNULL) as export:
            try:
                output=cmd(*lab_command(pid,'image-load',*ids),stdin=export.stdout,timeout=620)
                require(export.wait(timeout=15)==0 and obj(output)['lab']==self.lab_id,'LAB_IMAGE_EXPORT_FAILED')
            finally:
                if export.poll() is None:export.kill();export.wait()
        require(obj(self.lab('image-check',*ids))['lab']==self.lab_id,'LAB_IDENTITY_CHANGED')
    def source(self):
        # Rebuild exact plan from immutable local Git; planner validates root trust.
        self.planner['check_lock']();self.planner['main_tip'](self.new)
        self.planner['trusted_parents'](SOURCE);self.planner['trusted'](SOURCE,directory=True);self.planner['trusted'](SOURCE/'.git',directory=True)
        for directory,folders,files in os.walk(SOURCE/'.git/objects',followlinks=False):
            self.planner['trusted'](Path(directory),directory=True)
            for sub in folders:self.planner['trusted'](Path(directory)/sub,directory=True)
            for f in files:self.planner['trusted'](Path(directory)/f)
        require(not os.path.lexists(SOURCE/'.git/objects/info/alternates') and not os.path.lexists(SOURCE/'.git/commondir'),'UNTRUSTED_GIT_OBJECT_STORE')
        raw=self.planner['read_trusted'](SOURCE/'.git/config',128*1024)
        require(not re.search(rb'^\s*\[\s*(?:include|includeif|url|credential|http|filter|diff|alias|protocol)\b',raw,re.I|re.M),'UNTRUSTED_GIT_CONFIG')
        g=self.planner['GitObjects'](SOURCE/'.git')
        p=self.planner['build_plan'](g.snapshot_commit(self.old,g.commit_tree(self.old)),g.snapshot_commit(self.new,g.commit_tree(self.new)),self.plan['oci'])
        require(p==self.plan,'EXACT_CURRENT_MAIN_PLAN_CHANGED');return self.planner['local_images'](self.plan['oci'],self.new)
    def signatures(self):
        ids=self.source();self.helper('usd-verify-main-ci',self.new,'1')
        for svc in ('api','frontend'):
            proof=obj(self.helper('usd-verify-image-signature',svc,self.new));require(proof=={'image':self.plan['oci'][svc],'revision':self.new,'id':ids[svc]},'CANDIDATE_SIGNATURE_OR_ID_CHANGED')
        return ids
    def verify_old_signatures(self):
        for svc in ('api','frontend'):
            proof=obj(self.helper('usd-verify-image-signature',svc,self.old))
            repository='ghcr.io/kolyagazha89/usd-2.0-'+svc
            require(type(proof) is dict and set(proof)=={'image','revision','id'} and proof['revision']==self.old and proof['id']==self.oldids[svc]
                    and re.fullmatch(re.escape(repository)+r'@sha256:[0-9a-f]{64}',proof['image']),'OLD_IMAGE_SIGNATURE_CHANGED')
    def db(self):return ReadOnlyDB(self.dbid,self.profile['CHECK'])
    def identity(self):
        return self.db().json("SELECT json_build_object('system',(SELECT system_identifier::text FROM pg_control_system()),'oid',(SELECT oid::text FROM pg_database WHERE datname=current_database()),'version',current_setting('server_version_num'),'recovery',pg_is_in_recovery(),'readonly',current_setting('transaction_read_only'))")
    def peers(self):
        net=obj(dock('network','inspect',NET));require(len(net)==1 and net[0]['Name']==NET,'PRODUCTION_NETWORK_MISSING')
        allowed={self.dbid,self.apiid,self.frontid,self.rustid}
        # Only the historical retired Ollama topology may be an extra known
        # nonwriter. Exact immutable local image, command, env, model-only
        # mount and confinement checked every time. Never stop/remove it.
        extra=set(net[0]['Containers'])-allowed;observed=None
        if extra:
            require(len(extra)==1,'UNKNOWN_DATABASE_NETWORK_PEER')
            peer=next(iter(extra))
            require(net[0]['Containers'][peer]['Name']=='usd-home-ollama-1','UNKNOWN_DATABASE_NETWORK_PEER')
            info=obj(dock('image','inspect',OLLAMA_REF));require(len(info)==1,'RETIRED_OLLAMA_IMAGE_OR_COMMAND_CHANGED')
            volume=obj(dock('volume','inspect','usd-home_ollama_models'));require(len(volume)==1,'RETIRED_OLLAMA_MOUNT_CHANGED')
            observed=validate_retired_ollama(container('usd-home','ollama'),info[0],volume[0],peer)
        if self.peer_baseline_seen:require(self.ollama_peer==observed,'DATABASE_NETWORK_PEER_CHANGED')
        else:self.ollama_peer=observed;self.peer_baseline_seen=True
    def assert_quiesced(self):
        require(container('usd-home','api',True)['Id']==self.apiid and not container('usd-home','api',True)['State']['Running'] and container('usd-s3','rustfs',True)['Id']==self.rustid and container('usd-s3','rustfs',True)['State']['Paused'] is True and container('usd-home','db')['Id']==self.dbid and self.identity()==self.db_identity,'WRITER_OR_DB_IDENTITY_DRIFT')
        self.peers()
        require(self.db().json("SELECT to_json(NOT EXISTS(SELECT FROM pg_stat_activity WHERE backend_type='client backend' AND pid<>pg_backend_pid()) AND NOT EXISTS(SELECT FROM pg_prepared_xacts))") is True,'UNQUIESCED_DATABASE_WRITER')
    def verify_devices(self,*,files=False):
        require(cmd('/usr/bin/findmnt','-n','-o','SOURCE,FSTYPE','--mountpoint',str(HDD)).decode().split()==['/dev/sdb1','ext4'] and HDD.is_mount() and HDD.resolve()==HDD and HDD.stat().st_dev!=STATE.stat().st_dev,'BACKUP_DEVICE_MISMATCH')
        found=(STATE.stat().st_dev,HDD.stat().st_dev);require(MEDIA.resolve()==MEDIA and MEDIA.is_dir() and MEDIA.stat().st_dev==found[1],'RUSTFS_SOURCE_DEVICE_MISMATCH')
        require(self.devices is None or self.devices==found,'BACKUP_DEVICE_CHANGED');self.devices=found
        mounts=mountpoints();require(found[0]==Path('/').stat().st_dev and nearest_mount(STATE,mounts)==Path('/') and nearest_mount(MEDIA,mounts)==HDD and not any(m==MEDIA or MEDIA in m.parents for m in mounts),'BACKUP_DEVICE_OR_NESTED_MEDIA_MOUNT_MISMATCH')
        if files:
            validate_pair_devices((self.backup,self.other),found,files=True)
            require(nearest_mount(self.backup,mounts)==Path('/') and nearest_mount(self.other,mounts)==HDD and not any(d in m.parents or m==d for d in (self.backup,self.other) for m in mounts),'PAIR_NESTED_MOUNT_MISMATCH')
    def observe_baseline(self):
        require(not os.path.lexists(STATE/'failed-release-sha'),'UNRESOLVED_RELEASE_GUARD')
        require(read_file(PIN,private=True).decode().strip()==self.plan['old']['prisma_tree'],'LIVE_SCHEMA_PIN_MISMATCH')
        api,front,db,media=container('usd-home','api'),container('usd-home','frontend'),container('usd-home','db'),container('usd-s3','rustfs')
        self.apiid,self.frontid,self.dbid,self.rustid=map(lambda c:c['Id'],(api,front,db,media))
        self.oldids={'api':api['Image'],'frontend':front['Image']}
        for svc,c in (('api',api),('frontend',front)):
            ref='ghcr.io/kolyagazha89/usd-2.0-'+svc+':'+self.old
            require(c['Config']['Image']==ref and IMAGE.fullmatch(c['Image']) and dock('image','inspect','--format','{{.Id}}',ref).decode().strip()==c['Image'] and dock('image','inspect','--format','{{index .Config.Labels \"org.opencontainers.image.revision\"}}',c['Image']).decode().strip()==self.old,'OLD_ROLLBACK_IMAGE_MISMATCH')
        self.verify_old_signatures()
        dormant(dict(row.split('=',1) for row in api['Config']['Env']))
        self.runtime_url,self.volume=verify_db(api,db);self.pgimage=db['Image'];pgrec=obj(dock('image','inspect',self.pgimage))[0]
        require(IMAGE.fullmatch(self.pgimage) and any(x.startswith(('postgres@sha256:','docker.io/library/postgres@sha256:')) for x in (pgrec.get('RepoDigests') or [])),'UNVERIFIED_PRODUCTION_POSTGRES_IMAGE')
        self.db_identity=self.identity();require(actual_app_identity(self.apiid)==self.db_identity,'API_DATABASE_IDENTITY_MISMATCH')
        require(re.fullmatch(r'18[0-9]{4}',self.db_identity['version']) and self.db_identity['recovery'] is False and self.db_identity['readonly']=='on','PRODUCTION_DB_IDENTITY_MISMATCH')
        require(media['State']['Health']['Status']=='healthy' and not media['State']['Paused'] and any(m['Type']=='bind' and m['Source']==str(MEDIA) and m['Destination']=='/data' and m['RW'] is True for m in media['Mounts']),'WRONG_RUSTFS_TOPOLOGY')
        self.peers();self.profile['exact_history'](self.db(),self.oldmap)
        require(self.db().json("SELECT to_json(NOT EXISTS(SELECT FROM public.\"SiteSettings\" WHERE id='default' AND navigation->'featureControls'->'marketPilot'='true'::jsonb))") is True,'MARKET_CMS_ACTIVATION_NOT_APPROVED')
        self.newids=self.signatures()
        # Strictly root-owned runtime .env and trusted, already-running Compose files.
        self.env=read_runtime_env()[0];verify_runtime_env(self.env,api,db)
        self.newenv=prospective_env(self.env,self.old,self.new)
        self.cfiles=[]
        for c in (api,front):
            labels=c['Config']['Labels'];require(labels['com.docker.compose.project.working_dir']==str(DEPLOY),'COMPOSE_WORKDIR_MISMATCH')
            names=[]
            for raw in labels['com.docker.compose.project.config_files'].split(','):
                x=Path(raw);require(x.parent in (DEPLOY,COMPOSE) and x.name in ('compose.yaml','compose.local.yaml'),'UNREVIEWED_COMPOSE_PATH')
                trusted=COMPOSE/x.name;root_file(trusted);require(x.is_file() and not x.is_symlink() and x.read_bytes()==trusted.read_bytes(),'COMPOSE_SNAPSHOT_MISMATCH');names.append(trusted)
            require(names in ([COMPOSE/'compose.yaml'],[COMPOSE/'compose.yaml',COMPOSE/'compose.local.yaml']),'COMPOSE_SCOPE_MISMATCH')
            if self.cfiles:require(self.cfiles==names,'COMPOSE_SERVICE_SCOPE_MISMATCH')
            self.cfiles=names
        self.composedigests={str(x):file_hash(x) for x in self.cfiles}
        self.rendered_old,self.rendered_new=self.validate_configs()
        self.verify_devices()
        # Existing archive-only signer: key path is local root; a live permit is independent.
        root_file(ARCHIVE_KEY,True);archivepub=read_file(ARCHIVE_PUBLIC,512);require(self.planner['key_id'](cmd('/usr/bin/openssl','pkey','-in',str(ARCHIVE_KEY),'-pubout'))==self.planner['key_id'](archivepub),'ARCHIVE_SIGNER_KEY_MISMATCH');lab=obj(self.lab('probe'));require(lab['outcome']=='LAB_READINESS_NO_ADMISSION' and lab['live_apply_allowed'] is False and HEX.fullmatch(lab['lab']),'LAB_PROBE_REFUSED');self.lab_id=lab['lab']
        return {'old':self.old,'new':self.new,'db':self.dbid,'identity':self.db_identity,'volume':self.volume,'images':self.oldids|{'new_'+k:v for k,v in self.newids.items()},'lab':self.lab_id,'retired_ollama_peer':self.ollama_peer,'schema':self.plan['old']['prisma_tree'],'env_sha':hashlib.sha256(self.env).hexdigest(),'compose':self.composedigests}
    def preflight(self):
        require(not os.path.lexists(GUARD),'UNRESOLVED_RELEASE_GUARD')
        baseline=self.observe_baseline()
        lab=obj(self.lab('probe'));require(lab['lab']==self.lab_id and lab['live_apply_allowed'] is False,'LAB_IDENTITY_CHANGED')
        db_bytes=self.db().json('SELECT to_json(pg_database_size(current_database()))')
        media_bytes=int(cmd('/usr/bin/du','--apparent-size','--bytes','--summarize',str(MEDIA),timeout=120).decode().split()[0])
        require(type(db_bytes) is int and db_bytes>0 and media_bytes>0 and shutil.disk_usage(HDD).free>db_bytes+media_bytes+STORAGE_MARGIN and shutil.disk_usage(STATE).free>db_bytes*3+media_bytes*2+STORAGE_MARGIN and lab['docker_free_bytes']>6*db_bytes+STORAGE_MARGIN,'INSUFFICIENT_FRESH_BACKUP_OR_LAB_SPACE')
        self.load_lab_images()
        return baseline
    def recovery_baseline(self):
        require(read_file(STATE/'deployed-sha',private=True).decode().strip()==self.old,'LIVE_DEPLOYED_SHA_MISMATCH')
        require(not dock('ps','-a','--filter','name=^/usd-reviewed-migrate-'+self.nonce+'$','--format','{{.Names}}').strip(),'LIVE_MIGRATION_CONTAINER_EXISTS')
        baseline=self.observe_baseline()
        containers=(self.apiid,self.frontid,self.dbid,self.rustid)
        self.verify_old_signatures()
        # Public helper must actually pass with the original deployed app, not
        # merely an HTTP 200 on an arbitrary route. Also recheck dormant market.
        self.health(self.old,self.oldids)
        lab=obj(self.lab('probe'))
        require(lab.get('lab')==self.lab_id and lab.get('live_apply_allowed') is False and lab.get('outcome')=='LAB_READINESS_NO_ADMISSION','LAB_IDENTITY_CHANGED')
        require(read_file(STATE/'deployed-sha',private=True).decode().strip()==self.old and self.observe_baseline()==baseline
                and containers==(self.apiid,self.frontid,self.dbid,self.rustid),'RECOVERY_BASELINE_DRIFT')
        require(not dock('ps','-a','--filter','name=^/usd-reviewed-migrate-'+self.nonce+'$','--format','{{.Names}}').strip(),'LIVE_MIGRATION_CONTAINER_EXISTS')
        return baseline
    def quiesce(self):
        dock('stop','-t','30',self.apiid,timeout=45);dock('pause',self.rustid);self.assert_quiesced()
    def backup_and_rehearse(self,deadline):
        def left(cap):
            available=int(deadline-time.monotonic());require(available>0,'BACKUP_WINDOW_EXPIRED');return min(cap,available)
        self.original=self.profile['capture_before'](self.db(),self.oldmap,self.newmap);self.assert_quiesced()
        self.backup.mkdir(mode=0o700);self.other.parent.mkdir(mode=0o700,exist_ok=True);private_dir(self.other.parent);self.other.mkdir(mode=0o700)
        fsync_dir(self.backup.parent);fsync_dir(self.other.parent);fsync_dir(self.other.parent.parent)
        self.verify_devices()
        validate_pair_devices((self.backup,self.other),self.devices)
        mounts=mountpoints();require(nearest_mount(self.backup,mounts)==Path('/') and nearest_mount(self.other,mounts)==HDD,'PAIR_NESTED_MOUNT_MISMATCH')
        pg=self.backup/'postgres.dump';media=self.other/'rustfs.tar';archive=self.backup/'rustfs.tar'
        with pg.open('xb') as f:
            dock('exec',self.dbid,'sh','-c','exec pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"',out=f,timeout=left(1800));f.flush();os.fsync(f.fileno())
        require(pg.stat().st_size>5 and pg.open('rb').read(5)==b'PGDMP','INVALID_FRESH_POSTGRES_ARCHIVE')
        with pg.open('rb') as f:dock('exec','-i',self.dbid,'pg_restore','--list',stdin=f,out=subprocess.DEVNULL,timeout=left(60))
        # Exact tar data/metadata from paused RustFS source, no symlink-following.
        dev=MEDIA.stat().st_dev;entries=0
        for directory,folders,files in os.walk(MEDIA,followlinks=False):
            for name in folders+files:
                entry=(Path(directory)/name).lstat();entries+=1
                require(entries<=250000 and entry.st_dev==dev and (stat.S_ISDIR(entry.st_mode) or stat.S_ISREG(entry.st_mode) and entry.st_nlink==1),'UNREVIEWED_RUSTFS_ENTRY')
            left(1800)
        require(entries>0,'EMPTY_RUSTFS_SOURCE')
        cmd('/usr/bin/tar','--create','--file',str(media),'--directory',str(MEDIA),'--numeric-owner','--acls','--xattrs','--one-file-system','.',timeout=left(1800))
        os.chmod(media,0o600)
        with media.open('rb') as f:os.fsync(f.fileno())
        cmd('/usr/bin/tar','--compare','--file',str(media),'--directory',str(MEDIA),'--numeric-owner','--acls','--xattrs',timeout=left(1800))
        pair_copy(pg,self.other/'postgres.dump',deadline);pair_copy(media,archive,deadline)
        # Actually restore RustFS to a fresh directory, compare archive against it.
        require(shutil.rmtree.avoids_symlink_attacks,'SAFE_TEMP_RESTORE_CLEANUP_UNAVAILABLE')
        with tempfile.TemporaryDirectory(prefix='media-restore-',dir=self.folder) as temp:
            restore=Path(temp)
            cmd('/usr/bin/tar','--extract','--file',str(archive),'--directory',str(restore),'--numeric-owner','--same-owner','--same-permissions','--acls','--xattrs',timeout=left(1800))
            cmd('/usr/bin/tar','--compare','--file',str(archive),'--directory',str(restore),'--numeric-owner','--acls','--xattrs',timeout=left(1800))
        hashes={'archive_sha':file_hash(pg),'media_sha':file_hash(archive)}
        manifest=(hashes['archive_sha']+'  postgres.dump\n'+hashes['media_sha']+'  rustfs.tar\n').encode()
        for d in (self.backup,self.other):durable(d/'SHA256SUMS',manifest)
        self.verify_devices(files=True)
        hashes['media_manifest_sha']=hashlib.sha256(manifest).hexdigest()
        self.assert_quiesced();require(self.profile['capture_before'](self.db(),self.oldmap,self.newmap)==self.original,'SOURCE_CHANGED_DURING_BACKUP')
        # Stage only PG archive inside same machine's private namespace. The media
        # archive has already been extracted/read-back on the separate devices.
        self.local_lab.mkdir(mode=0o700,parents=True);private_dir(self.local_lab);pair_copy(pg,self.local_lab/'postgres.dump',deadline)
        durable(self.local_lab/'plan.json',canonical(self.plan));durable(self.local_lab/'SHA256SUMS',manifest)
        now=int(time.time());permit={'version':2,'source_sha':self.profile['logical_receipt'](self.db(),self.original),'purpose':'usd.reviewed-market.archive-only.v1','plan_sha':digest(self.plan),'profile_sha':self.permit['profile_sha'],'lab':self.lab_id,'nonce':self.nonce,'issued':now,'expires':min(now+3600,self.permit['expires']),'pair':self.nonce,'images':{'old_api':self.oldids['api'],'new_api':self.newids['api'],'old_frontend':self.oldids['frontend'],'new_frontend':self.newids['frontend'],'postgres':self.pgimage},**hashes}
        raw=canonical(permit);durable(self.local_lab/'permit.json',raw)
        # Sign only archive scope; owner permit separately verified before/after.
        sig=cmd('/usr/bin/openssl','pkeyutl','-sign','-inkey',str(ARCHIVE_KEY),'-rawin','-in',str(self.local_lab/'permit.json'),timeout=10);require(len(sig)==64,'ARCHIVE_SIGNATURE_FAILED');durable(self.local_lab/'permit.sig',sig)
        remaining=int(deadline-time.monotonic());require(remaining>=60,'MAINTENANCE_EXPIRED_BEFORE_REHEARSAL')
        self.lab_started=True
        outcome=obj(self.lab('rehearse',self.nonce,timeout=remaining));require(outcome['outcome']=='ARCHIVE_REHEARSAL_ONLY_NO_ADMISSION' and outcome['live_apply_allowed'] is False and outcome['plan_sha']==digest(self.plan) and all(outcome[k]==v for k,v in hashes.items()) and outcome['source_verified'] is True and outcome['source_sha']==permit['source_sha'] and outcome['semantic']['old_rows_preserved'] is True and outcome['semantic']['new_ledgers_empty'] is True and outcome['semantic']['exact_complete_history']==len(self.newmap),'ISOLATED_ARCHIVE_OR_ROLLBACK_FAILED')
        evidence={**hashes,'restore':outcome,'source_sha':digest(self.original),'rustfs_restored':True};durable(self.folder/'evidence.json',canonical(evidence));self.evidence=evidence
        # Only the ephemeral lab copy is retired, never either actual pair.
        for name in ('postgres.dump','plan.json','permit.json','permit.sig','SHA256SUMS'):(self.local_lab/name).unlink()
        fsync_dir(self.local_lab);self.local_lab.rmdir();fsync_dir(self.local_lab.parent)
        return evidence
    def final_review(self,evidence):
        self.assert_quiesced();self.verify_devices(files=True);require(self.validate_configs()==(self.rendered_old,self.rendered_new),'PROSPECTIVE_COMPOSE_CHANGED')
        self.verify_old_signatures()
        require(self.newids==self.signatures() and self.profile['capture_before'](self.db(),self.oldmap,self.newmap)==self.original and self.evidence==evidence and read_runtime_env()[0]==self.env and read_file(PIN,private=True).decode().strip()==self.plan['old']['prisma_tree'],'BASELINE_DRIFT')
        for d in (self.backup,self.other):
            require(file_hash(d/'postgres.dump')==evidence['archive_sha'] and file_hash(d/'rustfs.tar')==evidence['media_sha'] and file_hash(d/'SHA256SUMS')==evidence['media_manifest_sha'],'PERSISTED_PAIR_CHANGED')
    def apply(self):
        self.assert_quiesced();name='usd-reviewed-migrate-'+self.nonce
        path=self.folder/'runtime.env';durable(path,('DATABASE_URL='+self.runtime_url+'\n').encode())
        try:
            with (self.folder/'migration.log').open('xb') as output:
                dock('run','--rm','--name',name,'--pull','never','--network',NET,'--memory=512m','--memory-swap=512m','--cap-drop=ALL','--security-opt=no-new-privileges','--env-file',str(path),'--entrypoint','timeout',self.newids['api'],'540s','/app/node_modules/.bin/prisma','migrate','deploy','--config','/app/prisma7.config.ts',out=output,timeout=600)
        finally:
            # Exact invocation only. A timeout never clears durable guard.
            if dock('ps','-a','--filter','name=^/'+name+'$','--format','{{.Names}}').strip():dock('rm','-f','-v',name)
            path.unlink(missing_ok=True)
    def verify_database(self):
        self.assert_quiesced();self.profile['verify_after'](self.db(),self.original,self.oldmap,self.newmap)
    def promote_pin(self):
        require(read_file(PIN,private=True).decode().strip()==self.plan['old']['prisma_tree'],'SCHEMA_PIN_CHANGED');durable(PIN,(self.plan['new']['prisma_tree']+'\n').encode(),True);self.pin_changed=True
    def prove_verified_database(self,evidence):
        # Called only by the original quiesced transition after verified SQL
        # and pin promotion. Persist stable hashes, never source rows or credentials.
        self.assert_quiesced();self.verify_devices(files=True)
        pin=read_file(PIN,private=True).decode().strip()
        require(self.pin_changed and pin==self.plan['new']['prisma_tree'] and self.evidence==evidence
                and read_runtime_env()[0]==self.env,'POST_SQL_BASELINE_DRIFT')
        require(self.signatures()==self.newids and self.validate_configs()==(self.rendered_old,self.rendered_new),'POST_SQL_APPLICATION_SCOPE_DRIFT')
        self.verify_old_signatures();self.verify_database()
        history=self.profile['exact_history'](self.db(),self.newmap)
        for d in (self.backup,self.other):
            require(file_hash(d/'postgres.dump')==evidence['archive_sha'] and file_hash(d/'rustfs.tar')==evidence['media_sha'] and file_hash(d/'SHA256SUMS')==evidence['media_manifest_sha'],'PERSISTED_PAIR_CHANGED')
        self.assert_quiesced()
        self.preserve_application_env()
        return {'database_identity_sha':digest({'db':self.dbid,'identity':self.db_identity,'volume':self.volume}),
                'schema_pin':pin,'history_sha':digest(history),
                'paired_backup_sha':digest({'pair':self.nonce,'devices':self.devices,'archive_sha':evidence['archive_sha'],'media_sha':evidence['media_sha'],'manifest_sha':evidence['media_manifest_sha']}),
                'old_env_sha':hashlib.sha256(self.env).hexdigest(),'new_env_sha':hashlib.sha256(self.newenv).hexdigest(),
                'images_sha':digest({'old':self.oldids,'new':self.newids,'postgres':self.pgimage})}
    def preserve_application_env(self):
        # Save exact root-private rollback/candidate snapshots BEFORE the
        # durable post-SQL proof. A partial write cannot authorize recovery.
        require(read_runtime_env()[0]==self.env and prospective_env(self.env,self.old,self.new)==self.newenv,'POST_SQL_ENV_DRIFT')
        durable(self.folder/'old.env',self.env);durable(self.folder/'new.env',self.newenv)
        require(read_file(self.folder/'old.env',private=True)==self.env and read_file(self.folder/'new.env',private=True)==self.newenv,'POST_SQL_ENV_SNAPSHOTS_CHANGED')
    def record_post_sql_verified(self,guard,plan,p,scope,verify):
        helper=runpy.run_path(str(INSTALL/'reviewed-app-recovery.py'))
        helper['record_post_sql_verified'](self,guard,self.folder,plan,scope,p['nonce'],
              lambda path:read_file(path,65536,True),durable,verify)
    def compose(self,*args,envfile=ENVFILE):
        current,_=read_runtime_env()
        require(all(file_hash(Path(p))==h for p,h in self.composedigests.items()),'TRUSTED_COMPOSE_CHANGED')
        flags=[f for p in self.cfiles for f in ('-f',str(p))]
        out=dock('compose','--project-name','usd-home','--project-directory',str(DEPLOY),'--env-file',str(envfile),*flags,*args,timeout=180)
        require(read_runtime_env()[0]==current,'RUNTIME_ENV_CHANGED_DURING_COMPOSE');return out
    def validate_configs(self):
        require(read_runtime_env()[0]==self.env,'DEPLOY_ENV_CHANGED')
        old=obj(self.compose('config','--format','json'));validate_rendered(old,self.env,self.old)
        fd,temp=tempfile.mkstemp(prefix='prospective-env-',dir=self.folder)
        try:
            with os.fdopen(fd,'wb') as f:f.write(self.newenv);f.flush();os.fsync(f.fileno())
            candidate=obj(self.compose('config','--format','json',envfile=Path(temp)));validate_rendered(candidate,self.newenv,self.new)
        finally:Path(temp).unlink(missing_ok=True)
        return old,expected_candidate_config(old,candidate,self.old,self.new)
    def media_resume(self):
        item=container('usd-s3','rustfs',True);require(item['Id']==self.rustid,'RUSTFS_CONTAINER_CHANGED')
        if item['State']['Paused']:dock('unpause',self.rustid)
    def health(self,rev,ids):
        reason='UNKNOWN'
        for _ in range(12):
            try:
                step='APP_IMAGES'
                for svc in ('api','frontend'):
                    item=container('usd-home',svc);require(item['Image']==ids[svc] and item['Config']['Image']=='ghcr.io/kolyagazha89/usd-2.0-'+svc+':'+rev,'APP_IMAGE_MISMATCH')
                step='APP_DATABASE';api=container('usd-home','api');db=container('usd-home','db');verify_runtime_env(read_runtime_env()[0],api,db)
                runtime,volume=verify_db(api,db)
                require(db['Id']==self.dbid and runtime==self.runtime_url and volume==self.volume and self.identity()==self.db_identity and actual_app_identity(api['Id'])==self.db_identity,'APP_DATABASE_IDENTITY_CHANGED')
                statusjs="(async()=>{const r=await fetch('http://127.0.0.1:3000/market/status',{signal:AbortSignal.timeout(5000)});if(r.status!==200)process.exit(1);const x=await r.json();if(x.enabled!==false||x.sandbox!==false||x.storefrontOpen!==false||x.commercial===true||x.stockOperations===true||x.offline===true)process.exit(1)})().catch(()=>process.exit(1))"
                step='MARKET_DORMANCY';dock('exec',api['Id'],'node','-e',statusjs,timeout=10)
                step='PUBLIC_PRERELEASE';self.helper('usd-verify-prerelease',rev);return
            except (Refused,subprocess.SubprocessError) as exc:reason=step+'_'+safe_reason(exc);time.sleep(5)
        raise Refused('APP_HEALTH_'+reason)
    def resume_original(self):
        self.media_resume();item=container('usd-home','api',True);require(item['Id']==self.apiid,'ORIGINAL_API_ID_CHANGED')
        if not item['State']['Running']:dock('start',self.apiid)
        self.health(self.old,self.oldids)
    def verify_abort(self):
        if self.lab_started:
            proof=obj(self.lab('probe'));require(proof.get('lab')==self.lab_id and proof.get('live_apply_allowed') is False,'PRIVATE_LAB_CLEANUP_UNPROVEN')
    def release(self):
        require(self.pin_changed and self.signatures()==self.newids and read_runtime_env()[0]==self.env,'FINAL_APP_SCOPE_CHANGED')
        newenv=prospective_env(self.env,self.old,self.new);require(newenv==self.newenv and self.validate_configs()==(self.rendered_old,self.rendered_new),'PROSPECTIVE_COMPOSE_CHANGED')
        # The exact private snapshots were fsynced before the post-SQL proof.
        staged=self.folder/'new.env'
        require(read_file(self.folder/'old.env',private=True)==self.env and read_file(staged,private=True)==newenv,'POST_SQL_ENV_SNAPSHOTS_CHANGED')
        self.compose('config','--quiet');validate_rendered(obj(self.compose('config','--format','json',envfile=staged)),newenv,self.new)
        self.app_changed=True;replace_runtime_env(self.env,newenv);actual=obj(self.compose('config','--format','json'));validate_rendered(actual,newenv,self.new);require(actual==self.rendered_new,'ACTUAL_COMPOSE_CHANGED_AFTER_ATOMIC_ENV_SWITCH');self.media_resume();self.compose('up','-d','--pull','never','--no-deps','api','frontend');self.health(self.new,self.newids)
        self.profile['exact_history'](self.db(),self.newmap)
        durable(STATE/'deployed-sha',(self.new+'\n').encode(),True)
    def rollback_compatible(self):
        # Only after exact DB semantic proof. Preserve migrated pin; never reverse SQL.
        if self.app_changed:
            self.verify_old_signatures()
            current=read_runtime_env()[0];require(current in (self.env,self.newenv),'ROLLBACK_RUNTIME_ENV_CHANGED')
            replace_runtime_env(current,self.env);actual=obj(self.compose('config','--format','json'));validate_rendered(actual,self.env,self.old);require(actual==self.rendered_old,'ROLLBACK_COMPOSE_DRIFT');self.media_resume();self.compose('up','-d','--pull','never','--no-deps','api','frontend');self.health(self.old,self.oldids)
        else:self.resume_original()
        restore_deployed_marker(self.old,self.new)


def main(argv):
    require(os.geteuid()==0 and sys.flags.isolated==1 and Path(__file__)==INSTALL/'reviewed-complex-host.py','ROOT_REVIEWED_INSTALL_REQUIRED')
    require((len(argv)==2 and argv[0]=='status' and NONCE.fullmatch(argv[1])) or (len(argv)==3 and argv[0] in ('permit-template','preflight','run','recover-pre-sql') and argv[1] in PROFILES and NONCE.fullmatch(argv[2])) or (len(argv)==5 and argv[0]=='approve' and argv[1] in PROFILES and NONCE.fullmatch(argv[2]) and HEX.fullmatch(argv[3]) and argv[4]=='--owner-confirmed') or (len(argv)==4 and argv[0]=='renew-safe-abort' and argv[1] in PROFILES and NONCE.fullmatch(argv[2]) and NONCE.fullmatch(argv[3]) and argv[2]!=argv[3]),'USAGE: status NONCE | permit-template|preflight|run|recover-pre-sql PROFILE NONCE | approve PROFILE NONCE PLAN_SHA --owner-confirmed | renew-safe-abort PROFILE OLD_NONCE NEW_NONCE')
    require(not any(k.startswith(('DOCKER_','COMPOSE_','LD_','PYTHON','GIT_','OPENSSL_')) for k in os.environ),'UNTRUSTED_CONTEXT');os.umask(0o077)
    for path in (STATE,WORK):private_dir(path)
    if argv[0]=='status':
        guard_present=os.path.lexists(GUARD)
        if guard_present:
            data=obj(read_file(GUARD,4096,True))
            if data.get('purpose')!=PURPOSE or data.get('nonce')!=argv[1]:print('FOREIGN_SCHEMA_GUARD');return 1
        elif os.path.lexists(WORK/('finished-'+argv[1]+'.json')):data=obj(read_file(WORK/('finished-'+argv[1]+'.json'),4096,True))
        elif os.path.lexists(WORK/('spent-'+argv[1]+'.json')):print('CONSUMED_NO_COMPLETION_REVIEW_REQUIRED');return 1
        else:print('NOT_STARTED');return 0
        phase=data.get('phase');require(phase in ('PREPARING','WRITERS_QUIESCED','RESTORE_VERIFIED','APPLYING','DB_VERIFIED','PIN_PROMOTED','APP_VERIFIED','RELEASED','ABORTED_SAFE','ABORTED_LAB_CLEANUP_REQUIRED','RECOVERY_REQUIRED'),'UNRECOGNIZED_HOST_PHASE')
        if guard_present and phase in ('RELEASED','ABORTED_SAFE'):
            print('TERMINAL_GUARD_STILL_PRESENT_REVIEW_REQUIRED');return 1
        print(phase);return 0 if phase in ('RELEASED','ABORTED_SAFE') else 1
    for name in ('reviewed-complex-host.py','reviewed-complex-plan.py','reviewed-market-profile.py','rehearse-schema-data-check.py','reviewed-app-recovery.py'):root_file(INSTALL/name)
    folder=WORK/argv[2];private_dir(folder)
    # Acquire the same root-owned lock as timer; never start/stop timer itself.
    lockst=root_file(LOCK);fd=os.open(LOCK,os.O_RDWR|os.O_NOFOLLOW);require(os.fstat(fd)==lockst,'DEPLOY_LOCK_CHANGED');os.dup2(fd,9,inheritable=True)
    if fd!=9:os.close(fd)
    os.set_inheritable(9,True)
    fcntl.flock(9,fcntl.LOCK_EX|fcntl.LOCK_NB);os.environ['USD_DEPLOY_LOCK_HELD']='1'
    planner=runpy.run_path(str(INSTALL/'reviewed-complex-plan.py'));profile=runpy.run_path(str(INSTALL/PROFILES[argv[1]]));names=('reviewed-complex-host.py','reviewed-complex-plan.py','reviewed-market-profile.py','rehearse-schema-data-check.py','reviewed-app-recovery.py')
    labnames=('reviewed-market-archive.py','reviewed-complex-plan.py','reviewed-market-profile.py','rehearse-schema-data-check.py')
    package={name:file_hash(INSTALL/name) for name in names}
    for name in labnames:
        root_file(LAB_INSTALL/name);package['lab/'+name]=file_hash(LAB_INSTALL/name)
        if name in names:require(package['lab/'+name]==package[name],'HOST_LAB_PROFILE_PACKAGE_MISMATCH')
    scope=(argv[1],file_hash(INSTALL/PROFILES[argv[1]]),digest(package))
    plan=planner['decode_json'](read_file(folder/'plan.json',private=True),canonical_only=True)
    if argv[0]=='renew-safe-abort':
        require(not os.path.lexists(GUARD) and not os.path.lexists(WORK/argv[3]) and not os.path.lexists(WORK/('spent-'+argv[3]+'.json')),'RECOVERY_OR_NONCE_REVIEW_REQUIRED')
        previous=planner['decode_json'](read_file(folder/'permit.json',4096,True),maximum=4096,canonical_only=True)
        finished=planner['decode_json'](read_file(WORK/('finished-'+argv[2]+'.json'),4096,True),maximum=4096,canonical_only=True)
        retry=renewed_permit(previous,finished,argv[2],argv[3],plan,scope,int(time.time()));planner['main_tip'](plan['new']['commit'])
        # Single consumed renewal tombstone, no automatic loops. A crash here
        # fails closed, never creates a second retry under the same authorization.
        durable(WORK/('renewed-'+argv[2]+'.json'),canonical({'old_nonce':argv[2],'new_nonce':argv[3],'plan_sha':digest(plan)}))
        target=WORK/argv[3];target.mkdir(mode=0o700);fsync_dir(WORK);durable(target/'plan.json',canonical(plan));durable(target/'permit.json',canonical(retry));print('FRESH_SAFE_ABORT_RETRY_AUTHORIZED_ONE_USE');return 0
    if argv[0]=='permit-template':
        profile['manifests_from_plan'](plan);require(not os.path.lexists(GUARD) and not os.path.lexists(WORK/('spent-'+argv[2]+'.json')),'RECOVERY_OR_NONCE_REVIEW_REQUIRED');planner['main_tip'](plan['new']['commit'])
        now=int(time.time());sys.stdout.buffer.write(canonical({'version':1,'purpose':PURPOSE,'nonce':argv[2],'plan_sha':digest(plan),'profile':scope[0],'profile_sha':scope[1],'package_sha':scope[2],'backup_policy':POLICY,'not_before':now,'expires':now+7200,'window_seconds':3600,'retry_of':None,'retry_count':0}));return 0
    if argv[0] in ('preflight','approve'):
        raw=read_file(folder/'scope.json',4096,True);scope_doc=planner['decode_json'](raw,maximum=4096,canonical_only=True)
        permit_template(scope_doc,plan,scope,argv[2],int(time.time()))
        if argv[0]=='approve':
            # Same authenticated root operator trust as protocol3 and the
            # reviewed Studio root-only owner gate. This command is to be
            # invoked only after explicit owner approval of this exact plan.
            # A generated template/preflight is not a live authorization.
            require(scope_doc['retry_count']==0 and argv[3]==digest(plan) and not os.path.lexists(GUARD) and not os.path.lexists(WORK/('spent-'+argv[2]+'.json')),'EXACT_OWNER_SCOPE_OR_RECOVERY_REFUSED')
            planner['main_tip'](plan['new']['commit']);permit={**scope_doc,'authority':AUTHORITY,'approved_at':int(time.time())}
            permit_valid(permit,plan,scope,argv[2],int(time.time()));durable(folder/'permit.json',canonical(permit));print('OWNER_AUTHORIZATION_RECORDED_ONE_USE');return 0
        UbuntuAdapter(plan,scope_doc,planner,profile,folder).preflight();print('PREFLIGHT_OK_NO_LIVE_MUTATION');return 0
    raw=read_file(folder/'permit.json',4096,True);permit=planner['decode_json'](raw,maximum=4096,canonical_only=True)
    def verify():
        # Re-read trusted mode/root owner/exact bytes and immutable plan/code.
        require(read_file(folder/'permit.json',4096,True)==raw and planner['decode_json'](read_file(folder/'plan.json',private=True),canonical_only=True)==plan,'OWNER_AUTHORIZATION_OR_PLAN_CHANGED')
        current={name:file_hash(INSTALL/name) for name in names}
        for name in labnames:root_file(LAB_INSTALL/name);current['lab/'+name]=file_hash(LAB_INSTALL/name)
        require(digest(current)==scope[2],'REVIEWED_PACKAGE_CHANGED');return True
    adapter=UbuntuAdapter(plan,permit,planner,profile,folder)
    if argv[0]=='recover-pre-sql':
        # The installed package digest must match the original permit, not a
        # historical release-specific hash or a caller-provided override.
        require(permit.get('package_sha')==scope[2],'EXACT_PREVIOUS_PACKAGE_CHANGED')
        outcome=recover_pre_sql(adapter,plan,permit,scope,package['reviewed-complex-host.py'],Guard(GUARD,WORK),folder,verify);print(outcome);return 0
    permit_valid(permit,plan,scope,argv[2],int(time.time()));verify()
    outcome=execute(adapter,plan,permit,scope,Guard(GUARD,WORK),verify);print(outcome);return 0

if __name__=='__main__':
    try:
        def interrupt(*args):raise Refused('CONTROLLER_INTERRUPTED')
        signal.signal(signal.SIGTERM,interrupt);signal.signal(signal.SIGINT,interrupt)
        sys.exit(main(sys.argv[1:]))
    except Refused as e:print(str(e),file=sys.stderr)
    except Exception as exc:print('REVIEWED_HOST_REFUSED_OR_RECOVERY_REQUIRED: '+type(exc).__name__,file=sys.stderr)
    sys.exit(1)
