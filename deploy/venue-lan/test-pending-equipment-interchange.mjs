import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign,randomUUID} from 'node:crypto';
import {verifyVenueStageHandoff} from './verify-stage-package.mjs';
import {makeVenueReturnSnapshot,makePendingEquipmentReturnSnapshot,signVenueReturnSnapshot,encryptVenueReturn,openVenueReturn,FULL_RETURN_COVERAGE_TABLES} from './venue-return-package.mjs';
import {verifyPendingEquipmentBaseline,preparePendingEquipmentReturn,verifyPendingEquipmentReturn} from './pending-equipment-interchange.mjs';
const date=new Date('2026-12-23T12:00:00Z'),time=date.getTime(),pass='Only.Artificial_123456!';
const keys=()=>{const {publicKey,privateKey}=generateKeyPairSync('ed25519');return {pub:publicKey.export({format:'pem',type:'spki'}),priv:privateKey.export({format:'pem',type:'pkcs8'}),fingerprint:createHash('sha256').update(publicKey.export({type:'spki',format:'der'})).digest('hex')}};
const center=keys(),venue=keys(),id=randomUUID,stageId=id(),person=id(),car=id(),reg=id(),ver=id(),config=id(),unrelated=id(),otherCar=id();
const seal=snapshot=>{const bytes=Buffer.from(JSON.stringify(snapshot));return {snapshot,integrity:{algorithm:'Ed25519',sha256:createHash('sha256').update(bytes).digest('hex'),publicKeyFingerprint:center.fingerprint,signature:sign(null,bytes,center.priv).toString('base64url')}}};
const marker=()=>({configurationPending:true,entryEquipmentNotProvided:true});
const cfg=(carId=car)=>({id:config,carId,name:'Моя система',isActive:true,currentVersion:1,createdAt:date.toISOString(),updatedAt:date.toISOString(),versions:[{id:ver,configurationId:config,version:1,createdAt:date.toISOString(),vibrationIsolation:null,additionalDescription:null,amplifiers:[],audioComponents:[],headUnits:[],batteries:[],generators:[]}]});
const row=()=>({id:reg,stageId,participantId:person,carId:car,configurationVersionId:null,configurationSnapshot:marker(),participantNumber:5,source:'ON_SITE',status:'ACTIVE',registeredAt:date.toISOString(),participant:{id:person,firstName:'Тест',lastName:'Тест'},car:{id:car,participantId:person,brand:'Fixture',model:'SPL',registrationNumber:'CI'},numbers:[],classes:[],results:[]});
const nextRow=()=>{const r=row();return {...r,id:id(),participantNumber:8,carId:otherCar,car:{...r.car,id:otherCar}}};
const directory=()=>[{...row().participant,isPublic:true,cars:[{...nextRow().car,isPublic:true,isActive:true}]}];
const baseline=()=>({format:2,purpose:'USD_VENUE_STAGE_READONLY',stageId,generatedAt:date.toISOString(),expiresAt:new Date(time+3600000).toISOString(),stage:{id:stageId,name:'CI',status:'PUBLISHED',stageClasses:[]},registrations:[row()],participantDirectory:directory(),configurations:[]});
const options={stageId,now:time,trustedFingerprint:venue.fingerprint};
const verifyBase=s=>{const b=seal(s);return verifyPendingEquipmentBaseline(b,center.pub,{stageId,baselineSha256:b.integrity.sha256,now:time})};
const event=(before,after)=>({sequence:1,previousHash:'0'.repeat(64),hash:'1'.repeat(64),payload:{sequence:1,stageId,table:'Registration',recordId:(after??before).id,operation:before===null?'INSERT':after===null?'DELETE':'UPDATE',before,after,recordedAt:date.toISOString()}});
const returnOf=(base,events)=>preparePendingEquipmentReturn(base,{stageId,baselineSha256:base.sha256,events,generatedAt:date.toISOString(),journalCoverage:{fromSequence:0,tables:FULL_RETURN_COVERAGE_TABLES}});
const envelope=s=>encryptVenueReturn(signVenueReturnSnapshot(s,venue.priv),pass);
test('paired real signatures: registration travels as pending, not a fictional garage row',()=>{
 const first=baseline(),signed=seal(first),base=verifyPendingEquipmentBaseline(signed,center.pub,{...options,baselineSha256:signed.integrity.sha256}),added=nextRow();
 assert.equal(base.stageId,stageId);assert.equal(base.awaitingDocumentation,1);
 const result=returnOf(base,[event(null,added)]);assert.equal(result.format,3);
 const output=verifyPendingEquipmentReturn(base,envelope(result),pass,venue.pub,options);
 assert.deepEqual(output.events[0].payload.after,added);
 assert.equal(output.events.filter(e=>e.payload.table.startsWith('CarConfiguration')).length,0);
 assert.throws(()=>verifyVenueStageHandoff(signed,center.pub,time));
 assert.throws(()=>openVenueReturn(envelope(result),pass,venue.pub,{...options,baselineSha256:base.sha256}));
});
test('existing ordinary legacy envelopes continue to open; pairs never downgrade or upgrade implicitly',()=>{
 const original=baseline();original.format=1;original.registrations=[];const signed=seal(original);
 assert.equal(verifyVenueStageHandoff(signed,center.pub,time).stageId,stageId);
 assert.throws(()=>verifyPendingEquipmentBaseline(signed,center.pub,options));
 const base=verifyBase(baseline());
 const old=makeVenueReturnSnapshot({stageId,baselineSha256:base.sha256,events:[],generatedAt:date.toISOString(),journalCoverage:{fromSequence:0,tables:FULL_RETURN_COVERAGE_TABLES}});
 assert.equal(old.format,2);const env=envelope(old);
 assert.equal(openVenueReturn(env,pass,venue.pub,{...options,baselineSha256:base.sha256}).format,2);
 assert.throws(()=>verifyPendingEquipmentReturn(base,env,pass,venue.pub,options));
});
test('stage, original snapshot and venue public key remain pinned across the full return',()=>{
 const snap=baseline(),base=verifyBase(snap),env=envelope(returnOf(base,[]));
 assert.throws(()=>verifyPendingEquipmentBaseline(seal(snap),center.pub,{...options,stageId:unrelated}));
 assert.throws(()=>verifyPendingEquipmentReturn(base,env,pass,venue.pub,{...options,stageId:unrelated}));
 assert.throws(()=>verifyPendingEquipmentReturn(base,env,pass,center.pub,{...options,trustedFingerprint:center.fingerprint}));
 const other=verifyBase({...snap,stage:{...snap.stage,name:'другая исходная ведомость'}});
 assert.throws(()=>verifyPendingEquipmentReturn(other,env,pass,venue.pub,options));
 assert.throws(()=>returnOf({...base},[]));
 assert.throws(()=>verifyPendingEquipmentBaseline(seal(snap),center.pub,{...options,baselineSha256:'0'.repeat(64)}));
});
test('absent FK is explicit on-site only, with full directory; selected real partial equipment stays selected',()=>{
 for(const patch of [{source:'ONLINE'},{configurationSnapshot:{}},{configurationSnapshot:{...marker(),foo:'x'}},{configurationVersionId:undefined}]){
  const s=baseline();Object.assign(s.registrations[0],patch);assert.throws(()=>verifyBase(s));
 }
 const s=baseline();delete s.configurations;assert.throws(()=>verifyBase(s));
 const selected=baseline();selected.configurations=[cfg()];Object.assign(selected.registrations[0],{configurationVersionId:ver,configurationSnapshot:{configurationPending:true,deferredEquipmentZones:['FRONT']}});
 assert.equal(verifyBase(selected).awaitingDocumentation,0);
});
test('later documentation is accepted only for its actual car/registration, unchanged from central baseline',()=>{
 const doc={versionId:ver,configurationId:config,version:1,documentedAt:date.toISOString()},s=baseline(),r=s.registrations[0];
 s.configurations=[cfg()];r.configurationSnapshot.postStageCompletion=doc;const base=verifyBase(s);
 assert.equal(base.awaitingDocumentation,0);assert.equal(base.documentedLater,1);
 const copy=structuredClone(r),updated={...copy,participantNumber:6};
 assert.equal(verifyPendingEquipmentReturn(base,envelope(returnOf(base,[event(copy,updated)])),pass,venue.pub,options).format,3);
 const counterfeit=structuredClone(updated);counterfeit.configurationSnapshot.postStageCompletion.version=9;
 assert.throws(()=>returnOf(base,[event(copy,counterfeit)]));
 const differentCar=structuredClone(updated);differentCar.carId=id();assert.throws(()=>returnOf(base,[event(copy,differentCar)]));
 const rebased=structuredClone(s);rebased.registrations[0].configurationSnapshot.postStageCompletion.versionId=unrelated;assert.throws(()=>verifyBase(rebased));
 const extra={...nextRow(),configurationSnapshot:structuredClone(r.configurationSnapshot)};assert.throws(()=>returnOf(base,[event(null,extra)]));
});
test('both before and after registration evidence is checked, including incoming signed rows',()=>{
 const base=verifyBase(baseline());
 for(const corrupt of [{...row(),source:'ONLINE'},{...row(),stageId:unrelated},{...row(),configurationVersionId:undefined}]){
  assert.throws(()=>returnOf(base,[event(corrupt,null)]));assert.throws(()=>returnOf(base,[event(null,corrupt)]));
 }
 const legitimate=returnOf(base,[event(null,nextRow())]);legitimate.events[0].payload.after.configurationSnapshot={configurationPending:false};
 assert.throws(()=>verifyPendingEquipmentReturn(base,envelope(legitimate),pass,venue.pub,options));
});

