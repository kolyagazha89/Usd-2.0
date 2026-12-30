/** INACTIVE v2 detached device-signed sealed journal commitment verifier.
 * Separate domain and purpose from both the central stage manifest and legacy
 * return formats. No complete return parser exists: `expected` must come from
 * the independent authority/manifest and `journalEvidence` from a future
 * canonical semantic journal verifier, NEVER from the signed commitment.
 * We hash actual bounded bytes, and compare its independently computed count
 * and terminal chain hash; we do not reconstruct or validate journal events,
 * device enrollment, clock/revocation, actor grants, encryption or seal state.
 * No issuance, signing, ACK, replay, DB writes or handback.
 */
import {createHash} from 'node:crypto';
import {isProxy,isUint8Array} from 'node:util/types';
import {verifyVenueFeePinnedSignature} from './venue-fee-signature-v2.mjs';
const PURPOSE='USD_VENUE_RETURN_FEE_V2_COMMITMENT';
const DOMAIN=Buffer.from('USD\0USD_VENUE_RETURN_FEE_V2_COMMITMENT\0schema=3\0envelope=1\0Ed25519\0','ascii');
const SIGNATURE_BYTES=64;
export const MAX_RETURN_COMMITMENT_BYTES=4*1024;
export const MAX_SIGNED_RETURN_COMMITMENT_BYTES=Math.ceil(MAX_RETURN_COMMITMENT_BYTES*4/3)+1024;
export const MAX_RETURN_JOURNAL_BYTES=30*1024*1024; // Conservative proposed v2 bound, same size as existing v1.
const MAX_EVENTS=25000;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SERIES=/^[A-Z][A-Z0-9_-]{1,31}$/;
const DIGEST=/^[a-f0-9]{64}$/;
const BASE64URL=/^[A-Za-z0-9_-]+$/;
const BINDINGS=['authorityId','epoch','stageId','seasonId','seriesCode','deviceSigningKeyFingerprint','manifestSha256','feeBaselineDigest','capabilityDigest'];
const EXPECTED_KEYS=[...BINDINGS,'centralSignerKeyId','deviceEncryptionKeyFingerprint'];
const RESULT_KEYS=[...BINDINGS,'contentSha256','terminalEventHash','eventCount'];
const COMMITMENT_KEYS=[...RESULT_KEYS,'journalByteLength','sealed'].sort();
const ENVELOPE_KEYS=['algorithm','commitment','envelopeVersion','purpose','schemaVersion','signature'];
const typedArrayByteLength=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype),'byteLength').get;
export class VenueFeeReturnCommitmentError extends Error{constructor(code){super(code);this.name='VenueFeeReturnCommitmentError';this.code=code;}}
const fail=code=>{throw new VenueFeeReturnCommitmentError(code);};
function guarded(fn){try{return fn();}catch(e){if(!isProxy(e)&&e instanceof VenueFeeReturnCommitmentError)throw e;fail('RETURN_COMMITMENT_INVALID');}}
function exact(value,keys){if(isProxy(value)||!value||typeof value!=='object'||Array.isArray(value)||Object.getPrototypeOf(value)!==Object.prototype||Reflect.ownKeys(value).length!==keys.length||keys.some(k=>{const d=Object.getOwnPropertyDescriptor(value,k);return !d?.enumerable||!('value' in d);}))fail('RETURN_COMMITMENT_FIELDS');}
function copyBytes(value,max,code){if(isProxy(value)||!isUint8Array(value))fail(code);const size=typedArrayByteLength.call(value);if(size<1||size>max)fail(code);const bytes=Buffer.alloc(size);Uint8Array.prototype.set.call(bytes,value);return bytes;}
function digest(v){return typeof v==='string'&&v.length===64&&DIGEST.test(v);}
function uuid(v){return typeof v==='string'&&v.length===36&&UUID.test(v);}
function count(v){return Number.isInteger(v)&&!Object.is(v,-0)&&v>=0&&v<=MAX_EVENTS;}
function SHA(bytes){return createHash('sha256').update(bytes).digest('hex');}
function parse(bytes){try{return JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes));}catch{fail('RETURN_COMMITMENT_ENCODING');}}
function decode(value,max,exactLength){if(typeof value!=='string'||value.length<1||value.length>Math.ceil(max*4/3)||!BASE64URL.test(value))fail('RETURN_COMMITMENT_ENCODING');const bytes=Buffer.from(value,'base64url');if(!bytes.length||bytes.length>max||(exactLength!==undefined&&bytes.length!==exactLength)||bytes.toString('base64url')!==value)fail('RETURN_COMMITMENT_ENCODING');return bytes;}
function envelope(commitment,signature){return Buffer.from(JSON.stringify({algorithm:'Ed25519',commitment:commitment.toString('base64url'),envelopeVersion:1,purpose:PURPOSE,schemaVersion:3,signature:signature.toString('base64url')}),'utf8');}
function readEnvelope(wire){const bytes=copyBytes(wire,MAX_SIGNED_RETURN_COMMITMENT_BYTES,'RETURN_COMMITMENT_SIZE'),raw=parse(bytes);exact(raw,ENVELOPE_KEYS);if(raw.algorithm!=='Ed25519'||raw.envelopeVersion!==1||raw.purpose!==PURPOSE||raw.schemaVersion!==3)fail('RETURN_COMMITMENT_VERSION');const commitment=decode(raw.commitment,MAX_RETURN_COMMITMENT_BYTES),signature=decode(raw.signature,SIGNATURE_BYTES,SIGNATURE_BYTES);if(!envelope(commitment,signature).equals(bytes))fail('RETURN_COMMITMENT_NONCANONICAL');return {commitment,signature};}
function frame(bytes){const size=Buffer.alloc(4);size.writeUInt32BE(bytes.length);return Buffer.concat([DOMAIN,size,bytes]);}
function readCommitment(bytes){
 const value=parse(bytes);exact(value,COMMITMENT_KEYS);
 const ids=[value.authorityId,value.stageId,value.seasonId];if(ids.some(v=>!uuid(v))||new Set(ids).size!==3||!Number.isInteger(value.epoch)||value.epoch<1||value.epoch>2147483647||typeof value.seriesCode!=='string'||value.seriesCode.length<2||value.seriesCode.length>32||!SERIES.test(value.seriesCode))fail('RETURN_COMMITMENT_SCOPE');
 for(const field of ['deviceSigningKeyFingerprint','manifestSha256','feeBaselineDigest','capabilityDigest','contentSha256','terminalEventHash'])if(!digest(value[field]))fail('RETURN_COMMITMENT_DIGEST');
 if(value.sealed!==true||!count(value.eventCount)||!Number.isInteger(value.journalByteLength)||value.journalByteLength<1||value.journalByteLength>MAX_RETURN_JOURNAL_BYTES)fail('RETURN_COMMITMENT_LIMIT');
 // Canonical flat schema: no duplicate keys at any level, whitespace, alternate
 // number/escape encodings or ordering. All fields are bounded primitives.
 const canonical=Buffer.from(JSON.stringify(Object.fromEntries(COMMITMENT_KEYS.map(k=>[k,value[k]]))),'utf8');if(!canonical.equals(bytes))fail('RETURN_COMMITMENT_NONCANONICAL');return value;
}
/** `devicePin` is from enrolled device trust, independent of the wire (never
 * use central signer pin). `expected` is an immutable server-owned read of
 * the authority and verified stage manifest; the manifestHash also binds
 * the package, physical host, currency, tariff, deadline and epoch predecessor.
 * `journalEvidence` is a trusted internal output of a separate complete
 * canonical journal verifier, not JSON supplied by the device: pass its actual
 * canonical bytes and independently calculated count and terminal chain hash.
 * Result has exactly the shape expected by the dormant `planVenueFeeReturnV2`,
 * but does not prove a semantic journal or actual local durable seal itself.
 */
