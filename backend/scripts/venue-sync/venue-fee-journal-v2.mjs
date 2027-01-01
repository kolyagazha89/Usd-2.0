/** INACTIVE v2 sealed fee journal candidate parser. Not executable replay.
 * Strict finite semantic command shape and intra-journal consistency only.
 * Actual baseline/cycle/catalog/eligibility/numbering/actor permissions,
 * financial evidence, durable seal, trusted clocks and transactional replay
 * remain separate mandatory checks. No signing/issuance/ACK/apply/handback.
 */
import {createHash} from 'node:crypto';
import {isProxy,isUint8Array} from 'node:util/types';
import {verifyVenueFeeManifestV2,MAX_SIGNED_MANIFEST_BYTES} from './venue-fee-signature-v2.mjs';
import {verifyVenueFeeReturnCommitmentV2,MAX_SIGNED_RETURN_COMMITMENT_BYTES,MAX_RETURN_JOURNAL_BYTES} from './venue-fee-return-commitment-v2.mjs';
const PURPOSE='USD_VENUE_FEE_JOURNAL_V2';
export const MAX_VENUE_FEE_JOURNAL_BYTES=MAX_RETURN_JOURNAL_BYTES;
const MAX_EVENTS=25000,MAX_CLASSES=100,MAX_REVISION=2147483647,MAX_MINOR=9007199254740991n;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const DIGEST=/^[a-f0-9]{64}$/;
const INSTANT=/^(?!0000)\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{3}Z$/;
const EVIDENCE=/^[\p{L}\p{N}][\p{L}\p{N}._:/-]{0,127}$/u;
// New sporting collections are recorded on site only: cash or bank transfer.
// CARD/OTHER may appear in older immutable central histories; they are not new journal operations.
const KINDS=new Set(['REGISTER','CLASS_CHANGE','COLLECT']),NEW_SPORT_TENDERS=new Set(['CASH','BANK_TRANSFER']);
const SCOPE=['authorityId','epoch','stageId','seasonId','seriesCode','hostCountryCode','currencyCode','currencyExponent'];
const TOP=['protocolId','schemaVersion','scope','eventCount','terminalEventHash','events'];
const COMMAND=['operationId','actorGrantId','kind','scope','subject','expectedAssessment','payload','occurredAt','dependsOnOperationId'];
const EVENT_BODY=[...COMMAND,'sequence','previousHash','requestDigest','recordedAt'];
const ASSESSMENT=['assessmentId','assessmentRevision','tariffSource','tariffVersionId','tariffRevision','tariffDigest','classIds','totalMinor','quoteDigest'];
const TARIFF=['tariffSource','tariffVersionId','tariffRevision','tariffDigest'];
const typedArrayByteLength=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype),'byteLength').get;
export class VenueFeeJournalError extends Error{constructor(code){super(code);this.name='VenueFeeJournalError';this.code=code;}}
const fail=code=>{throw new VenueFeeJournalError(code);};
function guarded(fn){try{return fn();}catch(e){if(!isProxy(e)&&e instanceof VenueFeeJournalError)throw e;fail('FEE_JOURNAL_INVALID');}}
function exact(value,keys){if(isProxy(value)||!value||typeof value!=='object'||Array.isArray(value)||Object.getPrototypeOf(value)!==Object.prototype||Reflect.ownKeys(value).length!==keys.length||keys.some(k=>{const d=Object.getOwnPropertyDescriptor(value,k);return !d?.enumerable||!('value' in d);}))fail('FEE_JOURNAL_FIELDS');}
function snapshot(value,max){if(isProxy(value)||!isUint8Array(value))fail('FEE_JOURNAL_BYTES');const size=typedArrayByteLength.call(value);if(size<1||size>max)fail('FEE_JOURNAL_SIZE');const copy=Buffer.alloc(size);Uint8Array.prototype.set.call(copy,value);return copy;}
const pick=(v,ks)=>Object.fromEntries(ks.map(k=>[k,v[k]]));
function same(a,b,ks){return ks.every(k=>Object.is(a[k],b[k]));}
function uuid(v){return typeof v==='string'&&v.length===36&&UUID.test(v);}
function digest(v){return typeof v==='string'&&v.length===64&&DIGEST.test(v);}
function revision(v){return Number.isInteger(v)&&v>=1&&v<=MAX_REVISION;}
function utc(v){if(typeof v!=='string'||!INSTANT.test(v))fail('FEE_JOURNAL_TIME');const n=Date.parse(v);if(!Number.isFinite(n)||new Date(n).toISOString()!==v)fail('FEE_JOURNAL_TIME');return n;}
function minor(v,positive=false){if(typeof v!=='string'||v!==v.trim()||!/^(?:0|[1-9][0-9]{0,15})$/.test(v)||v.length>16)fail('FEE_JOURNAL_AMOUNT');const n=BigInt(v);if(n>MAX_MINOR||(positive&&n===0n))fail('FEE_JOURNAL_AMOUNT');return n;}
function canonical(v){if(v===null||typeof v!=='object')return JSON.stringify(v);if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';}
function sha(bytes){return createHash('sha256').update(bytes).digest('hex');}
function framed(label,v){const b=Buffer.from(canonical(v),'utf8'),n=Buffer.alloc(4);n.writeUInt32BE(b.length);return sha(Buffer.concat([Buffer.from(`USD\0${PURPOSE}\0schema=2\0${label}\0SHA-256\0`,'ascii'),n,b]));}
function freeze(v){if(v&&typeof v==='object'){for(const child of Object.values(v))freeze(child);Object.freeze(v);}return v;}
function classes(v){if(!Array.isArray(v)||v.length<1||v.length>MAX_CLASSES||v.some((x,i)=>!uuid(x)||(i>0&&v[i-1]>=x)))fail('FEE_JOURNAL_CLASSES');}
const sameClasses=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
function manifestTariff(m){const t=m.tariff;return {tariffSource:t.source,tariffVersionId:t.versionId,tariffRevision:t.revision,tariffDigest:t.digest};}
function checkAssessment(p,m,carId,requiresManifestTariff){
 if(!uuid(p.assessmentId)||!revision(p.assessmentRevision)||!['COUNTRY','STAGE'].includes(p.tariffSource)||!uuid(p.tariffVersionId)||!revision(p.tariffRevision)||!digest(p.tariffDigest)||!digest(p.quoteDigest))fail('FEE_JOURNAL_ASSESSMENT');
 classes(p.classIds);const total=minor(p.totalMinor),currentTariff=manifestTariff(m),matches=same(p,currentTariff,TARIFF);if((requiresManifestTariff||same(p,currentTariff,['tariffSource','tariffVersionId']))&&!matches)fail('FEE_JOURNAL_TARIFF');
 if(matches){
  // New/current tariff quote arithmetic and canonical tuple only; actual
  // eligible catalog and allocation remain checked by the future reducer.
  const base=BigInt(m.tariff.baseMinor),add=BigInt(m.tariff.additionalClassMinor),computed=base+add*BigInt(p.classIds.length-1);
  if(computed>MAX_MINOR||computed!==total)fail('FEE_JOURNAL_AMOUNT');
  const q=['usd.entry-fee-quote',1,m.stageId,m.seasonId,carId,m.seriesCode,m.hostCountryCode,m.currencyCode,m.currencyExponent,p.classIds,m.tariff.source,m.tariff.versionId,m.tariff.revision,Number(base),Number(add),Number(computed)];
  if(sha(Buffer.from(JSON.stringify(q),'utf8'))!==p.quoteDigest)fail('FEE_JOURNAL_QUOTE');
 }
 return total;
}
function checkExpected(v){exact(v,['assessmentId','revision']);if(!uuid(v.assessmentId)||!revision(v.revision))fail('FEE_JOURNAL_ASSESSMENT');}
function checkSubject(s){exact(s,['registrationId','carId','cycleId']);const ids=Object.values(s);if(ids.some(v=>!uuid(v))||new Set(ids).size!==3)fail('FEE_JOURNAL_SUBJECT');}
function checkKind(e,m){const p=e.payload;if(e.kind==='REGISTER'){
 exact(p,[...ASSESSMENT,'participantId','cycleNumber']);if(!uuid(p.participantId)||p.cycleNumber!==1||p.assessmentRevision!==1||e.expectedAssessment!==null)fail('FEE_JOURNAL_REGISTER');return checkAssessment(p,m,e.subject.carId,true);
 }checkExpected(e.expectedAssessment);
 if(e.kind==='CLASS_CHANGE'){
  exact(p,[...ASSESSMENT,'previousClassIds']);const total=checkAssessment(p,m,e.subject.carId,false);classes(p.previousClassIds);
  if(sameClasses(p.classIds,p.previousClassIds)||p.assessmentRevision!==e.expectedAssessment.revision+1||p.assessmentId===e.expectedAssessment.assessmentId)fail('FEE_JOURNAL_CLASS_CHANGE');return total;
 }
 exact(p,['amountMinor','tender','evidenceRef','confirmed']);if(!NEW_SPORT_TENDERS.has(p.tender)||p.confirmed!==true||typeof p.evidenceRef!=='string'||p.evidenceRef.length>256||p.evidenceRef!==p.evidenceRef.trim()||!EVIDENCE.test(p.evidenceRef))fail('FEE_JOURNAL_COLLECTION');return minor(p.amountMinor,true);
}
function checkInJournal(events,m,s,binding){
 let prev=framed('genesis',binding),lastRecorded=utc(m.issuedAt);const cutoff=utc(m.operationNotAfter),issued=lastRecorded;
 const byOp=new Map(),registrations=new Map(),cars=new Map(),cycles=new Map(),tariffs=new Map(),assessments=new Map(),assessmentRevisions=new Map(),collected=new Set(),proofs=new Set();
 function assessment(subject,assessmentId,revision,isNew){const key=subject.cycleId+':'+revision,old=assessments.get(assessmentId),oldId=assessmentRevisions.get(key);if((isNew&&(old||oldId))||(old&&(old.cycleId!==subject.cycleId||old.revision!==revision))||(oldId&&oldId!==assessmentId))fail('FEE_JOURNAL_ASSESSMENT');assessments.set(assessmentId,{cycleId:subject.cycleId,revision});assessmentRevisions.set(key,assessmentId);}
 for(let i=0;i<events.length;i++){
  const e=events[i];exact(e,[...EVENT_BODY,'hash']);exact(e.scope,SCOPE);if(!same(e.scope,s,SCOPE))fail('FEE_JOURNAL_SCOPE');
  if(e.sequence!==i+1||e.previousHash!==prev||!digest(e.hash)||!digest(e.requestDigest)||!uuid(e.operationId)||!uuid(e.actorGrantId)||byOp.has(e.operationId))fail('FEE_JOURNAL_CHAIN');
  if(!KINDS.has(e.kind)||!m.capability.operations.includes(e.kind))fail('FEE_JOURNAL_KIND');checkSubject(e.subject);
  const {subject}=e,reference=byOp.get(e.dependsOnOperationId);if(e.dependsOnOperationId!==null&&(!uuid(e.dependsOnOperationId)||!reference||!same(reference,subject,['registrationId','carId','cycleId'])))fail('FEE_JOURNAL_DEPENDENCY');
  const occurred=utc(e.occurredAt),recorded=utc(e.recordedAt);if(occurred<issued||occurred>recorded||recorded<lastRecorded||recorded>=cutoff)fail('FEE_JOURNAL_TIME');
  const amount=checkKind(e,m);if(e.kind!=='COLLECT'){const p=e.payload,k=p.tariffSource+':'+p.tariffVersionId,old=tariffs.get(k);if(old&&!same(old,p,TARIFF))fail('FEE_JOURNAL_TARIFF');tariffs.set(k,pick(p,TARIFF));}
  if(framed('command',pick(e,COMMAND))!==e.requestDigest||framed('event',pick(e,EVENT_BODY))!==e.hash)fail('FEE_JOURNAL_HASH');
  // Only contradictions within this journal are established. An unseen cycle
  // could be an existing baseline cycle: no invented net, tariff or eligibility.
  let state=cycles.get(subject.cycleId);const prior=registrations.get(subject.registrationId),priorCar=cars.get(subject.carId);
  if((priorCar&&priorCar!==subject.registrationId)||(prior&&!same(prior,subject,['registrationId','carId','cycleId']))||(state&&!same(state.subject,subject,['registrationId','carId','cycleId']))||(e.kind==='REGISTER'&&(prior||state)))fail('FEE_JOURNAL_SUBJECT');
  if(!state){state={subject,current:null,classes:null,tariff:null,total:null,net:null,assessmentRecordedAt:null};cycles.set(subject.cycleId,state);registrations.set(subject.registrationId,subject);cars.set(subject.carId,subject.registrationId);}
  const p=e.payload;
  if(e.kind==='REGISTER'){
   assessment(subject,p.assessmentId,p.assessmentRevision,true);Object.assign(state,{current:{assessmentId:p.assessmentId,revision:p.assessmentRevision},classes:p.classIds,tariff:pick(p,TARIFF),total:amount,net:0n,assessmentRecordedAt:recorded});
  }else{
   const expected=e.expectedAssessment;assessment(subject,expected.assessmentId,expected.revision,false);if(state.current&&!same(state.current,expected,['assessmentId','revision']))fail('FEE_JOURNAL_ASSESSMENT');state.current=expected;
   if(e.kind==='CLASS_CHANGE'){
    if((state.classes&&!sameClasses(state.classes,p.previousClassIds))||(state.tariff&&!same(state.tariff,p,TARIFF)))fail('FEE_JOURNAL_CLASS_CHANGE');assessment(subject,p.assessmentId,p.assessmentRevision,true);Object.assign(state,{current:{assessmentId:p.assessmentId,revision:p.assessmentRevision},classes:p.classIds,tariff:pick(p,TARIFF),total:amount,assessmentRecordedAt:recorded});
   }else{
    // Receipt identity is the operationId in the central contract. The local
    // duplicate proof comparison is supplemental; native DB normalization and
    // all historical cycles still require authoritative transaction checks.
    const proof=JSON.stringify([subject.registrationId,p.tender,p.evidenceRef.normalize('NFKC').toLowerCase()]);
    if(collected.has(expected.assessmentId)||proofs.has(proof)||(state.total!==null&&amount>state.total)||(state.assessmentRecordedAt!==null&&occurred<state.assessmentRecordedAt))fail('FEE_JOURNAL_COLLECTION');
    if(state.net!==null){if(state.total===null||state.total<=state.net||amount!==state.total-state.net)fail('FEE_JOURNAL_AMOUNT');state.net+=amount;}
    collected.add(expected.assessmentId);proofs.add(proof);
   }
  }
  byOp.set(e.operationId,subject);prev=e.hash;lastRecorded=recorded;
 }
 return prev;
}
// Allocation preflight only: bounded container depth, count and elements before
// native JSON.parse. Quoted/escaped punctuation does not count; JSON.parse
// and exact schema + canonical byte comparison are still authoritative syntax.
function preflight(text){
 const stack=[];let inString=false,escaped=false,containers=0;
 for(let i=0;i<text.length;i++){const c=text[i];if(inString){if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c==='"')inString=false;continue;}if(c==='"'){inString=true;continue;}
  if(c==='{'||c==='['){if(stack.length>=5||++containers>7*MAX_EVENTS+3)fail('FEE_JOURNAL_DEPTH');stack.push({c,commas:0,max:c==='{'?32:stack.length===1?MAX_EVENTS:MAX_CLASSES});}
  else if(c==='}'||c===']'){const top=stack.pop();if(!top||top.c!==(c==='}'?'{':'['))fail('FEE_JOURNAL_ENCODING');}
  else if(c===','){const top=stack.at(-1);if(!top||++top.commas>=top.max)fail('FEE_JOURNAL_LIMIT');}
 }
 if(inString||stack.length)fail('FEE_JOURNAL_ENCODING');
}
function inspect(privateJournal,manifestWire,centralPin){
 let verified;try{verified=verifyVenueFeeManifestV2(manifestWire,centralPin);}catch{fail('FEE_JOURNAL_MANIFEST');}
 const {manifest:m,manifestSha256}=verified,s=pick(m,SCOPE),binding={...s,manifestSha256,deviceSigningKeyFingerprint:m.deviceSigningKeyFingerprint,feeBaselineDigest:m.feeBaselineDigest,capabilityDigest:m.capabilityDigest};
 let text,j;try{text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(privateJournal);}catch{fail('FEE_JOURNAL_ENCODING');}preflight(text);try{j=JSON.parse(text);}catch{fail('FEE_JOURNAL_ENCODING');}exact(j,TOP);exact(j.scope,Object.keys(binding));
 if(j.protocolId!==PURPOSE||j.schemaVersion!==2||!same(j.scope,binding,Object.keys(binding)))fail('FEE_JOURNAL_SCOPE');
 if(!Array.isArray(j.events)||j.events.length>MAX_EVENTS||!Number.isInteger(j.eventCount)||Object.is(j.eventCount,-0)||j.eventCount!==j.events.length||!digest(j.terminalEventHash))fail('FEE_JOURNAL_COUNT');
 const terminalEventHash=checkInJournal(j.events,m,s,binding);if(terminalEventHash!==j.terminalEventHash)fail('FEE_JOURNAL_TERMINAL');
 // Only now re-encode the validated bounded-depth shape; equality detects
 // duplicate keys, alternate escapes/encodings, whitespace, order and -0.
 if(!Buffer.from(canonical(j),'utf8').equals(privateJournal))fail('FEE_JOURNAL_NONCANONICAL');
 const result=Object.freeze({journal:freeze(j),manifestSha256,contentSha256:sha(privateJournal),eventCount:j.eventCount,terminalEventHash,requiresSemanticValidation:true});
 const expected=pick({...binding,centralSignerKeyId:m.centralSignerKeyId,deviceEncryptionKeyFingerprint:m.deviceEncryptionKeyFingerprint},['authorityId','epoch','stageId','seasonId','seriesCode','deviceSigningKeyFingerprint','manifestSha256','feeBaselineDigest','capabilityDigest','centralSignerKeyId','deviceEncryptionKeyFingerprint']);
 return {result,expected};
}
/** Hash evidence and frozen parsed candidate only. No mutable binary proof is
 * exposed for callers to swap between parsing and commitment verification. */
