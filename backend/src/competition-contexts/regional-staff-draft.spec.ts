import {readRegionalStaffDraftInput,readRegionalStaffWithdrawInput} from './regional-staff-draft';

describe('regional staff draft input',()=>{
 const revision='71ff53e2-7c14-4a31-a004-8b84ba018ada';
 const valid={role:'JUDGE',countryCode:'RU',stageId:'fixture-stage',expectedRevision:revision};
 it('accepts exact own data and explicit null scope; no implicit defaults',()=>{
  expect(readRegionalStaffDraftInput(valid)).toEqual(valid);
  expect(readRegionalStaffDraftInput({role:'PARTNER',countryCode:'KZ',stageId:null,expectedRevision:null})).toMatchObject({role:'PARTNER',stageId:null});
  expect(readRegionalStaffWithdrawInput({expectedRevision:revision})).toBe(revision);
 });
 it('rejects unknown keys, foreign role, invalid ISO, hidden values or missing scope',()=>{
  for(const candidate of [null,[],{...valid,seriesCode:'INT'},{...valid,role:'ADMIN'},{...valid,role:'PARTNER'},{...valid,countryCode:'ZZ'},{...valid,countryCode:'ru'},{...valid,stageId:undefined},{...valid,expectedRevision:'old'},{...valid,expectedRevision:revision.toUpperCase()},Object.create(valid)])
   expect(()=>readRegionalStaffDraftInput(candidate)).toThrow();
  for(const candidate of [{expectedRevision:null},{expectedRevision:revision,role:'JUDGE'},Object.create({expectedRevision:revision})])expect(()=>readRegionalStaffWithdrawInput(candidate)).toThrow();
 });
 it('rejects accessors and proxies without evaluating a getter or trap',()=>{
  let touched=0;
  const value={...valid};Object.defineProperty(value,'role',{enumerable:true,get(){touched++;return 'JUDGE';}});
  const proxy=new Proxy(valid,{ownKeys(){touched++;return Reflect.ownKeys(valid);}});
  expect(()=>readRegionalStaffDraftInput(value)).toThrow();
  expect(()=>readRegionalStaffDraftInput(proxy)).toThrow();
  expect(touched).toBe(0);
 });
});
