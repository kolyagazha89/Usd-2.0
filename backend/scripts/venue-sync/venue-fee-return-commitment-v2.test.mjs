import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {verifyVenueFeeReturnCommitmentV2,MAX_RETURN_COMMITMENT_BYTES,MAX_SIGNED_RETURN_COMMITMENT_BYTES,MAX_RETURN_JOURNAL_BYTES} from './venue-fee-return-commitment-v2.mjs';
import {signVenueFeeManifestV2} from './venue-fee-signature-v2.mjs';
import {encodeVenueFeeManifestV2} from './venue-fee-manifest-v2.mjs';
import {planVenueFeeReturnV2} from './venue-fee-authority-v2.mjs';

// Synthetic independent oracle. The fixture journal bytes are opaque: this is
// deliberately not a semantic parser or a real event signature / seal issuer.
const PURPOSE='USD_VENUE_RETURN_FEE_V2_COMMITMENT';
const DOMAIN=Buffer.from('USD\0USD_VENUE_RETURN_FEE_V2_COMMITMENT\0schema=3\0envelope=1\0Ed25519\0','ascii');
const device=generateKeyPairSync('ed25519'),central=generateKeyPairSync('ed25519'),other=generateKeyPairSync('ed25519');
const fp=key=>createHash('sha256').update(key.export({type:'spki',format:'der'})).digest('hex');
const h=c=>c.repeat(64),id=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const pin={publicKey:device.publicKey,fingerprint:fp(device.publicKey)};
const expected=()=>({authorityId:id(1),epoch:2,stageId:id(2),seasonId:id(3),seriesCode:'EU_INT',deviceSigningKeyFingerprint:pin.fingerprint,manifestSha256:h('a'),feeBaselineDigest:h('b'),capabilityDigest:h('c'),centralSignerKeyId:fp(central.publicKey),deviceEncryptionKeyFingerprint:h('d')});
const evidence=()=>({canonicalBytes:Buffer.from('[{"fixture":1},{"fixture":2}]','utf8'),terminalEventHash:h('e'),eventCount:2});
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
function commitment(e=expected(),j=evidence()) {const {centralSignerKeyId:_,deviceEncryptionKeyFingerprint:__,...bindings}=e;return {...bindings,contentSha256:digest(j.canonicalBytes),terminalEventHash:j.terminalEventHash,eventCount:j.eventCount,journalByteLength:j.canonicalBytes.length,sealed:true};}
const canonical=v=>Buffer.from(JSON.stringify(Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]]))),'utf8');
function frame(bytes,domain=DOMAIN){const n=Buffer.alloc(4);n.writeUInt32BE(bytes.length);return Buffer.concat([domain,n,bytes]);}
function envelope(bytes,signature){return Buffer.from(JSON.stringify({algorithm:'Ed25519',commitment:bytes.toString('base64url'),envelopeVersion:1,purpose:PURPOSE,schemaVersion:3,signature:signature.toString('base64url')}),'utf8');}
const rawSigned=(bytes,key=device.privateKey,domain=DOMAIN)=>envelope(bytes,sign(null,frame(bytes,domain),key));
const wire=(v=commitment(),key=device.privateKey)=>rawSigned(canonical(v),key);
const verify=(w=wire(),p=pin,e=expected(),j=evidence())=>verifyVenueFeeReturnCommitmentV2(w,p,e,j);
const bad=fn=>assert.throws(fn,{name:'VenueFeeReturnCommitmentError'});
function output(v=commitment()){const {journalByteLength:_,sealed:__,...c}=v;return c;}

