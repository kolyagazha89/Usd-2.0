/** INACTIVE v2 authority decision contract, not authorization or return replay.
 * `trust` is a server-owned, consistently locked snapshot, never a body/manifest
 * projection. The caller must independently verify device possession/key custody,
 * clock integrity, full artifact digest evidence and stage-lock provenance. This
 * function cannot establish those facts from strings or caller-supplied booleans.
 */
import {isProxy} from 'node:util/types';
import {verifyVenueFeeManifestV2} from './venue-fee-signature-v2.mjs';

const DIGEST=/^[a-f0-9]{64}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const INSTANT=/^(?!0000)\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{3}Z$/;
const MAX_EVENTS=25000; // Conservative proposed v2 bound, not a wire parser.
const BINDINGS=['authorityId','epoch','packageId','stageId','seasonId','seriesCode','hostCountryCode','currencyCode','currencyExponent','deviceSigningKeyFingerprint','deviceEncryptionKeyFingerprint','centralSignerKeyId','sportRosterDigest','feeBaselineDigest','capabilityDigest','previousAckHash'];
const EXTRA_BINDINGS=['manifestSha256','tariffVersionId','tariffRevision','tariffDigest','actorGrantDigest'];
const PHASES=['PREPARING','ISSUED','DEVICE_CONFIRMED','SEALED','RETURN_VALIDATED','APPLIED','ACKED','CLOSED','RECONCILIATION_REQUIRED'];
const RETURN_BINDINGS=['authorityId','epoch','stageId','seasonId','seriesCode','deviceSigningKeyFingerprint','feeBaselineDigest','capabilityDigest'];
const COMMITMENT_KEYS=[...RETURN_BINDINGS,'manifestSha256','contentSha256','terminalEventHash','eventCount'];
export class VenueFeeAuthorityError extends Error{constructor(code){super(code);this.name='VenueFeeAuthorityError';this.code=code;}}
const fail=code=>{throw new VenueFeeAuthorityError(code);};
function guarded(fn){try{return fn();}catch(e){if(e instanceof VenueFeeAuthorityError)throw e;fail('AUTHORITY_INVALID_INPUT');}}
function exact(value,keys){if(isProxy(value)||!value||typeof value!=='object'||Array.isArray(value)||Object.getPrototypeOf(value)!==Object.prototype||Reflect.ownKeys(value).length!==keys.length||keys.some(k=>{const d=Object.getOwnPropertyDescriptor(value,k);return !d?.enumerable||!('value' in d);}))fail('AUTHORITY_FIELDS');}
function utc(value){if(typeof value!=='string'||!INSTANT.test(value))fail('AUTHORITY_CLOCK');const n=Date.parse(value);if(!Number.isFinite(n)||new Date(n).toISOString()!==value)fail('AUTHORITY_CLOCK');return n;}
function digest(value){return typeof value==='string'&&value.length===64&&DIGEST.test(value);}

function binding(wire,pin,trust){
 // A previously verified object is NOT accepted as evidence. Verify bytes here
 // against independently provisioned signer pin even for exact idempotent retry.
 let verified;try{verified=verifyVenueFeeManifestV2(wire,pin);}catch{fail('AUTHORITY_SIGNATURE');}
 const {manifest:m,manifestSha256}=verified;
 exact(trust,['authority','clock','device','stageLock']);
 const {authority:a,clock,device,stageLock}=trust;
 exact(a,[...BINDINGS,...EXTRA_BINDINGS,'phase','revoked','returnRecord']);
 exact(clock,['status','now']);exact(device,['signingFingerprint','encryptionFingerprint']);exact(stageLock,['stageId','authorityId','epoch']);
 if(!PHASES.includes(a.phase)||a.revoked!==false)fail('AUTHORITY_STATE');
 if(stageLock.stageId!==m.stageId||stageLock.authorityId!==m.authorityId||stageLock.epoch!==m.epoch)fail('AUTHORITY_STAGE_LOCK');
 for(const field of BINDINGS)if(!Object.is(a[field],m[field]))fail('AUTHORITY_BINDING');
 if(!digest(a.manifestSha256)||a.manifestSha256!==manifestSha256||a.tariffVersionId!==m.tariff.versionId||a.tariffRevision!==m.tariff.revision||a.tariffDigest!==m.tariff.digest||a.actorGrantDigest!==m.capability.actorGrantDigest)fail('AUTHORITY_BINDING');
 if(device.signingFingerprint!==a.deviceSigningKeyFingerprint||device.encryptionFingerprint!==a.deviceEncryptionKeyFingerprint)fail('AUTHORITY_DEVICE');
 if(clock.status!=='TRUSTED')fail('AUTHORITY_CLOCK');
 const now=utc(clock.now),issued=utc(m.issuedAt),operateBy=utc(m.operationNotAfter),returnBy=utc(m.returnNotAfter);
 if(now<issued)fail('AUTHORITY_WINDOW');
 return {m,a,manifestSha256,now,operateBy,returnBy};
}

