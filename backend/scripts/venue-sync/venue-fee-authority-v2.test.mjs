import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync} from 'node:crypto';
import {encodeVenueFeeManifestV2} from './venue-fee-manifest-v2.mjs';
import {signVenueFeeManifestV2,venueFeeSignerFingerprint} from './venue-fee-signature-v2.mjs';
import {checkVenueFeeManifestAuthorityV2,planVenueFeeReturnV2} from './venue-fee-authority-v2.mjs';

// Synthetic in-memory keys only. No issuance, installation, DB or network.
const signer=generateKeyPairSync('ed25519'),otherSigner=generateKeyPairSync('ed25519');
const pin={publicKey:signer.publicKey,fingerprint:venueFeeSignerFingerprint(signer.publicKey)};
const h=c=>c.repeat(64),id=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const at=(day)=>`2027-01-${String(day).padStart(2,'0')}T00:00:00.000Z`;
const m=()=>({protocolId:'USD_VENUE_STAGE_FEE_V2',schemaVersion:2,authorityId:id(1),epoch:1,packageId:id(2),stageId:id(3),seasonId:id(4),seriesCode:'EU_INT',hostCountryCode:'BY',currencyCode:'BYN',currencyExponent:2,centralSignerKeyId:pin.fingerprint,deviceSigningKeyFingerprint:h('b'),deviceEncryptionKeyFingerprint:h('c'),issuedAt:at(2),operationNotAfter:at(4),returnNotAfter:at(20),schedule:{calendarDate:'2027-01-03',localTime:'10:00',timeZone:'Europe/Minsk',startsAt:'2027-01-03T07:00:00.000Z'},sportRosterDigest:h('d'),feeBaselineDigest:h('e'),tariff:{versionId:id(5),revision:1,source:'STAGE',stageId:id(3),hostCountryCode:'BY',currencyCode:'BYN',currencyExponent:2,enabled:true,baseMinor:'200000',additionalClassMinor:'100000',digest:h('f')},admissionRulesVersion:'2027.1',capability:{operations:['CLASS_CHANGE','COLLECT','REGISTER'],actorGrantDigest:h('1')},capabilityDigest:h('2'),previousAckHash:null,compatibleKit:{minimum:'2.0.0',maximum:'2.2.0',apiContractVersion:2}});
const digest=v=>createHash('sha256').update(encodeVenueFeeManifestV2(v)).digest('hex');
const wire=v=>signVenueFeeManifestV2(v,signer.privateKey);
const trusted=(v=m(),phase='DEVICE_CONFIRMED',now=at(3))=>({
 clock:{status:'TRUSTED',now},
 device:{signingFingerprint:v.deviceSigningKeyFingerprint,encryptionFingerprint:v.deviceEncryptionKeyFingerprint},
 authority:{authorityId:v.authorityId,epoch:v.epoch,packageId:v.packageId,stageId:v.stageId,seasonId:v.seasonId,seriesCode:v.seriesCode,hostCountryCode:v.hostCountryCode,currencyCode:v.currencyCode,currencyExponent:v.currencyExponent,deviceSigningKeyFingerprint:v.deviceSigningKeyFingerprint,deviceEncryptionKeyFingerprint:v.deviceEncryptionKeyFingerprint,centralSignerKeyId:v.centralSignerKeyId,manifestSha256:digest(v),sportRosterDigest:v.sportRosterDigest,feeBaselineDigest:v.feeBaselineDigest,tariffVersionId:v.tariff.versionId,tariffRevision:v.tariff.revision,tariffDigest:v.tariff.digest,actorGrantDigest:v.capability.actorGrantDigest,capabilityDigest:v.capabilityDigest,previousAckHash:v.previousAckHash,phase,revoked:false,returnRecord:null},
 stageLock:{stageId:v.stageId,authorityId:v.authorityId,epoch:v.epoch},
});
const record=(status,commitment=candidate())=>({status,commitment,commitProofId:status==='VALIDATED'?null:id(30),ackSha256:status==='ACKED'?h('6'):null});
const candidate=(v=m())=>({authorityId:v.authorityId,epoch:v.epoch,stageId:v.stageId,seasonId:v.seasonId,seriesCode:v.seriesCode,deviceSigningKeyFingerprint:v.deviceSigningKeyFingerprint,manifestSha256:digest(v),feeBaselineDigest:v.feeBaselineDigest,capabilityDigest:v.capabilityDigest,contentSha256:h('7'),terminalEventHash:h('8'),eventCount:10});
const use=(ctx=trusted(),mode='OPERATE',v=m())=>checkVenueFeeManifestAuthorityV2(wire(v),pin,ctx,mode);
const ret=(ctx=trusted(m(),'SEALED',at(5)),proof=candidate(),v=m())=>planVenueFeeReturnV2(wire(v),pin,ctx,proof);
const bad=fn=>assert.throws(fn,{name:'VenueFeeAuthorityError'});

