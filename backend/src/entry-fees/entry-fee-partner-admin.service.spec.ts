import {jest} from '@jest/globals';
import {ForbiddenException} from '@nestjs/common';

const releaseSha='a'.repeat(40);
const begin=jest.fn<(...args:any[])=>Promise<any>>();
const assertCurrent=jest.fn<(...args:any[])=>Promise<void>>();
const readAuthority=jest.fn<(...args:any[])=>Promise<any>>();
jest.unstable_mockModule('../competition-contexts/country-partner-admin-authority',()=>({
 beginCountryPartnerAdminWrite:begin,
 assertCurrentCountryPartnerAdmin:assertCurrent,
 requireAuthenticatedCountryPartnerAdmin:readAuthority,
}));
jest.unstable_mockModule('../release-info',()=>({readReleaseInfo:()=>({revision:releaseSha})}));
const {EntryFeeAdminService}=await import('./entry-fee-admin.service');
const actor={user:{sub:'partner-kz',role:'PARTICIPANT',sportAuthorityMode:'SCOPED'},authenticatedSessionFamilyId:'family',authenticatedAccessExpiresAt:Date.now()+100000} as const;
const op1='11111111-1111-4111-8111-111111111111',op2='22222222-2222-4222-8222-222222222222';
const input=(patch:Record<string,unknown>={})=>({operationId:op1,expectedCurrentVersionId:null,mode:'SET',currencyCode:'KZT',currencyExponent:2,enabled:true,baseMinor:'500000',additionalClassMinor:'100000',...patch});
const stageInput=(patch:Record<string,unknown>={})=>input({expectedHostCountryCode:'KZ',expectedSeasonId:'season',expectedSeriesCode:'KZ',...patch});

function fixture(){
 const state={
   grant:{actorId:actor.user.sub,operationId:'grant-1',receiptDigest:'b'.repeat(64),countryCode:'KZ',seriesCode:'KZ'}, active:true, failFinal:false, foreignInheritance:false,
   country:{code:'KZ',name:'Казахстан',currencyCode:'KZT',currencyExponent:2 as number|null,isEnabled:true},
   stage:{id:'stage',seasonId:'season',seriesCode:'KZ',hostCountryCode:'KZ',status:'DRAFT',isDeleted:false},
   current:null as any,override:null as any, versions:new Map<string,any>(),stageVersions:new Map<string,any>(),ops:new Map<string,any>(),audits:[] as any[],order:[] as string[],
 };
 const tariff=(map:Map<string,any>)=>({
   findUnique:jest.fn(async({where}:any)=>map.get(where.id)??null),
   aggregate:jest.fn(async()=>({_max:{revision:Math.max(0,...[...map.values()].map(v=>v.revision))||null}})),
   create:jest.fn(async({data}:any)=>{const row={...data,createdAt:new Date('2026-12-30')};map.set(data.id,row);return row;}),
   findMany:jest.fn(async()=>[]),
 });
 let queue=Promise.resolve();
 const tx:any={
  $queryRaw:jest.fn(async(parts:TemplateStringsArray,...values:unknown[])=>{
    const sql=parts.join('?');
    if(sql.includes('SELECT EXISTS')&&sql.includes('"StageEntryFeeTariffCurrent"')){state.order.push('inheritance-check');expect(sql).toContain('IS DISTINCT FROM');expect(values).toEqual(['KZ','KZ']);return [{blocked:state.foreignInheritance}];}
    if(sql.includes('SELECT v.id FROM "StageEntryFeeTariffVersion"'))return [];
    if(sql.includes('"Stage"')){state.order.push('stage');expect(sql).not.toContain('COALESCE');expect(sql).toContain('NOWAIT');return state.stage.hostCountryCode===values[1]&&state.stage.seriesCode===values[2]&&state.stage.id===values[0]&&!state.stage.isDeleted?[{...state.stage}]:[];}
    if(sql.includes('"Country"')){state.order.push('country');expect(sql).toContain('FOR UPDATE NOWAIT');return values[0]===state.country.code?[{...state.country}]:[];}
    throw Error(sql);
  }),
  $executeRaw:jest.fn(async(parts:TemplateStringsArray)=>{const sql=parts.join('?');if(sql.includes('USD_ENTRY_FEE_ADMIN_OPERATION'))state.order.push('operation');if(sql.includes('LOCK TABLE')){expect(sql).toContain('IN SHARE MODE NOWAIT');state.order.push('stabilize-inheritance');}if(sql.includes('hashtext(?)')&&!sql.includes('USD_ENTRY_FEE_ADMIN_OPERATION'))state.order.push('stage-advisory');return 0;}),
  country:{
    update:jest.fn(async()=>{throw Error('regional currency mutation forbidden');}),
    findUnique:jest.fn(async({where}:any)=>where.code===state.country.code?{...state.country,entryFeeTariffCurrents:[]}:null),
  },
  stage:{
    count:jest.fn(async()=>1),findMany:jest.fn(async()=>[]),findUnique:jest.fn(async()=>null)
  },
  countryEntryFeeTariffCurrent:{findUnique:jest.fn(async()=>state.current),upsert:jest.fn(async({create}:any)=>state.current=create)},
  stageEntryFeeTariffCurrent:{findUnique:jest.fn(async()=>state.override),upsert:jest.fn(async({create}:any)=>state.override=create),delete:jest.fn(async()=>state.override=null)},
  countryEntryFeeTariffVersion:tariff(state.versions),stageEntryFeeTariffVersion:tariff(state.stageVersions),
  entryFeeTariffOperation:{findUnique:jest.fn(async({where}:any)=>state.ops.get(where.id)??null),create:jest.fn(async({data}:any)=>{const row={...data,createdAt:new Date('2026-12-30')};state.ops.set(data.id,row);return row;})},
  auditLog:{create:jest.fn(async({data}:any)=>{state.audits.push(data);return data;})},
 };
 begin.mockImplementation(async()=>{state.order.push('begin');if(!state.active)throw new ForbiddenException();return {...state.grant};});
 assertCurrent.mockImplementation(async()=>{state.order.push('assert-current');if(!state.active||state.failFinal)throw new ForbiddenException();});
 readAuthority.mockImplementation(async()=>{state.order.push('read-authority');if(!state.active)throw new ForbiddenException();return {...state.grant};});
 const db={$transaction:jest.fn((fn:(tx:any)=>Promise<any>)=>{const next=queue.then(()=>fn(tx));queue=next.then(()=>undefined,()=>undefined);return next;})};
 return {state,tx,db,service:new EntryFeeAdminService(db as never)};
}
const gate='USD_PARTNER_COUNTRY_TARIFF_ADMIN_RELEASE',sha='USD_PARTNER_COUNTRY_TARIFF_ADMIN_RELEASE_SHA',oldGate=process.env[gate],oldSha=process.env[sha],oldLan=process.env.USD_VENUE_LAN_MODE;
const restore=(key:string,value:string|undefined)=>{if(value===undefined)delete process.env[key];else process.env[key]=value;};
beforeEach(()=>{jest.clearAllMocks();process.env[gate]='partner-country-tariff-admin-v1';process.env[sha]=releaseSha;delete process.env.USD_VENUE_LAN_MODE;});
afterEach(()=>{restore(gate,oldGate);restore(sha,oldSha);restore('USD_VENUE_LAN_MODE',oldLan);});

