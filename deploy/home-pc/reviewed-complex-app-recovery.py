#!/usr/bin/python3 -I
"""One exact Market post-SQL application recovery. Never runs migrations.
Original immutable controller/package, canonical evidence and spent/guard bind it
 to the already-authorized transition. No archive restoration, no data writes.
"""
import fcntl, hashlib, json, os, re, runpy, signal, subprocess, sys, time
from pathlib import Path
INSTALL=Path('/usr/local/libexec/usd-reviewed-complex-host')
LAB_INSTALL=Path('/usr/local/libexec/usd-reviewed-market-lab')
SELF=Path('/usr/local/libexec/usd-reviewed-complex-app-recovery.py')
NONCE='709f53091ffd3ecd8beaf196360de475'
PLAN_SHA='ebc4d16f5f287af5c4412a4f3481cc9ffc2725a961f475ae73e77b9bec44edb7'
EVIDENCE_SHA='a8c3d023dbd8501c6c4074c18468a68bd10b13973a91bfdeb8c54cd8f56961e2'
PACKAGE_SHA='8738dc360ad03915fee56b9198f474c74f0605feb362b6e99948bc457b046c4f'
FILES={'reviewed-complex-host.py':'acf968f6a5d6e78254ec73b913dd7b45d1370a3fe190cafcc5ef7e385a75a671','reviewed-complex-plan.py':'38ad9e158f24f47eacea752e8f89e11c9305c67f13a7cd84c87e16ec2e43f7ec','reviewed-market-profile.py':'b9cee7e8dbd8b4287e9042c93c061e0dc4424521463d88bf4580e4a906e438f7','rehearse-schema-data-check.py':'b2c373d1b11f5948deedeae13e7486a9be081c5b1a8ee2fe3e9c1cf8859310f8','lab/reviewed-market-archive.py':'dbf05a75af61562951e9f1be94141175e0b5833e4d23e1dacf91c5ae166f77e0'}
FILES.update({'lab/'+k:FILES[k] for k in ('reviewed-complex-plan.py','reviewed-market-profile.py','rehearse-schema-data-check.py')})
class Block(RuntimeError):pass
def need(ok,reason):
 if not ok:raise Block(reason)
def file_sha(path):
 with path.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def canonical(x):return json.dumps(x,sort_keys=True,separators=(',',':'),ensure_ascii=True,allow_nan=False).encode('ascii')
def digest(x):return hashlib.sha256(canonical(x)).hexdigest()
def package():
 import stat
 for name in (INSTALL,LAB_INSTALL):
  st=name.lstat();need(stat.S_ISDIR(st.st_mode) and st.st_uid==0 and not st.st_mode&0o22 and name.resolve()==name,'PACKAGE_DIR_UNTRUSTED')
 for name,expected in FILES.items():
  path=(LAB_INSTALL/name.removeprefix('lab/')) if name.startswith('lab/') else INSTALL/name
  st=path.lstat();need(stat.S_ISREG(st.st_mode) and st.st_uid==0 and st.st_nlink==1 and not st.st_mode&0o22 and path.resolve()==path and file_sha(path)==expected,'PACKAGE_CHANGED')
 need(digest(FILES)==PACKAGE_SHA,'PACKAGE_DIGEST_CHANGED')

# Fixed output only, no response body/URL or private logs. Strict flags must
# be false, not merely omitted except the historically optional feature flags.
STATUS_JS="""(async()=>{try{let r=await fetch('http://127.0.0.1:3000/market/status',{signal:AbortSignal.timeout(5000)});if(r.status!==200){console.log(JSON.stringify({http:r.status}));return}let x=await r.json(),o={http:200};for(const k of ['enabled','sandbox','storefrontOpen','commercial','stockOperations','offline','eventPickupProof'])o[k]=x[k]===undefined?'absent':typeof x[k]==='boolean'?x[k]:'invalid';console.log(JSON.stringify(o))}catch{console.log(JSON.stringify({http:0}))}})()"""
def status_ok(value):
 return type(value) is dict and value.get('http')==200 and set(value)=={'http','enabled','sandbox','storefrontOpen','commercial','stockOperations','offline','eventPickupProof'} and all(value[k] is False for k in ('enabled','sandbox','storefrontOpen')) and all(value[k] is False or value[k]=='absent' for k in ('commercial','stockOperations','offline','eventPickupProof'))
