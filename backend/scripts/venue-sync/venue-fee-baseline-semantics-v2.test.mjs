import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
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
function collect(m=manifest(),sub=subject(),n=2,assessment=30,revision=1,minor='200000',ref='cash-01',dep=id(101)){return base(m,'COLLECT',n,sub,{assessmentId:id(assessment),revision},{amountMinor:minor,tender:'CASH',evidenceRef:ref,confirmed:true},dep);}
function signedCommitment(j,m=manifest(),key=device.privateKey){const journalBytes=bytes(j),s=fullScope(m),value={authorityId:s.authorityId,epoch:s.epoch,stageId:s.stageId,seasonId:s.seasonId,seriesCode:s.seriesCode,deviceSigningKeyFingerprint:s.deviceSigningKeyFingerprint,manifestSha256:s.manifestSha256,feeBaselineDigest:s.feeBaselineDigest,capabilityDigest:s.capabilityDigest,contentSha256:sha(journalBytes),terminalEventHash:j.terminalEventHash,eventCount:j.eventCount,journalByteLength:journalBytes.length,sealed:true};const b=bytes(value),n=Buffer.alloc(4);n.writeUInt32BE(b.length);const sig=sign(null,Buffer.concat([Buffer.from('USD\0USD_VENUE_RETURN_FEE_V2_COMMITMENT\0schema=3\0envelope=1\0Ed25519\0','ascii'),n,b]),key);return Buffer.from(JSON.stringify({algorithm:'Ed25519',commitment:b.toString('base64url'),envelopeVersion:1,purpose:'USD_VENUE_RETURN_FEE_V2_COMMITMENT',schemaVersion:3,signature:sig.toString('base64url')}),'utf8');}

import {checkVenueFeeBaselineSemanticsV2} from './venue-fee-baseline-semantics-v2.mjs';
const tariff=()=>({...manifest().tariff,versionId:id(75),revision:3,source:'COUNTRY',stageId:null,baseMinor:'100000',additionalClassMinor:'20000',digest:h('a')});
const baseline=(m=manifest())=>{
 const s=subject(),t=tariff(),q=quote({...m,tariff:t},s.carId,classes(40,41));
 return {protocolId:'USD_VENUE_FEE_BASELINE_V2',schemaVersion:2,scope:scope(m),catalog:[{classId:id(40),isBassRace:false},{classId:id(41),isBassRace:false},{classId:id(42),isBassRace:true}],cycles:[{subject:s,cycleNumber:1,registrationStatus:'ACTIVE',cycleStatus:'ACTIVE',createdAt:at(1),tariff:t,currentAssessmentId:id(30),currentRevision:1,classIds:classes(40,41),assessments:[{assessmentId:id(30),revision:1,classIds:classes(40,41),...q,createdAt:at(1)}],collections:[]}]};
};
const fixture=(b=baseline(),commands=[])=>{const m={...manifest(),feeBaselineDigest:sha(bytes(b))};const cs=commands.map(c=>({...c,scope:scope(m)}));const j=build(m,cs);return {m,j,b,wire:stageWire(m),journal:bytes(j),commitment:signedCommitment(j,m),baseline:bytes(b)};};
const reduce=f=>checkVenueFeeBaselineSemanticsV2(f.baseline,f.journal,f.wire,centralPin,f.commitment,devicePin);
const denied=(f,code)=>assert.throws(()=>reduce(f),{name:'VenueFeeBaselineSemanticsError',...(code?{code}:{})});
function changeExisting(b=baseline(),n=2,assessment=30,revision=1,before=classes(40,41),after=classes(40,41,42)){
 const m={...manifest(),tariff:b.cycles[0].tariff};const p={assessmentId:id(31+revision-1),assessmentRevision:revision+1,...rates(m),previousClassIds:before,classIds:after,...quote(m,subject().carId,after)};
 return base(manifest(),'CLASS_CHANGE',n,subject(),{assessmentId:id(assessment),revision},p,null);
}
const collectExisting=(n=1,assessment=30,revision=1,amount='120000',ref='cash-01')=>collect(manifest(),subject(),n,assessment,revision,amount,ref,null);
const historyCollection=(b=baseline(),amount='120000',ref='cash-old')=>{b.cycles[0].collections=[{kind:'COLLECTION',operationId:id(200),assessmentId:id(30),assessmentRevision:1,amountMinor:amount,tender:'CASH',evidenceRef:ref,occurredAt:at(1,1),recordedAt:at(1,1)}];return b;};

