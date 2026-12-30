import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../src/prisma/prisma.service';
import { CarMergeService } from '../src/participants/car-merge.service';

const suite=process.env.USD_CAR_MERGE_TEST==='1'?describe:describe.skip;
suite('vehicle consolidation on isolated PostgreSQL 18',()=>{
  let db:PrismaService,service:CarMergeService;
  const marker=randomUUID();
  const ids={admin:marker+'-admin',member:marker+'-member',other:marker+'-other',participant:marker+'-p',otherParticipant:marker+'-q',
    source:marker+'-source',target:marker+'-target',empty:marker+'-empty',foreign:marker+'-foreign',
    config:marker+'-config',version:marker+'-version',registration:marker+'-registration',number:marker+'-number',
    regClass:marker+'-regclass',result:marker+'-result',record:marker+'-record',journal:marker+'-journal',
    step:marker+'-step',calculation:marker+'-calc',media:marker+'-media',season:marker+'-season',stage:marker+'-stage',direction:marker+'-direction',class:marker+'-class'};
  const snapshot={description:'Immutable synthetic configuration',componentIds:['synthetic']};
  beforeAll(async()=>{
    const url=new URL(process.env.DATABASE_URL??'');
    if(!['postgres:','postgresql:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_identity_journey_ci'||url.search||url.hash)
      throw Error('Disposable loopback vehicle-merge database required');
    db=new PrismaService();await db.$connect();
    const [row]=await db.$queryRaw<{version:string}[]>`SELECT current_setting('server_version_num') AS version`;
    if(Number(row.version)<180000||Number(row.version)>=190000)throw Error('PostgreSQL 18 required');
    service=new CarMergeService(db);
    await db.participant.createMany({data:[{id:ids.participant,firstName:'Synthetic',lastName:'Owner'},{id:ids.otherParticipant,firstName:'Synthetic',lastName:'Other'}]});
    await db.user.createMany({data:[
      {id:ids.admin,email:ids.admin+'@example.invalid',passwordHash:'synthetic',role:'ADMIN'},
      {id:ids.member,email:ids.member+'@example.invalid',passwordHash:'synthetic',role:'PARTICIPANT',participantId:ids.participant},
      {id:ids.other,email:ids.other+'@example.invalid',passwordHash:'synthetic',role:'PARTICIPANT',participantId:ids.otherParticipant},
    ]});
    await db.car.createMany({data:[
      {id:ids.source,participantId:ids.participant,brand:'Synthetic',model:'Imported',registrationNumber:'TEST1',legacyId:marker+'-legacy',photoUrl:'synthetic-photo'},
      {id:ids.target,participantId:ids.participant,brand:'Synthetic',model:'Current',registrationNumber:'TEST2',photoUrl:'current-photo'},
      {id:ids.empty,participantId:ids.participant,brand:'Synthetic',model:'Empty',registrationNumber:'TEST3'},
      {id:ids.foreign,participantId:ids.otherParticipant,brand:'Synthetic',model:'Foreign',registrationNumber:'TEST4'},
    ]});
    await db.season.create({data:{id:ids.season,name:'Synthetic merge season',year:2096}});
    await db.stage.create({data:{id:ids.stage,seasonId:ids.season,name:'Synthetic archived stage',date:new Date('2096-01-01'),stageNumber:1,status:'COMPLETED'}});
    await db.direction.create({data:{id:ids.direction,name:'Synthetic '+marker}});
    await db.class.create({data:{id:ids.class,directionId:ids.direction,code:marker+'-SPL',name:'Synthetic merge class'}});
    await db.carConfiguration.create({data:{id:ids.config,carId:ids.source,name:'Historical configuration'}});
    await db.carConfigurationVersion.create({data:{id:ids.version,configurationId:ids.config,version:1}});
    await db.registration.create({data:{id:ids.registration,stageId:ids.stage,participantId:ids.participant,carId:ids.source,configurationVersionId:ids.version,
      configurationSnapshot:snapshot,participantNumber:11,source:'IMPORT'}});
    await db.registrationNumber.create({data:{id:ids.number,registrationId:ids.registration,stageId:ids.stage,number:11,isPrimary:true}});
    await db.registrationClass.create({data:{id:ids.regClass,registrationId:ids.registration,classId:ids.class,numberId:ids.number}});
    await db.result.create({data:{id:ids.result,registrationId:ids.registration,registrationClassId:ids.regClass,value:155.25,unit:'DB',place:1,isHistorical:true}});
    await db.record.create({data:{id:ids.record,classId:ids.class,stageId:ids.stage,participantId:ids.participant,carId:ids.source,resultId:ids.result,value:155.25,unit:'DB',achievedAt:new Date('2096-01-01')}});
    await db.garageJournalEntry.create({data:{id:ids.journal,carId:ids.source,ownerParticipantId:ids.participant,requestKey:randomUUID(),title:'Synthetic journal',body:'Preserve content'}});
    await db.garageProjectStep.create({data:{id:ids.step,carId:ids.source,ownerParticipantId:ids.participant,ownerUserId:ids.member,requestKey:randomUUID(),title:'Synthetic step',happenedOn:'2096-01-01',beforeVersionId:ids.version}});
    await db.garageCalculation.create({data:{id:ids.calculation,carId:ids.source,ownerParticipantId:ids.participant,ownerUserId:ids.member,requestKey:randomUUID(),kind:'synthetic',title:'Synthetic calculation',formulaVersion:'1',input:{a:1},output:{b:2},assumption:'synthetic'}});
    await db.garageCarFollow.createMany({data:[{carId:ids.source,userId:ids.other,createdAt:new Date('2020-01-01')},{carId:ids.target,userId:ids.other,createdAt:new Date('2021-01-01')}]});
    await db.mediaUpload.create({data:{id:ids.media,targetType:'CAR_PHOTO',targetId:ids.source,userId:ids.member,objectKey:'synthetic/'+marker,contentType:'image/png',tokenHash:randomUUID(),expiresAt:new Date('2020-01-01'),completedAt:new Date('2020-01-01')}});
  });
  afterAll(async()=>{
    // CI database is discarded by the job. Restrict explicit cleanup to fixture identifiers.
    if(!db)return;
    const requestRows=await db.auditLog.findMany({where:{userId:ids.member,action:'CAR_MERGE_REQUESTED'},select:{id:true}});
    await db.adminNotification.deleteMany({where:{sourceId:{in:requestRows.map(r=>r.id)},kind:'CAR_MERGE_REQUEST'}});
    await db.auditLog.deleteMany({where:{userId:{in:[ids.admin,ids.member,ids.other]}}});
    await db.mediaUpload.deleteMany({where:{id:ids.media}});
    await db.record.deleteMany({where:{id:ids.record}});
    await db.result.deleteMany({where:{id:ids.result}});
    await db.registrationClass.deleteMany({where:{id:ids.regClass}});
    await db.registrationNumber.deleteMany({where:{id:ids.number}});
    await db.registration.deleteMany({where:{id:ids.registration}});
    await db.car.deleteMany({where:{id:{in:[ids.source,ids.target,ids.empty,ids.foreign]}}});
    await db.class.deleteMany({where:{id:ids.class}});
    await db.direction.deleteMany({where:{id:ids.direction}});
    await db.stage.deleteMany({where:{id:ids.stage}});
    await db.season.deleteMany({where:{id:ids.season}});
    await db.user.deleteMany({where:{id:{in:[ids.admin,ids.member,ids.other]}}});
    await db.participant.deleteMany({where:{id:{in:[ids.participant,ids.otherParticipant]}}});
    await db.$disconnect();
  });
  it('only accepts own cars and never grants merge or hard delete to the member',async()=>{
    await expect(service.submit(ids.other,{sourceId:ids.source,targetId:ids.target})).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.preview(ids.member,{sourceId:ids.source,targetId:ids.target})).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.commit(ids.member,{sourceId:ids.empty,confirmation:'УДАЛИТЬ'})).rejects.toBeInstanceOf(ForbiddenException);
    const invalid=await service.preview(ids.admin,{sourceId:ids.source,targetId:ids.foreign});
    expect(invalid.conflicts).toContain('Разные владельцы автомобилей');
    const deletion=await service.preview(ids.admin,{sourceId:ids.source});
    expect(deletion.conflicts).toContain('У автомобиля есть связанные данные; сначала объедините карточки');
  });
  it('deduplicates requests, records admin notification, and changes no car before approval',async()=>{
    const first=await service.submit(ids.member,{sourceId:ids.source,targetId:ids.target});
    const repeated=await service.submit(ids.member,{sourceId:ids.source,targetId:ids.target});
    expect(repeated.requestId).toBe(first.requestId);
    expect(await db.adminNotification.count({where:{eventKey:'car-merge-request:'+first.requestId}})).toBe(1);
    expect((await service.list(ids.member))[0].status).toBe('PENDING');
    expect((await service.list(ids.admin,true))[0]).toMatchObject({participantId:ids.participant,participant:{id:ids.participant,firstName:'Synthetic',lastName:'Owner'}});
    expect(await service.list(ids.other)).toEqual([]);
    expect((await db.registration.findUniqueOrThrow({where:{id:ids.registration}})).carId).toBe(ids.source);
  });
  it('ignores expired unused venue exports, but blocks live grants, paired devices and unapplied reviews with the stage name',async()=>{
    const pair={sourceId:ids.source,targetId:ids.target,requestId:(await service.list(ids.admin,true))[0].id};
    const grantId=marker+'-grant', reviewId=marker+'-review';
    const expired=new Date(Date.now()-2*86400000),active=new Date(Date.now()+86400000);
    try{
      await db.venueSyncAuthorization.create({data:{id:grantId,stageId:ids.stage,baselineSha256:randomUUID().replace(/-/g,'').repeat(2),tokenHash:randomUUID().replace(/-/g,'').repeat(2),expiresAt:expired}});
      expect((await service.preview(ids.admin,pair)).conflicts).toEqual([]);
      await db.venueSyncAuthorization.update({where:{id:grantId},data:{expiresAt:active}});
      const live=await service.preview(ids.admin,pair);
      expect(live.conflicts.join(' ')).toMatch(/Synthetic archived stage.*действующий офлайн-пакет/);
      await db.venueSyncAuthorization.update({where:{id:grantId},data:{expiresAt:expired,venueFingerprint:'a'.repeat(64)}});
      expect((await service.preview(ids.admin,pair)).conflicts.join(' ')).toMatch(/Synthetic archived stage.*устройство/);
      await db.venueSyncAuthorization.update({where:{id:grantId},data:{acceptedAt:new Date()}});
      expect((await service.preview(ids.admin,pair)).conflicts).toEqual([]);
      await db.venueReturnReview.create({data:{id:reviewId,authorizationId:grantId,stageId:ids.stage,journalEndHash:'b'.repeat(64),journalContentHash:'c'.repeat(64),status:'PENDING',conflicts:[]}});
      for(const status of ['PENDING','DEFERRED','APPROVED']){
        await db.venueReturnReview.update({where:{id:reviewId},data:{status}});
        expect((await service.preview(ids.admin,pair)).conflicts.join(' ')).toMatch(/Synthetic archived stage.*возврат/);
      }
      await db.venueReturnReview.update({where:{id:reviewId},data:{status:'APPLIED'}});
      expect((await service.preview(ids.admin,pair)).conflicts).toEqual([]);
    }finally{
      await db.venueReturnReview.deleteMany({where:{id:reviewId}});
      await db.venueSyncAuthorization.deleteMany({where:{id:grantId}});
    }
  });
  it('closes only an explicitly confirmed unused grant for the affected completed stage, without altering results',async()=>{
    const pair={sourceId:ids.source,targetId:ids.target,requestId:(await service.list(ids.admin,true))[0].id};
    const grantId=marker+'-close-grant';
    try{
      await db.venueSyncAuthorization.create({data:{id:grantId,stageId:ids.stage,baselineSha256:randomUUID().replace(/-/g,'').repeat(2),tokenHash:randomUUID().replace(/-/g,'').repeat(2),expiresAt:new Date(Date.now()+86400000)}});
      const preview=await service.preview(ids.admin,pair);
      expect(preview.closableVenueGrants).toEqual([expect.objectContaining({id:grantId,stageId:ids.stage})]);
      const payload={...pair,grantId,fingerprint:preview.fingerprint,confirmation:'ЗАКРЫТЬ',noLocalDataConfirmed:true};
      await expect(service.closeUnusedVenueGrant(ids.member,payload)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(service.closeUnusedVenueGrant(ids.admin,{...payload,noLocalDataConfirmed:false})).rejects.toBeDefined();
      await db.venueSyncAuthorization.update({where:{id:grantId},data:{venueFingerprint:'a'.repeat(64)}});
      await expect(service.closeUnusedVenueGrant(ids.admin,payload)).rejects.toBeInstanceOf(ConflictException);
      expect((await db.venueSyncAuthorization.findUniqueOrThrow({where:{id:grantId}})).revokedAt).toBeNull();
      expect((await service.preview(ids.admin,pair)).closableVenueGrants).toEqual([]);
      // Simulate a different never-used test grant by replacing only synthetic fixture state.
      await db.venueSyncAuthorization.update({where:{id:grantId},data:{venueFingerprint:null}});
      const fresh=await service.preview(ids.admin,pair);
      await expect(service.closeUnusedVenueGrant(ids.admin,{...payload,fingerprint:fresh.fingerprint,grantId:'unrelated'})).rejects.toBeInstanceOf(ConflictException);
      const closed=await service.closeUnusedVenueGrant(ids.admin,{...payload,fingerprint:fresh.fingerprint});
      expect(closed.conflicts).toEqual([]);
      expect((await db.venueSyncAuthorization.findUniqueOrThrow({where:{id:grantId}})).revokedAt).not.toBeNull();
      expect((await db.registration.findUniqueOrThrow({where:{id:ids.registration}})).carId).toBe(ids.source);
      expect((await db.result.findUniqueOrThrow({where:{id:ids.result}})).value.toString()).toBe('155.25');
      expect(await db.auditLog.count({where:{userId:ids.admin,action:'VENUE_UNUSED_GRANT_CLOSED',entityId:grantId}})).toBe(1);
    }finally{await db.venueSyncAuthorization.deleteMany({where:{id:grantId}})}
  });
  it('does not lose an active grant on a non-UTC API connection and records exact revocation time',async()=>{
    const pair={sourceId:ids.source,targetId:ids.target,requestId:(await service.list(ids.admin,true))[0].id};
    const grantId=marker+'-zone-grant', expires=new Date(Date.now()+20*60*1000);
    const previous=process.env.DATABASE_URL!;
    const nonUtc=new URL(previous);nonUtc.searchParams.set('options','-c timezone=America/New_York');
    // Deliberately bypass the production UTC initializer in this negative
    // dependency fixture, never via an application configuration switch.
    const remote=new PrismaClient({adapter:new PrismaPg({connectionString:nonUtc.href})}) as PrismaService;
    await remote.$connect();
    try{
      expect((await remote.$queryRaw<{zone:string}[]>`SELECT current_setting('TimeZone') AS zone`)[0].zone).toBe('America/New_York');
      await db.$executeRaw`INSERT INTO "VenueSyncAuthorization" (id,"stageId","baselineSha256","tokenHash","expiresAt") VALUES (${grantId},${ids.stage},${randomUUID().replace(/-/g,'').repeat(2)},${randomUUID().replace(/-/g,'').repeat(2)},${expires.toISOString()}::timestamptz)`;
      const alternate=new CarMergeService(remote);
      const preview=await alternate.preview(ids.admin,pair);
      expect(preview.conflicts.join(' ')).toMatch(/действующий офлайн-пакет/);
      expect(preview.closableVenueGrants).toEqual([expect.objectContaining({id:grantId,expiresAt:expires.toISOString()})]);
      const start=Date.now();
      await alternate.closeUnusedVenueGrant(ids.admin,{...pair,grantId,fingerprint:preview.fingerprint,confirmation:'ЗАКРЫТЬ',noLocalDataConfirmed:true});
      const [{epoch}]=await db.$queryRaw<{epoch:string}[]>`SELECT (extract(epoch from "revokedAt")*1000)::text AS epoch FROM "VenueSyncAuthorization" WHERE id=${grantId}`;
      expect(Number(epoch)).toBeGreaterThanOrEqual(start);
      expect(Number(epoch)).toBeLessThanOrEqual(Date.now());
      expect((await remote.$queryRaw<{zone:string}[]>`SELECT current_setting('TimeZone') AS zone`)[0].zone).toBe('America/New_York');
    }finally{
      await db.venueSyncAuthorization.deleteMany({where:{id:grantId}});
      await remote.$disconnect();
    }
  });
  it('rejects stale confirmation, then transfers dependent IDs and deletes only the duplicate atomically',async()=>{
    const [request]=await service.list(ids.admin,true);
    const pair={sourceId:ids.source,targetId:ids.target,requestId:request.id};
    const placeholder=await db.carConfiguration.create({data:{carId:ids.source,name:'LEGACY_IMPORT',versions:{create:{version:1,additionalDescription:'LEGACY_IMPORT: точная конфигурация автомобиля в историческом импорте отсутствовала.'}}},include:{versions:true}});
    await db.registration.update({where:{id:ids.registration},data:{configurationVersionId:placeholder.versions[0].id}});
    const old=await service.preview(ids.admin,pair);
    expect(old.conflicts).toEqual([]);
    await db.car.update({where:{id:ids.target},data:{color:'synthetic colour'}});
    await expect(service.commit(ids.admin,{...pair,confirmation:'ПЕРЕНЕСТИ',fingerprint:old.fingerprint})).rejects.toBeInstanceOf(ConflictException);
    expect(await db.car.findUnique({where:{id:ids.source}})).not.toBeNull();
    const preview=await service.preview(ids.admin,pair);
    expect(preview.counts).toMatchObject({registrations:1,results:1,numbers:1,classes:1,records:1,configurationVersions:2,archivedEmptyImports:1,configurations:1,journal:1,projectSteps:1,calculations:1,followers:1,media:1});
    await service.commit(ids.admin,{...pair,confirmation:'ПЕРЕНЕСТИ',fingerprint:preview.fingerprint});
    expect(await db.car.findUnique({where:{id:ids.source}})).toBeNull();
    const target=await db.car.findUniqueOrThrow({where:{id:ids.target}});
    expect(target).toMatchObject({model:'Current',legacyId:marker+'-legacy',photoUrl:'current-photo',color:'synthetic colour'});
    const registration=await db.registration.findUniqueOrThrow({where:{id:ids.registration},include:{numbers:true,classes:true,results:true}});
    expect(registration).toMatchObject({carId:ids.target,configurationVersionId:placeholder.versions[0].id,configurationSnapshot:snapshot,participantNumber:11});
    expect(registration.results[0].id).toBe(ids.result);
    expect(registration.results[0].value.toString()).toBe('155.25');
    expect(registration.numbers[0].id).toBe(ids.number);
    expect(registration.classes[0].id).toBe(ids.regClass);
    expect((await db.carConfiguration.findUniqueOrThrow({where:{id:ids.config}})).carId).toBe(ids.target);
    expect(await db.carConfiguration.findUniqueOrThrow({where:{id:placeholder.id}})).toMatchObject({carId:ids.target,isActive:false});
    expect(await db.carConfigurationVersion.findUniqueOrThrow({where:{id:placeholder.versions[0].id}})).toMatchObject({configurationId:placeholder.id});
    expect((await db.record.findUniqueOrThrow({where:{id:ids.record}})).carId).toBe(ids.target);
    expect((await db.garageJournalEntry.findUniqueOrThrow({where:{id:ids.journal}})).carId).toBe(ids.target);
    expect((await db.garageProjectStep.findUniqueOrThrow({where:{id:ids.step}})).carId).toBe(ids.target);
    expect((await db.garageCalculation.findUniqueOrThrow({where:{id:ids.calculation}})).carId).toBe(ids.target);
    expect((await db.garageCarFollow.findUniqueOrThrow({where:{userId_carId:{userId:ids.other,carId:ids.target}}})).createdAt.toISOString()).toBe('2020-01-01T00:00:00.000Z');
    expect((await db.mediaUpload.findUniqueOrThrow({where:{id:ids.media}}))).toMatchObject({targetId:'car-merge-archive:'+ids.source,objectKey:'synthetic/'+marker});
    expect((await service.list(ids.member))[0].status).toBe('APPROVED');
    expect((await db.adminNotification.findUniqueOrThrow({where:{eventKey:'car-merge-request:'+request.id}})).completedAt).not.toBeNull();
  });
  it('physically deletes an empty car only after an administrator preview and confirmation',async()=>{
    const p={sourceId:ids.empty};
    const preview=await service.preview(ids.admin,p);
    expect(preview.conflicts).toEqual([]);
    await service.commit(ids.admin,{...p,confirmation:'УДАЛИТЬ',fingerprint:preview.fingerprint});
    expect(await db.car.findUnique({where:{id:ids.empty}})).toBeNull();
    expect(await db.car.findUnique({where:{id:ids.foreign}})).not.toBeNull();
  });
});
