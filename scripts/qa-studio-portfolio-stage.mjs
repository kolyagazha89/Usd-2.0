// Bounded, private migration QA with synthetics only. The preceding populated
// registry QA must have finished before arguments can reach this test.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const backend=fileURLToPath(new URL('../backend/',import.meta.url)),require=createRequire(path.join(backend,'package.json'));
const {Client}=require('pg');
const url=new URL(process.env.DATABASE_URL??'postgresql://invalid/');
assert.equal(url.protocol,'postgresql:');assert.ok(['127.0.0.1','localhost'].includes(url.hostname));
assert.equal(url.pathname,'/usd_studio_catalog_test');assert.equal(url.search,'');assert.equal(url.hash,'');
const stage1=spawnSync(process.execPath,[fileURLToPath(new URL('./qa-studio-registry-upgrade.mjs',import.meta.url))],{stdio:'inherit',timeout:240000});
assert.equal(stage1.status,0,'populated registry migration must pass');
const migration=spawnSync(path.join(backend,'node_modules/.bin/prisma'),['migrate','deploy'],{cwd:backend,env:{...process.env,DATABASE_URL:url.href,PRISMA_HIDE_UPDATE_MESSAGE:'1'},encoding:'utf8',timeout:120000});
if(migration.status!==0)throw Error('Local portfolio migration failed: '+(migration.stderr??'').slice(-4000));
const pg=new Client({connectionString:url.href});await pg.connect();
const app='a0000000-0000-4000-8000-000000000001',studio='studio-'+app;
const work='e0000000-0000-4000-8000-000000000005';
const archive='c0000000-0000-4000-8000-000000000003';
const topic=studio+':'+work,otherStudio='studio-00000000-0000-4000-8000-000000000065';
const prepare=async(id=studio)=>(await pg.query('SELECT usd_prepare_studio_portfolio_stage($1) AS state',[id])).rows[0].state;
const staged=async(id=studio)=>(await pg.query('SELECT "workId"::text,"legacyAlias",membership,position,"rawWork","firstPublishedAt" FROM "StudioPortfolioStagedWork" WHERE "studioId"=$1 ORDER BY membership,position',[id])).rows;
const page=async(id=studio,member='LISTED',after=-1,count=24)=>(await pg.query('SELECT * FROM usd_studio_portfolio_stage_page($1,$2,$3,$4)',[id,member,after,count])).rows;
const current=async()=>(await pg.query('SELECT payload FROM "StudioCatalogueReadSource" WHERE "studioId"=$1',[studio])).rows[0].payload;
const profile=async()=>(await pg.query('SELECT profile FROM "StudioApplication" WHERE id=$1',[app])).rows[0].profile;
const sourceTables=['SiteSettings','StudioApplication','StudioWorkReaction','StudioWorkComment','StudioCommentReaction','StudioRegistry','StudioCatalogEntry','User'];
const freeze=async()=>Promise.all(sourceTables.map(async name=>{
 const rows=(await pg.query(`SELECT to_jsonb(r) AS row FROM "${name}" r ORDER BY to_jsonb(r)::text`)).rows;
 const filenode=(await pg.query('SELECT pg_relation_filenode($1::regclass)::text AS node',['"'+name+'"'])).rows[0].node;
 return {rows,filenode};
}));
const check=(id,reason)=>assert.equal(id,reason);
try{
 const before=await freeze();
 assert.equal((await pg.query('SELECT count(*)::int AS n FROM "StudioPortfolioStage"')).rows[0].n,0,'migration never mass stages or activates');
 const raw=(await current()).studioProfile.works[0],privateProfile=await profile();
 check(await prepare(),'STAGED');
 const rows=await staged();assert.equal(rows.length,2);
 const listed=rows.find(r=>r.membership==='LISTED');const archived=rows.find(r=>r.membership==='ARCHIVED');
 assert.equal(listed.workId,work);assert.equal(listed.legacyAlias,'project-1');assert.deepEqual(listed.rawWork,raw);
 assert.deepEqual(listed.rawWork.rawUnknown,{mustSurvive:['legacy']});
 assert.equal(archived.workId,archive);assert.deepEqual(archived.rawWork,privateProfile.studioWorkArchive[0]);
 assert.ok(rows.every(r=>r.firstPublishedAt===null),'historical dates remain unknown');
 assert.deepEqual(await page(),[{workId:work,legacyAlias:'project-1',position:0}]);assert.deepEqual(await page(studio,'LISTED',0),[]);
 assert.deepEqual(await page(studio,'ARCHIVED'),[{workId:archive,legacyAlias:null,position:0}]);
 await assert.rejects(page(studio,'BOGUS'),/Invalid portfolio stage page/);await assert.rejects(page(studio,'LISTED',-1,25),/Invalid portfolio stage page/);
 await assert.rejects(pg.query('UPDATE "StudioPortfolioStagedWork" SET "firstPublishedAt"=now() WHERE "studioId"=$1',[studio]),/check constraint/);
 check(await prepare(),'STAGED');assert.deepEqual(await staged(),rows);
 assert.deepEqual(await freeze(),before,'no source/profile/registry/topic/filenode changes');
 assert.equal((await pg.query('SELECT count(*)::int AS n FROM "StudioWorkReaction" WHERE topic=$1',[topic])).rows[0].n,1);
 assert.equal((await pg.query('SELECT count(*)::int AS n FROM "StudioWorkComment" WHERE topic=$1',[topic])).rows[0].n,1);
 check(await prepare(otherStudio),'UNMAPPED_ID');assert.deepEqual(await staged(otherStudio),[]);assert.deepEqual(await page(otherStudio),[]);
 const mutate=async(data)=>pg.query('UPDATE "StudioApplication" SET profile=$2::jsonb WHERE id=$1',[app,JSON.stringify(data)]);
 // A private archive or upload registry change invalidates even the current public-list diagnostic.
 await pg.query('BEGIN');
 await mutate({...privateProfile,studioWorkArchive:[...privateProfile.studioWorkArchive,{...raw,id:'f0000000-0000-4000-8000-000000000006'}]});
 assert.deepEqual(await page(),[]);check(await prepare(),'AMBIGUOUS_ALIAS');assert.deepEqual(await staged(),[]);await pg.query('ROLLBACK');
 assert.deepEqual(await page(),[{workId:work,legacyAlias:'project-1',position:0}]);
 await pg.query('BEGIN');await mutate({...privateProfile,studioWorkArchive:[{...raw}]});
 check(await prepare(),'DUPLICATE_ID');assert.deepEqual(await staged(),[]);await pg.query('ROLLBACK');
 await pg.query('BEGIN');
 await mutate({...privateProfile,studioWorkUploads:[]});assert.deepEqual(await page(),[]);check(await prepare(),'MEDIA_UNVERIFIED');
 assert.deepEqual(await staged(),[]);await pg.query('ROLLBACK');
 // A photo owned by a different accepted studio cannot be used in this snapshot.
 await pg.query('BEGIN');await mutate({...privateProfile,studioWorkArchive:[{...privateProfile.studioWorkArchive[0],photos:[{id:'b0000000-0000-4000-8000-000000000022'}]}]});
 check(await prepare(),'MEDIA_UNVERIFIED');assert.deepEqual(await staged(),[]);await pg.query('ROLLBACK');
 // Verify a multi-page archive; page shape never leaks rawWork or private profile.
 await pg.query('BEGIN');
 const many=Array.from({length:35},(_,i)=>({id:'a0000000-0000-4000-8000-'+(i+200).toString(16).padStart(12,'0'),title:'Историческая'}));
 await mutate({...privateProfile,studioWorkArchive:many});check(await prepare(),'STAGED');
 const p1=await page(studio,'ARCHIVED'),p2=await page(studio,'ARCHIVED',p1.at(-1).position);
 assert.equal(p1.length,24);assert.equal(p2.length,11);assert.deepEqual([...p1,...p2].map(r=>r.workId),many.map(r=>r.id));
 assert.ok([...p1,...p2].every(r=>Object.keys(r).sort().join(',')==='legacyAlias,position,workId'));await pg.query('ROLLBACK');
 // Stale legacy writing and then explicit synthetic active-source switch must invalidate prepared snapshot.
 await pg.query('BEGIN');
 await pg.query(`UPDATE "SiteSettings" SET partners=jsonb_set(partners,'{1,hiddenByOwner}','true') WHERE id='default'`);
 assert.deepEqual(await page(),[]);check(await prepare(),'STAGED');assert.deepEqual(await page(),[{workId:work,legacyAlias:'project-1',position:0}]);
 await pg.query('ROLLBACK');
 await pg.query('BEGIN');
 await pg.query("SELECT set_config('usd.studio_registry_cutover','studio-registry-v1-approved',true)");
 await pg.query('UPDATE "StudioRegistry" SET active=true,"activatedAt"=now() WHERE "studioId"=$1',[studio]);
 assert.deepEqual(await page(),[]);check(await prepare(),'STAGED');
 await pg.query(`UPDATE "StudioRegistry" SET payload=jsonb_set(payload,'{studioProfile,works,0,title}','"Новая версия"') WHERE "studioId"=$1`,[studio]);
 assert.deepEqual(await page(),[]);check(await prepare(),'STAGED');
 assert.equal((await staged()).find(r=>r.membership==='LISTED').rawWork.title,'Новая версия');
 // Legacy snapshot still contains old title; no fallback.
 await assert.rejects(pg.query(`UPDATE "SiteSettings" SET partners=jsonb_set(partners,'{1,hiddenByOwner}','true') WHERE id='default'`),/Legacy studio writer/);
 await pg.query('ROLLBACK');
 // Cascade does not add a dormant account-erasure restriction.
 await pg.query('BEGIN');
 const dormant='studio-00000000-0000-4000-8000-000000000167';
 check(await prepare(dormant),'STAGED');
 assert.equal((await pg.query('DELETE FROM "User" WHERE id=\'qa-owner-259\'')).rowCount,1);
 assert.equal((await pg.query('SELECT count(*)::int AS n FROM "StudioPortfolioStage" WHERE "studioId"=$1',[dormant])).rows[0].n,0);
 await pg.query('ROLLBACK');
 assert.deepEqual(await freeze(),before);
 console.log('PASS PG18 dormant portfolio stage: identity/alias/raw/ownership, bounded archive page, stale active/legacy/private sources, blocked ambiguity, dormant cascade, exact original source and topics.');
}finally{await pg.end();}