test('new LAN versions must belong to the registration car, including versions inserted earlier in the journal',()=>{
 const base=verifyBase(baseline()),article={...nextRow(),configurationVersionId:ver,configurationSnapshot:{deferredEquipmentZones:['FRONT']}};
 assert.throws(()=>returnOf(base,[event(null,article)]));
 function item(sequence,table,after){const e=event(null,after);e.sequence=e.payload.sequence=sequence;e.previousHash=(sequence-1).toString().padStart(64,'0');
 e.hash=sequence.toString().padStart(64,'0');e.payload.table=table;return e}
 const events=[item(1,'CarConfiguration',{id:config,carId:otherCar}),item(2,'CarConfigurationVersion',{id:ver,configurationId:config,version:1}),item(3,'Registration',article)];
 assert.equal(returnOf(base,events).eventCount,3);
 events[0].payload.after.carId=unrelated;assert.throws(()=>returnOf(base,events));
});
test('a late update cannot replace day-of-entry equipment after a new pending registration',()=>{
 const base=verifyBase(baseline()),entry=nextRow(),first=event(null,entry);
 const next=event(entry,{...entry,configurationVersionId:ver});next.sequence=next.payload.sequence=2;next.previousHash=first.hash;next.hash='2'.repeat(64);
 assert.throws(()=>returnOf(base,[first,next]));
});