test('exact independently signed canonical wire binds immutable scope and actual ordered bytes, returns planner-compatible frozen commitment only',()=>{
 const w=wire(),result=verify(w);assert.deepEqual(result,output());assert.ok(Object.isFrozen(result));assert.equal(Object.hasOwn(result,'authorized'),false);assert.equal(Object.hasOwn(result,'ack'),false);assert.ok(w.length<=MAX_SIGNED_RETURN_COMMITMENT_BYTES);assert.ok(canonical(commitment()).length<=MAX_RETURN_COMMITMENT_BYTES);assert.deepEqual(verify(Buffer.from(w)),result);
});
test('wrong or absent device pin / central signer / unrelated public key / legacy domain reject even valid signatures',()=>{
 const w=wire(),e=expected();for(const p of [null,{}, {publicKey:device.privateKey,fingerprint:pin.fingerprint}, {publicKey:other.publicKey,fingerprint:fp(other.publicKey)},{publicKey:device.publicKey,fingerprint:fp(other.publicKey)},{...pin,keyFromWire:true}])bad(()=>verify(w,p,e));
 const foreign=commitment();foreign.deviceSigningKeyFingerprint=fp(other.publicKey);bad(()=>verify(wire(foreign,other.privateKey),{publicKey:other.publicKey,fingerprint:fp(other.publicKey)},e));
 const centralCommitment={...commitment(),deviceSigningKeyFingerprint:fp(central.publicKey)};const centralExpected={...e,deviceSigningKeyFingerprint:fp(central.publicKey)};bad(()=>verify(wire(centralCommitment,central.privateKey),{publicKey:central.publicKey,fingerprint:fp(central.publicKey)},centralExpected));
 const sameEncryption={...e,deviceEncryptionKeyFingerprint:pin.fingerprint};bad(()=>verify(w,pin,sameEncryption));
 for(const prefix of ['USD\0USD_VENUE_STAGE_FEE_V2\0schema=2\0envelope=1\0Ed25519\0','USD\0USD_VENUE_RETURN_FEE_V2\0schema=3\0envelope=1\0Ed25519\0','USD\0USD_VENUE_RETURN_FEE_V2_COMMITMENT\0schema=2\0envelope=1\0Ed25519\0','legacy'])bad(()=>verify(rawSigned(canonical(commitment()),device.privateKey,Buffer.from(prefix))));
});
test('all valid device-signed substitutions fail against independently expected authority, epoch, stage, scope, manifest and digests',()=>{
 for(const [field,value] of Object.entries({authorityId:id(8),epoch:3,stageId:id(9),seasonId:id(10),seriesCode:'RU',deviceSigningKeyFingerprint:h('7'),manifestSha256:h('7'),feeBaselineDigest:h('7'),capabilityDigest:h('7')}))bad(()=>verify(wire({...commitment(),[field]:value})));
 for(const field of Object.keys(expected())){const e=expected();delete e[field];bad(()=>verify(wire(),pin,e));}
 bad(()=>verify(wire(),pin,{...expected(),unknown:true}));
});
test('actual canonical byte hash and size are checked, equal length reordered rows, truncated data, partial chain/count and changed terminal hash fail',()=>{
 const j=evidence(),w=wire();bad(()=>verify(w,pin,expected(),{...j,canonicalBytes:Buffer.from('[{"fixture":2},{"fixture":1}]')}));
 bad(()=>verify(w,pin,expected(),{...j,canonicalBytes:j.canonicalBytes.subarray(0,-1)}));
 bad(()=>verify(w,pin,expected(),{...j,terminalEventHash:h('f')}));bad(()=>verify(w,pin,expected(),{...j,eventCount:1}));
 for(const j2 of [null,{}, {...j,partial:true},{...j,canonicalBytes:'same bytes'},{...j,canonicalBytes:Buffer.alloc(0)},{...j,canonicalBytes:Buffer.allocUnsafe(MAX_RETURN_JOURNAL_BYTES+1)}])bad(()=>verify(w,pin,expected(),j2));
 for(const change of [{contentSha256:h('f')},{journalByteLength:j.canonicalBytes.length+1},{terminalEventHash:h('f')},{eventCount:3},{sealed:false}])bad(()=>verify(wire({...commitment(),...change})));
});
test('malformed bounds, exact fields, type ambiguity and empty-but-valid complete commitment',()=>{
 for(const delta of [{eventCount:-1},{eventCount:-0},{eventCount:25001},{eventCount:1.5},{eventCount:'2'},{journalByteLength:0},{journalByteLength:MAX_RETURN_JOURNAL_BYTES+1},{epoch:0},{epoch:2147483648},{epoch:2.5},{authorityId:'bad'},{stageId:id(1)},{seriesCode:'eu_int'},{contentSha256:h('f')+'\n'},{terminalEventHash:h('f').toUpperCase()},{rawTable:'Receipt'},{sealed:'true'}])bad(()=>verify(wire({...commitment(),...delta})));
 const j={canonicalBytes:Buffer.from('[]'),eventCount:0,terminalEventHash:h('0')};assert.deepEqual(verify(wire(commitment(expected(),j)),pin,expected(),j),output(commitment(expected(),j)));
});
test('canonical bounded signed transport rejects duplicate keys, alternate escapes/number encodings, outer order, embedded keys, malformed UTF-8 and base64',()=>{
 const v=commitment(),m=canonical(v),w=wire(v),s=w.toString();const outer=JSON.parse(w);
 for(const bytes of [Buffer.concat([Buffer.from(' '),m]),Buffer.from(m.toString().replace('"epoch":2','"epoch":2,"epoch":2')),Buffer.from(m.toString().replace('"epoch":2','"epoch":2.0')),Buffer.from(m.toString().replace('EU_INT','E\\u0055_INT')),Buffer.from([0xff]),Buffer.alloc(MAX_RETURN_COMMITMENT_BYTES+1)])bad(()=>verify(rawSigned(bytes)));
 for(const change of [{algorithm:'RSA'},{purpose:'USD_VENUE_RETURN_FEE_V2'},{schemaVersion:2},{envelopeVersion:2},{publicKey:'fake'},{signature:outer.signature+'='},{commitment:outer.commitment+'='},{signature:'short'},{commitment:''}])bad(()=>verify(Buffer.from(JSON.stringify({...outer,...change}))));
 for(const bytes of [Buffer.from(' '+s),Buffer.from(s.replace('"schemaVersion":3','"schemaVersion":3,"schemaVersion":3')),Buffer.from(s.replace('"schemaVersion":3','"schemaVersion":3.0')),Buffer.from([0xff]),Buffer.from([0xef,0xbb,0xbf,...w]),Buffer.alloc(MAX_SIGNED_RETURN_COMMITMENT_BYTES+1),Buffer.from(JSON.stringify({signature:outer.signature,...outer})),s])bad(()=>verify(bytes));
 const altered=Buffer.from(outer.signature,'base64url');altered[0]^=1;bad(()=>verify(envelope(m,altered)));
});
test('Proxy, accessors and spoofed pin export do not run input traps or substitute signing identity',()=>{
 let traps=0;const trap=()=>{traps++;throw Error('must not execute')};const proxy=x=>new Proxy(x,{get:trap,getPrototypeOf:trap,ownKeys:trap,getOwnPropertyDescriptor:trap,has:trap});
 bad(()=>verify(proxy(wire())));bad(()=>verify(wire(),proxy(pin)));bad(()=>verify(wire(),{...pin,publicKey:proxy(device.publicKey)}));bad(()=>verify(wire(),pin,proxy(expected())));bad(()=>verify(wire(),pin,expected(),proxy(evidence())));bad(()=>verify(wire(),pin,expected(),{...evidence(),canonicalBytes:proxy(evidence().canonicalBytes)}));
 const wrong=expected();Object.defineProperty(wrong,'epoch',{get:trap,enumerable:true});bad(()=>verify(wire(),pin,wrong));const revoked=Proxy.revocable(expected(),{});revoked.revoke();bad(()=>verify(wire(),pin,revoked.proxy));assert.equal(traps,0);
 const rogue=generateKeyPairSync('ed25519');Object.defineProperty(rogue.publicKey,'export',{value:()=>device.publicKey.export({type:'spki',format:'der'})});bad(()=>verify(wire(commitment(),rogue.privateKey),{publicKey:rogue.publicKey,fingerprint:pin.fingerprint}));
});

