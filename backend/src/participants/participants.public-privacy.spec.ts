import { jest } from '@jest/globals';
import { NotFoundException } from '@nestjs/common';
import { ParticipantsService } from './participants.service';

const currentConsent = {
  publicationConsentAt: new Date('2026-11-16'),
  publicationConsentVersion: 'publication-v1.5@legal-document-photoProfileConsent-current',
  publicationConsent: {
    identity: true, city: true, team: true, results: true, car: true,
    profilePhoto: true, carPhoto: true, eventPhoto: false, promotionPhoto: false,
  },
};

describe('ParticipantsService public profile privacy', () => {
  const prisma: any = {
    participant: { findUnique: jest.fn() },
    car: { findUnique: jest.fn() },
    siteSettings: { findUnique: jest.fn() },
  };
  let service: ParticipantsService;

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.siteSettings.findUnique.mockResolvedValue({
      legal: { legalApproved: true, legalVersion: '1.5',
        documents: { photoProfileConsent: { targetId: 'legal-document-photoProfileConsent-current', url: 'https://example.org/photo-profile.docx' } } },
    });
    service = new ParticipantsService(prisma);
  });

  it('does not expose private participant profiles', async () => {
    prisma.participant.findUnique.mockResolvedValue({ ...currentConsent,
      id: 'private-participant',
      isPublic: false,
      phone: '+79991234567',
      birthDate: new Date('2000-01-01'),
    });

    await expect(service.findOne('private-participant')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('selects only public participant fields and omits contact and registration data', async () => {
    prisma.participant.findUnique.mockResolvedValue({ ...currentConsent,
      id: 'public-participant',
      isPublic: true,
      lastName: 'Иванов',
      firstName: 'Иван',
      middleName: null,
      team: null,
      city: 'Тюмень',
      photoUrl: null,
      cars: [],
    });

    const profile=await service.findOne('public-participant');

    const query = prisma.participant.findUnique.mock.calls[0][0];
    expect(query.select).not.toHaveProperty('phone');
    expect(query.select).not.toHaveProperty('birthDate');
    expect(query.select.user).toEqual({select:{isActive:true,studioApplications:{where:{state:'ACCEPTED',partnerId:{not:null}},take:1,select:{id:true}}}});
    expect(profile).not.toHaveProperty('user');
    expect(profile.ownedStudios).toEqual([]);
    expect(query.select.cars.select).not.toHaveProperty('registrationNumber');
  });

  it('does not expose a private car or a car owned by a private participant', async () => {
    prisma.car.findUnique
      .mockResolvedValueOnce({
        id: 'private-car',
        isActive: true,
        isPublic: false,
        participant: { isPublic: true },
      })
      .mockResolvedValueOnce({
        id: 'car-of-private-participant',
        isActive: true,
        isPublic: true,
        participant: { isPublic: false },
      });

    await expect(service.findCar('private-car')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      service.findCar('car-of-private-participant'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('only queries participation at published, nondeleted stages', async () => {
    prisma.participant.findUnique.mockResolvedValue({ ...currentConsent, id: 'person', isPublic: true, cars: [], registrations: [] });
    await service.findOne('person');
    const query = prisma.participant.findUnique.mock.calls[0][0];
    expect(query.select.registrations.where).toEqual({
      status: 'ACTIVE', stage: { season:{OR:[{seriesCode:'RU'},{seriesCode:null}]},isDeleted: false, status: { in: ['PUBLISHED', 'COMPLETED'] } },
    });
  });

  it('redacts private and inactive cars in public participation history while preserving achievements', async () => {
    prisma.participant.findUnique.mockResolvedValue({ ...currentConsent,
      id: 'person', isPublic: true, cars: [], registrations: [
        { id: 'private-entry', stageId:'stage',stage: { id: 'stage',seasonId:'season',season:{id:'season',seriesCode:null} },classes:[],results:[], car: { id: 'private-car', brand: 'Private', model: 'Secret', photoUrl: '/secret', isPublic: false, isActive: true } },
        { id: 'inactive-entry', stageId:'stage',stage: { id: 'stage',seasonId:'season',season:{id:'season',seriesCode:null} },classes:[],results:[], car: { id: 'inactive-car', brand: 'Old', model: 'Secret', isPublic: true, isActive: false } },
        { id: 'public-entry', stageId:'stage',stage: { id: 'stage',seasonId:'season',season:{id:'season',seriesCode:null} },classes:[],results:[], car: { id: 'public-car', brand: 'Lada', model: 'Vesta', isPublic: true, isActive: true } },
      ],
    });
    const profile = await service.findOne('person');
    expect(profile.registrations.map((row: any) => row.id)).toEqual(['private-entry', 'inactive-entry', 'public-entry']);
    expect(profile.registrations[0].car).toBeNull();
    expect(profile.registrations[1].car).toBeNull();
    expect(profile.registrations[2].car).toMatchObject({ id: 'public-car', brand: 'Lada', model: 'Vesta' });
  });


  it('resolves a merged historic public URL without disclosing the archived source', async () => {
    prisma.participantMergeRedirect={findUnique:jest.fn().mockResolvedValue({targetId:'canonical'})};
    prisma.participant.findUnique.mockResolvedValue({ ...currentConsent,
      id:'canonical',isPublic:true,firstName:'Иван',lastName:'Иванов',
      mergeAsSource:null,cars:[],registrations:[],
    });
    try {
      const profile=await service.findOne('historical');
      expect(profile.id).toBe('canonical');
      expect(profile).not.toHaveProperty('mergeAsSource');
      const query=prisma.participant.findUnique.mock.calls.at(-1)[0];
      expect(query.where.id).toBe('canonical');
      expect(query.select).not.toHaveProperty('phone');
    } finally { delete prisma.participantMergeRedirect; }
  });
  it('old permanent USD QR resolves to canonical profile even though source identity is hidden',async()=>{
    prisma.participantMergeRedirect={findUnique:jest.fn().mockResolvedValue({targetId:'canonical'})};
    prisma.participant.findUnique.mockImplementation(async({where}:any)=>
      where.usdIdToken?{id:'historical',isPublic:false,mergeAsSource:{targetId:'canonical'}}:
      {id:'canonical',...currentConsent,isPublic:true,mergeAsSource:null,cars:[],registrations:[]});
    try {
      expect((await service.findPublicByUsdId('a'.repeat(48))).id).toBe('canonical');
    } finally { delete prisma.participantMergeRedirect; }
  });

  it('omits the plate and contact details from the public car response', async () => {
    prisma.car.findUnique.mockResolvedValue({
      id: 'public-car',
      isActive: true,
      isPublic: true,
      brand: 'Lada',
      model: 'Vesta',
      registrationCountry: 'RU',
      color: null,
      photoUrl: null,
      participant: {
        ...currentConsent,
        id: 'public-participant',
        isPublic: true,
        lastName: 'Иванов',
        firstName: 'Иван',
        middleName: null,
        team: null,
        city: 'Тюмень',
        photoUrl: null,
      },
      configurations: [],
    });

    await service.findCar('public-car');

    const query = prisma.car.findUnique.mock.calls[0][0];
    expect(query.select).not.toHaveProperty('registrationNumber');
    expect(query.select.participant.select).not.toHaveProperty('phone');
    expect(query.select.participant.select).not.toHaveProperty('birthDate');
    expect(query.select.participant.select).not.toHaveProperty('user');
  });
});
