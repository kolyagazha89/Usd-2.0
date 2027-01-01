/** Unmounted candidate-only proof of two independently pinned signing keys on
 * one exact national preparation. No enrollment, lease, replay consumption,
 * central lock, application, ACK or handback. Never load trust from a wire.
 */
import {createHash} from 'node:crypto';
import {isProxy,isUint8Array} from 'node:util/types';
import {MAX_MANIFEST_BYTES,readVenueFeeManifestV2} from './venue-fee-manifest-v2.mjs';
import {verifyVenueFeePinnedSignature} from './venue-fee-signature-v2.mjs';
import {MAX_NATIONAL_ROSTER_BYTES,MAX_NATIONAL_GRANTS_BYTES,readVenueNationalFeePreparationV2} from './venue-national-fee-return-evidence-v2.mjs';
import {MAX_VENUE_FEE_BASELINE_BYTES} from './venue-fee-baseline-semantics-v2.mjs';
import {openVenueNationalFeeNativeRead,compareVenueNationalFeeNativeSnapshotV2,NATIVE_NATIONAL_FEE_QUERIES} from './venue-national-fee-native-snapshot-v2.mjs';

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const HEX=/^[a-f0-9]{64}$/,ID=/^[A-Za-z0-9_-]{1,128}$/;
const UTC=/^(?!0000)\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{3}Z$/;
const LIMIT_MS=120000;
const INTENT='USD_VENUE_NATIONAL_LEASE_PREPARATION_INTENT_V2';
const ATTEST='USD_VENUE_NATIONAL_CENTRAL_PREPARATION_ONLY_V2';
const CHALLENGE='USD_VENUE_NATIONAL_POSSESSION_CHALLENGE_ONLY_V2';
const DEVICE='USD_VENUE_NATIONAL_DEVICE_POSSESSION_ONLY_V2';
const ACTOR='USD_VENUE_NATIONAL_ACTOR_POSSESSION_ONLY_V2';
const HOLD_FLAGS=Object.freeze({leaseIssued:false,deviceEnrolled:false,exportAuthorized:false,applyAuthorized:false,ackAuthorized:false,moneyMovementAuthorized:false,handbackAuthorized:false});
const COMMON=['authorityId','epoch','packageId','stageId','manifestSha256','centralSignerKeyId'];
const IK=['purpose','schemaVersion','leaseIntentId',...COMMON,'approverFingerprint','expiresAt'];
const AK=['purpose','schemaVersion',...COMMON,'intentSha256','intentSignatureSha256','approverFingerprint','snapshotStartedAt','preparedAt',...Object.keys(HOLD_FLAGS)];
const CK=['purpose','schemaVersion','challengeId',...COMMON,'intentSha256','attestationSha256','attestationSignatureSha256','actorUserId','actorGrantOperationId','actorGrantReceiptDigest','actorSignerFingerprint','deviceSigningKeyFingerprint','issuedAt','expiresAt'];
const WIRE_LIMITS={manifestWire:MAX_MANIFEST_BYTES,rosterWire:MAX_NATIONAL_ROSTER_BYTES,grantWire:MAX_NATIONAL_GRANTS_BYTES,baselineWire:MAX_VENUE_FEE_BASELINE_BYTES,intentWire:4096,intentSignature:64,attestationWire:4096,attestationSignature:64,challengeWire:4096,challengeSignature:64,deviceSignature:64,actorSignature:64};
const TRUST=['centralPin','approverPin','devicePin','actorPin','challengeId','actorUserId','actorGrantOperationId'];
const byteLength=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype),'byteLength').get;
const hash=v=>createHash('sha256').update(v).digest('hex');
const fail=()=>{throw new Error('NATIONAL_POSSESSION_CANDIDATE_HOLD');};
function exact(v,keys){if(!v||isProxy(v)||Object.getPrototypeOf(v)!==Object.prototype||Reflect.ownKeys(v).length!==keys.length||keys.some(k=>{const d=Object.getOwnPropertyDescriptor(v,k);return !d?.enumerable||!('value' in d);}))fail();}
function bytes(v,max){if(isProxy(v)||!isUint8Array(v))fail();const n=byteLength.call(v);if(n<1||n>max)fail();const b=Buffer.alloc(n);Uint8Array.prototype.set.call(b,v);return b;}
function canonical(v){if(v===null||typeof v!=='object')return JSON.stringify(v);if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';}
function parse(b,keys,purpose){const v=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b));exact(v,keys);if(!Buffer.from(canonical(v)).equals(b)||v.purpose!==purpose||v.schemaVersion!==1)fail();return v;}
function check(v,re){if(typeof v!=='string'||!re.test(v))fail();return v;}
function time(v){check(v,UTC);const n=Date.parse(v);if(!Number.isFinite(n)||new Date(n).toISOString()!==v)fail();return n;}
function compare(a,b,keys){return keys.every(k=>Object.is(a[k],b[k]));}
function frame(p,b){const n=Buffer.alloc(4);n.writeUInt32BE(b.length);return Buffer.concat([Buffer.from('USD\0'+p+'\0schema=1\0Ed25519\0','ascii'),n,b]);}
function signature(p,b,s,pin){return verifyVenueFeePinnedSignature(frame(p,b),s,pin);}
function one(xs){if(xs.length!==1)fail();return xs[0];}
function snapshot(input,trust){
 exact(input,Object.keys(WIRE_LIMITS));exact(trust,TRUST);
 // Copy every wire before any key export callback or asynchronous native read.
 const w=Object.fromEntries(Object.entries(WIRE_LIMITS).map(([k,max])=>[k,bytes(input[k],max)]));
 const t={challengeId:check(trust.challengeId,UUID),actorUserId:check(trust.actorUserId,ID),actorGrantOperationId:check(trust.actorGrantOperationId,UUID)};
 for(const k of ['centralPin','approverPin','devicePin','actorPin']){exact(trust[k],['publicKey','fingerprint']);t[k]={publicKey:trust[k].publicKey,fingerprint:check(trust[k].fingerprint,HEX)};}
 return {w,t};
}
// Match the DB prerequisites of existing country-admin operations, not just
// the most recent CountryPartnerAdminAuthority row. A disabled/re-enabled
// account can have a stale calendar marker while that grant remains active.
const CURRENT_SCOPES=`
 SELECT g."operationId"::text AS "grantId",to_jsonb(cal) AS calendar,to_jsonb(h) AS hold,
 to_char(cal."createdAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "calendarCreated",
 to_char(h."createdAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "holdCreated"
 FROM "CountryPartnerAdminAuthority" g JOIN "User" u ON u.id=g."userId"
 JOIN "RegionalStaffAssignmentDraft" d ON d."userId"=u.id
 JOIN "RegionalStaffReadAuthority" cal ON cal."operationId"=g."calendarOperationId" AND cal."userId"=u.id
 JOIN "RegionalStaffActivationHold" h ON h."operationId"=cal."holdOperationId" AND h."userId"=u.id
 JOIN "CompetitionSeries" cs ON cs.code=g."seriesCode" JOIN "Country" c ON c.code=cs."countryCode"
 WHERE g."operationId"=ANY($1::uuid[]) AND g.kind='ACTIVE_COUNTRY_ADMIN' AND g."seriesCode"=$2 AND g."countryCode"=$3
 AND u.role='PARTICIPANT' AND u."sportAuthorityMode"='SCOPED' AND u."customRoleId" IS NULL AND u."isActive" AND u."emailVerifiedAt" IS NOT NULL AND u."regionalReadAuthorityRevision"=g."calendarOperationId"
 AND d.role='PARTNER' AND d."stageId" IS NULL AND (d.revision,d."seriesCode",d."countryCode")=(g."draftRevision",g."seriesCode",g."countryCode")
 AND cal.kind='ACTIVE_READ_ONLY' AND cal.generation=1 AND cal.role='PARTNER' AND cal."stageId" IS NULL AND cal."receiptDigest"=g."calendarReceiptDigest" AND (cal."draftRevision",cal."seriesCode",cal."countryCode")=(g."draftRevision",g."seriesCode",g."countryCode")
 AND h.kind='PREPARED_HOLD' AND h.role='PARTNER' AND h."stageId" IS NULL AND h."receiptDigest"=cal."holdReceiptDigest" AND (h."draftRevision",h."seriesCode",h."countryCode")=(g."draftRevision",g."seriesCode",g."countryCode")
 AND cs.kind='NATIONAL' AND cs."isEnabled" AND c."isEnabled" AND c.code=$3
 AND NOT EXISTS(SELECT 1 FROM "CountryPartnerAdminAuthority" n WHERE n."userId"=u.id AND n.generation>g.generation)
 AND NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" n WHERE n."userId"=u.id AND n.generation>cal.generation)
 AND NOT EXISTS(SELECT 1 FROM "RegionalStaffActivationHold" n WHERE n."userId"=u.id AND n.generation>h.generation)
 AND NOT EXISTS(SELECT 1 FROM "UserSeriesRoleGrant" WHERE "userId"=u.id) AND NOT EXISTS(SELECT 1 FROM "UserStageRoleGrant" WHERE "userId"=u.id)
 LIMIT 257`;