test('trusted scope and journal proof bytes are snapshotted before callbacks in provided native key export',()=>{
 const e=expected(),j=evidence(),rogue=generateKeyPairSync('ed25519'),rogueFp=fp(rogue.publicKey),der=rogue.publicKey.export({type:'spki',format:'der'}),forged={...commitment(),deviceSigningKeyFingerprint:rogueFp};
 Object.defineProperty(rogue.publicKey,'export',{value:()=>{e.deviceSigningKeyFingerprint=rogueFp;return der;}});
 bad(()=>verify(wire(forged,rogue.privateKey),{publicKey:rogue.publicKey,fingerprint:rogueFp},e,j));
 const authentic=generateKeyPairSync('ed25519'),authenticFp=fp(authentic.publicKey),authenticDer=authentic.publicKey.export({type:'spki',format:'der'}),e2={...expected(),deviceSigningKeyFingerprint:authenticFp},j2=evidence();
 const wrongJournal={...j2,canonicalBytes:Buffer.from('[{"fixture":2},{"fixture":1}]')};
 Object.defineProperty(authentic.publicKey,'export',{value:()=>{wrongJournal.canonicalBytes.copy(j2.canonicalBytes);return authenticDer;}});
 bad(()=>verify(wire(commitment(e2,wrongJournal),authentic.privateKey),{publicKey:authentic.publicKey,fingerprint:authenticFp},e2,j2));
});


