#!/usr/bin/python3 -I
"""Private, archive-only logical receipt diagnosis. No live DB or SQL migration."""
import contextlib, hashlib, itertools, json, os, re, runpy, secrets, selectors, stat, subprocess, sys, time
from pathlib import Path
INSTALL=Path('/usr/local/libexec/usd-reviewed-market-lab')
SELF=INSTALL/'diagnostic-old-api-startup.py'
DIAGNOSTIC=INSTALL/'diagnostic-rehearse.py'
DIAGNOSTIC_SHA='6ccbd0b841ac2a1bb3a701910e4215c714d47a20511e8b49fc966b159f0d5c24'
ROOT=Path('/var/lib/usd841-lab/reviewed-market')
KEY=Path('/etc/usd-reviewed-lab/archive-review-ed25519.pem')
FILES={'reviewed-market-archive.py':'87e67d94122941ff5919a15db4a2348d21f274d261c5abab164ea9aab48a1692','reviewed-complex-plan.py':'38ad9e158f24f47eacea752e8f89e11c9305c67f13a7cd84c87e16ec2e43f7ec','reviewed-market-profile.py':'7e92cb74bc5743d33b0d3ba619f3b412a4d0152da6eaa15a80dcf04faf2a5b4b','rehearse-schema-data-check.py':'b2c373d1b11f5948deedeae13e7486a9be081c5b1a8ee2fe3e9c1cf8859310f8'}
COMPONENTS=('columns','history','hashes','constraints','triggers')
HEX=re.compile(r'[a-f0-9]{64}'); NAME=re.compile(r'[A-Za-z_][A-Za-z0-9_]{0,62}'); NONCE=re.compile(r'[a-f0-9]{32}')
LIMIT=8*1024*1024
class Block(RuntimeError): pass
def req(ok,reason):
    if not ok: raise Block(reason)
def canonical(value):return json.dumps(value,ensure_ascii=True,sort_keys=True,separators=(',',':'),allow_nan=False).encode('ascii')
def digest(value):return hashlib.sha256(canonical(value)).hexdigest()
def safe_name(value):return value if isinstance(value,str) and NAME.fullmatch(value) else '<noncanonical>'
def string(value):return type(value) is str and len(value)<=32768

def trusted(path):
    for p in reversed(path.parents):
        st=p.lstat();req(stat.S_ISDIR(st.st_mode) and st.st_uid==0 and not st.st_mode&0o022,'UNTRUSTED_DIAGNOSTIC_PARENT')
    st=path.lstat();req(stat.S_ISREG(st.st_mode) and st.st_uid==0 and st.st_nlink==1 and not st.st_mode&0o022 and 0<st.st_size<=1024*1024,'UNTRUSTED_DIAGNOSTIC_FILE')
    return st

def verify_package():
    for filename,expected in FILES.items():
        p=INSTALL/filename;trusted(p);req(hashlib.sha256(p.read_bytes()).hexdigest()==expected,'ORIGINAL_ARCHIVE_PACKAGE_CHANGED')

REPLAY_STAGES=('NETWORK_CREATE','VOLUME_CREATE','POSTGRES_START','POSTGRES_READY','POSTGRES_IDENTITY','POSTGRES_RESTORE',
 'SOURCE_BASELINE','SOURCE_LOGICAL_RECEIPT','OLD_API_BASELINE_SMOKE','OLD_API_BASELINE_CHECK','MIGRATE_RESTORE','MIGRATED_SEMANTICS',
 'NEW_API_MIGRATED_SMOKE','OLD_API_MIGRATED_SMOKE','NEW_API_MIGRATED_CHECK','OLD_API_MIGRATED_CHECK',
 'NEW_FRONTEND_STATIC_SMOKE','OLD_FRONTEND_STATIC_SMOKE','PAIR_REVERIFY')
