import {readJudgeGrantInput,readJudgeRevokeInput} from './country-judge-assignment-v2';
const op='11111111-1111-4111-8111-111111111111',prior='22222222-2222-4222-8222-222222222222',digest='a'.repeat(64);
const grant={operationId:op,participantId:'public-profile',stageId:null,expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null};
describe('country judge assignment V2 strict inputs',()=>{
 it('permits fresh exact scope and regrant with CAS, never client-supplied country or role',()=>{
  expect(readJudgeGrantInput(grant)).toEqual(grant);
  expect(readJudgeGrantInput({...grant,stageId:'stage',expectedGeneration:2,previousOperationId:prior,previousReceiptDigest:digest})).toMatchObject({stageId:'stage',expectedGeneration:2});
  for(const field of [{countryCode:'RU'},{seriesCode:'INT'},{role:'ADMIN'},{userId:'hidden-account'},{globalAuthority:true}])expect(()=>readJudgeGrantInput({...grant,...field})).toThrow();
 });
 it('rejects invalid CAS, stage, operation, profile and accessor/proxy shapes',()=>{
  for(const patch of [{stageId:''},{participantId:' '},{operationId:'bad'},{expectedGeneration:-1},{expectedGeneration:256},{expectedGeneration:0,previousOperationId:prior},{expectedGeneration:2,previousReceiptDigest:digest},{expectedGeneration:1,previousOperationId:op,previousReceiptDigest:digest}])expect(()=>readJudgeGrantInput({...grant,...patch})).toThrow();
  let called=0;const bad=Object.defineProperty({...grant},'participantId',{enumerable:true,get(){called++;return 'public-profile';}});
  expect(()=>readJudgeGrantInput(bad)).toThrow();expect(()=>readJudgeGrantInput(new Proxy(grant,{get(){called++;throw Error('trap');}}))).toThrow();expect(called).toBe(0);
 });
 it('revoke needs exact previous generation and receipt; no new target or role authority',()=>{
  const body={operationId:op,expectedGeneration:1,previousOperationId:prior,previousReceiptDigest:digest};
  expect(readJudgeRevokeInput(body)).toEqual(body);
  for(const patch of [{expectedGeneration:0},{previousOperationId:null},{previousReceiptDigest:null},{countryCode:'KZ'},{stageId:'another'},{participantId:'other'}])expect(()=>readJudgeRevokeInput({...body,...patch})).toThrow();
 });
});
