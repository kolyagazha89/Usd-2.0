import {createHash,createPublicKey,verify} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {draftCountryCode} from './draft-catalog-validation';

/**
 * DORMANT planning evidence model. No database access, issuer, route,
 * effective host grant, qualification decision or publication. The eventual
 * adapter must load actual canonical registry/season/final state and the
 * independently configured authority pins + latest decision records in one
 * consistent trusted snapshot. Never populate these inputs from a request,
 * public catalog, eligibility flag, JWT, UI or the proof envelope itself.
 */
type Scope={seasonId:string;seriesCode:string;year:number;hostCountryCode:string;stageKind:'REGULAR'|'FINAL'};
type Purpose='HOST_APPROVAL'|'QUALIFICATION_REFERENCE';
type PolicyRef={id:string;revision:number;digest:string};
type Approval={version:1;purpose:Purpose;approvalId:string;revision:number;keyFingerprint:string;decision:'APPROVED';scope:Scope;contextDigest:string;policy:PolicyRef;notBefore:number;expiresAt:number};
type Blocker='OPERATION_UNSUPPORTED'|'CONTEXT_INVALID'|'INTERNATIONAL_DRAFT_NOT_INACTIVE'|'HOST_COUNTRY_DISABLED'|'HOST_COUNTRY_REGISTRY_INVALID'|'FINAL_SLOT_NOT_READY'|'NO_CURRENT_ELIGIBLE_COUNTRIES'|'HOST_APPROVAL_REQUIRED'|'QUALIFICATION_APPROVAL_REQUIRED'|'QUALIFICATION_RULES_NOT_IMPLEMENTED'|'ACTIVATION_REQUIRED';

const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const seriesCode=(v:unknown):v is string=>typeof v==='string'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(v);
const number=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const revision=(v:unknown):v is number=>number(v)&&v>0;
const countryCode=(v:unknown):v is string=>{try{return typeof v==='string'&&draftCountryCode(v)===v;}catch{return false;}};
const sha=(v:Buffer)=>createHash('sha256').update(v).digest('hex');