const tupleDigest=v=>hash(Buffer.from(JSON.stringify(v)));
const READ_POLICY=tupleDigest(['usd-regional-staff-calendar-read-policy',1,'PARTNER','COUNTRY','NATIONAL_CALENDAR_READ_ONLY_V1',['PUBLISHED','COMPLETED'],['ACTIVE_SEASON','EXPLICIT_NATIONAL_HOST','NO_LEGACY_NULL_SERIES','NO_PERSONAL_OR_FINANCIAL_DATA','NO_WRITE']]);
// Pin the existing planning matrix, not an offline entitlement. If the
// application policy changes the candidate must be reviewed again.
const HOLD_POLICY=tupleDigest(['regional-staff-policy',1,'PARTNER','COUNTRY',[
 ['seasons.view','series'],['stages.draft.create','series'],['stages.draft.update','stageDraft'],['stages.list','series'],['stages.view','stage'],['statistics.seriesView','series'],['statistics.stageView','stage']
]]);
function scopeTuple(x){return [x.role,x.countryCode,x.seriesCode,x.stageId,x.draftRevision];}
async function compareScopePrerequisites(query,v){
 const grants=v.native.rawGrants.grants,expected=new Map(grants.map(g=>[g.operationId,g]));
 const rows=await query(CURRENT_SCOPES,[[...expected.keys()],v.m.seriesCode,v.m.hostCountryCode]);
 if(rows.length!==grants.length)fail();
 for(const r of rows){
  const g=expected.get(r.grantId),c=r.calendar,h=r.hold;
  if(!g||!c||!h||c.readPolicyDigest!==READ_POLICY||h.policyDigest!==HOLD_POLICY||c.receiptDigest!==g.calendarReceiptDigest||h.receiptDigest!==c.holdReceiptDigest)fail();
  time(r.calendarCreated);time(r.holdCreated);
  if(tupleDigest(['usd-regional-calendar-read-receipt',1,c.userId,c.kind,c.operationId,c.generation,c.previousOperationId,c.previousReceiptDigest,c.holdOperationId,c.holdReceiptDigest,scopeTuple(c),c.readPolicyDigest,c.activationReleaseSha,c.requestDigest,c.revokedSessionCount,r.calendarCreated])!==c.receiptDigest)fail();
  if(tupleDigest(['usd-regional-staff-hold-receipt',1,h.userId,h.kind,h.operationId,h.generation,h.previousOperationId,h.previousReceiptDigest,[...scopeTuple(h),h.policyDigest],h.requestDigest,h.sessionObservationDigest,h.observedSessionCount,h.observedFamilyCount,r.holdCreated])!==h.receiptDigest)fail();
  expected.delete(r.grantId);
 }
 if(expected.size)fail();
}
function verified(w,t){
 const m=readVenueFeeManifestV2(w.manifestWire),manifestSha256=hash(w.manifestWire),scope={...m,manifestSha256};
 if(m.epoch!==1||m.previousAckHash!==null)fail();
 const i=parse(w.intentWire,IK,INTENT),a=parse(w.attestationWire,AK,ATTEST),c=parse(w.challengeWire,CK,CHALLENGE);
 const approver=signature(INTENT,w.intentWire,w.intentSignature,t.approverPin),central=signature(ATTEST,w.attestationWire,w.attestationSignature,t.centralPin);
 const challenger=signature(CHALLENGE,w.challengeWire,w.challengeSignature,t.centralPin),device=signature(DEVICE,w.challengeWire,w.deviceSignature,t.devicePin),actor=signature(ACTOR,w.challengeWire,w.actorSignature,t.actorPin);
 if(central!==m.centralSignerKeyId||challenger!==central||device!==m.deviceSigningKeyFingerprint||new Set([central,approver,device,actor,m.deviceEncryptionKeyFingerprint]).size!==5)fail();
 if(![i,a,c].every(x=>compare(x,scope,COMMON))||i.approverFingerprint!==approver||a.approverFingerprint!==approver||a.intentSha256!==hash(w.intentWire)||a.intentSignatureSha256!==hash(w.intentSignature)||!compare(a,HOLD_FLAGS,Object.keys(HOLD_FLAGS)))fail();
 if(c.intentSha256!==a.intentSha256||c.attestationSha256!==hash(w.attestationWire)||c.attestationSignatureSha256!==hash(w.attestationSignature)||c.actorSignerFingerprint!==actor||c.deviceSigningKeyFingerprint!==device||c.challengeId!==t.challengeId||c.actorUserId!==t.actorUserId||c.actorGrantOperationId!==t.actorGrantOperationId)fail();
 const freshIds=[check(i.leaseIntentId,UUID),check(c.challengeId,UUID),check(m.authorityId,UUID),check(m.packageId,UUID)];
 if(new Set([...freshIds,m.stageId,m.seasonId,t.actorGrantOperationId]).size!==7)fail();
 const issue=time(m.issuedAt),operate=time(m.operationNotAfter),intentEnd=time(i.expiresAt),prepared=time(a.preparedAt),snapshot=time(a.snapshotStartedAt),start=time(c.issuedAt),end=time(c.expiresAt);
 if(issue>snapshot||snapshot>prepared||prepared>start||start>=end||end-start>LIMIT_MS||end>intentEnd||intentEnd>operate)fail();
 const native=readVenueNationalFeePreparationV2(w.rosterWire,w.grantWire,w.baselineWire,m);
 if(native.rawRoster.stage.registrationAction!=='CLOSE')fail();
 const grant=native.rawGrants.grants.filter(g=>g.operationId===t.actorGrantOperationId&&g.userId===t.actorUserId);
 if(grant.length!==1||grant[0].receiptDigest!==c.actorGrantReceiptDigest||grant[0].countryCode!==m.hostCountryCode||grant[0].seriesCode!==m.seriesCode||freshIds.some(id=>native.rawGrants.grants.some(g=>g.operationId===id)))fail();
 return {native,m,start,end,manifestSha256,freshIds};
}