test('verified device commitment enters existing dormant planner only as validate-only with actual independently signed stage manifest',()=>{
 const m={protocolId:'USD_VENUE_STAGE_FEE_V2',schemaVersion:2,authorityId:id(1),epoch:2,packageId:id(4),stageId:id(2),seasonId:id(3),seriesCode:'EU_INT',hostCountryCode:'BY',currencyCode:'BYN',currencyExponent:2,centralSignerKeyId:fp(central.publicKey),deviceSigningKeyFingerprint:pin.fingerprint,deviceEncryptionKeyFingerprint:h('d'),issuedAt:'2027-01-02T00:00:00.000Z',operationNotAfter:'2027-01-04T00:00:00.000Z',returnNotAfter:'2027-01-20T00:00:00.000Z',schedule:{calendarDate:'2027-01-03',localTime:'10:00',timeZone:'Europe/Minsk',startsAt:'2027-01-03T07:00:00.000Z'},sportRosterDigest:h('1'),feeBaselineDigest:h('b'),tariff:{versionId:id(5),revision:1,source:'STAGE',stageId:id(2),hostCountryCode:'BY',currencyCode:'BYN',currencyExponent:2,enabled:true,baseMinor:'200000',additionalClassMinor:'100000',digest:h('f')},admissionRulesVersion:'2027.1',capability:{operations:['CLASS_CHANGE','COLLECT','REGISTER'],actorGrantDigest:h('2')},capabilityDigest:h('c'),previousAckHash:h('3'),compatibleKit:{minimum:'2.0.0',maximum:'2.2.0',apiContractVersion:2}};
 const centralPin={publicKey:central.publicKey,fingerprint:fp(central.publicKey)},manifestWire=signVenueFeeManifestV2(m,central.privateKey),manifestSha256=digest(encodeVenueFeeManifestV2(m)),e={...expected(),manifestSha256},j=evidence();
 const c=verify(wire(commitment(e,j)),pin,e,j);
 const t={clock:{status:'TRUSTED',now:'2027-01-05T00:00:00.000Z'},device:{signingFingerprint:m.deviceSigningKeyFingerprint,encryptionFingerprint:m.deviceEncryptionKeyFingerprint},authority:{...e,packageId:m.packageId,hostCountryCode:m.hostCountryCode,currencyCode:m.currencyCode,currencyExponent:m.currencyExponent,sportRosterDigest:m.sportRosterDigest,tariffVersionId:m.tariff.versionId,tariffRevision:m.tariff.revision,tariffDigest:m.tariff.digest,actorGrantDigest:m.capability.actorGrantDigest,previousAckHash:m.previousAckHash,phase:'SEALED',revoked:false,returnRecord:null},stageLock:{stageId:m.stageId,authorityId:m.authorityId,epoch:m.epoch}};
 assert.deepEqual(planVenueFeeReturnV2(manifestWire,centralPin,t,c),{decision:'VALIDATE_RETURN_ONLY',manifestSha256,contentSha256:c.contentSha256});
});

test('fixed public-only detached return golden vector (synthetic private keys discarded)',async()=>{
 const {readFileSync}=await import('node:fs'),{createPublicKey}=await import('node:crypto');const f=JSON.parse(readFileSync(new URL('./venue-fee-return-commitment-v2.golden.json',import.meta.url),'utf8'));
 const publicKey=createPublicKey({key:Buffer.from(f.publicKeySpkiDer,'base64url'),format:'der',type:'spki'}),fixedPin={publicKey,fingerprint:f.expected.deviceSigningKeyFingerprint},fixedJournal={canonicalBytes:Buffer.from(f.journalUtf8),eventCount:f.eventCount,terminalEventHash:f.terminalEventHash},fixedWire=Buffer.from(f.envelopeUtf8);
 assert.equal(fp(publicKey),fixedPin.fingerprint);assert.deepEqual(verify(fixedWire,fixedPin,f.expected,fixedJournal),output(commitment(f.expected,fixedJournal)));bad(()=>verify(fixedWire,pin,f.expected,fixedJournal));
});
