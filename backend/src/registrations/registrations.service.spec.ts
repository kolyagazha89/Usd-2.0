import { jest } from '@jest/globals';

import { RegistrationsService } from './registrations.service';

describe('RegistrationsService', () => {
  const prisma: any = {
    $transaction: jest.fn(),
    siteSettings: { findUnique: jest.fn() },
    user: { findUnique: jest.fn() },
  };

  let service: RegistrationsService;

  const participantRequest: any = {
    user: {
      id: 'user-1',
      sub: 'user-1',
      role: 'PARTICIPANT',
      participantId: 'participant-1',
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.siteSettings.findUnique.mockResolvedValue({ legal: { legalApproved: true, legalVersion: '1', ipName: 'USD', privacyText: 'policy', consentText: 'consent', termsText: 'terms', documents:{officialProtocolConsent:{targetId:'legal-document-officialProtocolConsent-test1',url:'https://example.org/consent.docx'}} }, contacts: { email: 'legal@example.com' }, footer: {}, registration: { rulesDocument: { published: { id: 'rules-v1', blocks: [{ type: 'paragraph', text: 'Общий регламент USD' }] } } } });
    prisma.user.findUnique.mockResolvedValue({ privacyConsentAt: new Date(), privacyConsentVersion: 'privacy-v1', termsAcceptedAt: new Date(), termsVersion: 'terms-v1', protocolConsentAt: new Date(), protocolConsentVersion: 'protocol-v1@legal-document-officialProtocolConsent-test1', protocolConsentRevokedAt: null });
    service = new RegistrationsService(prisma);
  });

  function setupTransaction(tx: any) {
    prisma.$transaction.mockImplementation(async (callback: any) =>
      callback(tx),
    );
  }

  function baseTx(overrides: any = {}) {
    return {
      $executeRaw: jest.fn(),
      stage: {
        findUnique: jest
          .fn()
          .mockResolvedValueOnce({
            id: 'stage-1',
            isDeleted: false,
            status: 'PUBLISHED',
            registrationOpen: true,
            registrationStartsAt: null,
            registrationEndsAt: null,
            seasonId: 'season-1',
            rulesSnapshot: { revisionId: 'rules-v1' },
            updatedAt: new Date('2026-10-01T00:00:00Z'),
          })
          .mockResolvedValueOnce({
            id: 'stage-1',
            seasonId: 'season-1',
          }),
      },
      season: {
        findUnique: jest.fn().mockResolvedValue({ status: 'ACTIVE' }),
      },
      participant: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 'participant-1' }),
      },
      disqualification: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      car: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'car-1',
          participantId: 'participant-1',
          isActive: true,
        }),
      },
      stageClass: {
        findMany: jest.fn().mockResolvedValue([
          {
            classId: 'class-1',
            class: { directionId: 'direction-1', name: 'SPL 1x2' },
          },
        ]),
      },
      registrationClass: {
        count: jest.fn().mockResolvedValue(0),
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      registrationNumber: {
        findFirst: jest.fn().mockResolvedValue(null),
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        findMany: jest.fn()
          .mockResolvedValueOnce([])
          .mockResolvedValue([{ id: 'number-1', number: 1, isPrimary: true }]),
      },
      participantStageInspection: { findUnique: jest.fn().mockResolvedValue(null) },
      inspection: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      registration: {
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockResolvedValue({ id: 'registration-1' }),
        update: jest.fn().mockResolvedValue({ id: 'registration-1' ,stageId:'stage-1',participantId:'participant-1',classes:[],numbers:[],results:[] }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'registration-1' ,stageId:'stage-1',participantId:'participant-1',classes:[],numbers:[],results:[] }),
      },
      carConfigurationVersion: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'configuration-version-1',
          configurationId: 'configuration-1',
          version: 3,
          vibrationIsolation: 'STP',
          additionalDescription: 'Test',
          configuration: {
            id: 'configuration-1',
            name: 'Основная',
          },
          headUnits: [],
          audioComponents: [],
          amplifiers: [],
          batteries: [],
          generators: [],
        }),
      },
      ...overrides,
    };
  }

  const requestBody = {
    stageId: 'stage-1',
    participantId: 'participant-1',
    carId: 'car-1',
    classIds: ['class-1'],
    configurationVersionId: 'configuration-version-1',
    rulesAccepted: true,
  };

  // On-site intake uses a distinct staff-authorized channel. Closing public
  // registration before competition day must not shut the entrance desk.
  function onlineClosedStageTx(overrides: Record<string, unknown> = {}) {
    const tx = baseTx();
    tx.stage.findUnique = jest.fn()
      .mockResolvedValueOnce({
        id: 'stage-1', isDeleted: false, status: 'PUBLISHED',
        registrationOpen: false,
        registrationStartsAt: new Date('2026-01-01T00:00:00.000Z'),
        registrationEndsAt: new Date('2026-01-02T00:00:00.000Z'),
        seasonId: 'season-1', rulesSnapshot: { revisionId: 'rules-v1' },
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
        ...overrides,
      })
      .mockResolvedValueOnce({ id: 'stage-1', seasonId: 'season-1' });
    return tx;
  }

  const staffRegistrationRequest: any = { user: { sub: 'staff-1', role: 'ADMIN' } };
  const onSiteRegistrationBody = {
    ...requestBody, source: 'ON_SITE' as const,
    privacyConsent: true, termsAccepted: true, protocolConsent: true,
  };

  it('registers an entrant at the gate after online registration is closed and its deadline passed', async () => {
    const tx = onlineClosedStageTx();
    setupTransaction(tx);
    await expect(service.create(staffRegistrationRequest, onSiteRegistrationBody))
      .resolves.toMatchObject({id:'registration-1',classes:[],numbers:[],results:[]});
    expect(tx.registration.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ stageId: 'stage-1', source: 'ON_SITE', status: 'ACTIVE' }),
    }));
  });

  it('keeps public pre-registration closed when a stage is closed', async () => {
    const tx = onlineClosedStageTx();
    setupTransaction(tx);
    await expect(service.create(participantRequest, requestBody))
      .rejects.toThrow('Регистрация на этот этап закрыта');
    expect(tx.registration.create).not.toHaveBeenCalled();
  });

  it('does not let an admin pre-register through the staff API after public closure', async () => {
    const tx = onlineClosedStageTx();
    setupTransaction(tx);
    await expect(service.create(staffRegistrationRequest, {
      ...onSiteRegistrationBody, source: 'PRE_REGISTRATION',
    })).rejects.toThrow('Регистрация на этот этап закрыта');
    expect(tx.registration.create).not.toHaveBeenCalled();
  });

  it('keeps public registration deadlines enforced while the online switch is open', async () => {
    const tx = onlineClosedStageTx({ registrationOpen: true });
    setupTransaction(tx);
    await expect(service.create(participantRequest, requestBody))
      .rejects.toThrow('Срок регистрации на этот этап завершён');
    expect(tx.registration.create).not.toHaveBeenCalled();
  });

  it('never accepts a self-declared ON_SITE source from a participant', async () => {
    const tx = onlineClosedStageTx();
    setupTransaction(tx);
    await expect(service.create(participantRequest, onSiteRegistrationBody))
      .rejects.toThrow(/Только сотрудник|Участник может создавать только предрегистрацию/);
    expect(tx.registration.create).not.toHaveBeenCalled();
  });

  it('requires a real registrations.create grant before custom-role staff bypass public closure', async () => {
    const tx = onlineClosedStageTx();
    setupTransaction(tx);
    prisma.user.findUnique.mockResolvedValueOnce({
      isActive: true, emailVerifiedAt: new Date(), sportAuthorityMode:'LEGACY_RU',customRoleId: 'viewer-role',
    });
    prisma.role = { findUnique: jest.fn().mockResolvedValue({ permissions: { registrations: { read: true } } }) };
    await expect(service.create({
      user: { sub: 'viewer-1', role: 'PARTICIPANT', customRoleId: 'viewer-role' },
    } as any, onSiteRegistrationBody)).rejects.toThrow('Недостаточно прав на регистрацию на месте');
    expect(tx.registration.create).not.toHaveBeenCalled();
  });

  it('allows a verified judge with registrations.create to register after online closure', async () => {
    const tx = onlineClosedStageTx();
    setupTransaction(tx);
    prisma.user.findUnique.mockResolvedValueOnce({
      isActive: true, emailVerifiedAt: new Date(), sportAuthorityMode:'LEGACY_RU',customRoleId: 'gate-role',
    });
    prisma.role = { findUnique: jest.fn().mockResolvedValue({ permissions: { registrations: { create: true } } }) };
    await expect(service.create({
      user: { sub: 'judge-1', role: 'PARTICIPANT', customRoleId: 'gate-role' },
    } as any, onSiteRegistrationBody)).resolves.toMatchObject({id:'registration-1',classes:[],numbers:[],results:[]});
    expect(tx.registration.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ source: 'ON_SITE' }),
    }));
  });

  it('still rejects on-site registration for completed stages even when staff are authorized', async () => {
    const tx = onlineClosedStageTx({ status: 'COMPLETED' });
    setupTransaction(tx);
    await expect(service.create(staffRegistrationRequest, onSiteRegistrationBody))
      .rejects.toThrow('Регистрация доступна только на опубликованный этап');
    expect(tx.registration.create).not.toHaveBeenCalled();
  });

  it('requires an explicit configuration version', async () => {
    await expect(
      service.create(participantRequest, {
        ...requestBody,
        configurationVersionId: '',
      }),
    ).rejects.toThrow(
      'Для регистрации необходимо выбрать версию конфигурации автомобиля',
    );

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects a configuration version belonging to another car', async () => {
    const tx = baseTx({
      carConfigurationVersion: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    });
    setupTransaction(tx);

    await expect(
      service.create(participantRequest, requestBody),
    ).rejects.toThrow(
      'Выбранная версия конфигурации не принадлежит этому автомобилю',
    );
  });

  it('rejects participant registration when no general regulation is currently published', async () => {
    prisma.siteSettings.findUnique.mockResolvedValueOnce({ legal: { legalApproved: true, legalVersion: '1', ipName: 'USD', privacyText: 'policy', consentText: 'consent', termsText: 'terms', documents:{officialProtocolConsent:{targetId:'legal-document-officialProtocolConsent-test1',url:'https://example.org/consent.docx'}} }, contacts: { email: 'legal@example.com' }, footer: {}, registration: { rulesDocument: { published: null } } });

    await expect(service.create(participantRequest, requestBody)).rejects.toThrow('действующий общий регламент соревнований');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    { className: 'Limited 2.0', directionName: 'SPL', audioComponents: [], message: 'Для направлений SPL, BassRace и Hurrican необходимо добавить сабвуфер' },
    { className: 'BassRace 129.9', directionName: 'BassRace', audioComponents: [], message: 'Для направлений SPL, BassRace и Hurrican необходимо добавить сабвуфер' },
    { className: 'Storm Wall', directionName: 'Hurrican', audioComponents: [], message: 'Для направлений SPL, BassRace и Hurrican необходимо добавить сабвуфер' },
    { className: 'SPL BassRace', directionName: 'SPL', audioComponents: [], message: 'Для направлений SPL, BassRace и Hurrican необходимо добавить сабвуфер' },
    { className: 'Storm Wall', directionName: 'Storm Wall', audioComponents: [], message: 'Для направлений SPL, BassRace и Hurrican необходимо добавить сабвуфер' },
    { className: 'BFSPL', directionName: 'BFSPL', audioComponents: [], message: 'Для участия в BFSPL необходимо заполнить фронтальную акустику' },
    { className: 'BFSPL Gate 1-6', directionName: 'SPL', audioComponents: [], message: 'Для участия в BFSPL необходимо заполнить фронтальную акустику' },
    { className: 'BDW', directionName: 'BDWSPL', audioComponents: [], message: 'Для участия в BDW необходимо заполнить тыловую акустику' },
    { className: 'BDW SPL', directionName: 'SPL', audioComponents: [], message: 'Для участия в BDW необходимо заполнить тыловую акустику' },
  ])('rejects $className when the required equipment is missing', async ({ className, directionName, audioComponents, message }) => {
    const tx = baseTx({
      stageClass: {
        findMany: jest.fn().mockResolvedValue([{
          classId: 'class-1',
          class: { directionId: 'direction-1', name: className, code: className, direction: { name: directionName } },
        }]),
      },
      carConfigurationVersion: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'configuration-version-1',
          configurationId: 'configuration-1',
          version: 3,
          vibrationIsolation: 'STP',
          additionalDescription: 'Test',
          configuration: { id: 'configuration-1', name: 'Основная' },
          headUnits: [],
          audioComponents,
          amplifiers: [],
          batteries: [],
          generators: [],
        }),
      },
    });
    setupTransaction(tx);

    await expect(service.create(participantRequest, requestBody)).rejects.toThrow(message);
    expect(tx.registration.create).not.toHaveBeenCalled();
  });

  const validSub = { brand: 'Deaf Bonce', model: 'DB-3012R', direction: 'SUB', type: 'SUBWOOFER', quantity: 1 };
  const validFront = { brand: 'Deaf Bonce', model: 'AP-M61SE', direction: 'FRONT', type: 'MIDBASS', quantity: 2 };
  const validRear = { brand: 'Deaf Bonce', model: 'AP-M61SE', direction: 'REAR', type: 'MIDBASS', quantity: 2 };

  const equipmentTransaction = (className: string, directionName: string, audioComponents: any[]) =>
    baseTx({
      stageClass: {
        findMany: jest.fn().mockResolvedValue([{
          classId: 'class-1',
          class: { directionId: 'direction-1', name: className, code: className, direction: { name: directionName } },
        }]),
      },
      carConfigurationVersion: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'configuration-version-1',
          configurationId: 'configuration-1',
          version: 3,
          vibrationIsolation: 'STP',
          additionalDescription: 'Test',
          configuration: { id: 'configuration-1', name: 'Основная' },
          headUnits: [],
          audioComponents,
          amplifiers: [],
          batteries: [],
          generators: [],
        }),
      },
    });

  it.each([
    { caseName: 'нулевое количество сабвуферов', className: 'Limited 2.0', directionName: 'SPL', audioComponents: [{ ...validSub, quantity: 0 }], message: 'сабвуфер' },
    { caseName: 'отрицательное количество сабвуферов', className: 'BassRace 129.9', directionName: 'BassRace', audioComponents: [{ ...validSub, quantity: -1 }], message: 'сабвуфер' },
    { caseName: 'дробное количество сабвуферов', className: 'Limited 2.0', directionName: 'SPL', audioComponents: [{ ...validSub, quantity: 0.5 }], message: 'сабвуфер' },
    { caseName: 'пустая модель сабвуфера', className: 'Storm Wall', directionName: 'Storm Wall', audioComponents: [{ ...validSub, model: '  ' }], message: 'сабвуфер' },
    { caseName: 'пустой бренд фронта', className: 'Gate 1-6', directionName: 'BFSPL', audioComponents: [{ ...validFront, brand: '' }], message: 'фронтальную акустику' },
    { caseName: 'нулевое количество тыла', className: 'BDW', directionName: 'BDWSPL', audioComponents: [{ ...validRear, quantity: 0 }], message: 'тыловую акустику' },
    { caseName: 'чужое направление', className: 'BDW', directionName: 'BDWSPL', audioComponents: [validFront], message: 'тыловую акустику' },
  ])('rejects $caseName instead of allowing an empty equipment registration', async ({ className, directionName, audioComponents, message }) => {
    const tx = equipmentTransaction(className, directionName, audioComponents);
    setupTransaction(tx);
    await expect(service.create(participantRequest, requestBody)).rejects.toThrow(message);
    expect(tx.registration.create).not.toHaveBeenCalled();
  });

  it.each([
    { className: 'Limited 2.0', directionName: 'SPL', component: validSub },
    { className: 'Gate 1-6', directionName: 'BFSPL', component: validFront },
    { className: 'BFSPL Gate 1-6', directionName: 'SPL', component: validFront },
    { className: 'BDW', directionName: 'BDWSPL', component: validRear },
    { className: 'BDW SPL', directionName: 'SPL', component: validRear },
  ])('accepts valid positive-quantity equipment for $className', async ({ className, directionName, component }) => {
    const tx = equipmentTransaction(className, directionName, [component]);
    setupTransaction(tx);
    await expect(service.create(participantRequest, requestBody)).resolves.toMatchObject({id:'registration-1',classes:[],numbers:[],results:[]});
  });

  it.each([{code:'BFSPL-1',part:validFront,requirement:'фронтальную акустику'},
    {code:'BDW-1',part:validRear,requirement:'тыловую акустику'}])(
    'admits $code when equipment matches its imported code, not the SPL parent', async ({code,part,requirement}) => {
      for (const [component, ready] of [[part,true],[validSub,false]] as const) {
        const tx=equipmentTransaction('Gate 1–6','SPL',[component]);
        tx.stageClass.findMany.mockImplementation(async ({select})=>[{
          classId:'class-1',class:{name:'Gate 1–6',directionId:'direction-1',direction:{name:'SPL'},
            ...(select.class.select.code?{code}:{})},
        }]);
        setupTransaction(tx);
        const attempt=service.create(staffRegistrationRequest,onSiteRegistrationBody);
        if(ready) await expect(attempt).resolves.toMatchObject({id:'registration-1',classes:[],numbers:[],results:[]});
        else {
          await expect(attempt).rejects.toThrow(requirement);
          expect(tx.registration.create).not.toHaveBeenCalled();
        }
      }
    },
  );

  it('creates a registration with an immutable configuration snapshot', async () => {
    const tx = baseTx();
    setupTransaction(tx);

    await expect(
      service.create(participantRequest, requestBody),
    ).resolves.toMatchObject({id:'registration-1',classes:[],numbers:[],results:[]});

    expect(tx.registration.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          stageId: 'stage-1',
          participantId: 'participant-1',
          carId: 'car-1',
          configurationVersionId: 'configuration-version-1',
          participantNumber: 1,
          configurationSnapshot: expect.objectContaining({
            configurationId: 'configuration-1',
            configurationName: 'Основная',
            version: 3,
          }),
        }),
      }),
    );
  });

  it('rejects a second active registration of the same car on the stage', async () => {
    const tx = baseTx({
      registration: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'existing',
          status: 'ACTIVE',
        }),
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn(),
      },
    });
    setupTransaction(tx);

    await expect(
      service.create(participantRequest, requestBody),
    ).rejects.toThrow(
      'Этот автомобиль уже зарегистрирован на этапе',
    );

    expect(tx.registration.create).not.toHaveBeenCalled();
  });

  it('allows the same participant to register a different car on the same stage', async () => {
    const tx = baseTx({
      car: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'car-2',
          participantId: 'participant-1',
          isActive: true,
        }),
      },
      registration: {
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockResolvedValue({ id: 'registration-car-2' }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'registration-car-2' ,stageId:'stage-1',participantId:'participant-1',classes:[],numbers:[],results:[] }),
      },
    });
    setupTransaction(tx);

    await expect(
      service.create(participantRequest, {
        ...requestBody,
        carId: 'car-2',
      }),
    ).resolves.toMatchObject({id:'registration-car-2',classes:[],numbers:[],results:[]});

    expect(tx.registration.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ stageId_carId: { stageId: 'stage-1', carId: 'car-2' },AND:expect.any(Array) }),
    }));
    expect(tx.registration.create).toHaveBeenCalled();
  });

  it('releases cancelled sticker numbers and assigns the next available number on re-registration', async () => {
    const tx = baseTx({
      registration: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'registration-old',
          status: 'CANCELLED',
          participantNumber: 7,
        }),
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn().mockResolvedValue({ id: 'registration-old' ,stageId:'stage-1',participantId:'participant-1',classes:[],numbers:[],results:[] }),
        create: jest.fn(),
        findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'registration-old' ,stageId:'stage-1',participantId:'participant-1',classes:[],numbers:[],results:[] }),
      },
      registrationNumber: {
        findFirst: jest.fn(),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
        findMany: jest.fn()
          .mockResolvedValueOnce([{ number: 1 }, { number: 2 }])
          .mockResolvedValueOnce([{ id: 'number-3', number: 3, isPrimary: true }]),
      },
      registrationClass: {
        count: jest.fn().mockResolvedValue(0),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      inspection: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    });
    setupTransaction(tx);

    await expect(service.create(participantRequest, requestBody)).resolves.toMatchObject({id:'registration-old',classes:[],numbers:[],results:[]});
    expect(tx.registration.update).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'registration-old',AND:expect.any(Array) }),
      data: expect.objectContaining({ status: 'ACTIVE', participantNumber: 3 }),
    }));
    expect(tx.registration.create).not.toHaveBeenCalled();
    expect(tx.registrationNumber.deleteMany).toHaveBeenCalledWith({ where: { registrationId: 'registration-old' } });
    expect(tx.registrationNumber.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ number: 3, isPrimary: true, registrationId: 'registration-old' })],
    });
    expect(tx.registrationClass.deleteMany).toHaveBeenCalledWith({ where: { registrationId: 'registration-old' } });
  });

  it('accepts six classes across two primary directions and four BassRace extra numbers', async () => {
    const bassRaceClasses = [
      { classId: 'br-129', name: 'BassRace 129.9' },
      { classId: 'br-139', name: 'BassRace 139.9' },
      { classId: 'br-149', name: 'BassRace 149.9' },
      { classId: 'br-159', name: 'BassRace 159.9' },
    ];
    const tx = baseTx({
      stageClass: {
        findMany: jest.fn().mockResolvedValue([
          { classId: 'spl-1', participantLimit: null, class: { directionId: 'spl', name: 'SPL 1x2', direction: { name: 'SPL' } } },
          { classId: 'bfspl-1', participantLimit: null, class: { directionId: 'bfspl', name: 'Wicket 6-10', direction: { name: 'BFSPL' } } },
          ...bassRaceClasses.map(({ classId, name }) => ({
            classId,
            participantLimit: null,
            class: { directionId: 'br', name, direction: { name: 'BassRace' } },
          })),
        ]),
      },
      carConfigurationVersion: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'configuration-version-1',
          configurationId: 'configuration-1',
          version: 3,
          vibrationIsolation: 'STP',
          additionalDescription: 'Test',
          configuration: { id: 'configuration-1', name: 'Основная' },
          headUnits: [],
          audioComponents: [
            { id: 'sub-1', brand: 'Test', model: 'Subwoofer', direction: 'SUB', type: 'SUBWOOFER', quantity: 1 },
            { id: 'front-1', brand: 'Test', model: 'Speaker', direction: 'FRONT', type: 'SPEAKER', quantity: 1 },
          ],
          amplifiers: [],
          batteries: [],
          generators: [],
        }),
      },
      registrationNumber: {
        findFirst: jest.fn(),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        createMany: jest.fn().mockResolvedValue({ count: 4 }),
        findMany: jest.fn()
          .mockResolvedValueOnce(Array.from({ length: 10 }, (_, index) => ({ number: index + 1 })))
          .mockResolvedValue(bassRaceClasses.map((_, index) => ({
            id: `number-${11 + index}`,
            number: 11 + index,
            isPrimary: index === 0,
          }))),
      },
    });
    setupTransaction(tx);

    await service.create(participantRequest, {
      ...requestBody,
      classIds: ['spl-1', 'bfspl-1', ...bassRaceClasses.map(({ classId }) => classId)],
    });

    expect(tx.registrationNumber.createMany).toHaveBeenCalledWith({
      data: bassRaceClasses.map((_, index) =>
        expect.objectContaining({
          number: 11 + index,
          isPrimary: index === 0,
          registrationId: 'registration-1',
        }),
      ),
    });
    expect(tx.registrationClass.createMany).toHaveBeenCalledWith({
      data: [
        { registrationId: 'registration-1', classId: 'spl-1', numberId: 'number-11' },
        { registrationId: 'registration-1', classId: 'bfspl-1', numberId: 'number-11' },
        ...bassRaceClasses.map(({ classId }, index) => ({
          registrationId: 'registration-1',
          classId,
          numberId: `number-${11 + index}`,
        })),
      ],
    });
  });

  it('assigns 5 primary classes and all 4 BassRace entries to five distinct numbers',async()=>{
    const regular=Array.from({length:5},(_,i)=>({
      classId:'normal-'+i,participantLimit:null,
      class:{directionId:'normal-direction-'+i,name:'Direction '+i,
        direction:{name:'Direction '+i}},
    }));
    const bass=Array.from({length:4},(_,i)=>({
      classId:'bass-'+i,participantLimit:null,
      class:{directionId:'bassrace',name:i===0?'SPL BassRace 129.9':'BassRace '+i,
        direction:{name:i===0?'SPL':'BassRace'}},
    }));
    const entries=[...regular,...bass];
    const tx=baseTx({
      stageClass:{findMany:jest.fn().mockResolvedValue(entries)},
      carConfigurationVersion:{findFirst:jest.fn().mockResolvedValue({
        id:'configuration-version-1',configurationId:'configuration-1',version:3,
        vibrationIsolation:'STP',additionalDescription:'Test',
        configuration:{id:'configuration-1',name:'Main'},
        headUnits:[],audioComponents:[
          {id:'sub-1',brand:'Test',model:'Sub',direction:'SUB',type:'SUBWOOFER',quantity:1},
        ],
        amplifiers:[],batteries:[],generators:[],
      })},
      registrationNumber:{
        findFirst:jest.fn(),
        deleteMany:jest.fn().mockResolvedValue({count:0}),
        createMany:jest.fn().mockResolvedValue({count:5}),
        findMany:jest.fn()
          .mockResolvedValueOnce(Array.from({length:10},(_,i)=>({number:i+1})))
          .mockResolvedValue(Array.from({length:5},(_,i)=>({
            id:'number-'+(11+i),number:11+i,isPrimary:i===0,
          }))),
      },
    });
    setupTransaction(tx);
    await service.create(participantRequest,{
      ...requestBody,classIds:entries.map(x=>x.classId),
    });
    expect(tx.registrationNumber.createMany).toHaveBeenCalledWith({
      data:Array.from({length:5},(_,i)=>expect.objectContaining({
        number:11+i,isPrimary:i===0,registrationId:'registration-1',
      })),
    });
    const write=(tx.registrationClass.createMany as jest.Mock).mock.calls[0][0] as {
      data:Array<{classId:string;numberId:string;registrationId:string}>
    };
    expect(write.data).toHaveLength(9);
    expect(write.data.filter(x=>x.classId.startsWith('normal-'))).toEqual(
      regular.map(x=>({classId:x.classId,numberId:'number-11',registrationId:'registration-1'})),
    );
    expect(write.data.filter(x=>x.classId.startsWith('bass-')).map(x=>x.numberId))
      .toEqual(['number-12','number-13','number-14','number-15']);
  });

  it('rejects two classes from the same direction', async () => {
    const tx = baseTx({
      stageClass: {
        findMany: jest.fn().mockResolvedValue([
          {
            classId: 'class-1',
            class: { directionId: 'direction-1', name: 'SPL 1x2' },
          },
          {
            classId: 'class-2',
            class: { directionId: 'direction-1', name: 'SPL 1x2' },
          },
        ]),
      },
    });
    setupTransaction(tx);

    await expect(
      service.create(participantRequest, {
        ...requestBody,
        classIds: ['class-1', 'class-2'],
      }),
    ).rejects.toThrow(
      'В одной регистрации нельзя выбрать несколько классов одного направления',
    );
  });

  it('rejects only >100 classes before acquiring any DB transaction', async () => {
    await expect(service.create(participantRequest, {
      ...requestBody, classIds: Array.from({length:101},(_,index)=>'br-'+index),
    })).rejects.toThrow('технический лимит');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('does not let a client submit an old internal gate draft as a complete configuration', async () => {
    const tx = baseTx({
      carConfigurationVersion: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'old-gate-version', version: 1, configurationId: 'old-gate-config',
          additionalDescription: 'USD_ON_SITE_DRAFT_PENDING',
          configuration: { id: 'old-gate-config', name: 'На въезде' },
          headUnits: [], audioComponents: [], amplifiers: [], batteries: [], generators: [],
        }),
      },
    });
    setupTransaction(tx);
    await expect(service.create(
      { user: { sub: 'staff-1', role: 'ADMIN', customRoleId: null } } as any,
      { ...requestBody, configurationVersionId: 'old-gate-version', source: 'ON_SITE',
        privacyConsent: true, termsAccepted: true, protocolConsent: true },
    )).rejects.toThrow('Служебный черновик конфигурации нельзя использовать');
    expect(tx.registration.create).not.toHaveBeenCalled();
  });

  function selectedPartiallyReadyVersion() {
    const tx = baseTx({carConfiguration: { create: jest.fn() }});
    tx.stageClass.findMany.mockImplementation(async ({select})=>[
      { classId: 'class-1', participantLimit: null, class: { directionId: 'sub', name: 'SPL 1x2', direction: { name: 'SPL' } } },
      { classId: 'class-2', participantLimit: null, class: { directionId: 'front', name: 'Gate 1–6', direction: { name: 'SPL' },
        ...(select.class.select.code?{code:'BFSPL-1'}:{}) } },
    ]);
    tx.carConfigurationVersion.findFirst.mockResolvedValue({
      id: 'configuration-version-1', configurationId: 'configuration-1', version: 3,
      configuration: { name: 'Основная', isActive: true }, additionalDescription: 'Описание',
      audioComponents: [{ direction: 'SUB', type: 'SUBWOOFER', brand: 'USD QA', model: 'Demo', quantity: 1 }],
      headUnits: [], amplifiers: [], batteries: [], generators: [],
    });
    setupTransaction(tx);
    return tx;
  }

  it('stores the chosen version and explicitly deferred equipment only for the missing class, without creating a garage draft', async () => {
    const tx = selectedPartiallyReadyVersion();
    const body = { ...onSiteRegistrationBody, classIds: ['class-1','class-2'], deferredEquipmentClassIds: ['class-2'] };
    await expect(service.create(staffRegistrationRequest, body)).resolves.toMatchObject({id:'registration-1',classes:[],numbers:[],results:[]});
    expect(tx.carConfiguration.create).not.toHaveBeenCalled();
    expect(tx.registration.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      configurationVersionId: 'configuration-version-1',
      configurationSnapshot: expect.objectContaining({
        configurationPending: true, deferredEquipmentClassIds: ['class-2'],
        configurationId: 'configuration-1', audioComponents: expect.arrayContaining([expect.objectContaining({ direction: 'SUB' })]),
      }),
    }) }));
    expect(tx.registrationClass.createMany).toHaveBeenCalledWith({ data: expect.arrayContaining([
      expect.objectContaining({classId: 'class-1'}), expect.objectContaining({classId: 'class-2'}),
    ]) });
  });

  it.each([
    {provided: undefined, reason: 'заполнить фронтальную акустику'},
    {provided: ['class-1','class-2'], reason: 'Изменился состав незаполненного оборудования'},
    {provided: ['class-other'], reason: 'отметить только выбранные классы'},
    {provided: ['class-2','class-2'], reason: 'отметить только выбранные классы'},
  ])('does not silently defer stale, unrelated, duplicate or unconfirmed classes ($reason)', async ({provided,reason}) => {
    const tx = selectedPartiallyReadyVersion();
    const body = { ...onSiteRegistrationBody, classIds: ['class-1','class-2'], deferredEquipmentClassIds: provided };
    await expect(service.create(staffRegistrationRequest, body)).rejects.toThrow(reason);
    expect(tx.registration.create).not.toHaveBeenCalled();
    expect(tx.carConfiguration.create).not.toHaveBeenCalled();
  });

  it('does not permit the deferred list in online preregistration or without a selected version', async () => {
    const tx = selectedPartiallyReadyVersion();
    const online = { ...requestBody, classIds: ['class-2'], deferredEquipmentClassIds: ['class-2'] };
    await expect(service.create(participantRequest,online)).rejects.toThrow('Отложенное заполнение доступно только');
    await expect(service.create(staffRegistrationRequest,{...online,...onSiteRegistrationBody,configurationVersionId:undefined})).rejects.toThrow('Отложенное заполнение доступно только');
    expect(tx.registration.create).not.toHaveBeenCalled();
  });

  it('creates an explicitly pending hardware snapshot for staff ON_SITE without a configuration', async () => {
    const tx = baseTx({
      carConfiguration: {
        create: jest.fn().mockResolvedValue({ versions: [{ id: 'draft-version-1' }] }),
      },
      carConfigurationVersion: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'draft-version-1',
          configurationId: 'configuration-draft',
          version: 1,
          vibrationIsolation: null,
          additionalDescription: 'USD_ON_SITE_DRAFT_PENDING',
          configuration: { id: 'configuration-draft', name: 'Запись на месте' },
          headUnits: [], audioComponents: [], amplifiers: [], batteries: [], generators: [],
        }),
      },
    });
    setupTransaction(tx);
    const registration = await service.create(
      { user: { sub: 'staff-1', role: 'ADMIN', customRoleId: null } } as any,
      {
        ...requestBody,
        configurationVersionId: undefined,
        source: 'ON_SITE',
        privacyConsent: true, termsAccepted: true, protocolConsent: true,
      },
    );
    expect(registration).toMatchObject({id:'registration-1',classes:[],numbers:[],results:[]});
    expect(tx.carConfiguration.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        carId: 'car-1',
        versions: { create: { version: 1, additionalDescription: 'USD_ON_SITE_DRAFT_PENDING' } },
      }),
    }));
    expect(tx.carConfigurationVersion.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'draft-version-1' }),
    }));
    expect(tx.registration.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        source: 'ON_SITE', configurationVersionId: 'draft-version-1',
        configurationSnapshot: expect.objectContaining({
          configurationPending: true,
          audioComponents: [],
        }),
      }),
    }));
  });

  it('creates a new non-public profile, car and audit atomically for the on-site operator', async () => {
    const tx: any = {
      $executeRaw: jest.fn(),
      participant: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'new-person' }),
      },
      car: {
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockResolvedValue({ id: 'new-car' }),
      },
      auditLog: { create: jest.fn().mockResolvedValue({ id: 'log-1' }) },
    };
    setupTransaction(tx);
    const result = await service.createOnSiteProfile(
      { user: { sub: 'operator', role: 'ADMIN' } } as any,
      {
        lastName: 'Иванов', firstName: 'Иван', middleName: '',
        brand: 'ВАЗ', model: '2107', registrationCountry: 'RU',
        registrationNumber: 'A001YP01', privacyConsent: true, termsAccepted: true, protocolConsent: true,
      },
    );
    expect(result).toEqual({ participantId: 'new-person', carId: 'new-car' });
    expect(tx.car.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        participantId: 'new-person', registrationNumber: 'А001УР01', isPublic: false,
      }),
    }));
    expect(tx.auditLog.create).toHaveBeenCalled();
  });

  it('rejects unconsented gate intake without creating any records', async () => {
    await expect(service.createOnSiteProfile(
      { user: { sub: 'operator', role: 'ADMIN' } } as any,
      {
        lastName: 'Иванов', firstName: 'Иван', brand: 'ВАЗ', model: '2107',
        registrationCountry: 'RU', registrationNumber: 'А001УР01',
        privacyConsent: false, termsAccepted: true,
      },
    )).rejects.toThrow('необходимо согласие участника');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects a duplicate historical name without creating a second profile', async () => {
    const tx: any = {
      $executeRaw: jest.fn(),
      participant: {
        findFirst: jest.fn().mockResolvedValue({ id: 'historical-person' }),
        create: jest.fn(),
      },
    };
    setupTransaction(tx);
    await expect(service.createOnSiteProfile(
      { user: { sub: 'operator', role: 'ADMIN' } } as any,
      {
        lastName: 'Иванов', firstName: 'Иван', brand: 'ВАЗ', model: '2107',
        registrationCountry: 'RU', registrationNumber: 'А001УР01',
        privacyConsent: true, termsAccepted: true, protocolConsent: true,
      },
    )).rejects.toThrow('Профиль с таким ФИО уже существует');
    expect(tx.participant.create).not.toHaveBeenCalled();
  });

  it('refuses a non-staff profile creation even if a request reaches the service', async () => {
    await expect(service.createOnSiteProfile(
      { user: { sub: 'participant', role: 'PARTICIPANT' } } as any,
      {
        lastName: 'Иванов', firstName: 'Иван', brand: 'ВАЗ', model: '2107',
        registrationCountry: 'RU', registrationNumber: 'А001УР01',
        privacyConsent: true, termsAccepted: true, protocolConsent: true,
      },
    )).rejects.toThrow('Только сотрудник');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  const confirmedConfigId = '00000000-0000-4000-8000-000000000224';
  const onSiteAdmin: any = { user: { sub: 'operator-1', role: 'ADMIN' } };
  const pendingRegistration = {
    id: 'registration-1', participantId: 'participant-1', carId: 'car-1',
    configurationVersionId: 'pending-version', source: 'ON_SITE', status: 'ACTIVE',
    configurationSnapshot: { configurationPending: true },
    stage: { isDeleted: false, status: 'PUBLISHED' },
    classes: [{ class: { name: 'Limited 2.0', code: 'limited', direction: { name: 'SPL' } } }],
    results: [],
  };

  function confirmTx(overrides: any = {}) {
    return {
      $executeRaw: jest.fn(),
      registration: {
        findUnique: jest.fn().mockResolvedValue(pendingRegistration),
        update: jest.fn().mockResolvedValue({ id: 'registration-1' ,stageId:'stage-1',participantId:'participant-1',classes:[],numbers:[],results:[] }),
      },
      carConfigurationVersion: {
        findFirst: jest.fn().mockResolvedValue({
          id: confirmedConfigId, configurationId: 'config-1',
          version: 2, additionalDescription: 'Установленная система',
          vibrationIsolation: null,
          configuration: { id: 'config-1', name: 'Текущая' },
          headUnits: [], amplifiers: [], generators: [], batteries: [],
          audioComponents: [{ direction: 'SUB', type: 'SUBWOOFER', brand: 'USD', model: 'Sub', quantity: 1 }],
        }),
      },
      auditLog: { create: jest.fn().mockResolvedValue({ id: 'log-1' }) },
      ...overrides,
    };
  }

  it('confirms a real hardware snapshot before results without changing stage, class or number', async () => {
    const tx = confirmTx();
    setupTransaction(tx);
    const result = await service.confirmOnSiteConfiguration(onSiteAdmin, 'registration-1', confirmedConfigId);
    expect(result).toEqual({
      id: 'registration-1', configurationVersionId: confirmedConfigId, configurationPending: false,
    });
    expect(tx.carConfigurationVersion.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: confirmedConfigId, configuration: { carId: 'car-1', isActive: true } },
    }));
    expect(tx.registration.update).toHaveBeenCalledWith({
      where: expect.objectContaining({ id: 'registration-1',AND:expect.any(Array) }),
      data: expect.objectContaining({
        configurationSnapshot: expect.objectContaining({
          configurationPending: true,
          postStageCompletion: expect.objectContaining({
            versionId: confirmedConfigId, documentedByUserId: 'operator-1',
            audioComponents: [expect.objectContaining({ type: 'SUBWOOFER' })],
          }),
        }),
      }),
    });
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'ON_SITE_CONFIGURATION_CONFIRMED', entityId: 'registration-1' }),
    }));
  });

  it('allows post-stage completion after judging and preserves the event-day snapshot', async () => {
    const originalSnapshot = { configurationPending: true, additionalDescription: 'USD_ON_SITE_DRAFT_PENDING', audioComponents: [] };
    const tx = confirmTx({
      registration: {
        findUnique: jest.fn().mockResolvedValue({
          ...pendingRegistration, stage: { status: 'COMPLETED', isDeleted: false },
          configurationSnapshot: originalSnapshot, results: [{ id: 'result-1' }],
        }),
        update: jest.fn(),
      },
    });
    setupTransaction(tx);
    await expect(service.confirmOnSiteConfiguration(onSiteAdmin, 'registration-1', confirmedConfigId))
      .resolves.toMatchObject({ configurationPending: false });
    const written = tx.registration.update.mock.calls[0][0].data;
    expect(written).not.toHaveProperty('configurationVersionId');
    expect(written.configurationSnapshot).toMatchObject({
      ...originalSnapshot, postStageCompletion: { versionId: confirmedConfigId },
    });
    expect(originalSnapshot).not.toHaveProperty('postStageCompletion');
  });

  it('rejects a second confirmation and a version from another car', async () => {
    const tx = confirmTx({
      registration: {
        findUnique: jest.fn().mockResolvedValue({
          ...pendingRegistration, configurationSnapshot: { configurationPending: false },
        }),
        update: jest.fn(),
      },
    });
    setupTransaction(tx);
    await expect(service.confirmOnSiteConfiguration(onSiteAdmin, 'registration-1', confirmedConfigId))
      .rejects.toThrow('Подтверждение доступно только');
    expect(tx.registration.update).not.toHaveBeenCalled();
    const txWrongCar = confirmTx({
      carConfigurationVersion: { findFirst: jest.fn().mockResolvedValue(null) },
    });
    setupTransaction(txWrongCar);
    await expect(service.confirmOnSiteConfiguration(onSiteAdmin, 'registration-1', confirmedConfigId))
      .rejects.toThrow('Выберите заполненную конфигурацию этого автомобиля');
    expect(txWrongCar.registration.update).not.toHaveBeenCalled();
  });

  it('does not allow an unrelated participant to change another entrant configuration', async () => {
    const tx = confirmTx();
    setupTransaction(tx);
    await expect(service.confirmOnSiteConfiguration(
      { user: { sub: 'unrelated-user', role: 'PARTICIPANT', participantId: 'elsewhere' } } as any,
      'registration-1', confirmedConfigId,
    )).rejects.toThrow('Недостаточно прав');
    expect(tx.registration.update).not.toHaveBeenCalled();
  });

  it('rejects a stale gate staff role after the account mode changes in the database',async()=>{
    const tx=confirmTx({
      user:{findUnique:jest.fn().mockResolvedValue({isActive:true,emailVerifiedAt:new Date(),sportAuthorityMode:'SCOPED',customRoleId:'gate-role'})},
      role:{findUnique:jest.fn()},
    });
    setupTransaction(tx);
    await expect(service.confirmOnSiteConfiguration(
      {user:{sub:'judge-1',role:'PARTICIPANT',customRoleId:'gate-role',participantId:'other'}} as any,
      'registration-1',confirmedConfigId,
    )).rejects.toThrow('Учётная запись сотрудника недоступна');
    expect(tx.role.findUnique).not.toHaveBeenCalled();
    expect(tx.registration.update).not.toHaveBeenCalled();
  });

  it('enforces audio direction requirements before confirming a draft', async () => {
    const tx = confirmTx({
      carConfigurationVersion: {
        findFirst: jest.fn().mockResolvedValue({
          id: confirmedConfigId, configurationId: 'config-1', version: 2,
          configuration: { name: 'Пустая' }, additionalDescription: null,
          headUnits: [], audioComponents: [], amplifiers: [], batteries: [], generators: [],
        }),
      },
    });
    setupTransaction(tx);
    await expect(service.confirmOnSiteConfiguration(onSiteAdmin, 'registration-1', confirmedConfigId))
      .rejects.toThrow('необходимо добавить сабвуфер');
    expect(tx.registration.update).not.toHaveBeenCalled();
  });


  it('adds a new car to an existing historical profile without creating another participant', async () => {
    const tx: any = {
      $executeRaw: jest.fn(),
      participant: { findUnique: jest.fn().mockResolvedValue({ id: 'existing-person' }), create: jest.fn() },
      car: {
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockResolvedValue({ id: 'new-car' }),
      },
      auditLog: { create: jest.fn().mockResolvedValue({ id: 'audit-1' }) },
    };
    setupTransaction(tx);
    const result = await service.createOnSiteCar(
      { user: { sub: 'operator', role: 'ADMIN' } } as any,
      {
        participantId: 'existing-person', brand: 'ВАЗ', model: '2107',
        registrationCountry: 'RU', registrationNumber: 'A001YP01',
        privacyConsent: true, termsAccepted: true, protocolConsent: true,
      },
    );
    expect(result).toEqual({ participantId: 'existing-person', carId: 'new-car' });
    expect(tx.participant.create).not.toHaveBeenCalled();
    expect(tx.car.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        participantId: 'existing-person', registrationNumber: 'А001УР01', isPublic: false,
      }),
    }));
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'ON_SITE_CAR_CREATED' }),
    }));
  });

  it('refuses duplicate registration plates even when the old row used Latin lookalikes', async () => {
    const tx: any = {
      $executeRaw: jest.fn(),
      participant: { findUnique: jest.fn().mockResolvedValue({ id: 'existing-person' }) },
      car: {
        findMany: jest.fn().mockResolvedValue([{ id: 'old-car', registrationNumber: 'A001YP01' }]),
        create: jest.fn(),
      },
    };
    setupTransaction(tx);
    await expect(service.createOnSiteCar(
      { user: { sub: 'operator', role: 'ADMIN' } } as any,
      {
        participantId: 'existing-person', brand: 'ВАЗ', model: '2107',
        registrationCountry: 'RU', registrationNumber: 'А001УР01',
        privacyConsent: true, termsAccepted: true, protocolConsent: true,
      },
    )).rejects.toThrow('Автомобиль с таким госномером уже существует');
    expect(tx.car.create).not.toHaveBeenCalled();
  });

  it('does not store an additional vehicle when its owner is unknown or consents are missing', async () => {
    await expect(service.createOnSiteCar(
      { user: { sub: 'operator', role: 'ADMIN' } } as any,
      {
        participantId: 'existing-person', brand: 'ВАЗ', model: '2107',
        registrationCountry: 'RU', registrationNumber: 'А001УР01',
        privacyConsent: false, termsAccepted: true,
      },
    )).rejects.toThrow('подтвердите согласия');
    expect(prisma.$transaction).not.toHaveBeenCalled();
    const tx: any = {
      $executeRaw: jest.fn(),
      participant: { findUnique: jest.fn().mockResolvedValue(null) },
      car: { create: jest.fn() },
    };
    setupTransaction(tx);
    await expect(service.createOnSiteCar(
      { user: { sub: 'operator', role: 'ADMIN' } } as any,
      {
        participantId: 'missing-person', brand: 'ВАЗ', model: '2107',
        registrationCountry: 'RU', registrationNumber: 'А001УР01',
        privacyConsent: true, termsAccepted: true, protocolConsent: true,
      },
    )).rejects.toThrow('Участник не найден');
    expect(tx.car.create).not.toHaveBeenCalled();
  });


  it('denies a staff identity intake when its custom role has no registrations create grant', async () => {
    prisma.user.findUnique.mockResolvedValueOnce({
      isActive: true, emailVerifiedAt: new Date(), sportAuthorityMode:'LEGACY_RU',customRoleId: 'read-only-role',
    });
    prisma.role = { findUnique: jest.fn().mockResolvedValue({ permissions: {} }) };
    await expect(service.createOnSiteProfile(
      { user: { sub: 'staff-id', role: 'PARTICIPANT', customRoleId: 'read-only-role' } } as any,
      {
        lastName: 'Иванов', firstName: 'Иван', brand: 'ВАЗ', model: '2107',
        registrationCountry: 'RU', registrationNumber: 'А001УР01',
        privacyConsent: true, termsAccepted: true, protocolConsent: true,
      },
    )).rejects.toThrow('Недостаточно прав на регистрацию на месте');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
  it('blocks the following stage while another finished stage still has an unfinished draft', async () => {
    const tx = baseTx({
      registration: {
        findMany: jest.fn().mockResolvedValue([{ id: 'old-registration', configurationSnapshot: { configurationPending: true } }]),
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
      },
    });
    setupTransaction(tx);
    await expect(service.create(participantRequest, requestBody))
      .rejects.toMatchObject({ response: expect.objectContaining({ code: 'PREVIOUS_CONFIGURATION_REQUIRED', registrationId: 'old-registration' }) });
    expect(tx.registration.create).not.toHaveBeenCalled();
    expect(tx.registration.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ stageId: { not: 'stage-1' }, status: 'ACTIVE' }),
    }));
  });

  it('allows the next stage after documenting equipment without rewriting the original snapshot', async () => {
    const tx = baseTx({
      registration: {
        findMany: jest.fn().mockResolvedValue([{ id: 'old-registration', configurationSnapshot: {
          configurationPending: true, postStageCompletion: { versionId: confirmedConfigId },
        } }]),
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'registration-1' }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'registration-1' ,stageId:'stage-1',participantId:'participant-1',classes:[],numbers:[],results:[] }),
      },
    });
    setupTransaction(tx);
    await expect(service.create(participantRequest, requestBody)).resolves.toMatchObject({ id: 'registration-1' });
  });

  describe('central fee quote and registration freeze',()=>{
    const oldFee=process.env.USD_ENTRY_FEES_ENABLED,oldLan=process.env.USD_VENUE_LAN_MODE;
    beforeEach(()=>{process.env.USD_ENTRY_FEES_ENABLED='1';delete process.env.USD_VENUE_LAN_MODE});
    afterEach(()=>{if(oldFee===undefined)delete process.env.USD_ENTRY_FEES_ENABLED;else process.env.USD_ENTRY_FEES_ENABLED=oldFee;
      if(oldLan===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=oldLan});
    const version={id:'ru-policy',revision:1,countryCode:'RU',currencyCode:'RUB',currencyExponent:2,enabled:true,baseMinor:200000n,additionalClassMinor:100000n};
    function priceTx(extra:any={}){
      const tx=baseTx();
      Object.assign(tx,{
       $queryRaw:jest.fn<any>().mockResolvedValueOnce([{id:'stage-1',seasonId:'season-1',seriesCode:'RU',hostCountryCode:'RU',seasonStatus:'ACTIVE'}])
        .mockResolvedValueOnce([{blocked:false}])
        .mockResolvedValueOnce([{code:'RU',currencyCode:'RUB',currencyExponent:2,isEnabled:true}])
        .mockResolvedValueOnce([{role:'PARTICIPANT',participantId:'participant-1',customRoleId:null,isActive:true,emailVerifiedAt:new Date(),sportAuthorityMode:'LEGACY_RU'}]),
       countryEntryFeeTariffCurrent:{findUnique:jest.fn<any>().mockResolvedValue({version})},
       stageEntryFeeTariffCurrent:{findUnique:jest.fn<any>().mockResolvedValue(null)},
       entryFeeParticipationCycle:{create:jest.fn<any>(),findMany:jest.fn<any>().mockResolvedValue([])},
       entryFeeAssessment:{create:jest.fn<any>()},entryFeeCycleState:{create:jest.fn<any>()},...extra,
      });
      return tx;
    }
    async function getQuote(){
      const tx=priceTx();setupTransaction(tx);
      const response=await service.quoteFee(participantRequest,requestBody);
      if(response.status!=='QUOTED')throw Error('Expected quote');
      return {response,tx};
    }
    it('does not enter DB when readiness is off or signed LAN v1',async()=>{
      process.env.USD_ENTRY_FEES_ENABLED='true';
      await expect(service.quoteFee(participantRequest,requestBody)).resolves.toEqual({status:'DISABLED'});
      process.env.USD_ENTRY_FEES_ENABLED='1';process.env.USD_VENUE_LAN_MODE='true';
      await expect(service.quoteFee(participantRequest,requestBody)).resolves.toEqual({status:'DISABLED'});
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
    it('uses exact owner/admission checks and real tariff, never writes for quote',async()=>{
      const {response,tx}=await getQuote();
      expect(String(tx.$executeRaw.mock.calls[0][0])).toContain('usd-entry-fee-identity-v1');
      expect(String(tx.$executeRaw.mock.calls[1][0])).toContain('pg_advisory_xact_lock');
      expect(String(tx.$executeRaw.mock.calls[2][0])).toContain('usd-catalog-admission-v1');
      expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeGreaterThan(tx.$executeRaw.mock.invocationCallOrder[2]);
      expect(tx.stageClass.findMany.mock.invocationCallOrder[0]).toBeGreaterThan(tx.$executeRaw.mock.invocationCallOrder[2]);
      expect(response.quote).toMatchObject({stageId:'stage-1',seriesCode:'RU',currency:{code:'RUB',exponent:2},totalMinor:'200000',
       lines:[{kind:'BASE',quantity:1,unitMinor:'200000',totalMinor:'200000'}],status:'PAYMENT_REQUIRED',digest:expect.stringMatching(/^[0-9a-f]{64}$/)});
      expect(tx.registration.create).not.toHaveBeenCalled();expect(tx.registrationNumber.createMany).not.toHaveBeenCalled();expect(tx.entryFeeAssessment.create).not.toHaveBeenCalled();
      expect(tx.car.findUnique).toHaveBeenCalledWith(expect.objectContaining({where:{id:'car-1'}}));
      const other=priceTx({car:{findUnique:jest.fn<any>().mockResolvedValue({id:'car-1',participantId:'other',isActive:true})}});setupTransaction(other);
      await expect(service.quoteFee(participantRequest,requestBody)).rejects.toThrow('не принадлежит');
      expect(other.entryFeeAssessment.create).not.toHaveBeenCalled();
    });
    it('blocks quote and accepted registration when an unresolved signed venue grant exists',async()=>{
      const {response}=await getQuote();
      for(const quoteOnly of [true,false]){
        const tx=priceTx({$queryRaw:jest.fn<any>()
          .mockResolvedValueOnce([{id:'stage-1',seasonId:'season-1',seasonStatus:'ACTIVE',seriesCode:'RU',hostCountryCode:'RU'}])
          .mockResolvedValueOnce([{blocked:true}])});setupTransaction(tx);
        const attempt=quoteOnly?service.quoteFee(participantRequest,requestBody):service.create(participantRequest,{...requestBody,feeQuoteDigest:response.quote.digest});
        await expect(attempt).rejects.toMatchObject({response:{code:'FEE_VENUE_RECONCILIATION_REQUIRED'}});
        expect(tx.registration.create).not.toHaveBeenCalled();expect(tx.entryFeeAssessment.create).not.toHaveBeenCalled();
      }
    });
    it('rechecks tariff and digest before registration, class or number writes',async()=>{
      const {response}=await getQuote();
      const tx=priceTx({countryEntryFeeTariffCurrent:{findUnique:jest.fn<any>().mockResolvedValue({version:{...version,revision:2,id:'changed',baseMinor:300000n}})}});setupTransaction(tx);
      await expect(service.create(participantRequest,{...requestBody,feeQuoteDigest:response.quote.digest})).rejects.toMatchObject({response:{code:'FEE_QUOTE_CHANGED'}});
      expect(tx.registration.create).not.toHaveBeenCalled();expect(tx.registrationNumber.createMany).not.toHaveBeenCalled();expect(tx.entryFeeParticipationCycle.create).not.toHaveBeenCalled();
      const disabled=priceTx({stageEntryFeeTariffCurrent:{findUnique:jest.fn<any>().mockResolvedValue({version:{...version,stageId:'stage-1',enabled:false}})}});setupTransaction(disabled);
      await expect(service.quoteFee(participantRequest,requestBody)).rejects.toMatchObject({response:{code:'FEE_TARIFF_UNAVAILABLE'}});
    });
    it('rejects accepted quote if fresh catalog under both locks is disabled or full',async()=>{
      const {response}=await getQuote();
      const inactive=priceTx({stageClass:{findMany:jest.fn<any>().mockResolvedValue([])}});
      setupTransaction(inactive);
      await expect(service.create(participantRequest,{...requestBody,feeQuoteDigest:response.quote.digest})).rejects.toThrow('неактивны');
      expect(inactive.stageClass.findMany.mock.invocationCallOrder[0]).toBeGreaterThan(inactive.$executeRaw.mock.invocationCallOrder[2]);
      expect(inactive.registration.create).not.toHaveBeenCalled();expect(inactive.entryFeeAssessment.create).not.toHaveBeenCalled();
      const full=priceTx();
      full.stageClass.findMany.mockResolvedValue([{classId:'class-1',participantLimit:1,class:{directionId:'direction-1',name:'SPL 1x2'}}]);
      full.registrationClass.count.mockResolvedValue(1);
      setupTransaction(full);
      await expect(service.create(participantRequest,{...requestBody,feeQuoteDigest:response.quote.digest})).rejects.toMatchObject({response:{code:'STAGE_CLASS_PARTICIPANT_LIMIT_REACHED'}});
      expect(full.registrationClass.count.mock.invocationCallOrder[0]).toBeGreaterThan(full.$executeRaw.mock.invocationCallOrder[2]);
      expect(full.registration.create).not.toHaveBeenCalled();expect(full.entryFeeAssessment.create).not.toHaveBeenCalled();
    });
    it('freezes immutable cycle and assessment only after a real accepted registration',async()=>{
      const {response}=await getQuote();
      const tx=priceTx();setupTransaction(tx);
      await expect(service.create(participantRequest,{...requestBody,feeQuoteDigest:response.quote.digest})).resolves.toMatchObject({id:'registration-1'});
      const data=tx.entryFeeParticipationCycle.create.mock.calls[0][0].data;
      expect(data).toMatchObject({registrationId:'registration-1',cycleNumber:1,stageId:'stage-1',seriesCode:'RU',countryTariffVersionId:'ru-policy',source:'PRE_REGISTRATION',currencyCode:'RUB'});
      expect(tx.entryFeeAssessment.create).toHaveBeenCalledWith({data:expect.objectContaining({cycleId:data.id,revision:1,quoteDigest:response.quote.digest,totalMinor:200000n,classIds:['class-1']})});
      expect(tx.entryFeeCycleState.create).toHaveBeenCalledWith({data:expect.objectContaining({cycleId:data.id,status:'ACTIVE',currentRevision:1})});
      expect(tx.registrationClass.createMany.mock.invocationCallOrder[0]).toBeLessThan(tx.entryFeeParticipationCycle.create.mock.invocationCallOrder[0]);
    });
    it('blocks unresolved prior paid cycle on reentry, without clearing old classes or inserting tariff evidence',async()=>{
      const {response}=await getQuote();
      const previous={id:'old-cycle',registrationId:'registration-old',stageId:'stage-1',carId:'car-1',seriesCode:'RU',cycleNumber:1,
       state:{status:'CANCELLED'},assessments:[{receipts:[{kind:'COLLECTION',amountMinor:100n}]}]};
      const tx=priceTx();
      tx.registration.findUnique.mockResolvedValue({id:'registration-old',status:'CANCELLED',entryFeeParticipationCycles:[previous]});
      tx.entryFeeParticipationCycle.findMany.mockResolvedValue([previous]);
      await setupTransaction(tx);
      await expect(service.create(participantRequest,{...requestBody,feeQuoteDigest:response.quote.digest})).rejects.toMatchObject({response:{code:'FEE_PREVIOUS_CYCLE_UNRESOLVED'}});
      expect(tx.registrationClass.deleteMany).not.toHaveBeenCalled();expect(tx.registration.update).not.toHaveBeenCalled();expect(tx.entryFeeParticipationCycle.create).not.toHaveBeenCalled();
      process.env.USD_ENTRY_FEES_ENABLED='0';
      const disabled=priceTx();disabled.registration.findUnique.mockResolvedValue({id:'registration-old',status:'CANCELLED',entryFeeParticipationCycles:[previous]});setupTransaction(disabled);
      await expect(service.create(participantRequest,requestBody)).rejects.toMatchObject({response:{code:'FEE_PREVIOUS_CYCLE_UNRESOLVED'}});
      expect(disabled.registrationClass.deleteMany).not.toHaveBeenCalled();
    });
    it('exposes latest authorized immutable digest and amounts without raw actor or receipt evidence',async()=>{
      const fake={id:'c',registrationId:'registration-1',stageId:'stage-1',carId:'car-1',seriesCode:'RU',cycleNumber:1,currencyCode:'RUB',currencyExponent:2,
       state:{status:'ACTIVE',currentAssessmentId:'a',currentRevision:1,currentAssessment:{id:'a',cycleId:'c',revision:1,totalMinor:200000n,quoteDigest:'b'.repeat(64),createdByActorId:'secret'}},
       assessments:[{receipts:[{id:'secret-receipt',actorId:'secret-cashier',kind:'COLLECTION',amountMinor:100000n}]}]};
      const row={id:'registration-1',stageId:'stage-1',carId:'car-1',participantId:'participant-1',status:'ACTIVE',classes:[],numbers:[],results:[],entryFeeParticipationCycles:[fake]};
      prisma.registration={findUnique:jest.fn<any>().mockResolvedValue(row)};
      try{
       const got=await service.findOne(row.id);
       expect(got).toMatchObject({entryFee:{status:'PARTIALLY_PAID',quoteDigest:'b'.repeat(64),assessedMinor:'200000',collectedMinor:'100000',dueMinor:'100000',creditMinor:'0'}});
       expect(JSON.stringify(got)).not.toContain('secret');expect('entryFeeParticipationCycles' in got).toBe(false);
      }finally{delete prisma.registration}
    });
    it('requires explicit current digest and rejects a formerly priced submission when readiness off',async()=>{
      await expect(service.create(participantRequest,requestBody)).rejects.toMatchObject({response:{code:'FEE_QUOTE_REQUIRED'}});
      process.env.USD_ENTRY_FEES_ENABLED='0';
      await expect(service.create(participantRequest,{...requestBody,feeQuoteDigest:'a'.repeat(64)})).rejects.toMatchObject({response:{code:'FEE_QUOTE_CHANGED'}});
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

});
