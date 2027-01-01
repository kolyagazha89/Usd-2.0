/** INACTIVE v2 baseline financial semantics, versioned narrow candidate.
 * Does not establish baseline completeness, authority, role/grant, actual
 * registration eligibility, number allocation, receipt reality, native DB
 * reference equivalence, or a transactional replay. Deliberately rejects
 * registration/re-entry, closed or adjusted cycles, and non-ASCII evidence.
 * No storage, money writes, payment, ACK, handback, or runtime caller.
 */
import {createHash} from 'node:crypto';
import {isProxy,isUint8Array} from 'node:util/types';
import {verifyVenueFeeJournalReturnV2,MAX_VENUE_FEE_JOURNAL_BYTES} from './venue-fee-journal-v2.mjs';
import {verifyVenueFeeManifestV2,MAX_SIGNED_MANIFEST_BYTES} from './venue-fee-signature-v2.mjs';
import {MAX_SIGNED_RETURN_COMMITMENT_BYTES} from './venue-fee-return-commitment-v2.mjs';

const PURPOSE='USD_VENUE_FEE_BASELINE_V2',MAX_MINOR=9007199254740991n;
export const MAX_VENUE_FEE_BASELINE_BYTES=16*1024*1024;
const MAX_ENTRIES=25000,MAX_CLASSES=100,MAX_REVISION=2147483647;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const DIGEST=/^[a-f0-9]{64}$/;
const UTC=/^(?!0000)\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{3}Z$/;
const ASCII_EVIDENCE=/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;
// Read immutable predecessor receipts without rewriting legacy tender values.
// Any new COLLECT command must follow the on-site sporting policy.
const HISTORICAL_TENDERS=new Set(['CASH','CARD','BANK_TRANSFER','OTHER']);
const NEW_SPORT_TENDERS=new Set(['CASH','BANK_TRANSFER']);
const SCOPE=['authorityId','epoch','stageId','seasonId','seriesCode','hostCountryCode','currencyCode','currencyExponent'];
const SUBJECT=['registrationId','carId','cycleId'];
const TARIFF=['versionId','revision','source','stageId','hostCountryCode','currencyCode','currencyExponent','enabled','baseMinor','additionalClassMinor','digest'];
const typedArrayByteLength=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype),'byteLength').get;
export class VenueFeeBaselineSemanticsError extends Error{constructor(code){super(code);this.name='VenueFeeBaselineSemanticsError';this.code=code;}}
const fail=code=>{throw new VenueFeeBaselineSemanticsError(code);};
function guarded(fn){try{return fn();}catch(e){if(!isProxy(e)&&e instanceof VenueFeeBaselineSemanticsError)throw e;fail('FEE_BASELINE_INVALID');}}
function exact(v,keys){if(!v||typeof v!=='object'||Array.isArray(v)||Object.getPrototypeOf(v)!==Object.prototype||Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))fail('FEE_BASELINE_FIELDS');}
const same=(a,b,keys)=>keys.every(k=>Object.is(a[k],b[k]));
const sameClasses=(a,b)=>a.length===b.length&&a.every((id,i)=>id===b[i]);
const sha=b=>createHash('sha256').update(b).digest('hex');
function snapshot(v,max){if(isProxy(v)||!isUint8Array(v))fail('FEE_BASELINE_BYTES');const size=typedArrayByteLength.call(v);if(size<1||size>max)fail('FEE_BASELINE_SIZE');const b=Buffer.alloc(size);Uint8Array.prototype.set.call(b,v);return b;}
function uuid(v){if(typeof v!=='string'||v.length!==36||!UUID.test(v))fail('FEE_BASELINE_ID');}
function digest(v){if(typeof v!=='string'||v.length!==64||!DIGEST.test(v))fail('FEE_BASELINE_DIGEST');}
function revision(v){if(!Number.isInteger(v)||v<1||v>MAX_REVISION)fail('FEE_BASELINE_ASSESSMENT');}
function utc(v){if(typeof v!=='string'||!UTC.test(v))fail('FEE_BASELINE_TIME');const n=Date.parse(v);if(!Number.isFinite(n)||new Date(n).toISOString()!==v)fail('FEE_BASELINE_TIME');return n;}
function minor(v,positive=false){if(typeof v!=='string'||v!==v.trim()||!(/^(?:0|[1-9][0-9]{0,15})$/).test(v)||v.length>16)fail('FEE_BASELINE_AMOUNT');const n=BigInt(v);if(n>MAX_MINOR||(positive&&n===0n))fail('FEE_BASELINE_AMOUNT');return n;}
function list(v,max=MAX_ENTRIES){if(!Array.isArray(v)||v.length>max)fail('FEE_BASELINE_LIMIT');return v;}
function classes(v){list(v,MAX_CLASSES);if(!v.length)fail('FEE_BASELINE_CATALOG');for(let i=0;i<v.length;i++){uuid(v[i]);if(i&&v[i-1]>=v[i])fail('FEE_BASELINE_CATALOG');}}
function canonical(v){if(v===null||typeof v!=='object')return JSON.stringify(v);if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';}
function freeze(v){if(v&&typeof v==='object'){for(const child of Object.values(v))freeze(child);Object.freeze(v);}return v;}
function unique(set,v){if(set.has(v))fail('FEE_BASELINE_ID_COLLISION');set.add(v);}
// Bounded depth before JSON.parse + re-encoding checks. Limits include arrays
// over history as well as current rows; a huge or unsupported venue holds.
function preflight(s){
 const stack=[];let string=false,escaped=false,containers=0;
 for(const ch of s){if(string){if(escaped)escaped=false;else if(ch==='\\')escaped=true;else if(ch==='"')string=false;continue;}if(ch==='"'){string=true;continue;}
  if(ch==='{'||ch==='['){if(stack.length>=7||++containers>8*MAX_ENTRIES)fail('FEE_BASELINE_LIMIT');stack.push({ch,commas:0});}
  else if(ch==='}'||ch===']'){const top=stack.pop();if(!top||top.ch!==(ch==='}'?'{':'['))fail('FEE_BASELINE_ENCODING');}
  else if(ch===','){const top=stack.at(-1);if(!top||++top.commas>=(top.ch==='{'?24:MAX_ENTRIES))fail('FEE_BASELINE_LIMIT');}
 }
 if(string||stack.length)fail('FEE_BASELINE_ENCODING');
}
function read(b,m){
 if(sha(b)!==m.feeBaselineDigest)fail('FEE_BASELINE_BINDING');
 let raw,s;try{s=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b);}catch{fail('FEE_BASELINE_ENCODING');}
 preflight(s);try{raw=JSON.parse(s);}catch{fail('FEE_BASELINE_ENCODING');}
 exact(raw,['protocolId','schemaVersion','scope','catalog','cycles']);exact(raw.scope,SCOPE);
 if(raw.protocolId!==PURPOSE||raw.schemaVersion!==2||!same(raw.scope,m,SCOPE))fail('FEE_BASELINE_SCOPE');
 // Re-encoding immediately after bounded parse rejects duplicate fields,
 // alternate spelling/escape, order, whitespace and -0. Unknown fields still
 // fail exact shape checks below.
 if(!Buffer.from(canonical(raw),'utf8').equals(b))fail('FEE_BASELINE_NONCANONICAL');
 return raw;
}
function checkedTariff(t,m,tariffs){
 exact(t,TARIFF);uuid(t.versionId);revision(t.revision);digest(t.digest);minor(t.baseMinor);minor(t.additionalClassMinor);
 if(t.enabled!==true||!same(t,m,['hostCountryCode','currencyCode','currencyExponent'])||
 (t.source==='COUNTRY'?t.stageId!==null:t.source!=='STAGE'||t.stageId!==m.stageId))fail('FEE_BASELINE_TARIFF');
 const key=t.source+':'+t.versionId,known=tariffs.get(key);
 if(known&&!same(t,known,TARIFF))fail('FEE_BASELINE_TARIFF');tariffs.set(key,t);
 return t;
}
function quote(p,t,m,carId){
 classes(p.classIds);const base=minor(t.baseMinor),add=minor(t.additionalClassMinor),total=base+add*BigInt(p.classIds.length-1);
 if(total>MAX_MINOR||minor(p.totalMinor)!==total)fail('FEE_BASELINE_QUOTE');
 digest(p.quoteDigest);
 const q=['usd.entry-fee-quote',1,m.stageId,m.seasonId,carId,m.seriesCode,m.hostCountryCode,m.currencyCode,m.currencyExponent,p.classIds,t.source,t.versionId,t.revision,Number(base),Number(add),Number(total)];
 if(sha(Buffer.from(JSON.stringify(q),'utf8'))!==p.quoteDigest)fail('FEE_BASELINE_QUOTE');
 return total;
}
function proof(tender,ref){if(!HISTORICAL_TENDERS.has(tender)||typeof ref!=='string'||!ASCII_EVIDENCE.test(ref)||ref!==ref.trim())fail('FEE_BASELINE_UNSUPPORTED');return JSON.stringify([tender,ref.toLowerCase()]);}
function addProof(row,proofs){const key=proof(row.tender,row.evidenceRef);if(proofs.has(key))fail('FEE_BASELINE_EVIDENCE');proofs.add(key);}
function checkDue(amount,total,net){if(total<=net||amount!==total-net)fail('FEE_BASELINE_EXACT_DUE');}
function checkCurrentCatalog(ids,catalog){let primary=0;for(const id of ids){if(!catalog.has(id))fail('FEE_BASELINE_CATALOG');if(!catalog.get(id)&&++primary>5)fail('FEE_BASELINE_CATALOG');}}
function prepare(raw,m){
 const catalog=new Map(),registrations=new Map(),cars=new Set(),cycles=new Set(),assessments=new Set(),operations=new Set(),tariffs=new Map();
 checkedTariff(m.tariff,m,tariffs);
 let lastClass=null;
 for(const row of list(raw.catalog)){exact(row,['classId','isBassRace']);uuid(row.classId);if((lastClass!==null&&lastClass>=row.classId)||typeof row.isBassRace!=='boolean')fail('FEE_BASELINE_CATALOG');lastClass=row.classId;catalog.set(row.classId,row.isBassRace);}
 let lastRegistration=null,entryCount=0;const issued=utc(m.issuedAt);
 for(const row of list(raw.cycles)){
  exact(row,['subject','cycleNumber','registrationStatus','cycleStatus','createdAt','tariff','currentAssessmentId','currentRevision','classIds','assessments','collections']);
  exact(row.subject,SUBJECT);for(const field of SUBJECT)uuid(row.subject[field]);
  if(new Set(Object.values(row.subject)).size!==3||row.cycleNumber!==1||row.registrationStatus!=='ACTIVE'||row.cycleStatus!=='ACTIVE')fail('FEE_BASELINE_UNSUPPORTED');
  const {registrationId,carId,cycleId}=row.subject;
  if(lastRegistration!==null&&lastRegistration>=registrationId)fail('FEE_BASELINE_ID_COLLISION');lastRegistration=registrationId;
  unique(cars,carId);unique(cycles,cycleId);const created=utc(row.createdAt);if(created>issued)fail('FEE_BASELINE_TIME');
  const tariff=checkedTariff(row.tariff,m,tariffs),states=new Map();let previous=null;
  for(const a of list(row.assessments)){
   if(++entryCount>MAX_ENTRIES)fail('FEE_BASELINE_LIMIT');
   exact(a,['assessmentId','revision','classIds','totalMinor','quoteDigest','createdAt']);uuid(a.assessmentId);unique(assessments,a.assessmentId);revision(a.revision);
   const at=utc(a.createdAt);
   if(a.revision!==states.size+1||at<created||at>issued||(previous&&(at<previous.at||sameClasses(previous.classIds,a.classIds))))fail('FEE_BASELINE_ASSESSMENT');
   const total=quote(a,tariff,m,carId);const state={assessmentId:a.assessmentId,revision:a.revision,classIds:a.classIds,total,at};states.set(a.assessmentId,state);previous=state;
  }
  uuid(row.currentAssessmentId);revision(row.currentRevision);classes(row.classIds);
  if(!previous||row.currentAssessmentId!==previous.assessmentId||row.currentRevision!==previous.revision||!sameClasses(row.classIds,previous.classIds))fail('FEE_BASELINE_ASSESSMENT');
  // The active selection must be valid in the signed current catalog. Older
  // assessment history can reference retired classes and remains immutable.
  checkCurrentCatalog(row.classIds,catalog);
  // No adjustments in this narrow profile. Service permits only exact outstanding
  // amount with fresh current assessment; historical receipts may be absent.
  // Sort order on wire is assessment revision then ASCII operation ID.
  let net=0n,lastReceiptRevision=0,lastRecorded=created;const proofs=new Set(),collected=new Set(),ordered=[...states.values()];
  for(const r of list(row.collections)){
   if(++entryCount>MAX_ENTRIES)fail('FEE_BASELINE_LIMIT');
   exact(r,['kind','operationId','assessmentId','assessmentRevision','amountMinor','tender','evidenceRef','occurredAt','recordedAt']);
   if(r.kind!=='COLLECTION')fail('FEE_BASELINE_UNSUPPORTED');
   uuid(r.operationId);unique(operations,r.operationId);uuid(r.assessmentId);revision(r.assessmentRevision);
   const a=states.get(r.assessmentId),happened=utc(r.occurredAt),recorded=utc(r.recordedAt);
   if(!a||a.revision!==r.assessmentRevision||a.revision<=lastReceiptRevision)fail('FEE_BASELINE_ASSESSMENT');
   if(happened<a.at||recorded<happened||recorded<lastRecorded||recorded>issued||(ordered[a.revision]&&recorded>ordered[a.revision].at))fail('FEE_BASELINE_TIME');
   const amount=minor(r.amountMinor,true);checkDue(amount,a.total,net);addProof(r,proofs);net+=amount;collected.add(a.assessmentId);
   lastReceiptRevision=a.revision;lastRecorded=recorded;
  }
  registrations.set(registrationId,{subject:row.subject,...previous,tariff,net,proofs,collected,lastTransactionAt:Math.max(previous.at,lastRecorded)});
 }
 return {catalog,registrations,assessments,operations};
}
function applyCandidate(j,context,m){
 const {catalog,registrations,assessments,operations}=context,touched=new Set();
 for(const event of j.events){
  if(event.kind==='REGISTER')fail('FEE_BASELINE_UNSUPPORTED');
  const state=registrations.get(event.subject.registrationId);
  if(!state||!same(state.subject,event.subject,SUBJECT))fail('FEE_BASELINE_SUBJECT');
  // Shared operation/assessment ID domains are checked within this snapshot,
  // not globally against unseen stages. Native database enforcement remains.
  unique(operations,event.operationId);
  if(state.assessmentId!==event.expectedAssessment.assessmentId||state.revision!==event.expectedAssessment.revision)fail('FEE_BASELINE_ASSESSMENT');
  if(utc(event.occurredAt)<state.lastTransactionAt)fail('FEE_BASELINE_TIME');
  const p=event.payload;
  if(event.kind==='CLASS_CHANGE'){
   if(!sameClasses(p.previousClassIds,state.classIds)||p.assessmentRevision!==state.revision+1)fail('FEE_BASELINE_ASSESSMENT');
   if(p.tariffSource!==state.tariff.source||p.tariffVersionId!==state.tariff.versionId||p.tariffRevision!==state.tariff.revision||p.tariffDigest!==state.tariff.digest)fail('FEE_BASELINE_TARIFF');
   checkCurrentCatalog(p.classIds,catalog);
   const total=quote(p,state.tariff,m,state.subject.carId),at=utc(event.recordedAt);if(at<state.at)fail('FEE_BASELINE_TIME');
   unique(assessments,p.assessmentId);Object.assign(state,{assessmentId:p.assessmentId,revision:p.assessmentRevision,classIds:p.classIds,total,at});
  }else if(event.kind==='COLLECT'){
   if(!NEW_SPORT_TENDERS.has(p.tender))fail('FEE_BASELINE_UNSUPPORTED');
   if(utc(event.occurredAt)<state.at)fail('FEE_BASELINE_TIME');
   const amount=minor(p.amountMinor,true);checkDue(amount,state.total,state.net);
   if(state.collected.has(state.assessmentId))fail('FEE_BASELINE_EVIDENCE');
   addProof(p,state.proofs);state.net+=amount;state.collected.add(state.assessmentId);
  }else fail('FEE_BASELINE_UNSUPPORTED');
  state.lastTransactionAt=utc(event.recordedAt);touched.add(state.subject.registrationId);
 }
 return [...touched].sort().map(id=>{
  const s=registrations.get(id),due=s.total>s.net?s.total-s.net:0n,credit=s.net>s.total?s.net-s.total:0n;
  const status=credit>0n?'CREDIT':s.total===0n?'NO_PAYMENT_REQUIRED':due===0n?'PAID':s.net===0n?'UNPAID':'PARTIALLY_PAID';
  return {...s.subject,assessmentId:s.assessmentId,revision:s.revision,classIds:[...s.classIds],assessedMinor:String(s.total),collectedMinor:String(s.net),dueMinor:String(due),creditMinor:String(credit),status};
 });
}
/** Internal preparation validation of canonical baseline before any manifest
 * is signed. Structural/math check only; no authority or return verification. */
