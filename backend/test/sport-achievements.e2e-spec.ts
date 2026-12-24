import {jest} from '@jest/globals';
import {PushService} from '../src/push/push.service';
import {sportPushEvents} from '../src/push/sport-push-events';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../src/generated/prisma/client';
import { ParticipantsService } from '../src/participants/participants.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { SeasonClassificationsService } from '../src/sport-achievements/season-classifications.service';
import { SportAchievementsService } from '../src/sport-achievements/sport-achievements.service';

const suite = process.env.USD_SPORT_ACHIEVEMENTS_TEST === '1' ? describe : describe.skip;
suite('sport achievements from published protocols on PostgreSQL 18', () => {
  const marker = 'sport-fixture';
  const date = new Date('2097-01-01T10:00:00Z');
  const document = 'legal-document-photoProfileConsent-sport-fixture';
  const legal = {
    legalVersion: '7', legalApproved: true,
    documents: {photoProfileConsent: {url: '/test/consent', targetId: document}},
  };
  let db: PrismaService;
  let service: SportAchievementsService;
  let fixtureCleared = false;
  let originalSettings: {legal: Prisma.JsonValue; catalogs: Prisma.JsonValue; registration: Prisma.JsonValue} | null;

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? '');
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !['127.0.0.1', 'localhost'].includes(url.hostname) ||
        !/^\/usd_(?:sport_test|identity_auth_ci)$/.test(url.pathname) || url.search || url.hash) {
      throw new Error('Disposable loopback sports fixture database required');
    }
    db = new PrismaService();
    await db.$connect();
    const [row] = await db.$queryRaw<Array<{version: string}>>`SELECT current_setting('server_version_num') AS version`;
    if (Number(row.version) < 180000 || Number(row.version) >= 190000) throw new Error('PostgreSQL 18 required');
    if (await db.participant.count() || await db.season.count()) {
      throw new Error('Nonempty sports fixture database');
    }
    fixtureCleared = true;
    service = new SportAchievementsService(db);
    originalSettings = await db.siteSettings.findUnique({where: {id: 'default'}, select: {legal: true, catalogs: true, registration:true}});
    await db.siteSettings.upsert({where: {id: 'default'}, update: {legal, catalogs: {}},
      create: {id: 'default', legal, branding: {}, homepage: {}, stream: {}, liveResults: {},
        navigation: {}, contacts: {}, social: {}, seo: {}, footer: {}, registration: {}}});
    await db.user.create({data: {id: marker, email: 'sports-fixture@example.invalid', passwordHash: 'synthetic-only', role: 'ADMIN'}});
    await db.season.create({data: {id: marker, name: 'Synthetic season', year: 2097}});
    await db.direction.createMany({data: [{id: marker, name: 'SPL'}, {id: 'bass-fixture', name: 'Bass Race'}]});
    await db.class.createMany({data: [
      {id: marker, directionId: marker, code: 'SPORT-FIXTURE-SPL', name: 'SPL fixture'},
      {id: 'bass-fixture', directionId: 'bass-fixture', code: 'SPORT-FIXTURE-BR', name: 'Bass Race fixture'},
    ]});
    await db.stage.createMany({data: [
      {id: marker, seasonId: marker, name: 'Published stage', date, stageNumber: 1, status: 'COMPLETED', resultsPublishedAt: date},
      {id: 'sport-unpublished', seasonId: marker, name: 'Unpublished stage', date, stageNumber: 2, status: 'PUBLISHED'},
    ]});
    await db.participant.createMany({data: ['visible', 'closed'].map(participant => ({
      id: participant, firstName: 'Synthetic', lastName: participant, isPublic: true,
      publicationConsent: {identity: true, results: participant === 'visible'},
      publicationConsentAt: date, publicationConsentVersion: 'publication-v6@' + document,
    }))});
    await addResult(1);
    await addResult(2, {place: 2});
    await addResult(3, {classId: 'bass-fixture'});
    await addResult(4, {participantId: 'closed'});
    await addResult(5, {stageId: 'sport-unpublished'});
    await addResult(6, {historical: true, verificationStatus: 'PENDING'});
    await db.record.createMany({data: [
      {id: 'record-1', classId: marker, resultId: 'sports-result-1', value: 155, unit: 'DB', achievedAt: date, isCurrent: true},
      {id: 'record-2', classId: marker, resultId: 'sports-result-2', value: 150, unit: 'DB', achievedAt: date, isCurrent: false},
      {id: 'record-3', classId: 'bass-fixture', resultId: 'sports-result-3', value: 150, unit: 'DB', achievedAt: date, isCurrent: true},
      {id: 'record-6', classId: marker, resultId: 'sports-result-6', value: 151, unit: 'DB', achievedAt: date, isCurrent: false},
    ]});
  });

  async function addResult(number: number, {
    classId = marker, participantId = 'visible', stageId = marker, place = 1, historical = false,
    verificationStatus = 'NOT_REQUIRED',
  }: {classId?: string; participantId?: string; stageId?: string; place?: number; historical?: boolean;
    verificationStatus?: 'NOT_REQUIRED' | 'PENDING' | 'VERIFIED'} = {}) {
    const id = 'sports-result-' + number;
    await db.car.create({data: {id, participantId, brand: 'Synthetic', model: 'Car', registrationNumber: 'SPORT-'+number}});
    await db.carConfiguration.create({data: {id, carId: id, name: 'Synthetic configuration'}});
    await db.carConfigurationVersion.create({data: {id, configurationId: id, version: 1}});
    await db.registration.create({data: {id, participantId, carId: id, stageId, participantNumber: number,
      configurationVersionId: id, configurationSnapshot: {}, source: 'PRE_REGISTRATION'}});
    await db.registrationNumber.create({data: {id, registrationId: id, stageId, number, isPrimary: true}});
    await db.registrationClass.create({data: {id, registrationId: id, classId, numberId: id}});
    await db.result.create({data: {id, registrationId: id, registrationClassId: id, value: 155, unit: 'DB',
      place, isHistorical: historical, verificationStatus}});
  }

  afterAll(async () => {
    if (!db) return;
    if (fixtureCleared) {
      await db.record.deleteMany({where: {id: {startsWith: 'record-'}}});
      await db.registration.deleteMany({where: {id: {startsWith: 'sports-result-'}}});
      await db.car.deleteMany({where: {id: {startsWith: 'sports-result-'}}});
      await db.disqualification.deleteMany({where: {issuedByUserId: marker}});
      await db.auditLog.deleteMany({where: {userId: marker, entity: 'SportAchievements'}});
      await db.auditLog.deleteMany({where: {userId: marker, entity: 'SeasonClassification'}});
      await db.seasonClassification.deleteMany({where:{seasonId:marker}});
      await db.pushMessage.deleteMany({where:{eventKey:{startsWith:'sport:'}}});
      await db.user.deleteMany({where:{id:{in:[marker,'sport-push-account']}}});
      await db.participant.deleteMany({where: {OR: [{id: {in: ['visible', 'closed']}}, {id: {startsWith: 'sport-total-fixture-'}}]}});
      await db.stage.deleteMany({where: {id: {in: [marker, 'sport-unpublished']}}});
      await db.class.deleteMany({where: {id: {in: [marker, 'bass-fixture']}}});
      await db.direction.deleteMany({where: {id: {in: [marker, 'bass-fixture']}}});
      await db.season.deleteMany({where: {id: marker}});
      if (originalSettings) {
        await db.siteSettings.update({where: {id: 'default'}, data: {
          legal: originalSettings.legal as Prisma.InputJsonValue, catalogs: originalSettings.catalogs as Prisma.InputJsonValue,
          registration: originalSettings.registration as Prisma.InputJsonValue,
        }});
      } else {
        await db.siteSettings.deleteMany({where: {id: 'default'}});
      }
    }
    await db.$disconnect();
  });

  it('deduplicates podiums, includes history, excludes BassRace records and private or unapproved data', async () => {
    const {data} = await service.list({year: '2097'});
    expect(data.map(row => row.sourceId).sort()).toEqual(['record-1', 'record-2', 'sports-result-1', 'sports-result-3']);
    expect(data.find(row => row.sourceId === 'record-1')?.kind).toBe('CURRENT_RECORD');
    expect(data.find(row => row.sourceId === 'record-2')?.kind).toBe('FORMER_RECORD');
    expect(data.every(row => row.participant.id === 'visible')).toBe(true);
    expect((await service.forAthlete('visible', {})).summary).toEqual({wins: 2, podiums: 2, records: 2});
    expect((await service.forAthlete('visible', {carId:'sports-result-1'})).data).toEqual([]);
    expect(await service.totals({metric: 'wins', year: '2097'})).toMatchObject({
      data: [{id: 'visible', total: 2}], nextCursor: null,
    });
    expect(await service.totals({metric: 'podiums', classId: marker})).toMatchObject({
      data: [{id: 'visible', total: 1}], nextCursor: null,
    });
    expect(await service.highlights({people: 'visible,closed'})).toEqual([{id: 'visible', kind: 'CURRENT_RECORD'}]);
    expect(await service.highlights({records: 'current'})).toEqual([{id: 'record-1', kind: 'CURRENT_RECORD'}]);
    expect(await service.highlights({stageId: marker})).toHaveLength(2);
    expect(await service.filters()).toMatchObject({years: [2097], classes: expect.arrayContaining([expect.objectContaining({id: marker})])});
    expect((await service.list({directionId: marker, kind: 'STAGE_WINNER'})).data).toHaveLength(1);
    await expect(service.forAthlete('closed', {})).rejects.toBeInstanceOf(NotFoundException);
    expect((await service.forOwner({sub: 'owner-fixture', role: 'PARTICIPANT', participantId: 'closed'}, {})).data).toHaveLength(1);
    expect(await service.recheck({sub: marker, role: 'ADMIN'}, {year: '2097'})).toMatchObject({wins: 3, podiums: 3, records: 2});
    expect(await db.auditLog.count({where: {userId: marker, action: 'SPORT_ACHIEVEMENTS_CHECKED'}})).toBe(1);
  });



  it('serves chronology with original rule editions and only currently public cars', async () => {
    const query={kind:'RECORD_HISTORY',year:'2097',classId:marker};
    const navigation=(await db.siteSettings.findUniqueOrThrow({where:{id:'default'}})).navigation;
    await db.registration.update({where:{id:'sports-result-1'},data:{rulesVersion:'2026.1'}});
    await db.car.update({where:{id:'sports-result-1'},data:{isPublic:true,isActive:true}});
    await db.car.update({where:{id:'sports-result-2'},data:{isPublic:false}});
    try {
      const byId=async()=>Object.fromEntries((await service.list(query)).data.map(row=>[row.sourceId,row]));
      await db.siteSettings.update({where:{id:'default'},data:{navigation:{featureControls:{sportShowcase:true}}}});
      expect(await byId()).toMatchObject({
        'record-1':{rulesVersion:'2026.1',kind:'CURRENT_RECORD',car:null},
        'record-2':{rulesVersion:null,kind:'FORMER_RECORD',car:null},
      });
      expect(Object.keys(await byId()).sort()).toEqual(['record-1','record-2']);
      await db.participant.update({where:{id:'visible'},data:{publicationConsent:{identity:true,results:true,car:true}}});
      expect(await byId()).toMatchObject({
        'record-1':{car:{id:'sports-result-1',brand:'Synthetic',model:'Car'}},
        'record-2':{car:null},
      });
      expect((await service.list({kind:'CURRENT_RECORD'})).data[0]).not.toHaveProperty('car');
      await db.car.update({where:{id:'sports-result-1'},data:{isPublic:false}});
      expect((await byId())['record-1']).toMatchObject({car:null});
      await db.siteSettings.update({where:{id:'default'},data:{navigation:{featureControls:{sportShowcase:false}}}});
      await expect(service.list(query)).rejects.toBeInstanceOf(NotFoundException);
      expect((await service.list({kind:'CURRENT_RECORD'})).data).toHaveLength(1);
    } finally {
      await db.siteSettings.update({where:{id:'default'},data:{navigation:(navigation as Prisma.InputJsonValue)??{}}});
      await db.registration.update({where:{id:'sports-result-1'},data:{rulesVersion:null}});
      await db.car.updateMany({where:{id:{in:['sports-result-1','sports-result-2']}},data:{isPublic:true}});
      await db.participant.update({where:{id:'visible'},data:{publicationConsent:{identity:true,results:true}}});
    }
  });

  it('filters the directory by consent-aware appearances without fetching hidden fields', async () => {
    const people=new ParticipantsService(db);
    await db.participant.update({where:{id:'visible'},data:{city:'Тестовый город',publicationConsent:{identity:true,results:true,car:true}}});
    const rows=(await people.findPublicDirectory({directionId:marker,sort:'cars',garage:'1'})).data;
    expect(rows).toMatchObject([{id:'visible',hasUsdAppearances:true,city:null}]);
    expect((await service.forAthlete('visible', {carId:'sports-result-1'})).data.map(row=>row.sourceId).sort())
      .toEqual(['record-1','sports-result-1']);
    expect((await people.findPublicDirectory({q:'Тестовый город'})).data).toEqual([]);
    expect((await people.findPublicDirectory({q:'synthetic car'})).data.map(row=>row.id)).toEqual(['visible']);
    expect((await people.findPublicDirectory({appearances:'community'})).data).toEqual([]);
    expect((await people.findPublicDirectory({sort:'city'})).data.find(row=>row.id==='closed')).toMatchObject({hasUsdAppearances:null});
    expect((await people.findPublicDirectory({verified:'external'})).data).toEqual([]);
  });

  it('publishes only a reviewed official classification and protects editions and privacy', async () => {
    const titles=new SeasonClassificationsService(db);
    const admin={sub:marker,role:'ADMIN'} as const;
    const owner={sub:'closed-owner',role:'PARTICIPANT',participantId:'closed'} as const;
    const raw={
      year:2097,classId:marker,protocolUrl:'https://example.invalid/approved-usd-final.pdf',
      entries:[{participantId:'visible',place:1},{participantId:'closed',place:2}],
    };
    expect((await titles.publicList({})).data).toEqual([]);
    await expect(titles.preview(owner,raw)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(titles.preview(admin,{...raw,entries:[{participantId:'missing',place:1}]})).rejects.toBeInstanceOf(BadRequestException);
    await expect(titles.preview(admin,{...raw,entries:[raw.entries[0],{...raw.entries[0],place:2}]})).rejects.toBeInstanceOf(BadRequestException);
    const [first,other]=await Promise.all([titles.preview(admin,raw),titles.preview(admin,raw)]);
    expect((await titles.publicList({})).data).toEqual([]);
    await expect(titles.publish(admin,first.id,{confirmed:false,currentId:null})).rejects.toBeInstanceOf(BadRequestException);
    const races=await Promise.allSettled([first,other].map(draft=>titles.publish(admin,draft.id,{confirmed:true,currentId:null})));
    expect(races.filter(row=>row.status==='fulfilled')).toHaveLength(1);
    expect(races.find(row=>row.status==='rejected')).toMatchObject({reason:expect.any(ConflictException)});
    const visible=(await titles.publicList({year:'2097'})).data;
    expect(visible).toMatchObject([{participantId:'visible',place:1,hasPhoto:false,currentTeam:null,seasonCar:null}]);
    const choices={identity:true,results:true,team:true,profilePhoto:true,car:true,carPhoto:true};
    await db.participant.update({where:{id:'visible'},data:{team:'Synthetic club',photoUrl:'private-avatar',publicationConsent:choices}});
    await db.car.update({where:{id:'sports-result-1'},data:{photoUrl:'private-store'}});
    const gallery=await titles.publicList({});
    expect(gallery.data).toMatchObject([{hasPhoto:true,currentTeam:'Synthetic club',seasonCar:{id:'sports-result-1'}}]);
    expect(JSON.stringify(gallery)).not.toContain('private-');
    await db.car.update({where:{id:'sports-result-1'},data:{isPublic:false}});
    expect((await titles.publicList({})).data[0].seasonCar).toBeNull();
    await db.car.update({where:{id:'sports-result-1'},data:{isPublic:true}});
    await db.participant.update({where:{id:'visible'},data:{publicationConsent:{identity:true,results:true,car:true}}});
    expect((await titles.publicList({})).data).toMatchObject([{hasPhoto:false,currentTeam:null,seasonCar:null}]);
    await db.participant.update({where:{id:'visible'},data:{team:null,photoUrl:null,publicationConsent:{identity:true,results:true}}});
    await db.car.update({where:{id:'sports-result-1'},data:{photoUrl:null}});
    expect((await titles.publicList({},owner)).data).toMatchObject([{participantId:'closed',place:2}]);
    const edition=await titles.preview(admin,raw);
    expect(edition.currentId).toBe(visible[0].id);
    await titles.publish(admin,edition.id,{confirmed:true,currentId:edition.currentId});
    expect(await titles.history(admin,visible[0].id)).toEqual(expect.arrayContaining([
      expect.objectContaining({action:'SEASON_CLASSIFICATION_SUPERSEDED',user:expect.objectContaining({email:'sports-fixture@example.invalid'})})
    ]));
    await db.participant.update({where:{id:'visible'},data:{publicationRestrictions:'Private'}});
    expect((await titles.publicList({})).data).toEqual([]);
    await db.participant.update({where:{id:'visible'},data:{publicationRestrictions:'\u00a0\t'}});
    expect((await titles.publicList({})).data).toHaveLength(1);
    await db.participant.update({where:{id:'visible'},data:{publicationRestrictions:null}});

    const aliasTarget='sports-title-canonical';
    await db.participant.create({data:{id:aliasTarget,firstName:'Synthetic',lastName:'Canonical',isPublic:true,
      publicationConsent:{identity:true,results:true},publicationConsentAt:date,publicationConsentVersion:'publication-v6@'+document}});
    const registrations=await db.registration.findMany({where:{participantId:'visible'},select:{id:true}});
    try{
      await db.participantMergeRedirect.create({data:{sourceId:'visible',targetId:aliasTarget,mergedByUserId:marker,recovery:{}}});
      await db.registration.updateMany({where:{id:{in:registrations.map(entry=>entry.id)}},data:{participantId:aliasTarget}});
      expect((await titles.publicList({})).data).toMatchObject([{participantId:aliasTarget,place:1}]);
      expect((await titles.publicList({athleteId:'visible'})).data).toEqual([]);
      await db.participantMergeRedirect.create({data:{sourceId:'closed',targetId:aliasTarget,mergedByUserId:marker,recovery:{}}});
      expect((await titles.publicList({})).data).toEqual([]);

    }finally{
      await db.registration.updateMany({where:{id:{in:registrations.map(entry=>entry.id)}},data:{participantId:'visible'}});
      await db.participantMergeRedirect.deleteMany({where:{sourceId:{in:['visible','closed']}}});
    }
    await db.seasonClassificationEntry.create({data:{classificationId:edition.id,participantId:aliasTarget,place:3}});
    await db.participant.delete({where:{id:aliasTarget}});
    expect(await db.seasonClassificationEntry.findUnique({where:{classificationId_place:{classificationId:edition.id,place:3}}}))
      .toMatchObject({participantId:null,place:3});
    await titles.withdraw(admin,edition.id,{reason:'Synthetic source correction'});
    expect((await titles.publicList({})).data).toEqual([]);
    expect(await titles.history(admin,edition.id)).toEqual(expect.arrayContaining([
      expect.objectContaining({action:'SEASON_CLASSIFICATION_WITHDRAWN',metadata:{reason:'Synthetic source correction'}})
    ]));
  });
  it('recomputes after correction, verification and record visibility changes', async () => {
    await db.result.update({where: {id: 'sports-result-1'}, data: {place: 5}});
    expect((await service.list({classId: marker, kind: 'STAGE_PODIUM'})).data[0]?.sourceId).toBe('sports-result-2');
    await db.result.update({where: {id: 'sports-result-6'}, data: {verificationStatus: 'VERIFIED'}});
    expect((await service.list({kind: 'FORMER_RECORD'})).data.some(row => row.sourceId === 'record-6' && row.historical)).toBe(true);
    await db.siteSettings.update({where: {id: 'default'}, data: {catalogs: {recordVisibility: {[marker]: false}}}});
    expect((await service.list({kind: 'CURRENT_RECORD'})).data).toHaveLength(0);
    await db.siteSettings.update({where: {id: 'default'}, data: {catalogs: {}}});
    await db.disqualification.create({data: {id: marker, participantId: 'visible', scope: 'SEASON', seasonId: marker,
      reason: 'Synthetic exclusion', issuedByUserId: marker}});
    expect((await service.list({})).data).toHaveLength(0);
    await db.disqualification.update({where: {id: marker}, data: {status: 'REVOKED'}});
    expect((await service.list({})).data.length).toBeGreaterThan(0);
  });

  it('paginates same-timestamp historical records and applies consent withdrawal immediately', async () => {
    for (let number = 7; number < 32; number++) {
      await addResult(number, {historical: true, verificationStatus: 'VERIFIED'});
      await db.record.create({data: {id: 'record-' + number, classId: marker, resultId: 'sports-result-' + number,
        value: 150, unit: 'DB', achievedAt: date, isCurrent: false}});
    }
    const first = await service.forAthlete('visible', {kind: 'FORMER_RECORD'});
    const next = await service.forAthlete('visible', {kind: 'FORMER_RECORD', cursor: first.nextCursor});
    expect(first.data).toHaveLength(24);
    expect(next.data).toHaveLength(3);
    expect(new Set([...first.data, ...next.data].map(row => row.sourceId)).size).toBe(27);
    expect(next.nextCursor).toBeNull();
    await db.participant.update({where: {id: 'visible'}, data: {publicationConsent: {identity: true, results: false}}});
    expect((await service.list({})).data).toHaveLength(0);
    await expect(service.forAthlete('visible', {})).rejects.toBeInstanceOf(NotFoundException);
    expect((await service.totals({metric: 'wins'})).data).toEqual([]);
  });
  it('paginates tied podium totals without exposing unavailable athletes', async () => {
    const ids = Array.from({length: 26}, (_, index) => 'sport-total-fixture-' + String(index).padStart(2, '0'));
    await db.participant.createMany({data: ids.map(id=>({id, firstName: 'Synthetic', lastName: id, isPublic: true,
      publicationConsent: {identity: true, results: true}, publicationConsentAt: date,
      publicationConsentVersion: 'publication-v6@' + document}))});
    for (const [index, id] of ids.entries()) await addResult(100 + index, {participantId: id});
    const first = await service.totals({metric: 'wins', year: '2097'});
    expect(first.data.map(row=>row.id)).toEqual(ids.slice(0, 24));
    const last = await service.totals({metric: 'wins', year: '2097', cursor: first.nextCursor});
    expect(last).toMatchObject({data: [{id: ids[24], total: 1}, {id: ids[25], total: 1}], nextCursor: null});
    await expect(service.totals({metric: 'wins', cursor: 'invalid'})).rejects.toThrow('Некорректная страница');
  });

  it('deduplicates sports PUSH and revalidates official sources and opt-in at send time', async () => {
    const now=new Date();
    const earlier=new Date(now.getTime()-7*86400000);
    await db.stage.update({where:{id:marker},data:{date:now,resultsPublishedAt:now}});
    await db.stage.update({where:{id:'sport-unpublished'},data:{date:earlier,resultsPublishedAt:earlier}});
    await addResult(200,{stageId:'sport-unpublished',historical:true,verificationStatus:'VERIFIED'});
    await db.result.update({where:{id:'sports-result-200'},data:{value:140}});
    await db.result.update({where:{id:'sports-result-1'},data:{place:1,value:157}});
    await db.user.create({data:{id:'sport-push-account',email:'athlete-push@example.invalid',passwordHash:'synthetic',
      participantId:'visible',emailVerifiedAt:now,role:'PARTICIPANT'}});
    await db.pushSubscription.create({data:{id:'sport-push-device',userId:'sport-push-account',
      endpoint:'https://example.invalid/synthetic-device',p256dh:'synthetic',auth:'synthetic',
      consentVersion:'web-push-v1',announcements:true}});
    await db.externalAchievement.create({data:{id:'sport-external-review',userId:'sport-push-account',fingerprint:'sport',
      format:'Synthetic',event:'Synthetic',direction:'SPL',className:'Class',year:2097,result:'155',evidenceUrl:'',
      status:'APPROVED',reviewedAt:now,reviewedById:marker}});
    const runAt=new Date(now.getTime()+1000);
    const candidates=await sportPushEvents(db,runAt);
    expect(new Set(candidates.map(event=>event.template))).toEqual(new Set([
      'sportResults','sportAward','sportRecord','sportPersonalBest','sportExternalApproved',
    ]));
    expect(candidates.some(event=>event.eventKey==='sport:record:sports-result-3')).toBe(false);
    expect(candidates.some(event=>event.eventKey==='sport:personal:sports-result-1')).toBe(true);
    const filtered=await sportPushEvents(db,runAt,{enabledTemplates:['sportRecord']});
    expect(filtered.map(event=>event.eventKey)).toEqual(['sport:record:sports-result-1']);
    expect(await sportPushEvents(db,runAt,{enabledTemplates:[]})).toEqual([]);
    const send=jest.fn<(target:unknown,payload:{title:string;path:string})=>Promise<number>>(async()=>201);
    const push=new PushService(db,{configured:()=>true,send} as never,{} as never);
    await Promise.all([push.scheduleSports(runAt),push.scheduleSports(runAt)]);
    const enqueued=await db.pushMessage.findMany({where:{eventKey:{startsWith:'sport:'}},include:{deliveries:true}});
    expect(enqueued).toHaveLength(candidates.length);
    expect(enqueued.every(row=>row.deliveries.length===1)).toBe(true);
    await db.externalAchievement.update({where:{id:'sport-external-review'},data:{status:'REVOKED',reviewedAt:new Date(now.getTime()+1)}});
    await db.record.update({where:{id:'record-1'},data:{isCurrent:false}});
    await db.siteSettings.update({where:{id:'default'},data:{registration:{pushTemplates:[
      {key:'sportResults',enabled:false,title:'USD · Результаты опубликованы',body:'Синтетический шаблон'},
    ]}}});
    await push.processQueue();
    expect(send.mock.calls.map(([,body])=>body.title)).not.toContain('USD · Достижение подтверждено');
    expect(send.mock.calls.map(([,body])=>body.title)).not.toContain('USD · Новый рекорд');
    expect(send.mock.calls.map(([,body])=>body.title)).not.toContain('USD · Результаты опубликованы');
    expect(send.mock.calls.map(([,body])=>body.title)).toContain('USD · Личный рекорд');
    await push.scheduleSports(runAt);
    expect(await db.pushMessage.count({where:{title:'USD · Подтверждение отозвано'}})).toBe(1);
    await db.pushSubscription.update({where:{id:'sport-push-device'},data:{announcements:false}});
    await push.processQueue();
    expect(send.mock.calls.map(([,body])=>body.title)).not.toContain('USD · Подтверждение отозвано');
    expect((await sportPushEvents(db,runAt)).length).toBe(0);
  });

});
