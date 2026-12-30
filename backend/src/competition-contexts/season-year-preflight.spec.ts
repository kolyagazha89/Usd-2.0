import {jest} from '@jest/globals';
import {preflightSeasonYear,readSeasonYearPreflightInput,readSeasonIndexEvidence} from './season-year-preflight';

const actor={sub:'admin',role:'ADMIN',sportAuthorityMode:'LEGACY_RU'} as any;
const season=(seriesCode:string|null,id='season',year=2027)=>({seriesCode,id,year,status:'DRAFT',isActive:false});
const national=(code:string,countryCode:string,enabled=false)=>({code,kind:'NATIONAL',countryCode,isEnabled:enabled,country:{code:countryCode,isEnabled:enabled}});
const registry=[national('RU','RU',true),national('KZ','KZ'),national('USD_BY','BY'),{code:'INT',kind:'INTERNATIONAL',countryCode:null,country:null,isEnabled:false}];
const expr="COALESCE(\"seriesCode\", 'RU'::character varying)";
const index=(name:string,key1:string,extra:Record<string,unknown>={})=>({name,method:'btree',unique:true,primary:false,live:true,valid:true,ready:true,keyCount:1,attributeCount:1,key1,key2:null,expression:null,predicate:null,firstKeyYear:false,secondKeyYear:false,firstKeyExpression:false,definition:'CREATE UNIQUE INDEX "'+name+'" ON public."Season" USING btree ('+key1+')',...extra});
const normalized=()=>index('Season_effectiveSeries_year_key',expr,{keyCount:2,attributeCount:2,key2:'year',expression:expr,firstKeyExpression:true,secondKeyYear:true,definition:'CREATE UNIQUE INDEX "Season_effectiveSeries_year_key" ON public."Season" USING btree ('+expr+', year)'});
const globalIndex=(name='Season_year_key')=>index(name,'year',{firstKeyYear:true});
const indexRows=(globalKey=true)=>[index('Season_pkey','id',{primary:true}),index('Season_legacyId_key','"legacyId"'),normalized(),...(globalKey?[globalIndex()]:[])];
const fixture=(rows:ReturnType<typeof season>[]=[],globalKey=true)=>{
 const tx={
  $executeRaw:jest.fn<any>().mockResolvedValue(0),
  $queryRaw:jest.fn<any>().mockResolvedValue(indexRows(globalKey)),
  user:{findUnique:jest.fn<any>().mockResolvedValue({...actor,id:actor.sub,isActive:true,emailVerifiedAt:new Date()})},
  competitionSeries:{findUnique:jest.fn<any>().mockImplementation(async args=>registry.find(row=>row.code===args.where.code)??null)},
  season:{findMany:jest.fn<any>().mockImplementation(async({where})=>rows.filter(r=>r.year===where.year&&(where.OR?r.seriesCode===null||r.seriesCode==='RU':r.seriesCode===where.seriesCode)).slice(0,2)),
   findFirst:jest.fn<any>().mockImplementation(async({where})=>rows.find(r=>r.year===where.year&&(where.AND?r.seriesCode!==null&&r.seriesCode!=='RU':r.seriesCode!==where.OR[1].seriesCode.not))??null),
   create:jest.fn(),upsert:jest.fn(),update:jest.fn(),delete:jest.fn(),createMany:jest.fn()},
  auditLog:{create:jest.fn()},
 };
 const db={$transaction:jest.fn<any>().mockImplementation(async fn=>fn(tx))};
 return {db:db as any,tx};
};
const original=process.env.USD_VENUE_LAN_MODE;
beforeEach(()=>{delete process.env.USD_VENUE_LAN_MODE});
afterEach(()=>{if(original===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=original});

describe('read-only exact season year contract preflight',()=>{
 it.each([null,[],{}, {seriesCode:'RU',year:'2027'},{seriesCode:'RU',year:2027.1},{seriesCode:'RU',year:1999},{seriesCode:'RU',year:3001},{seriesCode:'ru',year:2027},{seriesCode:'RU ',year:2027},{seriesCode:'RU',year:2027,isEnabled:true},{seriesCode:'RU',year:2027,status:'ACTIVE'},{seriesCode:'RU',year:2027,scope:'KZ'}])('rejects malformed or mutating input %j',input=>{
  expect(()=>readSeasonYearPreflightInput(input)).toThrow();
 });
 it('RU available only when actual normalized year is unoccupied, no writes or implicit create approval',async()=>{
  const {db,tx}=fixture();
  const response=await preflightSeasonYear(db,actor,{seriesCode:'RU',year:2027});
  expect(response).toMatchObject({status:'RU_AVAILABLE',seriesCode:'RU',year:2027,exactSeason:null,occupiedByOtherSeries:false,globalYearKeyPresent:true,normalizedYearKeyPresent:true,createAuthorized:false,foreignDraftWritesEnabled:false,readOnly:true});
  expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function),{isolationLevel:'RepeatableRead'});
  expect(String(tx.$executeRaw.mock.calls[0][0])).toContain('SET TRANSACTION READ ONLY');
  expect(tx.season.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{year:2027,OR:[{seriesCode:'RU'},{seriesCode:null}]},take:2}));
  expect(tx.season.create).not.toHaveBeenCalled();expect(tx.season.upsert).not.toHaveBeenCalled();expect(tx.season.update).not.toHaveBeenCalled();expect(tx.season.delete).not.toHaveBeenCalled();expect(tx.auditLog.create).not.toHaveBeenCalled();
 });
 it.each([null,'RU'])('normalizes exact RU legacy season %s and rejects it without pretending to create',async code=>{
  const {db}=fixture([season(code,'old')]);
  const response=await preflightSeasonYear(db,actor,{seriesCode:'RU',year:2027});
  expect(response).toMatchObject({status:'EXACT_SCOPE_CONFLICT',exactSeason:{id:'old',seriesCode:'RU'},occupiedByOtherSeries:false,createAuthorized:false});
 });
 it.each(['KZ','USD_BY','INT'])('foreign unused year remains blocked by global uniqueness contract: %s',async seriesCode=>{
  const {db,tx}=fixture();
  const response=await preflightSeasonYear(db,actor,{seriesCode,year:2027});
  expect(response).toMatchObject({status:'GLOBAL_YEAR_CONTRACT_REQUIRED',seriesCode,occupiedByOtherSeries:false,exactSeason:null,createAuthorized:false,readOnly:true});
  expect(tx.season.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{year:2027,seriesCode}}));
  expect(tx.season.create).not.toHaveBeenCalled();
 });
 it('foreign same-year overlap detects legacy NULL RU, never returns RU id as exact KZ season',async()=>{
  const {db,tx}=fixture([season(null,'legacy-russian')]);
  expect(await preflightSeasonYear(db,actor,{seriesCode:'KZ',year:2027})).toMatchObject({status:'GLOBAL_YEAR_CONTRACT_REQUIRED',exactSeason:null,occupiedByOtherSeries:true});
  expect(tx.season.findFirst).toHaveBeenCalledWith({where:{year:2027,OR:[{seriesCode:null},{seriesCode:{not:'KZ'}}]},select:{id:true}});
 });
 it('RU occupied by foreign year is blocked and never returns foreign id as season',async()=>{
  const {db}=fixture([season('USD_BY','foreign')]);
  expect(await preflightSeasonYear(db,actor,{seriesCode:'RU',year:2027})).toMatchObject({status:'GLOBAL_YEAR_CONTRACT_REQUIRED',exactSeason:null,occupiedByOtherSeries:true});
 });
 it('returns exact actual registry code, not country label/code; exact foreign conflict comes first',async()=>{
  const {db}=fixture([season('USD_BY','by')]);
  expect(await preflightSeasonYear(db,actor,{seriesCode:'USD_BY',year:2027})).toMatchObject({status:'EXACT_SCOPE_CONFLICT',seriesCode:'USD_BY',countryCode:'BY',exactSeason:{id:'by',seriesCode:'USD_BY'}});
  await expect(preflightSeasonYear(db,actor,{seriesCode:'BY',year:2027})).rejects.toMatchObject({status:404});
 });
 it('after contract allows RU exact-unused despite foreign year but foreign writes remain unavailable, not activated by metadata',async()=>{
  const {db}=fixture([season('KZ','foreign')],false);
  expect(await preflightSeasonYear(db,actor,{seriesCode:'RU',year:2027})).toMatchObject({status:'RU_AVAILABLE',occupiedByOtherSeries:true,globalYearKeyPresent:false,createAuthorized:false});
  expect(await preflightSeasonYear(db,actor,{seriesCode:'INT',year:2027})).toMatchObject({status:'FOREIGN_DRAFT_WRITES_NOT_ENABLED',globalYearKeyPresent:false,foreignDraftWritesEnabled:false,createAuthorized:false});
 });
 it('rejects ambiguity, missing normalized key and invalid still-present global key',async()=>{
  const ambiguous=fixture([season('RU','one'),season(null,'two')]);
  await expect(preflightSeasonYear(ambiguous.db,actor,{seriesCode:'RU',year:2027})).rejects.toMatchObject({response:{code:'SPORT_SEASON_YEAR_AMBIGUOUS'}});
  const schema=fixture();schema.tx.$queryRaw.mockResolvedValue([globalIndex()]);
  await expect(preflightSeasonYear(schema.db,actor,{seriesCode:'RU',year:2027})).rejects.toMatchObject({response:{code:'SPORT_SEASON_YEAR_SCHEMA_NOT_READY'}});
  schema.tx.$queryRaw.mockResolvedValue([normalized(),{...globalIndex(),valid:false}]);
  await expect(preflightSeasonYear(schema.db,actor,{seriesCode:'RU',year:2027})).rejects.toMatchObject({response:{code:'SPORT_SEASON_YEAR_SCHEMA_NOT_READY'}});
 });
 it('rejects incoherent registry ownership/country, not a local hardcoded BY fallback',async()=>{
  const {db,tx}=fixture();
  tx.competitionSeries.findUnique.mockResolvedValue(national('RU','KZ',true));
  await expect(preflightSeasonYear(db,actor,{seriesCode:'RU',year:2027})).rejects.toMatchObject({response:{code:'SPORT_SEASON_SERIES_INVALID'}});
  tx.competitionSeries.findUnique.mockResolvedValue({...registry[3],countryCode:'RU',country:{code:'RU',isEnabled:true}});
  await expect(preflightSeasonYear(db,actor,{seriesCode:'INT',year:2027})).rejects.toMatchObject({response:{code:'SPORT_SEASON_SERIES_INVALID'}});
 });
 it.each([{id:'admin',role:'PARTICIPANT',sportAuthorityMode:'LEGACY_RU',isActive:true,emailVerifiedAt:new Date()},{id:'admin',role:'ADMIN',sportAuthorityMode:'SCOPED',isActive:true,emailVerifiedAt:new Date()},{id:'admin',role:'ADMIN',sportAuthorityMode:'LEGACY_RU',isActive:false,emailVerifiedAt:new Date()},{id:'admin',role:'ADMIN',sportAuthorityMode:'LEGACY_RU',isActive:true,emailVerifiedAt:null}])('requires actual fresh central admin instead of stale token %j',row=>{
  const {db,tx}=fixture();tx.user.findUnique.mockResolvedValue(row);
  return expect(preflightSeasonYear(db,actor,{seriesCode:'RU',year:2027})).rejects.toMatchObject({status:403}).then(()=>expect(tx.competitionSeries.findUnique).not.toHaveBeenCalled());
 });
 it('rejects custom/participant or LAN principal before any database transaction',async()=>{
  const {db}=fixture();
  await expect(preflightSeasonYear(db,{...actor,role:'PARTICIPANT'},{seriesCode:'RU',year:2027})).rejects.toMatchObject({status:403});
  process.env.USD_VENUE_LAN_MODE='true';
  await expect(preflightSeasonYear(db,actor,{seriesCode:'RU',year:2027})).rejects.toMatchObject({status:403});
  expect(db.$transaction).not.toHaveBeenCalled();
 });
});


