import {jest} from '@jest/globals';
import {calculateNationalRecordPlan,planNationalRecordReconciliation,NATIONAL_RECORD_PLAN_GATE,NATIONAL_RECORD_PLAN_GATE_VALUE} from './national-record-reconciliation-plan';
import type {PrismaService} from '../prisma/prisma.service';
const scope={stageId:'stage-by',seasonId:'season-by',classId:'class-a',seriesCode:'USD_BY',countryCode:'BY',classCode:'A',className:'Class A',directionName:'SPL',classUnit:'DB'};
const row=(id:string,value:string,extra:Record<string,unknown>={})=>({id,stageId:scope.stageId,seasonId:scope.seasonId,value,unit:'DB',canonical:true,writerEligible:true,publishedEligible:true,isBest:false,...extra});
const rec=(id:string,resultId:string|null,extra:Record<string,unknown>={})=>({id,resultId,coherent:true,isCurrent:true,isManualOverride:false,refresh:false,...extra});
const admin={sub:'admin',role:'ADMIN' as const,sportAuthorityMode:'LEGACY_RU' as const};
const gatePrevious=process.env[NATIONAL_RECORD_PLAN_GATE];beforeEach(()=>{process.env[NATIONAL_RECORD_PLAN_GATE]=NATIONAL_RECORD_PLAN_GATE_VALUE;});afterEach(()=>{if(gatePrevious===undefined)delete process.env[NATIONAL_RECORD_PLAN_GATE];else process.env[NATIONAL_RECORD_PLAN_GATE]=gatePrevious;});
describe('exact national record reconciliation HOLD plan',()=>{
 it('computes all-time actual writer parity versus publication-only net diffs, no mutation authorization',()=>{
  const p=calculateNationalRecordPlan(scope,[row('unpublished','170.001',{publishedEligible:false}),row('published','160.002'),row('old','150.000',{isBest:true})],[rec('old-record','old')]);
  expect(p).toMatchObject({status:'HOLD',writeAuthorized:false,activationAuthorized:false,writerParity:{winner:{resultId:'unpublished',value:'170.001'},recordAction:{kind:'CREATE',resultId:'unpublished'},clearCurrentRecordIds:['old-record'],clearBestResultIds:['old'],setBestResultId:'unpublished'},publishedOnly:{winner:{resultId:'published'},setBestResultId:'published'}});
  expect(p.blockers).toContain('PUBLICATION_ELIGIBILITY_CHANGES_WINNER');
 });
 it('honors one eligible manual current record, preserves history and detects stale source fields',()=>{
  const p=calculateNationalRecordPlan(scope,[row('top','170'),row('manual','160',{isBest:true}),row('lower','150')],[rec('manual-record','manual',{isManualOverride:true,refresh:true}),rec('history','lower',{isCurrent:false})]);
  expect(p.writerParity).toMatchObject({winner:{resultId:'manual',manual:true},recordAction:{kind:'UPDATE_CURRENT',recordId:'manual-record'},clearCurrentRecordIds:[],clearManualOverrideRecordIds:[],setBestResultId:null});
 });
 it('clears only net stale in-pair current/best/manual flags and does not delete history',()=>{
  const p=calculateNationalRecordPlan(scope,[row('top','170',{writerEligible:false,publishedEligible:false,isBest:true}),row('winner','160'),row('old','150',{writerEligible:false,publishedEligible:false})],[rec('old-record','old',{isManualOverride:true}),rec('winner-record','winner',{isCurrent:false})]);
  expect(p.writerParity).toMatchObject({winner:{resultId:'winner',manual:false},recordAction:{kind:'SET_CURRENT',recordId:'winner-record'},clearCurrentRecordIds:['old-record'],clearManualOverrideRecordIds:['old-record'],clearBestResultIds:['top'],setBestResultId:'winner'});
 });
 it('returns no expected diff for foreign/corrupt, mismatched unit, detached current, duplicate and multiple manual rows',()=>{
  const c=[row('a','170'),row('b','160')];
  for(const [rs,records,reason] of [[[{...c[0],canonical:false}],[],'CONTRADICTORY_PROVENANCE'],[[{...c[0],unit:'OTHER'}],[],'CONTRADICTORY_PROVENANCE'],[c,[rec('wrong','a',{coherent:false})],'CONTRADICTORY_PROVENANCE'],[c,[rec('detached',null)],'DETACHED_CURRENT_RECORD_REQUIRES_REVIEW'],[c,[rec('one','a',{isManualOverride:true}),rec('two','b',{isManualOverride:true})],'MULTIPLE_MANUAL_CURRENT_RECORDS'],[[c[0],c[0]],[],'INCONSISTENT_PAIR'],[[c[1],c[0]],[],'INCONSISTENT_PAIR'],[c,[rec('foreign','unknown')],'INCONSISTENT_PAIR']] as const){
   const plan=calculateNationalRecordPlan(scope,rs,records);expect(plan.blockers).toContain(reason);expect(plan.writerParity).toBeNull();expect(plan.publishedOnly).toBeNull();
  }
 });
 it('rejects invalid ISO, RU/INT aliases, BassRace, malformed payload and over-bound result sets',()=>{
  for(const s of [{...scope,seriesCode:'INT'},{...scope,seriesCode:'RU'},{...scope,countryCode:'ZZ'}])expect(calculateNationalRecordPlan(s,[],[]).blockers).toContain('SCOPE_INVALID');
  expect(calculateNationalRecordPlan({...scope,className:'BassRace 129.9'},[],[]).blockers).toContain('BASSRACE_EXCLUDED');
  expect(calculateNationalRecordPlan(scope,Array(5001).fill(row('x','170')),[]).blockers).toContain('PAIR_TOO_LARGE_OR_INVALID');
  expect(calculateNationalRecordPlan(scope,[row('x','NaN')],[]).blockers).toContain('CONTRADICTORY_PROVENANCE');
 });
 it('default-off gate/invalid actor/client series rejects before any DB transaction',async()=>{
  const tx=jest.fn();const db={$transaction:tx} as unknown as Pick<PrismaService,'$transaction'>;
  delete process.env[NATIONAL_RECORD_PLAN_GATE];await expect(planNationalRecordReconciliation(db,admin,{stageId:scope.stageId,classId:scope.classId})).rejects.toMatchObject({status:404});
  process.env[NATIONAL_RECORD_PLAN_GATE]=NATIONAL_RECORD_PLAN_GATE_VALUE;await expect(planNationalRecordReconciliation(db,{...admin,role:'PARTICIPANT'},{stageId:scope.stageId,classId:scope.classId})).rejects.toMatchObject({status:403});
  await expect(planNationalRecordReconciliation(db,admin,{stageId:scope.stageId,classId:scope.classId,seriesCode:'RU'})).rejects.toMatchObject({status:400});expect(tx).not.toHaveBeenCalled();
 });
 it('proves exact stage after mutex and uses only bound read SQL in a ReadCommitted read-only transaction',async()=>{
  const exec=jest.fn(async()=>0),query=jest.fn<(...v:any[])=>Promise<any>>().mockResolvedValueOnce([scope]).mockResolvedValueOnce([{anchor:scope,candidates:[row('a','170')],records:[]}]);
  const tx={user:{findUnique:jest.fn<()=>Promise<{id:string;role:string;sportAuthorityMode:string;isActive:boolean;emailVerifiedAt:Date}>>().mockResolvedValue({id:admin.sub,role:'ADMIN',sportAuthorityMode:'LEGACY_RU',isActive:true,emailVerifiedAt:new Date()})},$executeRaw:exec,$queryRaw:query};
  const transaction=jest.fn(async(run:(tx:any)=>Promise<unknown>,_options:any)=>run(tx));
  const result=await planNationalRecordReconciliation({$transaction:transaction} as unknown as Pick<PrismaService,'$transaction'>,admin,{stageId:scope.stageId,classId:scope.classId});
  expect(result).toMatchObject({writerParity:{winner:{resultId:'a'}},writeAuthorized:false});expect(transaction).toHaveBeenCalledWith(expect.any(Function),{isolationLevel:'ReadCommitted',maxWait:3000,timeout:15000});
  const calls=exec.mock.calls as unknown as Array<[TemplateStringsArray,...unknown[]]>;expect(calls[0][0].join('')).toContain('SET TRANSACTION READ ONLY');expect(calls[3].slice(1)).toEqual(['usd-record:USD_BY','class-a']);
  expect(query.mock.invocationCallOrder[0]).toBeLessThan(exec.mock.invocationCallOrder[3]);expect(exec.mock.invocationCallOrder[3]).toBeLessThan(query.mock.invocationCallOrder[1]);
  const [sql,...params]=query.mock.calls[1];expect(sql.join('')).toContain('JOIN "RegistrationNumber"');expect(sql.join('')).not.toContain('usd-record:USD_BY');expect(params).toContain(scope.stageId);expect(params).toContain(scope.seriesCode);
 });
});
