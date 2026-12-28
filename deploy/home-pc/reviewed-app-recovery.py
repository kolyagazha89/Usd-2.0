"""Reusable, deliberately uninstalled application-only post-SQL state machine.

Host contract: caller holds existing root deploy lock; exact installed package,
profile and current-main plan independently verified, private folder/ledger
trusted. read(path) must enforce root-owned private regular file, no symlinks,
size bound and stable inode; durable(path,bytes) create-once+fsync. No CLI,
Docker, SQL, restore, or authorization generator lives here. The generic host
must independently implement the narrowly named adapter operations and owner
approval, then test on isolated host before installation.
"""
import hashlib,json,os,re,time

PURPOSE='usd.reviewed-complex-app-recovery.v1'
AUTHORITY='root-auth-owner-confirmed-app-only-v1'
HEX=re.compile(r'[0-9a-f]{64}')
SHA=re.compile(r'[0-9a-f]{40}')
NONCE=re.compile(r'[0-9a-f]{32}')
MAX_GRANT=3600
ANCHOR_KEYS={'database_identity_sha','schema_pin','history_sha','paired_backup_sha','old_env_sha','new_env_sha','images_sha'}
class RecoveryRefused(RuntimeError):pass

def require(value,reason):
 if not value:raise RecoveryRefused(reason)
def canonical(value):return json.dumps(value,sort_keys=True,separators=(',',':'),ensure_ascii=True,allow_nan=False).encode('ascii')
def digest(value):return hashlib.sha256(canonical(value)).hexdigest()
def valid_hash(value):return type(value) is str and HEX.fullmatch(value) is not None

def decode(read,path):
 try:raw=read(path)
 except OSError:raise RecoveryRefused('RECOVERY_RECORD_UNAVAILABLE') from None
 require(type(raw) is bytes and 0<len(raw)<=65536,'RECOVERY_RECORD_SIZE')
 try:value=json.loads(raw)
 except (ValueError,TypeError):raise RecoveryRefused('RECOVERY_RECORD_JSON') from None
 require(type(value) is dict and canonical(value)==raw,'RECOVERY_RECORD_NONCANONICAL');return value

def common_scope(plan,scope,nonce):
 # Scope and plan are computed by trusted installed planner, never from a
 # caller-chosen recovery digest. Recover grant only binds their exact values.
 require(type(scope) is tuple and len(scope)==3 and type(scope[0]) is str and re.fullmatch(r'[a-z0-9-]{1,80}',scope[0]) and valid_hash(scope[1]) and valid_hash(scope[2]),'RECOVERY_PROFILE_SCOPE_INVALID')
 require(type(nonce) is str and NONCE.fullmatch(nonce),'RECOVERY_NONCE_INVALID')
 try:old,new=plan['old']['commit'],plan['new']['commit'];pin=plan['new']['prisma_tree']
 except (KeyError,TypeError):raise RecoveryRefused('RECOVERY_PLAN_INVALID') from None
 require(all(type(v) is str and SHA.fullmatch(v) for v in (old,new,pin)) and old!=new,'RECOVERY_PLAN_INVALID')
 return {'plan_sha':digest(plan),'profile':scope[0],'profile_sha':scope[1],'package_sha':scope[2],'nonce':nonce,'old':old,'new':new,'schema_pin':pin}

def check_guard(guard,folder,plan,scope,nonce,read,*,phase):
 bound=common_scope(plan,scope,nonce);entry=decode(read,guard.path);spent=decode(read,guard.ledger/('spent-'+nonce+'.json'))
 expected={'version':1,'purpose':spent.get('purpose'),'nonce':nonce,'plan_sha':bound['plan_sha'],'old':bound['old'],'new':bound['new'],'baseline_sha':spent.get('baseline_sha'),'phase':'PREPARING'}
 require(spent==expected and spent['purpose']=='usd.reviewed-complex-host.v1' and type(spent['version']) is int and valid_hash(spent['baseline_sha']),'RECOVERY_SPENT_SCOPE_INVALID')
 require(type(entry.get('version')) is int and entry=={**expected,'phase':phase,'evidence_sha':entry.get('evidence_sha'),**({'post_sql_proof_sha':entry.get('post_sql_proof_sha')} if phase=='RECOVERY_REQUIRED' else {})} and valid_hash(entry['evidence_sha']),'RECOVERY_GUARD_SCOPE_INVALID')
 require(not os.path.lexists(guard.ledger/('finished-'+nonce+'.json')),'RECOVERY_ALREADY_FINISHED')
 evidence=decode(read,folder/'evidence.json');require(digest(evidence)==entry['evidence_sha'],'RECOVERY_EVIDENCE_CHANGED')
 return bound,entry,spent,evidence