test('operator can check two real files using stdin: reports counts, no names or database writes',async t=>{
 const {mkdtemp,writeFile,rm}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
 const {spawn}=await import('node:child_process'),{fileURLToPath}=await import('node:url');
 const dir=await mkdtemp(join(tmpdir(),'usd-equipment-readonly-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const clock=Date.now(),s=baseline();s.generatedAt=new Date(clock-5000).toISOString();s.expiresAt=new Date(clock+3600000).toISOString();
 const b=seal(s),handle=verifyPendingEquipmentBaseline(b,center.pub,{stageId,now:clock,baselineSha256:b.integrity.sha256});
 const signedReturn=preparePendingEquipmentReturn(handle,{stageId,baselineSha256:handle.sha256,events:[],generatedAt:s.generatedAt,journalCoverage:{fromSequence:0,tables:FULL_RETURN_COVERAGE_TABLES}});
 const files=['stage.json','central.pem','returned.json','venue.pem'].map(f=>join(dir,f));
 await Promise.all([JSON.stringify(b),center.pub,JSON.stringify(envelope(signedReturn)),venue.pub].map((c,i)=>writeFile(files[i],c,{mode:0o600})));
 const cli=fileURLToPath(new URL('./pending-equipment-interchange.mjs',import.meta.url));
 function run(pin){return new Promise((resolve,reject)=>{const c=spawn(process.execPath,[cli,...files,stageId,pin,venue.fingerprint],{stdio:['pipe','pipe','pipe']});
 let stdout='',stderr='';c.stdout.on('data',d=>stdout+=d);c.stderr.on('data',d=>stderr+=d);
 c.on('error',reject);c.on('close',code=>resolve({code,stdout,stderr}));c.stdin.end(pass+'\n')})}
 const ok=await run(handle.sha256);assert.equal(ok.code,0,ok.stderr);assert.deepEqual(JSON.parse(ok.stdout),{mode:'READ_ONLY_NOT_APPLIED',stageId,baselineSha256:handle.sha256,baselineFormat:2,returnFormat:3,activeRegistrations:1,awaitingDocumentation:1,documentedLater:0,eventCount:0});
 assert.deepEqual((await run('f'.repeat(64))).stdout,'');
});

test('cancelled historical entries are validated but never counted as active awaiting equipment',()=>{
 const s=baseline();s.registrations.push({...nextRow(),status:'CANCELLED',participantNumber:-1});
 const base=verifyBase(s);
 assert.equal(base.registrations,1);assert.equal(base.awaitingDocumentation,1);assert.equal(base.documentedLater,0);
 const cancelled=s.registrations[1];assert.throws(()=>returnOf(base,[event(cancelled,{...cancelled,carId:unrelated})]));
 s.configurations=[cfg(otherCar)];cancelled.configurationSnapshot={...marker(),postStageCompletion:{configurationId:config,versionId:ver,version:1}};
 // A cancelled entry's later evidence is still checked but not in the active counters.
 assert.equal(verifyBase(s).documentedLater,0);
 cancelled.configurationSnapshot.postStageCompletion.version=9;assert.throws(()=>verifyBase(s));
});

test('unrepresentable equipment never enters legacy return envelopes',()=>{
 const base=verifyBase(baseline());
 for(const e of [event(null,row()),event(row(),null)])for(const journalCoverage of [undefined,{fromSequence:0,tables:FULL_RETURN_COVERAGE_TABLES}]){
  assert.throws(()=>makeVenueReturnSnapshot({stageId,baselineSha256:base.sha256,events:[e],generatedAt:date.toISOString(),journalCoverage}),/не поддерживает/);
 }
});
test('a later change of owner or removed version is not treated as original evidence',()=>{
 const s=baseline();s.configurations=[cfg()];const base=verifyBase(s);
 for(const [table,before,after] of [
  ['CarConfiguration',{id:config,carId:car},{id:config,carId:unrelated}],
  ['CarConfigurationVersion',{id:ver,configurationId:config,version:1},null],
  ['CarConfigurationVersion',{id:ver,configurationId:config,version:1},{id:ver,configurationId:config,version:9}],
 ]){
  const e=event(before,after);e.payload.table=table;assert.throws(()=>returnOf(base,[e]));
 }
});

test('historical sparse baseline remains readable only through its original reader',()=>{
 const s=baseline();s.format=1;delete s.configurations;delete s.registrations[0].configurationVersionId;
 s.registrations[0].configurationSnapshot={};
 assert.equal(verifyVenueStageHandoff(seal(s),center.pub,time).registrations,1);
 s.registrations[0].configurationVersionId=null;assert.throws(()=>verifyVenueStageHandoff(seal(s),center.pub,time));
});
test('removing a registration cannot free its identity for a different participant',()=>{
 const base=verifyBase(baseline()),first=event(row(),null),second=event(null,{...row(),participantId:unrelated});
 second.sequence=second.payload.sequence=2;second.previousHash=first.hash;second.hash='2'.repeat(64);
 assert.throws(()=>returnOf(base,[first,second]));
});


const sequence=(...events)=>events.map((e,i)=>({
 ...e,sequence:i+1,previousHash:i.toString(16).padStart(64,'0'),hash:(i+1).toString(16).padStart(64,'0'),
 payload:{...e.payload,sequence:i+1},
}));
const archived=(r)=>({...r,status:'CANCELLED',participantNumber:-1});
const selected=(r,v)=>({...r,configurationVersionId:v,configurationSnapshot:{configurationPending:false}});
const tableEvent=(table,before,after)=>{const e=event(before,after);e.payload.table=table;return e};
test('reactivation retains one ID across cancellation and restart, supports null to selected, A to B and B to pending',()=>{
 const s=baseline(),versionA=ver,versionB=id();s.configurations=[cfg()];
 s.configurations[0].versions.push({...s.configurations[0].versions[0],id:versionB,version:2});
 s.configurations[0].currentVersion=2;
 const base=verifyBase(s),r=row(),a=selected(r,versionA),b=selected(r,versionB);
 const changes=sequence(event(r,archived(r)),event(archived(r),a),event(a,archived(a)),event(archived(a),b),event(b,archived(b)),event(archived(b),r));
 const report=returnOf(base,changes),file=envelope(report);
 for(let retry=0;retry<2;retry++){
  const result=verifyPendingEquipmentReturn(base,file,pass,venue.pub,options);
  assert.equal(result.eventCount,6);assert.deepEqual(result.events.map(e=>e.payload.recordId),Array(6).fill(reg));
  assert.deepEqual(result.events.at(-1).payload.after,r);
 }
});
test('reactivation cannot be inferred from a fabricated cancellation, stale before image, or relabelled owner',()=>{
 const s=baseline();s.configurations=[cfg()];const base=verifyBase(s),active=row(),cancel=archived(active),a=selected(active,ver);
 for(const events of [
  [event(cancel,a)], [event(active,a)], [event(active,{...a,status:'CANCELLED',participantNumber:-1})],
  [event(active,cancel),event(cancel,a),event(cancel,a)],
  [event(active,cancel),event({...cancel,participantNumber:-3},a)],
  [event(active,cancel),event(cancel,{...a,source:'PRE_REGISTRATION'})],
  [event(active,cancel),event(cancel,{...a,participantId:unrelated})],
  [event(active,cancel),event(cancel,{...a,carId:otherCar})],
  [event(active,cancel),event(cancel,{...a,participantNumber:0})],
  [event(active,{...cancel,participantNumber:1})],
 ])assert.throws(()=>returnOf(base,sequence(...events)));
});
test('active or archived entry never loses central retrospective documentation when the slot is reused',()=>{
 const s=baseline();s.configurations=[cfg()];const r=s.registrations[0]=archived(row());
 r.configurationSnapshot.postStageCompletion={configurationId:config,versionId:ver,version:1};
 assert.throws(()=>returnOf(verifyBase(s),[event(r,selected(row(),ver))]));
});
test('second car and same-owner version cannot be substituted; a car-stage slot and its registration ID are unique',()=>{
 const s=baseline();s.configurations=[cfg(otherCar)];const b=verifyBase(s),r=row(),c=archived(r);
 for(const events of [
  [event(null,{...r,id:id()})], [event(r,c),event(null,{...r,id:id()})],
  [event(r,c),event(c,selected(r,ver))], [event(null,{...nextRow(),participantId:unrelated})],
  [event(null,{...nextRow(),carId:unrelated})],
 ])assert.throws(()=>returnOf(b,sequence(...events)));
 assert.throws(()=>verifyBase({...s,registrations:[r,{...c,id:id()}]}));
});
test('new walk-in owner and car must precede registration; retry/duplicate and owner reassignment are not new entrants',()=>{
 const base=verifyBase(baseline()),personB=id(),carB=id(),r={...nextRow(),carId:carB,participantId:personB};
 const pt=tableEvent('Participant',null,{id:personB}),c=tableEvent('Car',null,{id:carB,participantId:personB}),reg=event(null,r);
 const events=sequence(pt,c,reg);
 assert.equal(verifyPendingEquipmentReturn(base,envelope(returnOf(base,events)),pass,venue.pub,options).eventCount,3);
 for(const rows of [[c,pt,reg],[pt,reg,c],[pt,c,c,reg],[pt,c,reg,reg],[pt,c,reg,tableEvent('Car',c.payload.after,{...c.payload.after,participantId:person})]])
  assert.throws(()=>returnOf(base,sequence(...rows)));
});

test('new equipment cannot reuse a technical placeholder, point its snapshot elsewhere, or occupy another number',()=>{
 const s=baseline(),r=s.registrations[0]=archived(row());s.configurations=[cfg()];
 const attempt=(src,next)=>()=>returnOf(verifyBase(src),[event(r,next)]);
 for(const desc of ['USD_ON_SITE_DRAFT_PENDING','Только локальный FK. Источник оборудования: Registration.configurationSnapshot.']){
  s.configurations[0].versions[0].additionalDescription=desc;
  assert.throws(attempt(s,selected(row(),ver)));
 }
 s.configurations[0].versions[0].additionalDescription=null;
 assert.throws(attempt(s,{...selected(row(),ver),configurationSnapshot:{configurationId:id(),version:1}}));
 assert.throws(()=>returnOf(verifyBase(baseline()),[event(null,{...nextRow(),participantNumber:5})]));
 assert.throws(()=>returnOf(verifyBase(s),[event(r,null)]));
});


// Build a normally shaped, signed baseline with real child identity relations.
const childFixture=(withResult=false)=>{
 const s=baseline(),r=s.registrations[0],classId=id(),numberId=id(),regClassId=id(),inspectionId=id(),classInspectionId=id();
 s.configurations=[cfg()];s.stage.stageClasses=[{id:id(),stageId,classId}];
 const number={id:numberId,number:r.participantNumber,isPrimary:true};
 const cl={id:regClassId,classId,numberId,inspection:{id:classInspectionId,status:'PASSED'}};
 const inspection={id:inspectionId,status:'PASSED'};
 r.numbers=[number];r.classes=[cl];r.inspection=inspection;
 const result={id:id(),registrationClassId:regClassId,value:100,unit:'DB',place:1,isBest:true,verificationStatus:'VERIFIED'};
 if(withResult)r.results=[result];
 const removed=[
  tableEvent('RegistrationClassInspection',{id:classInspectionId,registrationClassId:regClassId},null),
  tableEvent('RegistrationClass',{id:regClassId,registrationId:r.id,classId,numberId},null),
  tableEvent('Inspection',{...inspection,registrationId:r.id},null),
  tableEvent('RegistrationNumber',{...number,registrationId:r.id,stageId},null),
 ];
 return {s,r,result,removed};
};
const inspectSigned=(base,events)=>{
 const snapshot=makePendingEquipmentReturnSnapshot({stageId,baselineSha256:base.sha256,
  events:sequence(...events),generatedAt:date.toISOString(),journalCoverage:{fromSequence:0,tables:FULL_RETURN_COVERAGE_TABLES}});
 return verifyPendingEquipmentReturn(base,envelope(snapshot),pass,venue.pub,options);
};
test('signed status pair cannot cancel a scored or completed registration and replace equipment',()=>{
 for(const scored of [false,true]){
  const {s,r,result,removed}=childFixture(scored);
  if(!scored)s.stage.status='COMPLETED';
  const base=verifyBase(s),c=archived(r),next=selected(r,ver);
  assert.throws(()=>inspectSigned(base,[event(r,c),event(c,next)]));
  const resultDeletion=scored?[tableEvent('Result',{...result,registrationId:r.id},null)]:[];
  assert.throws(()=>inspectSigned(base,[...resultDeletion,...removed,event(r,c),event(c,next)]));
 }
});
test('retained-ID cancellation must remove every direct dependent before archiving; valid cleanup/reactivation passes twice',()=>{
 const {s,r,removed}=childFixture(),base=verifyBase(s),c=archived(r),next=selected(r,ver);
 for(let skip=0;skip<removed.length;skip++)
  assert.throws(()=>inspectSigned(base,[...removed.filter((_,i)=>i!==skip),event(r,c),event(c,next)]));
 const changes=[...removed,event(r,c),event(c,next)];
 for(let retry=0;retry<2;retry++)assert.equal(inspectSigned(base,changes).eventCount,6);
 assert.throws(()=>inspectSigned(base,[...removed,event(r,c),tableEvent('RegistrationNumber',null,{id:id(),registrationId:r.id,stageId,number:8,isPrimary:true}),event(c,next)]));
});
test('a result added by the journal and a completed stage event also block equipment-changing reactivation',()=>{
 const {s,r,result,removed}=childFixture(),base=verifyBase(s),c=archived(r),next=selected(r,ver);
 const scoring=tableEvent('Result',null,{...result,registrationId:r.id});
 assert.throws(()=>inspectSigned(base,[scoring,tableEvent('Result',scoring.payload.after,null),...removed,event(r,c),event(c,next)]));
 const complete=tableEvent('Stage',{id:stageId,status:'PUBLISHED'},{id:stageId,status:'COMPLETED'});
 assert.throws(()=>inspectSigned(base,[complete,...removed,event(r,c),event(c,next)]));
 const forgedReopen=tableEvent('Stage',{id:stageId,status:'COMPLETED'},{id:stageId,status:'PUBLISHED'});
 assert.throws(()=>inspectSigned(base,[forgedReopen,...removed,event(r,c),event(c,next)]));
});


test('signed pair honours additional sticker reservations and refuses a class linked to another registration',()=>{
 const {s,r,removed}=childFixture(),extra={id:id(),number:8,isPrimary:false};
 r.numbers.push(extra);
 const base=verifyBase(s),second=nextRow();
 assert.throws(()=>inspectSigned(base,[event(null,second)]));
 const freed=tableEvent('RegistrationNumber',{...extra,registrationId:r.id,stageId},null);
 const changes=[...removed,freed,event(r,archived(r)),event(null,second)];
 assert.equal(inspectSigned(base,changes).eventCount,7);
 const other={...second,participantNumber:10};
 const crossClass=tableEvent('RegistrationClass',null,{id:id(),registrationId:other.id,classId:s.stage.stageClasses[0].classId,numberId:extra.id});
 assert.throws(()=>inspectSigned(base,[event(null,other),crossClass]));
 const occupied=tableEvent('RegistrationNumber',null,{id:id(),registrationId:other.id,stageId,number:8,isPrimary:false});
 assert.throws(()=>inspectSigned(base,[event(null,other),occupied]));
});