test('historical frozen tariff changes, existing collection and exact additional due; candidate-only immutable result',()=>{
 const b=historyCollection();const change=changeExisting(b);const collect=collectExisting(3,31,2,'20000','cash-new');const f=fixture(b,[change,collect]);const result=reduce(f);
 assert.equal(result.decision,'FEE_SEMANTICS_CANDIDATE_ONLY');assert.equal(result.requiresBaselineCompleteness,true);assert.equal(result.requiresTrustedAuthority,true);assert.equal(result.requiresActorAuthorization,true);assert.equal(result.requiresExternalAdmission,true);assert.equal(result.requiresTransactionalRevalidation,true);assert.equal(result.requiresNativeEvidenceComparison,true);assert.equal(result.validatedEventCount,2);
 assert.deepEqual(result.cycles,[{...subject(),assessmentId:id(31),revision:2,classIds:classes(40,41,42),assessedMinor:'140000',collectedMinor:'140000',dueMinor:'0',creditMinor:'0',status:'PAID'}]);assert.ok(Object.isFrozen(result.cycles[0].classIds));assert.equal(Object.hasOwn(result,'authorized'),false);
});
test('existing unpaid baseline full collection and rejection of partial/overpayment, zero balance and changed assessment',()=>{
 const b=baseline();assert.equal(reduce(fixture(b,[collectExisting()])).cycles[0].status,'PAID');
 for(const amount of ['119999','120001','1'])denied(fixture(b,[collectExisting(1,30,1,amount)]),'FEE_BASELINE_EXACT_DUE');
 denied(fixture(historyCollection(),[collectExisting()]),'FEE_BASELINE_EXACT_DUE');
 denied(fixture(b,[collectExisting(1,90,1)]),'FEE_BASELINE_ASSESSMENT');
});
test('historical cash cannot be erased by reducing price; credit retained, and later increase exact outstanding',()=>{
 const b=historyCollection();const decrease=changeExisting(b,2,30,1,classes(40,41),classes(40));const projected=reduce(fixture(b,[decrease])).cycles[0];assert.equal(projected.status,'CREDIT');assert.equal(projected.creditMinor,'20000');assert.equal(projected.collectedMinor,'120000');
 const increase=changeExisting(b,3,31,2,classes(40),classes(40,41,42));const f=fixture(b,[decrease,increase,collectExisting(4,32,3,'20000','cash-new')]);assert.equal(reduce(f).cycles[0].status,'PAID');
});
test('stale historical quote, class mismatch, wrong tariff fingerprint and out-of-catalog class are fail closed even when journal hashes/signatures valid',()=>{
 const b=baseline(),c=changeExisting(b);for(const edit of [v=>v.payload.quoteDigest=h('b'),v=>v.payload.totalMinor='1',v=>v.payload.tariffDigest=h('b'),v=>v.payload.previousClassIds=classes(40,42)]){const changed=structuredClone(c);edit(changed);denied(fixture(b,[changed]));}
 denied(fixture(b,[changeExisting(b,2,30,1,classes(40,41),classes(40,99))]),'FEE_BASELINE_CATALOG');
});
test('baseline collection already uses a tender reference irrespective of later class revision; ASCII case equivalent and operation UUID collision',()=>{
 const b=historyCollection();const c=changeExisting(b);denied(fixture(b,[c,collectExisting(3,31,2,'20000','CASH-OLD')]),'FEE_BASELINE_EVIDENCE');
 const next=collectExisting(3,31,2,'20000','new');next.operationId=id(200);denied(fixture(b,[c,next]),'FEE_BASELINE_ID_COLLISION');
 denied(fixture(b,[c,collectExisting(3,31,2,'20000','СASH-OLD')]),'FEE_BASELINE_UNSUPPORTED');
});
test('narrow baseline candidate refuses register, unseen subject, inactive cycle, re-entry and historical adjustments',()=>{
 const b=baseline();denied(fixture(b,[register()]),'FEE_BASELINE_UNSUPPORTED');
 const unknown=collectExisting();unknown.subject=subject(60);denied(fixture(b,[unknown]),'FEE_BASELINE_SUBJECT');
 for(const edit of [v=>v.cycles[0].cycleNumber=2,v=>v.cycles[0].cycleStatus='CANCELLED',v=>v.cycles[0].registrationStatus='CANCELLED']){const x=baseline();edit(x);denied(fixture(x));}
 const x=historyCollection();x.cycles[0].collections[0].kind='REFUND';denied(fixture(x),'FEE_BASELINE_UNSUPPORTED');
});
test('baseline contradictions fail before reduction: scope, current projection, duplicate identities, incomplete revisions, quote or chronology',()=>{
 for(const edit of [v=>v.scope.stageId=id(5),v=>v.cycles[0].classIds=classes(40),v=>v.cycles[0].currentAssessmentId=id(99),v=>v.cycles[0].currentRevision=2,v=>v.cycles[0].assessments[0].revision=2,v=>v.cycles[0].assessments[0].quoteDigest=h('b'),v=>v.cycles[0].createdAt=at(3),v=>v.cycles.push(structuredClone(v.cycles[0])),v=>v.catalog.reverse()]){const x=baseline();edit(x);denied(fixture(x));}
 const b=historyCollection();b.cycles[0].collections[0].amountMinor='119999';denied(fixture(b),'FEE_BASELINE_EXACT_DUE');
});
test('baseline must match signed digest and exact snapshot; unsigned/corrupt journal, commitment or noncanonical baseline fail',()=>{
 const f=fixture(baseline(),[collectExisting()]);f.baseline=bytes(historyCollection());denied(f,'FEE_BASELINE_BINDING');
 const f2=fixture();f2.commitment=Buffer.from('bad');denied(f2,'FEE_BASELINE_JOURNAL');
 const f3=fixture();f3.journal=Buffer.from('bad');denied(f3,'FEE_BASELINE_JOURNAL');
 const b=baseline();const raw=Buffer.from(' '+canonical(b));const m={...manifest(),feeBaselineDigest:sha(raw)};const j=build(m);denied({baseline:raw,wire:stageWire(m),journal:bytes(j),commitment:signedCommitment(j,m)},'FEE_BASELINE_NONCANONICAL');
});
test('historical exact collection from earlier assessment contributes to current due; no current live tariff substitution',()=>{
 const b=baseline(),r=b.cycles[0],m={...manifest(),tariff:r.tariff};
 const a={assessmentId:id(29),revision:1,classIds:classes(40),createdAt:at(1),...quote(m,subject().carId,classes(40))};
 r.assessments=[a,{...r.assessments[0],revision:2,createdAt:at(1,2)}];r.currentRevision=2;
 r.collections=[{kind:'COLLECTION',operationId:id(200),assessmentId:id(29),assessmentRevision:1,amountMinor:'100000',tender:'CASH',evidenceRef:'prior',occurredAt:at(1,1),recordedAt:at(1,1)}];
 assert.equal(reduce(fixture(b,[collectExisting(2,30,2,'20000','balance')])).cycles[0].collectedMinor,'120000');
 const stale=collectExisting(2,29,1,'20000','balance');denied(fixture(b,[stale]),'FEE_BASELINE_ASSESSMENT');
});
test('canonical amount strings reject embedded or trailing whitespace despite BigInt permissiveness',()=>{
 const b=baseline();b.cycles[0].tariff.baseMinor='100000\n';denied(fixture(b),'FEE_BASELINE_AMOUNT');
 const x=baseline();x.cycles[0].assessments[0].totalMinor='120000\n';denied(fixture(x),'FEE_BASELINE_AMOUNT');
});
test('more than five regular classes fails; BassRace remains separate and can exceed five total',()=>{
 const b=baseline();b.catalog=Array.from({length:8},(_,i)=>({classId:id(40+i),isBassRace:i>=5}));
 const good=changeExisting(b,2,30,1,classes(40,41),classes(40,41,42,43,44,45,46,47));assert.equal(reduce(fixture(b,[good])).cycles[0].assessedMinor,'240000');
 b.catalog[5].isBassRace=false;denied(fixture(b,[good]),'FEE_BASELINE_CATALOG');
});
test('current assessment must match the signed eligible catalog before a new collection, but retired historical classes remain evidence',()=>{
 const missing=baseline();missing.catalog=missing.catalog.filter(c=>c.classId!==id(41));denied(fixture(missing,[collectExisting()]),'FEE_BASELINE_CATALOG');
 const oversized=baseline(),r=oversized.cycles[0],m={...manifest(),tariff:r.tariff};oversized.catalog=Array.from({length:6},(_,i)=>({classId:id(40+i),isBassRace:false}));r.classIds=classes(40,41,42,43,44,45);Object.assign(r.assessments[0],{classIds:r.classIds,...quote(m,subject().carId,r.classIds)});denied(fixture(oversized,[collectExisting(1,30,1,'200000')]),'FEE_BASELINE_CATALOG');
 oversized.catalog[5].isBassRace=true;assert.equal(reduce(fixture(oversized,[collectExisting(1,30,1,'200000')])).cycles[0].status,'PAID');
 const historical=baseline(),hrow=historical.cycles[0],hm={...manifest(),tariff:hrow.tariff};const oldClass=classes(40,99);hrow.assessments=[{assessmentId:id(29),revision:1,classIds:oldClass,createdAt:at(1),...quote(hm,subject().carId,oldClass)},{...hrow.assessments[0],revision:2,createdAt:at(1,2)}];hrow.currentRevision=2;
 assert.equal(reduce(fixture(historical,[collectExisting(1,30,2)])).cycles[0].status,'PAID');
});
test('baseline byte mutation during pin verification cannot replace the signed private snapshot',()=>{
 const b=baseline(),f=fixture(b,[collectExisting()]),input=Buffer.from(f.baseline),key=generateKeyPairSync('ed25519'),der=key.publicKey.export({type:'spki',format:'der'});
 const m={...f.m,centralSignerKeyId:fp(key.publicKey)},j=build(m,[collectExisting()]),wire=signVenueFeeManifestV2(m,key.privateKey),commitment=signedCommitment(j,m);
 const pin={publicKey:key.publicKey,fingerprint:m.centralSignerKeyId};
 Object.defineProperty(key.publicKey,'export',{value:()=>{input.fill(0);return der;}});
 const result=checkVenueFeeBaselineSemanticsV2(input,bytes(j),wire,pin,commitment,devicePin);assert.equal(result.cycles[0].status,'PAID');assert.equal(input[0],0);
});
test('differential against actual online quoteEntryFee and entryFeeBalance for frozen policies and minor-unit transitions',async(t)=>{
 const {readFileSync}=await import('node:fs'),{createRequire}=await import('node:module'),require=createRequire(import.meta.url),ts=require('typescript');
 const modules=new Map();
 function load(path){
  if(modules.has(path))return modules.get(path);
  const source=readFileSync(new URL('../../src/'+path,import.meta.url),'utf8');
  const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const exports={},localRequire=name=>name==='./registration-class-numbering'?load('registrations/registration-class-numbering.ts'):name==='../common/bassrace-class'?load('common/bassrace-class.ts'):require(name);
  new Function('require','exports',compiled)(localRequire,exports);modules.set(path,exports);return exports;
 }
 const {quoteEntryFee}=load('registrations/entry-fee-quote.ts'),{entryFeeBalance}=load('entry-fees/entry-fee-balance.ts');
 const ratesList=[[0,0],[0,10],[100,0],[100,50],[100000,20000],[9007199254740991,0]];
 let compared=0;
 for(const [baseMinor,additionalClassMinor] of ratesList)for(const source of ['COUNTRY','STAGE'])for(const count of [1,2,3]){
  const b=baseline(),r=b.cycles[0],t=r.tariff={...r.tariff,baseMinor:String(baseMinor),additionalClassMinor:String(additionalClassMinor),source,stageId:source==='STAGE'?manifest().stageId:null},m={...manifest(),tariff:t};
  const policy={kind:source,id:t.versionId,revision:t.revision,countryCode:m.hostCountryCode,currency:{code:m.currencyCode,exponent:m.currencyExponent},enabled:true,baseMinor,additionalClassMinor,...(source==='STAGE'?{stageId:m.stageId}:{})};
  const oracle=ids=>quoteEntryFee({stageId:m.stageId,seasonId:m.seasonId,carId:r.subject.carId,seriesCode:m.seriesCode,hostCountryCode:m.hostCountryCode,currency:policy.currency,classIds:ids,eligibleClasses:b.catalog.map(c=>({classId:c.classId,stageId:m.stageId,isEligible:true})),...(source==='STAGE'?{stagePolicy:policy}:{countryPolicy:policy})});
  const first=oracle(classes(40,41));Object.assign(r.assessments[0],{totalMinor:String(first.totalMinor),quoteDigest:first.digest});
  if(first.totalMinor>0){r.collections=[{kind:'COLLECTION',operationId:id(220),assessmentId:id(30),assessmentRevision:1,amountMinor:String(first.totalMinor),tender:'CARD',evidenceRef:'already-collected',occurredAt:at(1,1),recordedAt:at(1,1)}];}
  const ids=Array.from({length:count},(_,i)=>id(40+i));if(count===2)ids[1]=id(42);
  const next=oracle(ids),event=changeExisting(b,2,30,1,classes(40,41),ids);assert.equal(event.payload.quoteDigest,next.digest);
  const actual=reduce(fixture(b,[event])).cycles[0],expected=entryFeeBalance(BigInt(next.totalMinor),BigInt(first.totalMinor));
  for(const field of ['status','assessedMinor','collectedMinor','dueMinor','creditMinor'])assert.equal(actual[field],expected[field]);compared++;
  if(expected.dueMinor!=='0'){const c=collectExisting(3,31,2,expected.dueMinor,'additional');const paid=reduce(fixture(b,[event,c])).cycles[0];assert.equal(paid.status,'PAID');compared++;}
 }
 assert.ok(compared>=36);t.diagnostic('Compared '+compared+' online quote/balance projections');
});
test('signed new collections refuse card and other tender but a historical recorded tender remains read-only evidence',()=>{
 for(const tender of ['CASH','BANK_TRANSFER']){const b=baseline(),c=collectExisting(1);c.payload.tender=tender;assert.equal(reduce(fixture(b,[c])).cycles[0].status,'PAID');}
 for(const tender of ['CARD','OTHER']){const b=baseline(),c=collectExisting(1);c.payload.tender=tender;denied(fixture(b,[c]),'FEE_BASELINE_JOURNAL');}
 const b=historyCollection();b.cycles[0].collections[0].tender='CARD';const c=changeExisting(b);const result=reduce(fixture(b,[c]));assert.equal(result.cycles[0].collectedMinor,'120000');assert.equal(result.decision,'FEE_SEMANTICS_CANDIDATE_ONLY');
});
test('a later class change cannot predate the preceding collection or assessment on the same cycle',()=>{
 const b=baseline(),c=collectExisting(1),next=changeExisting(b,2);next.occurredAt=at(3,0);
 denied(fixture(b,[c,next]),'FEE_BASELINE_TIME');
});
