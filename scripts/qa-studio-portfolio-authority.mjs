// Standalone populated fixture + canonical repository transaction QA.
// Run from backend with generated Prisma client and tsx loader; no real provider.
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {PrismaService} from '../backend/src/prisma/prisma.service.ts';
import {openFixtureProfile,publicStudioFixtureLegal} from '../backend/test/studio-public-owner-fixture.ts';
import {lockStudioSource} from '../backend/src/site-settings/studio-source.ts';
import {writeStudioDocument} from '../backend/src/site-settings/studio-work-document.ts';
import {
 canonicalPortfolioState,canonicalPortfolioStates,lockCanonicalPortfolio,readCanonicalWork,readCanonicalPortfolioPage,
 canonicalAssetIds,insertCanonicalAsset,isCanonicalAssetListed,readCanonicalListedWorkByAsset,readCanonicalMutation,mutateCanonicalWork,swapCanonicalWorks
} from '../backend/src/site-settings/studio-portfolio-repository.ts';
const uri=new URL(process.env.DATABASE_URL??'postgresql://invalid/');
assert.equal(uri.protocol,'postgresql:');assert.ok(['127.0.0.1','localhost'].includes(uri.hostname));assert.equal(uri.pathname,'/usd_studio_catalog_test');
assert.equal(uri.search,'');assert.equal(uri.hash,'');
const prior=spawnSync(process.execPath,[fileURLToPath(new URL('./qa-studio-portfolio-stage.mjs',import.meta.url))],{stdio:'inherit',timeout:280000});
assert.equal(prior.status,0,'populated migration and staging rehearsal must pass');
const db=new PrismaService();await db.$connect();
const app='a0000000-0000-4000-8000-000000000001',studio='studio-'+app,legacy='e0000000-0000-4000-8000-000000000005';
const photo='b0000000-0000-4000-8000-000000000002',topic=studio+':'+legacy,dormant='studio-00000000-0000-4000-8000-000000000167';
const noKey=()=>randomUUID();
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const tx=fn=>db.$transaction(async client=>{await lockStudioSource(client,studio);await lockCanonicalPortfolio(client,studio);return fn(client);},{timeout:18000});
const state=()=>db.$transaction(q=>canonicalPortfolioState(q,studio));
const get=id=>db.$transaction(q=>readCanonicalWork(q,studio,id));
const page=(member='LISTED',cursor=null,limit=24)=>db.$transaction(q=>readCanonicalPortfolioPage(q,studio,member,cursor,limit),{isolationLevel:'RepeatableRead'});
const mutation=async(input)=>tx(q=>mutateCanonicalWork(q,studio,input));
const request=async(kind,id,payload)=>{
 const current=await state(),old=kind==='create'?null:await get(id),key=noKey();
 const data={kind,id,expectedRevision:current.revision,...(old?{expectedWorkRevision:old.revision}:{}),...(payload?{payload}:{}),requestKey:key};
 return {...data,requestFingerprint:digest(data)};
};
const rich=(id,url,asset)=>writeStudioDocument([],id,{mode:'create',title:'QA '+id.slice(-8),url,
 blocks:[{kind:'paragraph',text:'Синтетический текст'},...(asset?[{kind:'image',assetId:asset,caption:'QA',alt:'',cover:true}]:[])]},new Set(asset?[asset]:[]))[0];