ROUTE_NAMES=('ROOT','STUDIOS','STUDIO_CITIES','STUDIO_FEED','STUDIO_FEED_AUTH','MARKET_STATUS','MARKET_ORDERS_AUTH','ADMIN_HEALTH_AUTH')
REPLAY_REASONS={'COMMAND_FAILED','TIMEOUT','CHECK_FAILED','NOT_PG18','SOURCE_TO_RESTORED_LOGICAL_PROOF_MISMATCH',
 'OLD_API_CHANGED_BASELINE','API_CHANGED_MIGRATED_BASELINE','LAB_SERVICE_NOT_READY','FRONTEND_REVISION_MISMATCH',
 'NOT_POSTGRES_CUSTOM_ARCHIVE','PAIRED_BACKUP_SHA_MISMATCH','PAIR_MANIFEST_TOO_LARGE','PAIR_MANIFEST_INVALID','PAIR_MANIFEST_CONTENT_MISMATCH','RUSTFS_TAR_SHA_MISMATCH'}
REPLAY_REASONS|={'LAB_SERVICE_NOT_READY_'+r for r in ('CONTAINER_EXEC_FAILED','PROBE_TIMEOUT','MARKET_DORMANCY_FAILED','RELEASE_FETCH_FAILED','RELEASE_REVISION_MISMATCH','PROBE_FAILED',*(name+'_'+kind for name in ROUTE_NAMES for kind in ('FETCH_FAILED','HTTP_MISMATCH')))}
REPLAY_CODES={'LAB_NAME_COLLISION','LAB_CLEANUP_REQUIRED'}|{stage+'_'+reason for stage in REPLAY_STAGES for reason in REPLAY_REASONS}|{'CLEANUP_REQUIRED_AFTER_'+stage for stage in REPLAY_STAGES}
def safe_replay_code(exc,enhanced):
    return 'PRIVATE_FULL_REPLAY_'+str(exc) if isinstance(exc,enhanced['Block']) and str(exc) in REPLAY_CODES else 'PRIVATE_FULL_REPLAY_FAILED'

def enhanced_replay(original):
    trusted(DIAGNOSTIC);req(hashlib.sha256(DIAGNOSTIC.read_bytes()).hexdigest()==DIAGNOSTIC_SHA,'EXACT_REVIEWED_DIAGNOSTIC_CHANGED')
    enhanced=runpy.run_path(str(DIAGNOSTIC))
    # The independently reviewed diagnostic only improves fixed stage/route
    # exit labels. Its exact bytes and isolation constants must agree.
    for key in ('DOCKER','ROOT','KEY','LAB_FLAGS','ENV','SMOKE','INSTALL','LAB_ROOT','LAB_CGROUP','HIDDEN','EMPTY','PURPOSE'):
        req(enhanced[key]==original[key],'DIAGNOSTIC_BOUNDARY_CHANGED')
    return enhanced

def validate_components(value):
    req(type(value) is dict and set(value)==set(COMPONENTS),'INVALID_COMPONENTS')
    c,h,r,k,t=(value[key] for key in COMPONENTS)
    req(type(c) is list and 0<len(c)<=4096 and type(k) is list and len(k)<=16384 and type(t) is list and len(t)<=16384,'INVALID_METADATA_COUNTS')
    req(type(h) is dict and 0<len(h)<=8192 and type(r) is dict and 0<len(r)<=512,'INVALID_HASH_COUNTS')
    for item in c:
        req(type(item) is dict and set(item)=={'table','kind','name','type','notnull','generated','identity','collation'} and all(string(item[key]) for key in ('table','kind','name','type','generated','identity','collation')) and type(item['notnull']) is bool,'INVALID_COLUMN_COMPONENT')
    for rows,field in ((k,'validated'),(t,'enabled')):
        for item in rows:
            req(type(item) is dict and set(item)=={'table','name','definition',field} and all(string(item[key]) for key in ('table','name','definition')) and (type(item[field]) is bool if field=='validated' else string(item[field])),'INVALID_SCHEMA_COMPONENT')
    for name,row in r.items():
        req(NAME.fullmatch(name) and type(row) is dict and set(row)=={'rows','digest'} and type(row['rows']) is int and row['rows']>=0 and type(row['digest']) is str and HEX.fullmatch(row['digest']),'INVALID_TABLE_HASH_COMPONENT')
    for name,row in h.items():
        req(type(name) is str and len(name)<=128 and type(row) is dict and set(row)=={'name','checksum','finished','rolledback','digest'} and string(row['name']) and type(row['checksum']) is str and HEX.fullmatch(row['checksum']) and type(row['digest']) is str and HEX.fullmatch(row['digest']) and type(row['finished']) is bool and type(row['rolledback']) is bool,'INVALID_HISTORY_COMPONENT')
    for rows in (c,k,t):
        names=[(item['table'],item['name']) for item in rows];req(len(set(names))==len(names),'DUPLICATE_METADATA_COMPONENT')
    return value

