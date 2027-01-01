import {jest} from '@jest/globals';
import {SeasonClassificationsService} from './season-classifications.service';
import {Prisma} from '../generated/prisma/client';

const year=2097, seasonId='legacy-season', classId='class-id';
const legal={legalVersion:'8',legalApproved:true,documents:{photoProfileConsent:{url:'/test/consent',targetId:'legal-document-photoProfileConsent-cursor-fixture'}}};
const rows=Array.from({length:25},(_,i)=>({id:i===23?'final-'+('x'.repeat(120))+'-'+('y'.repeat(120))+'-1':'edition-'+i,year,seasonId,seriesCode:'RU',classId,place:1}));
function fixture(){
 const scoped=(where:any)=>JSON.stringify(where).includes('"seriesCode":"RU"')&&JSON.stringify(where).includes('"seriesCode":null');
 const db:any={
  season:{findUnique:jest.fn<any>().mockImplementation(async({where}:any)=>where.id===seasonId&&scoped(where)?{id:seasonId,year,seriesCode:null}:null),
   findMany:jest.fn<any>().mockImplementation(async({where}:any)=>where.year===year&&scoped(where)?[{id:seasonId,year,seriesCode:null}]:[])},
  siteSettings:{findUnique:jest.fn<any>().mockResolvedValue({legal,navigation:{featureControls:{automaticSeasonChampions:true,sportShowcase:false}}})},
  seasonClassification:{findMany:jest.fn<any>().mockResolvedValue([]),create:jest.fn<any>()},
  $queryRaw:jest.fn<any>().mockResolvedValue(rows),
 };
 db.$transaction=jest.fn<any>().mockImplementation(async(fn:any)=>fn(db));
 return {db,service:new SeasonClassificationsService(db)};
}
const legacy=(y=year,c=classId,p=1)=>Buffer.from([y,c,p].join('|')).toString('base64url');
const asSql=(args:any[])=>Prisma.sql(args[0],...args.slice(1));
describe('exact season title API and versioned cursors',()=>{
 it('emits exact immutable season identity and uses a full lexicographic v2 cursor, including long automatic IDs',async()=>{
  const {db,service}=fixture();
  const first=await service.publicList({year:String(year),seasonId});
  expect(first.data).toHaveLength(24);
  expect(first.data[0]).toMatchObject({seasonId,seriesCode:'RU'});
  const raw=JSON.parse(Buffer.from(first.nextCursor!,'base64url').toString('utf8'));
  expect(raw).toMatchObject({v:2,y:year,s:seasonId,c:classId,p:1,i:rows[23].id});
  expect(raw.f).toMatch(/^[a-f0-9]{64}$/);
  const statement=asSql(db.$queryRaw.mock.calls[0]);
  expect(statement.sql).toContain('page."seasonId"');
  expect(statement.sql).toContain('AS "seriesCode"');
  expect(statement.sql).toContain('c.code AS "classCode"');
  expect(statement.sql).toContain('page."classCode"');
  expect(statement.sql).toContain('ORDER BY year DESC,"seasonId" ASC,"classId" ASC,place ASC,id ASC');
  expect(statement.sql).toContain('ORDER BY page.year DESC,page."seasonId" ASC,page."classId" ASC,page.place ASC,page.id ASC');
  expect(statement.values.filter(v=>v===seasonId)).toHaveLength(2); // manual and final CTE
  await service.publicList({year,seasonId,cursor:first.nextCursor});
  const resumed=asSql(db.$queryRaw.mock.calls.at(-1));
  expect(resumed.sql).toContain('("seasonId","classId",place,id) >');
  expect(resumed.values).toContain(rows[23].id);
 });
 it('binds v2 to the scope and semantic filters, including public versus own',async()=>{
  const {db,service}=fixture();
  const query={year,classId,seasonId,directionId:'direction',athleteId:'athlete'};
  const first=await service.publicList(query);
  db.$queryRaw.mockClear();
  for(const changed of [{year:2098},{classId:'other'},{seasonId:'foreign'},{directionId:'other'},{athleteId:'other'}]){
   await expect(service.publicList({...query,...changed,cursor:first.nextCursor})).rejects.toMatchObject({status:'seasonId' in changed?404:400});
  }
  await expect(service.publicList({...query,cursor:first.nextCursor},{participantId:'athlete',role:'PARTICIPANT'} as any)).rejects.toMatchObject({status:400});
  expect(db.$queryRaw).not.toHaveBeenCalled();
 });
 it('rejects duplicate aliases, arrays, wrong year for exact season, foreign and malformed scope or IDs',async()=>{
  const {db,service}=fixture();
  for(const query of [{year:[year,year]},{seasonId:[seasonId,seasonId]},{'seasonId[]':seasonId},{'SeasonId':seasonId},{'year.x':year},{'classId[]':classId},{cursor:['a','b']},{seasonId:'x;DROP TABLE'}, {year:2098,seasonId}]){
   await expect(service.publicList(query)).rejects.toMatchObject({status:400});
  }
  await expect(service.publicList({seasonId:'foreign'})).rejects.toMatchObject({status:404});
  await expect(service.publicList({scope:'BY'})).rejects.toMatchObject({status:400});
  expect(db.$queryRaw).not.toHaveBeenCalled();
 });
 it('strictly validates v2 cursor JSON, canonical base64url and size',async()=>{
  const {db,service}=fixture();
  const first=await service.publicList({});
  const raw=JSON.parse(Buffer.from(first.nextCursor!,'base64url').toString('utf8'));
  const encode=(x:any)=>Buffer.from(JSON.stringify(x)).toString('base64url');
  db.$queryRaw.mockClear();
  for(const cursor of [encode({...raw,v:3}),encode({...raw,y:'2097'}),encode({...raw,p:4}),encode({...raw,i:'bad|id'}),encode({...raw,extra:1}),encode({...raw,f:'x'}),first.nextCursor+'=',Buffer.from(JSON.stringify(raw).replace('"v":2','"v":2,"v":2')).toString('base64url'),'A'.repeat(1025)]){
   await expect(service.publicList({cursor})).rejects.toMatchObject({status:400});
  }
  expect(db.$queryRaw).not.toHaveBeenCalled();
 });
 it('legacy cursor still resolves a verified RU anchor with explicit filters, fails closed for mismatches',async()=>{
  const {db,service}=fixture();
  db.$queryRaw.mockResolvedValueOnce([{present:true}]).mockResolvedValueOnce(rows);
  await service.publicList({year,seasonId,directionId:'dir',athleteId:'person',cursor:legacy()});
  expect(db.$queryRaw).toHaveBeenCalledTimes(2);
  const anchor=asSql(db.$queryRaw.mock.calls[0]),page=asSql(db.$queryRaw.mock.calls[1]);
  expect(anchor.sql).toContain('SELECT (COUNT(*)=1) AS present');
  expect(anchor.values).toEqual(expect.arrayContaining([seasonId,'dir','person',classId,1,year]));
  expect(page.values).toContain(seasonId);
  db.$queryRaw.mockClear();
  await expect(service.publicList({year:2098,cursor:legacy()})).rejects.toMatchObject({status:400});
  await expect(service.publicList({classId:'different',cursor:legacy()})).rejects.toMatchObject({status:400});
  expect(db.$queryRaw).not.toHaveBeenCalled();
  db.$queryRaw.mockResolvedValueOnce([{present:false}]);
  await expect(service.publicList({directionId:'different',cursor:legacy()})).rejects.toMatchObject({status:400});
 });
 it('editions supports exact season while legacy year remains scoped and conflicting inputs are rejected',async()=>{
  const {db,service}=fixture();
  const admin={sub:'admin',role:'ADMIN'} as any;
  await service.editions(admin,{seasonId,classId});
  expect(db.seasonClassification.findMany.mock.calls[0][0].where).toMatchObject({season:{id:seasonId,OR:[{seriesCode:'RU'},{seriesCode:null}]},classId});
  await service.editions(admin,{year,classId});
  expect(db.seasonClassification.findMany.mock.calls[1][0].where).toMatchObject({season:{year,OR:[{seriesCode:'RU'},{seriesCode:null}]},classId});
  await expect(service.editions(admin,{year:2098,seasonId,classId})).rejects.toMatchObject({status:400});
  await expect(service.editions(admin,{seasonId:'foreign',classId})).rejects.toMatchObject({status:404});
 });
 it('allows normalized scope and year syntax but rejects an own request for another athlete',async()=>{
  const {db,service}=fixture();
  const first=await service.publicList({seasonId,year:String(year)});
  await expect(service.publicList({scope:'RU',seasonId,cursor:first.nextCursor})).resolves.toMatchObject({data:expect.any(Array)});
  db.$queryRaw.mockClear();
  await expect(service.publicList({athleteId:'other'},{role:'PARTICIPANT',participantId:'self'} as any)).rejects.toMatchObject({status:400});
  expect(db.$queryRaw).not.toHaveBeenCalled();
 });
 it('admin preview resolves the exact Russian season, validates the optional year and audits immutable identity',async()=>{
  const {db,service}=fixture(),admin={role:'ADMIN',sub:'admin'} as any;
  const draft={id:'draft',seasonId,classId,season:{id:seasonId,year,seriesCode:null},entries:[{participantId:'person',place:1}]};
  const raw={seasonId,classId,protocolUrl:'https://example.invalid/protocol',entries:draft.entries};
  db.class={count:jest.fn<any>().mockResolvedValue(1)};
  db.participant={count:jest.fn<any>().mockResolvedValue(1)};
  db.seasonClassification.create.mockResolvedValue(draft);
  db.seasonClassification.findFirst=jest.fn<any>().mockResolvedValue(null);
  db.auditLog={create:jest.fn<any>()};
  db.$queryRaw.mockResolvedValue([{count:1}]);
  await expect(service.preview(admin,raw)).resolves.toMatchObject({id:'draft',currentId:null});
  expect(db.seasonClassification.create.mock.calls[0][0].data).toMatchObject({seasonId,classId});
  expect(db.auditLog.create.mock.calls[0][0].data.metadata).toMatchObject({seasonId,year,seriesCode:'RU'});
  db.seasonClassification.create.mockClear();
  await expect(service.preview(admin,{...raw,year:2098})).rejects.toMatchObject({status:400});
  await expect(service.preview(admin,{...raw,seasonId:'foreign'})).rejects.toMatchObject({status:404});
  expect(db.seasonClassification.create).not.toHaveBeenCalled();
 });
});
