/** Read-only, no DB, HTTP registration, env switch or production issuance.
 * Format 2 changes the baseline data model. Return 3 is meaningful only in
 * the context of that original centrally signed package, not its stage alone.
 * The compatibility object is minted locally from verified input, not a DTO. */
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {inspectPendingStageHandoff} from './verify-stage-package.mjs';
import {makePendingEquipmentReturnSnapshot,openPendingEquipmentReturnEnvelope} from './venue-return-package.mjs';

const verified=new WeakMap();
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const fail=()=>{throw new Error('Несовместимые сведения об оборудовании этапа');};
const stageStatuses=new Set(['DRAFT','PUBLISHED','COMPLETED','CANCELLED']);
const childTables=new Set(['RegistrationNumber','RegistrationClass','Inspection','RegistrationClassInspection','Result']);

// Reconcile direct children before trusting a retained-ID status transition.
// Once a result is observed, cancellation/reactivation needs manual review,
// even if a later signed event claims its deletion (not a full central apply).
function rememberChild(children,counts,table,id,registrationId){
 const rows=children.get(table);
 if(!uuid(id)||!uuid(registrationId)||rows.has(id))fail();
 rows.set(id,registrationId);
 counts.set(registrationId,(counts.get(registrationId)??0)+1);
}
function forgetChild(children,counts,table,id,registrationId){
 if(children.get(table).get(id)!==registrationId)fail();
 children.get(table).delete(id);
 counts.set(registrationId,counts.get(registrationId)-1);
}

// Keep only the keys that establish continuity of an entry. Numeric slots,
// status and equipment are observed in order; an after-image cannot itself
// claim that an existing ACTIVE registration was previously cancelled.
function entryState(r){
 if(!uuid(r.id)||!uuid(r.carId)||!uuid(r.participantId)||!object(r.configurationSnapshot)
  ||!['ACTIVE','CANCELLED'].includes(r.status)||!['ON_SITE','IMPORT','PRE_REGISTRATION'].includes(r.source)
  ||!Number.isInteger(r.participantNumber)||r.participantNumber>2147483647||r.participantNumber< -2147483648
  ||(r.status==='ACTIVE'?r.participantNumber<=0:r.participantNumber>=0))fail();
 return {carId:r.carId,participantId:r.participantId,version:r.configurationVersionId,source:r.source,
  status:r.status,number:r.participantNumber,snapshot:r.configurationSnapshot};
}
function owner(cars,id,person){
 if(!uuid(id)||!uuid(person)||(cars.has(id)&&cars.get(id)!==person))fail();
 cars.set(id,person);
}
const placeholderDescription=value=>value==='USD_ON_SITE_DRAFT_PENDING'||value==='Только локальный FK. Источник оборудования: Registration.configurationSnapshot.';
function equipment(entry,versions){
 const {version,carId,snapshot,source}=entry;
 if(version===null){
  if(source!=='ON_SITE'||snapshot.configurationPending!==true||snapshot.entryEquipmentNotProvided!==true
   ||Object.keys(snapshot).some(k=>!['configurationPending','entryEquipmentNotProvided','postStageCompletion'].includes(k)))fail();
 }else if(!uuid(version)||versions.get(version)?.carId!==carId)fail();
 const documented=snapshot.postStageCompletion;
 if(documented!==undefined){
  const v=versions.get(documented?.versionId);
  if(!v||v.placeholder||v.carId!==carId||v.configurationId!==documented.configurationId||v.version!==documented.version)fail();
 }
}
export function verifyPendingEquipmentBaseline(signed,centralPublicPem,{stageId,baselineSha256,now=Date.now()}){
 const summary=inspectPendingStageHandoff(signed,centralPublicPem,stageId,now);
 if(summary.sha256!==baselineSha256)fail(); // Pin from the installed or issued receipt, not the USB file.
 const entries=new Map(),versions=new Map(),people=new Set(),cars=new Map(),carRegistrations=new Map();
 const children=new Map([...childTables].map(table=>[table,new Map()]));
 const counts=new Map(),classOwners=new Map(),scored=new Set(),stickers=new Map(),stickerIds=new Map();
 const stageStatus=signed.snapshot.stage.status;
 if(stageStatus!==undefined&&!stageStatuses.has(stageStatus))fail();
 for(const person of signed.snapshot.participantDirectory??[]){
  people.add(person.id);
  for(const car of person.cars)owner(cars,car.id,person.id);
 }
 for(const cfg of signed.snapshot.configurations)for(const v of cfg.versions){
  versions.set(v.id,{carId:cfg.carId,configurationId:cfg.id,version:v.version,placeholder:placeholderDescription(v.additionalDescription)});
 }
 let awaitingDocumentation=0,documentedLater=0;
 for(const r of signed.snapshot.registrations){
  const entry=entryState(r);equipment(entry,versions);
  if(carRegistrations.has(entry.carId))fail(); // Registration(stageId,carId) is unique even if cancelled.
  owner(cars,entry.carId,entry.participantId);people.add(entry.participantId);
  entries.set(r.id,structuredClone(entry));carRegistrations.set(entry.carId,r.id);
  for(const n of r.numbers){
   rememberChild(children,counts,'RegistrationNumber',n.id,r.id);
   if(!Number.isInteger(n.number)||n.number<=0||n.number>2147483647||stickers.has(n.number))fail();
   stickers.set(n.number,n.id);stickerIds.set(n.id,n.number);
  }
  for(const c of r.classes){
   rememberChild(children,counts,'RegistrationClass',c.id,r.id);
   classOwners.set(c.id,r.id);
   if(c.inspection)rememberChild(children,counts,'RegistrationClassInspection',c.inspection.id,r.id);
  }
  if(r.inspection)rememberChild(children,counts,'Inspection',r.inspection.id,r.id);
  for(const result of r.results){
   rememberChild(children,counts,'Result',result.id,r.id);
   scored.add(r.id);
  }
  if(entry.status==='ACTIVE'&&entry.version===null){
   if(entry.snapshot.postStageCompletion===undefined)awaitingDocumentation++;else documentedLater++;
  }
 }
 for(const [registrationId,e] of entries){
  const stickerId=stickers.get(e.number);
  if(stickerId&&children.get('RegistrationNumber').get(stickerId)!==registrationId)fail();
 }
 const handle=Object.freeze({stageId:summary.stageId,sha256:summary.sha256,awaitingDocumentation,documentedLater,
  registrations:summary.registrations,baselineFormat:2,returnFormat:3});
 verified.set(handle,{entries,versions,people,cars,carRegistrations,children,counts,classOwners,scored,stageStatus,stickers,stickerIds});
 return handle;
}

