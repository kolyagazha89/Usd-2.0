import {regionalStaffRolePolicySnapshot,regionalStaffRoleAllows} from './regional-staff-role-templates';
import {planRegionalStaffLifecycle,regionalStaffPolicyDigest,regionalStaffLifecycleRequestDigest,regionalStaffLifecycleReceiptDigest,regionalStaffReadinessDigest} from './regional-staff-activation';
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',R='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const H='a'.repeat(64), V='2026-12-31T01:00:00.000Z';
const actor={id:'admin-1',role:'ADMIN',sportAuthorityMode:'LEGACY_RU',isActive:true,emailVerifiedAt:new Date(V)};
const target={id:'user-1',role:'PARTICIPANT',sportAuthorityMode:'LEGACY_RU',isActive:true,emailVerifiedAt:new Date(V),customRoleId:null};
const assignment={targetUserId:'user-1',role:'JUDGE',countryCode:'BY',seriesCode:'USD_BY',stageId:'stage-by',revision:R};
const registry={country:{code:'BY',isEnabled:true},series:{code:'USD_BY',countryCode:'BY',kind:'NATIONAL',isEnabled:true},stage:{id:'stage-by',isDeleted:false,status:'PUBLISHED',season:{id:'season-by',seriesCode:'USD_BY'}}};
const input=(patch:Record<string,unknown>={})=>({kind:'ACTIVATE',operationId:A,activationId:A,assignment,expectedPolicyDigest:regionalStaffPolicyDigest('JUDGE','stage-by'),expectedActivationReceiptDigest:null,expectedReleaseEvidenceDigest:null,...patch});
const evidence=(patch:Record<string,unknown>={})=>({actor,target,draft:assignment,registry,state:null,operation:null,activationReceipt:null,grantInventory:{seriesCount:0,stageCount:0,managedActivationId:null,managedPolicyDigest:null,managedAssignment:null},readiness:null,...patch});
const plan=(raw:unknown=input(),proof:unknown=evidence(),context:unknown='CENTRAL',actorId:unknown=actor.id)=>planRegionalStaffLifecycle(actorId,context,raw,proof);
function assertNoAuthority(p:ReturnType<typeof plan>){expect(p.activationAuthorized).toBe(false);expect(p.effectivePermissions).toEqual([]);expect(p.writes).toEqual([]);}
function readinessFixture(raw=input()){
 const desired=regionalStaffRolePolicySnapshot('JUDGE').filter(x=>x.target!=='series');
 const evidence={releaseSha:'b'.repeat(40),policyDigest:raw.expectedPolicyDigest,assignment,routeCoverage:desired.map(x=>({...x,evidenceDigest:H})),checks:{sdk:H,lan:H,rollback:H,sessionDrain:H,scopeIsolation:H,privacyErasure:H,auditRetention:H,transactionalLocks:H}};
 return {...evidence,bundleDigest:regionalStaffReadinessDigest(evidence)};
}
function initialProof(){
 const readiness=readinessFixture(),raw=input({expectedReleaseEvidenceDigest:readiness.bundleDigest}),p=plan(raw,evidence({readiness}));
 if(p.status!=='HOLD')throw Error('fixture stale');
 const receipt={...p.prospectiveReceipt,createdAt:V,sessionRevocationDigest:'c'.repeat(64),verifiedWriteDigest:'d'.repeat(64)};
 const completeReceipt={...receipt,receiptDigest:regionalStaffLifecycleReceiptDigest(receipt)};
 return {raw,activationReceipt:completeReceipt,state:{activationId:A,status:'ACTIVE',currentReceiptDigest:completeReceipt.receiptDigest}};
}
describe('regional staff lifecycle planning only',()=>{
 it('exposes exact fresh template snapshot; excludes country-wide operation for stage judge',()=>{
  const rows=regionalStaffRolePolicySnapshot('JUDGE');expect(rows.map(row=>row.operation)).toContain('stages.list');expect(rows.map(row=>row.operation)).toContain('results.create');
  rows.pop();expect(regionalStaffRolePolicySnapshot('JUDGE')).not.toEqual(rows);
  expect(regionalStaffPolicyDigest('JUDGE',null)).not.toEqual(regionalStaffPolicyDigest('JUDGE','stage-by'));
  expect(regionalStaffRolePolicySnapshot('PARTNER').every(row=>regionalStaffRoleAllows({...assignment,role:'PARTNER',stageId:null},row.target==='series'?{kind:'NATIONAL',countryCode:'BY',seriesCode:'USD_BY'}:{kind:'NATIONAL',countryCode:'BY',seriesCode:'USD_BY',stageId:'s',stageStatus:'DRAFT',registrationOpen:false},row.operation))).toBe(true);
 });
 it('holds a new exact eligible activation and emits obligations but no writes',()=>{
  const p=plan();expect(p.status).toBe('HOLD');assertNoAuthority(p);
  if(p.status!=='HOLD')throw Error('not held');
  expect(p.blockers).toContain('TRANSACTIONAL_ADAPTER_NOT_INSTALLED');
  expect(p.blockers).toContain('RELEASE_READINESS_UNPROVED');
  expect(p.prospectiveReceipt).toMatchObject({kind:'ACTIVATE',operationId:A,activationId:A,actorId:actor.id,assignment,resultStatus:'ACTIVE'});
  expect(p.obligations).toContain('REVOKE_ALL_TARGET_REFRESH_SESSION_FAMILIES');
  expect(p.obligations).toContain('NO_LEGACY_CUSTOM_ROLE_OR_OTHER_GRANTS');
  // Session/write digests cannot turn an activation without the bound release
  // into an immutable completion receipt.
  expect(()=>regionalStaffLifecycleReceiptDigest({...p.prospectiveReceipt,createdAt:V,sessionRevocationDigest:H,verifiedWriteDigest:H})).toThrow(TypeError);
 });
 it.each([
  {actor:{...actor,isActive:false}},{actor:{...actor,role:'PARTICIPANT'}},{actor:{...actor,emailVerifiedAt:null}},
  {target:{...target,role:'ADMIN'}},{target:{...target,sportAuthorityMode:'SCOPED'}},{target:{...target,customRoleId:'judge-old'}},{target:{...target,isActive:false}},
  {draft:{...assignment,revision:B}},{draft:{...assignment,countryCode:'RU'}},{draft:null},
  {registry:{...registry,series:{...registry.series,kind:'INTERNATIONAL'}}},{registry:{...registry,series:{...registry.series,countryCode:'RU'}}},{registry:{...registry,stage:{...registry.stage,season:{id:'wrong',seriesCode:null}}}},
  {grantInventory:{seriesCount:1,stageCount:0,managedActivationId:null,managedPolicyDigest:null,managedAssignment:null}},{grantInventory:{seriesCount:0,stageCount:1,managedActivationId:A,managedPolicyDigest:H,managedAssignment:assignment}}
 ])('denies invalid or overlapping evidence %p',patch=>{const p=plan(input(),evidence(patch));expect(p.status).toBe('DENIED');assertNoAuthority(p);});
 it('requires explicit fresh central evidence, exact scope and fresh canonical policy digest',()=>{
  for(const raw of [input({expectedPolicyDigest:H}),input({activationId:B}),input({expectedActivationReceiptDigest:H}),input({assignment:{...assignment,role:'PARTNER'}}),input({assignment:{...assignment,seriesCode:'INT'}}),input({assignment:{...assignment,seriesCode:'RU'}}),input({assignment:{...assignment,targetUserId:actor.id}})])expect(plan(raw).status).toBe('DENIED');
  for(const context of ['LAN',undefined,'PUBLIC'])expect(planRegionalStaffLifecycle(actor.id,context,input(),evidence()).status).toBe('DENIED');
  const absent=evidence();delete (absent as Partial<typeof absent>).state;expect(plan(input(),absent).status).toBe('DENIED');
 });
 it('never activates disabled country/series or nonpublished stage; does not infer a foreign stage from host',()=>{
  for(const patch of [{country:{...registry.country,isEnabled:false}},{series:{...registry.series,isEnabled:false}},{stage:{...registry.stage,status:'DRAFT'}},{stage:{...registry.stage,status:'COMPLETED'}},{stage:{...registry.stage,isDeleted:true}}]){
   const p=plan(input(),evidence({registry:{...registry,...patch}}));expect(p.status).toBe('HOLD');assertNoAuthority(p);
  }
  expect(plan(input(),evidence({registry:{...registry,stage:{...registry.stage,season:{id:'international',seriesCode:'INT'},hostCountryCode:'BY'}}})).status).toBe('DENIED');
 });
 it('bound readiness requires coverage for every exact operation and still never confers authority',()=>{
  const raw=input(),desired=regionalStaffRolePolicySnapshot('JUDGE').filter(x=>x.target!=='series');
  const proof={releaseSha:'b'.repeat(40),policyDigest:raw.expectedPolicyDigest,assignment,routeCoverage:desired.map(x=>({...x,evidenceDigest:H})),checks:{sdk:H,lan:H,rollback:H,sessionDrain:H,scopeIsolation:H,privacyErasure:H,auditRetention:H,transactionalLocks:H}};
  const readiness={...proof,bundleDigest:regionalStaffReadinessDigest(proof)};
  const boundRaw={...raw,expectedReleaseEvidenceDigest:readiness.bundleDigest};
  const result=plan(boundRaw,evidence({readiness}));expect(result.status).toBe('HOLD');assertNoAuthority(result);
  if(result.status==='HOLD'){expect(result.blockers).not.toContain('RELEASE_READINESS_UNPROVED');expect(result.blockers).toContain('TRANSACTIONAL_ADAPTER_NOT_INSTALLED');}
  expect(plan(boundRaw,evidence({readiness:{...readiness,routeCoverage:readiness.routeCoverage.slice(1)}})).status).toBe('DENIED');
  const cross={...proof,assignment:{...assignment,revision:B}};
  expect(plan(boundRaw,evidence({readiness:{...cross,bundleDigest:regionalStaffReadinessDigest(cross)}})).status).toBe('DENIED');
  expect(plan(raw,evidence({readiness})).status).toBe('DENIED');
 });
 it('deactivation is terminal and does not restore legacy authority even if draft/country no longer eligible',()=>{
  const {raw:activationInput,...active}=initialProof();
  const raw=input({kind:'DEACTIVATE',operationId:B,expectedActivationReceiptDigest:active.activationReceipt.receiptDigest});
  const proof=evidence({...active,draft:null,registry:null,target:{...target,sportAuthorityMode:'SCOPED',isActive:false,emailVerifiedAt:null},grantInventory:{seriesCount:0,stageCount:1,managedActivationId:A,managedPolicyDigest:raw.expectedPolicyDigest,managedAssignment:assignment}});
  const p=plan(raw,proof);expect(p.status).toBe('HOLD');assertNoAuthority(p);
  if(p.status!=='HOLD')throw Error('not held');
  expect(p.obligations).toContain('RETAIN_SCOPED_PARTICIPANT_WITHOUT_GRANTS');
  expect(p.obligations).not.toContain('RESTORE_LEGACY_ROLE');
  expect(plan(raw,{...proof,grantInventory:{...proof.grantInventory,managedAssignment:{...assignment,stageId:'other-stage'}}}).status).toBe('DENIED');
  expect(p.prospectiveReceipt).toMatchObject({kind:'DEACTIVATE',resultStatus:'DEACTIVATED',activationId:A,operationId:B});
  const terminal={...p.prospectiveReceipt,createdAt:V,sessionRevocationDigest:'e'.repeat(64),verifiedWriteDigest:'f'.repeat(64)};
  const receipt={...terminal,receiptDigest:regionalStaffLifecycleReceiptDigest(terminal)};
  const state={activationId:A,status:'DEACTIVATED',currentReceiptDigest:receipt.receiptDigest};
  const replayProof={...proof,operation:receipt,state,grantInventory:{seriesCount:0,stageCount:0,managedActivationId:null,managedPolicyDigest:null,managedAssignment:null}};
  const replay=plan(raw,replayProof);expect(replay.status).toBe('REPLAY');assertNoAuthority(replay);
  expect(plan(raw,{...replayProof,state:active.state}).status).toBe('DENIED');
  expect(plan(raw,{...replayProof,operation:{...receipt,actorId:'other-admin'}}).status).toBe('DENIED');
  expect(plan(raw,{...replayProof,operation:{...receipt,sessionRevocationDigest:undefined}}).status).toBe('DENIED');
  expect(plan(input(),{...replayProof,operation:active.activationReceipt}).status).toBe('DENIED');
 });
 it('replays only exact activation receipt/state with no permission or current authority inference',()=>{
  const {raw:activationInput,...active}=initialProof();const proof=evidence({...active,operation:active.activationReceipt,target:{...target,sportAuthorityMode:'SCOPED'},grantInventory:{seriesCount:0,stageCount:1,managedActivationId:A,managedPolicyDigest:input().expectedPolicyDigest,managedAssignment:assignment}});
  const p=plan(activationInput,proof);expect(p.status).toBe('REPLAY');assertNoAuthority(p);
  expect(plan(activationInput,{...proof,target:null}).status).toBe('DENIED');
  expect(plan(activationInput,{...proof,operation:{...active.activationReceipt,requestDigest:H}}).status).toBe('DENIED');
  expect(plan(activationInput,{...proof,operation:{...active.activationReceipt,actorRole:'PARTICIPANT'}}).status).toBe('DENIED');
  expect(plan(activationInput,{...proof,operation:{...active.activationReceipt,verifiedWriteDigest:undefined}}).status).toBe('DENIED');
  expect(plan(activationInput,{...proof,state:{...active.state,currentReceiptDigest:H}}).status).toBe('DENIED');
  expect(regionalStaffLifecycleRequestDigest(actor.id,activationInput)).toBe(active.activationReceipt.requestDigest);
 });
 it.each(['PARTNER','JUDGE'] as const)('country-wide %s remains a scope-bound hold; no physical host or INT alias',role=>{
  const a={...assignment,role,stageId:null},raw=input({assignment:a,expectedPolicyDigest:regionalStaffPolicyDigest(role,null)}),proof=evidence({draft:a,registry:{...registry,stage:null}});
  const p=plan(raw,proof);expect(p.status).toBe('HOLD');assertNoAuthority(p);
  expect(plan(raw,{...proof,registry}).status).toBe('DENIED');
 });
 it('rejects a matching but non-ISO country even when a malformed registry claims it exists',()=>{
  const a={...assignment,countryCode:'ZZ',seriesCode:'USD_ZZ'};
  const scope={...registry,country:{code:'ZZ',isEnabled:true},series:{code:'USD_ZZ',countryCode:'ZZ',kind:'NATIONAL',isEnabled:true},stage:{...registry.stage,season:{id:'zz-season',seriesCode:'USD_ZZ'}}};
  expect(plan(input({assignment:a}),evidence({draft:a,registry:scope})).status).toBe('DENIED');
 });
 it('normalizes an explicit legacy null season to RU only, not a missing or foreign series',()=>{
  const a={...assignment,countryCode:'RU',seriesCode:'RU'},raw=input({assignment:a}),scope={country:{code:'RU',isEnabled:true},series:{code:'RU',countryCode:'RU',kind:'NATIONAL',isEnabled:true},stage:{...registry.stage,season:{id:'legacy',seriesCode:null}}};
  expect(plan(raw,evidence({draft:a,registry:scope})).status).toBe('HOLD');
  expect(plan(raw,evidence({draft:a,registry:{...scope,stage:{...scope.stage,season:{id:'legacy'}}}})).status).toBe('DENIED');
 });
 it('terminal revocation remains possible for an exact historical old policy without changing current role semantics',()=>{
  // Synthetic immutable old receipt; a new activation with this policy is denied.
  const rawActivation=input({expectedPolicyDigest:H,expectedReleaseEvidenceDigest:'9'.repeat(64)});
  expect(plan(rawActivation).status).toBe('DENIED');
  const body={kind:'ACTIVATE',operationId:A,activationId:A,actorId:actor.id,actorRole:'ADMIN',actorAuthorityMode:'LEGACY_RU',actorVerifiedAt:V,assignment,policyDigest:H,previousActivationReceiptDigest:null,releaseEvidenceDigest:'9'.repeat(64),releaseSha:'8'.repeat(40),requestDigest:regionalStaffLifecycleRequestDigest(actor.id,rawActivation),resultStatus:'ACTIVE',createdAt:V,sessionRevocationDigest:'c'.repeat(64),verifiedWriteDigest:'d'.repeat(64)};
  const activationReceipt={...body,receiptDigest:regionalStaffLifecycleReceiptDigest(body)};
  const raw=input({kind:'DEACTIVATE',operationId:B,expectedPolicyDigest:H,expectedActivationReceiptDigest:activationReceipt.receiptDigest});
  const proof=evidence({activationReceipt,state:{activationId:A,status:'ACTIVE',currentReceiptDigest:activationReceipt.receiptDigest},draft:null,registry:null,target:{...target,sportAuthorityMode:'SCOPED',isActive:false,emailVerifiedAt:null},grantInventory:{seriesCount:0,stageCount:1,managedActivationId:A,managedPolicyDigest:H,managedAssignment:assignment}});
  const p=plan(raw,proof);expect(p.status).toBe('HOLD');assertNoAuthority(p);
 });
 it('never reads getters, inherited fields or proxy traps',()=>{
  let calls=0;
  const hostile=new Proxy({}, {get(){calls++;throw Error('trap')},getPrototypeOf(){calls++;throw Error('trap')}});
  const get=Object.defineProperty({...assignment},'stageId',{get(){calls++;return 'stage-by'},enumerable:true});
  for(const [raw,proof] of [[hostile,evidence()],[input({assignment:get}),evidence()],[input(),hostile],[input(),evidence({registry:hostile})],[input(),evidence({actor:{...actor,emailVerifiedAt:hostile}})]])expect(plan(raw,proof).status).toBe('DENIED');
  expect(calls).toBe(0);
 });
});
