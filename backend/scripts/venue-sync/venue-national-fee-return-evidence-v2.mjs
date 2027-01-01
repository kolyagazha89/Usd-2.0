/** INACTIVE collection-only national return evidence profile.
 * Authenticated bytes, receipt consistency, immutable roster and grant binding;
 * NOT a central exporter, actor login, current-authority proof or replay.
 * No runtime registration, class change, money, ACK, apply or handback.
 */
import {createHash} from 'node:crypto';
import {isProxy,isUint8Array} from 'node:util/types';
import {verifyVenueFeeManifestV2,MAX_SIGNED_MANIFEST_BYTES} from './venue-fee-signature-v2.mjs';
import {verifyVenueFeeJournalReturnV2,MAX_VENUE_FEE_JOURNAL_BYTES} from './venue-fee-journal-v2.mjs';
import {MAX_SIGNED_RETURN_COMMITMENT_BYTES} from './venue-fee-return-commitment-v2.mjs';
import {checkVenueFeeBaselineSemanticsV2,readVenueFeeBaselinePreparationV2,MAX_VENUE_FEE_BASELINE_BYTES} from './venue-fee-baseline-semantics-v2.mjs';
import {compareVenueNationalFeeNativeSnapshotV2} from './venue-national-fee-native-snapshot-v2.mjs';

