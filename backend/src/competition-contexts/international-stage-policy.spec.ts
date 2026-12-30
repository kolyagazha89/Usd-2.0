import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {internationalPlanningContextDigest,internationalApprovalMessage,planInternationalStagePolicy} from './international-stage-policy';

const now=Date.UTC(2028,0,10);
const keys=generateKeyPairSync('ed25519'), qkeys=generateKeyPairSync('ed25519');
const sha=(v:Buffer|string)=>createHash('sha256').update(v).digest('hex');
const pin=(pair:typeof keys)=>{const der=pair.publicKey.export({format:'der',type:'spki'});return {fingerprint:sha(der),publicKeyDer:der.toString('base64url')};};
const scope={seasonId:'season-int',seriesCode:'INT',year:2028,hostCountryCode:'RU',stageKind:'FINAL'} as const;
const facts={
 season:{id:scope.seasonId,seriesCode:scope.seriesCode,year:scope.year,status:'DRAFT',isActive:false,seriesEnabled:false},
 series:{code:scope.seriesCode,kind:'INTERNATIONAL',countryCode:null,isEnabled:false},
 hostCountry:{code:'RU',isEnabled:true,nationalSeries:{code:'RU',kind:'NATIONAL',countryCode:'RU',isEnabled:true}},
 stageKind:'FINAL',
 participatingCountries:[{code:'BY',isEnabled:true},{code:'KZ',isEnabled:false}],
 finalSlot:{status:'FREE',activeFinalCount:0,draftFinalCount:0},
} as const;
function fixture(){
 const contextDigest=internationalPlanningContextDigest(scope,facts)!;
 const hostPin=pin(keys),qualificationPin=pin(qkeys);
 const host={version:1,purpose:'HOST_APPROVAL',approvalId:'approval-host',revision:4,keyFingerprint:hostPin.fingerprint,decision:'APPROVED',scope,contextDigest,policy:{id:'host-policy',revision:2,digest:'a'.repeat(64)},notBefore:now-1000,expiresAt:now+1000};
 const qualification={version:1,purpose:'QUALIFICATION_REFERENCE',approvalId:'approval-qualification',revision:3,keyFingerprint:qualificationPin.fingerprint,decision:'APPROVED',scope,contextDigest,policy:{id:'qualification-policy',revision:5,digest:'b'.repeat(64)},notBefore:now-1000,expiresAt:now+1000};
 const envelope=(payload:typeof host|typeof qualification,pair:typeof keys)=>({payload,signature:sign(null,internationalApprovalMessage(payload)!,pair.privateKey).toString('base64url')});
 const current=(payload:typeof host|typeof qualification)=>({approvalId:payload.approvalId,revision:payload.revision,payloadDigest:sha(internationalApprovalMessage(payload)!),status:'ACTIVE'});
 return {host,qualification,approvals:{host:envelope(host,keys),qualification:envelope(qualification,qkeys)},trust:{now,hostPin,qualificationPin,currentHost:current(host),currentQualification:current(qualification)},envelope,current};
}
function plan(approval:unknown=null,trust:unknown=null,actual:unknown=facts,target:unknown=scope,operation:unknown='PLAN_STAGE_DRAFT'){
 return planInternationalStagePolicy(operation,target,actual,approval,trust);
}
describe('dormant international host and qualification policy evidence',()=>{
 it('validates independent references, although host is not listed among participating countries, and never authorizes activation',()=>{
  const f=fixture(), result=plan(f.approvals,f.trust);
  expect(result).toMatchObject({status:'HOLD',hostApproval:'REFERENCE_VERIFIED',qualificationApproval:'REFERENCE_VERIFIED',createAuthorized:false,publishAuthorized:false,qualificationAuthorized:false,admissionAuthorized:false,awardAuthorized:false,enabledParticipatingCountryCount:1});
  expect(result.blockers).toEqual(['QUALIFICATION_RULES_NOT_IMPLEMENTED','ACTIVATION_REQUIRED']);
  expect(plan(f.approvals,f.trust,facts,scope,'PLAN_QUALIFICATION_REFERENCE')).toMatchObject({hostApproval:'REFERENCE_VERIFIED',qualificationApproval:'REFERENCE_VERIFIED',qualificationAuthorized:false});
 });
 it('enabled and listed country and free final are never hosting proof',()=>{
  const result=plan(null,null,{...facts,participatingCountries:[{code:'RU',isEnabled:true}]});
  expect(result).toMatchObject({hostApproval:'REFERENCE_UNAVAILABLE',qualificationApproval:'REFERENCE_UNAVAILABLE',createAuthorized:false,publishAuthorized:false});
  expect(result.blockers).toContain('HOST_APPROVAL_REQUIRED');
  expect(result.blockers).toContain('QUALIFICATION_APPROVAL_REQUIRED');
 });
 it('requires independently verified host and qualification references; an approved policy reference is not an implemented rule',()=>{
  const f=fixture();
  const onlyHost=plan({...f.approvals,qualification:null},f.trust);
  expect(onlyHost).toMatchObject({hostApproval:'REFERENCE_VERIFIED',qualificationApproval:'REFERENCE_UNAVAILABLE',qualificationAuthorized:false,admissionAuthorized:false,awardAuthorized:false});
  expect(onlyHost.blockers).toContain('QUALIFICATION_APPROVAL_REQUIRED');
  const onlyQualification=plan({...f.approvals,host:null},f.trust);
  expect(onlyQualification).toMatchObject({hostApproval:'REFERENCE_UNAVAILABLE',qualificationApproval:'REFERENCE_VERIFIED',createAuthorized:false,publishAuthorized:false});
  expect(onlyQualification.blockers).toContain('HOST_APPROVAL_REQUIRED');
  expect(plan(f.approvals,f.trust).qualificationPolicy).toEqual(f.qualification.policy);
 });
 it('pins the exact regular context separately from a free final context',()=>{
  const f=fixture(),regular={...scope,stageKind:'REGULAR'},regularFacts={...facts,stageKind:'REGULAR',finalSlot:null};
  expect(plan(f.approvals,f.trust,regularFacts,regular).hostApproval).toBe('REFERENCE_UNAVAILABLE');
  const contextDigest=internationalPlanningContextDigest(regular,regularFacts)!;
  const host={...f.host,scope:regular,contextDigest},qualification={...f.qualification,scope:regular,contextDigest};
  const regularApprovals={host:f.envelope(host as typeof f.host,keys),qualification:f.envelope(qualification as typeof f.qualification,qkeys)};
  const regularTrust={...f.trust,currentHost:f.current(host as typeof f.host),currentQualification:f.current(qualification as typeof f.qualification)};
  expect(plan(regularApprovals,regularTrust,regularFacts,regular)).toMatchObject({hostApproval:'REFERENCE_VERIFIED',qualificationApproval:'REFERENCE_VERIFIED',createAuthorized:false,publishAuthorized:false});
  expect(plan(regularApprovals,regularTrust).hostApproval).toBe('REFERENCE_UNAVAILABLE');
 });
 it('attaches policy references to exact current scope and sorted country set, including disabled countries',()=>{
  const f=fixture();
  expect(internationalPlanningContextDigest(scope,{...facts,participatingCountries:[...facts.participatingCountries].reverse()})).toBe(internationalPlanningContextDigest(scope,facts));
  for(const actual of [
   {...facts,participatingCountries:[{code:'BY',isEnabled:true},{code:'KZ',isEnabled:true}]},
   {...facts,participatingCountries:[{code:'BY',isEnabled:true}]},
   {...facts,hostCountry:{...facts.hostCountry,isEnabled:false}},
   {...facts,season:{...facts.season,seriesEnabled:true},series:{...facts.series,isEnabled:true}},
   {...facts,finalSlot:{status:'DRAFT_FINAL_PRESENT',activeFinalCount:0,draftFinalCount:1}},
  ]){
   const result=plan(f.approvals,f.trust,actual);
   expect(result.hostApproval).not.toBe('REFERENCE_VERIFIED');
   expect(result.qualificationApproval).not.toBe('REFERENCE_VERIFIED');
   expect(result.createAuthorized).toBe(false);
  }
  expect(plan(f.approvals,f.trust,facts,{...scope,year:2029}).blockers).toContain('CONTEXT_INVALID');
  expect(plan(f.approvals,f.trust,facts,{...scope,hostCountryCode:'BY'}).blockers).toContain('CONTEXT_INVALID');
 });
 it('enforces current matching active record; revision or payload changes, revoked decision, expiry and not-yet-valid all HOLD',()=>{
  const f=fixture();
  for(const currentHost of [null,{...f.trust.currentHost,revision:5},{...f.trust.currentHost,status:'REVOKED'},{...f.trust.currentHost,payloadDigest:'9'.repeat(64)}]){
   expect(plan(f.approvals,{...f.trust,currentHost}).hostApproval).not.toBe('REFERENCE_VERIFIED');
  }
  for(const time of [now-1001,now+1000,now+1001])expect(plan(f.approvals,{...f.trust,now:time}).hostApproval).not.toBe('REFERENCE_VERIFIED');
  const altered={...f.host,policy:{...f.host.policy,digest:'c'.repeat(64)}};
  expect(plan({...f.approvals,host:f.envelope(altered,keys)},f.trust).hostApproval).not.toBe('REFERENCE_VERIFIED');
 });
 it('does not trust forged keys, forged export fields, changed signed data, wrong purpose or same approval id across purposes',()=>{
  const f=fixture(), forged=generateKeyPairSync('ed25519');
  expect(plan({...f.approvals,host:f.envelope(f.host,forged)},f.trust).hostApproval).not.toBe('REFERENCE_VERIFIED');
  expect(plan(f.approvals,{...f.trust,hostPin:{...f.trust.hostPin,publicKeyDer:pin(forged).publicKeyDer}}).hostApproval).not.toBe('REFERENCE_VERIFIED');
  expect(plan({...f.approvals,host:{...f.approvals.host,payload:{...f.host,revision:5}}},f.trust).hostApproval).not.toBe('REFERENCE_VERIFIED');
  expect(plan({...f.approvals,host:f.approvals.qualification},f.trust).hostApproval).not.toBe('REFERENCE_VERIFIED');
  const duplicate={...f.qualification,approvalId:f.host.approvalId};
  expect(plan({...f.approvals,qualification:f.envelope(duplicate,qkeys)},{...f.trust,currentQualification:f.current(duplicate)}).qualificationApproval).not.toBe('REFERENCE_VERIFIED');
 });
 it('blocks occupied, inconsistent or corrupt final state without exposing pointer identities',()=>{
  for(const finalSlot of [
   {status:'DRAFT_FINAL_PRESENT',activeFinalCount:0,draftFinalCount:1},
   {status:'ACTIVE_FINAL_PRESENT',activeFinalCount:1,draftFinalCount:0},
   {status:'REQUIRES_RECONCILIATION',activeFinalCount:0,draftFinalCount:0},
  ])expect(plan(null,null,{...facts,finalSlot}).blockers).toContain('FINAL_SLOT_NOT_READY');
  for(const finalSlot of [{status:'FREE',activeFinalCount:1,draftFinalCount:0},{status:'FREE',activeFinalCount:0,draftFinalCount:-1},{status:'FREE',activeFinalCount:0,draftFinalCount:0,stageId:'other-secret'}]){
   const result=plan(null,null,{...facts,finalSlot});expect(result.blockers).toContain('CONTEXT_INVALID');expect(JSON.stringify(result)).not.toContain('other-secret');
  }
 });
 it('blocks no current configured eligible countries, absent host registry, disabled host, and active season',()=>{
  expect(plan(null,null,{...facts,participatingCountries:[]}).blockers).toContain('NO_CURRENT_ELIGIBLE_COUNTRIES');
  expect(plan(null,null,{...facts,participatingCountries:[{code:'BY',isEnabled:false}]}).blockers).toContain('NO_CURRENT_ELIGIBLE_COUNTRIES');
  expect(plan(null,null,{...facts,hostCountry:{...facts.hostCountry,nationalSeries:null}}).blockers).toContain('HOST_COUNTRY_REGISTRY_INVALID');
  expect(plan(null,null,{...facts,hostCountry:{...facts.hostCountry,isEnabled:false}}).blockers).toContain('HOST_COUNTRY_DISABLED');
  expect(plan(null,null,{...facts,season:{...facts.season,isActive:true}}).blockers).toContain('INTERNATIONAL_DRAFT_NOT_INACTIVE');
 });
 it('regular and final contexts never alias; national, invalid registry and unknown operations fail closed',()=>{
  const regular={...scope,stageKind:'REGULAR'},regularFacts={...facts,stageKind:'REGULAR',finalSlot:null};
  expect(internationalPlanningContextDigest(regular,regularFacts)).not.toBe(internationalPlanningContextDigest(scope,facts));
  expect(plan(null,null,regularFacts,regular).blockers).not.toContain('FINAL_SLOT_NOT_READY');
  expect(plan(null,null,facts,regular).blockers).toContain('CONTEXT_INVALID');
  for(const seriesCode of ['KZ','USD_OTHER_INT']){
   const other={...scope,seriesCode},otherFacts={...facts,season:{...facts.season,seriesCode},series:{...facts.series,code:seriesCode}};
   expect(internationalPlanningContextDigest(other,otherFacts)).toBeNull();
   expect(plan(null,null,otherFacts,other).blockers).toContain('CONTEXT_INVALID');
  }
  for(const actual of [
   {...facts,series:{...facts.series,kind:'NATIONAL',countryCode:'RU'}},
   {...facts,participatingCountries:[{code:'ZZ',isEnabled:true}]},
   {...facts,participatingCountries:[{code:'BY',isEnabled:true},{code:'BY',isEnabled:false}]},
   {...facts,participatingCountries:[{code:'RU',isEnabled:false}]},
   {...facts,hostCountry:{...facts.hostCountry,nationalSeries:{...facts.hostCountry.nationalSeries,code:'USD_BY',countryCode:'BY'}}},
  ])expect(plan(null,null,actual).blockers).toContain('CONTEXT_INVALID');
  for(const operation of ['CREATE','PUBLISH','QUALIFY','ADMIT','AWARD','PLAN_STAGE_DRAFT ',{},null])expect(plan(null,null,facts,scope,operation).blockers).toContain('OPERATION_UNSUPPORTED');
 });
 it('rejects proxy, accessors, inherited/extra fields without calling them; no input is mutated',()=>{
  let called=0;
  const proxy=new Proxy({...facts},{get(){called++;throw Error('trap')},getPrototypeOf(){called++;throw Error('trap')}});
  expect(plan(null,null,proxy).blockers).toContain('CONTEXT_INVALID');
  const country=Object.defineProperty({...facts.hostCountry},'code',{enumerable:true,get(){called++;return 'RU'}});
  expect(plan(null,null,{...facts,hostCountry:country}).blockers).toContain('CONTEXT_INVALID');
  expect(plan(null,null,{...facts,participatingCountries:Object.assign([...facts.participatingCountries],{excess:true})}).blockers).toContain('CONTEXT_INVALID');
  const f=fixture(), before=JSON.stringify(f.approvals);
  const hostile=Object.defineProperty({...f.approvals.host},'signature',{enumerable:true,get(){called++;return f.approvals.host.signature}});
  expect(plan({...f.approvals,host:hostile},f.trust).hostApproval).not.toBe('REFERENCE_VERIFIED');
  expect(called).toBe(0);
  expect(JSON.stringify(f.approvals)).toBe(before);
 });
});