# Closed schema-only disclosure: the thirteen known enum-like CHECKs. No user data.
CHECKS={
 ('GarageCommentReplyReport','GarageCommentReplyReport_decision_check'):('decision',('DISMISS','HIDE')),
 ('GarageCommentReplyReport','GarageCommentReplyReport_reason_check'):('reason',('SPAM','ABUSE','OTHER')),
 ('GarageCommentReplyReport','GarageCommentReplyReport_state_check'):('state',('OPEN','CLOSED')),
 ('MarketTransferOperation','MarketTransferOperation_kind_check'):('kind',('DISPATCH','RECEIVE','RETURN')),
 ('ProfileLinkRequest','ProfileLinkRequest_status_check'):('status',('PENDING','APPROVED','REJECTED','CONFLICT')),
 ('StudioCommentReport','StudioCommentReport_decision_check'):('decision',('DISMISS','HIDE')),
 ('StudioCommentReport','StudioCommentReport_reason_check'):('reason',('SPAM','ABUSE','OTHER')),
 ('StudioCommentReport','StudioCommentReport_state_check'):('state',('OPEN','CLOSED')),
 ('StudioWorkComment','StudioWorkComment_state_check'):('state',('VISIBLE','REMOVED','HIDDEN')),
 ('TeamMembership','TeamMembership_status_check'):('status',('PENDING','APPROVED','REJECTED','LEFT')),
 ('TeamPost','TeamPost_kind_check'):('kind',('NEWS','ACHIEVEMENT')),
 ('TeamPost','TeamPost_status_check'):('status',('DRAFT','IN_REVIEW','PUBLISHED')),
 ('VenueReturnReview','VenueReturnReview_status_check'):('status',('PENDING','DEFERRED','APPROVED','APPLIED')),
}

def public_definition(value,rule):
    # Disclosure filter, NOT an equivalence algorithm. Only allow the precise
    # public migration's fixed column and closed status literals, SQL cast
    # vocabulary and punctuation. Unknown text is not emitted.
    if type(value) is not str or len(value)>512:return None
    col,expected=rule
    chunks=re.findall(r"'[A-Z_]{1,40}'|'\{[A-Z_,]{1,240}\}'|\"[a-z_]+\"|[A-Za-z_]+|::|[()\[\],=]|[ \t\n]+",value)
    if ''.join(chunks)!=value:return None
    literals=[];words=[]
    for t in chunks:
        if t.startswith("'"):
            body=t[1:-1];literals.extend(body[1:-1].split(',') if body.startswith('{') and body.endswith('}') else [body])
        elif re.fullmatch(r'"?[A-Za-z_]+"?',t):words.append(t.strip('"'))
    if sorted(literals)!=sorted(expected) or col not in words or set(words)-{col,'CHECK','ANY','ARRAY','text','character','varying','varchar','IN'}:return None
    return value

CHECK_SQL="""SELECT coalesce(json_agg(json_build_object('table',c.relname,'name',con.conname,
 'definition',pg_get_constraintdef(con.oid,false),'expr',pg_get_expr(con.conbin,con.conrelid,false),
 'type',con.contype,'validated',con.convalidated,'enforced',con.conenforced,'noinherit',con.connoinherit,
 'columns',(SELECT json_agg(a.attname ORDER BY k.ordinality) FROM unnest(con.conkey) WITH ORDINALITY AS k(num,ordinality) JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum=k.num))
 ORDER BY c.relname,con.conname),'[]') FROM pg_constraint con JOIN pg_class c ON c.oid=con.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND (c.relname,con.conname) IN ("""+','.join("('%s','%s')"%pair for pair in CHECKS)+");"

