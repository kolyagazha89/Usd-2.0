import {jest} from '@jest/globals';
import {EntryFeeAdminService} from './entry-fee-admin.service';
import {parseTariffEdit} from './entry-fee-admin-input';
import {isoCurrencyExponent} from './iso-currency-exponent';

const actor={sub:'admin',role:'ADMIN',sportAuthorityMode:'LEGACY_RU'} as const;
const op1='11111111-1111-4111-8111-111111111111',op2='22222222-2222-4222-8222-222222222222';
const input=(patch:Record<string,unknown>={})=>({operationId:op1,expectedCurrentVersionId:null,mode:'SET',currencyCode:'KZT',currencyExponent:2,enabled:true,baseMinor:'500000',additionalClassMinor:'100000',...patch});
const stageInput=(patch:Record<string,unknown>={})=>input({expectedHostCountryCode:'KZ',expectedSeasonId:'season',expectedSeriesCode:'INT',...patch});
function fixture(){
 const state={country:{code:'KZ',name:'Казахстан',currencyCode:'KZT',currencyExponent:null as number|null,isEnabled:false}, stage:{id:'stage',seasonId:'season',seriesCode:'INT',hostCountryCode:'KZ',status:'DRAFT',isDeleted:false},current:null as any,override:null as any,versions:new Map<string,any>(),stageVersions:new Map<string,any>(),operations:new Map<string,any>(),audits:[] as any[],admin:true,order:[] as string[],scheduleRows:[] as unknown[]};
 const tariff=(map:Map<string,any>)=>({
   findUnique:jest.fn(async({where}:any)=>map.get(where.id)??null),
   aggregate:jest.fn(async()=>({_max:{revision:Math.max(0,...[...map.values()].map(v=>v.revision))||null}})),
   create:jest.fn(async({data}:any)=>{const row={...data,createdAt:new Date('2026-12-30')};map.set(data.id,row);return row;}),
 });
 let queue=Promise.resolve();
 const tx:any={
  $queryRaw:jest.fn(async(parts:TemplateStringsArray,...values:unknown[])=>{
    const sql=parts.join('?');
    if(sql.includes('"User"'))return state.admin?[{id:values[0]}]:[];
    if(sql.includes('AT TIME ZONE'))return state.scheduleRows;
    if(sql.includes('"Stage"')){state.order.push('stage');return [state.stage];}
    if(sql.includes('"Country"')){state.order.push('country');return [{...state.country}];}
    throw new Error(sql);
  }),
  $executeRaw:jest.fn(async()=>0),
  country:{update:jest.fn(async({data}:any)=>{Object.assign(state.country,data);return state.country;})},
  countryEntryFeeTariffCurrent:{findUnique:jest.fn(async()=>state.current),upsert:jest.fn(async({create}:any)=>state.current=create)},
  stageEntryFeeTariffCurrent:{findUnique:jest.fn(async()=>state.override),upsert:jest.fn(async({create}:any)=>state.override=create),delete:jest.fn(async()=>{state.override=null;})},
  countryEntryFeeTariffVersion:tariff(state.versions),stageEntryFeeTariffVersion:tariff(state.stageVersions),
  entryFeeTariffOperation:{findUnique:jest.fn(async({where}:any)=>state.operations.get(where.id)??null),create:jest.fn(async({data}:any)=>{const row={...data,createdAt:new Date('2026-12-30')};state.operations.set(data.id,row);return row;})},
  auditLog:{create:jest.fn(async({data}:any)=>{state.audits.push(data);return data;})},
 };
 const db={$transaction:jest.fn((fn:(tx:any)=>Promise<any>)=>{const next=queue.then(()=>fn(tx));queue=next.then(()=>undefined,()=>undefined);return next;})};
 return {state,tx,db,service:new EntryFeeAdminService(db as never)};
}
describe('entry fee admin exact contract',()=>{
 it.each([
  [{hostCountryCode:'KZ',season:{seriesCode:'INT'},date:new Date('2027-01-02T12:00:00Z'),eventTimeZone:'Asia/Almaty',startsAt:new Date('2027-01-01T20:30:00Z'),startTimeMsk:null},[{id:'stage',startsAt:'2027-01-01T19:30:00.000Z'}],{status:'ZONED',calendarDate:'2027-01-02',localTime:'00:30',timeZone:'Asia/Almaty',startsAt:'2027-01-01T19:30:00.000Z',utcOffsetSeconds:18000}],
  [{hostCountryCode:'KZ',season:{seriesCode:'INT'},date:new Date('2027-01-02T12:00:00Z'),eventTimeZone:null,startsAt:null,startTimeMsk:'10:00'},[{id:'stage',startsAt:null}],{status:'UNAVAILABLE',calendarDate:'2027-01-02',reason:'ZONE_REQUIRED'}],
  [{hostCountryCode:'RU',season:{seriesCode:'RU'},date:new Date('2027-01-02T12:00:00Z'),eventTimeZone:null,startsAt:null,startTimeMsk:'11:15'},[],{status:'LEGACY_MSK',calendarDate:'2027-01-02',localTime:'11:15',timeZone:'Europe/Moscow'}],
  [{hostCountryCode:'KZ',season:{seriesCode:null},date:new Date('2027-01-02T12:00:00Z'),eventTimeZone:'Asia/Almaty',startsAt:null,startTimeMsk:null},[{id:'stage',startsAt:'2027-01-01T19:30:00.000Z'}],{status:'ZONED',calendarDate:'2027-01-02',localTime:'00:30',utcOffsetSeconds:18000}],
 ])('returns authoritative schedule in selected stage detail without writing or assuming timezone: %j',async(row,raw,expected)=>{
  const {service,tx,state}=fixture();const actual={id:'stage',name:'Synthetic',stageNumber:1,status:'DRAFT',isDeleted:false,hostCountry:null,entryFeeTariffCurrents:[],...row};
  tx.stage={findUnique:jest.fn(async()=>actual)};tx.stageEntryFeeTariffVersion.findMany=jest.fn(async()=>[]);state.scheduleRows=raw;
  const result=await service.stage(actor,'stage');expect(result.stage).toMatchObject({date:row.date.toISOString(),schedule:expected});
  expect(tx.stage.findUnique).toHaveBeenCalledWith(expect.objectContaining({select:expect.objectContaining({date:true,eventTimeZone:true,startTimeMsk:true})}));
  const reads=tx.$queryRaw.mock.calls.filter(([parts]:[TemplateStringsArray])=>parts.join('?').includes('AT TIME ZONE'));
  if(raw.length){expect(reads).toHaveLength(1);expect(tx.stage.findUnique).toHaveBeenCalledTimes(1);expect(tx.stage.findUnique.mock.calls[0][0].select).not.toHaveProperty('startsAt');}
  else{expect(reads).toHaveLength(0);expect(tx.stage.findUnique).toHaveBeenCalledWith({where:{id:'stage'},select:{id:true,startsAt:true}});expect(result.stage.schedule).not.toHaveProperty('utcOffsetSeconds');}
  expect(state.audits).toHaveLength(0);expect(state.operations.size).toBe(0);
 });
 it.each([[],[{id:'other',startsAt:'2027-01-01T19:30:00.000Z'}],[{id:'stage',startsAt:'INVALID'}],[{id:'stage',startsAt:'2027-01-02T00:30:00+05:00'}],[{id:'stage',startsAt:'2027-01-01T19:30:00Z'}],[{id:'stage',startsAt:'2027-01-01T19:30:00.000Z'},{id:'stage',startsAt:'2027-01-01T19:30:00.000Z'}]].map(raw=>[raw]))('regional stage never guesses from malformed or missing raw UTC proof %j',async(raw)=>{
  const {service,tx,state}=fixture();tx.stage={findUnique:jest.fn(async()=>({id:'stage',name:'Synthetic',stageNumber:1,status:'DRAFT',isDeleted:false,hostCountry:null,entryFeeTariffCurrents:[],hostCountryCode:'KZ',season:{seriesCode:'INT'},date:new Date('2027-01-02T12:00:00Z'),eventTimeZone:'Asia/Almaty',startsAt:new Date('2027-01-01T19:30:00Z'),startTimeMsk:'10:00'}))};tx.stageEntryFeeTariffVersion.findMany=jest.fn(async()=>[]);state.scheduleRows=raw;
  expect((await service.stage(actor,'stage')).stage.schedule).toEqual({status:'UNAVAILABLE',calendarDate:'2027-01-02',timeZone:null,localTime:null,startsAt:null,reason:'INVALID_EXPLICIT_SCHEDULE'});
 });
 it('uses the official ISO published exponents, no Intl or default fallback',()=>{
   expect(['RUB','KZT','BYN','MGA','IQD','JPY','CLF','XXX','ZZZ'].map(isoCurrencyExponent)).toEqual([2,2,2,2,3,0,4,null,null]);
   expect(()=>parseTariffEdit('COUNTRY',input({currencyExponent:0}))).toThrow();
 });
 it.each([{actorId:'fake'},{baseMinor:500000},{baseMinor:'0001'},{baseMinor:'9007199254740992'},{additionalClassMinor:'-1'},{expectedCurrentVersionId:undefined},{enabled:'true'},{currencyCode:'ZZZ'},{operationId:'bad'}])('rejects invalid or extra body field %j', patch=>{
  expect(()=>parseTariffEdit('COUNTRY',input(patch))).toThrow('ENTRY_FEE_INPUT_INVALID');
 });
 it('requires explicit stage context and inherit shape',()=>{
  expect(()=>parseTariffEdit('STAGE',input())).toThrow();
  expect(()=>parseTariffEdit('STAGE',stageInput({mode:'INHERIT'}))).toThrow();
 });
 it('denies non-global, inactive, LAN and stale claims before any write',async()=>{
  const {service,state,tx}=fixture();
  await expect(service.editCountry({...actor,role:'PARTICIPANT'} as never,'KZ',input())).rejects.toMatchObject({status:403});
  await expect(service.editCountry({...actor,sportAuthorityMode:'SCOPED'} as never,'KZ',input())).rejects.toMatchObject({status:403});
  state.admin=false;
  await expect(service.editCountry(actor,'KZ',input())).rejects.toMatchObject({status:403});
  state.admin=true;
  const old=process.env.USD_VENUE_LAN_MODE; process.env.USD_VENUE_LAN_MODE='true';
  try{await expect(service.editCountry(actor,'KZ',input())).rejects.toMatchObject({status:403});}finally{if(old===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=old;}
  expect(tx.country.update).not.toHaveBeenCalled();expect(state.versions.size).toBe(0);
 });
 it('creates explicit currency config and immutable revision, audits once, exposes string amounts',async()=>{
  const {service,state}=fixture();
  const result=await service.editCountry(actor,'KZ',input());
  expect(result).toMatchObject({operationId:op1,originalVersionId:null,resultVersionId:op1,version:{revision:1,baseMinor:'500000',additionalClassMinor:'100000',enabled:true}});
  expect(state.country.currencyExponent).toBe(2); expect(state.country.isEnabled).toBe(false);expect(state.audits).toHaveLength(1);
  expect(state.versions.get(op1).baseMinor).toBe(500000n);
  expect(await service.editCountry(actor,'KZ',input())).toEqual(result);
  expect(state.audits).toHaveLength(1);
 });
 it('serializes competing CAS, denies changed idempotency key and never re-points replay',async()=>{
  const {service,state}=fixture();
  const first=await service.editCountry(actor,'KZ',input());
  const settled=await Promise.allSettled([
    service.editCountry(actor,'KZ',input({operationId:op2,expectedCurrentVersionId:op1,baseMinor:'0'})),
    service.editCountry(actor,'KZ',input({operationId:'33333333-3333-4333-8333-333333333333',expectedCurrentVersionId:op1,baseMinor:'1'})),
  ]);
  expect(settled.filter(x=>x.status==='fulfilled')).toHaveLength(1);expect(settled.filter(x=>x.status==='rejected')).toHaveLength(1);
  const pointer=state.current.versionId;
  expect(await service.editCountry(actor,'KZ',input())).toEqual(first);expect(state.current.versionId).toBe(pointer);
  await expect(service.editCountry(actor,'KZ',input({baseMinor:'1'}))).rejects.toMatchObject({status:409});
  await expect(service.editCountry({...actor,sub:'other'},'KZ',input())).rejects.toMatchObject({status:409});
  await expect(service.editStage(actor,'stage',stageInput())).rejects.toMatchObject({status:409});
  expect(state.versions.size).toBe(2);
 });
 it('rejects stale scope and wrong currency; explicit disabled stage override and inheritance remain distinct',async()=>{
  const {service,state}=fixture();state.country.currencyExponent=2;
  await expect(service.editStage(actor,'stage',stageInput({expectedSeriesCode:'RU'}))).rejects.toMatchObject({status:409});
  await expect(service.editStage(actor,'stage',stageInput({currencyCode:'RUB'}))).rejects.toMatchObject({status:409});
  const result=await service.editStage(actor,'stage',stageInput({enabled:false,baseMinor:'0',additionalClassMinor:'0'}));
  expect(result.version).toMatchObject({enabled:false,baseMinor:'0'}); expect(state.override.versionId).toBe(op1);
  expect(state.order.slice(-2)).toEqual(['stage','country']);
  const inherit={operationId:op2,expectedCurrentVersionId:op1,mode:'INHERIT',currencyCode:'KZT',currencyExponent:2,expectedHostCountryCode:'KZ',expectedSeasonId:'season',expectedSeriesCode:'INT'};
  const inherited=await service.editStage(actor,'stage',inherit);
  expect(inherited).toMatchObject({mode:'INHERIT',resultVersionId:null,version:null});expect(state.override).toBeNull();
  expect(await service.editStage(actor,'stage',inherit)).toEqual(inherited);
  expect(state.stageVersions.size).toBe(1);expect(state.audits).toHaveLength(2);
 });
 it('records an explicit no-op inherit and rejects obsolete replay by stale authority',async()=>{
   const {service,state}=fixture();state.country.currencyExponent=2;
   const body={operationId:op1,expectedCurrentVersionId:null,mode:'INHERIT',currencyCode:'KZT',currencyExponent:2,
      expectedHostCountryCode:'KZ',expectedSeasonId:'season',expectedSeriesCode:'INT'};
   const receipt=await service.editStage(actor,'stage',body);
   expect(receipt).toMatchObject({originalVersionId:null,resultVersionId:null,version:null});
   expect(state.operations.size).toBe(1);expect(state.stageVersions.size).toBe(0);
   await service.editStage(actor,'stage',stageInput({operationId:op2}));
   expect(await service.editStage(actor,'stage',body)).toEqual(receipt);
   expect(state.override.versionId).toBe(op2);
   state.admin=false;
   await expect(service.editStage(actor,'stage',body)).rejects.toMatchObject({status:403});
 });
 it('does not silently configure a stage currency or alter historical/deleted stage tariffs',async()=>{
   const {service,state}=fixture();
   await expect(service.editStage(actor,'stage',stageInput())).rejects.toMatchObject({status:409});
   expect(state.country.currencyExponent).toBeNull();
   state.country.currencyExponent=2;state.stage.status='COMPLETED';
   await expect(service.editStage(actor,'stage',stageInput())).rejects.toMatchObject({status:409});
   state.stage.status='DRAFT';state.stage.isDeleted=true;
   await expect(service.editStage(actor,'stage',stageInput())).rejects.toMatchObject({status:409});
   expect(state.stageVersions.size).toBe(0);expect(state.operations.size).toBe(0);
 });
});
