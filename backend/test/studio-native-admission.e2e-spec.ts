import {ValidationPipe,type INestApplication} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {JwtService} from '@nestjs/jwt';
import {Test} from '@nestjs/testing';
import request from 'supertest';
import {JwtAuthGuard} from '../src/auth/jwt-auth.guard';
import {RolesGuard} from '../src/auth/roles.guard';
import {Prisma} from '../src/generated/prisma/client';
import {MediaService} from '../src/media/media.service';
import {PrismaModule} from '../src/prisma/prisma.module';
import {PrismaService} from '../src/prisma/prisma.service';
import {StudioApplicationsController} from '../src/site-settings/studio-applications.controller';
import {StudioApplicationsService} from '../src/site-settings/studio-applications.service';
import {StudioCatalogController} from '../src/site-settings/studio-catalog.controller';
import {StudioCatalogService} from '../src/site-settings/studio-catalog.service';
import {StudioGalleryService} from '../src/site-settings/studio-gallery.service';
import {SiteSettingsController} from '../src/site-settings/site-settings.controller';
import {SiteSettingsService} from '../src/site-settings/site-settings.service';

const suite=process.env.USD_STUDIO_NATIVE_ADMISSION_TEST==='1'?describe:describe.skip;
suite('native studio admission beyond the shared partner ceiling in disposable PostgreSQL 18',()=>{
 const owner='qa-native-new-owner',rival='qa-native-rival-owner',admin='qa-studio-admin',legacyOwner='qa-studio-owner',revoked='qa-native-revoked-owner';
 const cabinet='/studio-applications/me/cabinet',applications='/studio-applications/me',decisions='/studio-applications/admin';
 const input={name:'Студия Ёлка',city:'Чебоксары',description:'Новая студия со своим портфолио',services:['Настройка DSP'],contactUrl:'https://example.test/contact',acknowledged:true};
 const reason={action:'ACCEPT',reason:'Проверено в изолированном тесте'} as const;
 let db:PrismaService,app:INestApplication;
 const tokens:Record<string,string>={},photos=new Map<string,Buffer>();
 let authorize=true;
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(url.protocol!=='postgresql:'||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_studio_catalog_test'||url.search||url.hash)
   throw new Error('Disposable loopback studio fixture required');
  const mod=await Test.createTestingModule({imports:[PrismaModule],controllers:[StudioCatalogController,StudioApplicationsController,SiteSettingsController],
   providers:[StudioCatalogService,StudioApplicationsService,StudioGalleryService,SiteSettingsService,
    {provide:Symbol.for('usd.studio-native-admission-authorization'),useValue:async(tx:Prisma.TransactionClient)=>{
     if(authorize)await tx.$queryRaw`SELECT set_config('usd.studio_native_admission','studio-native-admission-v1-approved',true)`;
    }},
    {provide:MediaService,useValue:{
     writeStudioPhoto:async(key:string,body:Buffer)=>{photos.set(key,body);},
     readStudioPhoto:async(key:string)=>{const body=photos.get(key);if(!body)throw new Error('Missing fixture media');return body;}
    }}]}).compile();
  db=mod.get(PrismaService);app=mod.createNestApplication();await db.$connect();
  if(await db.studioRegistry.count()!==261||await db.studioRegistry.count({where:{active:true}})!==0||await db.user.count()!==263)throw new Error('Run qa-studio-registry-upgrade.mjs first');
  const jwt=new JwtService({secret:'disposable-studio-native-admission'}),reflector=mod.get(Reflector);
  app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));
  app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();
  for(const id of [owner,rival,admin,legacyOwner,revoked]){
   if(id===owner||id===rival||id===revoked)await db.user.create({data:{id,email:id+'@example.test',passwordHash:'not-a-real-password',role:'PARTICIPANT',emailVerifiedAt:new Date()}});
   const fid='fixture-native-'+id;
   await db.refreshSession.create({data:{familyId:fid,userId:id,expiresAt:new Date(Date.now()+900000),tokenHash:'fixture-'+id}});
   tokens[id]='Bearer '+jwt.sign({sub:id,fid},{issuer:process.env.JWT_ISSUER??'usd-2.0-api',audience:process.env.JWT_AUDIENCE??'usd-2.0-client',expiresIn:'15m'});
  }
 },40000);
 afterAll(async()=>{if(app)await app.close();});
 const readLegacy=async()=>(await db.siteSettings.findUniqueOrThrow({where:{id:'default'},select:{partners:true}})).partners as Prisma.JsonArray;
 it('requires explicit moderated approval, atomically claims the normalized identity and publishes no partner row',async()=>{
  const http=request(app.getHttpServer()),legacy=await readLegacy();
  expect(legacy.length).toBeGreaterThan(200);
  const a=await http.post(applications).set('Authorization',tokens[owner]).send(input).expect(201);
  const b=await http.post(applications).set('Authorization',tokens[rival]).send({...input,name:'  СТУДИЯ   елка ',city:'ЧЕБОКСАРЫ'}).expect(201);
  const id=a.body.id,studioId='studio-'+id;
  expect(a.body.state).toBe('PENDING');
  await http.patch(decisions+'/'+id).set('Authorization',tokens[owner]).send(reason).expect(403);
  expect((await http.get('/studios/public/'+studioId).expect(200)).body.item).toBeNull();
  expect((await http.get(cabinet).set('Authorization',tokens[owner]).expect(200)).body.items).toEqual([]);
  const legacyOnly=new StudioApplicationsService(db);
  await expect(legacyOnly.decide({sub:admin,role:'ADMIN'} as never,id,reason)).rejects.toThrow('Достигнут предел карточек партнёров');
  authorize=false;
  try{
   await http.patch(decisions+'/'+id).set('Authorization',tokens[admin]).send(reason).expect(409);
  }finally{authorize=true;}
  expect((await db.studioApplication.findUniqueOrThrow({where:{id}})).state).toBe('PENDING');
  expect(await db.studioRegistry.count({where:{active:true}})).toBe(0);
  // A raw insert with a fabricated "accepted" app still cannot activate
  // without the separate database guard. The forced decision rolls back.
  await expect(db.$transaction(async tx=>{
   const appRow=await tx.studioApplication.update({where:{id},data:{state:'ACCEPTED',partnerId:studioId,resolvedAt:new Date(),decisionReason:'Недопустимый обход авторизации'}});
   const payload={id:studioId,name:appRow.name,tier:'STUDIO',studioPlacement:'USD_PRO',isPublished:true,isActive:true,
    studioProfile:{...(appRow.profile as Prisma.JsonObject),verifiedOn:new Date().toISOString().slice(0,10)}};
   await tx.$executeRaw`INSERT INTO "StudioRegistry" ("studioId","applicationId",active,"legacySnapshot",payload,"activatedAt","nativeIdentityKey")
    VALUES (${studioId},${id},true,'{}'::jsonb,${JSON.stringify(payload)}::jsonb,now(),${appRow.nameKey})`;
  })).rejects.toThrow('Native studio admission has not been explicitly authorized');
  expect((await db.studioApplication.findUniqueOrThrow({where:{id}})).state).toBe('PENDING');
  const approve=(key:string)=>http.patch(decisions+'/'+key).set('Authorization',tokens[admin]).send(reason);
  const [first,second]=await Promise.all([approve(id),approve(b.body.id)]);
  expect([first.status,second.status].sort()).toEqual([200,409]);
  const accepted=(first.status===200?first:second).body,acceptedOwner=first.status===200?owner:rival;
  const rejectedId=first.status===200?b.body.id:id;
  expect((await db.studioApplication.findUniqueOrThrow({where:{id:rejectedId}})).state).toBe('PENDING');
  expect(accepted.state).toBe('ACCEPTED');expect(accepted.partnerId).toBe('studio-'+accepted.id);
  expect(await readLegacy()).toEqual(legacy);
  const item=(await http.get(cabinet).set('Authorization',tokens[acceptedOwner]).expect(200)).body.items[0];
  expect(item.id).toBe(accepted.partnerId);
  const byCity=(await http.get('/studios/public').query({city:'Чебоксары',q:'ёлка'}).expect(200)).body;
  expect(byCity.total).toBe(1);expect(byCity.items[0]).toMatchObject({id:accepted.partnerId,studioPlacement:'USD_PRO'});
  expect((await http.get('/site-settings/public?view=compact').expect(200)).body.settings.partners.find((row:{id:string})=>row.id===accepted.partnerId)).toBeUndefined();
  expect(byCity.items[0]).not.toHaveProperty('userId');expect(byCity.items[0]).not.toHaveProperty('nativeIdentityKey');
  // Only the owner can bind uploads; real HTTP handling with a fixture media store.
  const path=cabinet+'/'+accepted.partnerId;
  const logo=(await http.post(path+'/logo').set('Authorization',tokens[acceptedOwner]).attach('file',Buffer.from('fixture-logo'),'logo.png').expect(201)).body.id;
  await http.patch(path+'/logo').set('Authorization',tokens[acceptedOwner]).send({revision:item.revision,logoPhotoId:logo}).expect(200);
  const latest=(await http.get(cabinet).set('Authorization',tokens[acceptedOwner]).expect(200)).body.items[0];
  const workId='00990000-0000-4000-8000-000000000001';
  await http.patch(path+'/works/'+workId+'/document').set('Authorization',tokens[acceptedOwner]).send({revision:latest.revision,mode:'create',title:'Первая работа новой студии',url:'https://example.test/work',blocks:[{kind:'paragraph',text:'Исходные измерения'}]}).expect(200);
  expect((await http.get('/studios/public/'+accepted.partnerId+'/works/'+workId).expect(200)).body.item.studioProfile.works[0]).toMatchObject({id:workId,title:'Первая работа новой студии'});
  await http.get('/studio-applications/public/'+accepted.partnerId+'/photos/'+logo).expect(200);
  await expect(db.siteSettings.update({where:{id:'default'},data:{partners:[...legacy,{id:accepted.partnerId,tier:'STUDIO'}] as Prisma.InputJsonArray}})).rejects.toThrow();
  expect(await readLegacy()).toEqual(legacy);
  await expect(db.user.delete({where:{id:acceptedOwner}})).rejects.toThrow();
  const nativeRow=await db.studioRegistry.findUniqueOrThrow({where:{studioId:accepted.partnerId}}),saved=nativeRow.payload as Prisma.JsonObject;
  expect(nativeRow.nativePosition).toBeLessThan(0);
  await expect(db.studioRegistry.update({where:{studioId:accepted.partnerId},data:{payload:{...saved,name:'Попытка сменить занятое имя'} as Prisma.InputJsonObject}})).rejects.toThrow();
  await expect(db.studioRegistry.update({where:{studioId:accepted.partnerId},data:{payload:{...saved,studioProfile:{...saved.studioProfile as Prisma.JsonObject,city:'Казань'}} as Prisma.InputJsonObject}})).rejects.toThrow();
  await expect(db.studioRegistry.update({where:{studioId:accepted.partnerId},data:{payload:{...saved,studioPlacement:'BOTH'} as Prisma.InputJsonObject}})).rejects.toThrow();
  await expect(db.studioRegistry.update({where:{studioId:accepted.partnerId},data:{active:false,activatedAt:null}})).rejects.toThrow();
  const lockedClaim=await db.studioRegistry.findUniqueOrThrow({where:{studioId:accepted.partnerId}});
  expect(lockedClaim.nativeIdentityKey).toBe(nativeRow.nativeIdentityKey);
  expect(lockedClaim.nativePosition).toBe(nativeRow.nativePosition);
  expect(lockedClaim.payload).toEqual(saved);
  const retry=await approve(rejectedId);expect(retry.status).toBe(409);
  expect(await db.studioRegistry.count({where:{active:true}})).toBe(1);
 });
 it('protects historical identities and reads both legacy and native studios for one owner',async()=>{
  const http=request(app.getHttpServer()),legacy=await readLegacy();
  const oldId='studio-a0000000-0000-4000-8000-000000000001';
  const duplicate=(await http.post(applications).set('Authorization',tokens[legacyOwner])
   .send({...input,name:'  ПАРТНЁР   И СТУДИЯ ',city:'ТЮМЕНЬ'}).expect(201)).body;
  await http.patch(decisions+'/'+duplicate.id).set('Authorization',tokens[admin]).send(reason).expect(409);
  expect((await db.studioApplication.findUniqueOrThrow({where:{id:duplicate.id}})).state).toBe('PENDING');
  const draft=(await http.post(applications).set('Authorization',tokens[legacyOwner])
   .send({...input,name:'Новая авторская студия',city:'Чебоксары',contactUrl:'https://[::1]/demo'}).expect(201)).body;
  const accepted=(await http.patch(decisions+'/'+draft.id).set('Authorization',tokens[admin]).send(reason).expect(200)).body;
  const cards=(await http.get(cabinet).set('Authorization',tokens[legacyOwner]).expect(200)).body.items;
  expect(cards.map((card:{id:string})=>card.id)).toEqual([oldId,accepted.partnerId]);
  expect(cards[0].profile.works[0].title).toBe('Историческая работа');
  const byCity=(await http.get('/studios/public').query({city:'Чебоксары',q:'авторская'}).expect(200)).body;
  expect(byCity.items.map((row:{id:string})=>row.id)).toEqual([accepted.partnerId]);
  expect(await readLegacy()).toEqual(legacy);
 });
 it('does not publish an application after its owner loses eligibility',async()=>{
  const http=request(app.getHttpServer());
  const draft=(await http.post(applications).set('Authorization',tokens[revoked])
   .send({...input,name:'Закрытый тестовый кабинет'}).expect(201)).body;
  await db.user.update({where:{id:revoked},data:{isActive:false}});
  const conflict=await http.patch(decisions+'/'+draft.id).set('Authorization',tokens[admin]).send(reason).expect(409);
  expect(conflict.body.message).toMatch(/Аккаунт владельца неактивен/);
  expect((await db.studioApplication.findUniqueOrThrow({where:{id:draft.id}})).state).toBe('PENDING');
  expect((await http.get('/studios/public/studio-'+draft.id).expect(200)).body.item).toBeNull();
 });
});
