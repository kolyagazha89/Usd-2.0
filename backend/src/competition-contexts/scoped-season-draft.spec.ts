import {jest} from '@jest/globals';
import {createScopedSeasonDraft} from './scoped-season-draft';

const gate='USD_FOREIGN_SEASON_DRAFT_RELEASE';
const enable='POST_CONTRACT_ROLLBACK_RETIRED_V1';
const actor={sub:'fixture-admin',role:'ADMIN',sportAuthorityMode:'LEGACY_RU'} as any;
const input={seriesCode:'USD_BY',year:2027,expectedKind:'NATIONAL',expectedCountryCode:'BY',name:'Беларусь 2027'};
const expr=`COALESCE("seriesCode", 'RU'::character varying)`;
const index=(name:string,key1:string,extra:Record<string,unknown>={})=>({name,method:'btree',unique:true,primary:false,live:true,valid:true,ready:true,keyCount:1,attributeCount:1,key1,key2:null,expression:null,predicate:null,firstKeyYear:false,secondKeyYear:false,firstKeyExpression:false,definition:`CREATE UNIQUE INDEX "${name}" ON public."Season" USING btree (${key1})`,...extra});
const globalIndex=(name='Season_year_key')=>index(name,'year',{firstKeyYear:true});
const indexes=()=>[index('Season_pkey','id',{primary:true}),index('Season_legacyId_key','"legacyId"'),index('Season_effectiveSeries_year_key',expr,{keyCount:2,attributeCount:2,key2:'year',expression:expr,firstKeyExpression:true,secondKeyYear:true,definition:`CREATE UNIQUE INDEX "Season_effectiveSeries_year_key" ON public."Season" USING btree (${expr}, year)`})];
function fixture(){
 const state={actor:[{id:actor.sub}],scope:[{safe:true}],indexes:indexes(),strict:[{safe:true}],country:[{code:'BY',isEnabled:false}],series:[{code:'USD_BY',kind:'NATIONAL',countryCode:'BY',isEnabled:false}]};
 const seq:string[]=[];
 const tx={
  $executeRaw:jest.fn<(parts:TemplateStringsArray,...values:unknown[])=>Promise<number>>().mockImplementation(async parts=>{const sql=parts.join('?');seq.push(sql.includes('LOCK TABLE')?'table-lock':'timeout');return 0}),
  $queryRaw:jest.fn<(parts:TemplateStringsArray,...values:unknown[])=>Promise<unknown>>().mockImplementation(async parts=>{const sql=parts.join('?');if(sql.includes('FROM public."User"')){seq.push('actor');return state.actor;}if(sql.includes('pg_catalog.current_schema')){seq.push('scope');return state.scope;}if(sql.includes('pg_catalog.pg_get_indexdef')){seq.push('index');return state.indexes;}if(sql.includes('FROM pg_catalog.pg_index')){seq.push('strict');return state.strict;}if(sql.includes('FROM public."Country"')){seq.push('country-lock');return state.country;}if(sql.includes('FROM public."CompetitionSeries"')){seq.push('series-lock');return state.series;}throw Error(sql)}),
  season:{findFirst:jest.fn<(args:unknown)=>Promise<{id:string}|null>>().mockResolvedValue(null),create:jest.fn<(args:any)=>Promise<any>>().mockImplementation(async args=>{seq.push('create');return {id:'new-season',...args.data}})},
  auditLog:{create:jest.fn<(args:unknown)=>Promise<{id:string}>>().mockImplementation(async()=>{seq.push('audit');return {id:'audit'}})},
 };
 const db={$transaction:jest.fn<(work:(tx:unknown)=>Promise<unknown>,settings?:unknown)=>Promise<unknown>>().mockImplementation(async work=>work(tx))};
 return {db,tx,state,seq};
}
const oldGate=process.env[gate],oldLan=process.env.USD_VENUE_LAN_MODE;
beforeEach(()=>{process.env[gate]=enable;delete process.env.USD_VENUE_LAN_MODE});
afterEach(()=>{if(oldGate===undefined)delete process.env[gate];else process.env[gate]=oldGate;if(oldLan===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=oldLan});

describe('scoped season draft create: hard-disabled, locked post-contract schema, audited',()=>{
 it.each([undefined,'false','true','1','POST_CONTRACT','post_contract_rollback_retired_v1'])('fails closed without exact retired rollback gate %s',async value=>{
  if(value===undefined)delete process.env[gate];else process.env[gate]=value;
  const {db,tx}=fixture();await expect(createScopedSeasonDraft(db as any,actor,input)).rejects.toMatchObject({response:{code:'FOREIGN_SEASON_DRAFT_WRITES_NOT_ENABLED'}});expect(db.$transaction).not.toHaveBeenCalled();expect(tx.season.create).not.toHaveBeenCalled();
 });
 it.each([undefined,{...actor,role:'PARTICIPANT'},{...actor,sportAuthorityMode:'SCOPED'},{...actor,sportAuthorityMode:undefined},{...actor,sub:' admin '}])('rejects invalid claim %j',async claim=>{
  const {db}=fixture();await expect(createScopedSeasonDraft(db as any,claim,input)).rejects.toMatchObject({status:403});expect(db.$transaction).not.toHaveBeenCalled();
 });
 it('rejects even central ADMIN on LAN',async()=>{const {db}=fixture();process.env.USD_VENUE_LAN_MODE='true';await expect(createScopedSeasonDraft(db as any,actor,input)).rejects.toMatchObject({status:403});expect(db.$transaction).not.toHaveBeenCalled()});
 it.each([{},null,[],{...input,seriesCode:'RU'},{...input,seriesCode:'usd_by'},{...input,seriesCode:'USD_BY '},{...input,year:'2027'},{...input,year:1999},{...input,year:2027.1},{...input,expectedCountryCode:'RU'},{...input,expectedCountryCode:'ZZ'},{...input,expectedCountryCode:null},{...input,name:' '},{...input,name:'bad\u202e'},{...input,name:'x'.repeat(161)},{...input,expectedKind:'INTERNATIONAL'},{...input,status:'ACTIVE'},{...input,isActive:true},{...input,eligibleCountries:['KZ']},{...input,description:'x'},{...input,scope:'KZ'}])('rejects wrong scope, malformed or activation payload %j',async body=>{
  const {db,tx}=fixture();await expect(createScopedSeasonDraft(db as any,actor,body)).rejects.toMatchObject({status:400});expect(db.$transaction).not.toHaveBeenCalled();expect(tx.auditLog.create).not.toHaveBeenCalled();
 });
 it('rejects proxied and revoked records and accessors without running traps or getters',async()=>{
  const {db}=fixture(),trap=jest.fn(()=>{throw Error('must never run')}),proxy=new Proxy(input,{getPrototypeOf:trap}),revoked=Proxy.revocable(input,{});revoked.revoke();
  const getter=jest.fn(()=>{throw Error('must never run')});const access={...input};Object.defineProperty(access,'name',{get:getter,enumerable:true});
  const hidden={...input};Object.defineProperty(hidden,'name',{value:input.name,enumerable:false});
  for(const payload of [proxy,revoked.proxy,access,hidden])await expect(createScopedSeasonDraft(db as any,actor,payload)).rejects.toMatchObject({status:400});
  expect(trap).not.toHaveBeenCalled();expect(getter).not.toHaveBeenCalled();expect(db.$transaction).not.toHaveBeenCalled();
 });
 it('stale admin cannot enter schema/registry path',async()=>{const {db,tx,state}=fixture();state.actor=[];await expect(createScopedSeasonDraft(db as any,actor,input)).rejects.toMatchObject({status:403});expect(tx.season.create).not.toHaveBeenCalled();expect(tx.$executeRaw).not.toHaveBeenCalled()});
 it.each(['Season_year_key','renamed_global'])('old global year key forbids even new unused year %s',async name=>{
  const {db,tx,state}=fixture();state.indexes.push(globalIndex(name));await expect(createScopedSeasonDraft(db as any,actor,input)).rejects.toMatchObject({response:{code:'GLOBAL_YEAR_CONTRACT_REQUIRED'}});expect(tx.season.create).not.toHaveBeenCalled();expect(tx.auditLog.create).not.toHaveBeenCalled();
 });
 it.each(['scope','strict','indexes'] as const)('fails closed on missing/corrupt schema proof %s',async field=>{
  const {db,tx,state}=fixture();if(field==='indexes')state.indexes=[];else state[field]=[{safe:false}];await expect(createScopedSeasonDraft(db as any,actor,input)).rejects.toMatchObject({response:{code:'SPORT_SEASON_YEAR_SCHEMA_NOT_READY'}});expect(tx.season.create).not.toHaveBeenCalled();
 });
 it.each([null,{code:'USD_BY',kind:'NATIONAL',countryCode:'KZ',isEnabled:false},{code:'USD_BY',kind:'INTERNATIONAL',countryCode:null,isEnabled:false},{code:'USD_BY',kind:'NATIONAL',countryCode:'BY',isEnabled:true},{code:'OTHER',kind:'NATIONAL',countryCode:'BY',isEnabled:false}])('requires same disabled registry row %j',async series=>{
  const {db,tx,state}=fixture();state.series=series?[series] as any:[];await expect(createScopedSeasonDraft(db as any,actor,input)).rejects.toMatchObject({status:series?409:404});expect(tx.season.create).not.toHaveBeenCalled();
 });
 it.each([{country:[]},{country:[{code:'BY',isEnabled:true}]},{country:[{code:'KZ',isEnabled:false}]}])('requires exact disabled country %j',async ({country})=>{const {db,tx,state}=fixture();state.country=country;await expect(createScopedSeasonDraft(db as any,actor,input)).rejects.toMatchObject({status:409});expect(tx.season.create).not.toHaveBeenCalled()});
 it('creates only disabled scoped DRAFT and one atomic audit after all locks/index checks',async()=>{
  const {db,tx,seq}=fixture();const receipt=await createScopedSeasonDraft(db as any,actor,input,'127.0.0.1');
  expect(receipt).toMatchObject({id:'new-season',seriesCode:'USD_BY',year:2027,name:'Беларусь 2027',status:'DRAFT',isActive:false});
  expect(tx.season.findFirst).toHaveBeenCalledWith({where:{seriesCode:'USD_BY',year:2027},select:{id:true}});
  expect(tx.season.create).toHaveBeenCalledWith({data:{seriesCode:'USD_BY',year:2027,name:'Беларусь 2027',status:'DRAFT',isActive:false},select:{id:true,seriesCode:true,year:true,name:true,status:true,isActive:true}});
  expect(tx.auditLog.create).toHaveBeenCalledWith({data:expect.objectContaining({userId:actor.sub,entity:'Season',entityId:'new-season',action:'SCOPED_SEASON_DRAFT_CREATED',ipAddress:'127.0.0.1',metadata:expect.objectContaining({countryCode:'BY',seriesKind:'NATIONAL'})})});
  expect(seq).toEqual(['actor','timeout','table-lock','scope','index','strict','country-lock','series-lock','create','audit']);
  expect(db.$transaction).toHaveBeenCalledTimes(1);expect(tx.$executeRaw.mock.calls[1][0].join('?')).toContain('SHARE ROW EXCLUSIVE MODE');
 });
 it('creates INT only with null country and disabled series; never adds country eligibility',async()=>{
  const {db,tx,state,seq}=fixture();state.series=[{code:'INT',kind:'INTERNATIONAL',countryCode:null,isEnabled:false}] as any;
  const receipt=await createScopedSeasonDraft(db as any,actor,{...input,seriesCode:'INT',expectedKind:'INTERNATIONAL',expectedCountryCode:null});expect(receipt).toMatchObject({seriesCode:'INT',status:'DRAFT',isActive:false});expect(seq).not.toContain('country-lock');expect(tx.season.create.mock.calls[0][0].data).not.toHaveProperty('eligibleCountries');
 });
 it('existing exact scope and year rejected before insert; no global year lookup or reuse',async()=>{const {db,tx}=fixture();tx.season.findFirst.mockResolvedValueOnce({id:'old'});await expect(createScopedSeasonDraft(db as any,actor,input)).rejects.toMatchObject({response:{code:'SPORT_SEASON_SCOPE_YEAR_CONFLICT'}});expect(tx.season.create).not.toHaveBeenCalled();expect(tx.auditLog.create).not.toHaveBeenCalled()});
 it.each([{code:'P2002'},{code:'P2034'}])('maps unique or Tx conflict, no retry and no audit %j',async err=>{const {db,tx}=fixture();tx.season.create.mockRejectedValueOnce(err);await expect(createScopedSeasonDraft(db as any,actor,input)).rejects.toMatchObject({status:409});expect(db.$transaction).toHaveBeenCalledTimes(1);expect(tx.auditLog.create).not.toHaveBeenCalled()});
 it('maps only exact PostgreSQL lock-unavailable signals and never masks an arbitrary raw error',async()=>{
  const {db,tx}=fixture();const adapter=Object.assign(new Error('lock'),{name:'DriverAdapterError',cause:{originalCode:'55P03'}});
  for(const err of [{code:'P2010',meta:{code:'55P03'}},{code:'P2010',meta:{driverAdapterError:adapter}},adapter]){tx.$executeRaw.mockRejectedValueOnce(err);await expect(createScopedSeasonDraft(db as any,actor,input)).rejects.toMatchObject({response:{code:'SPORT_SEASON_DRAFT_BUSY'}})}
  const unexpected={code:'P2010',meta:{code:'42501'}};tx.$executeRaw.mockRejectedValueOnce(unexpected);await expect(createScopedSeasonDraft(db as any,actor,input)).rejects.toBe(unexpected);expect(tx.season.create).not.toHaveBeenCalled();
 });
 it('audit failure is propagated so transaction cannot acknowledge success',async()=>{const {db,tx}=fixture();tx.auditLog.create.mockRejectedValueOnce(Error('audit failed'));await expect(createScopedSeasonDraft(db as any,actor,input)).rejects.toThrow('audit failed');expect(db.$transaction).toHaveBeenCalledTimes(1)});
});
