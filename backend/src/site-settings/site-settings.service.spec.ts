import {withSettingsTransaction} from './test-transaction';
import {catalogRevision} from './catalog-concurrency';
import {ConflictException} from '@nestjs/common';
import { BadRequestException } from '@nestjs/common';
import { jest } from '@jest/globals';

import { PrismaService } from '../prisma/prisma.service';
import { SiteSettingsService } from './site-settings.service';

/** Existing CMS tests opt in to the same compare-and-swap revisions as the UI. */
async function updateContentSettings(service:SiteSettingsService,input:any,userId:string){
 const {settings}=await service.getAdmin();
 return service.update({
  ...input,
  ...(input.news!==undefined?{_newsRevision:settings._newsRevision}:{}),
  ...(input.partners!==undefined?{_partnersRevision:settings._partnersRevision}:{}),
 } as any,userId);
}


describe('LAN-only signed USD ID snapshot is outside the CMS contract',()=>{
 const snapshot={stageId:'local-only',packageSha256:'f'.repeat(64),entries:{digest:'local-only'}};
 const dbFixture=(initial:any)=>{
  let state=initial;
  const upsert=jest.fn(async(args:{update:any})=>(state={...state,...args.update}));
  const db=withSettingsTransaction({
   siteSettings:{findUnique:jest.fn(async()=>state),upsert},
   auditLog:{create:jest.fn(async()=>({}))},
  });
  return {db,getRow:()=>state,setRow:(row:any)=>{state=row}};
 };
 it('keeps the installed snapshot across unrelated and registration saves, without exposing it',async()=>{
  const {db,getRow}=dbFixture({id:'default',registration:{price:2000,venueUsdIdSnapshot:snapshot}});
  const service=new SiteSettingsService(db as any);
  const contacts=await service.update({contacts:{email:'test@example.test'}},'fixture-admin');
  expect(contacts.settings.registration).not.toHaveProperty('venueUsdIdSnapshot');
  expect(getRow().registration.venueUsdIdSnapshot).toEqual(snapshot);
  const registration=await service.update({registration:{price:2200}},'fixture-admin');
  expect(registration.settings.registration).toHaveProperty('price',2200);
  expect(registration.settings.registration).not.toHaveProperty('venueUsdIdSnapshot');
  expect(getRow().registration).toMatchObject({price:2200,venueUsdIdSnapshot:snapshot});
 });
 it('rejects CMS attempts to forge or delete the signed snapshot, even with no local snapshot',async()=>{
  for(const original of [{price:2000,venueUsdIdSnapshot:snapshot},{price:2000}]){
   const {db,getRow}=dbFixture({id:'default',registration:original}),service=new SiteSettingsService(db as any);
   for(const submitted of [null,undefined,{stageId:'forged',entries:{}}])
    await expect(service.update({registration:{venueUsdIdSnapshot:submitted}},'fixture-admin')).rejects.toBeInstanceOf(BadRequestException);
   expect(db.siteSettings.upsert).not.toHaveBeenCalled();
   expect(getRow().registration).toEqual(original);
  }
 });
 it('reads the new signed index after the common installation lock, never an old UI snapshot',async()=>{
  const {db,getRow,setRow}=dbFixture({id:'default',registration:{price:2000}});
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve});
  const lock=jest.fn(async(..._query:unknown[])=>{await gate;return 0});
  (db as any).$executeRaw=lock;
  const pending=new SiteSettingsService(db as any).update({registration:{price:2200}},'fixture-admin');
  expect(db.siteSettings.findUnique).not.toHaveBeenCalled();
  expect(String(lock.mock.calls[0][0])).toContain("pg_advisory_xact_lock(hashtext('usd-site-settings'))");
  setRow({id:'default',registration:{price:2000,venueUsdIdSnapshot:snapshot}});release();
  await pending;
  expect(getRow().registration).toMatchObject({price:2200,venueUsdIdSnapshot:snapshot});
 });
});