let activated=false;
try{
 // Stage predecessor proof already passed. Set current real linked owner consent for publication timestamps.
 const owner=(await db.studioApplication.findUniqueOrThrow({where:{id:app},select:{userId:true}})).userId;
 await db.siteSettings.update({where:{id:'default'},data:{legal:publicStudioFixtureLegal}});
 await openFixtureProfile(db,owner);
 assert.equal(await state(),null);
 // Neither a normal port nor a synthetic guard by itself can activate dormant registry.
 await assert.rejects(db.$executeRaw`SELECT usd_activate_studio_portfolio_fixture(${studio})`);
 await assert.rejects(db.$transaction(async q=>{
  await q.$queryRaw`SELECT set_config('usd.studio_portfolio_cutover','synthetic-portfolio-v1-reviewed',true)`;
  return q.$executeRaw`SELECT usd_activate_studio_portfolio_fixture(${dormant})`;
 }));
 await db.$transaction(async q=>{
  await q.$queryRaw`SELECT id FROM "SiteSettings" WHERE id='default' FOR UPDATE`;
  await q.$queryRaw`SELECT set_config('usd.studio_registry_cutover','studio-registry-v1-approved',true)`;
  await q.studioRegistry.update({where:{studioId:studio},data:{active:true,activatedAt:new Date()}});
 });
 // Use a real historic uppercase UUID, preserving original raw unknown fields.
 await db.$executeRaw`UPDATE "StudioRegistry" SET payload=jsonb_set(payload,'{studioProfile,works,0,id}',to_jsonb(${legacy.toUpperCase()}::text)) WHERE "studioId"=${studio}`;
 const origin=(await db.studioRegistry.findUniqueOrThrow({where:{studioId:studio}})).payload;
 const privateProfile=(await db.studioApplication.findUniqueOrThrow({where:{id:app}})).profile;
 await assert.rejects(db.$transaction(async q=>{
  await q.$queryRaw`SELECT set_config('usd.studio_portfolio_cutover','synthetic-portfolio-v1-reviewed',true)`;
  await q.$queryRaw`SELECT usd_prepare_studio_portfolio_stage(${studio})`;
  await q.$executeRaw`UPDATE "StudioPortfolioStagedWork" SET "rawWork"=jsonb_set("rawWork",'{title}','"tampered"') WHERE "studioId"=${studio} AND "workId"=${legacy}::uuid`;
  await q.$executeRaw`INSERT INTO "StudioPortfolioAuthority"("studioId",revision,"activatedAt") VALUES(${studio},${randomUUID()},now())`;
  // Copy *every* row and asset from the tampered stage, satisfying counts/FKs.
  // Only the independent exact source->stage comparison should reject this.
  await q.$executeRaw`INSERT INTO "StudioPortfolioAsset"("studioId","assetId","contentType","createdAt")
   SELECT ${studio},(p->>'id')::uuid,p->>'contentType',NULL FROM "StudioApplication" a CROSS JOIN LATERAL jsonb_array_elements(a.profile->'studioWorkUploads') p WHERE a.id=${app}`;
  await q.$executeRaw`INSERT INTO "StudioPortfolioWork"("studioId","workId","legacyAlias",membership,"position",revision,payload,"urlKey","firstPublishedAt")
   SELECT "studioId","workId","legacyAlias",membership,"position",gen_random_uuid()::text,"rawWork",usd_studio_fixture_url_key("rawWork"),NULL FROM "StudioPortfolioStagedWork" WHERE "studioId"=${studio}`;
  await q.$executeRaw`INSERT INTO "StudioPortfolioWorkPhoto"("studioId","workId","assetId",membership)
   SELECT w."studioId",w."workId",(p->>'id')::uuid,w.membership FROM "StudioPortfolioWork" w
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(w.payload->'photos','[]'::jsonb)) p WHERE w."studioId"=${studio}`;
 }),/Initial canonical portfolio does not match exact staged source/);
 assert.equal(await state(),null,'complete tampered-source copy rejected atomically');
 await db.$transaction(async q=>{
  await q.$queryRaw`SELECT set_config('usd.studio_portfolio_cutover','synthetic-portfolio-v1-reviewed',true)`;
  await q.$executeRaw`SELECT usd_activate_studio_portfolio_fixture(${studio})`;
 });
 activated=true;
 const initial=await get('project-1');assert.equal(initial.id,legacy);assert.deepEqual(initial.payload,origin.studioProfile.works[0]);
 assert.equal(initial.firstPublishedAt,null);assert.equal((await page()).total,1);assert.equal((await page('ARCHIVED')).total,1);
 const meta=(await page()).items[0].payload;assert.equal(meta.title,initial.payload.title);assert.equal(meta.rawUnknown,undefined);
 await assert.rejects(db.$transaction(async q=>{
  // A malformed historical selected field must not become valid by dropping
  // explicit JSON null in the bounded projection; roll back the synthetic fault.
  await q.$executeRaw`UPDATE "StudioPortfolioWork" SET payload=jsonb_set(payload,'{description}','null') WHERE "studioId"=${studio} AND "workId"=${legacy}::uuid`;
  const detail=await readCanonicalWork(q,studio,legacy),summary=(await readCanonicalPortfolioPage(q,studio,'LISTED')).items[0];
  assert.equal(detail.payload.description,null);assert.equal(summary.payload.description,null);
  assert.ok(Object.hasOwn(summary.payload,'description'));throw Error('synthetic-summary-rollback');
 }),/synthetic-summary-rollback/);
 assert.equal(await db.$transaction(q=>isCanonicalAssetListed(q,studio,photo)),true);
 assert.equal((await db.$transaction(q=>readCanonicalListedWorkByAsset(q,studio,photo))).id,legacy);
 assert.equal((await db.$queryRaw`SELECT "createdAt" FROM "StudioPortfolioAsset" WHERE "studioId"=${studio} AND "assetId"=${photo}::uuid`)[0].createdAt,null);
 assert.deepEqual((await db.$queryRaw`SELECT * FROM usd_studio_portfolio_stage_page(${studio},'LISTED')`),[]);
 await assert.rejects(db.$executeRaw`UPDATE "StudioRegistry" SET payload=jsonb_set(payload,'{studioProfile,works}','[]') WHERE "studioId"=${studio}`);
 await assert.rejects(db.$executeRaw`UPDATE "StudioApplication" SET profile=jsonb_set(profile,'{studioWorkArchive}','[]') WHERE id=${app}`);
 await assert.rejects(db.$executeRaw`UPDATE "StudioApplication" SET profile=jsonb_set(profile,'{studioWorkUploads}','[]') WHERE id=${app}`);
 await assert.rejects(db.$executeRaw`UPDATE "StudioPortfolioAuthority" SET "listedCount"=0 WHERE "studioId"=${studio}`);
 await assert.rejects(db.$transaction(q=>q.$executeRaw`UPDATE "StudioPortfolioWork" SET payload=jsonb_set(payload,'{photos}','[]') WHERE "studioId"=${studio} AND "workId"=${legacy}::uuid`));
 const withdrawn=await mutation(await request('withdraw',legacy));assert.equal(withdrawn.membership,'ARCHIVED');
 assert.equal(await db.$transaction(q=>isCanonicalAssetListed(q,studio,photo)),false);
 const restored=await mutation(await request('restore',legacy));assert.equal(restored.membership,'LISTED');assert.equal(restored.legacyAlias,'project-1');
 assert.deepEqual(restored.payload,origin.studioProfile.works[0]);
 assert.equal(await db.$transaction(q=>isCanonicalAssetListed(q,studio,photo)),true);
 // Independent rows and asset registry exceed the previous lifetime totals.
 const assets=Array.from({length:81},()=>randomUUID());
 await tx(async q=>{for(const asset of assets)await insertCanonicalAsset(q,studio,asset,'image/png');});
 assert.equal((await db.$queryRaw`SELECT count(*)::int n FROM "StudioPortfolioAsset" WHERE "studioId"=${studio}`)[0].n,82);
 assert.deepEqual(await db.$transaction(q=>canonicalAssetIds(q,studio,[assets[80]])),[assets[80]]);
 const ids=Array.from({length:45},()=>randomUUID());
 let originalRequest,originalResult;
 for(let i=0;i<ids.length;i++){
  const id=ids[i],input=await request('create',id,rich(id,'https://example.test/work-'+i,i===0?assets[80]:null));
  const result=await mutation(input);assert.equal(result.id,id);assert.ok(result.firstPublishedAt instanceof Date);
  if(i===0){originalRequest=input;originalResult=result;}
 }
 assert.equal((await page()).total,46,'no eight/forty listed cap');
 const p1=await page(),p2=await page('LISTED',p1.nextCursor);
 assert.equal(p1.items.length,24);assert.equal(p2.items.length,22);assert.equal(p2.nextCursor,null);
 assert.equal(new Set([...p1.items,...p2.items].map(w=>w.id)).size,46);
 const duplicate=randomUUID();
 await assert.rejects(mutation(await request('create',duplicate,rich(duplicate,'https://EXAMPLE.test/work-0'))));
 await assert.rejects(mutation(await request('create',duplicate,rich(duplicate,'https://example.test/unique',assets[80]))));
 const foreign=randomUUID();
 await assert.rejects(mutation(await request('create',foreign,rich(foreign,'https://example.test/foreign','b0000000-0000-4000-8000-000000000022'))));
 // Lost response, then edit: replay returns exact previous snapshot, not new payload.
 const edited=await mutation(await request('edit',ids[0],rich(ids[0],'https://example.test/work-0',assets[80])));
 assert.notEqual(edited.revision,originalResult.revision);
 assert.deepEqual(await mutation(originalRequest),originalResult);
 assert.deepEqual(await db.$transaction(q=>readCanonicalMutation(q,studio,originalRequest.requestKey,originalRequest.requestFingerprint)),{kind:'work',work:originalResult});
 await assert.rejects(db.$transaction(q=>readCanonicalMutation(q,studio,originalRequest.requestKey,'f'.repeat(64))));
 await assert.rejects(page('LISTED',p1.nextCursor),'stale snapshot cursor must restart');
 const swapPage=await page(),swapInput={workId:swapPage.items[0].id,otherId:swapPage.items[1].id,expectedRevision:(await state()).revision,requestKey:noKey()};
 const swap={...swapInput,requestFingerprint:digest(swapInput)};
 const swapped=await tx(q=>swapCanonicalWorks(q,studio,swap));assert.deepEqual(swapped.items.map(w=>w.id),[swap.otherId,swap.workId]);
 assert.deepEqual(await tx(q=>swapCanonicalWorks(q,studio,swap)),swapped);
 const c1=randomUUID(),c2=randomUUID();
 const competing=await Promise.all([request('create',c1,rich(c1,'https://example.test/concurrent-1')),request('create',c2,rich(c2,'https://example.test/concurrent-2'))]);
 const concurrency=await Promise.allSettled(competing.map(mutation));assert.equal(concurrency.filter(r=>r.status==='fulfilled').length,1);
 for(const id of ids.slice(0,42))await mutation(await request('withdraw',id));
 const archivePage=await page('ARCHIVED'),archiveSecond=await page('ARCHIVED',archivePage.nextCursor);
 assert.equal(archivePage.total,43);assert.equal(archivePage.items.length,24);assert.equal(archiveSecond.items.length,19);
 assert.equal((await page()).total,5);
 const resurrected=await mutation(await request('restore',ids[0]));assert.equal(resurrected.membership,'LISTED');
 assert.equal(await db.$transaction(q=>isCanonicalAssetListed(q,studio,assets[80])),true);
 assert.equal(await db.$transaction(q=>canonicalPortfolioStates(q,[studio,dormant])).then(x=>x.size),1);
 assert.deepEqual((await db.studioRegistry.findUniqueOrThrow({where:{studioId:studio}})).payload,origin,'legacy JSON frozen, not second writer');
 assert.deepEqual((await db.studioApplication.findUniqueOrThrow({where:{id:app}})).profile,privateProfile,'legacy private archive/uploads frozen');
 assert.equal(await db.studioWorkReaction.count({where:{topic}}),1);assert.equal(await db.studioWorkComment.count({where:{topic}}),1);
 await assert.rejects(db.$executeRaw`DELETE FROM "User" WHERE id='qa-studio-owner'`,'active account erasure still requires review');
 console.log('PASS PG18 canonical portfolio: fixture-only guarded activation, frozen old writer, 46 listed/43 archive/82 uploads, indexed pages, media/URL and alias identity, stale/concurrent CAS, exact retry, topic preservation, no live activation.');
}finally{await db.$disconnect();}
