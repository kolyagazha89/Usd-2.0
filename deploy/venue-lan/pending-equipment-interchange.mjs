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

export function verifyPendingEquipmentBaseline(signed,centralPublicPem,{stageId,baselineSha256,now=Date.now()}){
 const summary=inspectPendingStageHandoff(signed,centralPublicPem,stageId,now);
 if(summary.sha256!==baselineSha256)fail(); // Pin from the installed or issued receipt, not the USB file.
 const registrations=new Map(),versions=new Map();
 for(const cfg of signed.snapshot.configurations)for(const v of cfg.versions){
  versions.set(v.id,{carId:cfg.carId,configurationId:cfg.id,version:v.version});
 }
 let awaitingDocumentation=0,documentedLater=0;
 for(const r of signed.snapshot.registrations){
  const later=r.configurationSnapshot?.postStageCompletion;
  if(r.configurationVersionId===null){
   if(later!==undefined){
    const original=versions.get(later.versionId);
    if(!original||original.carId!==r.carId||original.configurationId!==later.configurationId||original.version!==later.version)fail();
    if(r.status==='ACTIVE')documentedLater++;
   }else if(r.status==='ACTIVE')awaitingDocumentation++;
  }
  registrations.set(r.id,{carId:r.carId,participantId:r.participantId,version:r.configurationVersionId,
   evidence:structuredClone(later)});
 }
 const handle=Object.freeze({stageId:summary.stageId,sha256:summary.sha256,awaitingDocumentation,documentedLater,
  registrations:summary.registrations,baselineFormat:2,returnFormat:3});
 verified.set(handle,{registrations,versions});
 return handle;
}

function checked(base,packet){
 const state=verified.get(base);
 if(!state||packet.stageId!==base.stageId||packet.baselineSha256!==base.sha256)fail();
 const versions=new Map(state.versions),configs=new Map(),entries=new Map(state.registrations),seenEntries=new Set(entries.keys());
 for(const known of versions.values())configs.set(known.configurationId,known.carId);
 // The underlying reader verifies the two independent signatures and the
 // journal shape. This pass only enforces domain-specific equipment ownership.
 for(const {payload:p} of packet.events){
  // Ownership and version identity are immutable here. Never use a stale
  // mapping later in the journal to validate a registration.
  if(p.table==='CarConfiguration'&&p.operation!=='INSERT'){
   const car=configs.get(p.recordId);
   if(!car||p.operation==='DELETE'||p.before?.carId!==car||p.after?.carId!==car)fail();
  }
  if(p.table==='CarConfigurationVersion'&&p.operation!=='INSERT'){
   const version=versions.get(p.recordId);
   if(!version||p.operation==='DELETE'||[p.before,p.after].some(r=>r?.configurationId!==version.configurationId||r?.version!==version.version))fail();
  }
  if(p.table==='CarConfiguration'&&p.operation==='INSERT'){
   const r=p.after;if(!r||r.id!==p.recordId||configs.has(r.id)||!uuid(r.carId))fail();
   configs.set(r.id,r.carId);
  }
  if(p.table==='CarConfigurationVersion'&&p.operation==='INSERT'){
   const r=p.after;if(!r||r.id!==p.recordId||versions.has(r.id)||!configs.has(r.configurationId)||!Number.isSafeInteger(r.version)||r.version<1)fail();
   versions.set(r.id,{carId:configs.get(r.configurationId),configurationId:r.configurationId,version:r.version});
  }
  if(p.table!=='Registration')continue;
  const original=entries.get(p.recordId);
  if(p.operation==='INSERT'?seenEntries.has(p.recordId):!original)fail();
  seenEntries.add(p.recordId);
  for(const row of [p.before,p.after]){
   if(row===null)continue;
   if(!object(row)||row.id!==p.recordId||row.stageId!==base.stageId||!uuid(row.carId)||!uuid(row.participantId))fail();
   if(original&&(row.carId!==original.carId||row.participantId!==original.participantId||row.configurationVersionId!==original.version))fail();
   if(row.configurationVersionId!==null){
    if(!uuid(row.configurationVersionId))fail();
    const known=versions.get(row.configurationVersionId);
    if(!known||known.carId!==row.carId)fail();
    continue;
   }
   const snap=row.configurationSnapshot;
   if(row.source!=='ON_SITE'||!object(snap)||snap.configurationPending!==true||snap.entryEquipmentNotProvided!==true
    ||Object.keys(snap).some(k=>!['configurationPending','entryEquipmentNotProvided','postStageCompletion'].includes(k)))fail();
   // Only the center may attach later evidence to a day-of-event entry.
   if(!isDeepStrictEqual(snap.postStageCompletion,original?.evidence))fail();
  }
  if(p.before&&p.after&&(p.before.carId!==p.after.carId||p.before.participantId!==p.after.participantId
   ||p.before.configurationVersionId!==p.after.configurationVersionId))fail();
  if(p.operation==='INSERT')entries.set(p.recordId,{carId:p.after.carId,participantId:p.after.participantId,
   version:p.after.configurationVersionId,evidence:undefined});
  if(p.operation==='DELETE')entries.delete(p.recordId);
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