/** A valid import or operation remains only a candidate for later local checks.
 * Expiry is half-open and must never unlock the central stage. The durable
 * local readiness, supported actual kit and actor authorization are separate.
 * DEVICE_CONFIRMED imports require checking existing state, never reset/reimport.
 */
export function checkVenueFeeManifestAuthorityV2(wire,pin,trust,mode){return guarded(()=>{
 const {a,manifestSha256,now,operateBy}=binding(wire,pin,trust);
 if(mode!=='IMPORT'&&mode!=='OPERATE')fail('AUTHORITY_MODE');
 if((mode==='IMPORT'?!['ISSUED','DEVICE_CONFIRMED'].includes(a.phase):a.phase!=='DEVICE_CONFIRMED')||a.returnRecord!==null)fail('AUTHORITY_STATE');
 if(now>=operateBy)fail('AUTHORITY_WINDOW');
 const decision=mode==='OPERATE'?'CHECK_LOCAL_OPERATION':a.phase==='ISSUED'?'CHECK_LOCAL_IMPORT':'CHECK_EXISTING_LOCAL_IMPORT_ONLY';
 return Object.freeze({decision,manifestSha256});
});}

function checkCommitment(commitment,m,manifestSha256){
 exact(commitment,COMMITMENT_KEYS);
 for(const field of RETURN_BINDINGS)if(commitment[field]!==m[field])fail('RETURN_BINDING');
 if(commitment.manifestSha256!==manifestSha256||!digest(commitment.contentSha256)||!digest(commitment.terminalEventHash)||!Number.isInteger(commitment.eventCount)||Object.is(commitment.eventCount,-0)||commitment.eventCount<0||commitment.eventCount>MAX_EVENTS)fail('RETURN_BINDING');
}
/** Decision over a separately verified complete, canonical signed journal
 * commitment (future return parser). It never verifies a return signature,
 * checks a chain/actor/operation or writes bookkeeping. Do not feed raw return
 * input to this helper; no v2 return verifier exists yet. The receipt and
 * explicit null absence must come from the same authoritative locked state;
 * no state/receipt lookup, admission CAS or lock is implemented here.
 * Exact post-commit retries can only load already durable proof or plan later
 * finalization, never apply money again. No ACK creation, close or handback.
 */
export function planVenueFeeReturnV2(wire,pin,trust,verifiedCommitment){return guarded(()=>{
 const {m,a,manifestSha256,now,returnBy}=binding(wire,pin,trust);
 checkCommitment(verifiedCommitment,m,manifestSha256);
 const result=decision=>Object.freeze({decision,manifestSha256,contentSha256:verifiedCommitment.contentSha256});
 if(a.phase==='SEALED'){
  if(a.returnRecord!==null||now>=returnBy)fail('RETURN_STATE');
  return result('VALIDATE_RETURN_ONLY');
 }
 const phases={RETURN_VALIDATED:'VALIDATED',APPLIED:'APPLIED',ACKED:'ACKED'};
 if(!Object.hasOwn(phases,a.phase))fail('RETURN_STATE');
 exact(a.returnRecord,['status','commitment','commitProofId','ackSha256']);
 const {status,commitProofId,ackSha256}=a.returnRecord;
 if(status!==phases[a.phase]||(status==='VALIDATED'?commitProofId!==null:typeof commitProofId!=='string'||commitProofId.length!==36||!UUID.test(commitProofId))||(status==='ACKED'?!digest(ackSha256):ackSha256!==null))fail('RETURN_STATE');
 const saved=a.returnRecord.commitment;checkCommitment(saved,m,manifestSha256);
 for(const field of COMMITMENT_KEYS)if(saved[field]!==verifiedCommitment[field])fail('RETURN_COMMITMENT_CONFLICT');
 if(a.phase==='RETURN_VALIDATED'){
  if(now>=returnBy)fail('AUTHORITY_WINDOW');
  return result('RECHECK_VALIDATED_RETURN_ONLY');
 }
 return Object.freeze({...result(a.phase==='APPLIED'?'RESUME_FINALIZATION_ONLY':'LOAD_STORED_ACK_ONLY'),commitProofId,...(a.phase==='ACKED'?{ackSha256}:{})});
});}