def ddl_report(current,restored,details):
    a={(row['table'],row['name']):row for row in restored['constraints']};b={(row['table'],row['name']):row for row in current['constraints']}
    req(type(details) is list and len(details)==len(CHECKS),'EXACT_DIAGNOSTIC_CHECK_SET_REQUIRED')
    actual={(row['table'],row['name']):row for row in details};req(set(actual)==set(CHECKS),'EXACT_DIAGNOSTIC_CHECK_SET_REQUIRED')
    out=[]
    for pair,rule in CHECKS.items():
        req(pair in a and pair in b,'EXACT_DIAGNOSTIC_CHECK_MISSING')
        d=actual[pair];req(set(d)=={'table','name','definition','expr','type','validated','enforced','noinherit','columns'} and d['type']=='c' and all(type(d[k]) is bool for k in ('validated','enforced','noinherit')) and d['columns']==[rule[0]],'UNREVIEWED_DIAGNOSTIC_CHECK_SHAPE')
        out.append({'table':pair[0],'name':pair[1],'column':rule[0],
         'current_pretty':public_definition(b[pair]['definition'],rule),'archive_pretty':public_definition(a[pair]['definition'],rule),
         'archive_plain':public_definition(d['definition'],rule),'archive_expr':public_definition(d['expr'],rule),
         'archive_validated':d['validated'],'archive_enforced':d['enforced'],'archive_noinherit':d['noinherit'],
         'current_validated':b[pair]['validated'],'all_text_known':all(public_definition(x,rule) is not None for x in (b[pair]['definition'],a[pair]['definition'],d['definition'],d['expr']))})
    return out

def exact_replay_proof(current,restored,details,signed):
    # The signed v1 source payload can be reconstructed ONLY with the exact
    # old archive rows/history and the source schema component. No current
    # row data is used; current rows may legitimately change after rollback.
    validate_components(current);validate_components(restored)
    req(all(current[key]==restored[key] for key in ('columns','history','triggers')),'NON_CHECK_METADATA_CHANGED')
    prior={**restored,'constraints':current['constraints']}
    req(digest(prior)==signed,'SIGNED_PRIOR_ARCHIVE_ROWS_NOT_PROVEN')
    a={(row['table'],row['name']):row for row in restored['constraints']};b={(row['table'],row['name']):row for row in current['constraints']}
    req(set(a)==set(b) and {pair for pair in a if a[pair]!=b[pair]}==set(CHECKS),'EXACT_THIRTEEN_CHECK_DIFFERENCES_REQUIRED')
    proof=ddl_report(current,restored,details)
    for row in proof:
        col,values=CHECKS[(row['table'],row['name'])]
        v1=', '.join("'%s'::character varying"%v for v in values)
        v2=', '.join("'%s'::character varying::text"%v for v in values)
        plain=', '.join("('%s'::character varying)::text"%v for v in values)
        expr=f"(({col})::text = ANY (ARRAY[{plain}]))"
        req(row['current_pretty']==f"CHECK ({col}::text = ANY (ARRAY[{v1}]::text[]))"
            and row['archive_pretty']==f"CHECK ({col}::text = ANY (ARRAY[{v2}]))"
            and row['archive_plain']==f"CHECK ({expr})" and row['archive_expr']==expr
            and row['current_validated'] is True and row['archive_validated'] is True
            and row['archive_enforced'] is True and row['archive_noinherit'] is False,
            'EXACT_CHECK_CAST_EQUIVALENCE_NOT_PROVEN')
    # Return only the private restored receipt, never a new signed permit.
    return digest(restored)