export function verifyVenueFeeReturnCommitmentV2(wire,devicePin,expected,journalEvidence){return guarded(()=>{
 exact(expected,EXPECTED_KEYS);exact(journalEvidence,['canonicalBytes','eventCount','terminalEventHash']);
 const scope=Object.freeze(Object.fromEntries(EXPECTED_KEYS.map(k=>[k,expected[k]])));
 if(!digest(scope.centralSignerKeyId)||!digest(scope.deviceEncryptionKeyFingerprint)||!digest(scope.deviceSigningKeyFingerprint)||new Set([scope.centralSignerKeyId,scope.deviceEncryptionKeyFingerprint,scope.deviceSigningKeyFingerprint]).size!==3)fail('RETURN_COMMITMENT_DEVICE');
 const {commitment:bytes,signature}=readEnvelope(wire),value=readCommitment(bytes);
 for(const field of BINDINGS)if(!Object.is(value[field],scope[field]))fail('RETURN_COMMITMENT_BINDING');
 const {canonicalBytes,eventCount,terminalEventHash}=journalEvidence;
 if(!count(eventCount)||value.eventCount!==eventCount||!digest(terminalEventHash)||value.terminalEventHash!==terminalEventHash)fail('RETURN_COMMITMENT_JOURNAL');
 // Snapshot trusted evidence BEFORE any key export callback, not after. A
 // native KeyObject itself can expose a shadowed export method.
 const journal=copyBytes(canonicalBytes,MAX_RETURN_JOURNAL_BYTES,'RETURN_COMMITMENT_JOURNAL');if(journal.length!==value.journalByteLength)fail('RETURN_COMMITMENT_JOURNAL');
 let signerFingerprint;try{signerFingerprint=verifyVenueFeePinnedSignature(frame(bytes),signature,devicePin);}catch{fail('RETURN_COMMITMENT_SIGNATURE');}
 if(signerFingerprint!==scope.deviceSigningKeyFingerprint)fail('RETURN_COMMITMENT_DEVICE');
 if(SHA(journal)!==value.contentSha256)fail('RETURN_COMMITMENT_JOURNAL');
 return Object.freeze(Object.fromEntries(RESULT_KEYS.map(k=>[k,value[k]])));
});}
