/** Unmounted central preparation only. A v1 VenueSyncAuthorization is NOT a
 * v2 stage lock, epoch or device lease. Never mint a usable v2 manifest here.
 * Trusted service caller owns an existing bounded PG18 read-only transaction,
 * independently provisioned pins, and central preparation key custody.
 */
import {createHash,createPublicKey,sign} from 'node:crypto';
import {isKeyObject,isProxy,isUint8Array} from 'node:util/types';
import {encodeVenueFeeManifestV2,readVenueFeeManifestV2} from './venue-fee-manifest-v2.mjs';
import {venueFeeSignerFingerprint,verifyVenueFeePinnedSignature} from './venue-fee-signature-v2.mjs';
import {readVenueNationalFeePreparationV2} from './venue-national-fee-return-evidence-v2.mjs';
import {openVenueNationalFeeNativeRead,compareVenueNationalFeeNativeSnapshotV2,NATIVE_NATIONAL_FEE_QUERIES as Q,NATIVE_NATIONAL_FEE_MAX_ROWS as MAX,NATIVE_NATIONAL_FEE_BASS_PATTERN as BR} from './venue-national-fee-native-snapshot-v2.mjs';

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const DIGEST=/^[a-f0-9]{64}$/,UTC=/^(?!0000)\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{3}Z$/;
const SCOPE=['authorityId','epoch','stageId','seasonId','seriesCode','hostCountryCode','currencyCode','currencyExponent'];
const WITNESS=['registrationId','stageId','seasonId','countryCode','seriesCode','openOperationId','openRequestDigest','cycleId','assessmentId','quoteDigest','source','grantOperationId','grantReceiptDigest','requestDigest','registrationDigest','receiptDigest','releaseSha'];
const STAGE=['seriesKind','stageKind','stageStatus','seasonStatus','seasonActive','stageDeleted','officialProtocolReceiptDigest','revision','publicationOperationId','registrationOperationId','registrationAction','openOperationId','openRequestDigest'];
const TARIFF=['versionId','revision','source','stageId','hostCountryCode','currencyCode','currencyExponent','enabled','baseMinor','additionalClassMinor'];
const REQUEST=['authorityId','epoch','packageId','stageId','deviceSigningKeyFingerprint','deviceEncryptionKeyFingerprint','issuedAt','operationNotAfter','returnNotAfter','compatibleKit','grantUserIds'];
const INTENT=['purpose','schemaVersion','leaseIntentId','authorityId','epoch','packageId','stageId','manifestSha256','centralSignerKeyId','approverFingerprint','expiresAt'];
const bytes=v=>Buffer.from(canonical(v),'utf8'),sha=b=>createHash('sha256').update(b).digest('hex');
const sort=(a,b)=>a<b?-1:a>b?1:0;
const pick=(v,k)=>Object.fromEntries(k.map(x=>[x,v[x]]));
function canonical(v){if(v===null||typeof v!=='object')return JSON.stringify(v);if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';}
function fail(){throw Error('NATIONAL_CENTRAL_PREPARATION_HOLD');}
function exact(v,keys){if(!v||isProxy(v)||Object.getPrototypeOf(v)!==Object.prototype||Reflect.ownKeys(v).length!==keys.length||keys.some(k=>{const d=Object.getOwnPropertyDescriptor(v,k);return !d?.enumerable||!('value' in d);}))fail();}
function validTime(v){if(typeof v!=='string'||!UTC.test(v)||!Number.isFinite(Date.parse(v))||new Date(Date.parse(v)).toISOString()!==v)fail();return Date.parse(v);}
function requestSnapshot(v){
 exact(v,REQUEST);exact(v.compatibleKit,['minimum','maximum','apiContractVersion']);
 for(const k of ['authorityId','packageId','stageId'])if(typeof v[k]!=='string'||!UUID.test(v[k]))fail();
 if(v.epoch!==1||typeof v.deviceSigningKeyFingerprint!=='string'||!DIGEST.test(v.deviceSigningKeyFingerprint)||typeof v.deviceEncryptionKeyFingerprint!=='string'||!DIGEST.test(v.deviceEncryptionKeyFingerprint))fail();
 for(const k of ['issuedAt','operationNotAfter','returnNotAfter'])validTime(v[k]);
 for(const k of ['minimum','maximum'])if(typeof v.compatibleKit[k]!=='string'||!/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(v.compatibleKit[k]))fail();
 if(v.compatibleKit.apiContractVersion!==2)fail();
 const a=v.grantUserIds;if(!Array.isArray(a)||isProxy(a)||Object.getPrototypeOf(a)!==Array.prototype||a.length<1||a.length>256||Reflect.ownKeys(a).length!==a.length+1)fail();
 const ids=[];for(let i=0;i<a.length;i++){const d=Object.getOwnPropertyDescriptor(a,i);if(!d?.enumerable||!('value' in d)||typeof d.value!=='string'||!(/^[A-Za-z0-9_-]{1,128}$/).test(d.value)||i&&ids[i-1]>=d.value)fail();ids.push(d.value);}
 return {...pick(v,REQUEST.filter(k=>!['grantUserIds','compatibleKit'].includes(k))),compatibleKit:pick(v.compatibleKit,['minimum','maximum','apiContractVersion']),grantUserIds:ids};
}
function one(a){if(a.length!==1)fail();return a[0];}
function bounded(a){if(a.length>MAX)fail();return a;}
function groups(a,k){const m=new Map();for(const x of a){const l=m.get(x[k])??[];l.push(x);m.set(x[k],l);}return m;}
function tariff(v){const t=pick(v,TARIFF);return {...t,digest:sha(bytes(t))};}
function frame(p,b){const n=Buffer.alloc(4);n.writeUInt32BE(b.length);return Buffer.concat([Buffer.from('USD\0'+p+'\0schema=1\0Ed25519\0','ascii'),n,b]);}
const INTENT_DOMAIN='USD_VENUE_NATIONAL_LEASE_PREPARATION_INTENT_V2';
const ATTEST_DOMAIN='USD_VENUE_NATIONAL_CENTRAL_PREPARATION_ONLY_V2';
const byteLength=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype),'byteLength').get;
function privateBytes(v,max){if(isProxy(v)||!isUint8Array(v))fail();const n=byteLength.call(v);if(n<1||n>max)fail();const b=Buffer.alloc(n);Uint8Array.prototype.set.call(b,v);return b;}
function keyFingerprint(key){if(isProxy(key)||!isKeyObject(key)||key.type!=='private'||key.asymmetricKeyType!=='ed25519')fail();return venueFeeSignerFingerprint(createPublicKey(key));}
const holdFlags=Object.freeze({leaseIssued:false,deviceEnrolled:false,exportAuthorized:false,applyAuthorized:false,ackAuthorized:false,moneyMovementAuthorized:false,handbackAuthorized:false});
async function build(client,r,centralSignerKeyId){
 if(typeof centralSignerKeyId!=='string'||!DIGEST.test(centralSignerKeyId))fail();
 const {query,checkFence}=await openVenueNationalFeeNativeRead(client);
 const now=one(await query("SELECT to_char(transaction_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') AS now")).now;
 if(validTime(r.issuedAt)>validTime(now)||validTime(now)>=validTime(r.operationNotAfter))fail();
 const sid=r.stageId,country=one(await query('SELECT s."seasonId",cs.code AS "seriesCode",co.code AS "hostCountryCode",co."currencyCode",co."currencyExponent" FROM "Stage" s JOIN "Season" se ON se.id=s."seasonId" JOIN "CompetitionSeries" cs ON cs.code=se."seriesCode" JOIN "Country" co ON co.code=cs."countryCode" AND co.code=s."hostCountryCode" WHERE s.id=$1 LIMIT 2',[sid]));
 const m={protocolId:'USD_VENUE_STAGE_FEE_V2',schemaVersion:2,...pick(r,['authorityId','epoch','packageId','stageId','deviceSigningKeyFingerprint','deviceEncryptionKeyFingerprint','issuedAt','operationNotAfter','returnNotAfter','compatibleKit']),...country,centralSignerKeyId,previousAckHash:null};
 const s=one(await query(Q.stage,[sid,m.seasonId,m.seriesCode,m.hostCountryCode,m.currencyCode,m.currencyExponent]));
 // CLOSED registration is a conservative preparation precondition, not a
 // stage lock. Any prior v1 authorization/review is a conservative hold;
 // no trusted v2 epoch or v1 handback proof exists here.
 if(s.registrationAction!=='CLOSE')fail();
 const legacy=one(await query('SELECT EXISTS(SELECT 1 FROM "VenueSyncAuthorization" WHERE "stageId"=$1) OR EXISTS(SELECT 1 FROM "VenueReturnReview" WHERE "stageId"=$1) AS conflicting',[sid]));
 if(legacy.conflicting!==false)fail();
 m.schedule=pick(s,['calendarDate','localTime','timeZone','startsAt']);m.admissionRulesVersion=s.admissionRulesVersion;
 m.tariff=tariff(one(await query(Q.tariff,[sid,m.hostCountryCode])));
 const catalog=bounded(await query(Q.catalogue,[sid,BR,MAX+1])).map(x=>pick(x,['classId','isBassRace']));
 const registrations=bounded(await query(Q.registrations,[sid,MAX+1]));
 const numbers=groups(bounded(await query(Q.numbers,[sid,MAX+1])),'registrationId');
 const classRows=groups(bounded(await query(Q.classes,[sid,MAX+1])),'registrationId');
 const cyRows=groups(bounded(await query(Q.cycles,[sid,MAX+1])),'registrationId');
 const assessments=groups(bounded(await query(Q.assessments,[sid,MAX+1])),'cycleId');
 const receipts=groups(bounded(await query(Q.receipts,[sid,MAX+1])),'cycleId');
 const cycles=[],rows=[];
 for(const a of registrations){
  const c=one(cyRows.get(a.registrationId)??[]),subject={registrationId:a.registrationId,carId:a.carId,cycleId:c.cycleId};
  if(a.safe!==true||!a.witness)fail();
  const classNumbers=(classRows.get(a.registrationId)??[]).map(x=>pick(x,['classId','numberId']));
  const collected=receipts.get(c.cycleId)??[];
  const ct=tariff({...pick(c,['versionId','revision','source','enabled','baseMinor','additionalClassMinor']),stageId:c.tariffStageId,hostCountryCode:c.tariffCountryCode,currencyCode:c.tariffCurrencyCode,currencyExponent:c.tariffCurrencyExponent});
  cycles.push({subject,...pick(c,['cycleNumber','cycleStatus','createdAt','currentAssessmentId','currentRevision']),registrationStatus:a.status,tariff:ct,classIds:classNumbers.map(x=>x.classId),assessments:(assessments.get(c.cycleId)??[]).map(x=>({...pick(x,['assessmentId','revision','totalMinor','quoteDigest','createdAt']),classIds:[...x.classIds].sort(sort)})),collections:collected.map(x=>pick(x,['kind','operationId','assessmentId','assessmentRevision','amountMinor','tender','evidenceRef','occurredAt','recordedAt']))});
  rows.push({subject,...pick(a,['status','participantNumber','feeMutationCount','inspectionStarted']),numbers:(numbers.get(a.registrationId)??[]).map(x=>pick(x,['numberId','number','isPrimary'])),classNumbers,admissionWitness:pick(a.witness,WITNESS),receiptWitnesses:collected.map(x=>pick(x,['operationId','receiptId','requestDigest'])).sort((x,y)=>sort(x.operationId,y.operationId))});
 }
 const scope=pick(m,SCOPE),artifactScope={...scope,packageId:m.packageId};
 const baselineWire=bytes({protocolId:'USD_VENUE_FEE_BASELINE_V2',schemaVersion:2,scope,catalog,cycles});m.feeBaselineDigest=sha(baselineWire);
 const rosterWire=bytes({protocolId:'USD_VENUE_NATIONAL_FEE_ROSTER_V2',schemaVersion:2,scope:artifactScope,feeBaselineDigest:m.feeBaselineDigest,admissionRulesVersion:m.admissionRulesVersion,stage:pick(s,STAGE),registrations:rows});m.sportRosterDigest=sha(rosterWire);
 const heads=await query(Q.grants,[r.grantUserIds,257]);if(heads.length!==r.grantUserIds.length||!r.grantUserIds.every(id=>heads.some(g=>g.userId===id)))fail();
 const grantWire=bytes({protocolId:'USD_VENUE_NATIONAL_FEE_ACTOR_GRANTS_V2',schemaVersion:2,scope:artifactScope,sportRosterDigest:m.sportRosterDigest,feeBaselineDigest:m.feeBaselineDigest,admissionRulesVersion:m.admissionRulesVersion,grants:heads.map(g=>({...g,operations:['COLLECT']}))});
 m.capability={operations:['COLLECT'],actorGrantDigest:sha(grantWire)};m.capabilityDigest=sha(bytes(m.capability));
 const unsignedManifestWire=encodeVenueFeeManifestV2(m),manifest=readVenueFeeManifestV2(unsignedManifestWire);
 const evidence=readVenueNationalFeePreparationV2(rosterWire,grantWire,baselineWire,manifest);
 await compareVenueNationalFeeNativeSnapshotV2(client,evidence);await checkFence();
 return {unsignedManifestWire,rosterWire,grantWire,baselineWire,manifestSha256:sha(unsignedManifestWire),registrationCount:rows.length,...holdFlags};
}
/** Trusted caller only, never HTTP/CLI, no key material or artifact publication.
 * The proposal bytes may contain private registration IDs and are never logs. */