function checked(base,packet){
 const state=verified.get(base);
 if(!state||packet.stageId!==base.stageId||packet.baselineSha256!==base.sha256)fail();
 // Never mutate the verified baseline. Inspecting the same files a second time
 // must yield the same result and must not allocate another registration.
 const versions=new Map(state.versions),configs=new Map(),entries=new Map(state.entries);
 const people=new Set(state.people),cars=new Map(state.cars),carRegistrations=new Map(state.carRegistrations);
 const numbers=new Map([...entries.values()].map(e=>[e.number,e.carId]));
 const children=new Map([...state.children].map(([table,rows])=>[table,new Map(rows)]));
 const counts=new Map(state.counts),classOwners=new Map(state.classOwners),scored=new Set(state.scored);
 const stickers=new Map(state.stickers),stickerIds=new Map(state.stickerIds);
 let stageStatus=state.stageStatus;
 let completed=stageStatus==='COMPLETED';
 const versionNumbers=new Set();
 for(const known of versions.values()){configs.set(known.configurationId,known.carId);versionNumbers.add(known.configurationId+'/'+known.version);}
 for(const {payload:p} of packet.events){
  if(p.table==='Stage'){
   if(p.operation!=='UPDATE'||p.recordId!==base.stageId||p.before.id!==base.stageId||p.after.id!==base.stageId
    ||p.before.status!==stageStatus||!stageStatuses.has(p.after.status))fail();
   stageStatus=p.after.status;completed ||=stageStatus==='COMPLETED';
  }
  if(childTables.has(p.table)){
   const rows=children.get(p.table);
   const childOwner=row=>{
    if(row===null)return null;
    if(row.id!==p.recordId)fail();
    const registrationId=p.table==='RegistrationClassInspection'?classOwners.get(row.registrationClassId):row.registrationId;
    if(!entries.has(registrationId))fail();
    if(p.table==='Result'&&classOwners.get(row.registrationClassId)!==registrationId)fail();
    return registrationId;
   };
   const before=childOwner(p.before),after=childOwner(p.after);
   if(p.table==='RegistrationNumber'){
    for(const row of [p.before,p.after])if(row!==null&&(row.stageId!==base.stageId
     ||!Number.isInteger(row.number)||row.number<=0||row.number>2147483647))fail();
    if(p.before&&(stickerIds.get(p.recordId)!==p.before.number||stickers.get(p.before.number)!==p.recordId))fail();
    if(p.before){stickers.delete(p.before.number);stickerIds.delete(p.recordId);}
    if(p.after){
     if(stickers.has(p.after.number)||(numbers.has(p.after.number)&&numbers.get(p.after.number)!==entries.get(after).carId))fail();
     stickers.set(p.after.number,p.recordId);stickerIds.set(p.recordId,p.after.number);
    }
   }
   if(p.after&&p.table==='RegistrationClass'&&children.get('RegistrationNumber').get(p.after.numberId)!==after)fail();
   if(p.after&&['Result','RegistrationClassInspection'].includes(p.table)
    &&children.get('RegistrationClass').get(p.after.registrationClassId)!==after)fail();
   if(p.operation==='INSERT'){
    if(entries.get(after).status!=='ACTIVE')fail();
    if(p.table==='RegistrationClass'){
     if(classOwners.has(p.recordId))fail();
     classOwners.set(p.recordId,after);
    }
    rememberChild(children,counts,p.table,p.recordId,after);
   }else{
    if(rows.get(p.recordId)!==before||(after!==null&&(after!==before||entries.get(after).status!=='ACTIVE')))fail();
    if(p.operation==='DELETE')forgetChild(children,counts,p.table,p.recordId,before);
   }
   if(p.table==='Result')scored.add(before??after);
   continue;
  }
  if(p.table==='Participant'){
   if(p.operation==='DELETE'||(p.operation==='INSERT')===people.has(p.recordId)
    ||[p.before,p.after].some(r=>r!==null&&r.id!==p.recordId))fail();
   people.add(p.recordId);
  }
  if(p.table==='Car'){
   if(p.operation==='DELETE'||(p.operation==='INSERT')===cars.has(p.recordId)
    ||[p.before,p.after].some(r=>r!==null&&(r.id!==p.recordId||!people.has(r.participantId))))fail();
   if(p.before&&cars.get(p.recordId)!==p.before.participantId)fail();
   owner(cars,p.recordId,p.after.participantId);
  }
  if(p.table==='CarConfiguration'&&p.operation!=='INSERT'){
   const car=configs.get(p.recordId);
   if(!car||p.operation==='DELETE'||[p.before,p.after].some(r=>r?.id!==p.recordId||r.carId!==car))fail();
  }
  if(p.table==='CarConfigurationVersion'&&p.operation!=='INSERT'){
   const version=versions.get(p.recordId);
   if(!version||p.operation==='DELETE'||[p.before,p.after].some(r=>r?.id!==p.recordId||r.configurationId!==version.configurationId||r.version!==version.version||placeholderDescription(r.additionalDescription)!==version.placeholder))fail();
  }
  if(p.table==='CarConfiguration'&&p.operation==='INSERT'){
   const r=p.after;if(r.id!==p.recordId||configs.has(r.id)||!cars.has(r.carId))fail();
   configs.set(r.id,r.carId);
  }
  if(p.table==='CarConfigurationVersion'&&p.operation==='INSERT'){
   const r=p.after,ordinal=r.configurationId+'/'+r.version;
   if(r.id!==p.recordId||versions.has(r.id)||!configs.has(r.configurationId)||!Number.isSafeInteger(r.version)||r.version<1
    ||versionNumbers.has(ordinal)||placeholderDescription(r.additionalDescription))fail();
   versionNumbers.add(ordinal);versions.set(r.id,{carId:configs.get(r.configurationId),configurationId:r.configurationId,version:r.version,placeholder:false});
  }
  if(p.table!=='Registration')continue;
  const previous=entries.get(p.recordId);
  if(p.operation==='INSERT'?previous:!previous)fail();
  for(const row of [p.before,p.after]){
   if(row===null)continue;
   if(row.id!==p.recordId||row.stageId!==base.stageId||cars.get(row.carId)!==row.participantId)fail();
   const entry=entryState(row);equipment(entry,versions);
   if(previous&&(entry.carId!==previous.carId||entry.participantId!==previous.participantId))fail();
  }
  if(p.before&&!isDeepStrictEqual(entryState(p.before),previous))fail();
  // Cancellation is a status change, never a hard delete. A delete/reinsert
  // pair cannot be treated as a fresh registration or discard historic evidence.
  if(p.operation==='DELETE')fail();
  const next=entryState(p.after);
  if(numbers.has(next.number)&&numbers.get(next.number)!==next.carId)fail();
  const stickerId=stickers.get(next.number);
  if(stickerId&&children.get('RegistrationNumber').get(stickerId)!==p.recordId)fail();
  const reactivated=previous?.status==='CANCELLED'&&next.status==='ACTIVE';
  const cancelled=previous?.status==='ACTIVE'&&next.status==='CANCELLED';
  if(!previous&&(next.status!=='ACTIVE'||stageStatus!=='PUBLISHED'||completed))fail();
  // Normal cancellation writes child deletes BEFORE archiving the row and
  // refuses a completed stage or any extant result. This rehearsal also
  // refuses reopening a scored/previously completed entry without central review.
  if((cancelled||reactivated)&&(completed||!stageStatuses.has(stageStatus)
   ||scored.has(p.recordId)||(counts.get(p.recordId)??0)!==0))fail();
  if(reactivated&&stageStatus!=='PUBLISHED')fail();
  if((!previous||reactivated)&&next.version!==null){
   const v=versions.get(next.version);
   if(v.placeholder||(Object.hasOwn(next.snapshot,'configurationId')&&next.snapshot.configurationId!==v.configurationId)
    ||(Object.hasOwn(next.snapshot,'version')&&next.snapshot.version!==v.version))fail();
  }
  if(!previous){
   if(carRegistrations.has(next.carId)||next.snapshot.postStageCompletion!==undefined)fail();
  }else if(reactivated){
   // This is a new on-site entry on the SAME retained registration. It can
   // use another verified version for that car (or remain explicitly pending).
   // Never erase central after-stage documentation through this rehearsal.
   if(next.source!=='ON_SITE'||previous.snapshot.postStageCompletion!==undefined
    ||next.snapshot.postStageCompletion!==undefined)fail();
  }else if(next.version!==previous.version||next.source!==previous.source||
    !isDeepStrictEqual(next.snapshot,previous.snapshot))fail();
  if(previous)numbers.delete(previous.number);
  numbers.set(next.number,next.carId);entries.set(p.recordId,next);carRegistrations.set(next.carId,p.recordId);
 }
 return packet;
}

