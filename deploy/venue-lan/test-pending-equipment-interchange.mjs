import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign,randomUUID} from 'node:crypto';
import {verifyVenueStageHandoff} from './verify-stage-package.mjs';
import {makeVenueReturnSnapshot,signVenueReturnSnapshot,encryptVenueReturn,openVenueReturn,FULL_RETURN_COVERAGE_TABLES} from './venue-return-package.mjs';
import {verifyPendingEquipmentBaseline,preparePendingEquipmentReturn,verifyPendingEquipmentReturn} from './pending-equipment-interchange.mjs';
const date=new Date('2026-12-23T12:00:00Z'),time=date.getTime(),pass='Only.Artificial_123456!';
const keys=()=>{const {publicKey,privateKey}=generateKeyPairSync('ed25519');return {pub:publicKey.export({format:'pem',type:'spki'}),priv:privateKey.export({format:'pem',type:'pkcs8'}),fingerprint:createHash('sha256').update(publicKey.export({type:'spki',format:'der'})).digest('hex')}};
const center=keys(),venue=keys(),id=randomUUID,stageId=id(),person=id(),car=id(),reg=id(),ver=id(),config=id(),unrelated=id();
const seal=snapshot=>{const bytes=Buffer.from(JSON.stringify(snapshot));return {snapshot,integrity:{algorithm:'Ed25519',sha256:createHash('sha256').update(bytes).digest('hex'),publicKeyFingerprint:center.fingerprint,signature:sign(null,bytes,center.priv).toString('base64url')}}};
const marker=()=>({configurationPending:true,entryEquipmentNotProvided:true});
const cfg=(carId=car)=>({id:config,carId,name:'Моя система',isActive:true,currentVersion:1,createdAt:date.toISOString(),updatedAt:date.toISOString(),versions:[{id:ver,configurationId:config,version:1,createdAt:date.toISOString(),vibrationIsolation:null,additionalDescription:null,amplifiers:[],audioComponents:[],headUnits:[],batteries:[],generators:[]}]});
const row=()=>({id:reg,stageId,participantId:person,carId:car,configurationVersionId:null,configurationSnapshot:marker(),participantNumber:5,source:'ON_SITE',status:'ACTIVE',registeredAt:date.toISOString(),participant:{id:person,firstName:'Тест',lastName:'Тест'},car:{id:car,participantId:person,brand:'Fixture',model:'SPL',registrationNumber:'CI'},numbers:[],classes:[],results:[]});
const baseline=()=>({format:2,purpose:'USD_VENUE_STAGE_READONLY',stageId,generatedAt:date.toISOString(),expiresAt:new Date(time+3600000).toISOString(),stage:{id:stageId,name:'CI',stageClasses:[]},registrations:[row()],configurations:[]});
const options={stageId,now:time,trustedFingerprint:venue.fingerprint};
const verifyBase=s=>{const b=seal(s);return verifyPendingEquipmentBaseline(b,center.pub,{stageId,baselineSha256:b.integrity.sha256,now:time})};
const event=(before,after)=>({sequence:1,previousHash:'0'.repeat(64),hash:'1'.repeat(64),payload:{sequence:1,stageId,table:'Registration',recordId:(after??before).id,operation:before===null?'INSERT':after===null?'DELETE':'UPDATE',before,after,recordedAt:date.toISOString()}});
const returnOf=(base,events)=>preparePendingEquipmentReturn(base,{stageId,baselineSha256:base.sha256,events,generatedAt:date.toISOString(),journalCoverage:{fromSequence:0,tables:FULL_RETURN_COVERAGE_TABLES}});
const envelope=s=>encryptVenueReturn(signVenueReturnSnapshot(s,venue.priv),pass);
test('paired real signatures: registration travels as pending, not a fictional garage row',()=>{
 const first=baseline(),signed=seal(first),base=verifyPendingEquipmentBaseline(signed,center.pub,{...options,baselineSha256:signed.integrity.sha256}),added={...row(),id:id()};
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
 const extra=structuredClone(r);extra.id=id();assert.throws(()=>returnOf(base,[event(null,extra)]));
});
test('both before and after registration evidence is checked, including incoming signed rows',()=>{
 const base=verifyBase(baseline());
 for(const corrupt of [{...row(),source:'ONLINE'},{...row(),stageId:unrelated},{...row(),configurationVersionId:undefined}]){
  assert.throws(()=>returnOf(base,[event(corrupt,null)]));assert.throws(()=>returnOf(base,[event(null,corrupt)]));
 }
 const legitimate=returnOf(base,[event(null,{...row(),id:id()})]);legitimate.events[0].payload.after.configurationSnapshot={configurationPending:false};
 assert.throws(()=>verifyPendingEquipmentReturn(base,envelope(legitimate),pass,venue.pub,options));
});

test('new LAN versions must belong to the registration car, including versions inserted earlier in the journal',()=>{
 const base=verifyBase(baseline()),article={...row(),id:id(),configurationVersionId:ver,configurationSnapshot:{deferredEquipmentZones:['FRONT']}};
 assert.throws(()=>returnOf(base,[event(null,article)]));
 function item(sequence,table,after){const e=event(null,after);e.sequence=e.payload.sequence=sequence;e.previousHash=(sequence-1).toString().padStart(64,'0');
 e.hash=sequence.toString().padStart(64,'0');e.payload.table=table;return e}
 const events=[item(1,'CarConfiguration',{id:config,carId:car}),item(2,'CarConfigurationVersion',{id:ver,configurationId:config,version:1}),item(3,'Registration',article)];
 assert.equal(returnOf(base,events).eventCount,3);
 events[0].payload.after.carId=unrelated;assert.throws(()=>returnOf(base,events));
});
test('a late update cannot replace day-of-entry equipment after a new pending registration',()=>{
 const base=verifyBase(baseline()),entry={...row(),id:id()},first=event(null,entry);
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
 const s=baseline();s.registrations.push({...row(),id:id(),status:'CANCELLED',participantNumber:-1});
 const base=verifyBase(s);
 assert.equal(base.registrations,1);assert.equal(base.awaitingDocumentation,1);assert.equal(base.documentedLater,0);
 const cancelled=s.registrations[1];assert.throws(()=>returnOf(base,[event(cancelled,{...cancelled,carId:unrelated})]));
 s.configurations=[cfg()];cancelled.configurationSnapshot={...marker(),postStageCompletion:{configurationId:config,versionId:ver,version:1}};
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
