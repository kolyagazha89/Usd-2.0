import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {verifyVenueFeeJournalV2,verifyVenueFeeJournalReturnV2,MAX_VENUE_FEE_JOURNAL_BYTES} from './venue-fee-journal-v2.mjs';
import {encodeVenueFeeManifestV2} from './venue-fee-manifest-v2.mjs';
import {signVenueFeeManifestV2} from './venue-fee-signature-v2.mjs';

// Independent fixture oracle: no journal writer, no durable state or production keys.
const PURPOSE='USD_VENUE_FEE_JOURNAL_V2';
const central=generateKeyPairSync('ed25519'),device=generateKeyPairSync('ed25519');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex'),fp=k=>sha(k.export({type:'spki',format:'der'}));
const centralPin={publicKey:central.publicKey,fingerprint:fp(central.publicKey)},devicePin={publicKey:device.publicKey,fingerprint:fp(device.publicKey)};
const h=c=>c.repeat(64),id=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const at=(n,sec=0)=>`2027-01-${String(n).padStart(2,'0')}T00:00:${String(sec).padStart(2,'0')}.000Z`;
const manifest=(operations=['CLASS_CHANGE','COLLECT','REGISTER'])=>({protocolId:'USD_VENUE_STAGE_FEE_V2',schemaVersion:2,authorityId:id(1),epoch:2,packageId:id(2),stageId:id(3),seasonId:id(4),seriesCode:'EU_INT',hostCountryCode:'BY',currencyCode:'BYN',currencyExponent:2,centralSignerKeyId:centralPin.fingerprint,deviceSigningKeyFingerprint:devicePin.fingerprint,deviceEncryptionKeyFingerprint:h('c'),issuedAt:at(2),operationNotAfter:at(4),returnNotAfter:at(20),schedule:{calendarDate:'2027-01-03',localTime:'10:00',timeZone:'Europe/Minsk',startsAt:'2027-01-03T07:00:00.000Z'},sportRosterDigest:h('d'),feeBaselineDigest:h('e'),tariff:{versionId:id(5),revision:1,source:'STAGE',stageId:id(3),hostCountryCode:'BY',currencyCode:'BYN',currencyExponent:2,enabled:true,baseMinor:'200000',additionalClassMinor:'100000',digest:h('f')},admissionRulesVersion:'2027.1',capability:{operations,actorGrantDigest:h('1')},capabilityDigest:h('2'),previousAckHash:h('3'),compatibleKit:{minimum:'2.0.0',maximum:'2.2.0',apiContractVersion:2}});
const stageWire=(m=manifest())=>signVenueFeeManifestV2(m,central.privateKey);
const SCOPE=['authorityId','epoch','stageId','seasonId','seriesCode','hostCountryCode','currencyCode','currencyExponent'];
const scope=m=>Object.fromEntries(SCOPE.map(k=>[k,m[k]]));
const fullScope=m=>({...scope(m),manifestSha256:sha(encodeVenueFeeManifestV2(m)),deviceSigningKeyFingerprint:m.deviceSigningKeyFingerprint,feeBaselineDigest:m.feeBaselineDigest,capabilityDigest:m.capabilityDigest});
function canonical(v){if(v===null||typeof v!=='object')return JSON.stringify(v);if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';}
const bytes=v=>Buffer.from(canonical(v),'utf8');
function framed(label,v){const b=bytes(v),n=Buffer.alloc(4);n.writeUInt32BE(b.length);return sha(Buffer.concat([Buffer.from(`USD\0${PURPOSE}\0schema=2\0${label}\0SHA-256\0`,'ascii'),n,b]));}
const pick=(v,ks)=>Object.fromEntries(ks.map(k=>[k,v[k]]));
const commandFields=['operationId','actorGrantId','kind','scope','subject','expectedAssessment','payload','occurredAt','dependsOnOperationId'];
function build(m=manifest(),commands=[],overrides={}){const binding=fullScope(m);let prev=framed('genesis',binding);const events=[];for(const [i,c] of commands.entries()){let e={...c,sequence:i+1,previousHash:prev,requestDigest:framed('command',pick(c,commandFields))};e={...e,hash:framed('event',e)};events.push(e);prev=e.hash;}return {protocolId:PURPOSE,schemaVersion:2,scope:binding,eventCount:events.length,terminalEventHash:prev,events,...overrides};}
const classes=(...n)=>n.map(id).sort();
const subject=(n=10)=>({registrationId:id(n),carId:id(n+1),cycleId:id(n+2)});
const rates=(m=manifest())=>({tariffSource:m.tariff.source,tariffVersionId:m.tariff.versionId,tariffRevision:m.tariff.revision,tariffDigest:m.tariff.digest});
function quote(m,carId,classIds){const base=Number(m.tariff.baseMinor),add=Number(m.tariff.additionalClassMinor),total=Number(BigInt(m.tariff.baseMinor)+BigInt(m.tariff.additionalClassMinor)*BigInt(classIds.length-1));return {totalMinor:String(total),quoteDigest:sha(Buffer.from(JSON.stringify(['usd.entry-fee-quote',1,m.stageId,m.seasonId,carId,m.seriesCode,m.hostCountryCode,m.currencyCode,m.currencyExponent,classIds,m.tariff.source,m.tariff.versionId,m.tariff.revision,base,add,total])))};}
const base=(m,kind,n,sub,expectedAssessment,payload,dependency=null)=>({operationId:id(100+n),actorGrantId:id(99),kind,scope:scope(m),subject:sub,expectedAssessment,payload,occurredAt:at(3,n),recordedAt:at(3,n),dependsOnOperationId:dependency});
function register(m=manifest(),sub=subject()){const classIds=classes(40);return base(m,'REGISTER',1,sub,null,{participantId:id(20),cycleNumber:1,assessmentId:id(30),assessmentRevision:1,...rates(m),classIds,...quote(m,sub.carId,classIds)});}
function change(m=manifest(),sub=subject(),n=3){const classIds=classes(40,41);return base(m,'CLASS_CHANGE',n,sub,{assessmentId:id(30),revision:1},{assessmentId:id(31),assessmentRevision:2,...rates(m),previousClassIds:classes(40),classIds,...quote(m,sub.carId,classIds)},id(101));}
function collect(m=manifest(),sub=subject(),n=2,assessment=30,revision=1,minor='200000',ref='cash-01',dep=id(101)){return base(m,'COLLECT',n,sub,{assessmentId:id(assessment),revision},{amountMinor:minor,tender:'CASH',evidenceRef:ref,confirmed:true},dep);}
const run=(j,m=manifest(),p=centralPin)=>verifyVenueFeeJournalV2(bytes(j),stageWire(m),p);
const bad=fn=>assert.throws(fn,{name:'VenueFeeJournalError'});
function signedCommitment(j,m=manifest(),key=device.privateKey){const journalBytes=bytes(j),s=fullScope(m),value={authorityId:s.authorityId,epoch:s.epoch,stageId:s.stageId,seasonId:s.seasonId,seriesCode:s.seriesCode,deviceSigningKeyFingerprint:s.deviceSigningKeyFingerprint,manifestSha256:s.manifestSha256,feeBaselineDigest:s.feeBaselineDigest,capabilityDigest:s.capabilityDigest,contentSha256:sha(journalBytes),terminalEventHash:j.terminalEventHash,eventCount:j.eventCount,journalByteLength:journalBytes.length,sealed:true};const b=bytes(value),n=Buffer.alloc(4);n.writeUInt32BE(b.length);const sig=sign(null,Buffer.concat([Buffer.from('USD\0USD_VENUE_RETURN_FEE_V2_COMMITMENT\0schema=3\0envelope=1\0Ed25519\0','ascii'),n,b]),key);return Buffer.from(JSON.stringify({algorithm:'Ed25519',commitment:b.toString('base64url'),envelopeVersion:1,purpose:'USD_VENUE_RETURN_FEE_V2_COMMITMENT',schemaVersion:3,signature:sig.toString('base64url')}),'utf8');}

test('canonical genesis + ordered semantic candidate: register, full collect, class increase, exact outstanding collection; digest evidence without mutable bytes',()=>{
 const m=manifest(),cs=[register(m),collect(m),change(m),collect(m,subject(),4,31,2,'100000','cash-02',id(103))],j=build(m,cs),r=run(j,m);assert.equal(r.eventCount,4);assert.equal(r.terminalEventHash,j.terminalEventHash);assert.equal(r.contentSha256,sha(bytes(j)));assert.deepEqual(r.journal,j);assert.ok(Object.isFrozen(r));assert.ok(Object.isFrozen(r.journal.events[0].payload.classIds));assert.equal(Object.hasOwn(r,'canonicalBytes'),false);assert.equal(Object.hasOwn(r,'authorized'),false);assert.equal(r.requiresSemanticValidation,true);
 const empty=build(m);assert.equal(run(empty,m).terminalEventHash,framed('genesis',fullScope(m)));
});
test('strict sequence, previous/final hash, request digest and event hash, exact count, no deletion/reorder/duplicate or broken dependency',()=>{
 const m=manifest(),cs=[register(m),collect(m)],j=build(m,cs);for(const edit of [v=>v.eventCount=3,v=>v.terminalEventHash=h('9'),v=>v.events[1].sequence=1,v=>v.events[1].sequence=3,v=>v.events[1].previousHash=h('9'),v=>v.events[0].hash=h('9'),v=>v.events[0].requestDigest=h('9'),v=>v.events.reverse(),v=>v.events.pop(),v=>v.events[1].payload.amountMinor='1']){const changed=structuredClone(j);edit(changed);bad(()=>run(changed,m));}
 for(const c of [{...collect(m),operationId:id(101)},{...collect(m),dependsOnOperationId:id(999)},{...collect(m),dependsOnOperationId:id(102)}])bad(()=>run(build(m,[register(m),c]),m));
});
test('fully rehashed foreign event or journal scope, capability, epoch and manifest contradictions fail independently of hash correctness',()=>{
 const m=manifest();for(const [field,value] of Object.entries({authorityId:id(8),epoch:3,stageId:id(8),seasonId:id(8),seriesCode:'RU',hostCountryCode:'RU',currencyCode:'RUB',currencyExponent:0})){const c=register(m);c.scope[field]=value;bad(()=>run(build(m,[c]),m));}
 for(const [field,value] of Object.entries({authorityId:id(8),epoch:3,stageId:id(8),seasonId:id(8),seriesCode:'RU',hostCountryCode:'RU',currencyCode:'RUB',currencyExponent:0,manifestSha256:h('9'),feeBaselineDigest:h('9'),capabilityDigest:h('9'),deviceSigningKeyFingerprint:h('9')})){const j=build(m);j.scope[field]=value;j.terminalEventHash=framed('genesis',j.scope);bad(()=>run(j,m));}
 const limited=manifest(['COLLECT']);bad(()=>run(build(limited,[register(limited)]),limited));for(const kind of ['REFUND','CORRECTION_REVERSAL','CANCEL','REOPEN','INSERT','UPDATE','UNKNOWN']){const c=register(m);c.kind=kind;bad(()=>run(build(m,[c]),m));}
 const changed={...m,capabilityDigest:h('9')};bad(()=>run(build(m),changed));
});
test('strict event shapes, UUIDs, revisions, class sorting/uniqueness/bounds and frozen register quote; no business success from invalid values',()=>{
 const m=manifest();const edits=[c=>c.operationId='bad',c=>c.actorGrantId='bad',c=>c.subject.registrationId=c.subject.carId,c=>c.subject.carId='bad',c=>c.expectedAssessment={assessmentId:id(30),revision:1},c=>c.payload.cycleNumber=2,c=>c.payload.assessmentRevision=2,c=>c.payload.assessmentId='bad',c=>c.payload.participantId='bad',c=>c.payload.tariffVersionId=id(8),c=>c.payload.tariffSource='COUNTRY',c=>c.payload.tariffDigest=h('9'),c=>c.payload.totalMinor='1',c=>c.payload.quoteDigest=h('9'),c=>c.payload.classIds=[],c=>c.payload.classIds=classes(40,40),c=>c.payload.classIds=[id(41),id(40)],c=>c.payload.classIds=Array.from({length:101},(_,i)=>id(1000+i)),c=>c.payload.extra='x'];for(const edit of edits){const c=register(m);edit(c);bad(()=>run(build(m,[c]),m));}
 const c=register(m);c.payload.classIds=Array.from({length:100},(_,i)=>id(1000+i)).sort();Object.assign(c.payload,quote(m,c.subject.carId,c.payload.classIds));assert.equal(run(build(m,[c]),m).eventCount,1);
});
test('class change uses exact current assessment, before classes and frozen policy for local cycle; no-op or reused IDs rejected',()=>{
 const m=manifest();const edits=[c=>c.expectedAssessment.revision=2,c=>c.expectedAssessment.assessmentId=id(99),c=>c.payload.assessmentRevision=3,c=>c.payload.assessmentId=id(30),c=>c.payload.previousClassIds=classes(41),c=>c.payload.classIds=classes(40),c=>c.payload.tariffVersionId=id(9),c=>c.payload.totalMinor='1'];for(const edit of edits){const c=change(m);edit(c);bad(()=>run(build(m,[register(m),c]),m));}
 const foreign=change(m);foreign.subject={...subject(),cycleId:id(80)};bad(()=>run(build(m,[register(m),foreign]),m));
});
test('collect minor units, full known local due, repeated receipt/assessment or normalized evidence, actual tender and confirmed state checked',()=>{
 const m=manifest();for(const amount of ['0','00','0200000','-1','1.0','1e2','1\n','9007199254740992',200000,'100000','300000']){const c=collect(m);c.payload.amountMinor=amount;bad(()=>run(build(m,[register(m),c]),m));}
 for(const edit of [c=>c.payload.confirmed=false,c=>c.payload.tender='ONLINE',c=>c.payload.evidenceRef='',c=>c.payload.evidenceRef='x\n',c=>c.expectedAssessment.revision=2,c=>c.expectedAssessment.assessmentId=id(31)]){const c=collect(m);edit(c);bad(()=>run(build(m,[register(m),c]),m));}
 bad(()=>run(build(m,[register(m),collect(m),collect(m,subject(),3,30,1,'200000','cash-02')]),m));
 bad(()=>run(build(m,[register(m),collect(m),change(m),collect(m,subject(),4,31,2,'100000','ＣＡＳＨ-01',id(103))]),m));
});
test('new sporting collections accept only cash or bank transfer, including fully rehashed claims',()=>{
 const m=manifest();
 for(const tender of ['CASH','BANK_TRANSFER']){const c=collect(m);c.payload.tender=tender;assert.equal(run(build(m,[register(m),c]),m).eventCount,2);}
 for(const tender of ['CARD','OTHER','ONLINE','PAYMENT_LINK']){const c=collect(m);c.payload.tender=tender;bad(()=>run(build(m,[register(m),c]),m));}
});
test('baseline historical cycle is not assigned current tariff, invented net or admission: structurally valid but still requires full baseline semantic validation',()=>{
 const m=manifest(),sub=subject(60),c=change(m,sub);c.dependsOnOperationId=null;c.expectedAssessment={assessmentId:id(70),revision:4};Object.assign(c.payload,{assessmentId:id(71),assessmentRevision:5,tariffVersionId:id(72),tariffRevision:2,tariffDigest:h('a'),quoteDigest:h('9'),totalMinor:'77'});const x=collect(m,sub,4,71,5,'20','baseline-proof',id(103));const r=run(build(m,[c,x]),m);assert.equal(r.requiresSemanticValidation,true);
 const x2=collect(m,sub,5,71,5,'20','baseline-proof-2',id(104));bad(()=>run(build(m,[c,x,x2]),m));
 const over=collect(m,sub,4,71,5,'78','other',id(103));bad(()=>run(build(m,[c,over]),m));
});
test('strict UTC chronology and half-open operation window; recorded clock rollback or invalid dates fail closed',()=>{
 const m=manifest();for(const edit of [c=>c.occurredAt=at(1),c=>c.occurredAt=at(4),c=>c.recordedAt=at(4),c=>c.occurredAt='2027-02-31T00:00:00.000Z',c=>c.occurredAt='2027-01-03T00:00:00Z',c=>c.occurredAt=at(3,3)]){const c=register(m);edit(c);bad(()=>run(build(m,[c]),m));}
 const next=collect(m);next.occurredAt=at(3,0);next.recordedAt=at(3,0);bad(()=>run(build(m,[register(m),next]),m));
});
test('canonical JSON and bounded no-trap input: duplicate keys, alternate escapes/number encodings, unknown/deep fields, BOM and limits rejected',()=>{
 const m=manifest(),j=build(m,[register(m)]),s=canonical(j);for(const raw of [Buffer.from(' '+s),Buffer.from(s.replace('"epoch":2','"epoch":2,"epoch":2')),Buffer.from(s.replace('"epoch":2','"epoch":2.0')),Buffer.from(s.replace('EU_INT','E\\u0055_INT')),Buffer.from([0xff]),Buffer.from([0xef,0xbb,0xbf,...Buffer.from(s)]),Buffer.allocUnsafe(MAX_VENUE_FEE_JOURNAL_BYTES+1),s])bad(()=>verifyVenueFeeJournalV2(raw,stageWire(m),centralPin));
 const extra=structuredClone(j);extra.rawTable='EntryFeeReceipt';bad(()=>run(extra,m));const deeply=s.replace('\"payload\":{','\"payload\":{\"extra\":'+'['.repeat(5000)+'0'+']'.repeat(5000)+',');bad(()=>verifyVenueFeeJournalV2(Buffer.from(deeply),stageWire(m),centralPin));
 let traps=0;const trap=()=>{traps++;throw Error('must not execute')};const proxy=x=>new Proxy(x,{get:trap,getPrototypeOf:trap,ownKeys:trap,getOwnPropertyDescriptor:trap});bad(()=>verifyVenueFeeJournalV2(proxy(bytes(j)),stageWire(m),centralPin));assert.equal(traps,0);
});
test('actual device commitment checks exactly independently parsed private journal snapshot; wrong or modified wire never becomes ACK or apply',()=>{
 const m=manifest(),j=build(m,[register(m),collect(m)]),encoded=bytes(j),w=signedCommitment(j,m),r=verifyVenueFeeJournalReturnV2(encoded,stageWire(m),centralPin,w,devicePin);assert.equal(r.eventCount,2);assert.equal(r.commitment.contentSha256,sha(encoded));assert.equal(r.commitment.terminalEventHash,j.terminalEventHash);assert.equal(r.requiresSemanticValidation,true);assert.equal(Object.hasOwn(r,'canonicalBytes'),false);assert.equal(Object.hasOwn(r,'ack'),false);
 const other=build(m,[register(m)]);bad(()=>verifyVenueFeeJournalReturnV2(encoded,stageWire(m),centralPin,signedCommitment(other,m),devicePin));bad(()=>verifyVenueFeeJournalReturnV2(bytes(other),stageWire(m),centralPin,w,devicePin));
 const altered=build(m,[register(m),collect(m,subject(),2,30,1,'200000','cash-09')]);const different=bytes(altered);assert.equal(different.length,encoded.length);
 // Generate independent central pin/manifest, then shadow only the pin's
 // export callback. It changes caller-owned bytes during verification; the
 // trusted private snapshot must not change to match a different signed return.
 const c2=generateKeyPairSync('ed25519'),m2={...m,centralSignerKeyId:fp(c2.publicKey)},der=c2.publicKey.export({type:'spki',format:'der'}),old=build(m2,[register(m2),collect(m2)]),changed=build(m2,[register(m2),collect(m2,subject(),2,30,1,'200000','cash-09')]),input=bytes(old),replacement=bytes(changed),commitment=signedCommitment(changed,m2);
 const initialManifest=signVenueFeeManifestV2(m2,c2.privateKey);Object.defineProperty(c2.publicKey,'export',{value:()=>{replacement.copy(input);return der;}});
 bad(()=>verifyVenueFeeJournalReturnV2(input,initialManifest,{publicKey:c2.publicKey,fingerprint:m2.centralSignerKeyId},commitment,devicePin));
});

test('same-stage unique car and immutable tariff identity stay consistent across candidate events; no mismatch treated as historical tariff',()=>{
 const m=manifest(),duplicate=register(m,{registrationId:id(80),carId:subject().carId,cycleId:id(82)});duplicate.operationId=id(102);duplicate.payload.assessmentId=id(32);duplicate.occurredAt=at(3,2);duplicate.recordedAt=at(3,2);bad(()=>run(build(m,[register(m),duplicate]),m));
 const first=change(m,subject(60),3);first.dependsOnOperationId=null;first.expectedAssessment={assessmentId:id(70),revision:4};Object.assign(first.payload,{assessmentId:id(71),assessmentRevision:5,tariffVersionId:id(72),tariffRevision:2,tariffDigest:h('a'),quoteDigest:h('9'),totalMinor:'77'});
 const second=change(m,subject(80),4);second.dependsOnOperationId=null;second.expectedAssessment={assessmentId:id(90),revision:4};Object.assign(second.payload,{assessmentId:id(91),assessmentRevision:5,tariffVersionId:id(72),tariffRevision:3,tariffDigest:h('b'),quoteDigest:h('9'),totalMinor:'77'});bad(()=>run(build(m,[first,second]),m));
 const sameVersion=structuredClone(first);Object.assign(sameVersion.payload,{tariffVersionId:m.tariff.versionId,tariffRevision:m.tariff.revision,tariffDigest:h('9')});bad(()=>run(build(m,[sameVersion]),m));
});
test('local collection cannot claim it happened before assessment creation even if recorded later; zero/overflow are not collectible',()=>{
 const m=manifest(),c=collect(m);c.occurredAt=at(3,0);bad(()=>run(build(m,[register(m),c]),m));
 const zero=manifest();zero.tariff.baseMinor='0';zero.tariff.additionalClassMinor='0';assert.equal(run(build(zero,[register(zero)]),zero).eventCount,1);bad(()=>run(build(zero,[register(zero),collect(zero,subject(),2,30,1,'1')]),zero));
 const overflow=manifest();overflow.tariff.baseMinor='9007199254740991';overflow.tariff.additionalClassMinor='1';const r=register(overflow);r.payload.classIds=classes(40,41);r.payload.totalMinor='9007199254740991';bad(()=>run(build(overflow,[r]),overflow));
});

test('oversize event array/container nesting rejected before parse, and SharedArrayBuffer or commitment callback mutation cannot change verified snapshot',()=>{
 const m=manifest(),j=build(m),tooMany=canonical(j).replace('"events":[]','"events":['+'0,'.repeat(25000)+'0]');bad(()=>verifyVenueFeeJournalV2(Buffer.from(tooMany),stageWire(m),centralPin));
 const c2=generateKeyPairSync('ed25519'),m2={...m,centralSignerKeyId:fp(c2.publicKey)},der=c2.publicKey.export({type:'spki',format:'der'}),old=build(m2,[register(m2),collect(m2)]),changed=build(m2,[register(m2),collect(m2,subject(),2,30,1,'200000','cash-09')]);
 const a=bytes(old),b=bytes(changed),input=new Uint8Array(new SharedArrayBuffer(a.length));input.set(a);const oldCommitment=signedCommitment(old,m2),newCommitment=signedCommitment(changed,m2);assert.equal(oldCommitment.length,newCommitment.length);
 const providedCommitment=Buffer.from(oldCommitment),initialManifest=signVenueFeeManifestV2(m2,c2.privateKey);Object.defineProperty(c2.publicKey,'export',{value:()=>{input.set(b);newCommitment.copy(providedCommitment);return der;}});
 const r=verifyVenueFeeJournalReturnV2(input,initialManifest,{publicKey:c2.publicKey,fingerprint:m2.centralSignerKeyId},providedCommitment,devicePin);assert.equal(r.contentSha256,sha(a));assert.deepEqual(r.journal,old);assert.equal(r.commitment.contentSha256,sha(a));assert.equal(r.requiresSemanticValidation,true);assert.equal(sha(input),sha(b));
});


test('fixed journal chain golden digest vector over existing public-only signed stage manifest',async()=>{
 const {readFileSync}=await import('node:fs'),{createPublicKey}=await import('node:crypto');const f=JSON.parse(readFileSync(new URL('./venue-fee-signature-v2.golden.json',import.meta.url),'utf8')),m=JSON.parse(Buffer.from(JSON.parse(f.envelopeUtf8).manifest,'base64url').toString('utf8')),p={publicKey:createPublicKey({key:Buffer.from(f.publicKeySpkiDer,'base64url'),format:'der',type:'spki'}),fingerprint:f.fingerprint};
 const j=build(m,[register(m)]);assert.equal(j.events[0].previousHash,'e5d22787392dfbd312d354cc43337c0d816c71bce97a6206f5158ba11d1b1e8c');assert.equal(j.events[0].requestDigest,'fb2093d6d5f065cbb95b98eeada3b0c8081bbeaad39cacb683fba69314976cff');assert.equal(j.terminalEventHash,'a59e95b7fe06d69820f798f9a687302699d109e27e048e6bfd8aff3a5fc251f5');const r=verifyVenueFeeJournalV2(bytes(j),Buffer.from(f.envelopeUtf8),p);assert.equal(r.contentSha256,'1b9b4c2bf4dfaabde3ec76177dc52eda9204c8236422151b4d475cdb6b14a373');
});