export function preparePendingEquipmentReturn(base,input){
 return checked(base,makePendingEquipmentReturnSnapshot(input));
}

export function verifyPendingEquipmentReturn(base,envelope,passphrase,venuePublicPem,options){
 if(!verified.has(base)||options?.stageId!==base.stageId)fail();
 return checked(base,openPendingEquipmentReturnEnvelope(envelope,passphrase,venuePublicPem,{
  ...options,stageId:base.stageId,baselineSha256:base.sha256,
 }));
}

// Offline operator preflight: compares the two artifacts but does not emit
// their personal contents or create receipts. The expected digest comes from
// the central/export receipt. Only the return passphrase is read from stdin.
async function verifyFiles(argv,stdin){
 const [baselineFile,centralKey,returnFile,venueKey,stageId,baselineSha256,trustedFingerprint,...extra]=argv;
 if(extra.length||!baselineFile||!centralKey||!returnFile||!venueKey||!uuid(stageId)
  ||![baselineSha256,trustedFingerprint].every(v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)))fail();
 const {open}=await import('node:fs/promises');
 async function read(file,max){
  const fd=await open(file,'r');
  try{const s=await fd.stat();if(!s.isFile()||s.size<=0||s.size>max)fail();
   const buf=Buffer.alloc(s.size);let used=0;
   while(used<buf.length){const {bytesRead}=await fd.read(buf,used,buf.length-used,used);if(!bytesRead)fail();used+=bytesRead}
   if((await fd.stat()).size!==s.size)fail();return buf.toString('utf8');
  }finally{await fd.close()}
 }
 stdin.setEncoding('utf8');
 let passphrase='';
 for await(const part of stdin){passphrase+=part.toString('utf8');if(passphrase.length>4096)fail()}
 passphrase=passphrase.replace(/\r?\n$/,'');
 const [stage,pem,returned,key]=await Promise.all([read(baselineFile,12*1024*1024+256*1024),read(centralKey,16384),read(returnFile,42*1024*1024),read(venueKey,16384)]);
 const base=verifyPendingEquipmentBaseline(JSON.parse(stage),pem,{stageId,baselineSha256});
 const report=verifyPendingEquipmentReturn(base,JSON.parse(returned),passphrase,key,{stageId,trustedFingerprint});
 return {mode:'READ_ONLY_NOT_APPLIED',stageId,baselineSha256,baselineFormat:2,returnFormat:3,
  activeRegistrations:base.registrations,awaitingDocumentation:base.awaitingDocumentation,documentedLater:base.documentedLater,eventCount:report.eventCount};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 verifyFiles(process.argv.slice(2),process.stdin).then(summary=>console.log(JSON.stringify(summary)))
  .catch(()=>{console.error('USD PAIR NOT VERIFIED: check separately trusted keys, stage, receipt, validity and equipment');process.exitCode=1;});
}