// Copy data descriptors before reading. Proxies, accessors, symbols, odd
// prototypes, sparse/expanded arrays and unexpected properties are refused.
function exact(v:unknown,keys:readonly string[]):Record<string,unknown>|null{
 if(!v||typeof v!=='object'||isProxy(v)||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return null;
 const descriptors=Object.getOwnPropertyDescriptors(v);
 if(Reflect.ownKeys(descriptors).length!==keys.length||keys.some(k=>!Object.hasOwn(descriptors,k)||!descriptors[k].enumerable||!Object.hasOwn(descriptors[k],'value')))return null;
 return Object.assign(Object.create(null),Object.fromEntries(keys.map(k=>[k,descriptors[k].value])));
}
function dense(v:unknown,max:number):unknown[]|null{
 if(!v||typeof v!=='object'||isProxy(v)||!Array.isArray(v)||Object.getPrototypeOf(v)!==Array.prototype)return null;
 const descriptors=Object.getOwnPropertyDescriptors(v),length=Object.getOwnPropertyDescriptor(v,'length')?.value;
 if(!number(length)||length>max||Reflect.ownKeys(descriptors).length!==length+1)return null;
 const result:unknown[]=[];
 for(let i=0;i<length;i++){const d=descriptors[String(i)];if(!d?.enumerable||!Object.hasOwn(d,'value'))return null;result.push(d.value);}
 return result;
}
function readScope(v:unknown):Scope|null{
 const r=exact(v,['seasonId','seriesCode','year','hostCountryCode','stageKind']);
 if(!r||!id(r.seasonId)||r.seriesCode!=='INT'||!number(r.year)||r.year<2000||r.year>3000||!countryCode(r.hostCountryCode)||(r.stageKind!=='REGULAR'&&r.stageKind!=='FINAL'))return null;
 return {seasonId:r.seasonId,seriesCode:r.seriesCode,year:r.year,hostCountryCode:r.hostCountryCode,stageKind:r.stageKind};
}
function scopeTuple(s:Scope){return [s.seasonId,s.seriesCode,s.year,s.hostCountryCode,s.stageKind];}
function sameScope(a:Scope,b:Scope){return a.seasonId===b.seasonId&&a.seriesCode===b.seriesCode&&a.year===b.year&&a.hostCountryCode===b.hostCountryCode&&a.stageKind===b.stageKind;}
function canonical(domain:string,tuple:unknown[]):Buffer{return Buffer.from(JSON.stringify([domain,1,...tuple]),'utf8');}

function readContext(scope:Scope,v:unknown){
 const f=exact(v,['season','series','hostCountry','stageKind','participatingCountries','finalSlot']);
 if(!f||f.stageKind!==scope.stageKind)return null;
 const season=exact(f.season,['id','seriesCode','year','status','isActive','seriesEnabled']);
 const series=exact(f.series,['code','kind','countryCode','isEnabled']);
 const host=exact(f.hostCountry,['code','isEnabled','nationalSeries']);
 if(!season||season.id!==scope.seasonId||season.seriesCode!==scope.seriesCode||season.year!==scope.year||(season.status!=='DRAFT'&&season.status!=='ACTIVE'&&season.status!=='ARCHIVED')||typeof season.isActive!=='boolean'||typeof season.seriesEnabled!=='boolean'
 ||!series||series.code!==scope.seriesCode||series.kind!=='INTERNATIONAL'||series.countryCode!==null||series.isEnabled!==season.seriesEnabled
 ||!host||host.code!==scope.hostCountryCode||typeof host.isEnabled!=='boolean')return null;
 const national=host.nationalSeries===null?null:exact(host.nationalSeries,['code','kind','countryCode','isEnabled']);
 if(host.nationalSeries!==null&&(!national||!seriesCode(national.code)||national.code==='INT'||national.code===scope.seriesCode||national.kind!=='NATIONAL'||national.countryCode!==scope.hostCountryCode||typeof national.isEnabled!=='boolean'||(scope.hostCountryCode==='RU'?national.code!=='RU':national.code==='RU')))return null;
 const configured=dense(f.participatingCountries,249);if(!configured)return null;
 const countries:{code:string;isEnabled:boolean}[]=[],codes=new Set<string>();
 for(const v of configured){const c=exact(v,['code','isEnabled']);if(!c||!countryCode(c.code)||typeof c.isEnabled!=='boolean'||codes.has(c.code)||(c.code===host.code&&c.isEnabled!==host.isEnabled))return null;codes.add(c.code);countries.push({code:c.code,isEnabled:c.isEnabled});}
 countries.sort((a,b)=>a.code<b.code?-1:a.code>b.code?1:0);
 let final:null|[string,number,number]=null;
 if(scope.stageKind==='FINAL'){
  const slot=exact(f.finalSlot,['status','activeFinalCount','draftFinalCount']);
  if(!slot||typeof slot.status!=='string'||!number(slot.activeFinalCount)||!number(slot.draftFinalCount))return null;
  const {status,activeFinalCount:active,draftFinalCount:draft}=slot;
  if(!((status==='FREE'&&active===0&&draft===0)||(status==='DRAFT_FINAL_PRESENT'&&active===0&&draft>0)||(status==='ACTIVE_FINAL_PRESENT'&&active===1)||status==='REQUIRES_RECONCILIATION'))return null;
  final=[status,active,draft];
 }else if(f.finalSlot!==null)return null;
 const blockers:Blocker[]=[];
 if(season.status!=='DRAFT'||season.isActive||season.seriesEnabled)blockers.push('INTERNATIONAL_DRAFT_NOT_INACTIVE');
 if(!host.isEnabled)blockers.push('HOST_COUNTRY_DISABLED');
 if(!national)blockers.push('HOST_COUNTRY_REGISTRY_INVALID');
 if(final&&final[0]!=='FREE')blockers.push('FINAL_SLOT_NOT_READY');
 const enabledParticipatingCountryCount=countries.filter(c=>c.isEnabled).length;
 if(!enabledParticipatingCountryCount)blockers.push('NO_CURRENT_ELIGIBLE_COUNTRIES');
 // The host decision is NOT inferred from the list. Both signed references
 // are conservatively invalidated by any exact context change, including the
 // configured (enabled or disabled) participating-country set.
 const contextDigest=sha(canonical('USD_INTERNATIONAL_STAGE_CONTEXT',[scopeTuple(scope),[season.status,season.isActive,season.seriesEnabled],[series.kind,series.countryCode],[host.isEnabled,national?[national.code,national.kind,national.countryCode,national.isEnabled]:null],countries.map(c=>[c.code,c.isEnabled]),final]));
 return {contextDigest,blockers,enabledParticipatingCountryCount};
}
export function internationalPlanningContextDigest(scopeValue:unknown,facts:unknown):string|null{
 const scope=readScope(scopeValue);return scope?readContext(scope,facts)?.contextDigest??null:null;
}
function readApproval(v:unknown):Approval|null{
 const a=exact(v,['version','purpose','approvalId','revision','keyFingerprint','decision','scope','contextDigest','policy','notBefore','expiresAt']);
 if(!a||a.version!==1||(a.purpose!=='HOST_APPROVAL'&&a.purpose!=='QUALIFICATION_REFERENCE')||!id(a.approvalId)||!revision(a.revision)||!digest(a.keyFingerprint)||a.decision!=='APPROVED'||!digest(a.contextDigest)||!number(a.notBefore)||!number(a.expiresAt)||a.notBefore>=a.expiresAt)return null;
 const scope=readScope(a.scope),policy=exact(a.policy,['id','revision','digest']);
 if(!scope||!policy||!id(policy.id)||!revision(policy.revision)||!digest(policy.digest))return null;
 return {version:1,purpose:a.purpose,approvalId:a.approvalId,revision:a.revision,keyFingerprint:a.keyFingerprint,decision:'APPROVED',scope,contextDigest:a.contextDigest,policy:{id:policy.id,revision:policy.revision,digest:policy.digest},notBefore:a.notBefore,expiresAt:a.expiresAt};
}
function approvalBytes(a:Approval){return canonical('USD_INTERNATIONAL_PLANNING_APPROVAL',[a.purpose,a.approvalId,a.revision,a.keyFingerprint,a.decision,scopeTuple(a.scope),a.contextDigest,[a.policy.id,a.policy.revision,a.policy.digest],a.notBefore,a.expiresAt]);}
/** Canonical message for an eventual independent issuer; not an issuer or grant. */
export function internationalApprovalMessage(payload:unknown):Buffer|null{const a=readApproval(payload);return a?approvalBytes(a):null;}
function base64url(v:unknown,length:number):Buffer|null{
 if(typeof v!=='string'||v.length!==Math.ceil(length*8/6)||!/^[A-Za-z0-9_-]+$/.test(v))return null;
 const bytes=Buffer.from(v,'base64url');return bytes.length===length&&bytes.toString('base64url')===v?bytes:null;
}
function verifyReference(purpose:Purpose,scope:Scope,contextDigest:string,now:number,envelopeValue:unknown,pinValue:unknown,currentValue:unknown){
 const envelope=exact(envelopeValue,['payload','signature']),pin=exact(pinValue,['fingerprint','publicKeyDer']),current=exact(currentValue,['approvalId','revision','payloadDigest','status']);
 if(!envelope||!pin||!digest(pin.fingerprint)||!current||current.status!=='ACTIVE'||!digest(current.payloadDigest))return null;
 const a=readApproval(envelope.payload),sig=base64url(envelope.signature,64),der=base64url(pin.publicKeyDer,44);
 if(!a||a.purpose!==purpose||!sameScope(a.scope,scope)||a.contextDigest!==contextDigest||a.keyFingerprint!==pin.fingerprint||current.approvalId!==a.approvalId||current.revision!==a.revision||a.notBefore>now||now>=a.expiresAt||!sig||!der||sha(der)!==pin.fingerprint)return null;
 const message=approvalBytes(a);if(sha(message)!==current.payloadDigest)return null;
 try{
  const key=createPublicKey({key:der,format:'der',type:'spki'});
  if(key.asymmetricKeyType!=='ed25519'||!key.export({format:'der',type:'spki'}).equals(der)||!verify(null,message,key,sig))return null;
 }catch{return null;}
 return {approvalId:a.approvalId,policy:a.policy};
}
type ReferenceStatus='REFERENCE_UNAVAILABLE'|'REFERENCE_VERIFIED';
/** A matching, current signed reference is planning evidence only. This
 * closed planner NEVER decides athlete qualification, admission or awards,
 * and never creates/publishes a stage. No policy rules have been specified.
 * The current production schema cannot supply the trusted decision registry
 * or authority pins; a future adapter must prove freshness and revocation. */
export function planInternationalStagePolicy(operation:unknown,scopeValue:unknown,facts:unknown,approvalsValue:unknown,trustValue:unknown){
 const base={version:1,capability:'DORMANT_INTERNATIONAL_STAGE_POLICY' as const,status:'HOLD' as const,readOnly:true as const,createAuthorized:false as const,publishAuthorized:false as const,qualificationAuthorized:false as const,admissionAuthorized:false as const,awardAuthorized:false as const};
 const denied=(reason:Blocker)=>({...base,contextDigest:null,hostApproval:'REFERENCE_UNAVAILABLE' as ReferenceStatus,qualificationApproval:'REFERENCE_UNAVAILABLE' as ReferenceStatus,hostPolicy:null,qualificationPolicy:null,enabledParticipatingCountryCount:0,blockers:[reason,'ACTIVATION_REQUIRED'] as Blocker[]});
 if(operation!=='PLAN_STAGE_DRAFT'&&operation!=='PLAN_QUALIFICATION_REFERENCE')return denied('OPERATION_UNSUPPORTED');
 const scope=readScope(scopeValue),context=scope?readContext(scope,facts):null;
 if(!scope||!context)return denied('CONTEXT_INVALID');
 const approvals=exact(approvalsValue,['host','qualification']),trust=exact(trustValue,['now','hostPin','qualificationPin','currentHost','currentQualification']);
 const now=trust?.now;
 let host=null,qualification=null;
 // Context blockers alone never produce a positive evidence reference.
 if(approvals&&trust&&number(now)&&context.blockers.length===0){
  host=verifyReference('HOST_APPROVAL',scope,context.contextDigest,now,approvals.host,trust.hostPin,trust.currentHost);
  qualification=verifyReference('QUALIFICATION_REFERENCE',scope,context.contextDigest,now,approvals.qualification,trust.qualificationPin,trust.currentQualification);
  if(host&&qualification&&host.approvalId===qualification.approvalId)qualification=null;
 }
 const blockers:Blocker[]=[...context.blockers];
 if(!host)blockers.push('HOST_APPROVAL_REQUIRED');if(!qualification)blockers.push('QUALIFICATION_APPROVAL_REQUIRED');
 blockers.push('QUALIFICATION_RULES_NOT_IMPLEMENTED','ACTIVATION_REQUIRED');
 return {...base,contextDigest:context.contextDigest,hostApproval:(host?'REFERENCE_VERIFIED':'REFERENCE_UNAVAILABLE') as ReferenceStatus,qualificationApproval:(qualification?'REFERENCE_VERIFIED':'REFERENCE_UNAVAILABLE') as ReferenceStatus,hostPolicy:host?.policy??null,qualificationPolicy:qualification?.policy??null,enabledParticipatingCountryCount:context.enabledParticipatingCountryCount,blockers};
}
