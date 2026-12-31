import {randomUUID} from 'node:crypto';
import {jest} from '@jest/globals';
import {readPartnerSeasonInput,requireEmptyPartnerSeasonQuery,writeRegionalPartnerSeason,PARTNER_SEASON_OPERATIONS_GATE,PARTNER_SEASON_OPERATIONS_SHA} from './regional-partner-seasons';

const operationId=randomUUID(),rev='a'.repeat(64);
const create={operationId,year:2027,name:' Казахстан 2027 ',description:'Описание\r\nСезон'};
const edit={operationId,expectedRevision:rev,name:'Казахстан 2028',description:null};
const transition={operationId,expectedRevision:rev};
describe('country partner seasons exact input and default-off boundaries',()=>{
 it('normalizes text and line breaks but not identity; creates draft only',()=>{
  expect(readPartnerSeasonInput('CREATE',create)).toEqual({operationId,year:2027,expectedRevision:null,fields:{name:'Казахстан 2027',description:'Описание\nСезон'}});
  expect(readPartnerSeasonInput('UPDATE',edit)).toEqual({operationId,year:null,expectedRevision:rev,fields:{name:'Казахстан 2028',description:null}});
  for(const operation of ['ACTIVATE','CLOSE'] as const)expect(readPartnerSeasonInput(operation,transition)).toEqual({operationId,year:null,expectedRevision:rev,fields:null});
 });
 it.each([null,[],{}, {...create,countryCode:'KZ'},{...create,seriesCode:'KZ'},{...create,stageId:'other'},
  {...create,scope:'RU'},{...create,year:2027.1},{...create,year:'2027'},{...create,year:3001},
  {...create,isActive:true},{...create,status:'ACTIVE'},{...create,eligibleCountries:[]},{...create,qualificationRules:{}},
  {...create,operationId:'bad'},{...create,operationId:operationId.toUpperCase()},{...create,name:' '},
  {...create,name:'x'.repeat(161)},{...create,name:'X\u202eY'},{...create,description:'x'.repeat(2001)},{...create,description:'\u0000'},
  {...create,description:'x\u202e'},{...create,description:[]},
 ])('rejects malformed or out-of-scope creation payload %j',raw=>{
  expect(()=>readPartnerSeasonInput('CREATE',raw)).toThrow();
 });
 it.each([{}, {...edit,year:2028},{...edit,status:'ACTIVE'},{...edit,isActive:true},{...edit,countryCode:'KZ'},{...edit,seriesCode:'INT'},
  {...edit,expectedRevision:'bad'},{...edit,expectedRevision:rev.toUpperCase()},
 ])('edits cannot change immutable year, scope or status %j',raw=>expect(()=>readPartnerSeasonInput('UPDATE',raw)).toThrow());
 it.each([{}, {...transition,name:'x'},{...transition,status:'ACTIVE'},{...transition,stageId:'other'}, {...transition,operationId:'bad'}])('explicit state command has no mutable field %j',raw=>{
  expect(()=>readPartnerSeasonInput('ACTIVATE',raw)).toThrow();expect(()=>readPartnerSeasonInput('CLOSE',raw)).toThrow();
 });
 it('rejects non-enumerable properties, accessors and proxies without evaluating getters',()=>{
  const read=jest.fn(()=>{throw Error('must not execute');}),access={...create};
  Object.defineProperty(access,'name',{get:read,enumerable:true});const trap=jest.fn(()=>{throw Error('must not execute')});
  const proxy=new Proxy(create,{getPrototypeOf:trap});for(const raw of [access,proxy])expect(()=>readPartnerSeasonInput('CREATE',raw)).toThrow();
  expect(read).not.toHaveBeenCalled();expect(trap).not.toHaveBeenCalled();
 });
 it.each([{scope:'KZ'},{countryCode:'KZ'},{seriesCode:'INT'},{'scope[]':['KZ']},null])('rejects request query scope %j',raw=>expect(()=>requireEmptyPartnerSeasonQuery(raw)).toThrow());
 it('grants no DB entry when operation gate missing or stale, even valid input',async()=>{
  const db={$transaction:jest.fn()},oldGate=process.env[PARTNER_SEASON_OPERATIONS_GATE],oldSha=process.env[PARTNER_SEASON_OPERATIONS_SHA];
  try{
   delete process.env[PARTNER_SEASON_OPERATIONS_GATE];delete process.env[PARTNER_SEASON_OPERATIONS_SHA];
   await expect(writeRegionalPartnerSeason(db as never,{} as never,'CREATE',null,create)).rejects.toMatchObject({status:503});
   expect(db.$transaction).not.toHaveBeenCalled();
   await expect(writeRegionalPartnerSeason(db as never,{} as never,'CREATE','unexpected',create)).rejects.toMatchObject({status:400});
   await expect(writeRegionalPartnerSeason(db as never,{} as never,'UPDATE','bad/id',edit)).rejects.toMatchObject({status:400});
   expect(db.$transaction).not.toHaveBeenCalled();
  }finally{if(oldGate===undefined)delete process.env[PARTNER_SEASON_OPERATIONS_GATE];else process.env[PARTNER_SEASON_OPERATIONS_GATE]=oldGate;if(oldSha===undefined)delete process.env[PARTNER_SEASON_OPERATIONS_SHA];else process.env[PARTNER_SEASON_OPERATIONS_SHA]=oldSha;}
 });
});