def validate_anchor(value,bound):
 # Stable proof: identity, exact migration history and promoted pin, both
 # verified backup copies, original exact env snapshots and signed image IDs.
 # No raw config, DB URLs, user rows or mutable logical row hash are stored.
 require(type(value) is dict and set(value)==ANCHOR_KEYS and value['schema_pin']==bound['schema_pin'] and all(valid_hash(value[k]) for k in ANCHOR_KEYS-{'schema_pin'}),'RECOVERY_DATABASE_ANCHOR_INVALID')
 return value

def record_post_sql_verified(adapter,guard,folder,plan,scope,nonce,read,durable,verify_original,*,clock=time.time):
 """Original controller calls only AFTER actual successful full DB semantic
 verification and durable pin promotion, while writer quiescence is still
 proven. `adapter.prove_verified_database(evidence)` must repeat full proof
 against its preserved source baseline, including exact history and paired
 archive/restore receipts. Never call this from recovery to manufacture proof.
 The original existing Guard.phase protocol persists the receipt digest.
 """
 require(verify_original() is True,'ORIGINAL_AUTHORITY_CHANGED')
 bound,entry,spent,evidence=check_guard(guard,folder,plan,scope,nonce,read,phase='PIN_PROMOTED')
 require(guard.entry==entry,'ORIGINAL_GUARD_NOT_OWNED')
 anchor=validate_anchor(adapter.prove_verified_database(evidence),bound)
 require(verify_original() is True and check_guard(guard,folder,plan,scope,nonce,read,phase='PIN_PROMOTED')==(bound,entry,spent,evidence),'ORIGINAL_PROOF_DRIFT')
 receipt={'version':1,'purpose':PURPOSE,**bound,'baseline_sha':spent['baseline_sha'],'evidence_sha':entry['evidence_sha'],'anchor':anchor,'verified_at':int(clock())}
 durable(folder/'post-sql-verified.json',canonical(receipt));guard.phase('PIN_PROMOTED',post_sql_proof_sha=digest(receipt));return receipt

def recovery_receipt(read,folder,bound,entry,spent):
 receipt=decode(read,folder/'post-sql-verified.json');require(valid_hash(entry.get('post_sql_proof_sha')) and digest(receipt)==entry['post_sql_proof_sha'],'POST_SQL_VERIFICATION_PROOF_MISSING_OR_CHANGED')
 expected={'version':1,'purpose':PURPOSE,**bound,'baseline_sha':spent['baseline_sha'],'evidence_sha':entry['evidence_sha'],'anchor':receipt.get('anchor'),'verified_at':receipt.get('verified_at')}
 require(receipt==expected and type(receipt['version']) is int and type(receipt['verified_at']) is int and receipt['verified_at']>0,'POST_SQL_VERIFICATION_SCOPE_INVALID');validate_anchor(receipt['anchor'],bound);return receipt

def validate_grant(grant,bound,entry,receipt,now):
 # Separate explicit authenticated root owner grant: never synthesize or
 # automatically extend the old migration permit. Host owner-confirm command
 # must present exact plan and evidence and persist this root-private record.
 expected={'version':1,'purpose':PURPOSE,'authority':AUTHORITY,**bound,'guard_sha':digest(entry),'proof_sha':digest(receipt),'evidence_sha':entry['evidence_sha'],'approved_at':grant.get('approved_at'),'expires':grant.get('expires')}
 require(grant==expected and type(grant['version']) is int and all(type(grant[k]) is int for k in ('approved_at','expires')) and receipt['verified_at']<=grant['approved_at']<=now<grant['expires'] and 0<grant['expires']-grant['approved_at']<=MAX_GRANT,'APP_ONLY_OWNER_GRANT_INVALID_OR_EXPIRED')

def safe_reason(exc):
 return str(exc) if isinstance(exc,RecoveryRefused) and re.fullmatch(r'[A-Z0-9_]{2,100}',str(exc)) else 'APPLICATION_OPERATION_FAILED'