def status_code(value):
 if not isinstance(value,dict) or type(value.get('http')) is not int or not 0<=value['http']<=599:return 'INVALID_PROBE'
 if value['http']!=200:return 'HTTP_'+str(value['http'])
 for k in ('enabled','sandbox','storefrontOpen','commercial','stockOperations','offline','eventPickupProof'):
  if value.get(k) is True:return 'TRUE_'+k.upper()
  if value.get(k)=='invalid':return 'INVALID_'+k.upper()
 return 'MISSING_REQUIRED_FALSE'

def check_records(h,folder,plan,permit):
 read=h['read_file'];parse=lambda p: json.loads(read(p,4096,True))
 guard=h['GUARD'];ledger=h['WORK'];gr=parse(guard);spent=parse(ledger/('spent-'+NONCE+'.json'))
 expected={'version':1,'purpose':h['PURPOSE'],'nonce':NONCE,'plan_sha':PLAN_SHA,'old':plan['old']['commit'],'new':plan['new']['commit'],'baseline_sha':spent.get('baseline_sha'),'phase':'PREPARING'}
 need(spent==expected and h['HEX'].fullmatch(spent['baseline_sha']) and read(ledger/('spent-'+NONCE+'.json'),4096,True)==canonical(spent),'SPENT_INVALID')
 need(gr=={**expected,'phase':'RECOVERY_REQUIRED','evidence_sha':EVIDENCE_SHA} and read(guard,4096,True)==canonical(gr),'POST_SQL_GUARD_INVALID')
 need(not os.path.lexists(ledger/('finished-'+NONCE+'.json')) and not os.path.lexists(folder/'runtime.env'),'UNEXPECTED_TERMINAL_OR_MIGRATION_ARTIFACT')
 raw=read(folder/'evidence.json',1024*1024,True);ev=json.loads(raw);need(raw==canonical(ev) and digest(ev)==EVIDENCE_SHA,'EVIDENCE_CHANGED')
 need(set(ev)=={'archive_sha','media_sha','media_manifest_sha','restore','source_sha','rustfs_restored'} and ev['rustfs_restored'] is True and all(h['HEX'].fullmatch(ev[k]) for k in ('archive_sha','media_sha','media_manifest_sha','source_sha')),'EVIDENCE_FIELDS')
 out=ev['restore'];need(out['outcome']=='ARCHIVE_REHEARSAL_ONLY_NO_ADMISSION' and out['plan_sha']==PLAN_SHA and out['source_verified'] is True and h['HEX'].fullmatch(out['source_sha']) and out['live_apply_allowed'] is False and out['static_frontend_readiness'] is True and all(out[k]==ev[k] for k in ('archive_sha','media_sha','media_manifest_sha')) and out['semantic']['exact_complete_history']==152 and out['semantic']['old_rows_preserved'] is True and out['semantic']['new_ledgers_empty'] is True,'EVIDENCE_REHEARSAL_REQUIRED')
 h['root_file'](folder/'migration.log',True);need(file_sha(folder/'migration.log')=='83ef1a1b8ce2c6377168cb0a6bd46c0ab8d176bd07903f3deebd86818156a7e3','MIGRATION_LOG_CHANGED')
 return gr,spent,ev

