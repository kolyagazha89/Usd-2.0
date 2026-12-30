import {jest} from '@jest/globals';
import {previewPublicCalendar,previewPublicSeasons} from './scoped-public-read-preview';
import type {PrismaService} from '../prisma/prisma.service';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
const admin:AuthenticatedRequest['user']={sub:'admin-fixture',role:'ADMIN',sportAuthorityMode:'LEGACY_RU'};
const series={code:'USD_BY',kind:'NATIONAL',isEnabled:true,countryCode:'BY',country:{code:'BY',isEnabled:true}};
const season={id:'season-by',year:2091,name:'Visible BY',seriesCode:'USD_BY',status:'ACTIVE',isActive:true};
const stage={id:'stage-by',seasonId:'season-by',stageNumber:1,name:'Stage',city:'Минск',date:new Date('2091-02-01T12:00:00Z'),startTimeMsk:null,hostCountryCode:'BY',eventTimeZone:'Europe/Minsk',status:'PUBLISHED',isDeleted:false,metadata:null,hostCountry:{code:'BY',isEnabled:true},rulesSnapshot:{private:'fixture-secret'},registrations:[{participant:{email:'fixture-secret@example.invalid'}}]};
const originalGate=process.env.USD_PUBLIC_SCOPE_PREVIEW_RELEASE,originalLan=process.env.USD_VENUE_LAN_MODE;
const restore=(key:string,value:string|undefined)=>{if(value===undefined)delete process.env[key];else process.env[key]=value;};
const make=()=>{
 const mock=(value:unknown)=>jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValue(value);
 const tx={$executeRaw:mock(0),$queryRaw:mock([{id:stage.id,startsAt:'2091-02-01T09:00:00.000Z'}]),user:{findUnique:mock({id:admin.sub,role:'ADMIN',sportAuthorityMode:'LEGACY_RU',isActive:true,emailVerifiedAt:new Date()})},competitionSeries:{findUnique:mock(series)},season:{findFirst:mock(season),findMany:mock([season])},stage:{findFirst:mock(stage),findMany:mock([stage])}};
 const transaction=jest.fn<(...args:any[])=>Promise<any>>().mockImplementation(work=>work(tx));return {tx,transaction,db:{$transaction:transaction} as unknown as PrismaService};
};
beforeEach(()=>{process.env.USD_PUBLIC_SCOPE_PREVIEW_RELEASE='ISOLATED_PUBLIC_PROJECTION_PREVIEW_V1';delete process.env.USD_VENUE_LAN_MODE;});
afterAll(()=>{restore('USD_PUBLIC_SCOPE_PREVIEW_RELEASE',originalGate);restore('USD_VENUE_LAN_MODE',originalLan);});
describe('default-off scoped public-read ADMIN preview',()=>{
 it('does not open the database for absent/incorrect release gate, LAN or delegated actors',async()=>{
  const {db,transaction}=make();delete process.env.USD_PUBLIC_SCOPE_PREVIEW_RELEASE;
  await expect(previewPublicSeasons(db,admin,{seriesCode:'RU'})).rejects.toMatchObject({status:404});
  process.env.USD_PUBLIC_SCOPE_PREVIEW_RELEASE='true';
  await expect(previewPublicCalendar(db,admin,{seriesCode:'RU',seasonId:'season-by'})).rejects.toMatchObject({status:404});
  process.env.USD_PUBLIC_SCOPE_PREVIEW_RELEASE='ISOLATED_PUBLIC_PROJECTION_PREVIEW_V1';
  process.env.USD_VENUE_LAN_MODE='true';
  await expect(previewPublicSeasons(db,admin,{seriesCode:'RU'})).rejects.toMatchObject({status:403});
  delete process.env.USD_VENUE_LAN_MODE;
  await expect(previewPublicSeasons(db,{...admin,role:'PARTICIPANT',customRoleId:'all'}, {seriesCode:'RU'})).rejects.toMatchObject({status:403});
  expect(transaction).not.toHaveBeenCalled();
 });
 it.each([null,{},[],{seriesCode:'by'},{seriesCode:['USD_BY']},{seriesCode:'USD_BY',scope:'RU'},{seriesCode:'USD_BY',year:2091},{seriesCode:'USD_BY',cursor:''},{seriesCode:'USD_BY',cursor:'not-json'}])('rejects invalid explicit query before DB access: %j',async query=>{
  const {db,transaction}=make();await expect(previewPublicSeasons(db,admin,query)).rejects.toMatchObject({status:400});expect(transaction).not.toHaveBeenCalled();
 });
 it('never evaluates accessor/proxy query and denies stale admin before registry',async()=>{
  const {db,tx,transaction}=make();
  let called=0;const accessor=Object.defineProperty({},'seriesCode',{enumerable:true,get(){called++;return 'RU';}});const proxy=new Proxy({}, {getPrototypeOf(){called++;throw Error('trap')}});
  for(const raw of [accessor,proxy])await expect(previewPublicSeasons(db,admin,raw)).rejects.toMatchObject({status:400});
  expect(called).toBe(0);expect(transaction).not.toHaveBeenCalled();tx.user.findUnique.mockResolvedValueOnce(null);
  await expect(previewPublicSeasons(db,admin,{seriesCode:'USD_BY'})).rejects.toMatchObject({status:403});expect(tx.competitionSeries.findUnique).not.toHaveBeenCalled();
 });
 it.each([null,{...series,isEnabled:false},{...series,country:{code:'BY',isEnabled:false}},{...series,countryCode:'RU',country:{code:'RU',isEnabled:true}},{...series,countryCode:'ZZ',country:{code:'ZZ',isEnabled:true}},{...series,kind:'INTERNATIONAL'}])('refuses disabled or malformed registry %j',async row=>{
  const {db,tx}=make();tx.competitionSeries.findUnique.mockResolvedValueOnce(row);
  await expect(previewPublicSeasons(db,admin,{seriesCode:'USD_BY'})).rejects.toMatchObject({status:404});expect(tx.season.findMany).not.toHaveBeenCalled();
 });
 it.each(['KZ','EUR_INT'])('refuses another code masquerading as the canonical international series %s',async code=>{
  const {db,tx}=make();tx.competitionSeries.findUnique.mockResolvedValueOnce({code,kind:'INTERNATIONAL',countryCode:null,isEnabled:true,country:null});
  await expect(previewPublicSeasons(db,admin,{seriesCode:code})).rejects.toMatchObject({status:404});expect(tx.season.findMany).not.toHaveBeenCalled();
 });
 it('keeps strict national/INT registry and actual stage season relation, not host inference',async()=>{
  const {db,tx}=make();
  const result=await previewPublicCalendar(db,admin,{seriesCode:'USD_BY',seasonId:'season-by'});
  expect(tx.$executeRaw.mock.calls[0][0].join('')).toContain('READ ONLY');
  expect(result).toMatchObject({series:{code:'USD_BY',kind:'NATIONAL',countryCode:'BY'},season:{id:'season-by',seriesCode:'USD_BY'},readOnly:true,publicActivationAuthorized:false,registrationAuthorized:false,items:[{id:'stage-by',hostCountryCode:'BY',schedule:{status:'ZONED',startsAt:'2091-02-01T09:00:00.000Z'}}]});
  expect(JSON.stringify(result)).not.toContain('fixture-secret');
  expect(JSON.stringify(tx.stage.findMany.mock.calls[0][0].where)).toContain('"seriesCode":"USD_BY"');
  expect(JSON.stringify(tx.stage.findMany.mock.calls[0][0].where)).not.toContain('"seriesCode":"RU"');
  tx.competitionSeries.findUnique.mockResolvedValueOnce({code:'INT',kind:'INTERNATIONAL',isEnabled:true,countryCode:null,country:null});
  tx.season.findFirst.mockResolvedValueOnce({...season,seriesCode:'INT'});
  expect((await previewPublicCalendar(db,admin,{seriesCode:'INT',seasonId:'season-by'})).series).toEqual({code:'INT',kind:'INTERNATIONAL',countryCode:null});
 });
 it('rechecks DB projection and will not expose cancelled/deleted/draft rows or foreign identities',async()=>{
  for(const row of [{...stage,status:'DRAFT'},{...stage,status:'CANCELLED'},{...stage,isDeleted:true},{...stage,seasonId:'other'}, {...stage,hostCountry:{code:'BY',isEnabled:false}}, {...stage,hostCountryCode:null,hostCountry:null}]){
   const {db,tx}=make();tx.stage.findMany.mockResolvedValueOnce([row]);await expect(previewPublicCalendar(db,admin,{seriesCode:'USD_BY',seasonId:'season-by'})).rejects.toMatchObject({status:409});
  }
  for(const row of [{...season,seriesCode:'INT'},{...season,seriesCode:null},{...season,status:'DRAFT'}]){
   const {db,tx}=make();tx.season.findMany.mockResolvedValueOnce([row]);await expect(previewPublicSeasons(db,admin,{seriesCode:'USD_BY'})).rejects.toMatchObject({status:409});
  }
 });
 it('binds calendar cursor to exact ordered anchor, rejects cross-context and missing anchor',async()=>{
  const {db,tx}=make();
  const rows=Array.from({length:13},(_,i)=>({...stage,id:'stage-'+i,stageNumber:i+1}));
  tx.stage.findMany.mockResolvedValueOnce(rows);tx.$queryRaw.mockResolvedValueOnce(rows.map(r=>({id:r.id,startsAt:'2091-02-01T09:00:00.000Z'})));
  const result=await previewPublicCalendar(db,admin,{seriesCode:'USD_BY',seasonId:'season-by'});
  expect(result.items).toHaveLength(12);expect(result.nextCursor).toBeTruthy();expect(result.items.at(-1)?.id).toBe('stage-11');
  const foreign=make();await expect(previewPublicCalendar(foreign.db,admin,{seriesCode:'USD_BY',seasonId:'different',cursor:result.nextCursor})).rejects.toMatchObject({status:400});expect(foreign.transaction).not.toHaveBeenCalled();
  tx.stage.findFirst.mockResolvedValueOnce(null);await expect(previewPublicCalendar(db,admin,{seriesCode:'USD_BY',seasonId:'season-by',cursor:result.nextCursor})).rejects.toMatchObject({status:400});
  expect(tx.stage.findFirst.mock.calls.at(-1)![0].where.AND.at(-1)).toEqual({id:'stage-11',stageNumber:12,date:stage.date});
 });
 it('does not infer MSK when an INT or foreign stage lacks explicit time',async()=>{
  const {db,tx}=make();tx.stage.findMany.mockResolvedValueOnce([{...stage,eventTimeZone:null,startTimeMsk:'10:00'}]);tx.$queryRaw.mockResolvedValueOnce([{id:stage.id,startsAt:null}]);
  expect((await previewPublicCalendar(db,admin,{seriesCode:'USD_BY',seasonId:'season-by'})).items[0].schedule).toMatchObject({status:'UNAVAILABLE',reason:'ZONE_REQUIRED'});
 });
});
