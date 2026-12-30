import {jest} from '@jest/globals';
import {PrismaService} from '../src/prisma/prisma.service';
import {EntryFeeAdminService} from '../src/entry-fees/entry-fee-admin.service';

jest.setTimeout(30000);
const suite=process.env.USD_SPORT_SCOPE_TEST==='1'?describe:describe.skip;
suite('entry fee admin against actual PostgreSQL 18, all fixtures rolled back',()=>{
 let db:PrismaService;
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_country_scope_test'||url.search||url.hash)throw Error('Use an empty disposable loopback database');
  db=new PrismaService(); await db.$connect();
  const [v]=await db.$queryRaw<Array<{version:string}>>`SELECT current_setting('server_version_num') AS version`;
  if(!v.version.startsWith('18')||await db.season.count()||await db.stage.count()||await db.participant.count()||
     await db.entryFeeTariffOperation.count()||await db.countryEntryFeeTariffVersion.count()||await db.stageEntryFeeTariffVersion.count())throw Error('Empty PostgreSQL 18 fixture required');
 });
 afterAll(async()=>{if(db)await db.$disconnect();});
 it('executes real role, write, quote-context, immutable journal, CAS, inheritance and reads without activating anything',async()=>{
   const rollback=new Error('entry fee native fixture rollback');
   try{
    await db.$transaction(async tx=>{
      const actor={sub:'entry-fee-native-admin',role:'ADMIN',sportAuthorityMode:'LEGACY_RU'} as const;
      const before=await tx.country.findUniqueOrThrow({where:{code:'KZ'}});
      expect(before.currencyExponent).toBeNull();expect(before.isEnabled).toBe(false);
      await tx.user.create({data:{id:actor.sub,email:'entry-fee-fixture@example.invalid',passwordHash:'not-a-real-password',role:'ADMIN',emailVerifiedAt:new Date()}});
      await tx.season.create({data:{id:'entry-fee-native-season',name:'Synthetic international event',year:2198,seriesCode:'INT'}});
      await tx.stage.create({data:{id:'entry-fee-native-stage',seasonId:'entry-fee-native-season',name:'Synthetic international event',stageNumber:1,date:new Date('2198-01-01'),hostCountryCode:'KZ'}});
      // Route transaction calls are composed into a single disposable mandatory
      // rollback here, preserving actual Prisma/PG queries and constraints.
      // This fixture covers SQL/service integration, not cross-connection contention.
      const service=new EntryFeeAdminService({$transaction:(callback:(inner:typeof tx)=>Promise<unknown>)=>callback(tx)} as never);
      const op1='11111111-1111-4111-8111-111111111111',op2='22222222-2222-4222-8222-222222222222',op3='33333333-3333-4333-8333-333333333333';
      const countryBody={operationId:op1,expectedCurrentVersionId:null,mode:'SET',currencyCode:'KZT',currencyExponent:2,enabled:true,baseMinor:'500000',additionalClassMinor:'100000'};
      const country=await service.editCountry(actor,'KZ',countryBody);
      expect(country.version).toMatchObject({baseMinor:'500000',currencyCode:'KZT',revision:1});
      const stageBody={...countryBody,operationId:op2,enabled:false,baseMinor:'0',additionalClassMinor:'0',expectedHostCountryCode:'KZ',expectedSeasonId:'entry-fee-native-season',expectedSeriesCode:'INT'};
      await service.editStage(actor,'entry-fee-native-stage',stageBody);
      expect((await service.stage(actor,'entry-fee-native-stage')).stage).toMatchObject({
        override:{id:op2,enabled:false},effective:{id:op2,enabled:false},inheritedCountryTariff:{id:op1,enabled:true},
        schedule:{status:'UNAVAILABLE',calendarDate:'2198-01-01',reason:'ZONE_REQUIRED'},
      });
      const {enabled,baseMinor,additionalClassMinor,...common}=stageBody;
      const inherit={...common,operationId:op3,mode:'INHERIT',expectedCurrentVersionId:op2};
      const inherited=await service.editStage(actor,'entry-fee-native-stage',inherit);
      expect(inherited).toMatchObject({resultVersionId:null,version:null});
      expect((await service.stage(actor,'entry-fee-native-stage')).stage).toMatchObject({
        override:null,effective:{id:op1,enabled:true},
      });
      // Explicit physical instant, not the adapter's session-zone Date codec.
      await tx.$executeRaw`UPDATE public."Stage" SET "eventTimeZone"='Asia/Almaty',"startsAt"='2198-01-01T04:30:00Z'::timestamptz WHERE id='entry-fee-native-stage'`;
      const expected={status:'ZONED',calendarDate:'2198-01-01',localTime:'09:30',timeZone:'Asia/Almaty',startsAt:'2198-01-01T04:30:00.000Z',utcOffsetSeconds:18000};
      expect((await service.stage(actor,'entry-fee-native-stage')).stage.schedule).toEqual(expected);
      await tx.$executeRaw`SET LOCAL TIME ZONE 'Europe/Paris'`;
      expect((await service.stage(actor,'entry-fee-native-stage')).stage.schedule).toEqual(expected);
      await tx.$executeRaw`UPDATE public."Stage" SET "startsAt"='infinity'::timestamptz WHERE id='entry-fee-native-stage'`;
      expect((await service.stage(actor,'entry-fee-native-stage')).stage.schedule).toMatchObject({status:'UNAVAILABLE',calendarDate:'2198-01-01',reason:'INVALID_EXPLICIT_SCHEDULE'});
      await tx.$executeRaw`UPDATE public."Stage" SET "startsAt"='2198-01-01T04:30:00Z'::timestamptz WHERE id='entry-fee-native-stage'`;
      await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
      expect(await service.editStage(actor,'entry-fee-native-stage',stageBody)).toMatchObject({resultVersionId:op2});
      expect((await service.stage(actor,'entry-fee-native-stage')).stage.override).toBeNull();
      await expect(service.editStage(actor,'entry-fee-native-stage',{...inherit,operationId:'44444444-4444-4444-8444-444444444444'})).rejects.toMatchObject({status:409});
      await expect(service.editCountry({...actor,role:'PARTICIPANT'} as never,'KZ',countryBody)).rejects.toMatchObject({status:403});
      await tx.user.update({where:{id:actor.sub},data:{isActive:false}});
      await expect(service.editCountry(actor,'KZ',countryBody)).rejects.toMatchObject({status:403});
      expect(await tx.entryFeeTariffOperation.count()).toBe(3);
      expect(await tx.auditLog.count({where:{entity:'EntryFeeTariff',userId:actor.sub}})).toBe(3);
      expect(await tx.countryEntryFeeTariffVersion.count()).toBe(1);
      expect(await tx.stageEntryFeeTariffVersion.count()).toBe(1);
      expect(await tx.registration.count()).toBe(0);
      expect((await tx.country.findUniqueOrThrow({where:{code:'KZ'}})).isEnabled).toBe(false);
      expect((await tx.competitionSeries.findUniqueOrThrow({where:{code:'INT'}})).isEnabled).toBe(false);
      throw rollback;
    },{timeout:25000});
    throw Error('Fixture unexpectedly committed');
   }catch(error){if(error!==rollback)throw error;}
   expect(await db.entryFeeTariffOperation.count()).toBe(0);
   expect(await db.stage.count()).toBe(0);
   expect((await db.country.findUniqueOrThrow({where:{code:'KZ'}})).currencyExponent).toBeNull();
 });
});
