import {resolve} from 'node:path';
import {StudioCatalogController} from '../src/site-settings/studio-catalog.controller';
import {StudioCatalogService} from '../src/site-settings/studio-catalog.service';
import {StudioDiscussionController} from '../src/site-settings/studio-discussion.controller';
import {StudioDiscussionService} from '../src/site-settings/studio-discussion.service';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {ValidationPipe,type INestApplication} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {JwtService} from '@nestjs/jwt';
import {Test} from '@nestjs/testing';
import {JwtAuthGuard} from '../src/auth/jwt-auth.guard';
import {RolesGuard} from '../src/auth/roles.guard';
import {MediaService} from '../src/media/media.service';
import {PrismaModule} from '../src/prisma/prisma.module';
import {PrismaService} from '../src/prisma/prisma.service';
import {SiteSettingsController} from '../src/site-settings/site-settings.controller';
import {SiteSettingsService} from '../src/site-settings/site-settings.service';
import {StudioApplicationsController} from '../src/site-settings/studio-applications.controller';
import {StudioApplicationsService} from '../src/site-settings/studio-applications.service';
import {StudioGalleryService} from '../src/site-settings/studio-gallery.service';

const suite=process.env.USD_STUDIO_PG_BROWSER==='1'?describe:describe.skip;
suite('studio publishing and discussion on disposable PostgreSQL 18',()=>{
 const appId='a0000000-0000-4000-8000-000000000001',studioId='studio-'+appId;
 const pic='b0000000-0000-4000-8000-000000000002',archiveId='c0000000-0000-4000-8000-000000000003';
 const owner='studio-owner',other='studio-stranger',admin='studio-admin';
 const photoBytes=Buffer.from('synthetic-studio-image');
 const rawWork={title:'Distinct private candidate project',url:'https://example.test/work',photos:[{id:pic,caption:'Фронт'}],
  rawUnknown:{keep:['A']}};
 const studio={id:studioId,name:'Distinct candidate studio',tier:'STUDIO',isActive:true,isPublished:true,sortOrder:0,
  studioProfile:{city:'Тюмень',services:['DSP'],verifiedOn:'2025-01-01',contactUrl:'https://example.test/contact',works:[rawWork]}};
 const archiveProfile={studioWorkArchive:[{id:archiveId,title:'Архив'}],studioWorkUploads:[{id:pic,contentType:'image/png'}]};
 const flag='USD_STUDIO_OWNER_VISIBILITY_ENABLED',prior=process.env[flag];
 let pg:PrismaService,app:INestApplication;
 const tokens:Record<string,string>={};
 const consentDoc='legal-document-photoProfileConsent-studio-browser-fixture';
 const legal={legalApproved:true,legalVersion:'1',documents:{photoProfileConsent:{targetId:consentDoc,url:'/test/consent'}}};
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgres:','postgresql:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||
   url.pathname!=='/usd_studio_owner_visibility_test'||url.search||url.hash)throw new Error('Empty loopback usd_studio_owner_visibility_test database required');
  delete process.env[flag];
  const compiled=await Test.createTestingModule({imports:[PrismaModule],controllers:[StudioApplicationsController,SiteSettingsController,StudioDiscussionController,StudioCatalogController],providers:[
   StudioApplicationsService,SiteSettingsService,StudioGalleryService,StudioDiscussionService,StudioCatalogService,
   {provide:MediaService,useValue:{readStudioPhoto:async()=>photoBytes}},
  ]}).compile();
  pg=compiled.get(PrismaService);app=compiled.createNestApplication();
  await pg.$connect();
  const [version]=await pg.$queryRaw<{number:string}[]>`SELECT current_setting('server_version_num') AS number`;
  if(Number(version.number)<180000||Number(version.number)>=190000||await pg.user.count()||await pg.studioApplication.count())
   throw new Error('Empty PostgreSQL 18 fixture required');
  const jwt=new JwtService({secret:'disposable-studio-visibility-fixture-key'});
  const reflector=compiled.get(Reflector);
  app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,pg),new RolesGuard(reflector,pg));
  app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));
  await app.init();
  const r=await pg.role.create({data:{key:'privacy-test-judge',name:'Fixture judge',permissions:{stages:['view']}}});
  for(const id of [owner,other,admin]){
   const participantId=id===admin?null:id+'-participant';
   if(participantId)await pg.participant.create({data:{id:participantId,firstName:'Комментатор',lastName:id,
    publicationConsent:{identity:true},publicationConsentAt:new Date(),publicationConsentVersion:'publication-v1@'+consentDoc}});
   await pg.user.create({data:{id,email:id+'@example.invalid',role:id===admin?'ADMIN':'PARTICIPANT',
    emailVerifiedAt:new Date(),passwordHash:'synthetic-fixture',participantId,customRoleId:id===owner?r.id:null}});
   const fid='family-'+id;
   await pg.refreshSession.create({data:{familyId:fid,userId:id,expiresAt:new Date(Date.now()+900000),tokenHash:'fixture-'+id}});
   tokens[id]='Bearer '+jwt.sign({sub:id,fid},{issuer:process.env.JWT_ISSUER??'usd-2.0-api',
    audience:process.env.JWT_AUDIENCE??'usd-2.0-client',expiresIn:'15m'});
  }
  await pg.studioApplication.create({data:{id:appId,userId:owner,name:studio.name,nameKey:'fixture-unique-name',
   state:'ACCEPTED',partnerId:studioId,profile:archiveProfile,resolvedAt:new Date()}});
  const navigation={featureControls:{usdPro:true}},partners=[studio];
  await pg.siteSettings.upsert({where:{id:'default'},update:{navigation,partners,legal},create:{id:'default',
   branding:{},homepage:{},stream:{},liveResults:{},navigation,contacts:{},social:{},seo:{},legal,footer:{},registration:{},partners}});
 },40000);
 afterAll(async()=>{
  if(app)await app.close();
  if(prior===undefined)delete process.env[flag];else process.env[flag]=prior;
 });

 it('drives the exact built owner frontend against real Nest/PostgreSQL',async()=>{
  process.env[flag]='true';
  await app.listen(0,'127.0.0.1');
  const bound=app.getHttpServer().address();
  if(!bound||typeof bound==='string')throw new Error('Loopback required');
  const exec=promisify(execFile);
  try{
   const result=await exec('node',[resolve('../scripts/qa-studio-postgres-browser.mjs')],{timeout:220000,env:{...process.env,
    USD_SMOKE_PORT:String(bound.port),USD_SMOKE_AUTH:tokens[owner],USD_SMOKE_OTHER:tokens[other],USD_SMOKE_OWNER:owner,USD_SMOKE_STUDIO:studioId}});
   console.log(result.stdout.trim());
  }catch(e){const err=e as {stdout?:string;stderr?:string;message?:string};throw new Error((err.stdout??'')+'\n'+(err.stderr??'')+'\n'+(err.message??''));}
 },230000);
});