def report(current,restored,signed):
    validate_components(current);validate_components(restored);req(type(signed) is str and HEX.fullmatch(signed),'INVALID_SIGNED_RECEIPT')
    differs=[key for key in COMPONENTS if current[key]!=restored[key]]
    matches=[]
    for flags in itertools.product((False,True),repeat=len(differs)):
        chosen=dict(zip(differs,flags));payload={key:(current[key] if chosen.get(key,False) else restored[key]) for key in COMPONENTS}
        if digest(payload)==signed:
            matches.append({key:('current' if chosen[key] else 'archive') if key in chosen else 'equal' for key in COMPONENTS})
    def differences(key):
        a={(item['table'],item['name']):item for item in restored[key]};b={(item['table'],item['name']):item for item in current[key]};out=[]
        for item in sorted(set(a)|set(b)):
            if item not in a: fields=['missing_in_archive']
            elif item not in b: fields=['missing_in_current']
            else:fields=sorted(f for f in set(a[item])|set(b[item]) if a[item].get(f)!=b[item].get(f))
            if fields:out.append({'table':safe_name(item[0]),'name':safe_name(item[1]),'fields':fields})
        # Column order is meaningful even when dictionaries match.
        order_diff=set(key0 for key0 in {row['table'] for row in restored[key]}|{row['table'] for row in current[key]} if [row['name'] for row in restored[key] if row['table']==key0]!=[row['name'] for row in current[key] if row['table']==key0]) if key=='columns' else set()
        return {'difference_count':len(out),'examples':out[:60],'order_difference_tables':[safe_name(n) for n in sorted(order_diff)][:60]}
    table_diff=sorted(k for k in set(restored['hashes'])|set(current['hashes']) if restored['hashes'].get(k)!=current['hashes'].get(k))
    return {'outcome':'ARCHIVE_DIAGNOSTIC_ONLY_NO_ADMISSION','same_components':[k for k in COMPONENTS if k not in differs],'different_components':differs,'counts':{k:{'current':len(current[k]),'archive':len(restored[k])} for k in COMPONENTS},'signed_match_choices':matches,'combinations_checked':2**len(differs),'archive_row_and_history_proven':any(m['hashes'] in ('equal','archive') and m['history'] in ('equal','archive') for m in matches),'metadata_differences':{k:differences(k) for k in ('columns','constraints','triggers')},'table_hash_difference_count':len(table_diff),'table_hash_difference_names':[safe_name(n) for n in table_diff][:60],'live_apply_allowed':False}

# Fixed diagnostic classifier only; no raw stdout/stderr, stack, values or URLs.
ERROR_CODES=('ECONNREFUSED','ENOTFOUND','EAI_AGAIN','ETIMEDOUT','ECONNRESET','EACCES','EPERM','ENOENT','EADDRINUSE','ERR_MODULE_NOT_FOUND','MODULE_NOT_FOUND','ERR_INVALID_URL','ENOMEM','SIGKILL','ERR_REQUIRE_ESM')
CONFIG_KEYS=('JWT_SECRET','AUTH_COOKIE_SECURE','S3_ENDPOINT','S3_BUCKET','S3_ACCESS_KEY_ID','S3_SECRET_ACCESS_KEY','CORS_ORIGINS','CSRF_TRUSTED_ORIGINS','TRUST_PROXY_HOPS','DATABASE_URL','USD_SYNTHETIC_CANDIDATE','USD_VENUE_LAN_MODE','MAIL_PROVIDER','SMTP_EGRESS_ALLOWED','PORT')
def classify(raw):
    if not isinstance(raw,bytes):return []
    text=raw[:1024*1024].decode('utf-8','replace');out=set()
    for key in ERROR_CODES:
        if re.search(r'(?<![A-Z0-9_])'+key+r'(?![A-Z0-9_])',text):out.add(key)
    for code in ('P1000','P1001','P1002','P1003','P1010','P1011','P1012','P1013','P1017','P2002','P2021','P2022','P2024','P2028'):
        if re.search(r'(?<![A-Z0-9])'+code+r'(?![A-Z0-9])',text):out.add('PRISMA_'+code)
    # Only a key name plus a recognizable startup/config error, no values.
    for key in CONFIG_KEYS:
        if re.search(r'(?im)^.{0,80}'+key+r'.{0,180}(?:обязател|должен быть|must be|is required|missing|invalid|not configured|не настро|не задан)',text):out.add('CONFIG_'+key)
    for label,pat in (('PRISMA_INITIALIZATION',r'PrismaClientInitializationError'),('NEST_DEPENDENCY',r'Nest can.t resolve dependencies'),('NEST_BOOTSTRAP',r'Nest application successfully started'),('DATABASE_CONNECT',r'Can.t reach database server|database connection failed|password authentication failed'),('SYNTHETIC_VALIDATOR',r'synthetic candidate|Synthetic candidate|Синтетическ'),('PERMISSION_DENIED',r'Permission denied'),('MODULE_RESOLUTION',r'Cannot find module|Cannot find package'),('TYPE_ERROR',r'TypeError:'),('REFERENCE_ERROR',r'ReferenceError:'),('SYNTAX_ERROR',r'SyntaxError:')):
        if re.search(pat,text,re.I):out.add(label)
    return sorted(out)

