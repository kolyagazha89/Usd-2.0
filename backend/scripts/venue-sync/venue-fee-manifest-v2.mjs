/** INACTIVE v2 stage-wide fee-authority manifest. Structural validation only.
 * No signature/hash verification, DB authority, clock trust, key enrollment,
 * activation or authorization. Never pass this to a legacy v1 parser.
 * The future signature must bind these exact canonical UTF-8 bytes under
 * a separately reviewed domain, with actual central stage/device evidence.
 */
export const MAX_MANIFEST_BYTES=16*1024;
const PURPOSE='USD_VENUE_STAGE_FEE_V2';
const MAX_MINOR=9007199254740991n;
const DAY_MS=86_400_000;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DIGEST=/^[a-f0-9]{64}$/;
const SERIES=/^[A-Z][A-Z0-9_-]{1,31}$/;
const CIVIL=/^\d{4}-\d{2}-\d{2}$/;
const TIME=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const INSTANT=/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{3}Z$/;
const ZONE=/^(?:UTC|[A-Za-z][A-Za-z0-9._+-]*(?:\/[A-Za-z0-9._+-]+){1,2})$/;
const REVISION=/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const SEMVER=/^(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})$/;
const TOP=['protocolId','schemaVersion','authorityId','epoch','packageId','stageId','seasonId','seriesCode','hostCountryCode','currencyCode','currencyExponent','centralSignerKeyId','deviceSigningKeyFingerprint','deviceEncryptionKeyFingerprint','issuedAt','operationNotAfter','returnNotAfter','schedule','sportRosterDigest','feeBaselineDigest','tariff','admissionRulesVersion','capability','capabilityDigest','previousAckHash','compatibleKit'];
const TARIFF=['versionId','revision','source','stageId','hostCountryCode','currencyCode','currencyExponent','enabled','baseMinor','additionalClassMinor','digest'];
// Freeze the protocol registry snapshot against the exact central catalog and
// ISO minor-unit validator. Not a mapping of country to tender currency; that
// binding is independently required from actual host-country policy at issue.
const ISO_COUNTRIES = new Set('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' '));
const groups = {
  0: 'BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF',
  2: 'AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BMD BND BOB BOV BRL BSD BTN BWP BYN BZD CAD CDF CHE CHF CHW CNY COP COU CRC CUP CVE CZK DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GTQ GYD HKD HNL HTG HUF IDR ILS INR IRR JMD KES KGS KHR KPW KYD KZT LAK LBP LKR LRD LSL MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MXV MYR MZN NAD NGN NIO NOK NPR NZD PAB PEN PGK PHP PKR PLN QAR RON RSD RUB SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TOP TRY TTD TWD TZS UAH USD USN UYU UZS VED VES WST XAD XCD XCG YER ZAR ZMW ZWG',
  3: 'BHD IQD JOD KWD LYD OMR TND',
  4: 'CLF UYW',
};
const exponents=new Map(Object.entries(groups).flatMap(([exponent,codes])=>codes.split(' ').map(code=>[code,Number(exponent)])));
// Initial known operations only; correction/refund/cancel/reopen are not
// silently authorized by this schema. Any expansion requires a reviewed contract.
const OPERATION_CODES=new Set(['REGISTER','CLASS_CHANGE','COLLECT']);
export class VenueFeeManifestError extends Error{constructor(code){super(code);this.name='VenueFeeManifestError';this.code=code;}}
const fail=code=>{throw new VenueFeeManifestError(code);};
function exact(value,keys){if(!value||typeof value!=='object'||Array.isArray(value)||Object.getPrototypeOf(value)!==Object.prototype||Reflect.ownKeys(value).length!==keys.length||keys.some(k=>!Object.hasOwn(value,k)||!Object.getOwnPropertyDescriptor(value,k)?.enumerable||!('value' in Object.getOwnPropertyDescriptor(value,k))))fail('MANIFEST_FIELDS');}
function pattern(value,re,code){if(typeof value!=='string'||!re.test(value))fail(code);}
function integer(value,max=2147483647){if(!Number.isInteger(value)||value<1||value>max)fail('MANIFEST_INTEGER');}
function timestamp(value){pattern(value,INSTANT,'MANIFEST_INSTANT');const ms=Date.parse(value);if(!Number.isFinite(ms)||new Date(ms).toISOString()!==value)fail('MANIFEST_INSTANT');return ms;}
function amount(value){pattern(value,/^(?:0|[1-9]\d{0,15})$/,'MANIFEST_AMOUNT');if(BigInt(value)>MAX_MINOR)fail('MANIFEST_AMOUNT');}
function currency(value){if(typeof value.currencyCode!=='string'||!exponents.has(value.currencyCode)||exponents.get(value.currencyCode)!==value.currencyExponent||Object.is(value.currencyExponent,-0))fail('MANIFEST_CURRENCY');}
function validSchedule(value){
 exact(value,['calendarDate','localTime','timeZone','startsAt']);pattern(value.calendarDate,CIVIL,'MANIFEST_SCHEDULE');pattern(value.localTime,TIME,'MANIFEST_SCHEDULE');
 const ms=timestamp(value.startsAt);pattern(value.timeZone,ZONE,'MANIFEST_ZONE');if(value.timeZone.length>64)fail('MANIFEST_ZONE');
 let parts;try{parts=new Intl.DateTimeFormat('en-GB-u-nu-latn',{timeZone:value.timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(ms));}catch{fail('MANIFEST_ZONE');}
 const get=type=>parts.find(p=>p.type===type)?.value;
 if(`${get('year')}-${get('month')}-${get('day')}`!==value.calendarDate||`${get('hour')}:${get('minute')}`!==value.localTime||get('second')!=='00'||ms%1000!==0)fail('MANIFEST_SCHEDULE');
}
function validate(v){
 exact(v,TOP);if(v.protocolId!==PURPOSE||v.schemaVersion!==2)fail('MANIFEST_VERSION');
 const ids=['authorityId','packageId','stageId','seasonId'];for(const k of ids)pattern(v[k],UUID,'MANIFEST_ID');if(new Set(ids.map(k=>v[k])).size!==ids.length)fail('MANIFEST_ID');
 integer(v.epoch);pattern(v.seriesCode,SERIES,'MANIFEST_SERIES');if(typeof v.hostCountryCode!=='string'||!ISO_COUNTRIES.has(v.hostCountryCode))fail('MANIFEST_HOST');currency(v);
 for(const field of ['centralSignerKeyId','deviceSigningKeyFingerprint','deviceEncryptionKeyFingerprint','sportRosterDigest','feeBaselineDigest','capabilityDigest'])pattern(v[field],DIGEST,'MANIFEST_DIGEST');
 if(new Set([v.centralSignerKeyId,v.deviceSigningKeyFingerprint,v.deviceEncryptionKeyFingerprint]).size!==3)fail('MANIFEST_DEVICE_KEYS');
 const issue=timestamp(v.issuedAt),operate=timestamp(v.operationNotAfter),returnBy=timestamp(v.returnNotAfter);
 // Conservative initial bounds for the draft profile; expiry is not a trusted
 // clock, proof of no capture, or permission to release central stage authority.
 if(operate<=issue||operate-issue>3*DAY_MS||returnBy<=operate||returnBy-issue>90*DAY_MS)fail('MANIFEST_WINDOW');
 validSchedule(v.schedule);
 const t=v.tariff;exact(t,TARIFF);pattern(t.versionId,UUID,'MANIFEST_ID');integer(t.revision);
 if(t.enabled!==true||(t.source!=='STAGE'&&t.source!=='COUNTRY')||(t.source==='STAGE'?t.stageId!==v.stageId:t.stageId!==null)||t.hostCountryCode!==v.hostCountryCode||t.currencyCode!==v.currencyCode||t.currencyExponent!==v.currencyExponent)fail('MANIFEST_TARIFF_SCOPE');
 currency(t);amount(t.baseMinor);amount(t.additionalClassMinor);pattern(t.digest,DIGEST,'MANIFEST_DIGEST');pattern(v.admissionRulesVersion,REVISION,'MANIFEST_RULES_VERSION');
 const c=v.capability;exact(c,['operations','actorGrantDigest']);pattern(c.actorGrantDigest,DIGEST,'MANIFEST_DIGEST');
 if(!Array.isArray(c.operations)||Object.getPrototypeOf(c.operations)!==Array.prototype||c.operations.length<1||c.operations.length>OPERATION_CODES.size||Reflect.ownKeys(c.operations).length!==c.operations.length+1)fail('MANIFEST_CAPABILITY');
 for(let i=0;i<c.operations.length;i++){const descriptor=Object.getOwnPropertyDescriptor(c.operations,String(i));if(!descriptor?.enumerable||!('value' in descriptor)||!OPERATION_CODES.has(descriptor.value)||(i>0&&c.operations[i-1]>=descriptor.value))fail('MANIFEST_CAPABILITY');}
 if(!c.operations.includes('COLLECT'))fail('MANIFEST_CAPABILITY');
 if(v.epoch===1?v.previousAckHash!==null:typeof v.previousAckHash!=='string'||!DIGEST.test(v.previousAckHash))fail('MANIFEST_PREDECESSOR');
 const kit=v.compatibleKit;exact(kit,['minimum','maximum','apiContractVersion']);pattern(kit.minimum,SEMVER,'MANIFEST_KIT');pattern(kit.maximum,SEMVER,'MANIFEST_KIT');
 const lower=kit.minimum.split('.').map(Number),upper=kit.maximum.split('.').map(Number);const diff=lower.findIndex((x,i)=>x!==upper[i]);if(kit.apiContractVersion!==2||(diff>=0&&lower[diff]>upper[diff]))fail('MANIFEST_KIT');
}
function canonical(value){if(value===null||typeof value!=='object')return JSON.stringify(value);if(Array.isArray(value))return `[${value.map(canonical).join(',')}]`;return `{${Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')}}`;}
function freeze(value){if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}return value;}
/** The encoder accepts an exact validated in-memory object, never user strings. */
export function encodeVenueFeeManifestV2(value){try{validate(value);const bytes=Buffer.from(canonical(value),'utf8');if(bytes.length>MAX_MANIFEST_BYTES)fail('MANIFEST_SIZE');return bytes;}catch(error){if(error instanceof VenueFeeManifestError)throw error;fail('MANIFEST_INPUT');}}
/** Accept only canonical exact UTF-8 bytes. Re-encoding equality rejects
 * duplicate keys at every level, alternate number/string encodings, unknown
 * fields, whitespace and BOM. No parsing of arbitrary externally signed JSON.
 */
export function readVenueFeeManifestV2(bytes){
 if(!(bytes instanceof Uint8Array)||bytes.byteLength<2||bytes.byteLength>MAX_MANIFEST_BYTES)fail('MANIFEST_SIZE');
 let parsed;try{parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes));}catch{fail('MANIFEST_INPUT');}
 const expected=encodeVenueFeeManifestV2(parsed);if(!expected.equals(Buffer.from(bytes)))fail('MANIFEST_NONCANONICAL');
 return freeze(parsed);
}