/** This private comparator is evidence ONLY even for valid signatures. A
 * caller-provided trusted actor pin is not a persisted key enrollment, signed
 * challenge verification is not durable nonce consumption, and RR is not a
 * current lock. Identical retries return the same digest, never an action.
 * The next writer must lock exclusive stage ownership and atomically consume
 * challenge + authority + package identity; no such writer exists here.
 */
export async function checkVenueNationalFeePreparationPossessionV2(client,input,trust){
 try{
  const {w,t}=snapshot(input,trust),v=verified(w,t);
  const {query,checkFence}=await openVenueNationalFeeNativeRead(client);
  const now=async()=>time(one(await query("SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') AS now")).now);
  const started=await now();if(started<v.start||started>=v.end)fail();
  // No legacy grant, even expired/revoked/accepted, may establish exclusive
  // v2 ownership. Check globally colliding candidate IDs in existing v1 rows.
  const legacy=one(await query('SELECT EXISTS(SELECT 1 FROM "VenueSyncAuthorization" WHERE "stageId"=$1 OR id=ANY($2::text[])) OR EXISTS(SELECT 1 FROM "VenueReturnReview" WHERE "stageId"=$1 OR id=ANY($2::text[]) OR "authorizationId"=ANY($2::text[])) AS collision',[v.m.stageId,v.freshIds]));
  if(legacy.collision!==false||one(await query(NATIVE_NATIONAL_FEE_QUERIES.collision,[v.freshIds])).collision!==false)fail();
  await compareVenueNationalFeeNativeSnapshotV2(client,v.native);
  await compareScopePrerequisites(query,v);
  await checkFence();const completed=await now();if(completed<started||completed>=v.end)fail();
  const proofDigest=hash(Buffer.from(canonical(['USD_VENUE_NATIONAL_POSSESSION_CANDIDATE_DIGEST_V2',v.manifestSha256,...['intentWire','intentSignature','attestationWire','attestationSignature','challengeWire','challengeSignature','deviceSignature','actorSignature'].map(k=>hash(w[k]))])));
  return Object.freeze({decision:'NATIONAL_POSSESSION_EVIDENCE_CANDIDATE_ONLY',proofDigest,manifestSha256:v.manifestSha256,nativeStageRosterLedgerCompared:true,nativeGrantHeadCompared:true,nativeActorScopePrerequisitesCompared:true,nativeExistingOperationCollisionCompared:true,pinnedDeviceSigningKeyPossessionCompared:true,pinnedActorSigningKeyPossessionCompared:true,requiresDurableDeviceAndActorEnrollment:true,requiresEncryptionKeyPossession:true,requiresTransactionalChallengeConsumption:true,requiresExclusiveStageAuthority:true,requiresTransactionalReplay:true,requiresApprovedOfflineOperationPolicy:true,...HOLD_FLAGS});
 }catch{fail();}
}
