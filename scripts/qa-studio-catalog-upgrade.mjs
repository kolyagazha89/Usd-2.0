// Run only on a newly created, empty, local PostgreSQL 18 database of this
// exact name. This is a migration rehearsal with synthetic data, not prod.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../backend/',import.meta.url)),require=createRequire(path.join(root,'package.json'));
const {Client}=require('pg');
const uri=new URL(process.env.DATABASE_URL??'postgresql://invalid/');
assert.equal(uri.protocol,'postgresql:');assert.ok(['127.0.0.1','localhost'].includes(uri.hostname));
assert.equal(uri.pathname,'/usd_studio_catalog_test');assert.equal(uri.search,'');assert.equal(uri.hash,'');
const migration='20261225200000_studio_catalog_projection',history=path.join(root,'prisma/migrations');
const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'usd-studio-catalog-upgrade-')),migrations=path.join(temporary,'migrations');
const pg=new Client({connectionString:uri.href});await pg.connect();
const appId='a0000000-0000-4000-8000-000000000001',studioId='studio-'+appId;
const photo='b0000000-0000-4000-8000-000000000002',archive='c0000000-0000-4000-8000-000000000003',logo='d0000000-0000-4000-8000-000000000004',work='e0000000-0000-4000-8000-000000000005';
const topic=studioId+':'+work,owner='qa-studio-owner',other='qa-studio-other',admin='qa-studio-admin';
const profile={city:'Тюмень',verifiedOn:'2025-01-01',contactUrl:'https://example.test/contact',services:['Настройка DSP']};
const legacy={id:studioId,name:'Легаси Ёлка',description:'Исходный профиль',tier:'STUDIO',studioPlacement:'USD_PRO',
 isPublished:true,isActive:true,sortOrder:1,ownerVisibilityVersion:4,ownerVisibilityRevision:'private-visibility-token',logoRevision:'private-logo-token',
 photoUrl:'https://usd-api-production.up.railway.app/media/public-file/SITE_ASSET/qa-logo',
 studioProfile:{...profile,logoPhotoId:logo,works:[{id:work,legacyKey:'project-1',title:'Историческая работа',description:'Текст сохранён',
  url:'https://example.test/old',photos:[{id:photo,caption:'Фронт'}],rawUnknown:{mustSurvive:['legacy']}}]}};
const generate=i=>{
 const id='00000000-0000-4000-8000-'+(i+100).toString(16).padStart(12,'0');
 return {id:'studio-'+id,name:'Студия '+String(i).padStart(3,'0'),tier:'STUDIO',studioPlacement:'USD_PRO',isPublished:true,isActive:true,
 sortOrder:0,studioProfile:{...profile,city:i%2?'Екатеринбург':i%4?'тюмень':'Тюмень',services:i===259?['Сборка Ёлка DSP']:['Установка']}};
};
const generated=Array.from({length:260},(_,i)=>generate(i));
const laterCover='b0000000-0000-4000-8000-000000000022';
generated[1].studioProfile.works=[{title:'Первый проект без фото',url:'https://example.test/no-photo'},
 {title:'Второй проект с фото',photos:[{id:laterCover,caption:'Фронт'}]}];
const manualBoth={id:'manual-both',name:'Партнёр и студия',tier:'STUDIO',isActive:true,isPublished:true,studioProfile:profile};
const official={...manualBoth,id:'official-studio',name:'Официальный партнёр',studioPlacement:'PARTNERS'};
const general={id:'general-sponsor',name:'Генеральный партнёр',tier:'GENERAL',isActive:true,isPublished:true};
const hidden={...legacy,id:'studio-f0000000-0000-4000-8000-000000000006',name:'Скрытая студия',hiddenByOwner:true};
const draft={...generated[0],id:'draft-studio',name:'Непубличный черновик',isPublished:false};
const invalid={...generated[0],id:'invalid-studio',name:'Неверный контакт',studioProfile:{...profile,contactUrl:'javascript:void(0)'}};
const malformed={...generated[0],id:'malformed-studio',name:'Неверный профиль',studioProfile:[]};
const duplicate={...generated[0],id:'ambiguous-studio',name:'Неоднозначная студия'};
const unusual={...generated[0],id:'legacy-ipv6',name:'Редкая старая ссылка',studioProfile:{...profile,city:'Москва',contactUrl:'https://[::1]/demo'}};
const oldLongId={...generated[0],id:'legacy-'+ 'x'.repeat(120),name:null,description:42,isActive:null};
const unrouteable={...generated[0],id:'legacy-'+ 'x'.repeat(170),name:'Недопустимый ID'};
const blankUnicodeId={...generated[0],id:'\u00a0',name:'Невидимый идентификатор'};
const dot={...generated[0],id:'.',name:'Точка не маршрут'};
const mixedGeneralFirst='studio-f0000000-0000-4000-8000-000000000007',mixedStudioFirst='studio-f0000000-0000-4000-8000-000000000008';
const mixed=[{...general,id:mixedGeneralFirst},{...generated[0],id:mixedGeneralFirst,name:'Студия с конфликтующим партнёром'},
 {...generated[0],id:mixedStudioFirst,name:'Студия со вторым конфликтом'},{...general,id:mixedStudioFirst}];