describe('regional partner tariff administration, separately gated',()=>{
 it('denies gate off, LAN, global admin and ordinary participant without entering the domain',async()=>{
   const {service,db,state}=fixture();
   delete process.env[gate];
   await expect(service.editPartnerCountry(actor,'KZ',input())).rejects.toMatchObject({status:503});
   process.env[gate]='partner-country-tariff-admin-v1';process.env[sha]='b'.repeat(40);
   await expect(service.editPartnerCountry(actor,'KZ',input())).rejects.toMatchObject({status:503});
   process.env[sha]=releaseSha;process.env.USD_VENUE_LAN_MODE='true';
   await expect(service.editPartnerCountry(actor,'KZ',input())).rejects.toMatchObject({status:403});
   delete process.env.USD_VENUE_LAN_MODE;
   await expect(service.editPartnerCountry({...actor,user:{sub:'central',role:'ADMIN',sportAuthorityMode:'LEGACY_RU'}},'KZ',input())).rejects.toMatchObject({status:403});
   await expect(service.editPartnerCountry({...actor,user:{sub:'participant',role:'PARTICIPANT',sportAuthorityMode:'LEGACY_RU'}},'KZ',input())).rejects.toMatchObject({status:403});
   expect(db.$transaction).not.toHaveBeenCalled();expect(state.versions.size).toBe(0);
 });
 it('allows own country tariff but never configures currency metadata; grant is checked after final target lock',async()=>{
   const {service,state,tx}=fixture();
   const result=await service.editPartnerCountry(actor,'KZ',input());
   expect(result.version).toMatchObject({revision:1,baseMinor:'500000'});
   expect(state.order).toEqual(['begin','operation','stabilize-inheritance','country','assert-current','inheritance-check']);
   expect(state.audits[0].metadata).toMatchObject({authorityOperationId:'grant-1',countryCode:'KZ'});
   expect(tx.country.update).not.toHaveBeenCalled();
   const replay=await service.editPartnerCountry(actor,'KZ',input());
   expect(replay).toEqual(result);expect(state.audits).toHaveLength(1);
   state.grant={...state.grant,operationId:'grant-2'};
   await expect(service.editPartnerCountry(actor,'KZ',input())).rejects.toMatchObject({status:409});
   expect(state.audits).toHaveLength(1);
 });
 it('rejects country mismatch and unconfigured currency without any mutation',async()=>{
   const {service,state,tx}=fixture();
   await expect(service.editPartnerCountry(actor,'BY',input())).rejects.toMatchObject({status:403});
   state.country.currencyExponent=null;
   await expect(service.editPartnerCountry(actor,'KZ',input())).rejects.toMatchObject({status:409});
   expect(state.versions.size).toBe(0);expect(tx.country.update).not.toHaveBeenCalled();expect(state.audits).toHaveLength(0);
 });
 it('blocks shared physical-host default inherited in any different series before changing the current version',async()=>{
   const {service,state}=fixture();state.foreignInheritance=true;
   await expect(service.editPartnerCountry(actor,'KZ',input())).rejects.toMatchObject({status:409,message:'ENTRY_FEE_SHARED_COUNTRY_DEFAULT_CONFLICT'});
   expect(state.current).toBeNull();expect(state.versions.size).toBe(0);expect(state.audits).toHaveLength(0);
   state.foreignInheritance=false;await service.editPartnerCountry(actor,'KZ',input());state.foreignInheritance=true;
   // Historical replay is safe and must never mutate the current pointer.
   expect((await service.editPartnerCountry(actor,'KZ',input())).operationId).toBe(op1);
   await expect(service.editPartnerCountry(actor,'KZ',input({operationId:op2,expectedCurrentVersionId:op1}))).rejects.toMatchObject({status:409});
   expect(state.audits).toHaveLength(1);
 });
 it('does not replace a prior stage override whose provenance belongs to another series',async()=>{
   const {service,state}=fixture();await service.editPartnerStage(actor,'stage',stageInput());
   state.ops.get(op1).seriesCode='INT';
   await expect(service.editPartnerStage(actor,'stage',stageInput({operationId:op2,expectedCurrentVersionId:op1}))).rejects.toMatchObject({status:409});
   expect(state.stageVersions.size).toBe(1);expect(state.override.versionId).toBe(op1);
 });
 it('scopes stage by explicit host and national series, never accepts INT or stale foreign replay',async()=>{
   const {service,state}=fixture();
   await expect(service.editPartnerStage(actor,'stage',stageInput({expectedSeriesCode:'INT'}))).rejects.toMatchObject({status:403});
   state.stage.seriesCode='INT';
   await expect(service.editPartnerStage(actor,'stage',stageInput())).rejects.toMatchObject({status:404});
   state.stage.seriesCode='KZ';state.stage.hostCountryCode='BY';
   await expect(service.editPartnerStage(actor,'stage',stageInput())).rejects.toMatchObject({status:404});
   state.stage.hostCountryCode='KZ';
   const first=await service.editPartnerStage(actor,'stage',stageInput());
   expect(first.version).toMatchObject({stageId:'stage',countryCode:'KZ'});
   expect(state.order.slice(-6)).toEqual(['begin','operation','stage-advisory','stage','country','assert-current']);
   state.stage.status='COMPLETED';
   expect(await service.editPartnerStage(actor,'stage',stageInput())).toEqual(first);
   state.stage.hostCountryCode='BY';
   await expect(service.editPartnerStage(actor,'stage',stageInput())).rejects.toMatchObject({status:404});
   expect(state.stageVersions.size).toBe(1);expect(state.audits).toHaveLength(1);
 });
 it('rechecks authority after target locks and blocks both initial write and replay after revocation',async()=>{
   const {service,state}=fixture();
   state.failFinal=true;
   await expect(service.editPartnerCountry(actor,'KZ',input())).rejects.toMatchObject({status:403});
   expect(state.versions.size).toBe(0);
   state.failFinal=false;await service.editPartnerCountry(actor,'KZ',input());
   state.active=false;
   await expect(service.editPartnerCountry(actor,'KZ',input())).rejects.toMatchObject({status:403});
   expect(state.audits).toHaveLength(1);
 });
 it('filters read counts and pages at the query boundary, never trusts country or host alone',async()=>{
   const {service,tx,state}=fixture();
   const countries=await service.partnerCountries(actor);
   expect(countries.items).toHaveLength(1);expect(countries.items[0]?.code).toBe('KZ');
   await expect(service.partnerCountry(actor,'RU')).rejects.toMatchObject({status:403});
   await service.partnerStages(actor,'2');
   const expected={isDeleted:false,hostCountryCode:'KZ',season:{seriesCode:'KZ'}};
   expect(tx.stage.count).toHaveBeenLastCalledWith({where:expected});
   expect(tx.stage.findMany).toHaveBeenLastCalledWith(expect.objectContaining({where:expected,skip:50,take:50}));
   state.active=false;
   await expect(service.partnerStages(actor)).rejects.toMatchObject({status:403});
 });
 it('serializes competing CAS writes; stale replay never repoints tariff',async()=>{
   const {service,state}=fixture();const first=await service.editPartnerCountry(actor,'KZ',input());
   const outcome=await Promise.allSettled([service.editPartnerCountry(actor,'KZ',input({operationId:op2,expectedCurrentVersionId:op1,baseMinor:'0'})),service.editPartnerCountry(actor,'KZ',input({operationId:'33333333-3333-4333-8333-333333333333',expectedCurrentVersionId:op1,baseMinor:'1'}))]);
   expect(outcome.filter(x=>x.status==='fulfilled')).toHaveLength(1);
   const id=state.current.versionId;
   expect(await service.editPartnerCountry(actor,'KZ',input())).toEqual(first);
   expect(state.current.versionId).toBe(id);expect(state.audits).toHaveLength(2);
 });
});
