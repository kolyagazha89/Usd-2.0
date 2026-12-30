import { createHash, generateKeyPairSync } from 'node:crypto';
import { jest } from '@jest/globals';
import { ForbiddenException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { VenueStageService } from './venue-stage.service';
import { signVenueStageSnapshot, verifyVenueStagePackage, VENUE_STAGE_TTL_MS, type VenueStageSnapshot } from './venue-stage-package';

const {privateKey,publicKey}=generateKeyPairSync('ed25519');
const secret=Buffer.from(privateKey.export({type:'pkcs8',format:'pem'})).toString('base64');
const publicPem=publicKey.export({type:'spki',format:'pem'}).toString();
const start=Date.parse('2026-11-04T04:00:00Z');
const snapshot:VenueStageSnapshot={
 format:1,purpose:'USD_VENUE_STAGE_READONLY',stageId:'stage1',
 generatedAt:new Date(start).toISOString(),expiresAt:new Date(start+VENUE_STAGE_TTL_MS).toISOString(),
 stage:{id:'stage1',name:'Площадка USD',stageClasses:[]},registrations:[],
};
const admin={user:{role:'ADMIN',sub:'admin-id'}};
describe('Signed LAN stage export',()=>{
 it('validates Ed25519, SHA256, expiry and signature even after JSON serialization',()=>{
  const pkg=signVenueStageSnapshot(snapshot,secret);
  expect(verifyVenueStagePackage(JSON.parse(JSON.stringify(pkg)),publicPem,start)).toEqual(snapshot);
  expect(pkg.integrity.publicKeyFingerprint).toMatch(/^[a-f0-9]{64}$/);
  expect(()=>verifyVenueStagePackage(pkg,publicPem,start+VENUE_STAGE_TTL_MS+1)).toThrow('expired');
  expect(()=>verifyVenueStagePackage({...pkg,snapshot:{...pkg.snapshot,stage:{name:'CHANGED'}}},publicPem,start)).toThrow('integrity');
  expect(()=>verifyVenueStagePackage({...pkg,integrity:{...pkg.integrity,signature:'a'.repeat(86)}},publicPem,start)).toThrow('signature');
 });
 it('rejects unknown private key format and invalid signing algorithm',()=>{
  expect(()=>signVenueStageSnapshot(snapshot,'')).toThrow('not configured');
  expect(()=>signVenueStageSnapshot(snapshot,Buffer.from('not a PEM').toString('base64'))).toThrow();
 });
 it('never exports without ADMIN and an explicit configured signing key',async()=>{
  const prisma:any={stage:{findFirst:jest.fn()},auditLog:{create:jest.fn()}};
  const service=new VenueStageService(prisma);
  await expect(service.exportStage('b3097399-97b2-4d4e-83a9-e953ab97bd16',{user:{role:'PARTICIPANT',sub:'user'}} as any)).rejects.toBeInstanceOf(ForbiddenException);
  await expect(service.exportStage('invalid',admin as any)).rejects.toBeInstanceOf(NotFoundException);
  const prior=process.env.VENUE_STAGE_SIGNING_KEY_B64;
  delete process.env.VENUE_STAGE_SIGNING_KEY_B64;
  try{await expect(service.exportStage('b3097399-97b2-4d4e-83a9-e953ab97bd16',admin as any)).rejects.toBeInstanceOf(ServiceUnavailableException)}
  finally{if(prior!==undefined)process.env.VENUE_STAGE_SIGNING_KEY_B64=prior}
  expect(prisma.stage.findFirst).not.toHaveBeenCalled();
 });
 it('projects the minimum stage roster without passwords, phone, DOB, tokens or login details',async()=>{
  const stageId='b3097399-97b2-4d4e-83a9-e953ab97bd16';
  const sportsId='a'.repeat(48);
  const prisma:any={siteSettings:{findUnique:jest.fn<() => Promise<any>>().mockResolvedValue({
   legal:{legalApproved:true,legalVersion:'2',ipName:'Организатор USD',
    privacyText:'Published privacy',consentText:'Published consent',termsText:'Published terms',
    operatorAddress:'Published address',personalDataEmail:'data@example.org',
    documents:{officialProtocolConsent:{targetId:'legal-document-officialProtocolConsent-export-test',url:'https://example.org/official-protocol.docx'}}},
   contacts:{email:'organizer@example.org'},footer:{},
   catalogs:{vehicleDirectory:{brands:[{id:'seed-brand:bmw',name:'BMW',isActive:true,aliases:['бэха','бумер'],privateNote:'DO_NOT_EXPORT'}],models:[]},unrelated:'DO_NOT_EXPORT'},
   registration:{rulesDocument:{
    published:{id:'rules-v2',blocks:[{type:'paragraph',text:'Public rules'}]},
    draft:{id:'private-draft',blocks:[{type:'paragraph',text:'DO_NOT_EXPORT'}]},
   }},
  })},stage:{findFirst:jest.fn<() => Promise<any>>().mockResolvedValue({
   id:stageId,seasonId:'season1',stageNumber:5,name:'USD stage',city:'Омск',
   date:new Date('2026-11-05T10:00:00Z'),venue:null,address:null,status:'PUBLISHED',
   registrationOpen:true,registrationStartsAt:null,registrationEndsAt:null,
   resultsPublishedAt:null,rulesSnapshot:null,season:{id:'season1',name:'USD',year:2026},
   stageClasses:[],registrations:[{
    id:'reg1',participantId:'person1',carId:'car1',configurationVersionId:'version1',
    configurationSnapshot:{bass:true},participantNumber:8,source:'ON_SITE',status:'ACTIVE',
    registeredAt:new Date('2026-11-04T04:00:00Z'),
    participant:{id:'person1',firstName:'Иван',lastName:'Иванов',middleName:null,city:'Омск',team:null,usdIdToken:sportsId,mergeAsSource:null},
    car:{id:'car1',participantId:'person1',brand:'Lada',model:'Vesta',registrationCountry:'RU',
     registrationNumber:'А001УР55',color:null},
    numbers:[],classes:[],inspection:null,stageInspection:null,results:[],
   }],
  })},
   disqualification:{findMany:jest.fn<() => Promise<any>>().mockResolvedValue([{
    id:'a510f672-79f7-44eb-8173-2a8ff94b1c0e',participantId:'e510f672-79f7-44eb-8173-2a8ff94b1c0e',
    scope:'FORMAT',stageId:null,seasonId:null,
   }])},
   participant:{findMany:jest.fn<() => Promise<any>>().mockResolvedValue([
    {id:'person1',firstName:'Иван',lastName:'Иванов',middleName:null,city:'Омск',team:null,isPublic:true,
     cars:[{id:'car1',participantId:'person1',brand:'Lada',model:'Vesta',registrationCountry:'RU',registrationNumber:'А001УР55',color:null,isPublic:true,isActive:true}]},
    {id:'person2',firstName:'Пётр',lastName:'Петров',middleName:null,city:null,team:null,isPublic:false,
     cars:[{id:'car2',participantId:'person2',brand:'Toyota',model:'Camry',registrationCountry:'RU',registrationNumber:'А222УР55',color:null,isPublic:false,isActive:true}]},
   ])},
   carConfiguration:{findMany:jest.fn<() => Promise<any>>().mockResolvedValue([{
    id:'config1',carId:'car1',name:'SPL',isActive:true,currentVersion:1,
    createdAt:new Date('2026-11-01T00:00:00Z'),updatedAt:new Date('2026-11-02T00:00:00Z'),
    versions:[{id:'version1',configurationId:'config1',version:1,vibrationIsolation:null,
     additionalDescription:null,createdAt:new Date('2026-11-01T00:00:00Z'),
     amplifiers:[{id:'amplifier1',versionId:'version1',brand:'Pride',catalogEntryId:null,
      model:'Bass',quantity:1,direction:'SUB',componentLinks:[]}],
     audioComponents:[],batteries:[],generators:[],headUnits:[],
    }],
   }])},
   $executeRaw:jest.fn<() => Promise<any>>().mockResolvedValue(0),
   $queryRaw:jest.fn<any>().mockImplementation(async(parts:TemplateStringsArray)=>parts.join('?').includes('"EntryFeeParticipationCycle"')?[{blocked:false}]:[{id:stageId}]),
   venueSyncAuthorization:{create:jest.fn<() => Promise<any>>().mockResolvedValue({id:'grant1'})},
   auditLog:{create:jest.fn<() => Promise<any>>().mockResolvedValue({id:'log1'})},
   $transaction:async(fn:(tx:any)=>Promise<any>)=>fn(prisma),
  };
  const old=process.env.VENUE_STAGE_SIGNING_KEY_B64;
  process.env.VENUE_STAGE_SIGNING_KEY_B64=secret;
  try{
   const media={getPublicMediaFile:jest.fn<() => Promise<any>>().mockResolvedValue({
    body:Buffer.from('UEsDBBQAAAAIAEB+cF36/Q6SeAAAAJgAAAARAAAAd29yZC9kb2N1bWVudC54bWyzKbdKyU8uzU3NK1GoyM3JK7Yqt1WqULKzKbdKyk+pBNEFIKIIRJTYXVh4Yd+FzRd2X9hwsfHCjgtbFS7svbBB4cL+i80XNgJFd1zYBZRpu7DjYh9IsOHCvotNQA27gBioRSE02MVGH2QMiCwCkwVgEmKVPsItdgBQSwECFAMUAAAACABAfnBd+v0OkngAAACYAAAAEQAAAAAAAAAAAAAAgAEAAAAAd29yZC9kb2N1bWVudC54bWxQSwUGAAAAAAEAAQA/AAAApwAAAAAA','base64'),
    contentType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
   })};
   const service=new VenueStageService(prisma,media as any);
   const feeEnv=process.env.USD_ENTRY_FEES_ENABLED;
   process.env.USD_ENTRY_FEES_ENABLED='1';
   try{
    await expect(service.exportStage(stageId,admin as any,false)).rejects.toMatchObject({status:409,response:{code:'VENUE_V1_FEES_ENABLED'}});
    await expect(service.exportStage(stageId,admin as any,true)).rejects.toMatchObject({status:409,response:{code:'VENUE_V1_FEES_ENABLED'}});
    expect(prisma.stage.findFirst).not.toHaveBeenCalled();expect(prisma.venueSyncAuthorization.create).not.toHaveBeenCalled();
   }finally{if(feeEnv===undefined)delete process.env.USD_ENTRY_FEES_ENABLED;else process.env.USD_ENTRY_FEES_ENABLED=feeEnv}
   prisma.$queryRaw.mockResolvedValueOnce([{blocked:true}]);
   await expect(service.exportStage(stageId,admin as any)).rejects.toMatchObject({status:409,response:{code:'VENUE_V1_FEE_STAGE'}});
   expect(prisma.stage.findFirst).not.toHaveBeenCalled();expect(prisma.venueSyncAuthorization.create).not.toHaveBeenCalled();
   prisma.$queryRaw.mockResolvedValueOnce([{blocked:false}]).mockResolvedValueOnce([{id:stageId}]).mockResolvedValueOnce([{blocked:true}]);
   await expect(service.exportStage(stageId,admin as any)).rejects.toMatchObject({status:409,response:{code:'VENUE_V1_FEE_STAGE'}});
   expect(prisma.venueSyncAuthorization.create).not.toHaveBeenCalled();expect(prisma.auditLog.create).not.toHaveBeenCalled();
   const legacy=await service.exportStage(stageId,admin as any);
   expect(legacy.snapshot.venueUsdIds).toBeUndefined(); // accepted by previous Windows kits
   const pkg=await service.exportStage(stageId,admin as any,false,false,true);
   expect(verifyVenueStagePackage(pkg,publicPem,Date.parse(pkg.snapshot.generatedAt)).stageId).toBe(stageId);
   expect((pkg.snapshot as any).venuePolicy).toMatchObject({
    contactEmail:'organizer@example.org',
    legal:{legalApproved:true,legalVersion:'2',documents:{officialProtocolConsent:{targetId:'legal-document-officialProtocolConsent-export-test',blocks:[{type:'paragraph',text:'Согласие на публикацию протокола USD'}]}}},
    rulesPublished:{id:'rules-v2'},
    vehicleDirectory:{brands:[{id:'seed-brand:bmw',name:'BMW',isActive:true,aliases:['бэха','бумер']}],models:[]},
   });
   expect(pkg.snapshot.syncAuthorization?.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
   expect(pkg.snapshot.participantDirectory).toHaveLength(2);
   expect(pkg.snapshot.venueUsdIds).toEqual([{participantId:'person1',digest:
    createHash('sha256').update('usd:venue-usd-id:v1\0'+stageId+'\0'+sportsId).digest('hex')}]);
   expect(JSON.stringify(pkg)).not.toContain(sportsId);
   expect(pkg.snapshot.disqualifications).toHaveLength(1);
   expect(pkg.snapshot.configurations).toHaveLength(1);
   expect(pkg.snapshot.configurations?.[0].versions[0].amplifiers[0].brand).toBe('Pride');
   expect(prisma.carConfiguration.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where:expect.objectContaining({carId:{in:expect.arrayContaining(['car1','car2'])}}),
   }));
   expect(pkg.snapshot.disqualifications?.[0]).toMatchObject({scope:'FORMAT',stageId:null,seasonId:null});
   expect(prisma.disqualification.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where:expect.objectContaining({status:'ACTIVE'}),select:expect.objectContaining({id:true,participantId:true}),
   }));
   expect((pkg.snapshot.participantDirectory as any[])[1]).toMatchObject({id:'person2',cars:[{id:'car2'}]});
   expect(prisma.participant.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where:{mergeAsSource:{is:null}},select:expect.objectContaining({id:true,lastName:true}),
   }));
   expect(prisma.$executeRaw).toHaveBeenCalledWith(expect.arrayContaining(["SET LOCAL TIME ZONE 'UTC'"]));
   expect(prisma.venueSyncAuthorization.create).toHaveBeenCalledWith(expect.objectContaining({
    data:expect.objectContaining({stageId,baselineSha256:pkg.integrity.sha256}),
   }));
   const data=JSON.stringify(pkg);
   for(const forbidden of ['passwordHash','phone','birthDate','refreshToken','usdIdToken','DO_NOT_EXPORT'])
    expect(data).not.toContain(forbidden);
   expect(prisma.stage.findFirst).toHaveBeenCalledWith(expect.objectContaining({
    where:{id:stageId,season:{OR:[{seriesCode:'RU'},{seriesCode:null}]},isDeleted:false,status:{in:['PUBLISHED','COMPLETED']}},
   }));
   expect(prisma.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
    data:expect.objectContaining({action:'VENUE_STAGE_PACKAGE_EXPORTED',entityId:stageId}),
   }));
   const storedStage=await prisma.stage.findFirst();
   const cancelled={...storedStage.registrations[0],status:'CANCELLED',participantNumber:8,
    numbers:[{number:8}],results:[{id:'not-exported'}],inspection:{notes:'not-exported'}};
   prisma.stage.findFirst.mockResolvedValueOnce({...storedStage,registrations:[cancelled]});
   const capable=await service.exportStage(stageId,admin as any,false,true,true);
   expect(capable.snapshot.venueUsdIds).toEqual([]);
   expect(capable.snapshot.registrations).toEqual([expect.objectContaining({
    id:cancelled.id,status:'CANCELLED',participantNumber:-1,numbers:[],classes:[],results:[],inspection:null,
   })]);
   prisma.stage.findFirst.mockResolvedValueOnce({...storedStage,registrations:[cancelled]});
   expect((await service.exportStage(stageId,admin as any)).snapshot.registrations).toEqual([]);
  }finally{if(old===undefined)delete process.env.VENUE_STAGE_SIGNING_KEY_B64;else process.env.VENUE_STAGE_SIGNING_KEY_B64=old}
 });
});