def recover_app_only(adapter,guard,folder,plan,scope,nonce,read,durable,verify_original,verify_recovery_authority,*,clock=time.time):
 """One attempt for the exact already-applied transition. Original guard and
 spent marker stay during application switch. A crash or failed attempt leaves
 the durable intent; this function never retries or clears uncertainty.
 Adapter methods MUST independently enforce no SQL/schema/DB restore, and:
 - prove_application_recovery(revision,evidence): exact signed running app and
   runtime env/health, candidate main/CI/signatures, DB identity/history/pin,
   archived pair rehash, current application-specific invariant/dormancy checks;
   return stable anchor only (same result as original verification).
 - switch_application_only(): exact new env/Compose and new signed images only.
 - rollback_application_only(): exact compatible old images/env, restore old
   deployed marker if necessary; never undo SQL or delete guard/backup.
 - commit_application_release(): durable deployed revision after actual health.
 verify_original() revalidates historical exact original owner permit/package;
 verify_recovery_authority() revalidates explicit recovery authority and package
 identity from trusted root files; both return literal True, no caller override.
 """
 require(verify_original() is True and verify_recovery_authority() is True,'RECOVERY_AUTHORITY_CHANGED')
 bound,entry,spent,evidence=check_guard(guard,folder,plan,scope,nonce,read,phase='RECOVERY_REQUIRED');receipt=recovery_receipt(read,folder,bound,entry,spent)
 grant_path=folder/'app-recovery-permit.json';grant=decode(read,grant_path);validate_grant(grant,bound,entry,receipt,int(clock()))
 intent_path=folder/'app-recovery-intent.json';require(not os.path.lexists(intent_path),'APP_ONLY_RECOVERY_ALREADY_ATTEMPTED')
 def verify(*,expiry=True):
  require(verify_original() is True and verify_recovery_authority() is True,'RECOVERY_AUTHORITY_CHANGED')
  require(check_guard(guard,folder,plan,scope,nonce,read,phase='RECOVERY_REQUIRED')==(bound,entry,spent,evidence) and recovery_receipt(read,folder,bound,entry,spent)==receipt and decode(read,grant_path)==grant,'RECOVERY_INPUT_CHANGED')
  if expiry:validate_grant(grant,bound,entry,receipt,int(clock()))
 def prove(revision):
  require(validate_anchor(adapter.prove_application_recovery(revision,evidence),bound)==receipt['anchor'],'RECOVERY_DATABASE_ANCHOR_DRIFT')
 prove(bound['old']);verify()
 intent={'version':1,'purpose':PURPOSE,**bound,'grant_sha':digest(grant),'proof_sha':digest(receipt),'guard_sha':digest(entry),'started_at':int(clock())}
 durable(intent_path,canonical(intent));verify();require(decode(read,intent_path)==intent,'APP_ONLY_RECOVERY_INTENT_CHANGED')
 # No exception can trigger SQL replay; after intent, any failure must keep
 # guard and consumed attempt. Rollback is safety work even after expiry.
 try:
  adapter.switch_application_only();prove(bound['new']);verify();require(decode(read,intent_path)==intent,'APP_ONLY_RECOVERY_INTENT_CHANGED')
  release={'version':1,'purpose':PURPOSE,**bound,'intent_sha':digest(intent),'proof_sha':digest(receipt),'verified_at':int(clock())}
  durable(folder/'app-recovery-verified.json',canonical(release));adapter.commit_application_release();verify();require(decode(read,intent_path)==intent and decode(read,folder/'app-recovery-verified.json')==release,'APP_ONLY_RECOVERY_RECEIPT_CHANGED')
 except BaseException as original:
  try:
   adapter.rollback_application_only();prove(bound['old']);verify(expiry=False)
   durable(folder/'app-recovery-rolled-back.json',canonical({'version':1,'purpose':PURPOSE,**bound,'intent_sha':digest(intent),'reason':safe_reason(original),'verified_at':int(clock())}))
  except BaseException:raise RecoveryRefused('APP_ONLY_ROLLBACK_UNPROVEN_GUARD_RETAINED') from None
  raise RecoveryRefused('APP_ONLY_RECOVERY_ROLLED_BACK_'+safe_reason(original)) from None
 # Any crash/IO failure between durable application marker and terminal guard
 # completion leaves the guard in place, never pretends that retry is allowed.
 guard.entry=entry;guard.phase('APP_VERIFIED',app_recovery_proof_sha=digest(release));guard.finish('RELEASED');return 'RELEASED'