test('current exact authority, preauthenticated device and trustworthy clock only allow proceeding to separate local checks',()=>{
 const v=m(),t=trusted(v);const result=use(t,'OPERATE',v);assert.equal(result.decision,'CHECK_LOCAL_OPERATION');assert.equal(result.manifestSha256,digest(v));assert.ok(Object.isFrozen(result));assert.equal(Object.hasOwn(result,'authorized'),false);
 assert.equal(use(trusted(v,'ISSUED'),'IMPORT',v).decision,'CHECK_LOCAL_IMPORT');
 assert.equal(use(trusted(v,'DEVICE_CONFIRMED'),'IMPORT',v).decision,'CHECK_EXISTING_LOCAL_IMPORT_ONLY');
});
test('signature pin remains independent; malicious wire, wholly different authentic signer or missing trust fail closed',()=>{
 const v=m(),w=wire(v),t=trusted(v);const e=JSON.parse(w);e.signature=e.signature.slice(0,-1)+(e.signature.endsWith('A')?'B':'A');
 bad(()=>checkVenueFeeManifestAuthorityV2(Buffer.from(JSON.stringify(e)),pin,t,'OPERATE'));
 const foreign={...v,centralSignerKeyId:venueFeeSignerFingerprint(otherSigner.publicKey)};
 bad(()=>checkVenueFeeManifestAuthorityV2(signVenueFeeManifestV2(foreign,otherSigner.privateKey),pin,t,'OPERATE'));
 for(const c of [undefined,null,{}, {clock:t.clock,device:t.device,authority:t.authority}, {...t,device:undefined}, {...t,clock:null}])bad(()=>checkVenueFeeManifestAuthorityV2(w,pin,c,'OPERATE'));
});
test('exact manifest hash remains mandatory even when another manifest has valid central signature and identical authority ID',()=>{
 const v=m(),t=trusted(v);for(const edit of [x=>x.packageId=id(20),x=>x.tariff.baseMinor='1',x=>x.operationNotAfter=at(3),x=>x.schedule={...x.schedule,localTime:'11:00',startsAt:'2027-01-03T08:00:00.000Z'}]){const changed=m();edit(changed);bad(()=>use(t,'OPERATE',changed));}
});
test('wrong trusted identity, catalog/fee digest, signer, own keys and stage-lock pointer all reject an otherwise valid envelope',()=>{
 for(const [field,value] of Object.entries({authorityId:id(20),epoch:2,packageId:id(21),stageId:id(22),seasonId:id(23),seriesCode:'RU',hostCountryCode:'RU',currencyCode:'RUB',currencyExponent:0,deviceSigningKeyFingerprint:h('9'),deviceEncryptionKeyFingerprint:h('9'),centralSignerKeyId:h('9'),manifestSha256:h('9'),sportRosterDigest:h('9'),feeBaselineDigest:h('9'),tariffVersionId:id(24),tariffRevision:2,tariffDigest:h('9'),actorGrantDigest:h('9'),capabilityDigest:h('9'),previousAckHash:h('9')})){const t=trusted();t.authority[field]=value;bad(()=>use(t));}
 for(const [field,value] of Object.entries({stageId:id(26),authorityId:id(27),epoch:2})){const t=trusted();t.stageLock[field]=value;bad(()=>use(t));}
 for(const field of ['signingFingerprint','encryptionFingerprint']){const t=trusted();t.device[field]=h('9');bad(()=>use(t));}
 const t=trusted();delete t.authority.manifestSha256;bad(()=>use(t));
 const zero=m();zero.currencyCode='JPY';zero.currencyExponent=0;zero.tariff.currencyCode='JPY';zero.tariff.currencyExponent=0;const wrongZero=trusted(zero);wrongZero.authority.currencyExponent=-0;bad(()=>use(wrongZero,'OPERATE',zero));
});
test('strict inputs reject accessors, inherited/unknown fields and invalid trusted clock, with no exception details leaked',()=>{
 for(const clock of [{status:'SUSPECT',now:at(3)},{status:'TRUSTED',now:NaN},{status:'TRUSTED',now:'2027-01-03T00:00:00Z'},{status:'TRUSTED',now:'2027-02-31T00:00:00.000Z'},{status:'TRUSTED',now:'2027-01-03T05:00:00.000+05:00'},null]) bad(()=>use({...trusted(),clock}));
 const t=trusted();Object.defineProperty(t.device,'signingFingerprint',{get(){throw Error('private data')},enumerable:true});bad(()=>use(t));bad(()=>use({...trusted(),unknown:true}));bad(()=>use({...trusted(),device:Object.create(trusted().device)}));bad(()=>use(trusted(),'RETURN'));
});
test('local operation window is half-open and phase/unknown/revoked/return state never permits local operation',()=>{
 assert.equal(use(trusted(m(),'DEVICE_CONFIRMED',at(2))).decision,'CHECK_LOCAL_OPERATION');
 for(const now of [at(1),at(4),at(5),at(20)])bad(()=>use(trusted(m(),'DEVICE_CONFIRMED',now)));
 for(const phase of ['PREPARING','ISSUED','SEALED','RETURN_VALIDATED','APPLIED','ACKED','CLOSED','RECONCILIATION_REQUIRED','UNKNOWN'])bad(()=>use(trusted(m(),phase)));
 const t=trusted();t.authority.revoked=true;bad(()=>use(t));t.authority.revoked='false';bad(()=>use(t));
 const pending=trusted();pending.authority.returnRecord=record('VALIDATED');bad(()=>use(pending));
});
test('later epoch requires exact predecessor and current stage pointer, old epoch cannot be re-used',()=>{
 const v={...m(),epoch:2,authorityId:id(10),packageId:id(11),previousAckHash:h('a')},ctx=trusted(v);
 assert.equal(use(ctx,'OPERATE',v).decision,'CHECK_LOCAL_OPERATION');bad(()=>use(trusted(),'OPERATE',v));
 ctx.authority.previousAckHash=h('9');bad(()=>use(ctx,'OPERATE',v));
});
test('new sealed return before return expiry only permits validation plan, never authorization or ACK',()=>{
 const v=m(),x=candidate(v),r=ret(trusted(v,'SEALED',at(5)),x,v);assert.deepEqual(r,{decision:'VALIDATE_RETURN_ONLY',manifestSha256:digest(v),contentSha256:x.contentSha256});assert.ok(Object.isFrozen(r));
 for(const phase of ['ISSUED','DEVICE_CONFIRMED','PREPARING','RECONCILIATION_REQUIRED','CLOSED','UNKNOWN'])bad(()=>ret(trusted(v,phase,at(5)),x,v));
 for(const now of [at(1),at(20),at(21)])bad(()=>ret(trusted(v,'SEALED',now),x,v));
 const z=trusted(v,'SEALED',at(5));z.authority.revoked=true;bad(()=>ret(z,x,v));
});
test('return proof is exact scope and canonical content commitment, not ciphertext identity or partial stream',()=>{
 for(const [field,value] of Object.entries({authorityId:id(9),epoch:2,stageId:id(9),seasonId:id(9),seriesCode:'RU',deviceSigningKeyFingerprint:h('9'),manifestSha256:h('9'),feeBaselineDigest:h('9'),capabilityDigest:h('9'),contentSha256:'bad',terminalEventHash:'bad',eventCount:-1})){bad(()=>ret(undefined,{...candidate(),[field]:value}));}
 for(const field of ['contentSha256','terminalEventHash'])for(const suffix of ['\n','\r','\u2028','\u2029'])bad(()=>ret(undefined,{...candidate(),[field]:h('9')+suffix}));
 for(const count of [NaN,Infinity,-0,1.5,25001])bad(()=>ret(undefined,{...candidate(),eventCount:count}));
 for(const proof of [null,{}, {...candidate(),ciphertextSha256:h('9')},{...candidate(),partial:true}])bad(()=>ret(undefined,proof));
 assert.equal(ret(undefined,{...candidate(),eventCount:0}).decision,'VALIDATE_RETURN_ONLY');
});
test('only a durable exact return commitment paired with correct state is idempotent, including retry after expiry but never new writes',()=>{
 const v=m(),x=candidate(v);
 for(const [phase,status,decision,now] of [['RETURN_VALIDATED','VALIDATED','RECHECK_VALIDATED_RETURN_ONLY',at(5)],['APPLIED','APPLIED','RESUME_FINALIZATION_ONLY',at(21)],['ACKED','ACKED','LOAD_STORED_ACK_ONLY',at(21)]]){
  const t=trusted(v,phase,now);t.authority.returnRecord=record(status,{...x});const plan=ret(t,x,v);assert.equal(plan.decision,decision);if(status==='VALIDATED')assert.equal(Object.hasOwn(plan,'commitProofId'),false);else assert.equal(plan.commitProofId,id(30));if(status==='ACKED')assert.equal(plan.ackSha256,h('6'));else assert.equal(Object.hasOwn(plan,'ackSha256'),false);
  for(const field of ['contentSha256','terminalEventHash','eventCount'])bad(()=>ret(t,{...x,[field]:field==='eventCount'?11:h('9')},v));
  const missing=structuredClone(t);missing.authority.returnRecord=null;bad(()=>ret(missing,x,v));
  const wrong=structuredClone(t);wrong.authority.returnRecord.status=status==='ACKED'?'APPLIED':'ACKED';bad(()=>ret(wrong,x,v));
  const broken=structuredClone(t);broken.authority.returnRecord.commitment.stageId=id(9);bad(()=>ret(broken,x,v));
  const rev=structuredClone(t);rev.authority.revoked=true;bad(()=>ret(rev,x,v));
  const wrongProof=structuredClone(t);wrongProof.authority.returnRecord.commitProofId=status==='VALIDATED'?id(30):null;bad(()=>ret(wrongProof,x,v));
  const wrongAck=structuredClone(t);wrongAck.authority.returnRecord.ackSha256=status==='ACKED'?null:h('6');bad(()=>ret(wrongAck,x,v));
  const missingProof=structuredClone(t);delete missingProof.authority.returnRecord.commitProofId;bad(()=>ret(missingProof,x,v));
  for(const field of ['commitProofId','ackSha256'])if(t.authority.returnRecord[field]!==null){const malformed=structuredClone(t);malformed.authority.returnRecord[field]+='\n';bad(()=>ret(malformed,x,v));}
 }
 const s=trusted(v,'SEALED',at(5));s.authority.returnRecord=record('APPLIED',x);bad(()=>ret(s,x,v));
 const expired=trusted(v,'RETURN_VALIDATED',at(20));expired.authority.returnRecord=record('VALIDATED',x);bad(()=>ret(expired,x,v));
});
test('closed/archive or mismatched pointer stays closed even on exact already-applied hash; archive recovery is a separate protocol',()=>{
 const t=trusted(m(),'ACKED',at(21)),x=candidate();t.authority.returnRecord=record('ACKED',x);t.stageLock.authorityId=id(8);bad(()=>ret(t,x));t.stageLock.authorityId=id(1);t.authority.phase='CLOSED';bad(()=>ret(t,x));
});

test('Proxy trust snapshots and return commitments reject without invoking any reflective or access trap',()=>{
 let traps=0;const trap=()=>{traps++;throw new Error('trap must not execute')};
 const proxy=target=>new Proxy(target,{get:trap,getPrototypeOf:trap,ownKeys:trap,getOwnPropertyDescriptor:trap,has:trap});
 bad(()=>use(proxy(trusted())));
 for(const field of ['authority','clock','device','stageLock']){const t=trusted();t[field]=proxy(t[field]);bad(()=>use(t));}
 bad(()=>ret(undefined,proxy(candidate())));
 for(const field of ['returnRecord','commitment']){const t=trusted(m(),'RETURN_VALIDATED',at(5));t.authority.returnRecord=record('VALIDATED');if(field==='returnRecord')t.authority.returnRecord=proxy(t.authority.returnRecord);else t.authority.returnRecord.commitment=proxy(t.authority.returnRecord.commitment);bad(()=>ret(t));}
 const t=Proxy.revocable(trusted(),{});t.revoke();bad(()=>use(t.proxy));
 assert.equal(traps,0);
});
