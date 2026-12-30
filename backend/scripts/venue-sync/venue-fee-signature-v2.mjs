/** INACTIVE detached-signature manifest envelope, separate from v1.
 * Cryptographic authenticity against an independently provisioned central pin
 * ONLY. Does not authenticate a device, authorize an epoch, validate any
 * referenced digest/role/clock/catalog/DB state, issue/export a package or
 * encrypt private data. No key persistence, remote key discovery or TOFU.
 * Do not transport this plaintext manifest as an entire production package.
 */
import {createHash,createPublicKey,sign,verify,timingSafeEqual} from 'node:crypto';
import {isProxy,isKeyObject,isUint8Array} from 'node:util/types';
import {encodeVenueFeeManifestV2,readVenueFeeManifestV2,MAX_MANIFEST_BYTES} from './venue-fee-manifest-v2.mjs';
const PURPOSE='USD_VENUE_STAGE_FEE_V2';
const ALGORITHM='Ed25519';
const SCHEMA_VERSION=2;
const ENVELOPE_VERSION=1;
const DOMAIN=Buffer.from('USD\0USD_VENUE_STAGE_FEE_V2\0schema=2\0envelope=1\0Ed25519\0','ascii');
const SIGNATURE_BYTES=64;
export const MAX_SIGNED_MANIFEST_BYTES=Math.ceil(MAX_MANIFEST_BYTES*4/3)+1024;
const FINGERPRINT=/^[a-f0-9]{64}$/;
const BASE64URL=/^[A-Za-z0-9_-]+$/;
const typedArrayByteLength=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype),'byteLength').get;
const ENVELOPE_KEYS=['algorithm','envelopeVersion','manifest','purpose','schemaVersion','signature'];
export class VenueFeeSignatureError extends Error{constructor(code){super(code);this.name='VenueFeeSignatureError';this.code=code;}}
const fail=code=>{throw new VenueFeeSignatureError(code);};
// Catch Node/structural errors without echoing key material, raw package data,
// parse source or exception diagnostics across the untrusted envelope boundary.
function guarded(fn){try{return fn();}catch(e){if(e instanceof VenueFeeSignatureError)throw e;fail('SIGNED_MANIFEST_INVALID');}}
function exact(value,keys){if(isProxy(value)||!value||typeof value!=='object'||Array.isArray(value)||Object.getPrototypeOf(value)!==Object.prototype||Reflect.ownKeys(value).length!==keys.length||keys.some(k=>{const d=Object.getOwnPropertyDescriptor(value,k);return !d?.enumerable||!('value' in d);} ))fail('SIGNED_MANIFEST_FIELDS');}
function keyType(key,type){if(isProxy(key)||!isKeyObject(key)||key.type!==type||key.asymmetricKeyType!=='ed25519')fail('SIGNED_MANIFEST_KEY');}
// Snapshot native byte arrays without invoking user-defined accessors/species.
function copyBytes(value,max,code){
 if(isProxy(value)||!isUint8Array(value))fail(code);
 const size=typedArrayByteLength.call(value);if(size<1||size>max)fail(code);
 const bytes=Buffer.alloc(size);Uint8Array.prototype.set.call(bytes,value);return bytes;
}
function sha(bytes){return createHash('sha256').update(bytes).digest('hex');}
function fingerprintMatches(a,b){return typeof a==='string'&&typeof b==='string'&&a.length===64&&b.length===64&&FINGERPRINT.test(a)&&FINGERPRINT.test(b)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));}
/** Fingerprints are SHA-256 over DER SubjectPublicKeyInfo, not a string supplied
 * by the manifest or mutable textual PEM formatting. Only public Ed25519 keys. */
function signerDer(publicKey){keyType(publicKey,'public');return copyBytes(publicKey.export({type:'spki',format:'der'}),1024,'SIGNED_MANIFEST_KEY');}
export function venueFeeSignerFingerprint(publicKey){return guarded(()=>sha(signerDer(publicKey)));}
function pinned(pin){
 exact(pin,['publicKey','fingerprint']);const {publicKey,fingerprint}=pin;
 const der=signerDer(publicKey),actual=sha(der);if(!fingerprintMatches(actual,fingerprint))fail('SIGNED_MANIFEST_PIN');
 // Verification must use the exact bytes that were fingerprinted, not a
 // second pin lookup or a KeyObject that shadowed its export method.
 const imported=createPublicKey({key:der,format:'der',type:'spki'});keyType(imported,'public');
 if(!signerDer(imported).equals(der))fail('SIGNED_MANIFEST_KEY');
 return {publicKey:imported,fingerprint:actual};
}
/** Shared verification primitive for separately domain-framed v2 stage/return
 * messages. The caller must enforce the purpose/schema/canonical bytes; the
 * returned fingerprint proves only that the supplied frame was signed by the
 * independently pinned Ed25519 key. No issuer or authorization. */