describe('SiteSettingsService.getPublic', () => {
  it('exposes only the allowlisted public legal fields', async () => {
    const prisma = {
      siteSettings: {
        findUnique: jest.fn().mockResolvedValue({
          legal: {
            ipName: 'USD Russia',
            inn: '1234567890',
            rulesUrl: 'https://example.test/rules',
            internalNote: 'must not be exposed',
          },
          registration: {
            rulesText: 'Официальные правила',
            price: 2000,
            venueDisqualificationSnapshot:{stageId:'private-stage',generatedAt:'2026-11-19',records:[{participantId:'private-person-id'}]},
            venueUsdIdSnapshot:{stageId:'private-stage',generatedAt:'2026-11-19',entries:{privateDigest:'private-venue-person'}},
          },
          news: [
            { id: 'draft', title: 'Черновик', isPublished: false },
            { id: 'public', title: 'Опубликовано', isPublished: true },
          ],
          partners: [
            { id: 'hidden', name: 'Скрытый', isActive: false },
            { id: 'active', name: 'Активный', isActive: true },
            { id: 'draft', name: 'Неопубликованный', isActive: true, isPublished: false },
            { id: 'published', name: 'Опубликованный', isActive: true, isPublished: true },
          ],
        }),
      },
    } as unknown as PrismaService;

    const service = new SiteSettingsService(withSettingsTransaction(prisma));
    const response = await service.getPublic();

    expect(response.settings.legal).toEqual({
      legalApproved: false,
      legalVersion: null,
      legalApprovedAt: null,
      ipName: 'USD Russia',
      inn: '1234567890',
      ogrnip: '',
      operatorAddress: '',
      personalDataEmail: '',
      copyrightHolder: '',
      privacyUrl: '',
      consentUrl: '',
      termsUrl: '',
      rulesUrl: 'https://example.test/rules',
      privacyText: '',
      consentText: '',
      termsText: '',
      documents: {},
    });
    expect(response.settings.legal).not.toHaveProperty('internalNote');
    expect(response.settings.news).toEqual([{ id: 'public', title: 'Опубликовано', isPublished: true }]);
    expect(response.settings.partners).toEqual([
      { id: 'active', name: 'Активный', isActive: true },
      { id: 'published', name: 'Опубликованный', isActive: true, isPublished: true },
    ]);
    expect(response.settings.registration).toMatchObject({
      rulesText: 'Официальные правила',
      price: 2000,
    });
    expect(response.settings.registration).not.toHaveProperty('venueDisqualificationSnapshot');
    expect(response.settings.registration).not.toHaveProperty('venueUsdIdSnapshot');
    const admin=await new SiteSettingsService(withSettingsTransaction(prisma)).getAdmin();
    expect(admin.settings.registration).not.toHaveProperty('venueUsdIdSnapshot');
    expect(JSON.stringify(response.settings)).not.toContain('private-venue-person');
    expect(JSON.stringify(response.settings)).not.toContain('private-person-id');
  });
  it('exposes attached legal DOCX files only after organizer approval', async () => {
    const document = { targetId: 'legal-document-privacyPolicy-test', fileName: 'privacy.docx', url: 'https://api.example.test/media/public-file/SITE_ASSET/legal-document-privacyPolicy-test' };
    const prisma = {
      siteSettings: { findUnique: jest.fn().mockResolvedValue({ legal: { legalApproved: true, legalVersion: '2', ipName: 'Организатор USD', operatorAddress: 'г. Тюмень, тестовый адрес', personalDataEmail: 'legal@example.com', privacyText: 'Политика', consentText: 'Согласие', termsText: 'Соглашение', documents: { privacyPolicy: document } } }) },
    } as unknown as PrismaService;
    const response = await new SiteSettingsService(withSettingsTransaction(prisma)).getPublic();
    expect(response.settings.legal.documents).toEqual({ privacyPolicy: document });
  });

});