export function verifyVenueFeeJournalV2(journalWire,manifestWire,centralPin){return guarded(()=>inspect(snapshot(journalWire,MAX_VENUE_FEE_JOURNAL_BYTES),snapshot(manifestWire,MAX_SIGNED_MANIFEST_BYTES),centralPin).result);}
/** Combined verification uses the SAME private byte snapshot through canonical
 * chain parsing and detached commitment verification. Snapshot every wire before
 * any callback from a provided key object can change caller-owned buffers. */
export function verifyVenueFeeJournalReturnV2(journalWire,manifestWire,centralPin,commitmentWire,devicePin){return guarded(()=>{
 const privateJournal=snapshot(journalWire,MAX_VENUE_FEE_JOURNAL_BYTES),privateManifest=snapshot(manifestWire,MAX_SIGNED_MANIFEST_BYTES),privateCommitment=snapshot(commitmentWire,MAX_SIGNED_RETURN_COMMITMENT_BYTES);
 const {result,expected}=inspect(privateJournal,privateManifest,centralPin);let commitment;try{commitment=verifyVenueFeeReturnCommitmentV2(privateCommitment,devicePin,expected,{canonicalBytes:privateJournal,eventCount:result.eventCount,terminalEventHash:result.terminalEventHash});}catch{fail('FEE_JOURNAL_COMMITMENT');}
 return Object.freeze({...result,commitment});
});}