def main():
 need(os.geteuid()==0 and sys.flags.isolated==1 and Path(__file__)==SELF and sys.argv[1:]==[NONCE],'ROOT_EXACT_RECOVERY_ONLY')
 need(not any(k.startswith(('DOCKER_','COMPOSE_','LD_','PYTHON','GIT_','OPENSSL_')) for k in os.environ),'UNTRUSTED_CONTEXT');os.umask(0o077)
 package();h=runpy.run_path(str(INSTALL/'reviewed-complex-host.py'));req=h['require'];read=h['read_file'];h['root_file'](SELF);self_sha=file_sha(SELF)
 for p in (h['STATE'],h['WORK']):h['private_dir'](p)
 folder=h['WORK']/NONCE;h['private_dir'](folder)
 lockst=h['root_file'](h['LOCK']);fd=os.open(h['LOCK'],os.O_RDWR|os.O_NOFOLLOW);req(os.fstat(fd)==lockst,'DEPLOY_LOCK_CHANGED');os.dup2(fd,9,inheritable=True)
 if fd!=9:os.close(fd)
 os.set_inheritable(9,True);fcntl.flock(9,fcntl.LOCK_EX|fcntl.LOCK_NB);os.environ['USD_DEPLOY_LOCK_HELD']='1'
 planner=runpy.run_path(str(INSTALL/'reviewed-complex-plan.py'));profile=runpy.run_path(str(INSTALL/'reviewed-market-profile.py'))
 plan=planner['decode_json'](read(folder/'plan.json',private=True),canonical_only=True);raw=read(folder/'permit.json',4096,True);permit=planner['decode_json'](raw,maximum=4096,canonical_only=True)
 need(digest(plan)==PLAN_SHA,'PLAN_CHANGED');scope=('market-125-152-v1',FILES['reviewed-market-profile.py'],PACKAGE_SHA)
 # This is completion of an already authorized & applied release, not a new
 # migration. Historical approval scope immutable; actual expiry still gates switch.
 need(type(permit.get('approved_at')) is int and permit['approved_at']<=int(time.time()),'HISTORICAL_OWNER_APPROVAL_MISSING')
 h['permit_valid'](permit,plan,scope,NONCE,permit['approved_at'])
 guard,spent,ev=check_records(h,folder,plan,permit)
 a=h['UbuntuAdapter'](plan,permit,planner,profile,folder)
 oldenv=read(folder/'old.env',private=True);newenv=read(folder/'new.env',private=True)
 need(hashlib.sha256(oldenv).hexdigest()=='738bc1ae5deffe592160ee307deedf6d23aef1d4122b7c13383aff94eb17def5' and hashlib.sha256(newenv).hexdigest()=='ce2b870de2a7f2d62e4c58c23c958ebb197de11cc58dff802126981d06cceefe' and h['prospective_env'](oldenv,a.old,a.new)==newenv and h['read_runtime_env']()[0]==oldenv,'ENV_SNAPSHOTS_OR_OLD_RUNTIME_CHANGED')
 need(read(h['STATE']/'deployed-sha',private=True).decode().strip()==a.old and read(h['PIN'],private=True).decode().strip()==plan['new']['prisma_tree'],'DEPLOYED_OR_SCHEMA_PIN_CHANGED')
 need(not h['dock']('ps','-a','--filter','name=^/usd-reviewed-migrate-'+NONCE+'$','--format','{{.Names}}').strip(),'LIVE_MIGRATION_CONTAINER_EXISTS')
 need(not os.path.lexists(h['STATE']/'failed-release-sha'),'FOREIGN_RELEASE_GUARD')
 api,front,db,media=(h['container'](*x) for x in [('usd-home','api'),('usd-home','frontend'),('usd-home','db'),('usd-s3','rustfs')]);a.apiid,a.frontid,a.dbid,a.rustid=[x['Id'] for x in (api,front,db,media)]
 a.oldids={'api':api['Image'],'frontend':front['Image']};a.newids=a.signatures()
 for svc,c in [('api',api),('frontend',front)]:
  ref='ghcr.io/kolyagazha89/usd-2.0-'+svc+':'+a.old
  proof=h['obj'](a.helper('usd-verify-image-signature',svc,a.old));need(c['Config']['Image']==ref and h['IMAGE'].fullmatch(c['Image']) and h['dock']('image','inspect','--format','{{.Id}}',ref).decode().strip()==c['Image'] and proof['revision']==a.old and proof['id']==c['Image'] and re.fullmatch(re.escape(ref.rsplit(':',1)[0])+r'@sha256:[0-9a-f]{64}',proof['image']),'OLD_IMAGE_SCOPE_CHANGED')
 h['verify_runtime_env'](oldenv,api,db);a.runtime_url,a.volume=h['verify_db'](api,db);a.pgimage=db['Image'];a.db_identity=a.identity();need(h['actual_app_identity'](a.apiid)==a.db_identity and re.fullmatch(r'18[0-9]{4}',a.db_identity['version']) and a.db_identity['recovery'] is False and a.db_identity['readonly']=='on','DB_IDENTITY_CHANGED')
 need(media['State']['Health']['Status']=='healthy' and not media['State']['Paused'] and any(m['Type']=='bind' and m['Source']==str(h['MEDIA']) and m['Destination']=='/data' and m['RW'] is True for m in media['Mounts']),'RUSTFS_TOPOLOGY_CHANGED')
 a.peers();a.env=oldenv;a.newenv=newenv;a.cfiles=[]
 for c in (api,front):
  labels=c['Config']['Labels'];need(labels['com.docker.compose.project.working_dir']==str(h['DEPLOY']),'COMPOSE_WORKDIR_CHANGED');names=[]
  for rawpath in labels['com.docker.compose.project.config_files'].split(','):
   x=Path(rawpath);need(x.parent in (h['DEPLOY'],h['COMPOSE']) and x.name in ('compose.yaml','compose.local.yaml'),'COMPOSE_PATH_CHANGED');trusted=h['COMPOSE']/x.name;h['root_file'](trusted);need(x.is_file() and not x.is_symlink() and x.read_bytes()==trusted.read_bytes(),'COMPOSE_SNAPSHOT_CHANGED');names.append(trusted)
  need(names in ([h['COMPOSE']/'compose.yaml'],[h['COMPOSE']/'compose.yaml',h['COMPOSE']/'compose.local.yaml']) and (not a.cfiles or names==a.cfiles),'COMPOSE_SCOPE_CHANGED');a.cfiles=names
 a.composedigests={str(x):file_sha(x) for x in a.cfiles};a.rendered_old,a.rendered_new=a.validate_configs()
 lab=h['obj'](a.lab('probe'));need(lab['outcome']=='LAB_READINESS_NO_ADMISSION' and lab['live_apply_allowed'] is False and h['HEX'].fullmatch(lab['lab']),'LAB_IDENTITY_UNPROVEN');a.lab_id=lab['lab']
 baseline={'old':a.old,'new':a.new,'db':a.dbid,'identity':a.db_identity,'volume':a.volume,'images':a.oldids|{'new_'+k:v for k,v in a.newids.items()},'lab':a.lab_id,'retired_ollama_peer':a.ollama_peer,'schema':plan['old']['prisma_tree'],'env_sha':hashlib.sha256(oldenv).hexdigest(),'compose':a.composedigests}
 need(digest(baseline)==spent['baseline_sha']=='a91a48d5112df8a3bce3c1f571ea5d497eaef4e2258180c05383b2303c4bac47','ORIGINAL_BASELINE_IDENTITY_UNPROVEN')
 def db_check():
  need(a.identity()==a.db_identity and h['container']('usd-home','db')['Id']==a.dbid and read(h['PIN'],private=True).decode().strip()==plan['new']['prisma_tree'],'DB_OR_PIN_DRIFT')
  profile['exact_history'](a.db(),a.newmap)
  need(a.db().json("SELECT to_json(NOT EXISTS(SELECT FROM public.\"SiteSettings\" WHERE id='default' AND navigation->'featureControls'->'marketPilot'='true'::jsonb))") is True,'CMS_MARKET_ACTIVATED')
  tables=profile['ADDED_TABLES'];q='SELECT json_object_agg(name,n) FROM ('+' UNION ALL '.join("SELECT '"+t+"'::text AS name,count(*) AS n FROM public."+profile['CHECK']['quoted'](t) for t in sorted(tables))+') q';counts=a.db().json(q)
  need(set(counts)==tables and all(type(v) is int and v==0 for v in counts.values()),'NEW_MARKET_LEDGERS_NOT_EMPTY')
  triggers=profile['rows_by_name'](a.db().json(profile['TRIGGER_SQL']));need(len(profile['ADDED_TRIGGERS'])==30 and all(k in triggers and triggers[k]['enabled']=='O' for k in profile['ADDED_TRIGGERS']),'NEW_MARKET_TRIGGERS_UNVERIFIED')
 def pair_check():
  a.verify_devices(files=True)
  for d in (a.backup,a.other):
   need(all(file_sha(d/n)==ev[k] for n,k in [('postgres.dump','archive_sha'),('rustfs.tar','media_sha'),('SHA256SUMS','media_manifest_sha')]),'VERIFIED_PAIR_CHANGED')
 def verify():
  package();need(file_sha(SELF)==self_sha and read(folder/'permit.json',4096,True)==raw and digest(planner['decode_json'](read(folder/'plan.json',private=True),canonical_only=True))==PLAN_SHA and check_records(h,folder,plan,permit)==(guard,spent,ev),'RECOVERY_INPUT_CHANGED')
  need(read(folder/'old.env',private=True)==oldenv and read(folder/'new.env',private=True)==newenv,'ENV_SNAPSHOT_CHANGED')
 def health(rev,ids):
  code='UNKNOWN';step='START';deadline=time.monotonic()+240
  while time.monotonic()<deadline:
   try:
    step='IMAGES';api=h['container']('usd-home','api');front=h['container']('usd-home','frontend');db=h['container']('usd-home','db')
    for svc,c in [('api',api),('frontend',front)]:need(c['Image']==ids[svc] and c['Config']['Image']=='ghcr.io/kolyagazha89/usd-2.0-'+svc+':'+rev,'APP_IMAGE_MISMATCH')
    step='DATABASE';h['verify_runtime_env'](h['read_runtime_env']()[0],api,db);url,vol=h['verify_db'](api,db)
    need(db['Id']==a.dbid and (url,vol)==(a.runtime_url,a.volume) and h['actual_app_identity'](api['Id'])==a.db_identity,'APP_DB_IDENTITY_CHANGED')
    step='MARKET';status=h['obj'](h['dock']('exec',api['Id'],'node','-e',STATUS_JS,timeout=10));need(status_ok(status),status_code(status))
    step='PUBLIC';a.helper('usd-verify-prerelease',rev);a.apiid,a.frontid=api['Id'],front['Id'];a.peers();db_check();return
   except (Block,h['Refused'],subprocess.SubprocessError,ValueError) as e:
    code=str(e) if isinstance(e,Block) and re.fullmatch('[A-Z0-9_]{2,100}',str(e)) else h['safe_reason'](e);time.sleep(5)
  raise Block('APP_HEALTH_'+step+'_'+code)
 # Baseline/archives and old health strictly read-only before durable intent.
 verify();db_check();pair_check();health(a.old,a.oldids);verify();need(a.newids==a.signatures() and a.validate_configs()==(a.rendered_old,a.rendered_new),'PRE_SWITCH_SCOPE_DRIFT')
 need(time.time()+600<permit['expires'],'ORIGINAL_OWNER_WINDOW_EXPIRED')
 intent=folder/'app-recovery-intent.json';need(not os.path.lexists(intent),'APPLICATION_RECOVERY_ALREADY_ATTEMPTED')
 h['durable'](intent,canonical({'version':1,'nonce':NONCE,'plan_sha':PLAN_SHA,'evidence_sha':EVIDENCE_SHA,'original_guard_sha':digest(guard),'helper_sha':self_sha,'package_sha':PACKAGE_SHA,'started_at':int(time.time())}))
 h['durable'](folder/'app-recovery-original-guard.json',canonical(guard))
 # Existing guard stays RECOVERY_REQUIRED throughout switch; crash cannot
 # reopen automatic deployment. No retry after an interrupted intent.
 try:
  h['replace_runtime_env'](oldenv,newenv);actual=h['obj'](a.compose('config','--format','json'));h['validate_rendered'](actual,newenv,a.new);need(actual==a.rendered_new,'NEW_COMPOSE_DRIFT')
  a.compose('up','-d','--pull','never','--no-deps','api','frontend');health(a.new,a.newids);db_check();verify();need(a.newids==a.signatures() and h['read_runtime_env']()[0]==newenv,'FINAL_RELEASE_SCOPE_CHANGED')
  h['durable'](folder/'app-recovery-verified.json',canonical({'version':1,'nonce':NONCE,'plan_sha':PLAN_SHA,'evidence_sha':EVIDENCE_SHA,'helper_sha':self_sha,'verified_at':int(time.time()),'schema':plan['new']['prisma_tree'],'deployed':a.new}))
  h['durable'](h['STATE']/'deployed-sha',(a.new+'\n').encode(),True)
 except BaseException as e:
  try:
   current=h['read_runtime_env']()[0];need(current in (oldenv,newenv),'ROLLBACK_ENV_DRIFT');h['replace_runtime_env'](current,oldenv);actual=h['obj'](a.compose('config','--format','json'));h['validate_rendered'](actual,oldenv,a.old);need(actual==a.rendered_old,'ROLLBACK_COMPOSE_DRIFT');a.compose('up','-d','--pull','never','--no-deps','api','frontend');health(a.old,a.oldids)
   deployed=read(h['STATE']/'deployed-sha',private=True).decode().strip();need(deployed in (a.old,a.new),'ROLLBACK_DEPLOYED_SHA_DRIFT')
   if deployed!=a.old:h['durable'](h['STATE']/'deployed-sha',(a.old+'\n').encode(),True)
   h['durable'](folder/'app-recovery-rolled-back.json',canonical({'version':1,'nonce':NONCE,'reason':str(e) if isinstance(e,Block) and re.fullmatch('[A-Z0-9_]{2,120}',str(e)) else h['safe_reason'](e),'restored_at':int(time.time())}))
  except BaseException:raise Block('APPLICATION_RECOVERY_ROLLBACK_UNPROVEN_GUARD_RETAINED') from None
  raise Block('APPLICATION_RECOVERY_ROLLED_BACK_'+(str(e) if isinstance(e,Block) and re.fullmatch('[A-Z0-9_]{2,120}',str(e)) else h['safe_reason'](e))) from None
 # Past successful deployed-sha, guard may clear only via original controller's
 # terminal ledger protocol. A crash here leaves guard, never a false release.
 g=h['Guard'](h['GUARD'],h['WORK']);g.entry=guard;g.phase('APP_VERIFIED',recovery_proof_sha=file_sha(folder/'app-recovery-verified.json'),recovery_helper_sha=self_sha);g.finish('RELEASED');print('APPLICATION_ONLY_RECOVERY_RELEASED')
if __name__=='__main__':
 try:
  def interrupt(*args):raise Block('RECOVERY_INTERRUPTED')
  signal.signal(signal.SIGTERM,interrupt);signal.signal(signal.SIGINT,interrupt);main()
 except Block as e:print(str(e),file=sys.stderr);sys.exit(1)
 except BaseException as e:print('RECOVERY_REFUSED_'+type(e).__name__,file=sys.stderr);sys.exit(1)