describe('SiteSettingsService published regulation history', () => {
  it('does not allow rewriting an already published revision with the same ID', async () => {
    const oldRevision = { id: 'rules-v1', fileName: 'old.docx', blocks: [{ type: 'paragraph', text: 'Original rule' }] };
    const prisma = {
      siteSettings: {
        findUnique: jest.fn().mockResolvedValue({ registration: { rulesDocument: { published: oldRevision, publishedVersions: [], drafts: [] } } }),
        upsert: jest.fn().mockImplementation(async (args: any) => ({ id: 'default', ...args.create })),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    } as unknown as PrismaService;
    const service = new SiteSettingsService(withSettingsTransaction(prisma));

    await service.update({
      registration: { rulesDocument: { published: { ...oldRevision, blocks: [{ type: 'paragraph', text: 'Tampered rule' }] }, publishedVersions: [], drafts: [] } } as any,
    }, 'admin-1');

    const saved = (prisma as any).siteSettings.upsert.mock.calls[0][0].create.registration.rulesDocument;
    expect(saved.published.blocks[0].text).toBe('Original rule');
  });

  it('archives the previous published revision when a new revision becomes active', async () => {
    const oldRevision = { id: 'rules-v1', fileName: 'old.docx', blocks: [{ type: 'paragraph', text: 'Original rule' }] };
    const nextRevision = { id: 'rules-v2', fileName: 'new.docx', blocks: [{ type: 'paragraph', text: 'Updated rule' }] };
    const prisma = {
      siteSettings: {
        findUnique: jest.fn().mockResolvedValue({ registration: { rulesDocument: { published: oldRevision, publishedVersions: [], drafts: [] } } }),
        upsert: jest.fn().mockImplementation(async (args: any) => ({ id: 'default', ...args.create })),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    } as unknown as PrismaService;
    const service = new SiteSettingsService(withSettingsTransaction(prisma));

    await service.update({
      registration: { rulesDocument: { published: nextRevision, publishedVersions: [], drafts: [] } } as any,
    }, 'admin-1');

    const saved = (prisma as any).siteSettings.upsert.mock.calls[0][0].create.registration.rulesDocument;
    expect(saved.published.id).toBe('rules-v2');
    expect(saved.publishedVersions).toContainEqual(oldRevision);
  });

  it('rejects reusing an archived revision ID to publish altered content', async () => {
    const archivedRevision = { id: 'rules-v1', fileName: 'old.docx', blocks: [{ type: 'paragraph', text: 'Original rule' }] };
    const currentRevision = { id: 'rules-v2', fileName: 'current.docx', blocks: [{ type: 'paragraph', text: 'Current rule' }] };
    const prisma = {
      siteSettings: {
        findUnique: jest.fn().mockResolvedValue({
          registration: { rulesDocument: { published: currentRevision, publishedVersions: [archivedRevision], drafts: [] } },
        }),
        upsert: jest.fn().mockImplementation(async (args: any) => ({ id: 'default', ...args.create })),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    } as unknown as PrismaService;
    const service = new SiteSettingsService(withSettingsTransaction(prisma));

    await expect(service.update({
      registration: {
        rulesDocument: {
          published: { ...archivedRevision, blocks: [{ type: 'paragraph', text: 'Tampered archived rule' }] },
          publishedVersions: [archivedRevision],
          drafts: [],
        },
      } as any,
    }, 'admin-1')).rejects.toThrow(BadRequestException);
  });
  it('logs the failed persistence phase without logging settings values', async () => {
    const prisma = {
      siteSettings: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockRejectedValue(Object.assign(new Error('sensitive payload should not be logged'), { code: 'P2002' })),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    } as unknown as PrismaService;
    const service = new SiteSettingsService(withSettingsTransaction(prisma));
    const logSpy = jest.spyOn((service as any).logger, 'error').mockImplementation(() => undefined);

    await expect(service.update({ branding: { siteName: 'private test value' } } as any, 'admin-1')).rejects.toThrow();

    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('phase=upsert, error=Error, code=P2002'));
    expect(logSpy.mock.calls[0][0]).not.toContain('private test value');
    expect(logSpy.mock.calls[0][0]).not.toContain('sensitive payload');
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it('logs an unexpected settings read failure without exposing payload values', async () => {
    const prisma = {
      siteSettings: {
        findUnique: jest.fn().mockRejectedValue(new Error('private read failure')),
        upsert: jest.fn(),
      },
      auditLog: { create: jest.fn() },
    } as unknown as PrismaService;
    const service = new SiteSettingsService(withSettingsTransaction(prisma));
    const logSpy = jest.spyOn((service as any).logger, 'error').mockImplementation(() => undefined);

    await expect(service.update({ branding: { siteName: 'private test value' } } as any, 'admin-1')).rejects.toThrow();

    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('phase=read, error=Error'));
    expect(logSpy.mock.calls[0][0]).not.toContain('private test value');
    expect(logSpy.mock.calls[0][0]).not.toContain('private read failure');
    expect(prisma.siteSettings.upsert).not.toHaveBeenCalled();
  });

  it('normalizes partial registration and full news settings to JSON before Prisma persistence', async () => {
    const prisma = {
      siteSettings: {
        findUnique: jest.fn().mockResolvedValue({
          registration: { enabled: true, rulesDocument: { published: null, publishedVersions: [], drafts: [] } },
          news: [],
        }),
        upsert: jest.fn().mockImplementation(async (args: any) => ({ id: 'default', ...args.create })),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    } as unknown as PrismaService;
    const service = new SiteSettingsService(withSettingsTransaction(prisma));

    await service.update({
      registration: { rulesDocument: { published: null, publishedVersions: [], drafts: [{ id: 'draft-1', blocks: [{ type: 'paragraph', text: 'Rules', optional: undefined }] }] } } as any,
    }, 'admin-1');
    const registrationData = (prisma as any).siteSettings.upsert.mock.calls[0][0].create.registration;
    expect(registrationData.rulesDocument.drafts[0].blocks[0]).not.toHaveProperty('optional');

    await updateContentSettings(service,{
      branding: { siteName: 'USD' },
      homepage: {},
      stream: {},
      liveResults: {},
      navigation: {},
      contacts: {},
      social: {},
      seo: {},
      legal: {},
      footer: {},
      registration: { enabled: true },
      catalogs: {},
      partners: [],
      news: [{ id: 'news-1', title: 'News', body: 'Text', isPublished: false, file: undefined }],
    } as any, 'admin-1');
    const newsData = (prisma as any).siteSettings.upsert.mock.calls[1][0].create.news;
    expect(newsData).toEqual([{ id: 'news-1', title: 'News', body: 'Text', isPublished: false }]);
  });

});

describe('SiteSettingsService default USD branding', () => {
  it('uses USD consistently in built-in branding and email templates', async () => {
    const prisma = {
      siteSettings: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
    } as unknown as PrismaService;

    const response = await new SiteSettingsService(withSettingsTransaction(prisma)).getAdmin();
    const settings = response.settings;

    expect(settings.branding.siteName).toBe('USD');
    expect(settings.homepage.heroTitle).toBe('USD');

    const builtInTemplates = JSON.stringify(settings.registration.emailTemplates);
    expect(builtInTemplates).not.toContain('ЮСД');
    expect(builtInTemplates).not.toContain('юсд');
  });
});


describe('SiteSettingsService homepage hero CMS', () => {
  const makeService = () => {
    const prisma = {
      siteSettings: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockImplementation(async (args: any) => ({ id: 'default', ...args.create })),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    } as unknown as PrismaService;
    return { service: new SiteSettingsService(withSettingsTransaction(prisma)), prisma };
  };

  it('publishes edited hero scene labels and topics without requiring a schema migration', async () => {
    const { service, prisma } = makeService();
    const response = await service.update({ homepage: {
      heroStageLabel: 'USD WORLD',
      heroStageTagline: 'ГРОМЧЕ',
      heroPulseHint: 'Нажмите на эмблему',
      heroWatchLabel: 'О нас',
      heroPrimaryButtonLabel: 'Открыть этап',
      heroCalendarButtonLabel: 'Календарь',
      heroTopics: ['РЕКОРДЫ', 'СПОРТСМЕНЫ'],
    } } as any, 'admin-1');
    expect(response.settings.homepage.heroStageLabel).toBe('USD WORLD');
    expect(response.settings.homepage.heroTopics).toEqual(['РЕКОРДЫ', 'СПОРТСМЕНЫ']);
    expect((prisma as any).siteSettings.upsert).toHaveBeenCalledTimes(1);
    expect((prisma as any).auditLog.create).toHaveBeenCalledTimes(1);
    (prisma as any).siteSettings.findUnique.mockResolvedValueOnce({ homepage: response.settings.homepage });
    const publicSettings = await service.getPublic();
    expect(publicSettings.settings.homepage.heroTopics).toEqual(['РЕКОРДЫ', 'СПОРТСМЕНЫ']);
  });

  it('rejects malformed hero fields before writing any settings or audit log', async () => {
    const { service, prisma } = makeService();
    for (const homepage of [
      { heroTopics: 'not an array' },
      { heroTopics: Array(9).fill('USD') },
      { heroTopics: ['x'.repeat(41)] },
      { heroTopics: [123] },
      { heroStageLabel: 'x'.repeat(161) },
      { heroWatchLabel: 42 },
    ]) {
      await expect(service.update({ homepage } as any, 'admin-1')).rejects.toThrow(BadRequestException);
    }
    expect((prisma as any).siteSettings.upsert).not.toHaveBeenCalled();
    expect((prisma as any).auditLog.create).not.toHaveBeenCalled();
  });
});


describe('SiteSettingsService community teams CMS', () => {
  const makeService = () => {
    const prisma = {
      siteSettings: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockImplementation(async (args: any) => ({ id: 'default', ...args.create })),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    } as unknown as PrismaService;
    return { service: new SiteSettingsService(withSettingsTransaction(prisma)), prisma };
  };

  it('keeps the teams block editable and visible on older saved homepage configurations', async () => {
    const { service, prisma } = makeService();
    (prisma as any).siteSettings.findUnique.mockResolvedValueOnce({
      homepage: { blocks: [{ id: 'hero', enabled: true }] },
    });
    const previous = await service.getAdmin();
    expect(previous.settings.homepage.blocks.find(block => block.id === 'teams')?.enabled).toBe(true);
    const updated = await service.update({ homepage: {
      teamsEmptyTitle: 'Создай свою команду',
      teamsEmptyDescription: 'Первые команды появятся здесь',
      blocks: previous.settings.homepage.blocks.map(block =>
        block.id === 'teams' ? { ...block, enabled: false } : block),
    } } as any, 'admin-1');
    expect(updated.settings.homepage.blocks.find(block => block.id === 'teams')?.enabled).toBe(false);
    (prisma as any).siteSettings.findUnique.mockResolvedValueOnce({ homepage: updated.settings.homepage });
    const publicSettings = await service.getPublic();
    expect(publicSettings.settings.homepage.teamsEmptyTitle).toBe('Создай свою команду');
    expect(publicSettings.settings.homepage.teamsEmptyDescription).toBe('Первые команды появятся здесь');
  });

  it('rejects oversized or non-text team copy without persisting', async () => {
    const { service, prisma } = makeService();
    for (const homepage of [
      { teamsEmptyTitle: 'x'.repeat(161) },
      { teamsEmptyDescription: ['unsafe'] },
    ]) {
      await expect(service.update({ homepage } as any, 'admin-1')).rejects.toThrow(BadRequestException);
    }
    expect((prisma as any).siteSettings.upsert).not.toHaveBeenCalled();
  });
});


describe('SiteSettingsService partner publication lifecycle', () => {
  it('keeps new drafts private, publishes them explicitly and hides inactive partners', async () => {
    let stored: any = null;
    const prisma = {
      siteSettings: {
        findUnique: jest.fn().mockImplementation(async () => stored),
        upsert: jest.fn().mockImplementation(async (args: any) => {
          stored = { id: 'default', ...(stored ? args.update : args.create) };
          return stored;
        }),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    } as unknown as PrismaService;
    const service = new SiteSettingsService(withSettingsTransaction(prisma));
    const draft = { id: 'partner-1', name: 'Тестовый партнёр', tier: 'GENERAL', isActive: true, isPublished: false, sortOrder: 0 };

    await updateContentSettings(service,{ partners: [draft] }, 'admin-1');
    expect((await service.getAdmin()).settings.partners).toEqual([draft]);
    expect((await service.getPublic()).settings.partners).toEqual([]);

    const published = { ...draft, isPublished: true };
    await updateContentSettings(service,{ partners: [published] }, 'admin-1');
    expect((await service.getPublic()).settings.partners).toEqual([published]);

    await updateContentSettings(service,{ partners: [{ ...published, isActive: false }] }, 'admin-1');
    expect((await service.getPublic()).settings.partners).toEqual([]);
    expect(prisma.auditLog.create).toHaveBeenCalledTimes(3);
  });
});


describe('SiteSettingsService partner CMS safety', () => {
  const makeService = (initial: any = null) => {
    let stored = initial;
    const prisma = {
      siteSettings: {
        findUnique: jest.fn().mockImplementation(async () => stored),
        upsert: jest.fn().mockImplementation(async (args: any) => {
          stored = { id: 'default', ...(stored ? args.update : args.create) };
          return stored;
        }),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    } as unknown as PrismaService;
    return { service: new SiteSettingsService(withSettingsTransaction(prisma)), prisma };
  };

  it('rejects direct studio admission, conversion and profile promotion through the CMS', async () => {
    const ordinary={id:'ordinary',name:'Обычный партнёр',tier:'REGULAR',isActive:true,isPublished:true};
    const logo={id:'legacy-logo',name:'Старый логотип',tier:'STUDIO',studioPlacement:'PARTNERS',isActive:true,isPublished:true};
    const {service}=makeService({id:'default',partners:[ordinary,logo]});
    const profile={city:'Тюмень',verifiedOn:'2026-11-10',services:['Установка'],contactUrl:'https://example.invalid/contact'};
    for(const partners of [
      [ordinary,logo,{id:'studio-new',name:'Новая студия',tier:'STUDIO',isActive:true,isPublished:false,studioProfile:profile}],
      [{...ordinary,tier:'STUDIO'},logo],
      [ordinary,{...logo,studioProfile:profile,studioPlacement:'BOTH'}],
    ]){
      await expect(updateContentSettings(service,{partners},'admin')).rejects.toThrow('только по заявке владельца');
      expect((await service.getAdmin()).settings.partners).toMatchObject([ordinary,logo]);
    }
    await updateContentSettings(service,{partners:[{...ordinary,name:'Обновлённый партнёр'},logo]},'admin');
    expect((await service.getAdmin()).settings.partners[0].name).toBe('Обновлённый партнёр');
  });
  it('keeps unowned legacy studio profile private after publication and preserves the partner logo', async () => {
    const meta={city:'Тюмень',verifiedOn:'2026-11-10',services:['Установка'],contactUrl:'https://example.invalid/contact',
      portfolioUrl:'https://example.invalid/portfolio',editorEmail:'private@example.invalid'};
    const draft={id:'studio-1',name:'Тестовая студия',tier:'STUDIO',isActive:true,isPublished:false,studioProfile:meta};
    const {service}=makeService({id:'default',partners:[draft]});
    expect((await service.getPublic()).settings.partners).toHaveLength(0);
    await expect(updateContentSettings(service,{partners:[{...draft,isPublished:true,studioProfile:{...meta,city:''}}]},'admin')).rejects.toThrow(BadRequestException);
    await updateContentSettings(service,{partners:[{...draft,isPublished:true}]},'admin');
    expect((await service.getPublic()).settings.partners[0]).toMatchObject({id:draft.id,studioPlacement:'PARTNERS'});
    expect((await service.getPublic()).settings.partners[0]).not.toHaveProperty('studioProfile');
    expect((await service.getAdmin()).settings.partners[0].studioProfile).toMatchObject({city:meta.city,verifiedOn:meta.verifiedOn,services:meta.services,contactUrl:meta.contactUrl,portfolioUrl:meta.portfolioUrl});
  });
  it('keeps owner-hidden studio out of every public settings view after an older CMS full save',async()=>{
    const draft={id:'studio-a0000000-0000-4000-8000-000000000001',name:'Студия владельца',tier:'STUDIO',isActive:true,isPublished:true,
      hiddenByOwner:true,ownerVisibilityRevision:'a0000000-0000-4000-8000-000000000002',studioProfile:{
        city:'Тюмень',verifiedOn:'2026-01-10',services:['Установка'],contactUrl:'https://example.invalid/contact',
      }};
    const {service}=makeService({id:'default',partners:[draft]});
    const {hiddenByOwner:_hidden,ownerVisibilityRevision:_revision,...oldForm}=draft;
    await updateContentSettings(service,{partners:[{...oldForm,name:'Новое название'}]},'admin');
    expect((await service.getAdmin()).settings.partners).toEqual([{...draft,name:'Новое название'}]);
    for(const view of [undefined,'site','documents'])expect((await service.getPublic(view)).settings.partners).toEqual([]);
  });
  it('publishes all three tiers but never leaks internal CMS metadata', async () => {
    const { service } = makeService();
    const partners = (['GENERAL', 'PREMIUM', 'REGULAR'] as const).map((tier, index) => ({
      id: 'partner-' + index, name: 'Партнёр ' + index, tier,
      description: 'Первая строка\\nВторая строка',
      website: 'https://example.org/partner/' + index,
      photoUrl: '/media/partner-' + index + '.webp',
      sortOrder: index, isActive: true, isPublished: true,
      internalNote: 'Внутренняя информация — не для публичного API',
    }));
    await updateContentSettings(service,{ partners } as any, 'admin-1');
    expect((await service.getAdmin()).settings.partners[0]).toHaveProperty('internalNote');
    const publicPartners = (await service.getPublic()).settings.partners;
    expect(publicPartners.map(partner => partner.tier)).toEqual(['GENERAL', 'PREMIUM', 'REGULAR']);
    expect(publicPartners[0]).not.toHaveProperty('internalNote');
    expect(publicPartners[0]).toMatchObject({
      id: 'partner-0', name: 'Партнёр 0', website: 'https://example.org/partner/0',
      description: 'Первая строка\\nВторая строка',
    });
  });

  it('preserves the existing partner tiers and publishes studios only as an explicit fourth category', async () => {
    const original = (['GENERAL', 'PREMIUM', 'REGULAR'] as const).map((tier, index) => ({
      id: 'old-' + index, name: 'Existing ' + tier, tier,
      isActive: true, isPublished: true, sortOrder: index,
    }));
    const studio = { id: 'studio-1', name: 'Ателье автозвука', tier: 'STUDIO',
      website: 'https://studio.example.org', isActive: true, isPublished: false,
      sortOrder: 5, photoUrl: '/media/studio.webp',
      imageLayout: {mode:'LOGO',scale:100,positionX:50,positionY:50} };
    const {service}=makeService({id:'default',partners:[...original,studio]});
    expect((await service.getAdmin()).settings.partners.map(p => p.tier))
      .toEqual(['GENERAL', 'PREMIUM', 'REGULAR', 'STUDIO']);
    expect((await service.getPublic()).settings.partners.map(p => p.tier))
      .toEqual(['GENERAL', 'PREMIUM', 'REGULAR']);
    await updateContentSettings(service,{ partners: [...original, {...studio,isPublished:true}] } as any, 'admin-1');
    expect((await service.getPublic()).settings.partners.find(p => p.id === 'studio-1'))
      .toMatchObject({tier:'STUDIO',photoUrl:'/media/studio.webp',sortOrder:5});
    await updateContentSettings(service,{ partners: [...original, {...studio,isPublished:true,isActive:false}] } as any, 'admin-1');
    expect((await service.getPublic()).settings.partners.map(p => p.tier))
      .toEqual(['GENERAL', 'PREMIUM', 'REGULAR']);
  });

  it('rejects invalid tiers, unsafe links, duplicates and accidental publication before persistence', async () => {
    const { service, prisma } = makeService();
    const valid = { id: 'partner-1', name: 'USD Partner', tier: 'GENERAL', isActive: true,
      isPublished: false, sortOrder: 0, website: 'https://example.org' };
    const invalid = [
      [{ ...valid, tier: 'VIP' }],
      [{ ...valid, website: 'javascript:alert(1)' }],
      [{ ...valid, photoUrl: 'javascript:alert(1)' }],
      [{ ...valid, photoUrl: '//evil.example/logo.png' }],
      [{ ...valid, photoUrl: 'data:image/svg+xml,<svg onload=alert(1)>' }],
      [{ ...valid, website: '//example.org' }],
      [{ ...valid, website: 'https://user:password@example.org' }],
      [{ ...valid, website: 'https://example.org\\\\bad' }],
      [{ ...valid, website: 'https://example.org/path\\nunsafe' }],
      [{ ...valid, name: ' ' }],
      [{ ...valid, name: 'X'.repeat(161) }],
      [{ ...valid, sortOrder: -1 }],
      [{ ...valid, isPublished: 'true' }],
      [{ ...valid, isPublished: undefined }],
      [valid, { ...valid, name: 'Duplicate' }],
      Array.from({ length: 201 }, (_, index) => ({ ...valid, id: 'partner-' + index })),
    ];
    for (const partners of invalid) {
      await expect(updateContentSettings(service,{ partners } as any, 'admin-1')).rejects.toThrow(BadRequestException);
    }
    expect(prisma.siteSettings.upsert).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it('roundtrips custom partner image framing through admin and public settings', async () => {
    const { service } = makeService();
    const imageLayout = { mode: 'BANNER', aspectWidth: 2.5, aspectHeight: 1,
      scale: 175, positionX: 25, positionY: 80 };
    const partner = { id: 'custom-logo', name: 'Partner', tier: 'PREMIUM',
      isActive: true, isPublished: true, imageLayout };
    await updateContentSettings(service,{ partners: [partner] } as any, 'admin-1');
    expect((await service.getAdmin()).settings.partners[0].imageLayout).toEqual(imageLayout);
    expect((await service.getPublic()).settings.partners[0].imageLayout).toEqual(imageLayout);
  });

  it.each([
    null, [], 'cover', {}, { mode: 'fill' }, { mode: 'LOGO', scale: '150' },
    { mode: 'LOGO', scale: 301 }, { mode: 'LOGO', scale: 49 },
    { mode: 'LOGO', positionX: -1 }, { mode: 'BANNER', positionY: 101 },
    { mode: 'LOGO', aspectWidth: 16 }, { mode: 'LOGO', aspectHeight: 9 },
    { mode: 'LOGO', aspectWidth: 0, aspectHeight: 1 },
    { mode: 'LOGO', aspectWidth: 101, aspectHeight: 100 },
    { mode: 'LOGO', aspectWidth: 1, aspectHeight: 100 },
    { mode: 'LOGO', aspectWidth: 100, aspectHeight: 1 },
    { mode: 'LOGO', positionX: NaN }, { mode: 'LOGO', scale: Infinity },
    { mode: 'LOGO', internalNote: 'private layout metadata' },
    { mode: 'BANNER', constructor: 'private layout metadata' },
  ])('rejects malformed partner image layout before persistence: %p', async imageLayout => {
    const { service, prisma } = makeService();
    const persist = jest.spyOn(prisma.siteSettings, 'upsert');
    await expect(updateContentSettings(service,{ partners: [{ id: 'invalid-logo', name: 'Partner',
      tier: 'REGULAR', isPublished: false, imageLayout }] } as any, 'admin-1'))
      .rejects.toThrow(BadRequestException);
    expect(persist).not.toHaveBeenCalled();
  });

  it('does not expose malformed historical nested image metadata publicly', async () => {
    const legacy = { id: 'legacy-logo', name: 'Legacy', tier: 'REGULAR',
      imageLayout: { mode: 'BANNER', internalNote: 'private value' } };
    const { service } = makeService({ partners: [legacy] });
    await updateContentSettings(service,{ partners: [legacy] } as any, 'admin-1');
    expect((await service.getAdmin()).settings.partners[0].imageLayout).toEqual(legacy.imageLayout);
    expect((await service.getPublic()).settings.partners[0]).not.toHaveProperty('imageLayout');
  });

  it('preserves unchanged legacy partners when editing another CMS section', async () => {
    const legacy = { name: 'Старый партнёр', website: 'old.example.org', tier: 'OLD' };
    const { service } = makeService({ partners: [legacy] });
    await updateContentSettings(service,{ partners: [legacy], homepage: { heroTitle: 'Новый USD' } } as any, 'admin-1');
    expect((await service.getAdmin()).settings.partners).toEqual([legacy]);
    expect((await service.getPublic()).settings.partners).toEqual([legacy]);
  });
});

describe('SiteSettingsService public navigation CMS', () => {
  const makeService = () => {
    let stored: any = null;
    const prisma = {
      siteSettings: {
        findUnique: jest.fn().mockImplementation(async () => stored),
        upsert: jest.fn().mockImplementation(async (args: any) => {
          stored = { id: 'default', ...(stored ? args.update : args.create) };
          return stored;
        }),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    } as unknown as PrismaService;
    return { service: new SiteSettingsService(withSettingsTransaction(prisma)), prisma };
  };

  it('persists renamed, reordered and hidden menu items in the public settings', async () => {
    const { service } = makeService();
    const items = [
      { id: 'news', path: '/news', label: 'Журнал USD', enabled: true, sortOrder: 0 },
      { id: 'stages', path: '/stages', label: 'Афиша', enabled: false, sortOrder: 1 },
    ];
    await service.update({ navigation: { items } }, 'admin-1');
    expect((await service.getPublic()).settings.navigation.items).toEqual(items);
    await service.update({ navigation: { items: items.map(item => ({ ...item, enabled: false })) } }, 'admin-1');
    expect((await service.getPublic()).settings.navigation.items.every(item => !item.enabled)).toBe(true);
  });

  it('supports all public menu routes together but rejects an extra undeclared path', async () => {
    const {service}=makeService();
    const routes=['/','/stages','/results','/records','/participants','/teams','/news','/rules','/documents',
      '/partners','/cars','/about','/contacts','/hall-of-fame','/equipment','/tools','/market'];
    const items=routes.map((path,sortOrder)=>({id:path.slice(1)||'home',label:'Пункт '+sortOrder,path,sortOrder,enabled:true}));
    await service.update({navigation:{items}},'admin-1');
    expect((await service.getPublic()).settings.navigation.items).toEqual(items);
    const extra={...items[0],id:'admin',path:'/admin'};
    await expect(service.update({navigation:{items:[...items,extra]}},'admin-1')).rejects.toThrow(BadRequestException);
    await expect(service.update({navigation:{items:[extra]}},'admin-1')).rejects.toThrow(BadRequestException);
    expect((await service.getPublic()).settings.navigation.items).toEqual(items);
  });

  it('rejects unsafe, duplicated or malformed navigation before database writes', async () => {
    const { service, prisma } = makeService();
    const good = { id: 'news', path: '/news', label: 'Новости', enabled: true, sortOrder: 0 };
    for (const navigation of [
      { items: 'not an array' },
      { items: [good, { ...good, id: 'news-copy' }] },
      { items: [{ ...good, path: 'javascript:alert(1)' }] },
      { items: [{ ...good, label: '  ' }] },
      { items: [{ ...good, label: 'a'.repeat(49) }] },
      { items: [{ ...good, label: 'Bad\nlabel' }] },
      { items: [{ ...good, sortOrder: -1 }] },
      { items: [{ ...good, enabled: 'true' }] },
    ]) {
      await expect(service.update({ navigation } as any, 'admin-1')).rejects.toThrow(BadRequestException);
    }
    expect((prisma as any).siteSettings.upsert).not.toHaveBeenCalled();
    expect((prisma as any).auditLog.create).not.toHaveBeenCalled();
  });
});


describe('SiteSettingsService editable homepage section copy', () => {
  const makeService = () => {
    let stored: any = null;
    const prisma = {
      siteSettings: {
        findUnique: jest.fn().mockImplementation(async () => stored),
        upsert: jest.fn().mockImplementation(async (args: any) => {
          stored = { id: 'default', ...(stored ? args.update : args.create) };
          return stored;
        }),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    } as unknown as PrismaService;
    return { service: new SiteSettingsService(withSettingsTransaction(prisma)), prisma };
  };

  it('publishes updated copy and preserves intentionally empty CMS text', async () => {
    const { service } = makeService();
    await service.update({ homepage: { copy: {
      nextStageEmptyTitle: 'Скоро новые этапы',
      liveEmptyDescription: '',
    } } } as any, 'admin-1');
    const publicSettings = await service.getPublic();
    expect(publicSettings.settings.homepage.copy?.nextStageEmptyTitle).toBe('Скоро новые этапы');
    expect(publicSettings.settings.homepage.copy?.liveEmptyDescription).toBe('');
  });

  it('rejects unsupported keys, non-string text and oversized values', async () => {
    const { service, prisma } = makeService();
    for (const copy of [
      { unknown: 'Hidden injection' },
      { nextStageEmptyTitle: 42 },
      { nextStageEmptyTitle: 'a'.repeat(241) },
      { nextStageEmptyTitle: 'Bad\nline' },
    ]) {
      await expect(service.update({ homepage: { copy } } as any, 'admin-1')).rejects.toThrow(BadRequestException);
    }
    expect((prisma as any).siteSettings.upsert).not.toHaveBeenCalled();
  });
});


describe('Vehicle catalog CMS overlay safety', () => {
  function setup(){
    const prisma = {
      siteSettings: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockImplementation(async (args: any) => ({ id: 'default', ...args.create })),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    } as unknown as PrismaService;
    return {prisma,service:new SiteSettingsService(withSettingsTransaction(prisma))};
  }

  it('publishes only small edits and retains the immutable bundled car seed outside settings', async () => {
    const {prisma,service}=setup();
    const overlay={
      brands:[{id:'seed-brand:toyota',name:'Toyota USD',isActive:true}],
      models:[{id:'seed-model:toyota|camry',brandId:'seed-brand:toyota',name:'Camry',isActive:false,isArchived:true}],
    };
    const updated=await service.update({catalogs:{_revision:catalogRevision(null),vehicleDirectory:overlay}} as any,'admin-1');
    expect(updated.settings.catalogs.vehicleDirectory).toEqual(overlay);
    expect((prisma as any).siteSettings.upsert).toHaveBeenCalledTimes(1);
    (prisma as any).siteSettings.findUnique.mockResolvedValueOnce({catalogs:{vehicleDirectory:overlay}});
    const publicResult=await service.getPublic();
    expect(publicResult.settings.catalogs.vehicleDirectory).toEqual(overlay);
    expect((prisma as any).auditLog.create).toHaveBeenCalledTimes(1);
  });

  it('rejects malformed, duplicated and dangerous overlays before database writes', async () => {
    const {prisma,service}=setup();
    const valid={id:'custom-id',name:'Toyota',isActive:true};
    for(const value of [
      null,
      {brands:'wrong',models:[]},
      {brands:[],models:'wrong'},
      {brands:[valid,valid],models:[]},
      {brands:[{...valid,name:'\u0000bad'}],models:[]},
      {brands:[{...valid,isActive:true,isArchived:true}],models:[]},
      {brands:[],models:[{id:'model',name:'X',isActive:true}]},
      {brands:Array(10001).fill(valid),models:[]},
    ]){
      await expect(service.update({catalogs:{_revision:catalogRevision(null),vehicleDirectory:value}} as any,'admin-1')).rejects.toThrow(BadRequestException);
    }
    expect((prisma as any).siteSettings.upsert).not.toHaveBeenCalled();
    expect((prisma as any).auditLog.create).not.toHaveBeenCalled();
  });
});

describe('SiteSettingsService car catalog integrity on ADMIN save', () => {
 const setup=()=>{
  const prisma={
   siteSettings:{
    findUnique:jest.fn().mockResolvedValue(null),
    upsert:jest.fn().mockImplementation(async(args:any)=>({id:'default',...args.create})),
   },
   auditLog:{create:jest.fn().mockResolvedValue({})},
  } as unknown as PrismaService;
  return {prisma,service:new SiteSettingsService(withSettingsTransaction(prisma))};
 };

 it('rejects orphan override and ambiguous normalized make without persisting settings or audit',async()=>{
  const {prisma,service}=setup();
  for(const vehicleDirectory of [
   {brands:[],models:[{id:'model-one',brandId:'orphan',name:'Invalid',isActive:true}]},
   {brands:[{id:'new-make',name:'  tOYoTa ',isActive:true}],models:[]},
   {brands:[],models:[{id:'new-model',brandId:'seed-brand:toyota',name:'cAmRy',isActive:true}]},
  ]){
   await expect(service.update({catalogs:{_revision:catalogRevision(null),vehicleDirectory}} as any,'admin-1')).rejects.toThrow(BadRequestException);
  }
  expect(prisma.siteSettings.upsert).not.toHaveBeenCalled();
  expect(prisma.auditLog.create).not.toHaveBeenCalled();
 });

 it('persists a coherent new make and model with stable IDs and audit record',async()=>{
  const {prisma,service}=setup();
  const vehicleDirectory={
   brands:[{id:'new-make',name:'USD Demo Cars',isActive:true}],
   models:[{id:'new-model',brandId:'new-make',name:'Demo 2026',isActive:true}],
  };
  const result=await service.update({catalogs:{_revision:catalogRevision(null),vehicleDirectory}} as any,'admin-1');
  expect(result.success).toBe(true);
  expect((prisma as any).siteSettings.upsert.mock.calls[0][0].create.catalogs.vehicleDirectory).toEqual(vehicleDirectory);
  expect(prisma.auditLog.create).toHaveBeenCalledTimes(1);
 });
});

describe('vehicle directory concurrent admin saves',()=>{
 it('rejects a second stale catalog editor instead of silently overwriting their colleague',async()=>{
  let row:any=null;
  const prisma={
   siteSettings:{
    findUnique:jest.fn().mockImplementation(async()=>row),
    upsert:jest.fn().mockImplementation(async(args:any)=>{row={id:'default',...args.create};return row}),
   },
   auditLog:{create:jest.fn().mockResolvedValue({})},
  } as unknown as PrismaService;
  const service=new SiteSettingsService(withSettingsTransaction(prisma));
  const stale=(await service.getAdmin()).settings.catalogs._revision;
  const first={brands:[{id:'admin-a',name:'USD Car One',isActive:true}],models:[]};
  const second={brands:[{id:'admin-b',name:'USD Car Two',isActive:true}],models:[]};
  await service.update({catalogs:{_revision:stale,vehicleDirectory:first}} as any,'admin-a');
  await expect(service.update({catalogs:{_revision:stale,vehicleDirectory:second}} as any,'admin-b')).rejects.toThrow(ConflictException);
  expect((prisma as any).siteSettings.upsert).toHaveBeenCalledTimes(1);
  expect(row.catalogs.vehicleDirectory).toEqual(first);
  expect((prisma as any).auditLog.create).toHaveBeenCalledTimes(1);
 });
 it('accepts the second admin after refreshing the revision and rebasing edits',async()=>{
  let row:any=null;
  const prisma={
   siteSettings:{findUnique:jest.fn().mockImplementation(async()=>row),
    upsert:jest.fn().mockImplementation(async(args:any)=>{row={id:'default',...args.create};return row})},
   auditLog:{create:jest.fn().mockResolvedValue({})},
  } as unknown as PrismaService;
  const service=new SiteSettingsService(withSettingsTransaction(prisma));
  const firstRev=(await service.getAdmin()).settings.catalogs._revision;
  await service.update({catalogs:{_revision:firstRev,vehicleDirectory:{brands:[{id:'first',name:'USD First',isActive:true}],models:[]}}} as any,'admin-a');
  const newRev=(await service.getAdmin()).settings.catalogs._revision;
  expect(newRev).not.toEqual(firstRev);
  const combined={brands:[{id:'first',name:'USD First',isActive:true},{id:'second',name:'USD Second',isActive:true}],models:[]};
  await service.update({catalogs:{_revision:newRev,vehicleDirectory:combined}} as any,'admin-b');
  expect(row.catalogs.vehicleDirectory).toEqual(combined);
 });
});

describe('speech alias CMS roundtrip',()=>{
 it('persists custom alias lists and returns them through the public directory without changing car names',async()=>{
  let row:any=null;
  const prisma={siteSettings:{findUnique:jest.fn().mockImplementation(async()=>row),upsert:jest.fn().mockImplementation(async(args:any)=>{row={id:'default',...args.create};return row})},auditLog:{create:jest.fn().mockResolvedValue({})}} as unknown as PrismaService;
  const service=new SiteSettingsService(withSettingsTransaction(prisma));
  const revision=(await service.getAdmin()).settings.catalogs._revision;
  const vehicleDirectory={brands:[{id:'seed-brand:bmw',name:'BMW',isActive:true,aliases:['бэха','бумер']}],models:[]};
  await service.update({catalogs:{_revision:revision,vehicleDirectory}} as any,'admin-1');
  expect((await service.getPublic()).settings.catalogs.vehicleDirectory).toEqual(vehicleDirectory);
  expect(prisma.auditLog.create).toHaveBeenCalledTimes(1);
 });
});
