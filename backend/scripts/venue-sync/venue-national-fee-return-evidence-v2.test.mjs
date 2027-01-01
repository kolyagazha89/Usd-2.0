import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {encodeVenueFeeManifestV2} from './venue-fee-manifest-v2.mjs';
import {signVenueFeeManifestV2} from './venue-fee-signature-v2.mjs';
import {checkVenueNationalFeeReturnEvidenceV2} from './venue-national-fee-return-evidence-v2.mjs';

const central=generateKeyPairSync('ed25519'),device=generateKeyPairSync('ed25519'),wrong=generateKeyPairSync('ed25519');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const fingerprint=key=>sha(key.export({type:'spki',format:'der'}));
const centralPin={publicKey:central.publicKey,fingerprint:fingerprint(central.publicKey)},devicePin={publicKey:device.publicKey,fingerprint:fingerprint(device.publicKey)};
const h=c=>c.repeat(64),id=n=>`20000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const ISSUED='2027-01-02T18:00:00.000Z',OP_END='2027-01-04T00:00:00.000Z',RETURN_END='2027-01-20T00:00:00.000Z';
const BEFORE='2027-01-01T00:00:00.000Z',OCCURRED='2027-01-02T21:15:00.000Z',RECORDED='2027-01-02T21:16:00.000Z';
const SCOPE=['authorityId','epoch','stageId','seasonId','seriesCode','hostCountryCode','currencyCode','currencyExponent'];
const pick=(v,k)=>Object.fromEntries(k.map(x=>[x,v[x]]));
const scope=m=>pick(m,SCOPE);
const artifactScope=m=>({...scope(m),packageId:m.packageId});
function json(v){if(v===null||typeof v!=='object')return JSON.stringify(v);if(Array.isArray(v))return '['+v.map(json).join(',')+']';return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+json(v[k])).join(',')+'}';}
const bytes=v=>Buffer.from(json(v),'utf8');
const hash=v=>sha(Buffer.from(JSON.stringify(v),'utf8'));
const POLICY=hash(['usd-country-partner-admin-assignment',1,'PARTNER','EXACT_ACTIVE_EXPLICIT_NATIONAL_COUNTRY','NO_GLOBAL_ADMIN_OR_CUSTOM_ROLE','SEPARATE_OPERATION_POLICY','NO_INTERNATIONAL_OR_LEGACY_RU_FALLBACK']);
const signatureDomain=Buffer.from('USD\0USD_VENUE_RETURN_FEE_V2_COMMITMENT\0schema=3\0envelope=1\0Ed25519\0','ascii');
function manifest(){
 const m={protocolId:'USD_VENUE_STAGE_FEE_V2',schemaVersion:2,authorityId:id(1),epoch:2,packageId:id(2),stageId:id(3),seasonId:id(4),seriesCode:'USD_BY',hostCountryCode:'BY',currencyCode:'BYN',currencyExponent:2,centralSignerKeyId:centralPin.fingerprint,deviceSigningKeyFingerprint:devicePin.fingerprint,deviceEncryptionKeyFingerprint:h('c'),issuedAt:ISSUED,operationNotAfter:OP_END,returnNotAfter:RETURN_END,schedule:{calendarDate:'2027-01-03',localTime:'00:30',timeZone:'Europe/Minsk',startsAt:'2027-01-02T21:30:00.000Z'},sportRosterDigest:h('d'),feeBaselineDigest:h('e'),tariff:{versionId:id(5),revision:1,source:'STAGE',stageId:id(3),hostCountryCode:'BY',currencyCode:'BYN',currencyExponent:2,enabled:true,baseMinor:'100000',additionalClassMinor:'20000',digest:h('f')},admissionRulesVersion:'2027.1',capability:{operations:['COLLECT'],actorGrantDigest:h('1')},capabilityDigest:h('2'),previousAckHash:h('3'),compatibleKit:{minimum:'2.0.0',maximum:'2.2.0',apiContractVersion:2}};
 return m;
}
const catalog=()=>Array.from({length:7},(_,i)=>({classId:id(40+i),isBassRace:i>=5}));
const classes=(...n)=>n.map(id).sort();
function quote(m,t,carId,classIds){
 const base=Number(t.baseMinor),add=Number(t.additionalClassMinor),total=Number(BigInt(t.baseMinor)+BigInt(t.additionalClassMinor)*BigInt(classIds.length-1));
 return {totalMinor:String(total),quoteDigest:hash(['usd.entry-fee-quote',1,m.stageId,m.seasonId,carId,m.seriesCode,m.hostCountryCode,m.currencyCode,m.currencyExponent,classIds,t.source,t.versionId,t.revision,base,add,total])};
}
function cycle(m,n=10,classIds=classes(40,41,42,43,44,45,46),paid=false){
 const subject={registrationId:id(n),carId:id(n+1),cycleId:id(n+2)},assessmentId=id(n+3),tariff=structuredClone(m.tariff);
 const a={assessmentId,revision:1,classIds,...quote(m,tariff,subject.carId,classIds),createdAt:BEFORE};
 return {subject,cycleNumber:1,registrationStatus:'ACTIVE',cycleStatus:'ACTIVE',createdAt:BEFORE,tariff,currentAssessmentId:assessmentId,currentRevision:1,classIds,assessments:[a],collections:paid?[{kind:'COLLECTION',operationId:id(300+n),assessmentId,assessmentRevision:1,amountMinor:a.totalMinor,tender:'BANK_TRANSFER',evidenceRef:'historical-'+n,occurredAt:BEFORE,recordedAt:BEFORE}]:[]};
}
function baseline(m){return {protocolId:'USD_VENUE_FEE_BASELINE_V2',schemaVersion:2,scope:scope(m),catalog:catalog(),cycles:[cycle(m),cycle(m,20,classes(40,45),true)]};}
function stageEvidence(){return {seriesKind:'NATIONAL',stageKind:'REGULAR',stageStatus:'PUBLISHED',seasonStatus:'ACTIVE',seasonActive:true,stageDeleted:false,officialProtocolReceiptDigest:null,revision:BEFORE,publicationOperationId:id(200),registrationOperationId:id(201),registrationAction:'OPEN',openOperationId:id(201),openRequestDigest:h('4')};}
function postgresWitnessHash(w){
 // Independent intended PG text oracle; tested against actual native
 // usd_country_national_admission_receipt_digest below when enabled.
 return sha(Buffer.from(JSON.stringify(['usd-national-admission-witness',1,w.registrationId,w.stageId,w.seasonId,w.countryCode,w.seriesCode,w.openOperationId,w.openRequestDigest,w.cycleId,w.assessmentId,w.quoteDigest,w.source,w.grantOperationId,w.grantReceiptDigest,w.requestDigest,w.registrationDigest,w.releaseSha]).replaceAll(',',', '),'utf8'));
}
function witness(m,b,stage,source='PRE_REGISTRATION'){
 const w={registrationId:b.subject.registrationId,stageId:m.stageId,seasonId:m.seasonId,countryCode:m.hostCountryCode,seriesCode:m.seriesCode,openOperationId:stage.openOperationId,openRequestDigest:stage.openRequestDigest,cycleId:b.subject.cycleId,assessmentId:b.currentAssessmentId,quoteDigest:b.assessments[0].quoteDigest,source,grantOperationId:source==='ON_SITE'?id(99):null,grantReceiptDigest:source==='ON_SITE'?h('a'):null,requestDigest:h('6'),registrationDigest:h('7'),receiptDigest:'',releaseSha:'b'.repeat(40)};
 w.receiptDigest=postgresWitnessHash(w);return w;
}
function roster(m,b){
 const s=stageEvidence();
 const registrations=b.cycles.map((row,i)=>{
  const regular=row.classIds.filter(x=>!b.catalog.find(c=>c.classId===x).isBassRace),bass=row.classIds.filter(x=>b.catalog.find(c=>c.classId===x).isBassRace),primary=id(220+i*10);
  const numbers=[{numberId:primary,number:100+i*10,isPrimary:true}],classNumbers=regular.map(classId=>({classId,numberId:primary}));let rest=bass;
  if(regular.length<5&&bass.length){classNumbers.push({classId:bass[0],numberId:primary});rest=bass.slice(1);}
  rest.forEach((classId,k)=>{const numberId=id(221+i*10+k);numbers.push({numberId,number:101+i*10+k,isPrimary:false});classNumbers.push({classId,numberId});});
  classNumbers.sort((a,b)=>a.classId<b.classId?-1:1);
  return {subject:structuredClone(row.subject),status:'ACTIVE',participantNumber:numbers[0].number,numbers,classNumbers,admissionWitness:witness(m,row,s,i===1?'ON_SITE':'PRE_REGISTRATION'),receiptWitnesses:row.collections.map(c=>({operationId:c.operationId,receiptId:c.operationId,requestDigest:h('f')})),feeMutationCount:0,inspectionStarted:false};
 });
 return {protocolId:'USD_VENUE_NATIONAL_FEE_ROSTER_V2',schemaVersion:2,scope:artifactScope(m),feeBaselineDigest:m.feeBaselineDigest,admissionRulesVersion:m.admissionRulesVersion,stage:s,registrations};
}
function rehashGrant(g){
 g.receiptDigest=hash(['usd-country-partner-admin-receipt',1,g.operationId,g.userId,g.kind,g.generation,g.previousOperationId,g.previousReceiptDigest,[g.calendarOperationId,g.calendarReceiptDigest,g.countryCode,g.seriesCode,g.draftRevision],g.policyDigest,g.activationReleaseSha,g.requestDigest,g.revokedSessionCount,g.createdAtText]);return g;
}
function grant(m,n=99,generation=1){return rehashGrant({operationId:id(n),userId:'synthetic-partner-'+n,kind:'ACTIVE_COUNTRY_ADMIN',generation,previousOperationId:generation===1?null:id(n-10),previousReceiptDigest:generation===1?null:h('8'),calendarOperationId:id(n+10),calendarReceiptDigest:h('9'),countryCode:m.hostCountryCode,seriesCode:m.seriesCode,draftRevision:id(n+20),policyDigest:POLICY,activationReleaseSha:'b'.repeat(40),requestDigest:h('a'),revokedSessionCount:1,createdAtText:BEFORE,receiptDigest:'',operations:['COLLECT']});}
function grants(m){return {protocolId:'USD_VENUE_NATIONAL_FEE_ACTOR_GRANTS_V2',schemaVersion:2,scope:artifactScope(m),sportRosterDigest:m.sportRosterDigest,feeBaselineDigest:m.feeBaselineDigest,admissionRulesVersion:m.admissionRulesVersion,grants:[grant(m)]};}
function collect(m,row,edits={}){
 return {operationId:id(500),actorGrantId:id(99),kind:'COLLECT',scope:scope(m),subject:row.subject,expectedAssessment:{assessmentId:row.currentAssessmentId,revision:row.currentRevision},payload:{amountMinor:row.assessments.at(-1).totalMinor,tender:'CASH',evidenceRef:'cash-synthetic',confirmed:true},occurredAt:OCCURRED,recordedAt:RECORDED,dependsOnOperationId:null,...edits};
}
const commandFields=['operationId','actorGrantId','kind','scope','subject','expectedAssessment','payload','occurredAt','dependsOnOperationId'];
function frameHash(label,v){const b=bytes(v),n=Buffer.alloc(4);n.writeUInt32BE(b.length);return sha(Buffer.concat([Buffer.from(`USD\0USD_VENUE_FEE_JOURNAL_V2\0schema=2\0${label}\0SHA-256\0`,'ascii'),n,b]));}
function makeJournal(m,commands){
 const binding={...scope(m),manifestSha256:sha(encodeVenueFeeManifestV2(m)),deviceSigningKeyFingerprint:m.deviceSigningKeyFingerprint,feeBaselineDigest:m.feeBaselineDigest,capabilityDigest:m.capabilityDigest};
 let prev=frameHash('genesis',binding);const events=[];
 for(const [i,x] of commands.entries()){let e={...x,sequence:i+1,previousHash:prev,requestDigest:frameHash('command',pick(x,commandFields))};e={...e,hash:frameHash('event',e)};events.push(e);prev=e.hash;}
 return {protocolId:'USD_VENUE_FEE_JOURNAL_V2',schemaVersion:2,scope:binding,eventCount:events.length,terminalEventHash:prev,events};
}
function signCommitment(m,j,key=device.privateKey){
 const wire=bytes(j),s=j.scope;
 const value={authorityId:s.authorityId,epoch:s.epoch,stageId:s.stageId,seasonId:s.seasonId,seriesCode:s.seriesCode,deviceSigningKeyFingerprint:s.deviceSigningKeyFingerprint,manifestSha256:s.manifestSha256,feeBaselineDigest:s.feeBaselineDigest,capabilityDigest:s.capabilityDigest,contentSha256:sha(wire),terminalEventHash:j.terminalEventHash,eventCount:j.eventCount,journalByteLength:wire.length,sealed:true};
 const b=bytes(value),n=Buffer.alloc(4);n.writeUInt32BE(b.length);const sig=sign(null,Buffer.concat([signatureDomain,n,b]),key);
 return Buffer.from(JSON.stringify({algorithm:'Ed25519',commitment:b.toString('base64url'),envelopeVersion:1,purpose:'USD_VENUE_RETURN_FEE_V2_COMMITMENT',schemaVersion:3,signature:sig.toString('base64url')}),'utf8');
}
function fixture(opts={}){
 const m=manifest();opts.manifest?.(m);
 const b=baseline(m);opts.baseline?.(b,m);
 const baselineWire=opts.baselineBytes?opts.baselineBytes(b):bytes(b);m.feeBaselineDigest=sha(baselineWire);
 const r=roster(m,b);opts.roster?.(r,m,b);
 const rosterWire=opts.rosterBytes?opts.rosterBytes(r):bytes(r);m.sportRosterDigest=sha(rosterWire);
 const g=grants(m);opts.grants?.(g,m,r);
 const grantWire=opts.grantBytes?opts.grantBytes(g):bytes(g);m.capability.actorGrantDigest=sha(grantWire);
 m.capabilityDigest=sha(bytes(m.capability));opts.finalManifest?.(m);
 const commands=opts.commands?opts.commands(m,b):[collect(m,b.cycles[0])],journal=makeJournal(m,commands);
 return {m,b,r,g,journal,rosterWire,grantWire,baselineWire,journalWire:bytes(journal),manifestWire:signVenueFeeManifestV2(m,central.privateKey),commitmentWire:signCommitment(m,journal)};
}
function reduce(f,pin=centralPin,dev=devicePin){return checkVenueNationalFeeReturnEvidenceV2(f.rosterWire,f.grantWire,f.baselineWire,f.journalWire,f.manifestWire,pin,f.commitmentWire,dev);}
function denied(f,code){assert.throws(()=>reduce(f),{name:'VenueNationalFeeReturnEvidenceError',...(code?{code}:{})});}

void test('two actual signed roster and actor artifacts, existing immutable admission receipts and five ordinary plus two separate BassRace stickers; local-day cash collection candidate only',()=>{
 const f=fixture(),v=reduce(f);
 assert.equal(v.decision,'NATIONAL_FEE_RETURN_EVIDENCE_CANDIDATE_ONLY');
 assert.equal(v.registrationCount,2);assert.equal(v.validatedEventCount,1);assert.equal(v.touchedRegistrationCount,1);
 for(const key of ['requiresTrustedCentralExport','requiresNativeReconciliation','requiresCurrentAuthority','requiresActorPossession','requiresApprovedOfflineOperationPolicy','requiresTransactionalReplay'])assert.equal(v[key],true);
 for(const key of ['applyAuthorized','ackAuthorized','moneyMovementAuthorized','handbackAuthorized'])assert.equal(v[key],false);
 assert.equal(Object.isFrozen(v),true);assert.equal(v.sportRosterDigest,sha(f.rosterWire));assert.equal(v.actorGrantDigest,sha(f.grantWire));assert.equal(v.feeBaselineDigest,sha(f.baselineWire));
 for(const key of ['actorGrantId','cycles','receiptIds','roster','grants','commitment','authorized','ack','replay'])assert.equal(Object.hasOwn(v,key),false);
 assert.ok(!JSON.stringify(v).includes('synthetic-partner'));
 const transfer=fixture({commands:(m,b)=>[collect(m,b.cycles[0],{payload:{amountMinor:b.cycles[0].assessments[0].totalMinor,tender:'BANK_TRANSFER',evidenceRef:'bank-1',confirmed:true}})]});
 assert.equal(reduce(transfer).validatedEventCount,1);
 const empty=reduce(fixture({commands:()=>[]}));assert.equal(empty.registrationCount,2);assert.equal(empty.touchedRegistrationCount,0);
});
void test('input substitution or unsigned material cannot be trusted; all signed byte channels required',()=>{
 for(const key of ['rosterWire','grantWire','baselineWire','journalWire','manifestWire','commitmentWire']){const f=fixture();f[key]=Buffer.from('bad');denied(f);}
 const f=fixture();assert.throws(()=>reduce(f,{publicKey:wrong.publicKey,fingerprint:fingerprint(wrong.publicKey)},devicePin));
 assert.throws(()=>reduce(f,centralPin,{publicKey:wrong.publicKey,fingerprint:fingerprint(wrong.publicKey)}));
 const bad=fixture();bad.commitmentWire=signCommitment(bad.m,bad.journal,central.privateKey);denied(bad,'NATIONAL_RETURN_SIGNED_FEE_EVIDENCE');
});
void test('re-signed manifest with incompatible operation capability, digest, legacy RU or international scope stays held',()=>{
 denied(fixture({finalManifest:m=>m.capabilityDigest=h('b')}),'NATIONAL_RETURN_CAPABILITY_HOLD');
 denied(fixture({manifest:m=>m.capability.operations=['CLASS_CHANGE','COLLECT']}),'NATIONAL_RETURN_CAPABILITY_HOLD');
 denied(fixture({manifest:m=>{m.hostCountryCode='RU';m.tariff.hostCountryCode='RU';m.seriesCode='RU';m.currencyCode='RUB';m.tariff.currencyCode='RUB';}}),'NATIONAL_RETURN_CAPABILITY_HOLD');
 denied(fixture({manifest:m=>m.seriesCode='INT'}),'NATIONAL_RETURN_CAPABILITY_HOLD');
});
void test('fully signed but stale/missing artifact scope, membership, witness or stage proof is rejected',()=>{
 for(const edit of [r=>r.scope.epoch++,r=>r.scope.packageId=id(9),r=>r.feeBaselineDigest=h('a'),r=>r.admissionRulesVersion='other',r=>r.registrations.pop(),r=>r.registrations.reverse(),r=>r.registrations[0].subject.carId=id(999),r=>r.registrations[0].feeMutationCount=1,r=>r.registrations[1].receiptWitnesses=[],r=>r.registrations[1].receiptWitnesses[0].operationId=id(777)])denied(fixture({roster:edit}));
 for(const edit of [r=>r.stage.stageStatus='COMPLETED',r=>r.stage.officialProtocolReceiptDigest=h('0'),r=>r.stage.stageKind='FINAL',r=>r.stage.seasonActive=false,r=>r.stage.stageDeleted=true,r=>r.stage.revision='2027-01-03T00:00:00.000Z',r=>r.stage.registrationAction='CLOSE'])denied(fixture({roster:edit}),'NATIONAL_RETURN_STAGE_HOLD');
 const closed=fixture({roster:r=>{r.stage.registrationAction='CLOSE';r.stage.registrationOperationId=id(202);}});assert.equal(reduce(closed).validatedEventCount,1);
 for(const edit of [w=>w.stageId=id(9),w=>w.countryCode='KZ',w=>w.cycleId=id(999),w=>w.assessmentId=id(999),w=>w.quoteDigest=h('1'),w=>w.openOperationId=id(999),w=>w.openRequestDigest=h('1')])denied(fixture({roster:r=>{const w=r.registrations[0].admissionWitness;edit(w);w.receiptDigest=postgresWitnessHash(w);}}),'NATIONAL_RETURN_WITNESS_BINDING');
 denied(fixture({roster:r=>r.registrations[0].admissionWitness.registrationDigest=h('1')}),'NATIONAL_RETURN_WITNESS_DIGEST');
 denied(fixture({roster:r=>{const w=r.registrations[0].admissionWitness;w.grantOperationId=id(99);w.receiptDigest=postgresWitnessHash(w);}}),'NATIONAL_RETURN_WITNESS_BINDING');
});
void test('global sticker uniqueness, exact class-number graph, regular primary and one extra BassRace per number',()=>{
 for(const edit of [
  r=>r.registrations[0].participantNumber=999,
  r=>r.registrations[0].numbers[0].isPrimary=false,
  r=>r.registrations[0].classNumbers[0].numberId=r.registrations[1].numbers[0].numberId,
  r=>r.registrations[0].classNumbers[0].numberId=r.registrations[0].numbers[1].numberId,
  r=>r.registrations[0].classNumbers.at(-1).numberId=r.registrations[0].numbers[1].numberId,
  r=>r.registrations[0].numbers.push({numberId:id(229),number:999,isPrimary:false}),
  r=>r.registrations[1].numbers[0].number=r.registrations[0].numbers[0].number,
  r=>{r.registrations[1].numbers[0].numberId=r.registrations[0].numbers[0].numberId;r.registrations[1].classNumbers.forEach(x=>x.numberId=r.registrations[1].numbers[0].numberId);},
  r=>{r.registrations[1].numbers.push({numberId:id(231),number:122,isPrimary:false});r.registrations[1].classNumbers[1].numberId=id(231);},
  r=>r.registrations[0].classNumbers.reverse(),
 ])denied(fixture({roster:edit}));
});
void test('explicit grant envelope, scope, receipt hash, active generation and event association',()=>{
 for(const edit of [
  g=>g.sportRosterDigest=h('1'),g=>g.scope.stageId=id(999),g=>g.grants=[],g=>g.grants[0].createdAtText='2027-01-03T00:00:00.000Z',
  g=>{g.grants[0].countryCode='KZ';rehashGrant(g.grants[0]);},g=>{g.grants[0].seriesCode='USD_KZ';rehashGrant(g.grants[0]);},
  g=>{g.grants[0].kind='REVOKED_COUNTRY_ADMIN';rehashGrant(g.grants[0]);},g=>{g.grants[0].generation=2;rehashGrant(g.grants[0]);},
  g=>{g.grants[0].policyDigest=h('1');rehashGrant(g.grants[0]);},g=>g.grants[0].receiptDigest=h('1'),g=>g.grants[0].operations=['REGISTER','COLLECT'],
 ])denied(fixture({grants:edit}));
 const newer=fixture({grants:(g,m)=>g.grants=[grant(m,99,2)]});assert.equal(reduce(newer).validatedEventCount,1);
 denied(fixture({commands:(m,b)=>[collect(m,b.cycles[0],{actorGrantId:id(98)})]}),'NATIONAL_RETURN_OPERATION_HOLD');
 denied(fixture({grants:(g,m)=>{const duplicate=grant(m,100);duplicate.userId=g.grants[0].userId;rehashGrant(duplicate);g.grants.push(duplicate);}}),'NATIONAL_RETURN_ID_COLLISION');
});
void test('signed operation date follows actual local schedule, not UTC date; inspection and invalid current balance are held',()=>{
 const past='2027-01-02T20:59:59.999Z',next='2027-01-03T21:00:00.000Z';
 for(const [occurredAt,recordedAt] of [[past,past],[OCCURRED,next],[next,next]])denied(fixture({commands:(m,b)=>[collect(m,b.cycles[0],{occurredAt,recordedAt})]}),'NATIONAL_RETURN_EVENT_DAY');
 denied(fixture({roster:r=>r.registrations[0].inspectionStarted=true}),'NATIONAL_RETURN_OPERATION_HOLD');
 denied(fixture({commands:(m,b)=>[collect(m,b.cycles[1])]}),'NATIONAL_RETURN_SIGNED_FEE_EVIDENCE');
 denied(fixture({commands:(m,b)=>[collect(m,b.cycles[0],{payload:{amountMinor:'1',tender:'CASH',evidenceRef:'wrong',confirmed:true}})]}),'NATIONAL_RETURN_SIGNED_FEE_EVIDENCE');
});
void test('canonical wire rejects unknown/duplicate fields, alternate ordering, whitespace, malformed UTF-8 and excess depth even when signed digest matches bytes',()=>{
 for(const path of ['rosterBytes','grantBytes']){
  denied(fixture({[path]:v=>Buffer.from(' '+json(v),'utf8')}),'NATIONAL_RETURN_NONCANONICAL');
  denied(fixture({[path]:v=>Buffer.from(json(v).replace('"schemaVersion":2','"schemaVersion":2,"schemaVersion":2'),'utf8')}),'NATIONAL_RETURN_NONCANONICAL');
  denied(fixture({[path]:()=>Buffer.from([0xff])}),'NATIONAL_RETURN_ENCODING');
  denied(fixture({[path]:v=>Buffer.from(json(v).replace('"schemaVersion":2','"schemaVersion":2,"extra":null'))}),'NATIONAL_RETURN_FIELDS');
  denied(fixture({[path]:()=>Buffer.from('['.repeat(10)+'0'+']'.repeat(10))}),'NATIONAL_RETURN_LIMIT');
 }
});
void test('all private input byte snapshots taken before a native KeyObject export callback',()=>{
 const f=fixture(),fresh=generateKeyPairSync('ed25519'),der=fresh.publicKey.export({type:'spki',format:'der'});
 f.m.centralSignerKeyId=fingerprint(fresh.publicKey);f.journal=makeJournal(f.m,[collect(f.m,f.b.cycles[0])]);f.journalWire=bytes(f.journal);f.manifestWire=signVenueFeeManifestV2(f.m,fresh.privateKey);f.commitmentWire=signCommitment(f.m,f.journal);
 Object.defineProperty(fresh.publicKey,'export',{value:()=>{for(const key of ['rosterWire','grantWire','baselineWire','journalWire','manifestWire','commitmentWire'])f[key].fill(0);return der;}});
 const v=reduce(f,{publicKey:fresh.publicKey,fingerprint:f.m.centralSignerKeyId},devicePin);
 assert.equal(v.validatedEventCount,1);assert.equal(f.rosterWire[0],0);
});
void test('optional read-only differential against exact migrated PostgreSQL admission receipt function',{skip:process.env.USD_VENUE_NATIONAL_EVIDENCE_PG_TEST!=='1'},async(t)=>{
 const {readFileSync,readdirSync}=await import('node:fs'),{Client}=await import('pg');
 const url=new URL(process.env.DATABASE_URL??'');
 if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_venue_national_evidence_test'||url.search||url.hash)throw Error('Explicit disposable loopback PG18 fixture required');
 const c=new Client({connectionString:url.toString()});await c.connect();
 try{
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const {rows:[v]}=await c.query("SELECT current_setting('server_version_num') AS version,(SELECT count(*)::int FROM \"Registration\") AS registrations,(SELECT count(*)::int FROM \"Stage\") AS stages");
  assert.ok(v.version.startsWith('18'));assert.equal(v.registrations,0);assert.equal(v.stages,0);
  const dir=new URL('../../prisma/migrations/',import.meta.url),expected=readdirSync(dir,{withFileTypes:true}).filter(x=>x.isDirectory()).map(x=>[x.name,sha(readFileSync(new URL(x.name+'/migration.sql',dir)))]).sort((a,b)=>a[0]<b[0]?-1:1);
  const {rows:history}=await c.query('SELECT migration_name,checksum,finished_at IS NOT NULL AND rolled_back_at IS NULL AS done FROM "_prisma_migrations" ORDER BY migration_name');
  assert.ok(history.length>=183);assert.equal(hash(expected.slice(0,183).map(([name,sha256])=>({name,sha256}))),'85e265d45e59de8c4450c896128088769b1e2333cb61d644d9f06d4ced35bc8e');assert.ok(history.every(x=>x.done===true));assert.deepEqual(history.map(x=>[x.migration_name,x.checksum]),expected);
  let compared=0;
  for(const row of fixture().r.registrations){const w=row.admissionWitness;const {rows:[result]}=await c.query('SELECT usd_country_national_admission_receipt_digest(jsonb_populate_record(NULL::"CountryNationalAdmissionWitness",$1::jsonb)) AS digest',[JSON.stringify(w)]);assert.equal(result.digest,w.receiptDigest);compared++;}
  t.diagnostic('Native actual SQL witness digest matched '+compared+' source variants on exact history '+history.length);
 }finally{await c.query('ROLLBACK');await c.end();}
});
