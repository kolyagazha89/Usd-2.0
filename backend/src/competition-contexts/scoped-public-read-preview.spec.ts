import {jest} from '@jest/globals';
import {previewPublicCalendar,previewPublicSeasons,publicCalendarSeasons,publicCalendarStages} from './scoped-public-read-preview';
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
  expect(result).toMatchObject({series:{code:'USD_BY',kind:'NATIONAL',countryCode:'BY'},season:{id:'season-by',seriesCode:'USD_BY'},readOnly:true,publicActivationAuthorized:false,registrationAuthorized:false,items:[{id:'stage-by',hostCountryCode:'BY',schedule:{status:'ZONED',startsAt:'2091-02-01T09:00:00.000Z',utcOffsetSeconds:10800}}]});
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

const publicGate='USD_PUBLIC_CALENDAR_RELEASE',publicSeries='USD_PUBLIC_CALENDAR_SERIES_CODES';
const exactPublicGate='ISOLATED_PUBLIC_CALENDAR_READ_V1',savedPublicGate=process.env[publicGate],savedPublicSeries=process.env[publicSeries];
describe('future anonymous calendar-only adapter, not full sporting release',()=>{
 beforeEach(()=>{delete process.env[publicGate];delete process.env[publicSeries];});
 afterEach(()=>{restore(publicGate,savedPublicGate);restore(publicSeries,savedPublicSeries);});
 it('preview activation never opens public adapter, even with enabled series',async()=>{
  const {db,transaction}=make();process.env[publicSeries]='USD_BY';
  await expect(publicCalendarSeasons(db,{seriesCode:'USD_BY'})).rejects.toMatchObject({status:404,response:{code:'SPORT_CALENDAR_UNAVAILABLE'}});
  process.env[publicGate]='true';await expect(publicCalendarStages(db,{seriesCode:'USD_BY',seasonId:'season-by'})).rejects.toMatchObject({status:404});
  expect(transaction).not.toHaveBeenCalled();
 });
 it.each([undefined,'','*','USD_BY,',' USD_BY','USD_BY,USD_BY','USD_BY,ru',Array.from({length:33},(_,i)=>'SERIES'+i).join(',')])('rejects malformed or absent series release allowlist: %j',async value=>{
  const {db,transaction}=make();process.env[publicGate]=exactPublicGate;if(value!==undefined)process.env[publicSeries]=value;
  await expect(publicCalendarSeasons(db,{seriesCode:'USD_BY'})).rejects.toMatchObject({status:404});expect(transaction).not.toHaveBeenCalled();
 });
 it('requires explicit exact scope and denies no-allowlisted series before database; venue denies even an exact gate',async()=>{
  const {db,transaction}=make();process.env[publicGate]=exactPublicGate;process.env[publicSeries]='USD_BY,INT';
  await expect(publicCalendarSeasons(db,{})).rejects.toMatchObject({status:400,response:{code:'SPORT_CALENDAR_INPUT_INVALID'}});
  await expect(publicCalendarSeasons(db,{seriesCode:'RU'})).rejects.toMatchObject({status:404});
  await expect(publicCalendarStages(db,{seriesCode:'USD_BY',seasonId:'season-by',registrationOpen:true})).rejects.toMatchObject({status:400});
  process.env.USD_VENUE_LAN_MODE='true';await expect(publicCalendarSeasons(db,{seriesCode:'USD_BY'})).rejects.toMatchObject({status:404});expect(transaction).not.toHaveBeenCalled();
 });
 it('uses shared projection without actor or account lookup, and cannot activate sport or registration',async()=>{
  const {db,tx}=make();process.env[publicGate]=exactPublicGate;process.env[publicSeries]='USD_BY';delete process.env.USD_PUBLIC_SCOPE_PREVIEW_RELEASE;
  const seasons=await publicCalendarSeasons(db,{seriesCode:'USD_BY'}),stages=await publicCalendarStages(db,{seriesCode:'USD_BY',seasonId:'season-by'});
  for(const body of [seasons,stages])expect(body).toMatchObject({capability:'PUBLIC_CALENDAR_ONLY_V1',calendarAuthorized:true,registrationAuthorized:false,publicActivationAuthorized:false,readOnly:true});
  expect(stages.items).toMatchObject([{id:'stage-by',seriesCode:'USD_BY',schedule:{status:'ZONED'}}]);
  expect(JSON.stringify(stages)).not.toMatch(/fixture-secret|registrationOpen|participant|qualificationRules|rulesSnapshot/);
  expect(tx.user.findUnique).not.toHaveBeenCalled();expect(tx.$executeRaw.mock.calls[0][0].join('')).toContain('READ ONLY');
  await expect(previewPublicSeasons(db,admin,{seriesCode:'USD_BY'})).rejects.toMatchObject({status:404});
 });
 it('projects authoritative Almaty offset and local day for the distinct international series',async()=>{
  const {db,tx}=make();process.env[publicGate]=exactPublicGate;process.env[publicSeries]='INT';
  tx.competitionSeries.findUnique.mockResolvedValueOnce({code:'INT',kind:'INTERNATIONAL',isEnabled:true,countryCode:null,country:null});
  tx.season.findFirst.mockResolvedValueOnce({...season,seriesCode:'INT'});
  tx.stage.findMany.mockResolvedValueOnce([{...stage,date:new Date('2027-06-05T12:00:00Z'),hostCountryCode:'KZ',hostCountry:{code:'KZ',isEnabled:true},eventTimeZone:'Asia/Almaty'}]);
  tx.$queryRaw.mockResolvedValueOnce([{id:stage.id,startsAt:'2027-06-05T05:00:00.000Z'}]);
  expect((await publicCalendarStages(db,{seriesCode:'INT',seasonId:season.id})).items[0].schedule).toEqual({status:'ZONED',calendarDate:'2027-06-05',timeZone:'Asia/Almaty',localTime:'10:00',startsAt:'2027-06-05T05:00:00.000Z',utcOffsetSeconds:18000});
 });
 it('preserves imported historical completion and rejects direct completion without the immutable receipt schema',async()=>{
  process.env[publicGate]=exactPublicGate;process.env[publicSeries]='USD_BY';
  const imported=make();imported.tx.stage.findMany.mockResolvedValueOnce([{...stage,status:'COMPLETED'}]);
  imported.tx.$queryRaw.mockResolvedValueOnce([{id:stage.id,startsAt:'2091-02-01T09:00:00.000Z'}]).mockResolvedValueOnce([{present:true}]).mockResolvedValueOnce([]);
  const old=await publicCalendarStages(imported.db,{seriesCode:'USD_BY',seasonId:'season-by'});
  expect(old.items).toMatchObject([{id:stage.id,status:'COMPLETED'}]);
  const direct=make();direct.tx.stage.findMany.mockResolvedValueOnce([{...stage,status:'COMPLETED'}]);
  direct.tx.$queryRaw.mockResolvedValueOnce([{id:stage.id,startsAt:'2091-02-01T09:00:00.000Z'}]).mockResolvedValueOnce([{present:true}]).mockResolvedValueOnce([{stageId:stage.id,operationId:'calendar-fixture'}]).mockResolvedValueOnce([{present:false}]).mockResolvedValueOnce([{present:false}]);
  await expect(publicCalendarStages(direct.db,{seriesCode:'USD_BY',seasonId:'season-by'})).rejects.toMatchObject({status:409,response:{code:'SPORT_CALENDAR_INCONSISTENT'}});
 });
 it('maps malformed immutable second protocol proof to the public conflict code without exposing internal history; driver failures still propagate',async()=>{
  process.env[publicGate]=exactPublicGate;process.env[publicSeries]='USD_BY';
  const completed=()=>{const f=make();f.tx.stage.findMany.mockResolvedValueOnce([{...stage,status:'COMPLETED'}]);f.tx.$queryRaw.mockResolvedValueOnce([{id:stage.id,startsAt:'2091-02-01T09:00:00.000Z'}]).mockResolvedValueOnce([{present:true}]).mockResolvedValueOnce([{stageId:stage.id,operationId:'calendar-fixture'}]).mockResolvedValueOnce([{present:false}]);return f;};
  const corrupt=completed();corrupt.tx.$queryRaw.mockResolvedValueOnce([{present:null}]);
  await expect(publicCalendarStages(corrupt.db,{seriesCode:'USD_BY',seasonId:'season-by'})).rejects.toMatchObject({status:409,response:{code:'SPORT_CALENDAR_INCONSISTENT',message:'Календарь временно недоступен'}});
  const driver=completed(),failure=new Error('driver failure');driver.tx.$queryRaw.mockRejectedValueOnce(failure);
  await expect(publicCalendarStages(driver.db,{seriesCode:'USD_BY',seasonId:'season-by'})).rejects.toBe(failure);
 });
 it('allowlist cannot override disabled DB series/country or create fallback',async()=>{
  const {db,tx}=make();process.env[publicGate]=exactPublicGate;process.env[publicSeries]='USD_BY';
  for(const row of [{...series,isEnabled:false},{...series,country:{...series.country,isEnabled:false}},{...series,countryCode:'ZZ',country:{code:'ZZ',isEnabled:true}}]){
   tx.competitionSeries.findUnique.mockResolvedValueOnce(row);await expect(publicCalendarSeasons(db,{seriesCode:'USD_BY'})).rejects.toMatchObject({status:404,response:{code:'SPORT_CALENDAR_UNAVAILABLE'}});
  }
  expect(tx.season.findMany).not.toHaveBeenCalled();tx.season.findFirst.mockResolvedValueOnce(null);
  await expect(publicCalendarStages(db,{seriesCode:'USD_BY',seasonId:'ru-season'})).rejects.toMatchObject({status:404});
 });
});