def bounded_logs(module,name):
    # Exact private socket/name; bounded local log driver. No file on host and
    # no log text returned by this function; cap reading and time independently.
    proc=subprocess.Popen([*module['DOCKER'],'logs','--tail','120',name],cwd='/',env=module['ENV'],stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
    limit=2*1024*1024;deadline=time.monotonic()+8;buf=bytearray();reason=None
    try:
        with selectors.DefaultSelector() as sel:
            sel.register(proc.stdout,selectors.EVENT_READ)
            while True:
                left=deadline-time.monotonic()
                if left<=0 or not sel.select(left):reason='LOG_READ_TIMEOUT';break
                data=os.read(proc.stdout.fileno(),min(65536,limit+1-len(buf)))
                if not data:break
                buf.extend(data)
                if len(buf)>limit:reason='LOG_LIMIT_EXCEEDED';break
        if reason:return [reason]
        return classify(bytes(buf))
    finally:
        if proc.poll() is None:proc.kill()
        proc.wait();proc.stdout.close()

def inspect_state(module,name):
    try:
        state=json.loads(module['cmd']('inspect','--format','{{json .State}}',name,capture=True,timeout=8))
        status=state.get('Status');exitcode=state.get('ExitCode')
        return {'status':status if status in ('created','running','paused','restarting','removing','exited','dead') else 'unknown',
                'exit_code':exitcode if type(exitcode) is int and -1<=exitcode<=255 else None,
                'oom_killed':state.get('OOMKilled') is True,'running':state.get('Running') is True,
                'runtime_error_categories':classify(str(state.get('Error','')).encode('utf-8','replace'))}
    except Exception:return {'status':'unavailable','exit_code':None,'oom_killed':False,'running':False,'runtime_error_categories':[]}

def diagnose_old_api(original,enhanced,name,network,dburl,old_image,revision):
    gl=enhanced['smoke_api'].__globals__;cmd=gl['cmd'];wait=gl['wait_ready'];result={'outcome':'OLD_API_STARTUP_DIAGNOSTIC_ONLY','live_apply_allowed':False,'probe':'NOT_STARTED','state':None,'categories':[]}
    def capture():
        result['state']=inspect_state(enhanced,name);result['categories']=sorted(set(result['categories'])|set(bounded_logs(enhanced,name)))
    def scoped_cmd(*args,**kwargs):
        if args and args[0]=='run':
            args=list(args)
            req(args.count('--name')==1 and args[args.index('--name')+1]==name and args.count('--network')==1 and args[args.index('--network')+1]==network and args[-3:]==[old_image,'node','dist/main.js'] and args.count('--log-driver=none')==1,'UNEXPECTED_OLD_API_DIAGNOSTIC_RUN')
            idx=args.index('--log-driver=none');args[idx:idx+1]=['--log-driver=local','--log-opt','max-size=1m','--log-opt','max-file=1']
            try:return cmd(*args,**kwargs)
            except BaseException:
                result['probe']='CONTAINER_RUN_FAILED';capture();raise
        return cmd(*args,**kwargs)
    def scoped_wait(container,probe,seconds=120,diagnostics=None):
        req(container==name and diagnostics==enhanced['SMOKE_EXIT_CODES'],'UNEXPECTED_OLD_API_DIAGNOSTIC_PROBE')
        deadline=time.monotonic()+min(seconds,120);last='NOT_READY'
        while time.monotonic()<deadline:
            state=inspect_state(enhanced,name)
            if state['status'] in ('exited','dead'):
                result['probe']='CONTAINER_EXITED';capture();return
            try:
                cmd('exec',container,*probe,timeout=10);result['probe']='ALL_EXPECTED_ROUTES_AND_REVISION_PASSED';capture();return
            except subprocess.CalledProcessError as e:last=diagnostics.get(e.returncode,'CONTAINER_EXEC_FAILED')
            except subprocess.TimeoutExpired:last='PROBE_TIMEOUT'
            time.sleep(2)
        result['probe']=last;capture()
    gl['cmd']=scoped_cmd;gl['wait_ready']=scoped_wait
    try:enhanced['smoke_api'](old_image,network,dburl,name,revision)
    except Exception:
        if result['probe']=='NOT_STARTED':result['probe']='CONTAINER_RUN_OR_CLEANUP_FAILED'
    finally:gl['cmd']=cmd;gl['wait_ready']=wait
    # The outer owner verifies lab idle and cleans only exact private resources.
    return result

def main(argv):
    req(os.geteuid()==0 and sys.flags.isolated==1 and Path(__file__)==SELF and len(argv)==1 and NONCE.fullmatch(argv[0]),'ROOT_PRIVATE_DIAGNOSTIC_REQUIRED')
    req(not any(k.startswith(('DOCKER_','COMPOSE_','LD_','PYTHON','OPENSSL_')) for k in os.environ),'UNTRUSTED_CONTEXT')
    os.umask(0o077);trusted(SELF);verify_package()
    a=runpy.run_path(str(INSTALL/'reviewed-market-archive.py'));os.environ.clear();os.environ.update(a['ENV'])
    planner=runpy.run_path(str(INSTALL/'reviewed-complex-plan.py'));profile=runpy.run_path(str(INSTALL/'reviewed-market-profile.py'))
    folder=ROOT/argv[0];req(folder.resolve()==folder,'ARCHIVE_PATH_CHANGED')
    for name in ('plan.json','permit.json','permit.sig','source-components.json'):
        p=folder/name;st=a['root_file'](p,LIMIT);req(not st.st_mode&0o077,'PRIVATE_DIAGNOSTIC_INPUT_REQUIRED')
    a['root_file'](KEY,1024*1024)
    plan=planner['decode_json']((folder/'plan.json').read_bytes(),canonical_only=True)
    raw=(folder/'permit.json').read_bytes();permit=planner['decode_json'](raw,maximum=4096,canonical_only=True)
    planner['verify_ed25519'](raw,(folder/'permit.sig').read_bytes(),KEY.read_bytes())
    lab,root=a['observe_lab']();a['validate_scope'](permit,plan,FILES['reviewed-market-profile.py'],lab,int(time.time()))
    req(permit['version']==2 and permit['nonce']==argv[0],'EXACT_SIGNED_SOURCE_REQUIRED')
    before,after=profile['manifests_from_plan'](plan);a['check_images'](permit,plan,planner)
    with contextlib.ExitStack() as stack:
        archive=stack.enter_context(a['archive_file'](folder/'postgres.dump'));media=stack.enter_context(a['archive_file'](folder/'SHA256SUMS'));tar=stack.enter_context(a['archive_file'](folder/'rustfs.tar')) if os.path.lexists(folder/'rustfs.tar') else None
        source=stack.enter_context(a['archive_file'](folder/'source-components.json'));source_raw=source.read(LIMIT+1);req(len(source_raw)<=LIMIT,'COMPONENTS_TOO_LARGE');current=validate_components(json.loads(source_raw));req(canonical(current)==source_raw,'NONCANONICAL_SOURCE_COMPONENTS')
        a['check_pair'](archive,media,permit,tar);a['readiness'](root,archive)
        n=f'usd-migration-rehearsal-{int(time.time())}-{secrets.randbelow(10**12)}';db=n+'-db';volume=n+'-data';api=n+'-api';password=secrets.token_hex(24);dburl=f'postgresql://usd:{password}@{db}:5432/usd?schema=public';cmd=a['cmd'];created=[]
        req(not cmd('network','ls','--filter','name=^'+n+'$','--format','{{.Name}}',capture=True).strip() and not cmd('volume','ls','--filter','name=^'+volume+'$','--format','{{.Name}}',capture=True).strip() and all(not cmd('ps','-a','--filter','name=^/'+x+'$','--format','{{.Names}}',capture=True).strip() for x in (db,api)),'LAB_NAME_COLLISION')
        stage='NETWORK'
        try:
            cmd('network','create','--internal','--label','usd.migration.disposable=true',n);created.append(('network',n));stage='VOLUME'
            cmd('volume','create','--label','usd.migration.disposable=true',volume);created.append(('volume',volume));stage='POSTGRES_START';created.append(('container',db))
            cmd('run','-d','--pull','never','--name',db,'--network',n,'--network-alias',db,'--memory=512m','--memory-swap=512m','--log-driver=none','--security-opt=no-new-privileges','--mount',f'type=volume,source={volume},target=/var/lib/postgresql','-e','POSTGRES_USER=usd','-e','POSTGRES_DB=usd','-e','POSTGRES_PASSWORD='+password,'--label','usd.migration.disposable=true',permit['images']['postgres'])
            a['wait_ready'](db,['pg_isready','-h','127.0.0.1','-U','usd','-d','usd']);stage='POSTGRES_RESTORE'
            d=profile['CHECK']['DisposableDatabase'](db,command=a['DOCKER']);req(d.json("SELECT to_json(current_setting('server_version_num'))").startswith('18'),'NOT_PG18')
            archive.seek(0);cmd('exec','-i',db,'pg_restore','--exit-on-error','--no-owner','--no-acl','-U','usd','-d','usd',stdin=archive,timeout=1800);stage='COMPONENTS'
            d=profile['CHECK']['DisposableDatabase'](db,command=a['DOCKER']);baseline=profile['capture_before'](d,before,after)
            restored={'columns':d.json(profile['LOGICAL_COLUMNS_SQL']),'history':baseline['history'],'hashes':baseline['baseline']['hashes'],'constraints':baseline['constraints'],'triggers':baseline['triggers']}
            derived_receipt=exact_replay_proof(current,restored,d.json(CHECK_SQL),permit['source_sha']);req(digest(restored)==profile['logical_receipt'](d,baseline),'DIAGNOSTIC_PROJECTION_MISMATCH');stage='PAIR_RECHECK';a['check_pair'](archive,media,permit,tar);verify_package()
            # Same signed archive, old image and dummy environment only. No candidate SQL.
            a['validate_scope'](permit,plan,FILES['reviewed-market-profile.py'],lab,int(time.time()));enhanced=enhanced_replay(a);stage='OLD_API_STARTUP';created.append(('container',api));result=diagnose_old_api(a,enhanced,api,n,dburl,permit['images']['old_api'],plan['old']['commit'])
        except BaseException:raise Block('DIAGNOSTIC_'+stage+'_FAILED') from None
        finally:
            failed=False
            for kind,name in reversed(created):
                try:
                    if kind=='container':
                        if cmd('ps','-a','--filter','name=^/'+name+'$','--format','{{.Names}}',capture=True).strip():cmd('rm','-f','-v',name)
                    else:cmd(kind,'rm',name)
                except Exception:failed=True
            req(not failed,'PRIVATE_DIAGNOSTIC_CLEANUP_REQUIRED')
        req(a['observe_lab']()[0]==lab,'PRIVATE_DIAGNOSTIC_LAB_CHANGED')
        verify_package();req(a['observe_lab']()[0]==lab,'PRIVATE_DIAGNOSTIC_LAB_CHANGED')
        result['signed_prior_archive_proven']=True;result['exact_13_cast_equivalence_proven']=True;result['candidate_sql_attempted']=False
    print(canonical(result).decode('ascii'))
if __name__=='__main__':
    try:main(sys.argv[1:])
    except Block as exc:print(str(exc),file=sys.stderr);sys.exit(1)
    except Exception:print('PRIVATE_DIAGNOSTIC_REFUSED_NO_ADMISSION',file=sys.stderr);sys.exit(1)
