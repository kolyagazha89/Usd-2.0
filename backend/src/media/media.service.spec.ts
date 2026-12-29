import {createHash} from 'node:crypto';
import { jest } from '@jest/globals';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { MediaTargetType } from '../generated/prisma/enums';
import { MediaService } from './media.service';

describe('MediaService media library', () => {
  let prisma: any;
  let service: MediaService;
  const originalFetch = global.fetch;

  beforeEach(() => {
    prisma = {
      mediaUpload: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn(),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      siteSettings: { findUnique: jest.fn().mockResolvedValue({registration:{fullTeamManagement:true}}) },
      teamPost: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null), findUnique: jest.fn().mockResolvedValue(null) },
      participant: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      participantMergeRedirect:{findUnique:jest.fn().mockResolvedValue(null),findMany:jest.fn().mockResolvedValue([])},
      car: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      auditLog: { create: jest.fn().mockResolvedValue({ id: 'audit-1' }) },
      $transaction: jest.fn(async (callback: (tx: any) => Promise<unknown>) => callback(prisma)),
      $executeRaw:jest.fn(async()=>0),
    };
    service = new MediaService(prisma);
    (service as any).presignedUrl = jest.fn(() => 'https://storage.example/signed');
    global.fetch = jest.fn(async () => ({ ok: true, status: 204 } as Response)) as typeof fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it.each(['legal-document-privacyPolicy-existing', 'rules-draft-existing'])(
    'blocks delegated signed-view access to protected document %s', async targetId => {
      prisma.mediaUpload.findFirst.mockResolvedValue({objectKey:'private-document',contentType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
      await expect(service.getSignedViewUrl('staff','PARTICIPANT',MediaTargetType.SITE_ASSET,targetId,true))
        .rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.mediaUpload.findFirst).not.toHaveBeenCalled();
      await expect(service.getSignedViewUrl('admin','ADMIN',MediaTargetType.SITE_ASSET,targetId))
        .resolves.toMatchObject({success:true});
    });

  it.each(['legal-document-privacyPolicy-existing', 'rules-draft-existing'])(
    'requires a fresh target ID for document replacement %s', async targetId => {
      prisma.mediaUpload.findFirst.mockResolvedValue({id:'completed-document'});
      await expect(service.prepare('admin','ADMIN',MediaTargetType.SITE_ASSET,targetId,'application/vnd.openxmlformats-officedocument.wordprocessingml.document'))
        .rejects.toBeInstanceOf(ConflictException);
      await expect(service.prepare('staff','PARTICIPANT',MediaTargetType.SITE_ASSET,targetId,'application/vnd.openxmlformats-officedocument.wordprocessingml.document',true))
        .rejects.toBeInstanceOf(ConflictException);
      prisma.mediaUpload.findFirst.mockResolvedValue(null);
      prisma.mediaUpload.create=jest.fn().mockResolvedValue({});
      (service as any).objectUrl=jest.fn(()=> 'https://storage.example/file');
      await expect(service.prepare('admin','ADMIN',MediaTargetType.SITE_ASSET,targetId+'-next','application/vnd.openxmlformats-officedocument.wordprocessingml.document'))
        .resolves.toMatchObject({uploadToken:expect.any(String)});
      expect(prisma.mediaUpload.create).toHaveBeenCalledTimes(1);
    });

  it('rejects a second staging token for the same document inside the completion lock', async () => {
    const targetId='legal-document-privacyPolicy-existing';
    const contentType='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    (service as any).findUpload=jest.fn(async()=>({id:'pending-id',userId:'admin',targetType:MediaTargetType.SITE_ASSET,targetId,contentType,completedAt:null,expiresAt:new Date(Date.now()+60_000),objectKey:'staging-key'}));
    (service as any).headObject=jest.fn(async()=>({size:4,contentType}));
    (service as any).readStagedUpload=jest.fn(async()=>Buffer.from('DOCX'));
    (service as any).validateDocxSignature=jest.fn();
    (service as any).objectUrl=jest.fn(()=> 'https://storage.example/file');
    prisma.mediaUpload.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({id:'winner'});
    prisma.mediaUpload.updateMany=jest.fn();
    await expect(service.complete('admin','ADMIN','valid-token')).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.$executeRaw).toHaveBeenCalled();
    expect(prisma.mediaUpload.updateMany).not.toHaveBeenCalled();
  });

  it('does not complete a generic site upload after delegated create permission is revoked', async () => {
    (service as any).findUpload=jest.fn(async()=>({id:'pending-id',userId:'staff',targetType:MediaTargetType.SITE_ASSET,targetId:'site-banner',contentType:'image/png',completedAt:null,expiresAt:new Date(Date.now()+60_000),objectKey:'staging-key'}));
    await expect(service.complete('staff','PARTICIPANT','valid-token',false)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.uploadThroughApi('staff','PARTICIPANT','valid-token',Buffer.from([137,80,78,71]),'image/png',false)).rejects.toBeInstanceOf(ForbiddenException);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it.each(['ready','revoked','replaced','deleted'])('HEAD revalidates the selected participant upload without a storage GET (%s)',async change=>{
    const legal={legalApproved:true,legalVersion:'1',documents:{photoProfileConsent:{targetId:'legal-document-photoProfileConsent-test',url:'/doc'}}};
    let allowed=true;
    let selected:any={id:'old-upload',objectKey:'old-key',contentType:'image/png'};
    prisma.siteSettings.findUnique.mockResolvedValue({legal});
    prisma.participant.findFirst=jest.fn(async()=>({isPublic:allowed,publicationConsentAt:new Date(),publicationConsentVersion:'publication-v1@legal-document-photoProfileConsent-test',publicationConsent:{identity:true,profilePhoto:true}}));
    prisma.mediaUpload.findFirst.mockImplementation(async()=>selected);
    global.fetch=jest.fn(async()=>{
      if(change==='revoked')allowed=false;
      if(change==='replaced')selected={id:'new-upload',objectKey:'new-key',contentType:'image/png'};
      if(change==='deleted')selected=null;
      return new Response(null,{status:200,headers:{'content-length':String(10*1024*1024)}});
    }) as typeof fetch;
    const pending=service.getPublicMediaMetadata(MediaTargetType.PARTICIPANT_PHOTO,'person');
    if(change==='ready')await expect(pending).resolves.toEqual({length:10*1024*1024,contentType:'image/png'});
    else await expect(pending).rejects.toBeInstanceOf(change==='revoked'?ForbiddenException:NotFoundException);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(global.fetch).toHaveBeenCalledWith(expect.any(String),expect.objectContaining({method:'HEAD'}));
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
  });

  const failedRevocableReads=(['HEAD','GET'] as const).flatMap(method=>
    (['unchanged','revoked','replaced','deleted'] as const).flatMap(change=>
      (['missing','oversize','unavailable'] as const).map(failure=>({method,change,failure}))));
  it.each(failedRevocableReads)('rechecks authority even on $method storage failure ($change, $failure)',async ({method,change,failure})=>{
    const legal={legalApproved:true,legalVersion:'1',documents:{photoProfileConsent:{targetId:'legal-document-photoProfileConsent-test',url:'/doc'}}};
    let allowed=true;
    let selected:any={id:'old-upload',objectKey:'old-key',contentType:'image/png'};
    prisma.siteSettings.findUnique.mockResolvedValue({legal});
    prisma.participant.findFirst=jest.fn(async()=>({isPublic:allowed,publicationConsentAt:new Date(),publicationConsentVersion:'publication-v1@legal-document-photoProfileConsent-test',publicationConsent:{identity:true,profilePhoto:true}}));
    prisma.mediaUpload.findFirst.mockImplementation(async()=>selected);
    global.fetch=jest.fn(async()=>{
      if(change==='revoked')allowed=false;
      if(change==='replaced')selected={id:'new-upload',objectKey:'new-key',contentType:'image/png'};
      if(change==='deleted')selected=null;
      return failure==='oversize'?new Response(null,{status:200,headers:{'content-length':'10485761'}}):new Response(null,{status:failure==='missing'?404:503});
    }) as typeof fetch;
    const pending=method==='HEAD'?service.getPublicMediaMetadata(MediaTargetType.PARTICIPANT_PHOTO,'person'):service.getPublicMediaFile(MediaTargetType.PARTICIPANT_PHOTO,'person');
    const expected=change==='revoked'?{status:403,message:'Публичное фото участника недоступно'}:
      change==='replaced'||change==='deleted'?{status:404,message:'Фотография не найдена'}:
      failure==='missing'?{status:404,message:'Медиафайл не найден в хранилище'}:
      failure==='oversize'?{status:400,message:'Некорректный размер медиафайла'}:
      {status:503,message:'Временная ошибка чтения медиафайла'};
    await expect(pending).rejects.toMatchObject(expected);
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    expect(global.fetch).toHaveBeenCalledTimes(failure==='unavailable'?2:1);
    expect(global.fetch).toHaveBeenLastCalledWith(expect.any(String),expect.objectContaining({method}));
  });

  it('does not probe storage for a participant already private or an unsupported proof',async()=>{
    prisma.siteSettings.findUnique.mockResolvedValue({legal:{}});
    prisma.participant.findFirst=jest.fn().mockResolvedValue(null);
    await expect(service.getPublicMediaMetadata(MediaTargetType.PARTICIPANT_PHOTO,'person')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.getPublicMediaMetadata(MediaTargetType.EXTERNAL_ACHIEVEMENT_PROOF,'proof')).rejects.toBeInstanceOf(ForbiddenException);
    expect(global.fetch).not.toHaveBeenCalled();expect(prisma.mediaUpload.findFirst).not.toHaveBeenCalled();
  });

  it.each([404,503])('HEAD respects bounded retry and missing status %s without any GET',async status=>{
    prisma.siteSettings.findUnique.mockResolvedValue({legal:{legalApproved:true,legalVersion:'1',documents:{photoProfileConsent:{targetId:'legal-document-photoProfileConsent-car',url:'/doc'}}}});
    prisma.car.findFirst=jest.fn().mockResolvedValue({participant:{isPublic:true,publicationConsentAt:new Date(),publicationConsentVersion:'publication-v1@legal-document-photoProfileConsent-car',publicationConsent:{identity:true,car:true,carPhoto:true}}});
    prisma.mediaUpload.findFirst.mockResolvedValue({id:'car-upload',objectKey:'key',contentType:'image/png'});
    global.fetch=jest.fn(async()=>new Response(null,{status})) as typeof fetch;
    await expect(service.getPublicMediaMetadata(MediaTargetType.CAR_PHOTO,'car')).rejects.toMatchObject({status});
    expect(global.fetch).toHaveBeenCalledTimes(status===404?1:2);
    expect(global.fetch).toHaveBeenLastCalledWith(expect.any(String),expect.objectContaining({method:'HEAD'}));
  });

  it.each(['0','10485761','-1','NaN'])('rejects impossible HEAD metadata length %s without buffering',async length=>{
    prisma.siteSettings.findUnique.mockResolvedValue({legal:{legalApproved:true,legalVersion:'1',documents:{photoProfileConsent:{targetId:'legal-document-photoProfileConsent-car',url:'/doc'}}}});
    prisma.car.findFirst=jest.fn().mockResolvedValue({participant:{isPublic:true,publicationConsentAt:new Date(),publicationConsentVersion:'publication-v1@legal-document-photoProfileConsent-car',publicationConsent:{identity:true,car:true,carPhoto:true}}});
    prisma.mediaUpload.findFirst.mockResolvedValue({id:'car-upload',objectKey:'key',contentType:'image/png'});
    global.fetch=jest.fn(async()=>new Response(null,{status:200,headers:{'content-length':length}})) as typeof fetch;
    await expect(service.getPublicMediaMetadata(MediaTargetType.CAR_PHOTO,'car')).rejects.toMatchObject({status:400});
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('falls back to bounded GET only when HEAD cannot establish the decoded length',async()=>{
    prisma.siteSettings.findUnique.mockResolvedValue({legal:{legalApproved:true,legalVersion:'1',documents:{photoProfileConsent:{targetId:'legal-document-photoProfileConsent-car',url:'/doc'}}}});
    prisma.car.findFirst=jest.fn().mockResolvedValue({participant:{isPublic:true,publicationConsentAt:new Date(),publicationConsentVersion:'publication-v1@legal-document-photoProfileConsent-car',publicationConsent:{identity:true,car:true,carPhoto:true}}});
    prisma.mediaUpload.findFirst.mockResolvedValue({id:'car-upload',objectKey:'key',contentType:'image/png'});
    global.fetch=jest.fn(async (_url:unknown,init?:RequestInit)=>init?.method==='HEAD'?new Response(null,{status:200}):new Response(Buffer.from('test'),{status:200})) as typeof fetch;
    await expect(service.getPublicMediaMetadata(MediaTargetType.CAR_PHOTO,'car')).resolves.toEqual({length:4,contentType:'image/png'});
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(global.fetch).toHaveBeenLastCalledWith(expect.any(String),expect.objectContaining({method:'GET'}));
  });

  it('rejects unsupported public proof targets before any authority, upload or storage query', async () => {
    await expect(service.getPublicMediaFile('EXTERNAL_ACHIEVEMENT_PROOF','proof-id')).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.siteSettings.findUnique).not.toHaveBeenCalled();
    expect(prisma.mediaUpload.findFirst).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('blocks direct access to a legal DOCX until it is attached and approved', async () => {
    const targetId = 'legal-document-privacyPolicy-random-id';
    prisma.siteSettings.findUnique.mockResolvedValue({
      legal: { legalApproved: false, documents: { privacyPolicy: { targetId } } },
    });

    await expect(service.getPublicMediaFile(MediaTargetType.SITE_ASSET, targetId))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.mediaUpload.findFirst).not.toHaveBeenCalled();
  });

  it('blocks legal DOCX that is not attached to the approved version', async () => {
    const targetId = 'legal-document-privacyPolicy-random-id';
    prisma.siteSettings.findUnique.mockResolvedValue({
      legal: { legalApproved: true, documents: {} },
    });

    await expect(service.getPublicMediaFile(MediaTargetType.SITE_ASSET, targetId))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.mediaUpload.findFirst).not.toHaveBeenCalled();
  });

  it('keeps new editorial covers and article photos private until publication and after withdrawal', async () => {
    const id='news-id';
    const targetId='rules-draft-editorial-'+createHash('sha256').update(id).digest('hex').slice(0,32)+'-11111111-2222-4333-8444-555555555555';
    const draft={id,isPublished:false,body:'Caption',blocks:[{kind:'image',assetId:targetId,alt:'View',caption:'Caption'}]};
    prisma.siteSettings.findUnique.mockResolvedValue({news:[draft]});
    await expect(service.getPublicMediaFile(MediaTargetType.SITE_ASSET,targetId)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.getSignedPublicMediaUrl(MediaTargetType.SITE_ASSET,targetId)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.getSignedViewUrl('staff','ADMIN',MediaTargetType.SITE_ASSET,targetId)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.getPrivateMediaFile('member','PARTICIPANT',MediaTargetType.SITE_ASSET,targetId,true)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.prepare('member','PARTICIPANT',MediaTargetType.SITE_ASSET,targetId,'image/png',true)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.mediaUpload.findFirst).not.toHaveBeenCalled();
    prisma.mediaUpload.findFirst.mockResolvedValue({objectKey:'private-object',contentType:'image/png'});
    global.fetch=jest.fn(async()=>new Response(new Uint8Array([0x89,0x50,0x4e,0x47]),{status:200})) as typeof fetch;
    await expect(service.getPrivateMediaFile('staff','ADMIN',MediaTargetType.SITE_ASSET,targetId)).resolves.toMatchObject({contentType:'image/png'});
    prisma.siteSettings.findUnique.mockResolvedValue({news:[{...draft,isPublished:true}]});
    await expect(service.getPublicMediaFile(MediaTargetType.SITE_ASSET,targetId)).resolves.toMatchObject({contentType:'image/png'});
    prisma.siteSettings.findUnique.mockResolvedValue({news:[draft]});
    await expect(service.getPublicMediaFile(MediaTargetType.SITE_ASSET,targetId)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('serves a configured Market color photo only for a currently active matching SKU and blocks deleting its reference',async()=>{
    const oldFlag=process.env.USD_MARKET_PILOT_ENABLED;
    process.env.USD_MARKET_PILOT_ENABLED='true';
    try {
      const id='12345678-2222-4333-8444-555555555555';
      const targetId='market-product-'+id+'-98765432-2222-4333-8444-555555555555';
      const upload={targetType:MediaTargetType.SITE_ASSET,targetId,completedAt:new Date(),objectKey:'color-photo',contentType:'image/png'};
      const product={coverUpload:null,variants:[{color:'Deep   Blue',size:'M'}],colorMedia:[{colorKey:'deep blue',photoUpload:upload}]};
      prisma.marketProduct={findFirst:jest.fn().mockResolvedValue(null),findMany:jest.fn().mockResolvedValue([])};
      prisma.$queryRaw=jest.fn().mockResolvedValueOnce([{present:true}]).mockResolvedValueOnce([{targetId}])
        .mockResolvedValueOnce([{present:true}]).mockResolvedValueOnce([{targetId}]);
      await expect(service.getPublicMediaFile(MediaTargetType.SITE_ASSET,targetId)).rejects.toBeInstanceOf(NotFoundException);
      prisma.marketProduct.findFirst.mockResolvedValue(product);
      global.fetch=jest.fn(async()=>new Response(new Uint8Array([0x89,0x50,0x4e,0x47]),{status:200})) as typeof fetch;
      await expect(service.getPublicMediaFile(MediaTargetType.SITE_ASSET,targetId)).resolves.toMatchObject({contentType:'image/png'});
      prisma.marketProduct.findFirst.mockResolvedValue({...product,variants:[{color:'Red',size:'M'}]});
      await expect(service.getPublicMediaFile(MediaTargetType.SITE_ASSET,targetId)).rejects.toBeInstanceOf(NotFoundException);
      prisma.marketProduct.findFirst.mockResolvedValue({...product,variants:[],coverUpload:upload});
      await expect(service.getPublicMediaFile(MediaTargetType.SITE_ASSET,targetId)).resolves.toMatchObject({contentType:'image/png'});
      prisma.marketProduct.findFirst.mockResolvedValue(null);
      prisma.mediaUpload.findMany.mockResolvedValue([upload]);
      await expect(service.listMediaLibrary('ADMIN')).resolves.toMatchObject({items:[{targetId,isReferenced:true,canDelete:false}]});
      await expect(service.deleteMediaAsset('staff','ADMIN',MediaTargetType.SITE_ASSET,targetId)).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(4);
      expect(prisma.mediaUpload.deleteMany).not.toHaveBeenCalled();
    } finally {
      if(oldFlag===undefined)delete process.env.USD_MARKET_PILOT_ENABLED;
      else process.env.USD_MARKET_PILOT_ENABLED=oldFlag;
    }
  });

  it('never exposes public participant or car photo without separate permissions', async () => {
    prisma.siteSettings.findUnique.mockResolvedValue({ legal: { legalApproved: true, legalVersion: '1.5', documents: { photoProfileConsent: { targetId: 'legal-document-photoProfileConsent-current', url: 'https://example.org/photo-profile.docx' } } } });
    prisma.participant.findFirst = jest.fn().mockResolvedValue({ id: 'person', isPublic: true });
    await expect(service.getPublicMediaFile(MediaTargetType.PARTICIPANT_PHOTO, 'person'))
      .rejects.toBeInstanceOf(ForbiddenException);
    prisma.car.findFirst = jest.fn().mockResolvedValue({
      id: 'car', isPublic: true, participant: { isPublic: true },
    });
    await expect(service.getPublicMediaFile(MediaTargetType.CAR_PHOTO, 'car'))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.car.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({id:'car',isActive:true,isPublic:true}),
    }));
    expect(prisma.mediaUpload.findFirst).not.toHaveBeenCalled();
  });

  it('keeps original public participant photo working when a merged profile was hidden',async()=>{
    prisma.siteSettings.findUnique.mockResolvedValue({ legal: { legalApproved: true, legalVersion: '1.5', documents: { photoProfileConsent: { targetId: 'legal-document-photoProfileConsent-current', url: 'https://example.org/photo-profile.docx' } } } });
    prisma.participantMergeRedirect={findUnique:jest.fn(async()=>({target:{
      isPublic:true, publicationConsentAt:new Date(),publicationConsentVersion:'publication-v1.5@legal-document-photoProfileConsent-current',
      publicationConsent:{identity:true,profilePhoto:true},
    }}))};
    prisma.participant.findFirst=jest.fn(async()=>null);
    prisma.mediaUpload.findFirst.mockResolvedValue({objectKey:'original-avatar-key',contentType:'image/png'});
    global.fetch=jest.fn(async()=>new Response(Buffer.from([137,80,78,71]),{
      status:200,headers:{'content-type':'image/png'},
    })) as typeof fetch;
    const photo=await service.getPublicMediaFile(MediaTargetType.PARTICIPANT_PHOTO,'old-profile');
    expect(photo.contentType).toBe('image/png');
    expect(prisma.mediaUpload.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where:{targetType:MediaTargetType.PARTICIPANT_PHOTO,targetId:'old-profile',completedAt:{not:null}},
    }));
    expect(prisma.participantMergeRedirect.findUnique).toHaveBeenCalledWith({
      where:{sourceId:'old-profile'},select:{target:{select:{
        isPublic:true,publicationConsent:true,publicationConsentAt:true,publicationConsentVersion:true,publicationRestrictions:true,
      }}},
    });
  });

  it.each(['revoked','replaced','deleted'])('never returns buffered public participant bytes after %s',async change=>{
    const legal={legalApproved:true,legalVersion:'1',documents:{photoProfileConsent:{targetId:'legal-document-photoProfileConsent-test',url:'/doc'}}};
    let allowed=true;
    let selected:any={id:'old-upload',objectKey:'old-key',contentType:'image/png'};
    prisma.siteSettings.findUnique.mockResolvedValue({legal});
    prisma.participant.findFirst=jest.fn(async()=>({isPublic:allowed,publicationConsentAt:new Date(),publicationConsentVersion:'publication-v1@legal-document-photoProfileConsent-test',publicationConsent:{identity:true,profilePhoto:true}}));
    prisma.mediaUpload.findFirst.mockImplementation(async()=>selected);
    let resolveRead!: (value:Buffer)=>void;
    let started!: ()=>void;
    const reading=new Promise<void>(resolve=>{started=resolve});
    (service as any).readStoredMedia=jest.fn(()=>new Promise<Buffer>(resolve=>{resolveRead=resolve;started()}));
    const pending=service.getPublicMediaFile(MediaTargetType.PARTICIPANT_PHOTO,'person');
    await reading;
    if(change==='revoked') allowed=false;
    if(change==='replaced') selected={id:'new-upload',objectKey:'new-key',contentType:'image/png'};
    if(change==='deleted') selected=null;
    resolveRead(Buffer.from('OLD BYTES'));
    await expect(pending).rejects.toBeInstanceOf(change==='revoked'?ForbiddenException:NotFoundException);
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
  });

  it('never exposes an alias photo if the canonical profile is private',async()=>{
    prisma.participantMergeRedirect={findUnique:jest.fn(async()=>({target:{isPublic:false}}))};
    prisma.participant.findFirst=jest.fn(async()=>null);
    await expect(service.getPublicMediaFile(MediaTargetType.PARTICIPANT_PHOTO,'old-profile'))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.mediaUpload.findFirst).not.toHaveBeenCalled();
  });

  it('rechecks car consent after a buffered read',async()=>{
    prisma.siteSettings.findUnique.mockResolvedValue({legal:{legalApproved:true,legalVersion:'1',documents:{photoProfileConsent:{targetId:'legal-document-photoProfileConsent-car',url:'/doc'}}}});
    prisma.car.findFirst=jest.fn().mockResolvedValue({participant:{isPublic:true,publicationConsentAt:new Date(),publicationConsentVersion:'publication-v1@legal-document-photoProfileConsent-car',publicationConsent:{identity:true,car:true,carPhoto:true}}});
    prisma.mediaUpload.findFirst.mockResolvedValue({id:'car-upload',objectKey:'private',contentType:'image/png'});
    (service as any).readStoredMedia=jest.fn(async()=>{prisma.car.findFirst.mockResolvedValue(null);return Buffer.from('old');});
    await expect(service.getPublicMediaFile(MediaTargetType.CAR_PHOTO,'car')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lets the canonical owner read (but not upload to) an old archived avatar reference',async()=>{
    prisma.participantMergeRedirect={findUnique:jest.fn(async()=>({targetId:'current-profile'}))};
    prisma.participant.findFirst=jest.fn(async({where}:any)=>
      where.id==='current-profile'&&where.user?.id==='current-user'?{id:'current-profile'}:null);
    prisma.mediaUpload.findFirst.mockResolvedValue({objectKey:'original-avatar-key',contentType:'image/png'});
    global.fetch=jest.fn(async()=>new Response(Buffer.from([137,80,78,71]),{
      status:200,headers:{'content-type':'image/png'},
    })) as typeof fetch;
    const photo=await service.getPrivateMediaFile('current-user','PARTICIPANT',MediaTargetType.PARTICIPANT_PHOTO,'old-profile');
    expect(photo.contentType).toBe('image/png');
    await expect(service.prepare('current-user','PARTICIPANT',MediaTargetType.PARTICIPANT_PHOTO,'old-profile','image/png'))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('never allows deletion of merged-source avatar media needed by historic links',async()=>{
    prisma.participantMergeRedirect.findUnique.mockResolvedValue({targetId:'canonical'});
    prisma.mediaUpload.findMany.mockResolvedValue([{id:'historic-photo',objectKey:'historic-object',contentType:'image/png'}]);
    await expect(service.deleteMediaAsset('admin','ADMIN',MediaTargetType.PARTICIPANT_PHOTO,'old-profile'))
      .rejects.toBeInstanceOf(ConflictException);
    expect(prisma.mediaUpload.deleteMany).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('marks merged-source media as not deletable in the ADMIN library',async()=>{
    prisma.participantMergeRedirect.findMany.mockResolvedValue([{sourceId:'old-profile'}]);
    prisma.mediaUpload.findMany.mockResolvedValue([{
      id:'historic',targetType:MediaTargetType.PARTICIPANT_PHOTO,targetId:'old-profile',
      contentType:'image/jpeg',completedAt:new Date(),createdAt:new Date(),objectKey:'object',
    }]);
    const result=await service.listMediaLibrary('ADMIN');
    expect(result.items[0]).toMatchObject({isReferenced:true,canDelete:false});
  });

  it('rejects preparing a new avatar upload for a merged source even for ADMIN',async()=>{
    prisma.participantMergeRedirect.findUnique.mockResolvedValue({sourceId:'old-profile'});
    prisma.mediaUpload.create=jest.fn();
    await expect(service.prepare('admin','ADMIN',MediaTargetType.PARTICIPANT_PHOTO,'old-profile','image/png'))
      .rejects.toBeInstanceOf(ConflictException);
    expect(prisma.mediaUpload.create).not.toHaveBeenCalled();
  });

  it('rechecks aliases under the shared lock after S3 publication, not only before',async()=>{
    prisma.participantMergeRedirect.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({sourceId:'old-profile'});
    prisma.mediaUpload.findUnique=jest.fn().mockResolvedValue({
      id:'upload',userId:'admin',targetType:MediaTargetType.PARTICIPANT_PHOTO,
      targetId:'old-profile',contentType:'image/png',objectKey:'staged-photo',
      expiresAt:new Date(Date.now()+60_000),completedAt:null,
    });
    prisma.mediaUpload.updateMany=jest.fn();
    prisma.participant.update=jest.fn();
    (service as any).headObject=jest.fn(async()=>({size:8,contentType:'image/png'}));
    (service as any).readStagedUpload=jest.fn(async()=>Buffer.from([137,80,78,71,13,10,26,10]));
    (service as any).validateImageSignature=jest.fn();
    (service as any).objectUrl=jest.fn(()=>'/media/private-file/PARTICIPANT_PHOTO/old-profile');
    (service as any).deleteStoredObjects=jest.fn(async()=>{});
    await expect(service.complete('admin','ADMIN','synthetic-upload-token'))
      .rejects.toBeInstanceOf(ConflictException);
    expect(prisma.participantMergeRedirect.findUnique).toHaveBeenCalledTimes(2);
    expect(prisma.$executeRaw).toHaveBeenCalled();
    expect(prisma.mediaUpload.updateMany).not.toHaveBeenCalled();
    expect(prisma.participant.update).not.toHaveBeenCalled();
    expect((service as any).deleteStoredObjects).toHaveBeenCalledWith([expect.stringMatching(/-published-/)]);
  });

  it('rejects an in-flight photo completion if the target became a merged alias before the commit',async()=>{
    prisma.participantMergeRedirect.findUnique.mockResolvedValue({sourceId:'old-profile'});
    prisma.mediaUpload.findUnique=jest.fn().mockResolvedValue({
      id:'upload',userId:'admin',targetType:MediaTargetType.PARTICIPANT_PHOTO,
      targetId:'old-profile',contentType:'image/png',objectKey:'staged-photo',
      expiresAt:new Date(Date.now()+60_000),completedAt:null,
    });
    prisma.mediaUpload.updateMany=jest.fn().mockResolvedValue({count:1});
    prisma.participant.update=jest.fn();
    (service as any).headObject=jest.fn(async()=>({size:8,contentType:'image/png'}));
    (service as any).readStagedUpload=jest.fn(async()=>Buffer.from([137,80,78,71,13,10,26,10]));
    (service as any).validateImageSignature=jest.fn();
    (service as any).deleteStoredObjects=jest.fn(async()=>{});
    await expect(service.complete('admin','ADMIN','synthetic-upload-token'))
      .rejects.toBeInstanceOf(ConflictException);
    expect(prisma.mediaUpload.updateMany).not.toHaveBeenCalled();
    expect(prisma.participant.update).not.toHaveBeenCalled();
  });

  it('never serves an unauthorized private participant photo', async () => {
    prisma.participant.findFirst = jest.fn().mockResolvedValue(null);
    await expect(service.getPrivateMediaFile('other-user', 'PARTICIPANT', MediaTargetType.PARTICIPANT_PHOTO, 'participant-1'))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('keeps foreign private participant and car photos blocked even with delegated media permission',async()=>{
    prisma.participant.findFirst=jest.fn().mockResolvedValue(null);
    prisma.car.findFirst=jest.fn().mockResolvedValue(null);
    await expect(service.getPrivateMediaFile('staff','PARTICIPANT',MediaTargetType.PARTICIPANT_PHOTO,'foreign',true)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.getPrivateMediaFile('staff','PARTICIPANT',MediaTargetType.CAR_PHOTO,'foreign-car',true)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.mediaUpload.findFirst).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('serves authorized private media through the API without exposing a signed S3 URL', async () => {
    prisma.mediaUpload.findFirst.mockResolvedValue({ objectKey: 'private-key', contentType: 'image/png' });
    global.fetch = jest.fn(async () => new Response(Buffer.from([0x89,0x50,0x4e,0x47]), {
      status: 200,
      headers: { 'content-type':'image/png' },
    })) as typeof fetch;
    const result = await service.getPrivateMediaFile('admin-user', 'ADMIN', MediaTargetType.SITE_ASSET, 'logo');
    expect(result.contentType).toBe('image/png');
    expect(result.body).toEqual(Buffer.from([0x89,0x50,0x4e,0x47]));
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('requires ADMIN to list the unified media library', async () => {
    await expect(service.listMediaLibrary('PARTICIPANT')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lists only the latest version per target and marks referenced site assets', async () => {
    prisma.mediaUpload.findMany.mockResolvedValue([
      { id: 'latest', targetType: MediaTargetType.SITE_ASSET, targetId: 'branding-logoUrl', contentType: 'image/png', completedAt: new Date('2026-10-13T12:00:00Z'), createdAt: new Date(), objectKey: 'new-key' },
      { id: 'old', targetType: MediaTargetType.SITE_ASSET, targetId: 'branding-logoUrl', contentType: 'image/png', completedAt: new Date('2026-10-12T12:00:00Z'), createdAt: new Date(), objectKey: 'old-key' },
      { id: 'participant', targetType: MediaTargetType.PARTICIPANT_PHOTO, targetId: 'participant-1', contentType: 'image/jpeg', completedAt: new Date(), createdAt: new Date(), objectKey: 'participant-key' },
    ]);
    prisma.siteSettings.findUnique.mockResolvedValue({
      branding: { logoUrl: 'https://app.example/media/public-file/SITE_ASSET/branding-logoUrl' },
    });

    const result = await service.listMediaLibrary('ADMIN');

    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toMatchObject({ id: 'latest', targetId: 'branding-logoUrl', isReferenced: true, canDelete: false });
    expect(result.items[1]).toMatchObject({ id: 'participant', targetType: MediaTargetType.PARTICIPANT_PHOTO, canDelete: true });
  });

  it('prevents deletion of site assets that are referenced by settings', async () => {
    prisma.mediaUpload.findMany.mockResolvedValue([
      { id: 'upload-1', objectKey: 'logo-key', contentType: 'image/png' },
    ]);
    prisma.siteSettings.findUnique.mockResolvedValue({
      branding: { logoUrl: 'https://app.example/media/public-file/SITE_ASSET/branding-logoUrl' },
    });

    await expect(service.deleteMediaAsset('admin-1', 'ADMIN', MediaTargetType.SITE_ASSET, 'branding-logoUrl'))
      .rejects.toBeInstanceOf(ConflictException);
    expect(global.fetch).not.toHaveBeenCalled();
    expect(prisma.mediaUpload.deleteMany).not.toHaveBeenCalled();
  });

  it('clears participant photo references and audits media deletion', async () => {
    prisma.mediaUpload.findMany.mockResolvedValue([
      { id: 'upload-1', objectKey: 'photo-key', contentType: 'image/jpeg' },
    ]);

    const result = await service.deleteMediaAsset('admin-1', 'ADMIN', MediaTargetType.PARTICIPANT_PHOTO, 'participant-1');

    expect(prisma.participant.updateMany).toHaveBeenCalledWith({
      where: { id: 'participant-1' },
      data: { photoUrl: null },
    });
    expect(prisma.mediaUpload.deleteMany).toHaveBeenCalledWith({
      where: { targetType: MediaTargetType.PARTICIPANT_PHOTO, targetId: 'participant-1', completedAt: { not: null } },
    });
    expect(prisma.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'MEDIA_ASSET_DELETED', entityId: 'participant-1' }),
    }));
    expect(result).toMatchObject({ success: true, targetType: MediaTargetType.PARTICIPANT_PHOTO, deletedVersions: 1, storageCleanupPending: false });
  });

  const postId = '00000000-0000-4000-8000-000000000131';
  const slot = '00000000-0000-4000-8000-000000000132';
  const teamImage = 'team-post-' + postId + '-' + slot;

  it('rejects public team photos from unpublished or unattached drafts', async () => {
    prisma.teamPost.findFirst.mockResolvedValue(null);
    await expect(service.getPublicMediaFile(MediaTargetType.SITE_ASSET, teamImage))
      .rejects.toBeInstanceOf(ForbiddenException);
    prisma.teamPost.findFirst.mockResolvedValue({ images: [] });
    await expect(service.getSignedPublicMediaUrl(MediaTargetType.SITE_ASSET, teamImage))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.mediaUpload.findFirst).not.toHaveBeenCalled();
  });

  it('blocks existing team photo links and uploads when full management is disabled',async()=>{
    prisma.siteSettings.findUnique.mockResolvedValue({registration:{fullTeamManagement:false}});
    await expect(service.prepare('admin-1','ADMIN',MediaTargetType.SITE_ASSET,teamImage,'image/png')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.getPublicMediaFile(MediaTargetType.SITE_ASSET,teamImage)).rejects.toThrow();
    expect(prisma.teamPost.findUnique).not.toHaveBeenCalled();
  });

  it('allows only the matching team commander to upload a draft image', async () => {
    prisma.teamPost.findUnique.mockResolvedValue({
      status:'DRAFT',team:{isActive:true,commanderUserId:'commander-1'},
    });
    await expect(service.prepare('stranger','PARTICIPANT',MediaTargetType.SITE_ASSET,teamImage,'image/png'))
      .rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.prepare('commander-1','PARTICIPANT',MediaTargetType.SITE_ASSET,teamImage,'application/vnd.openxmlformats-officedocument.wordprocessingml.document'))
      .rejects.toThrow('только JPG');
    prisma.teamPost.findUnique.mockResolvedValue({
      status:'IN_REVIEW',team:{isActive:true,commanderUserId:'commander-1'},
    });
    await expect(service.prepare('commander-1','PARTICIPANT',MediaTargetType.SITE_ASSET,teamImage,'image/png'))
      .rejects.toBeInstanceOf(ForbiddenException);
    prisma.teamPost.findUnique.mockResolvedValue({
      status:'PUBLISHED',team:{isActive:true,commanderUserId:'commander-1'},
    });
    await expect(service.prepare('commander-1','PARTICIPANT',MediaTargetType.SITE_ASSET,teamImage,'image/png'))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.mediaUpload.findFirst).not.toHaveBeenCalled();
  });

  it('allows a commander to preview their own queued photos but not modify them',async()=>{
    prisma.teamPost.findUnique.mockResolvedValue({
      status:'IN_REVIEW',team:{isActive:true,commanderUserId:'commander-1'},
    });
    prisma.mediaUpload.findFirst.mockResolvedValue({objectKey:'review-photo',contentType:'image/png'});
    global.fetch=jest.fn(async()=>new Response(Buffer.from([137,80,78,71]),{
      status:200,headers:{'content-type':'image/png'},
    })) as typeof fetch;
    const image=await service.getPrivateMediaFile('commander-1','PARTICIPANT',MediaTargetType.SITE_ASSET,teamImage);
    expect(image.contentType).toBe('image/png');
    await expect(service.getPrivateMediaFile('other-commander','PARTICIPANT',MediaTargetType.SITE_ASSET,teamImage))
      .rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.prepare('commander-1','PARTICIPANT',MediaTargetType.SITE_ASSET,teamImage,'image/png'))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('prevents a commander from replacing an uploaded team gallery slot in DRAFT',async()=>{
    prisma.teamPost.findUnique.mockResolvedValue({status:'DRAFT',team:{isActive:true,commanderUserId:'commander-1'}});
    prisma.mediaUpload.findFirst.mockResolvedValue({id:'already-uploaded'});
    await expect(service.prepare('commander-1','PARTICIPANT',MediaTargetType.SITE_ASSET,teamImage,'image/png'))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects a second completion for an already-reviewed team slot even if it passed the DRAFT precheck',async()=>{
    prisma.teamPost.findUnique.mockResolvedValue({status:'DRAFT',team:{isActive:true,commanderUserId:'commander-1'}});
    (service as any).findUpload=jest.fn(async()=>({id:'second',userId:'commander-1',targetType:MediaTargetType.SITE_ASSET,targetId:teamImage,contentType:'image/png',completedAt:null,expiresAt:new Date(Date.now()+60_000),objectKey:'second-staging'}));
    (service as any).headObject=jest.fn(async()=>({size:4,contentType:'image/png'}));
    (service as any).readStagedUpload=jest.fn(async()=>Buffer.from([137,80,78,71]));
    (service as any).validateImageSignature=jest.fn();
    (service as any).objectUrl=jest.fn(()=> 'https://storage.example/file');
    prisma.mediaUpload.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({id:'first-approved'});
    prisma.mediaUpload.updateMany=jest.fn();
    await expect(service.complete('commander-1','PARTICIPANT','second-token')).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.$executeRaw).toHaveBeenCalled();
    expect(prisma.mediaUpload.updateMany).not.toHaveBeenCalled();
  });

  it('never issues non-revocable signed S3 links for moderated photos', async()=>{
    prisma.teamPost.findFirst.mockResolvedValue({images:[teamImage]});
    await expect(service.getSignedPublicMediaUrl(MediaTargetType.SITE_ASSET,teamImage))
      .rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.getSignedViewUrl('admin','ADMIN',MediaTargetType.SITE_ASSET,teamImage))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('serves an image only when ADMIN published a post that references its exact key', async () => {
    prisma.teamPost.findFirst.mockResolvedValue({images:[teamImage]});
    prisma.mediaUpload.findFirst.mockResolvedValue({objectKey:'secret-object',contentType:'image/png'});
    global.fetch=jest.fn(async()=>new Response(Buffer.from([137,80,78,71]),{
      status:200,headers:{'content-type':'image/png'},
    })) as typeof fetch;
    const image=await service.getPublicMediaFile(MediaTargetType.SITE_ASSET,teamImage);
    expect(image.contentType).toBe('image/png');
    expect(prisma.teamPost.findFirst).toHaveBeenCalledWith({
      where:{id:postId,status:'PUBLISHED'},select:{images:true},
    });
  });

  it('rechecks team post reference after a buffered read',async()=>{
    prisma.teamPost.findFirst.mockResolvedValue({images:[teamImage]});
    prisma.mediaUpload.findFirst.mockResolvedValue({id:'team-upload',objectKey:'secret-object',contentType:'image/png'});
    (service as any).readStoredMedia=jest.fn(async()=>{prisma.teamPost.findFirst.mockResolvedValue({images:[]});return Buffer.from('old')});
    await expect(service.getPublicMediaFile(MediaTargetType.SITE_ASSET,teamImage)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('protects attached team images in the media library even before publication',async()=>{
    prisma.teamPost.findMany.mockResolvedValue([{images:[teamImage]}]);
    prisma.mediaUpload.findMany.mockResolvedValue([{
      id:'asset',targetType:MediaTargetType.SITE_ASSET,targetId:teamImage,
      contentType:'image/webp',completedAt:new Date(),createdAt:new Date(),objectKey:'object',
    }]);
    const listed=await service.listMediaLibrary('ADMIN');
    expect(listed.items[0]).toMatchObject({isReferenced:true,canDelete:false});
    await expect(service.deleteMediaAsset('admin','ADMIN',MediaTargetType.SITE_ASSET,teamImage))
      .rejects.toBeInstanceOf(ConflictException);
    expect(prisma.mediaUpload.deleteMany).not.toHaveBeenCalled();
  });

  it('bounds staging reads even when object HEAD was small but GET body changes', async () => {
    global.fetch = jest.fn(async () => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(6 * 1024 * 1024));
        controller.enqueue(new Uint8Array(6 * 1024 * 1024));
        controller.close();
      },
    }), { status: 200 })) as typeof fetch;
    await expect((service as any).readStagedUpload('temporary-key')).rejects.toThrow('10 МБ');
  });

  it('commits a replacement car photo and its library entry in one transaction', async () => {
    const upload = {
      id:'uploaded-car-photo', userId:'admin-1', targetType:MediaTargetType.CAR_PHOTO,
      targetId:'car-1', objectKey:'new-car-photo', contentType:'image/png',
      completedAt:null, expiresAt:new Date(Date.now()+60_000),
    };
    prisma.mediaUpload.findUnique = jest.fn().mockResolvedValue(upload);
    prisma.mediaUpload.updateMany = jest.fn().mockResolvedValue({ count: 1 });
    prisma.car.update = jest.fn().mockResolvedValue({ id:'car-1' });
    (service as any).headObject = jest.fn(async () => ({ size:4, contentType:'image/png' }));
    (service as any).readStagedUpload = jest.fn(async () => Buffer.from([0x89,0x50,0x4e,0x47]));
    (service as any).validateImageSignature = jest.fn(() => undefined);
    (service as any).objectUrl = jest.fn(() => 'https://storage.example/new-car-photo');

    const result = await service.complete('admin-1','ADMIN','valid-upload-token');

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.mediaUpload.updateMany).toHaveBeenCalledWith({
      where:{ id:'uploaded-car-photo',completedAt:null,objectKey:'new-car-photo' }, data:{ objectKey:expect.stringMatching(/^new-car-photo-published-[\da-f-]+$/),completedAt:expect.any(Date) },
    });
    const savedKey = prisma.mediaUpload.updateMany.mock.calls[0][0].data.objectKey;
    expect(savedKey).not.toBe(upload.objectKey);
    expect((service as any).validateImageSignature).toHaveBeenCalledWith(Buffer.from([0x89,0x50,0x4e,0x47]),'image/png');
    expect(global.fetch).toHaveBeenCalledWith('https://storage.example/signed',expect.objectContaining({method:'PUT',body:Buffer.from([0x89,0x50,0x4e,0x47])}));
    expect(prisma.car.update).toHaveBeenCalledWith({
      where:{ id:'car-1' }, data:{ photoUrl:'https://storage.example/new-car-photo' },
    });
    expect(result).toMatchObject({ success:true,targetType:MediaTargetType.CAR_PHOTO,targetId:'car-1' });
  });

  it('does not report successful photo completion if updating the car fails', async () => {
    prisma.mediaUpload.findUnique = jest.fn().mockResolvedValue({
      id:'uploaded-car-photo',userId:'admin-1',targetType:MediaTargetType.CAR_PHOTO,
      targetId:'missing-car',objectKey:'new-car-photo',contentType:'image/png',
      completedAt:null,expiresAt:new Date(Date.now()+60_000),
    });
    prisma.mediaUpload.updateMany = jest.fn().mockResolvedValue({count:1});
    prisma.car.update = jest.fn(async () => { throw new Error('Car not found'); });
    (service as any).headObject = jest.fn(async () => ({ size:4,contentType:'image/png' }));
    (service as any).readStagedUpload = jest.fn(async () => Buffer.from([0x89,0x50,0x4e,0x47]));
    (service as any).validateImageSignature = jest.fn(() => undefined);
    (service as any).objectUrl = jest.fn(() => 'https://storage.example/new-car-photo');

    await expect(service.complete('admin-1','ADMIN','valid-upload-token')).rejects.toThrow('Car not found');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('keeps the winning car photo when two completion attempts race', async () => {
    const upload = {
      id:'upload-racing',userId:'admin-1',targetType:MediaTargetType.CAR_PHOTO,
      targetId:'car-1',objectKey:'staging-key',contentType:'image/png',
      completedAt:null,expiresAt:new Date(Date.now()+60_000),
    };
    let claimed=false;
    const writtenKeys:string[]=[];
    prisma.mediaUpload.findUnique=jest.fn(async()=>upload);
    prisma.mediaUpload.updateMany=jest.fn(async({data}:any)=>{
      if(claimed)return {count:0};
      claimed=true;
      writtenKeys.push(data.objectKey);
      return {count:1};
    });
    prisma.car.update=jest.fn(async()=>({id:'car-1'}));
    (service as any).headObject=jest.fn(async()=>({size:4,contentType:'image/png'}));
    (service as any).readStagedUpload=jest.fn(async()=>Buffer.from([137,80,78,71]));
    (service as any).validateImageSignature=jest.fn(()=>undefined);
    (service as any).objectUrl=jest.fn((key:string)=>'https://storage.example/'+key);
    const results=await Promise.allSettled([
      service.complete('admin-1','ADMIN','racing-token'),
      service.complete('admin-1','ADMIN','racing-token'),
    ]);
    expect(results.filter(x=>x.status==='fulfilled')).toHaveLength(1);
    expect(results.filter(x=>x.status==='rejected')).toHaveLength(1);
    expect(results.find(x=>x.status==='rejected')).toMatchObject({
      reason:expect.any(ConflictException),
    });
    expect(writtenKeys).toHaveLength(1);
    expect(prisma.car.update).toHaveBeenCalledTimes(1);
    const deletes=(global.fetch as jest.Mock).mock.calls.filter((call:any)=>call[1]?.method==='DELETE');
    // Winner cleans its staging object; loser cleans only its unique final key.
    expect(deletes).toHaveLength(2);
  });

  it('rejects oversized DOCX storage stream before trying to decode it', async () => {
    prisma.mediaUpload.findFirst.mockResolvedValue({objectKey:'legal-object'});
    const response=new Response(new ReadableStream({
      start(controller){
        controller.enqueue(new Uint8Array(6*1024*1024));
        controller.enqueue(new Uint8Array(6*1024*1024));
        controller.close();
      },
    }),{status:200,headers:{'content-type':'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}});
    global.fetch=jest.fn(async()=>response) as typeof fetch;
    await expect(service.getSiteAssetBuffer('legal-document-test')).rejects.toThrow('10 MB');
  });

  it('rejects arbitrary non-DOCX bytes from the site document converter', async () => {
    prisma.mediaUpload.findFirst.mockResolvedValue({objectKey:'not-docx'});
    (service as any).readStoredMedia=jest.fn(async()=>Buffer.from('hello, not a zip'));
    await expect(service.getSiteAssetBuffer('legal-document-test')).rejects.toThrow();
  });

  it('bounds storage HEAD and staging PUT and sanitizes transport failures',async()=>{
    global.fetch=jest.fn(async()=>{throw new Error('private-storage/signed?secret');}) as typeof fetch;
    await expect((service as any).headObject('staging')).rejects.toMatchObject({status:503,message:'Временная ошибка проверки файла в хранилище'});
    expect(global.fetch).toHaveBeenCalledWith('https://storage.example/signed',expect.objectContaining({method:'HEAD',signal:expect.any(AbortSignal)}));
    (service as any).findUpload=jest.fn(async()=>({id:'pending-id',userId:'admin',targetType:MediaTargetType.CAR_PHOTO,targetId:'car-1',contentType:'image/png',completedAt:null,expiresAt:new Date(Date.now()+60_000),objectKey:'staging-key'}));
    await expect(service.uploadThroughApi('admin','ADMIN','valid-token',Buffer.from([137,80,78,71]),'image/png')).rejects.toMatchObject({status:503,message:'Хранилище временно не приняло файл'});
    expect(global.fetch).toHaveBeenCalledWith('https://storage.example/signed',expect.objectContaining({method:'PUT',signal:expect.any(AbortSignal)}));
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('does not return internal storage responses to an upload client', async () => {
    prisma.mediaUpload.findUnique=jest.fn().mockResolvedValue({
      id:'pending',userId:'admin-1',targetType:MediaTargetType.CAR_PHOTO,
      targetId:'car-1',objectKey:'staging',contentType:'image/png',
      completedAt:null,expiresAt:new Date(Date.now()+60_000),
    });
    global.fetch=jest.fn(async()=>new Response(
      '<Error><Endpoint>http://private-storage:19000</Endpoint><Key>internal-secret</Key></Error>',
      {status:503,headers:{'content-type':'application/xml'}},
    )) as typeof fetch;
    const failure=service.uploadThroughApi('admin-1','ADMIN','pending-token',
      Buffer.from([137,80,78,71]),'image/png');
    await expect(failure).rejects.toThrow('Хранилище временно не приняло файл');
    await expect(service.uploadThroughApi('admin-1','ADMIN','pending-token',
      Buffer.from([137,80,78,71]),'image/png')).rejects.not.toThrow(/internal-secret|private-storage/);
  });

  describe('Market media rollback floor', () => {
    const targetId = 'market-product-11111111-2222-4333-8444-555555555555-11111111-2222-4333-8444-666666666666';
    beforeEach(() => {
      prisma.mediaUpload.findMany.mockResolvedValue([{ id:'photo',targetId,targetType: MediaTargetType.SITE_ASSET }]);
      prisma.marketProduct = { findMany:jest.fn().mockResolvedValue([]),findFirst:jest.fn().mockResolvedValue(null) };
      prisma.$queryRaw = jest.fn();
    });

    it('does not require a future relation on schema 107', async () => {
      prisma.$queryRaw.mockResolvedValueOnce([{ present:false }]);
      await expect(service.listMediaLibrary('ADMIN')).resolves.toMatchObject({items:[{targetId,isReferenced:false,canDelete:true}]});
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    });

    it('marks a color-only photo as linked, including dormant variants', async () => {
      prisma.$queryRaw.mockResolvedValueOnce([{present:true}]).mockResolvedValueOnce([{targetId}]);
      await expect(service.listMediaLibrary('ADMIN')).resolves.toMatchObject({items:[{targetId,isReferenced:true,canDelete:false}]});
    });

    it('checks references under the asset lock before any deletion', async () => {
      prisma.$queryRaw.mockResolvedValueOnce([{present:true}]).mockResolvedValueOnce([{targetId}]);
      await expect(service.deleteMediaAsset('admin','ADMIN',MediaTargetType.SITE_ASSET,targetId)).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(prisma.$queryRaw.mock.invocationCallOrder[0]);
      expect(prisma.mediaUpload.deleteMany).not.toHaveBeenCalled();
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('does not infer safety from a failed lookup', async () => {
      prisma.$queryRaw.mockResolvedValueOnce([{present:true}]).mockRejectedValueOnce(new Error('lookup unavailable'));
      await expect(service.deleteMediaAsset('admin','ADMIN',MediaTargetType.SITE_ASSET,targetId)).rejects.toThrow('lookup unavailable');
      expect(prisma.mediaUpload.deleteMany).not.toHaveBeenCalled();
      expect(global.fetch).not.toHaveBeenCalled();
    });
  });
});