export function verifyVenueFeePinnedSignature(frame,signature,pin){return guarded(()=>{
 const bytes=copyBytes(frame,MAX_MANIFEST_BYTES+1024,'SIGNED_MANIFEST_SIZE'),sig=copyBytes(signature,SIGNATURE_BYTES,'SIGNED_MANIFEST_SIGNATURE'),trusted=pinned(pin);
 if(sig.length!==SIGNATURE_BYTES||!verify(null,bytes,trusted.publicKey,sig))fail('SIGNED_MANIFEST_SIGNATURE');
 return trusted.fingerprint;
});}
function signedMessage(manifest){const size=Buffer.alloc(4);size.writeUInt32BE(manifest.length);return Buffer.concat([DOMAIN,size,manifest]);}
function envelope(manifest,signature){return Buffer.from(JSON.stringify({algorithm:ALGORITHM,envelopeVersion:ENVELOPE_VERSION,manifest:manifest.toString('base64url'),purpose:PURPOSE,schemaVersion:SCHEMA_VERSION,signature:signature.toString('base64url')}),'utf8');}
function decode(value,max,exactLength){
 if(typeof value!=='string'||value.length<1||value.length>Math.ceil(max*4/3)||!BASE64URL.test(value))fail('SIGNED_MANIFEST_ENCODING');
 const bytes=Buffer.from(value,'base64url');
 if(!bytes.length||bytes.length>max||(exactLength!==undefined&&bytes.length!==exactLength)||bytes.toString('base64url')!==value)fail('SIGNED_MANIFEST_ENCODING');
 return bytes;
}
function readEnvelope(wire){
 const bytes=copyBytes(wire,MAX_SIGNED_MANIFEST_BYTES,'SIGNED_MANIFEST_SIZE');if(bytes.length<2)fail('SIGNED_MANIFEST_SIZE');let raw;
 try{raw=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes));}catch{fail('SIGNED_MANIFEST_ENCODING');}
 exact(raw,ENVELOPE_KEYS);
 if(raw.algorithm!==ALGORITHM||raw.envelopeVersion!==ENVELOPE_VERSION||raw.schemaVersion!==SCHEMA_VERSION||raw.purpose!==PURPOSE)fail('SIGNED_MANIFEST_VERSION');
 const manifest=decode(raw.manifest,MAX_MANIFEST_BYTES),signature=decode(raw.signature,SIGNATURE_BYTES,SIGNATURE_BYTES);
 // Exact canonical outer bytes also reject duplicate keys, alternative escapes,
 // number spellings, BOM, whitespace and property-order differences.
 if(!envelope(manifest,signature).equals(bytes))fail('SIGNED_MANIFEST_NONCANONICAL');
 return {manifest,signature};
}
/** A future trusted central issuer must provide an in-memory Ed25519 private
 * KeyObject from independently authorized key custody. This function never
 * exports private key bytes or creates authority/actor/device state. */
export function signVenueFeeManifestV2(value,privateKey){return guarded(()=>{
 keyType(privateKey,'private');const fingerprint=venueFeeSignerFingerprint(createPublicKey(privateKey));
 const bytes=encodeVenueFeeManifestV2(value),manifest=readVenueFeeManifestV2(bytes);
 if(!fingerprintMatches(manifest.centralSignerKeyId,fingerprint))fail('SIGNED_MANIFEST_SIGNER_MISMATCH');
 const signature=sign(null,signedMessage(bytes),privateKey);if(signature.length!==SIGNATURE_BYTES)fail('SIGNED_MANIFEST_SIGNATURE');
 const wire=envelope(bytes,signature);if(wire.length>MAX_SIGNED_MANIFEST_BYTES)fail('SIGNED_MANIFEST_SIZE');return wire;
});}
/** The caller MUST select the public key and expected fingerprint from trusted
 * configuration/enrollment independent of the envelope. No key/id lookup from
 * a payload and no acceptance of PEM, private key, embedded key or key fallback.
 * Result is signature + canonical-structure evidence, not effective authority.
 */
export function verifyVenueFeeManifestV2(wire,pin){return guarded(()=>{
 const {manifest:bytes,signature}=readEnvelope(wire);
 const fingerprint=verifyVenueFeePinnedSignature(signedMessage(bytes),signature,pin),manifest=readVenueFeeManifestV2(bytes);
 if(!fingerprintMatches(manifest.centralSignerKeyId,fingerprint))fail('SIGNED_MANIFEST_SIGNER_MISMATCH');
 return Object.freeze({manifest,signerFingerprint:fingerprint,manifestSha256:sha(bytes)});
});}