describe('actual index structure evidence',()=>{
 it('recognizes the exact deparsed expression and any renamed plain unique year key, not just migration name',()=>{
  expect(readSeasonIndexEvidence(indexRows(true))).toEqual({globalKey:true,normalizedKey:true});
  expect(readSeasonIndexEvidence(indexRows(false))).toEqual({globalKey:false,normalizedKey:true});
  expect(readSeasonIndexEvidence([...indexRows(false),globalIndex('renamed_legacy_year')])).toEqual({globalKey:true,normalizedKey:true});
 });
 it.each([
  {key1:'id'}, {expression:"COALESCE(\"seriesCode\", 'KZ'::character varying)"}, {predicate:'year > 2000'}, {attributeCount:3}, {method:'hash'}, {live:false}, {firstKeyExpression:false}, {secondKeyYear:false}, {key2:'id'}, {definition:'CREATE UNIQUE INDEX bad ON public."Season" USING btree ('+expr+' COLLATE "C", year)'},
 ])('fails closed on incorrect normalized expression/index structure %j',mutation=>{
  expect(()=>readSeasonIndexEvidence([{...normalized(),...mutation},globalIndex()])).toThrow();
 });
 it.each([{key1:'id',firstKeyYear:false},{predicate:'year>2000'},{attributeCount:2},{firstKeyExpression:true,expression:'year + 1'},{method:'hash'},{live:false},{ready:false}])('fails closed on malformed global unique year or alternate constraint %j',mutation=>{
  expect(()=>readSeasonIndexEvidence([normalized(),{...globalIndex(),...mutation}])).toThrow();
  expect(()=>readSeasonIndexEvidence([normalized(),{...globalIndex('other_year_key'),...mutation}])).toThrow();
 });
 it('fails closed if unknown unique index, invalid row or missing exact normalized evidence',()=>{
  for(const rows of [[],[{}],[globalIndex()],[normalized(),index('unknown_name_unique','name')],[normalized(),normalized()],[{...normalized(),valid:'true'}]])expect(()=>readSeasonIndexEvidence(rows)).toThrow();
 });
 it('renamed alternate valid global key still blocks unused foreign preflight',async()=>{
  const {db,tx}=fixture([],false);tx.$queryRaw.mockResolvedValue([...indexRows(false),globalIndex('legacy_year_alt')]);
  expect(await preflightSeasonYear(db,actor,{seriesCode:'KZ',year:2027})).toMatchObject({status:'GLOBAL_YEAR_CONTRACT_REQUIRED',globalYearKeyPresent:true,createAuthorized:false});
 });
});
