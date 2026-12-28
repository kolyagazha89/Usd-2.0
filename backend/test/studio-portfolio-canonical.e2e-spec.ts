import {preparePopulatedStudioOwners,canonicalLegacyStudio,acceptedPublicFixtureCards,publicStudioFixtureLegal,openFixtureProfile,fixtureParticipantId} from './studio-public-owner-fixture';
import {randomUUID} from 'node:crypto';
import {ValidationPipe,type INestApplication} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {JwtService} from '@nestjs/jwt';
import {Test} from '@nestjs/testing';
import request from 'supertest';
import {JwtAuthGuard} from '../src/auth/jwt-auth.guard';
import {RolesGuard} from '../src/auth/roles.guard';
import {PrismaModule} from '../src/prisma/prisma.module';
import {PrismaService} from '../src/prisma/prisma.service';
import {SiteSettingsModule} from '../src/site-settings/site-settings.module';
import {MediaService} from '../src/media/media.service';

const suite=process.env.USD_STUDIO_PORTFOLIO_TEST==='1'?describe:describe.skip;
suite('canonical per-work portfolio on a fresh isolated PG18',()=>{
 const owner='qa-studio-owner',other='qa-studio-other',admin='qa-studio-admin';
 const base='/studio-applications',cabinet=base+'/me/cabinet';
 const tokens:Record<string,string>={};
 let db:PrismaService,app:INestApplication,mediaWrites=0;
 const flag='USD_STUDIO_CANONICAL_ADMISSION_ENABLED',visibilityFlag='USD_STUDIO_OWNER_VISIBILITY_ENABLED';
 const prior=process.env[flag],priorVisibility=process.env[visibilityFlag];
 const http=()=>request(app.getHttpServer());
 const auth=(id=owner)=>tokens[id];
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_studio_catalog_test'||url.search||url.hash)throw Error('Fresh disposable loopback PG18 required');
  const module=await Test.createTestingModule({imports:[PrismaModule,SiteSettingsModule]}).overrideProvider(MediaService).useValue({readStudioPhoto:async()=>Buffer.from('synthetic-studio-photo'),writeStudioPhoto:async()=>{mediaWrites++;}}).compile();
  db=module.get(PrismaService);app=module.createNestApplication();await db.$connect();
  const version=await db.$queryRaw<{n:string}[]>`SELECT current_setting('server_version_num') AS n`;
  if(!version[0].n.startsWith('18')||await db.user.count()!==263)throw Error('Populated PG18 fixture required');
  await preparePopulatedStudioOwners(db);
  process.env[flag]='true';process.env[visibilityFlag]='true';
  const jwt=new JwtService({secret:'disposable-studio-portfolio-fixture'}),reflector=module.get(Reflector);
  app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();
  for(const id of [owner,other,admin]){const fid='fixture-portfolio-'+id;await db.refreshSession.create({data:{familyId:fid,userId:id,expiresAt:new Date(Date.now()+900000),tokenHash:fid}});tokens[id]='Bearer '+jwt.sign({sub:id,fid},{issuer:process.env.JWT_ISSUER??'usd-2.0-api',audience:process.env.JWT_AUDIENCE??'usd-2.0-client',expiresIn:'15m'});}
 },40000);
 afterAll(async()=>{if(app)await app.close();if(prior===undefined)delete process.env[flag];else process.env[flag]=prior;if(priorVisibility===undefined)delete process.env[visibilityFlag];else process.env[visibilityFlag]=priorVisibility;});
 async function approved(){
  const pending=(await http().post(base+'/me').set('Authorization',auth()).send({name:'QA Независимое Портфолио',city:'Тюмень',services:['Настройка DSP'],contactUrl:'https://example.test/qa-portfolio',description:'Изолированное портфолио',acknowledged:true}).expect(201)).body;
  const result=(await http().patch(base+'/admin/'+pending.id).set('Authorization',auth(admin)).send({action:'ACCEPT',reason:'Изолированная QA-проверка'}).expect(200)).body;
  expect(result.partnerId).toBe('studio-'+pending.id);return result.partnerId as string;
 }
 // Synthetic activation will use the same guarded storage transaction as the
 // reviewed cutover, never a production environment variable or raw bypass.
 async function activate(studio:string){await db.$transaction(async tx=>{await tx.$queryRaw`SELECT set_config('usd.studio_portfolio_cutover','synthetic-portfolio-v1-reviewed',true)`;await tx.$executeRaw`SELECT usd_activate_studio_portfolio_fixture(${studio})`;});}
 it('keeps one work authority at 45 published works and 41 archives, bounded and idempotent',async()=>{
  const id=await approved(),endpoint=cabinet+'/'+id+'/portfolio',publicEndpoint='/studios/public/'+id;
  const rawBefore=(await db.siteSettings.findUniqueOrThrow({where:{id:'default'},select:{partners:true}})).partners;
  const readPage=async(membership:'LISTED'|'ARCHIVED'='LISTED',cursor?:string)=>(await http().get(endpoint).set('Authorization',auth()).query({membership,...(cursor?{cursor}:{})}).expect(200)).body;
  const listAll=async(member:'LISTED'|'ARCHIVED')=>{let cursor:string|null=null;const rows:any[]=[];let pages=0;do{const page=await readPage(member,cursor??undefined);expect(page.items.length).toBeLessThanOrEqual(24);expect(page.protocol).toBe(2);rows.push(...page.items);cursor=page.nextCursor;expect(++pages).toBeLessThan(12);}while(cursor);expect(new Set(rows.map(x=>x.id)).size).toBe(rows.length);return rows;};
  await activate(id);
  const own=(await http().get(cabinet).set('Authorization',auth()).expect(200)).body.items.find((row:any)=>row.id===id);
  expect(own.portfolioProtocol).toBe(2);expect(own.profile.works??[]).toEqual([]);expect(own.archivedWorks??[]).toEqual([]);
  const frozenRegistry=(await db.studioRegistry.findUniqueOrThrow({where:{studioId:id},select:{payload:true}})).payload as any;
  const profileSaved=(await http().patch(cabinet+'/'+id).set('Authorization',auth()).send({scope:'profile',revision:own.revision,description:'QA профиль после cutover',services:['Настройка DSP']}).expect(200)).body;
  expect(profileSaved.portfolioProtocol).toBe(2);expect(profileSaved.profile.works??[]).toEqual([]);
  expect(((await db.studioRegistry.findUniqueOrThrow({where:{studioId:id},select:{payload:true}})).payload as any).studioProfile.works).toEqual(frozenRegistry.studioProfile.works);
  await http().get(endpoint).set('Authorization',auth(other)).expect(404);
  const publicBefore=await http().get(publicEndpoint).expect(200);expect(publicBefore.body.item.id).toBe(id);
  const photo=(await http().post(cabinet+'/'+id+'/photos').set('Authorization',auth()).attach('file',Buffer.from('synthetic'),{filename:'qa.png',contentType:'image/png'}).expect(201)).body.id;
  const uploadedIds=[photo];for(let i=1;i<81;i++){const extra=(await http().post(cabinet+'/'+id+'/photos').set('Authorization',auth()).attach('file',Buffer.from('synthetic'),{filename:'qa.png',contentType:'image/png'}).expect(201)).body.id;uploadedIds.push(extra);}
  expect(new Set(uploadedIds).size).toBe(81);await http().get(cabinet+'/'+id+'/photos/'+uploadedIds.at(-1)).set('Authorization',auth()).expect(200);await http().get(base+'/public/'+id+'/photos/'+uploadedIds.at(-1)).expect(404);
  for(let i=81;i<120;i++){const extra=(await http().post(cabinet+'/'+id+'/photos').set('Authorization',auth()).attach('file',Buffer.from('synthetic'),{filename:'qa.png',contentType:'image/png'}).expect(201)).body.id;uploadedIds.push(extra);}
  expect(new Set(uploadedIds).size).toBe(120);expect(mediaWrites).toBe(120);
  await http().post(cabinet+'/'+id+'/photos').set('Authorization',auth()).attach('file',Buffer.from('synthetic'),{filename:'qa.png',contentType:'image/png'}).expect(429);expect(mediaWrites).toBe(120);
  const publicPhoto=base+'/public/'+id+'/photos/'+photo,privatePhoto=cabinet+'/'+id+'/photos/'+photo;
  await http().get(publicPhoto).expect(404);
  await http().get(privatePhoto).set('Authorization',auth(other)).expect(404);
  await http().get(privatePhoto).set('Authorization',auth()).expect(200);
  let revision=(await readPage()).revision;const created:any[]=[];let firstReceipt:{work:string;payload:Record<string,unknown>;result:any}|undefined;
  const write=(work:string,payload:Record<string,unknown>,actor=owner)=>http().patch(endpoint+'/'+work+'/document').set('Authorization',auth(actor)).send(payload);
  for(let i=0;i<45;i++){
   const work=randomUUID();const payload={mode:'create',revision,requestKey:randomUUID(),title:'QA работа '+i,url:'https://example.test/qa-work/'+i,blocks:i===0?[{kind:'image',assetId:photo,caption:'Фото QA',alt:'',cover:true}]:[{kind:'paragraph',text:'Текст QA '+i}]};
   const saved=(await write(work,payload).expect(200)).body;expect(saved.item.id).toBe(work);expect(saved.item.work.id).toBe(work);expect(saved.item.membership).toBe('LISTED');created.push(saved.item);revision=saved.revision;
   if(i===0){firstReceipt={work,payload,result:saved};const retry=(await write(work,payload).expect(200)).body;expect(retry).toEqual(saved);await write(work,{...payload,title:'Другой intent'}).expect(409);await http().get(publicPhoto).expect(200);}
  }
  expect(firstReceipt).toBeDefined();const historicalRetry=(await write(firstReceipt!.work,firstReceipt!.payload).expect(200)).body;expect(historicalRetry).toEqual(firstReceipt!.result);expect((await readPage()).revision).toBe(revision);
  const listed=await listAll('LISTED');expect(listed).toHaveLength(45);expect(new Set(listed.map(item=>item.id))).toEqual(new Set(created.map(item=>item.id)));
  const duplicateMedia=await write(randomUUID(),{mode:'create',revision,requestKey:randomUUID(),title:'Повтор фото',url:'https://example.test/duplicate-photo',blocks:[{kind:'image',assetId:photo,caption:'QA',alt:'',cover:true}]});expect([400,409]).toContain(duplicateMedia.status);
  const duplicateUrl=await write(randomUUID(),{mode:'create',revision,requestKey:randomUUID(),title:'Повтор ссылки',url:'https://example.test/qa-work/0',blocks:[{kind:'paragraph',text:'QA'}]});expect([400,409]).toContain(duplicateUrl.status);
  expect(await listAll('LISTED')).toHaveLength(45);
  const firstPage=await readPage();expect(firstPage.nextCursor).toBeTruthy();
  const crossCursor=await http().get(endpoint).set('Authorization',auth()).query({membership:'ARCHIVED',cursor:firstPage.nextCursor});expect([400,409]).toContain(crossCursor.status);
  const order={workId:listed[0].id,otherId:listed[1].id,revision,requestKey:randomUUID()};
  const ordered=(await http().patch(endpoint+'/order').set('Authorization',auth()).send(order).expect(200)).body;revision=ordered.revision;
  expect((await listAll('LISTED')).slice(0,2).map(item=>item.id)).toEqual([listed[1].id,listed[0].id]);
  expect((await http().patch(endpoint+'/order').set('Authorization',auth()).send(order).expect(200)).body).toEqual(ordered);
  await http().patch(endpoint+'/order').set('Authorization',auth()).send({workId:listed[0].id,otherId:listed[10].id,revision,requestKey:randomUUID()}).expect(409);
  const staleCursor=await http().get(endpoint).set('Authorization',auth()).query({membership:'LISTED',cursor:firstPage.nextCursor});expect([400,409]).toContain(staleCursor.status);
  const old=created[0]; const publicWork=publicEndpoint+'/works/'+old.id;
  expect((await http().get(publicWork).expect(200)).body.item.studioProfile.works[0].id).toBe(old.id);
  await http().get(endpoint+'/'+old.id).set('Authorization',auth(other)).expect(404);
  await write(old.id,{mode:'edit',revision,workRevision:randomUUID(),requestKey:randomUUID(),title:'Старая версия',url:'https://example.test/qa-work/0',blocks:[{kind:'image',assetId:photo,caption:'QA',alt:'',cover:true}]}).expect(409);
  await http().patch(cabinet+'/'+id+'/works/'+old.id+'/document').set('Authorization',auth()).send({mode:'edit',revision:own.revision,title:'Старый writer',url:'https://example.test/stale',blocks:[{kind:'paragraph',text:'Старый writer'}]}).expect(409);
  await http().patch(cabinet+'/'+id+'/works/'+old.id+'/visibility').set('Authorization',auth()).send({action:'withdraw',revision:profileSaved.revision}).expect(409);
  await http().patch(cabinet+'/'+id+'/works/order').set('Authorization',auth()).send({workIds:[old.id],revision:profileSaved.revision}).expect(409);
  await http().patch(cabinet+'/'+id).set('Authorization',auth()).send({scope:'portfolio',works:[],description:'Старый writer',services:['Настройка DSP'],revision:profileSaved.revision}).expect(409);
  for(const item of created.slice(0,41)){
   const detail=(await http().get(endpoint+'/'+item.id).set('Authorization',auth()).expect(200)).body;
   const payload={action:'withdraw',revision,workRevision:detail.item.revision,requestKey:randomUUID()};
   const moved=(await http().patch(endpoint+'/'+item.id+'/visibility').set('Authorization',auth()).send(payload).expect(200)).body;
   expect(moved.item.membership).toBe('ARCHIVED');revision=moved.revision;
  }
  expect(await listAll('ARCHIVED')).toHaveLength(41);expect(await listAll('LISTED')).toHaveLength(4);
  expect((await http().get(publicWork).expect(200)).body.item).toBeNull();await http().get(publicPhoto).expect(404);await http().get(privatePhoto).set('Authorization',auth()).expect(200);
  const archived=(await http().get(endpoint+'/'+old.id).set('Authorization',auth()).expect(200)).body;
  const restored=(await http().patch(endpoint+'/'+old.id+'/visibility').set('Authorization',auth()).send({action:'restore',revision,workRevision:archived.item.revision,requestKey:randomUUID()}).expect(200)).body;
  expect(restored.item.id).toBe(old.id);expect(restored.item.membership).toBe('LISTED');await http().get(publicWork).expect(200);await http().get(publicPhoto).expect(200);
  const freshCard=async()=>(await http().get(cabinet).set('Authorization',auth()).expect(200)).body.items.find((row:any)=>row.id===id);
  let card=await freshCard();await http().patch(cabinet+'/'+id+'/visibility').set('Authorization',auth()).send({hidden:true,revision:card.revision}).expect(200);
  expect((await http().get(publicWork).expect(200)).body.item).toBeNull();await http().get(publicPhoto).expect(404);await http().get(endpoint+'/'+old.id).set('Authorization',auth()).expect(200);
  card=await freshCard();await http().patch(cabinet+'/'+id+'/visibility').set('Authorization',auth()).send({hidden:false,revision:card.revision}).expect(200);
  await http().get(publicWork).expect(200);await http().get(publicPhoto).expect(200);
  const activeRevision=(await readPage()).revision;await db.user.update({where:{id:owner},data:{isActive:false}});
  try{const forbiddenRead=await http().get(endpoint).set('Authorization',auth());expect([401,403,404]).toContain(forbiddenRead.status);const forbiddenReplay=await write(firstReceipt!.work,firstReceipt!.payload);expect([401,403,404]).toContain(forbiddenReplay.status);}
  finally{await db.user.update({where:{id:owner},data:{isActive:true}});}
  expect((await readPage()).revision).toBe(activeRevision);
  const snapshot=(await db.siteSettings.findUniqueOrThrow({where:{id:'default'},select:{partners:true}})).partners;expect(snapshot).toEqual(rawBefore);
 },90000);
 it('keeps historically unreadable archive rows identifiable without exposing or restoring unsafe content',async()=>{
  const appId='a0000000-0000-4000-8000-000000000001',id='studio-'+appId,work='c0000000-0000-4000-8000-000000000003',endpoint=cabinet+'/'+id+'/portfolio';
  await db.$transaction(async tx=>{await tx.$queryRaw`SELECT id FROM "SiteSettings" WHERE id='default' FOR UPDATE`;const entry=await tx.studioRegistry.findUniqueOrThrow({where:{studioId:id}});await tx.$queryRaw`SELECT set_config('usd.studio_registry_cutover','studio-registry-v1-approved',true)`;await tx.studioRegistry.update({where:{studioId:id},data:{active:true,activatedAt:new Date(),legacySnapshot:entry.legacySnapshot as any,payload:entry.payload as any}});});
  await activate(id);
  const result=(await http().get(endpoint).query({membership:'ARCHIVED'}).set('Authorization',auth()).expect(200)).body;
  expect(result.items).toMatchObject([{id:work,title:'Архив не меняется',membership:'ARCHIVED',unsupported:true}]);
  expect(result.items[0].work).toBeUndefined();expect(result.items[0].coverPhotoId).toBeUndefined();
  await http().get(endpoint+'/'+work).set('Authorization',auth(other)).expect(404);
  const ownDetail=await http().get(endpoint+'/'+work).set('Authorization',auth());expect([200,409]).toContain(ownDetail.status);if(ownDetail.status===200){expect(ownDetail.body.item.unsupported).toBe(true);expect(ownDetail.body.item.work).toBeUndefined();}
  const restore=await http().patch(endpoint+'/'+work+'/visibility').set('Authorization',auth()).send({action:'restore',revision:result.revision,workRevision:result.items[0].revision,requestKey:randomUUID()});expect([400,409]).toContain(restore.status);
  expect((await http().get(endpoint).query({membership:'ARCHIVED'}).set('Authorization',auth()).expect(200)).body.items).toEqual(result.items);
  expect((await http().get('/studios/public/'+id+'/works/'+work).expect(200)).body.item).toBeNull();
 },30000);
});