export function readVenueFeeBaselinePreparationV2(baselineWire,manifest){
 return guarded(()=>{const raw=read(snapshot(baselineWire,MAX_VENUE_FEE_BASELINE_BYTES),manifest);prepare(raw,manifest);return freeze(raw);});
}
/** Accept only actual signed wires and matching proposed baseline bytes, never
 * a caller's "verified" object. Snapshot ALL inputs before any pin callback.
 * A success establishes narrow candidate math only; never use as apply/ACK.
 */
export function checkVenueFeeBaselineSemanticsV2(baselineWire,journalWire,manifestWire,centralPin,commitmentWire,devicePin){return guarded(()=>{
 const b=snapshot(baselineWire,MAX_VENUE_FEE_BASELINE_BYTES),j=snapshot(journalWire,MAX_VENUE_FEE_JOURNAL_BYTES),m=snapshot(manifestWire,MAX_SIGNED_MANIFEST_BYTES),c=snapshot(commitmentWire,MAX_SIGNED_RETURN_COMMITMENT_BYTES);
 let verified,manifest;try{
  verified=verifyVenueFeeJournalReturnV2(j,m,centralPin,c,devicePin);
  manifest=verifyVenueFeeManifestV2(m,centralPin);
 }catch{fail('FEE_BASELINE_JOURNAL');}
 if(verified.manifestSha256!==manifest.manifestSha256)fail('FEE_BASELINE_JOURNAL');
 const context=prepare(read(b,manifest.manifest),manifest.manifest),cycles=applyCandidate(verified.journal,context,manifest.manifest);
 return freeze({decision:'FEE_SEMANTICS_CANDIDATE_ONLY',manifestSha256:manifest.manifestSha256,feeBaselineDigest:manifest.manifest.feeBaselineDigest,journalSha256:verified.contentSha256,validatedEventCount:verified.eventCount,requiresBaselineCompleteness:true,requiresTrustedAuthority:true,requiresActorAuthorization:true,requiresExternalAdmission:true,requiresTransactionalRevalidation:true,requiresNativeEvidenceComparison:true,cycles});
});}
