import { jest } from '@jest/globals';
import { NotFoundException } from '@nestjs/common';
import { ParticipantsService } from './participants.service';
import { emptyPublicationConsent } from './publication-consent';

const version = 'publication-v1.5@legal-document-photoProfileConsent-current';
const choices = { ...emptyPublicationConsent(), identity: true, city: false,
  team: false, car: true, profilePhoto: false, carPhoto: false, results: false };
const confirmed = { isPublic: true, publicationConsentAt: new Date('2026-11-16'),
  publicationConsentVersion: version, publicationConsent: choices };

describe('Public profile publication permissions', () => {
  const prisma: any = {
    participant: { findMany: jest.fn(), findUnique: jest.fn() },
    participantMergeRedirect: { findUnique: jest.fn() },
    car: { findUnique: jest.fn() },
    siteSettings: { findUnique: jest.fn() },
  };
  let service: ParticipantsService;
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.siteSettings.findUnique.mockResolvedValue({ legal: { legalApproved: true, legalVersion: '1.5', documents: { photoProfileConsent: { targetId: 'legal-document-photoProfileConsent-current', url: 'https://example.org/photo-profile.docx' } } } });
    prisma.participantMergeRedirect.findUnique.mockResolvedValue(null);
    service = new ParticipantsService(prisma);
  });

  it('keeps a previously consented participant publicly visible after an unrelated legal version bump', async () => {
    prisma.siteSettings.findUnique.mockResolvedValueOnce({ legal: { legalApproved: true, legalVersion: '8',
      documents: { photoProfileConsent: { targetId: 'legal-document-photoProfileConsent-current',
        url: 'https://example.org/photo-profile.docx' } } } });
    prisma.participant.findMany.mockResolvedValue([
      { id: 'previously-consented', ...confirmed, lastName: 'Иванов', firstName: 'Иван',
        city: 'Тюмень', team: 'Команда', photoUrl: '/photo.jpg', cars: [] },
    ]);
    const people = await service.findAll();
    expect(people.map((person: any) => person.id)).toEqual(['previously-consented']);
    expect(people[0].city).toBeNull();
    expect(people[0].team).toBeNull();
    expect(people[0].photoUrl).toBeNull();
  });

  it('shows an existing explicit decision as confirmed to its owner after a general legal version bump', async () => {
    const local:any = {
      user:{findUnique:jest.fn().mockResolvedValue({id:'user-1',isActive:true,role:'PARTICIPANT',participantId:'participant-1'})},
      siteSettings:{findUnique:jest.fn().mockResolvedValue({legal:{legalApproved:true,legalVersion:'8',
        documents:{photoProfileConsent:{targetId:'legal-document-photoProfileConsent-current',
          url:'https://example.org/profile.docx'}}}})},
      participant:{findUnique:jest.fn().mockResolvedValue({id:'participant-1',...confirmed})},
    };
    const view = await new ParticipantsService(local).getPublicationConsent({user:{sub:'user-1',role:'PARTICIPANT'}} as any);
    expect(view.confirmed).toBe(true);
    expect(view).toMatchObject({ participantId: 'participant-1', publicProfileEnabled: true });
    expect(view.choices.identity).toBe(true);
    expect(view.choices.profilePhoto).toBe(false);
    expect(view.recordedAt).toEqual(confirmed.publicationConsentAt);
  });

  it('does not publish any legacy profile merely because isPublic is true', async () => {
    prisma.participant.findMany.mockResolvedValue([
      { id: 'legacy', firstName: 'Иван', lastName: 'Иванов', isPublic: true, photoUrl: '/photo.jpg', cars: [] },
    ]);
    expect(await service.findAll()).toEqual([]);
    prisma.participant.findUnique.mockResolvedValue({ id: 'legacy', firstName: 'Иван', isPublic: true, cars: [] });
    await expect(service.findOne('legacy')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('only returns explicitly permitted fields without leaking the decision record', async () => {
    prisma.participant.findMany.mockResolvedValue([
      { id: 'allowed', ...confirmed, firstName: 'Иван', lastName: 'Иванов',
        city: 'Тюмень', team: 'Команда', photoUrl: '/private.jpg',
        cars: [{ id: 'car', brand: 'Lada', photoUrl: '/car.jpg' }] },
    ]);
    const [person] = await service.findAll();
    expect(person.city).toBeNull();
    expect(person.team).toBeNull();
    expect(person.photoUrl).toBeNull();
    expect(person.cars[0].photoUrl).toBeNull();
    expect(person.publicationConsent).toBeUndefined();
    expect(person).not.toHaveProperty('publicationTerms');
  });

  it('hides participation history unless explicitly permitted and approved', async () => {
    prisma.participant.findUnique.mockResolvedValue({
      id: 'allowed', ...confirmed, city: 'Тюмень', photoUrl: '/private.jpg',
      registrations: [{ id: 'history' }], cars: [{ id: 'car', photoUrl: '/car.jpg' }],
    });
    const person = await service.findOne('allowed');
    expect(person.registrations).toEqual([]);
    expect(person.photoUrl).toBeNull();
    expect(person.cars[0].photoUrl).toBeNull();
    expect(person.publicationConsent).toBeUndefined();
  });

  it('exposes only published measurement fields under results consent, independently of car visibility', async () => {
    const measurement={id:'result',value:'150.25',unit:'DB',place:1,registrationClass:{class:{id:'class',name:'129.9',code:'BASS_RACE_129.9',unit:'DB',direction:{name:'SPL'}}}};
    const classProof={id:'reg-class',registrationId:'entry',classId:'class',numberId:'number',number:{id:'number',registrationId:'entry',stageId:'stage'},class:measurement.registrationClass.class};
    const proofMeasurement={...measurement,registrationId:'entry',registrationClassId:'reg-class',registrationClass:classProof};
    prisma.participant.findUnique.mockResolvedValue({
      id:'athlete',...confirmed,publicationConsent:{...choices,results:true,car:false},cars:[],
      registrations:[{id:'entry',stageId:'stage',stage:{id:'stage',seasonId:'season',season:{id:'season',seriesCode:'RU'}},car:{id:'hidden-car',isPublic:true,isActive:true},classes:[classProof],results:[proofMeasurement]}],
    });
    const person=await service.findOne('athlete');
    expect(person.registrations[0].results).toEqual([measurement]);
    expect(person.registrations[0].car).toBeNull();
    const resultQuery=prisma.participant.findUnique.mock.calls[0][0].select.registrations.select.results;
    expect(resultQuery.where.registration.stage).toMatchObject({isDeleted:false,status:{in:['PUBLISHED','COMPLETED']},resultsPublishedAt:{not:null}});
    expect(resultQuery.select.registrationClass.select.class.select.code).toBe(true);
    expect(Object.keys(resultQuery.select).sort()).toEqual(['id','place','registrationClass','registrationClassId','registrationId','unit','value']);
    expect(Object.keys(person.registrations[0].results[0]).sort()).toEqual(['id','place','registrationClass','unit','value']);
    expect(Object.keys(person.registrations[0].results[0].registrationClass)).toEqual(['class']);
    prisma.participant.findUnique.mockResolvedValue({
      id:'athlete',...confirmed,cars:[],registrations:[{id:'entry',results:[measurement]}],
    });
    expect((await service.findOne('athlete')).registrations).toEqual([]);
  });

  it('rejects public vehicle details without a valid owner car permission', async () => {
    prisma.car.findUnique.mockResolvedValue({ id: 'car', isActive: true, isPublic: true,
      participant: { id: 'allowed', ...confirmed, publicationConsent: { ...choices, car: false } },
      configurations: [] });
    await expect(service.findCar('car')).rejects.toBeInstanceOf(NotFoundException);
  });
  it('does not accept optional publication permission from a minor or an unverified age, but still permits full withdrawal',async()=>{
    const local:any={
      user:{findUnique:jest.fn().mockResolvedValue({id:'user-1',isActive:true,role:'PARTICIPANT',participantId:'participant-1'})},
      siteSettings:{findUnique:jest.fn().mockResolvedValue({legal:{legalApproved:true,legalVersion:'1.5',
        documents:{photoProfileConsent:{targetId:'legal-document-photoProfileConsent-current',url:'https://example.org/profile.docx'}}}})},
      participant:{findUnique:jest.fn().mockResolvedValue({id:'participant-1',birthDate:null}),update:jest.fn().mockResolvedValue({})},
      auditLog:{create:jest.fn().mockResolvedValue({})},
      $queryRaw:jest.fn().mockResolvedValue([]),$executeRaw:jest.fn().mockResolvedValue(1),
    };
    local.$transaction=jest.fn(async (fn:any)=>fn(local));
    const actor:any={user:{sub:'user-1',role:'PARTICIPANT'}};
    const service=new ParticipantsService(local);
    await expect(service.updatePublicationConsent(actor,{choices:{...emptyPublicationConsent(),identity:true}}))
      .rejects.toThrow('укажите дату рождения');
    local.participant.findUnique.mockResolvedValue({id:'participant-1',birthDate:new Date('2015-03-01')});
    await expect(service.updatePublicationConsent(actor,{choices:{...emptyPublicationConsent(),identity:true}}))
      .rejects.toThrow('законный представитель');
    expect(local.participant.update).not.toHaveBeenCalled();
    const revoked=await service.updatePublicationConsent(actor,{choices:emptyPublicationConsent()});
    expect(revoked).toMatchObject({confirmed:true,participantId:'participant-1',publicProfileEnabled:false});
    expect(local.participant.update).toHaveBeenCalledTimes(1);
    expect(local.participant.update.mock.calls[0][0].data).toMatchObject({isPublic:false,publicationConsent:emptyPublicationConsent()});
  });
  it('uses the single explicit identity choice to reopen a raw-private linked adult and never a legacy unrelated save',async()=>{
    const actor:any={user:{sub:'user-1',role:'PARTICIPANT'}};
    let person:any={id:'participant-1',birthDate:new Date('1990-01-01'),isPublic:false,...confirmed,mergeAsSource:null};
    person.isPublic=false;
    const local:any={
      user:{findUnique:jest.fn().mockResolvedValue({id:'user-1',isActive:true,role:'PARTICIPANT',participantId:person.id})},
      siteSettings:prisma.siteSettings,
      participant:{findUnique:jest.fn().mockImplementation(async()=>person),update:jest.fn().mockImplementation(async({data}:any)=>{person={...person,...data};return person})},
      auditLog:{create:jest.fn().mockResolvedValue({})},
      $queryRaw:jest.fn().mockResolvedValue([]),$executeRaw:jest.fn().mockResolvedValue(1),
    };
    local.$transaction=jest.fn(async(fn:any)=>fn(local));
    const service=new ParticipantsService(local);
    expect(await service.getPublicationConsent(actor)).toMatchObject({participantId:person.id,publicProfileEnabled:false});
    expect(await service.updatePublicationConsent(actor,{choices})).toMatchObject({publicProfileEnabled:false});
    expect(person.isPublic).toBe(false);
    await expect(service.updatePublicationConsent(actor,{choices,identityVisibility:false})).rejects.toThrow('соответствовать');
    await expect(service.updatePublicationConsent(actor,{choices,identityVisibility:true})).rejects.toThrow('редакцию');
    await expect(service.updatePublicationConsent(actor,{choices,identityVisibility:true,expectedVersion:'old'})).rejects.toThrow('изменился');
    const hidden=await service.getPublicationConsent(actor);
    expect(await service.updatePublicationConsent(actor,{choices,identityVisibility:true,expectedVersion:version,expectedPublicProfileEnabled:false,expectedRecordedAt:hidden.recordedAt?.toISOString()??null})).toMatchObject({publicProfileEnabled:true});
    expect(person.isPublic).toBe(true);
    await expect(service.updatePublicationConsent(actor,{choices:{...choices,identity:false},identityVisibility:false,expectedVersion:version,expectedPublicProfileEnabled:false,expectedRecordedAt:hidden.recordedAt?.toISOString()??null})).rejects.toThrow('изменились');
    expect(person.isPublic).toBe(true);
    expect(await service.getPublicationConsent(actor)).toMatchObject({publicProfileEnabled:true});
    expect(await service.updatePublicationConsent(actor,{choices,restrictions:'  Ограничение  '})).toMatchObject({publicProfileEnabled:false,publicationPendingReview:true});
    expect(person.isPublic).toBe(false);
    expect(await service.updatePublicationConsent(actor,{choices})).toMatchObject({publicProfileEnabled:false});
    expect(await service.updatePublicationConsent(actor,{choices,identityVisibility:true,expectedVersion:version})).toMatchObject({publicProfileEnabled:true});
    const denied={...choices,identity:false};
    expect(await service.updatePublicationConsent(actor,{choices:denied,identityVisibility:false})).toMatchObject({publicProfileEnabled:false});
    expect(person.publicationConsent).toEqual(denied);
    expect(person.isPublic).toBe(false);
    // Raw true alone (legacy, stale document or malformed choices) is still denied.
    person={...person,isPublic:true,publicationConsentVersion:'publication-v9@legal-document-photoProfileConsent-elsewhere',publicationConsent:choices};
    expect(await service.getPublicationConsent(actor)).toMatchObject({publicProfileEnabled:false,confirmed:false});
    expect(await service.updatePublicationConsent(actor,{choices})).toMatchObject({publicProfileEnabled:false});
    person={...person,isPublic:true,publicationRestrictions:'legacy restriction'};
    expect(await service.updatePublicationConsent(actor,{choices,restrictions:''})).toMatchObject({publicProfileEnabled:false});
    person={...person,mergeAsSource:{targetId:'merged-target'}};
    await expect(service.updatePublicationConsent(actor,{choices,identityVisibility:true,expectedVersion:version})).rejects.toThrow('не найден');
  });

});