export const MAX_NATIONAL_ROSTER_BYTES=16*1024*1024;
export const MAX_NATIONAL_GRANTS_BYTES=1024*1024;
const MAX_REGISTRATIONS=25000,MAX_CLASSES=100,MAX_GRANTS=256,MAX_ALLOCATIONS=25000;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const V4=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const DIGEST=/^[a-f0-9]{64}$/,RELEASE=/^[a-f0-9]{40}$/,ID=/^[A-Za-z0-9_-]{1,128}$/;
const UTC=/^(?!0000)\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{3}Z$/;
const SCOPE=['authorityId','epoch','packageId','stageId','seasonId','seriesCode','hostCountryCode','currencyCode','currencyExponent'];
const SUBJECT=['registrationId','carId','cycleId'];
const WITNESS=['registrationId','stageId','seasonId','countryCode','seriesCode','openOperationId','openRequestDigest','cycleId','assessmentId','quoteDigest','source','grantOperationId','grantReceiptDigest','requestDigest','registrationDigest','receiptDigest','releaseSha'];
const GRANT=['operationId','userId','kind','generation','previousOperationId','previousReceiptDigest','calendarOperationId','calendarReceiptDigest','countryCode','seriesCode','draftRevision','policyDigest','activationReleaseSha','requestDigest','revokedSessionCount','createdAtText','receiptDigest','operations'];
// eslint-disable-next-line typescript/unbound-method -- Native getter is deliberately called with the private typed array receiver.
const typedArrayByteLength=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype),'byteLength').get;
export class VenueNationalFeeReturnEvidenceError extends Error{constructor(code){super(code);this.name='VenueNationalFeeReturnEvidenceError';this.code=code;}}
const fail=code=>{throw new VenueNationalFeeReturnEvidenceError(code);};
function guarded(fn){try{return fn();}catch(e){if(!isProxy(e)&&e instanceof VenueNationalFeeReturnEvidenceError)throw e;fail('NATIONAL_RETURN_INVALID');}}
function exact(v,keys){if(!v||typeof v!=='object'||Array.isArray(v)||Object.getPrototypeOf(v)!==Object.prototype||Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))fail('NATIONAL_RETURN_FIELDS');}
const same=(a,b,keys)=>keys.every(k=>Object.is(a[k],b[k]));
const sameList=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]);
const sha=b=>createHash('sha256').update(b).digest('hex');
const hash=v=>sha(Buffer.from(JSON.stringify(v),'utf8'));
const POLICY=hash(['usd-country-partner-admin-assignment',1,'PARTNER','EXACT_ACTIVE_EXPLICIT_NATIONAL_COUNTRY','NO_GLOBAL_ADMIN_OR_CUSTOM_ROLE','SEPARATE_OPERATION_POLICY','NO_INTERNATIONAL_OR_LEGACY_RU_FALLBACK']);
function snapshot(v,max){if(isProxy(v)||!isUint8Array(v))fail('NATIONAL_RETURN_BYTES');const size=typedArrayByteLength.call(v);if(size<1||size>max)fail('NATIONAL_RETURN_LIMIT');const b=Buffer.alloc(size);Uint8Array.prototype.set.call(b,v);return b;}
function uuid(v,v4=false){if(typeof v!=='string'||v.length!==36||!(v4?V4:UUID).test(v))fail('NATIONAL_RETURN_ID');}
function digest(v){if(typeof v!=='string'||v.length!==64||!DIGEST.test(v))fail('NATIONAL_RETURN_DIGEST');}
function release(v){if(typeof v!=='string'||v.length!==40||!RELEASE.test(v))fail('NATIONAL_RETURN_DIGEST');}
function count(v,min,max){if(!Number.isSafeInteger(v)||Object.is(v,-0)||v<min||v>max)fail('NATIONAL_RETURN_LIMIT');}
function utc(v){if(typeof v!=='string'||!UTC.test(v))fail('NATIONAL_RETURN_TIME');const n=Date.parse(v);if(!Number.isFinite(n)||new Date(n).toISOString()!==v)fail('NATIONAL_RETURN_TIME');return n;}
function list(v,max,min=0){if(!Array.isArray(v)||v.length<min||v.length>max)fail('NATIONAL_RETURN_LIMIT');return v;}
function canonical(v){if(v===null||typeof v!=='object')return JSON.stringify(v);if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';}
function bytes(v){return Buffer.from(canonical(v),'utf8');}
function freeze(v){if(v&&typeof v==='object'){for(const child of Object.values(v))freeze(child);Object.freeze(v);}return v;}
function sortedId(prev,id,v4=false){uuid(id,v4);if(prev!==null&&prev>=id)fail('NATIONAL_RETURN_ORDER');return id;}
function unique(s,v){if(s.has(v))fail('NATIONAL_RETURN_ID_COLLISION');s.add(v);}
// Reject pathological nesting/containers/cell counts before JSON.parse;
// canonical encoding and exact schemas below remain authoritative syntax.
function preflight(text){
 const stack=[];let string=false,escaped=false,containers=0;
 for(const ch of text){if(string){if(escaped)escaped=false;else if(ch==='\\')escaped=true;else if(ch==='"')string=false;continue;}if(ch==='"'){string=true;continue;}
  if(ch==='{'||ch==='['){if(stack.length>=7||++containers>8*MAX_ALLOCATIONS+4*MAX_REGISTRATIONS)fail('NATIONAL_RETURN_LIMIT');stack.push({ch,commas:0});}
  else if(ch==='}'||ch===']'){const top=stack.pop();if(!top||top.ch!==(ch==='}'?'{':'['))fail('NATIONAL_RETURN_ENCODING');}
  else if(ch===','){const top=stack.at(-1);if(!top||++top.commas>=(top.ch==='{'?32:MAX_REGISTRATIONS))fail('NATIONAL_RETURN_LIMIT');}
 }
 if(string||stack.length)fail('NATIONAL_RETURN_ENCODING');
}
function readArtifact(wire,expectedDigest,protocol,keys,m){
 if(sha(wire)!==expectedDigest)fail('NATIONAL_RETURN_ARTIFACT_BINDING');
 let raw,text;try{text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(wire);}catch{fail('NATIONAL_RETURN_ENCODING');}
 preflight(text);try{raw=JSON.parse(text);}catch{fail('NATIONAL_RETURN_ENCODING');}
 exact(raw,['protocolId','schemaVersion','scope',...keys]);exact(raw.scope,SCOPE);
 if(raw.protocolId!==protocol||raw.schemaVersion!==2||!same(raw.scope,m,SCOPE))fail('NATIONAL_RETURN_SCOPE');
 if(!bytes(raw).equals(wire))fail('NATIONAL_RETURN_NONCANONICAL');
 return raw;
}
// SQL usd_country_national_admission_receipt_digest uses jsonb_build_array
// of exclusively these bounded ASCII primitives and null, serialized to text.
// A comma-space separator is required: JS compact JSON is NOT the SQL hash.
// This verifies receipt shape/binding, NOT registrationDigest's actual graph.
function witnessDigest(w){
 const tuple=['usd-national-admission-witness',1,w.registrationId,w.stageId,w.seasonId,w.countryCode,w.seriesCode,w.openOperationId,w.openRequestDigest,w.cycleId,w.assessmentId,w.quoteDigest,w.source,w.grantOperationId,w.grantReceiptDigest,w.requestDigest,w.registrationDigest,w.releaseSha];
 return sha(Buffer.from('['+tuple.map(v=>JSON.stringify(v)).join(', ')+']','utf8'));
}
function verifyWitness(w,m,stage,subject,assessment){
 exact(w,WITNESS);uuid(w.registrationId,true);uuid(w.stageId);uuid(w.seasonId);uuid(w.cycleId);uuid(w.assessmentId);uuid(w.openOperationId,true);
 for(const k of ['openRequestDigest','quoteDigest','requestDigest','registrationDigest','receiptDigest'])digest(w[k]);release(w.releaseSha);
 if(!same(w,m,['stageId','seasonId','seriesCode'])||w.countryCode!==m.hostCountryCode||w.registrationId!==subject.registrationId||w.cycleId!==subject.cycleId||w.assessmentId!==assessment.assessmentId||w.quoteDigest!==assessment.quoteDigest||w.openOperationId!==stage.openOperationId||w.openRequestDigest!==stage.openRequestDigest)fail('NATIONAL_RETURN_WITNESS_BINDING');
 if(w.source==='ON_SITE'){uuid(w.grantOperationId,true);digest(w.grantReceiptDigest);}
 else if(w.source!=='PRE_REGISTRATION'||w.grantOperationId!==null||w.grantReceiptDigest!==null)fail('NATIONAL_RETURN_WITNESS_BINDING');
 if(witnessDigest(w)!==w.receiptDigest)fail('NATIONAL_RETURN_WITNESS_DIGEST');
}
function verifyRoster(raw,m,baseline){
 if(raw.feeBaselineDigest!==m.feeBaselineDigest||raw.admissionRulesVersion!==m.admissionRulesVersion)fail('NATIONAL_RETURN_ARTIFACT_BINDING');
 const stage=raw.stage;exact(stage,['seriesKind','stageKind','stageStatus','seasonStatus','seasonActive','stageDeleted','officialProtocolReceiptDigest','revision','publicationOperationId','registrationOperationId','registrationAction','openOperationId','openRequestDigest']);
 if(stage.seriesKind!=='NATIONAL'||stage.stageKind!=='REGULAR'||stage.stageStatus!=='PUBLISHED'||stage.seasonStatus!=='ACTIVE'||stage.seasonActive!==true||stage.stageDeleted!==false||stage.officialProtocolReceiptDigest!==null)fail('NATIONAL_RETURN_STAGE_HOLD');
 if(utc(stage.revision)>utc(m.issuedAt))fail('NATIONAL_RETURN_STAGE_HOLD');
 for(const k of ['publicationOperationId','registrationOperationId','openOperationId'])uuid(stage[k],true);digest(stage.openRequestDigest);
 if(stage.publicationOperationId===stage.openOperationId||stage.publicationOperationId===stage.registrationOperationId||(stage.registrationAction==='OPEN'?stage.registrationOperationId!==stage.openOperationId:stage.registrationAction!=='CLOSE'||stage.registrationOperationId===stage.openOperationId))fail('NATIONAL_RETURN_STAGE_HOLD');
 // Baseline was already fully and canonically checked by the signed reducer.
 const catalog=new Map(baseline.catalog.map(x=>[x.classId,x.isBassRace]));
 const rows=list(raw.registrations,MAX_REGISTRATIONS);
 if(rows.length!==baseline.cycles.length)fail('NATIONAL_RETURN_ROSTER_MISMATCH');
 const byRegistration=new Map(),numberIds=new Set(),stickerNumbers=new Set(),receiptIds=new Set();
 let prev=null,allocations=0;
 for(let i=0;i<rows.length;i++){
  const r=rows[i],b=baseline.cycles[i];exact(r,['subject','status','participantNumber','numbers','classNumbers','admissionWitness','receiptWitnesses','feeMutationCount','inspectionStarted']);
  exact(r.subject,SUBJECT);for(const field of SUBJECT)uuid(r.subject[field],field==='registrationId');
  prev=sortedId(prev,r.subject.registrationId,true);
  // Only an existing first active cycle and immutable registration assessment.
  // Never silently discard a new revision, cancellation or adjustment.
  if(!same(r.subject,b.subject,SUBJECT)||r.status!=='ACTIVE'||b.currentRevision!==1||b.assessments.length!==1||r.feeMutationCount!==0||typeof r.inspectionStarted!=='boolean')fail('NATIONAL_RETURN_ROSTER_MISMATCH');
  const a=b.assessments[0];if(a.revision!==1||a.assessmentId!==b.currentAssessmentId)fail('NATIONAL_RETURN_ROSTER_MISMATCH');
  verifyWitness(r.admissionWitness,m,stage,r.subject,a);
  // Preserve actual immutable receipt identity and request digest in addition
  // to the older fee baseline's arithmetic fields; no financial movement.
  const receipts=list(r.receiptWitnesses,MAX_REGISTRATIONS);if(receipts.length!==b.collections.length)fail('NATIONAL_RETURN_RECEIPT_BINDING');
  const expectedOperations=b.collections.map(x=>x.operationId).sort();
  let prevReceipt=null;
  for(let k=0;k<receipts.length;k++){
   if(++allocations>MAX_ALLOCATIONS)fail('NATIONAL_RETURN_LIMIT');
   const e=receipts[k];exact(e,['operationId','receiptId','requestDigest']);prevReceipt=sortedId(prevReceipt,e.operationId);
   if(typeof e.receiptId!=='string'||!ID.test(e.receiptId)||e.operationId!==expectedOperations[k])fail('NATIONAL_RETURN_RECEIPT_BINDING');
   unique(receiptIds,e.receiptId);digest(e.requestDigest);
  }
  count(r.participantNumber,1,2147483647);
  const numbers=new Map(),classIds=[];
  let lastNumberId=null,primary=null;
  for(const n of list(r.numbers,MAX_CLASSES,1)){
   if(++allocations>MAX_ALLOCATIONS)fail('NATIONAL_RETURN_LIMIT');
   exact(n,['numberId','number','isPrimary']);lastNumberId=sortedId(lastNumberId,n.numberId,true);
   count(n.number,1,2147483647);if(typeof n.isPrimary!=='boolean')fail('NATIONAL_RETURN_NUMBER_GRAPH');
   unique(numberIds,n.numberId);unique(stickerNumbers,n.number);
   if(n.isPrimary){if(primary!==null||n.number!==r.participantNumber)fail('NATIONAL_RETURN_NUMBER_GRAPH');primary=n.numberId;}
   numbers.set(n.numberId,{primary:n.isPrimary,regular:0,bass:0});
  }
  if(primary===null)fail('NATIONAL_RETURN_NUMBER_GRAPH');
  let lastClassId=null,totalBass=0,totalRegular=0;
  for(const c of list(r.classNumbers,MAX_CLASSES,1)){
   if(++allocations>MAX_ALLOCATIONS)fail('NATIONAL_RETURN_LIMIT');
   exact(c,['classId','numberId']);lastClassId=sortedId(lastClassId,c.classId);uuid(c.numberId,true);classIds.push(c.classId);
   const number=numbers.get(c.numberId);if(!number||!catalog.has(c.classId))fail('NATIONAL_RETURN_NUMBER_GRAPH');
   if(catalog.get(c.classId)){number.bass++;totalBass++;}else{number.regular++;totalRegular++;}
  }
  if(!sameList(classIds,b.classIds)||!sameList(classIds,a.classIds))fail('NATIONAL_RETURN_ROSTER_MISMATCH');
  const p=numbers.get(primary),expectedPrimaryBass=totalRegular<5&&totalBass>0?1:0;
  if(totalRegular>5||p.regular!==totalRegular||p.bass!==expectedPrimaryBass||p.regular+p.bass<1||p.regular+p.bass>5)fail('NATIONAL_RETURN_NUMBER_GRAPH');
  for(const n of numbers.values())if(!n.primary&&(n.regular!==0||n.bass!==1))fail('NATIONAL_RETURN_NUMBER_GRAPH');
  byRegistration.set(r.subject.registrationId,r);
 }
 return byRegistration;
}
// Same tuple as CountryPartnerAdminAuthority receiptHash. The signed artifact
// explicitly assigns only the candidate COLLECT operation; a country role's
// receipt by itself grants no operation, and does not prove a current head.
function verifyGrants(raw,m){
 if(raw.sportRosterDigest!==m.sportRosterDigest||raw.feeBaselineDigest!==m.feeBaselineDigest||raw.admissionRulesVersion!==m.admissionRulesVersion)fail('NATIONAL_RETURN_ARTIFACT_BINDING');
 const grants=new Map(),users=new Set();let prev=null;
 for(const g of list(raw.grants,MAX_GRANTS,1)){
  exact(g,GRANT);prev=sortedId(prev,g.operationId,true);uuid(g.calendarOperationId,true);uuid(g.draftRevision,true);
  if(typeof g.userId!=='string'||!ID.test(g.userId))fail('NATIONAL_RETURN_GRANT');unique(users,g.userId);
  count(g.generation,1,256);count(g.revokedSessionCount,0,Number.MAX_SAFE_INTEGER);
  if(g.generation===1){if(g.previousOperationId!==null||g.previousReceiptDigest!==null)fail('NATIONAL_RETURN_GRANT');}
  else{uuid(g.previousOperationId,true);digest(g.previousReceiptDigest);if(g.previousOperationId===g.operationId)fail('NATIONAL_RETURN_GRANT');}
  for(const k of ['calendarReceiptDigest','policyDigest','requestDigest','receiptDigest'])digest(g[k]);release(g.activationReleaseSha);
  if(g.kind!=='ACTIVE_COUNTRY_ADMIN'||g.countryCode!==m.hostCountryCode||g.seriesCode!==m.seriesCode||g.policyDigest!==POLICY||utc(g.createdAtText)>utc(m.issuedAt)||!Array.isArray(g.operations)||!sameList(g.operations,['COLLECT']))fail('NATIONAL_RETURN_GRANT');
  const tuple=[g.calendarOperationId,g.calendarReceiptDigest,g.countryCode,g.seriesCode,g.draftRevision];
  if(hash(['usd-country-partner-admin-receipt',1,g.operationId,g.userId,g.kind,g.generation,g.previousOperationId,g.previousReceiptDigest,tuple,g.policyDigest,g.activationReleaseSha,g.requestDigest,g.revokedSessionCount,g.createdAtText])!==g.receiptDigest)fail('NATIONAL_RETURN_GRANT_DIGEST');
  grants.set(g.operationId,g);
 }
 return grants;
}
function eventDay(instant,formatter){
 const parts=formatter.formatToParts(new Date(utc(instant))),get=type=>parts.find(p=>p.type===type)?.value;
 return `${get('year')}-${get('month')}-${get('day')}`;
}
/** Internal unsigned central preparation check; no device/actor/authority
 * proof and deliberately no return or usable manifest signature. */
export function readVenueNationalFeePreparationV2(rosterWire,grantWire,baselineWire,stage){
 return guarded(()=>{
  if(stage.hostCountryCode==='RU'||['RU','INT'].includes(stage.seriesCode)||!sameList(stage.capability.operations,['COLLECT'])||sha(bytes(stage.capability))!==stage.capabilityDigest)fail('NATIONAL_RETURN_CAPABILITY_HOLD');
  const rawRoster=readArtifact(snapshot(rosterWire,MAX_NATIONAL_ROSTER_BYTES),stage.sportRosterDigest,'USD_VENUE_NATIONAL_FEE_ROSTER_V2',['feeBaselineDigest','admissionRulesVersion','stage','registrations'],stage);
  const rawGrants=readArtifact(snapshot(grantWire,MAX_NATIONAL_GRANTS_BYTES),stage.capability.actorGrantDigest,'USD_VENUE_NATIONAL_FEE_ACTOR_GRANTS_V2',['sportRosterDigest','feeBaselineDigest','admissionRulesVersion','grants'],stage);
  const baseline=readVenueFeeBaselinePreparationV2(baselineWire,stage);
  verifyRoster(rawRoster,stage,baseline);verifyGrants(rawGrants,stage);
  return freeze({stage,rawRoster,rawGrants,baseline,events:[]});
 });
}
/** Exact six private byte snapshots before either pin export callback.
 * Pins come from independently provisioned trust, never from a wire object.
 * All output is intentionally candidate-only and reveals no roster identities,
 * receipt refs, actor grant details or authorization/commitment token.
 */
function inspectEvidence(rosterWire,grantWire,baselineWire,journalWire,manifestWire,centralPin,commitmentWire,devicePin){return guarded(()=>{
 const r=snapshot(rosterWire,MAX_NATIONAL_ROSTER_BYTES),g=snapshot(grantWire,MAX_NATIONAL_GRANTS_BYTES),b=snapshot(baselineWire,MAX_VENUE_FEE_BASELINE_BYTES),j=snapshot(journalWire,MAX_VENUE_FEE_JOURNAL_BYTES),m=snapshot(manifestWire,MAX_SIGNED_MANIFEST_BYTES),c=snapshot(commitmentWire,MAX_SIGNED_RETURN_COMMITMENT_BYTES);
 let verified,manifest,financial;
 try{manifest=verifyVenueFeeManifestV2(m,centralPin);verified=verifyVenueFeeJournalReturnV2(j,m,centralPin,c,devicePin);financial=checkVenueFeeBaselineSemanticsV2(b,j,m,centralPin,c,devicePin);}catch{fail('NATIONAL_RETURN_SIGNED_FEE_EVIDENCE');}
 const stage=manifest.manifest;
 if(verified.manifestSha256!==manifest.manifestSha256||financial.manifestSha256!==manifest.manifestSha256||financial.journalSha256!==verified.contentSha256||financial.feeBaselineDigest!==stage.feeBaselineDigest||financial.validatedEventCount!==verified.eventCount)fail('NATIONAL_RETURN_ARTIFACT_BINDING');
 if(stage.hostCountryCode==='RU'||['RU','INT'].includes(stage.seriesCode)||!sameList(stage.capability.operations,['COLLECT'])||sha(bytes(stage.capability))!==stage.capabilityDigest)fail('NATIONAL_RETURN_CAPABILITY_HOLD');
 const rawRoster=readArtifact(r,stage.sportRosterDigest,'USD_VENUE_NATIONAL_FEE_ROSTER_V2',['feeBaselineDigest','admissionRulesVersion','stage','registrations'],stage);
 const rawGrants=readArtifact(g,stage.capability.actorGrantDigest,'USD_VENUE_NATIONAL_FEE_ACTOR_GRANTS_V2',['sportRosterDigest','feeBaselineDigest','admissionRulesVersion','grants'],stage);
 // Safe to parse again: exact same private bytes were checked above, including
 // size, preflight, canonical encoding, complete narrow baseline semantics.
 const baseline=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b));
 const roster=verifyRoster(rawRoster,stage,baseline),grants=verifyGrants(rawGrants,stage);
 const formatter=new Intl.DateTimeFormat('en-GB-u-nu-latn',{timeZone:stage.schedule.timeZone,year:'numeric',month:'2-digit',day:'2-digit'});
 const touched=new Set();
 for(const event of verified.journal.events){
  const row=roster.get(event.subject.registrationId),grant=grants.get(event.actorGrantId);
  if(event.kind!=='COLLECT'||!row||!same(row.subject,event.subject,SUBJECT)||!grant||event.expectedAssessment.revision!==1||event.expectedAssessment.assessmentId!==row.admissionWitness.assessmentId||row.inspectionStarted!==false||event.dependsOnOperationId!==null)fail('NATIONAL_RETURN_OPERATION_HOLD');
  uuid(event.operationId,true);uuid(event.actorGrantId,true);
  if(eventDay(event.occurredAt,formatter)!==stage.schedule.calendarDate||eventDay(event.recordedAt,formatter)!==stage.schedule.calendarDate)fail('NATIONAL_RETURN_EVENT_DAY');
  unique(touched,event.subject.registrationId);
 }
 if(financial.cycles.length!==touched.size||financial.cycles.some(x=>!touched.has(x.registrationId)||x.revision!==1||x.status!=='PAID'))fail('NATIONAL_RETURN_PROJECTION');
 const result=freeze({decision:'NATIONAL_FEE_RETURN_EVIDENCE_CANDIDATE_ONLY',manifestSha256:manifest.manifestSha256,journalSha256:verified.contentSha256,feeBaselineDigest:stage.feeBaselineDigest,sportRosterDigest:stage.sportRosterDigest,actorGrantDigest:stage.capability.actorGrantDigest,capabilityDigest:stage.capabilityDigest,registrationCount:roster.size,validatedEventCount:verified.eventCount,touchedRegistrationCount:touched.size,requiresTrustedCentralExport:true,requiresNativeReconciliation:true,requiresCurrentAuthority:true,requiresActorPossession:true,requiresApprovedOfflineOperationPolicy:true,requiresTransactionalReplay:true,applyAuthorized:false,ackAuthorized:false,moneyMovementAuthorized:false,handbackAuthorized:false});
 return {result,stage,rawRoster,rawGrants,baseline,events:verified.journal.events};
});}
export function checkVenueNationalFeeReturnEvidenceV2(...input){return inspectEvidence(...input).result;}
/** Signed proof plus a trusted consistent read-only PG snapshot comparison.
 * No claim of current authority, actual actor possession or ability to apply.
 * Global operation IDs checked only at snapshot time, still require locked
 * transactional revalidation. The caller must supply its server-owned Client.
 */
export async function checkVenueNationalFeeReturnNativeEvidenceV2(client,...input){
 const evidence=inspectEvidence(...input);
 try{const native=await compareVenueNationalFeeNativeSnapshotV2(client,evidence);return freeze({...evidence.result,...native,decision:'NATIONAL_FEE_RETURN_NATIVE_SNAPSHOT_CANDIDATE_ONLY'});}
 catch{fail('NATIONAL_NATIVE_SNAPSHOT_HOLD');}
}