const badPort={...generated[0],id:'invalid-port',name:'Недопустимый порт',studioProfile:{...profile,city:'Не показывать',contactUrl:'https://example.test:99999/'}};
const badSpace={...generated[0],id:'invalid-space',name:'Недопустимый пробел',studioProfile:{...profile,city:'Не показывать',contactUrl:'https://example.test/a\u00a0b'}};
const badDate={...generated[0],id:'invalid-date',name:'Недопустимая дата',studioProfile:{...profile,verifiedOn:'2025-02-31'}};
const partners=[general,legacy,manualBoth,official,...generated,hidden,draft,invalid,malformed,duplicate,{...duplicate,isPublished:false},unusual,badPort,badSpace,badDate,oldLongId,unrouteable,blankUnicodeId,dot,...mixed];
try{
 assert.equal((await pg.query("SELECT count(*)::int AS n FROM pg_tables WHERE schemaname='public'")).rows[0].n,0,'empty, disposable fixture DB only');
 const version=Number((await pg.query("SELECT current_setting('server_version_num') AS n")).rows[0].n);assert.ok(version>=180000&&version<190000);
 await fs.mkdir(migrations);await fs.symlink(path.join(root,'node_modules'),path.join(temporary,'node_modules'));
 const config=path.join(temporary,'prisma.config.ts');
 await fs.writeFile(config,"import {defineConfig} from 'prisma/config'; export default defineConfig({schema:"+JSON.stringify(path.join(root,'prisma/schema.prisma'))+
  ",migrations:{path:"+JSON.stringify(migrations)+"},datasource:{url:process.env.DATABASE_URL!}});");
 const migrate=()=>{
  const r=spawnSync(path.join(root,'node_modules/.bin/prisma'),['migrate','deploy','--config',config],
   {cwd:temporary,env:{...process.env,DATABASE_URL:uri.href,PRISMA_HIDE_UPDATE_MESSAGE:'1'},encoding:'utf8',timeout:110000});
  if(r.status!==0)throw Error('Local migration failed: '+(r.stderr??'').slice(-4000));};
 for(const entry of await fs.readdir(history,{withFileTypes:true})){
  if((entry.isDirectory()&&entry.name<migration)||entry.name==='migration_lock.toml')
   await fs.cp(path.join(history,entry.name),path.join(migrations,entry.name),{recursive:entry.isDirectory()});
 }
 migrate();
 assert.equal((await pg.query(`SELECT to_regclass('"StudioCatalogEntry"') AS rel`)).rows[0].rel,null);
 // Existing source records, accepted owner IDs, archive, media registry and
 // stable comment/reaction topic already predate the new migration.
 const users=[owner,other,admin,...generated.map((_,i)=>'qa-owner-'+i)];
 await pg.query(`INSERT INTO "User"(id,email,"passwordHash",role,"updatedAt","emailVerifiedAt")
  SELECT id,id||'@example.invalid','synthetic',CASE WHEN id=$2 THEN 'ADMIN'::"UserRole" ELSE 'PARTICIPANT'::"UserRole" END,now(),now()
  FROM unnest($1::text[]) id`,[users,admin]);
 // Historical public contributions must already belong to real consenting
 // participants before migrations, not be fabricated by the new reader.
 // Use the same synthetic current document as the studio-owner gate fixture.
 const consentDoc='legal-document-photoProfileConsent-owner-gate-fixture';
 const legal={legalApproved:true,legalVersion:'1',documents:{photoProfileConsent:{targetId:consentDoc,url:'/test/consent'}}};
 await pg.query(`INSERT INTO "Participant"(id,"firstName","lastName","isPublic","publicationConsent","publicationConsentAt","publicationConsentVersion","updatedAt")
  SELECT 'fixture-public-'||id,'Участник','Тестовый',true,'{"identity":true}'::jsonb,now(),$2,now()
  FROM unnest($1::text[]) id`,[[owner,other],'publication-v1@'+consentDoc]);
 await pg.query(`UPDATE "User" SET "participantId"='fixture-public-'||id WHERE id=ANY($1::text[])`,[[owner,other]]);
 const archiveProfile={studioWorkArchive:[{id:archive,title:'Архив не меняется'}],
  studioWorkUploads:[{id:photo,contentType:'image/png'}],studioLogoUploads:[{id:logo,contentType:'image/png'}]};
 await pg.query(`INSERT INTO "StudioApplication"(id,"userId",name,"nameKey",profile,state,"partnerId","resolvedAt")
  VALUES($1,$2,$3,'легаси елка@тюмень',$4::jsonb,'ACCEPTED',$5,now())`,[appId,owner,legacy.name,JSON.stringify(archiveProfile),studioId]);
 await pg.query(`INSERT INTO "StudioApplication"(id,"userId",name,"nameKey",profile,state,"partnerId","resolvedAt")
  SELECT member->>'appId',member->>'owner',member->>'name',member->>'nameKey',member->'profile','ACCEPTED',member->>'id',now()
  FROM jsonb_array_elements($1::jsonb) member`,[JSON.stringify(generated.map((row,i)=>({...row,appId:row.id.slice(7),owner:'qa-owner-'+i,nameKey:'qa-studio-'+i,profile:{...row.studioProfile,...(i===1?{studioWorkUploads:[{id:laterCover,contentType:'image/png'}]}:{})}})))]);
 await pg.query(`INSERT INTO "StudioWorkReaction"(topic,"userId") VALUES($1,$2)`,[topic,other]);
 await pg.query(`INSERT INTO "StudioWorkComment"(id,topic,"userId","requestKey","requestIntent",body,"updatedAt")
  VALUES('old-comment',$1,$2,'old-request','fixture','Старый комментарий',now())`,[topic,other]);
 await pg.query(`INSERT INTO "StudioCommentReaction"("commentId","userId") VALUES('old-comment',$1)`,[owner]);
 await pg.query(`INSERT INTO "SiteSettings"(id,branding,homepage,stream,"liveResults",navigation,contacts,social,seo,legal,footer,registration,partners,"updatedAt")
  VALUES('default','{}','{}','{}','{}','{"featureControls":{"usdPro":true}}','{}','{}','{}',$2::jsonb,'{}','{}',$1::jsonb,now()) ON CONFLICT(id) DO UPDATE SET navigation=EXCLUDED.navigation,partners=EXCLUDED.partners,legal=EXCLUDED.legal`,[JSON.stringify(partners),JSON.stringify(legal)]);
 const sourceTables=['SiteSettings','StudioApplication','StudioWorkReaction','StudioWorkComment','StudioCommentReaction','User','Participant'];
 const snapshot=async()=>Promise.all(sourceTables.map(async name=>{
  const rows=(await pg.query(`SELECT to_jsonb(row) AS row FROM "${name}" row ORDER BY to_jsonb(row)::text`)).rows;
  const filenode=(await pg.query('SELECT pg_relation_filenode($1::regclass)::text AS node',['"'+name+'"'])).rows[0].node;
  return {rows,filenode};}));
 const before=await snapshot();
 await fs.cp(path.join(history,migration),path.join(migrations,migration),{recursive:true});migrate();
 assert.deepEqual(await snapshot(),before,'backfill never rewrites canonical rows or any historical relation');
 const projection=async()=> (await pg.query('SELECT "sourcePosition","studioId","publicMeta",payload FROM "StudioCatalogEntry" ORDER BY "sourcePosition"')).rows;
 const rows=await projection(),expected=partners.flatMap((item,i)=>item.tier==='STUDIO'?[{sourcePosition:i+1,studioId:item.id,payload:item}]:[]);
 assert.deepEqual(rows.map(({publicMeta,...row})=>row),expected);
 assert.equal(rows.some(row=>row.publicMeta.studioProfile?.works),false,'compact metadata never includes an article');
 const coverage=(await pg.query('SELECT count(*) FILTER(WHERE "publicCertified")::int AS certified,count(*)::int AS total FROM "StudioCatalogEntry"')).rows[0];
 assert.ok(coverage.certified>=260,'typical accepted studios use database-only eligibility');
 const fallback=(await pg.query('SELECT "studioId","publicCertified" FROM "StudioCatalogEntry" WHERE "studioId"=ANY($1::text[]) ORDER BY "studioId"',[[unusual.id,badPort.id,badSpace.id,badDate.id]])).rows;
 assert.equal(fallback.length,4);assert.ok(fallback.every(row=>!row.publicCertified),'legacy or invalid URLs and dates must go through the exact sanitizer');
 // A transaction from an old application writes only the old JSON column. Its
 // projection joins the same transaction, and a rollback rolls back both.
 await pg.query('BEGIN');
 await pg.query(`UPDATE "SiteSettings" SET partners=jsonb_set(partners,'{1,hiddenByOwner}','true') WHERE id='default'`);
 assert.equal((await pg.query('SELECT payload->\'hiddenByOwner\' AS hidden FROM "StudioCatalogEntry" WHERE "studioId"=$1',[studioId])).rows[0].hidden,true);
 await pg.query('ROLLBACK');
 assert.deepEqual(await projection(),rows);
 migrate();assert.deepEqual(await snapshot(),before);assert.deepEqual(await projection(),rows);
 console.log('PASS PG18 incremental upgrade: 260 accepted synthetic studios + historical studio/work/logo and archive/comments/likes unchanged, ordered projection exact, old writer rollback atomic, migration replay clean.');
 // E2E suite takes over this exact fixture DB, validating the public routes.
}finally{
 await pg.end();await fs.rm(temporary,{recursive:true,force:true});
}