export async function prepareVenueNationalFeeCentralSnapshotV2(client,request,centralSignerKeyId){
 try{return await build(client,requestSnapshot(request),centralSignerKeyId);}catch{fail();}
}
/** Rebuild the exact proposed bytes and require independent signed intent.
 * This is a preparatory attestation, NOT a lease/issuance/manifest signature.
 * It remains unusable by existing v2 import or return authority routines. */
export async function attestVenueNationalFeeCentralPreparationV2(client,request,intentWire,intentSignature,approverPin,centralPrivateKey){
 try{
  const r=requestSnapshot(request),wire=privateBytes(intentWire,4096),signature=privateBytes(intentSignature,64);
  const fingerprint=keyFingerprint(centralPrivateKey);
  const approverFingerprint=verifyVenueFeePinnedSignature(frame(INTENT_DOMAIN,wire),signature,approverPin);
  if([fingerprint,r.deviceSigningKeyFingerprint,r.deviceEncryptionKeyFingerprint].includes(approverFingerprint))fail();
  const intent=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(wire));exact(intent,INTENT);
  if(!bytes(intent).equals(wire)||intent.purpose!==INTENT_DOMAIN||intent.schemaVersion!==1||typeof intent.leaseIntentId!=='string'||!UUID.test(intent.leaseIntentId)||[r.authorityId,r.packageId,r.stageId].includes(intent.leaseIntentId)||intent.centralSignerKeyId!==fingerprint||intent.approverFingerprint!==approverFingerprint||typeof intent.manifestSha256!=='string'||!DIGEST.test(intent.manifestSha256)||!['authorityId','epoch','packageId','stageId'].every(k=>intent[k]===r[k]))fail();
  const {query,checkFence}=await openVenueNationalFeeNativeRead(client);
  const now=one(await query("SELECT to_char(transaction_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') AS now")).now;
  if(validTime(intent.expiresAt)<=validTime(now)||validTime(intent.expiresAt)>validTime(r.operationNotAfter))fail();
  const result=await build(client,r,fingerprint);if(result.manifestSha256!==intent.manifestSha256)fail();await checkFence();
  // Snapshot start proves a read view, never current clock. Recheck actual DB
  // wall time before signing; stale RR transactions cannot extend an intent.
  const preparedAt=one(await query("SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') AS now")).now;
  if(validTime(preparedAt)<validTime(now)||validTime(preparedAt)>=validTime(intent.expiresAt)||validTime(preparedAt)>=validTime(r.operationNotAfter))fail();
  const attestationWire=bytes({purpose:ATTEST_DOMAIN,schemaVersion:1,authorityId:r.authorityId,epoch:r.epoch,packageId:r.packageId,stageId:r.stageId,manifestSha256:result.manifestSha256,intentSha256:sha(wire),intentSignatureSha256:sha(signature),approverFingerprint,centralSignerKeyId:fingerprint,snapshotStartedAt:now,preparedAt,...holdFlags});
  const attestationSignature=sign(null,frame(ATTEST_DOMAIN,attestationWire),centralPrivateKey);
  if(attestationSignature.length!==64)fail();
  return {...result,attestationWire,attestationSignature};
 }catch{fail();}
}
