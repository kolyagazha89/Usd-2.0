import {describe,it,expect,jest} from '@jest/globals';
import {PrismaService} from '../src/prisma/prisma.service';
import {StagesService} from '../src/stages/stages.service';

const suite=process.env.USD_SPORT_SCOPE_TEST==='1'?describe:describe.skip;
suite('legacy schedule writer on disposable PostgreSQL 18',()=>{
 it('refuses a stale legacy clock update atomically after explicit schedule commits; text edit remains legal',async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_country_scope_test'||url.search||url.hash)throw Error('Use an empty disposable loopback database');
  const db=new PrismaService();const audit={log:jest.fn<()=>Promise<void>>().mockResolvedValue(undefined)};
  try{
   await db.$connect();const [version]=await db.$queryRaw<{version:string}[]>`SELECT current_setting('server_version_num') AS version`;
   if(!version.version.startsWith('18')||await db.season.count()||await db.stage.count()||await db.participant.count())throw Error('Empty PostgreSQL 18 fixture required');
   const season=await db.season.create({data:{id:'schedule-guard-season',name:'Synthetic',year:2196,seriesCode:'RU'}});
   const stage=await db.stage.create({data:{id:'schedule-guard-stage',name:'Synthetic',seasonId:season.id,stageNumber:1,date:new Date('2196-01-01T12:00:00Z'),startTimeMsk:'10:00',hostCountryCode:'RU'}});
   const actor={user:{sub:'synthetic-admin',role:'ADMIN'},ip:'127.0.0.1'} as any;
   let interleaved=false;
   const delegate=new Proxy(db.stage as object,{get(target,key){if(key==='findFirst')return async(args:Parameters<typeof db.stage.findFirst>[0])=>{const before=await db.stage.findFirst(args);if(!interleaved&&before){interleaved=true;await db.stage.update({where:{id:stage.id},data:{eventTimeZone:'Europe/Moscow',startsAt:new Date('2196-01-01T07:00:00Z')}});}return before};return Reflect.get(target,key,target)}});
   const interleavedDb=new Proxy(db as object,{get(target,key){if(key==='stage')return delegate;return Reflect.get(target,key,target)}}) as unknown as PrismaService;
   const service=new StagesService(interleavedDb,audit as any);
   await expect(service.update(stage.id,{date:'2196-02-01'} as any,actor)).rejects.toMatchObject({response:{code:'STAGE_ZONED_SCHEDULE_PROTECTED'}});
   expect(interleaved).toBe(true);expect(audit.log).not.toHaveBeenCalled();
   const after=await db.stage.findUniqueOrThrow({where:{id:stage.id}});expect(after.date).toEqual(stage.date);expect(after.startTimeMsk).toBe('10:00');expect(after.eventTimeZone).toBe('Europe/Moscow');expect(after.startsAt?.toISOString()).toBe('2196-01-01T07:00:00.000Z');
   const ordinary=new StagesService(db,audit as any);
   await expect(ordinary.update(stage.id,{registrationEndsAt:'2196-01-01T06:00:00Z'} as any,actor)).rejects.toMatchObject({response:{code:'STAGE_ZONED_SCHEDULE_PROTECTED'}});
   await expect(ordinary.update(stage.id,{name:'Renamed'} as any,actor)).resolves.toMatchObject({name:'Renamed',startsAt:after.startsAt});
   expect(audit.log).toHaveBeenCalledTimes(1);
  }finally{await db.$disconnect()}
 },30000);
});
