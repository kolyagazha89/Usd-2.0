/** Disposable PostgreSQL stress/edge fixture. No live credentials or data. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {performance} from 'node:perf_hooks';
import pg from 'pg';
import {validServiceSocket} from '../scripts/ci-ordered179-migrate.mjs';
if(process.env.USD_COUNTRY_TITLE_ALIAS_BOUNDS_TEST!=='1'||process.env.USD_VENUE_LAN_MODE)throw new Error('Explicit isolated fixture only');
const u=new URL(process.env.DATABASE_URL??'');
if(u.protocol!=='postgresql:'||u.hostname!=='127.0.0.1'||!/^\d{1,5}$/.test(u.port)||Number(u.port)<1||Number(u.port)>65535||u.username!=='postgres'||u.pathname!=='/usd_country_title_alias_bounds_test'||u.search||u.hash)throw new Error('Use dedicated loopback PostgreSQL fixture');
const db=new pg.Client({connectionString:u.toString()});
const q=(sql,args=[])=>db.query(sql,args);
const pin='041e4ae8feec9c3447bc8fe1b3bb1d808ecfdc21ea3e1b7e2dd010e448b5e129';
const hash=v=>createHash('sha256').update(v).digest('hex');
const hold=e=>e.code==='23514'&&e.message.includes('NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED');
const appHold=e=>e.status===409&&e.response?.code==='NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED';
const actor='alias-bound-fixture-actor';
let app;
try{
 await db.connect();
 await q("SET statement_timeout='5s'; SET lock_timeout='3s'; SET TIME ZONE 'UTC'");
 const endpointSql="SELECT current_database() db,current_user username,current_schema() schema,current_setting('server_version_num')::int version,inet_server_addr()::text addr,inet_server_port() port";
 const [server]=(await q(endpointSql)).rows;
 assert.equal(server.db,'usd_country_title_alias_bounds_test');assert.equal(server.username,'postgres');assert.equal(server.schema,'public');assert.ok(server.version>=180000&&server.version<190000);
 // A GitHub-hosted Docker PG service sees its bridge IP, not the host's
 // explicitly pinned 127.0.0.1 URL. Outside Actions require real loopback.
 assert.ok(server.addr==='127.0.0.1/32'||(process.env.CI==='true'&&process.env.GITHUB_ACTIONS==='true'),'bridge endpoint is Actions CI only');
 assert.ok(validServiceSocket(server.addr,server.port,u),'unexpected dedicated service socket');
 const [{n}]=(await q('SELECT (SELECT count(*) FROM "User")+(SELECT count(*) FROM "Participant")+(SELECT count(*) FROM "Season")+(SELECT count(*) FROM "Registration")+(SELECT count(*) FROM "Disqualification")+(SELECT count(*) FROM "Stage")+(SELECT count(*) FROM "Result")+(SELECT count(*) FROM "Record")+(SELECT count(*) FROM "SeasonClassification")+(SELECT count(*) FROM "SeasonClassificationEntry")+(SELECT count(*) FROM "ParticipantMergeRedirect") AS n')).rows;
 assert.equal(Number(n),0,'fresh disposable database required');
 const dir=resolve('prisma/migrations'),source=readdirSync(dir,{withFileTypes:true}).filter(x=>x.isDirectory()).map(x=>x.name).sort().map(name=>({name,sha256:hash(readFileSync(resolve(dir,name,'migration.sql')))}));
 assert.ok(source.length>=184);assert.equal(hash(JSON.stringify(source.slice(0,184))),pin);
 const actual=(await q('SELECT migration_name AS name,checksum AS sha256,finished_at IS NOT NULL AND rolled_back_at IS NULL AS done FROM "_prisma_migrations" ORDER BY migration_name')).rows;
 assert.ok(actual.every(r=>r.done===true));assert.deepEqual(actual.map(({name,sha256})=>({name,sha256})),source);
 await q('INSERT INTO "User"(id,email,"passwordHash",role,"updatedAt") VALUES($1,$2,$3,\'ADMIN\',CURRENT_TIMESTAMP)',[actor,'fixture-alias-bound@example.invalid','synthetic']);
 // 256-node chain, 257-node star (initially 256), and 2,000 unrelated
 // disjoint aliases. No title or sanction is manufactured until after graph setup.
 const insertParticipants=async(prefix,n)=>q('INSERT INTO "Participant"(id,"firstName","lastName","updatedAt") SELECT $1||g::text,\'Synthetic\',\'Fixture\',CURRENT_TIMESTAMP FROM generate_series(1,$2::int) g',[prefix,n]);
 await insertParticipants('chain-',256);await insertParticipants('star-',257);await insertParticipants('outside-',4000);
 await q('INSERT INTO "ParticipantMergeRedirect"("sourceId","targetId","mergedByUserId",recovery) SELECT \'outside-\'||g::text,\'outside-\'||(g+2000)::text,$1,\'{}\'::jsonb FROM generate_series(1,2000) g',[actor]);
 await q('INSERT INTO "ParticipantMergeRedirect"("sourceId","targetId","mergedByUserId",recovery) SELECT \'chain-\'||g::text,\'chain-\'||(g+1)::text,$1,\'{}\'::jsonb FROM generate_series(1,255) g',[actor]);
 await q('INSERT INTO "ParticipantMergeRedirect"("sourceId","targetId","mergedByUserId",recovery) SELECT \'star-\'||g::text,\'star-1\',$1,\'{}\'::jsonb FROM generate_series(2,256) g',[actor]);
 const m=await import('../src/prisma/prisma.service.ts');const h=await import('../src/disqualifications/national-sanction-reconciliation.ts');
 const PrismaService=m.PrismaService??m.default?.PrismaService,appCheck=h.assertNationalFormatSanctionReconciled??h.default?.assertNationalFormatSanctionReconciled;
 app=new PrismaService();
 const [appEndpoint]=await app.$queryRaw`SELECT current_database() db,current_user username,current_schema() schema,current_setting('server_version_num')::int version,inet_server_addr()::text addr,inet_server_port() port`;
 assert.deepEqual(appEndpoint,server,'Prisma and raw clients must identify the same dedicated service endpoint');
 const since=performance.now();
 for(const start of ['chain-1','chain-128','chain-256','star-1','star-256']){
  const [{ids}]=(await q('SELECT usd_country_title_identity_ids($1) ids',[start])).rows;
  assert.equal(ids.length,256);assert.equal(new Set(ids).size,256);
  assert.ok(ids.every(id=>id.startsWith(start.split('-')[0]+'-')));
  await app.$transaction(tx=>appCheck(tx,start));
 }
 const [unrelated]=(await q('SELECT usd_country_title_identity_ids($1) ids',['outside-1'])).rows;
 assert.deepEqual([...unrelated.ids].sort(),['outside-1','outside-2001']);
 console.log('PASS 256-node boundary, both orientations, unrelated 2000 alias pairs excluded; bounded synthetic sample ms',Math.round(performance.now()-since));
 // Existing published non-RU title at the opposite end of the chain must
 // hold both app and SQL sides, without rewriting the title or issuing sanction.
 await q('INSERT INTO "Direction"(id,name,"updatedAt") VALUES(\'bound-direction\',\'Fixture\',CURRENT_TIMESTAMP)');
 await q('INSERT INTO "Class"(id,"directionId",code,name,"updatedAt") VALUES(\'bound-class\',\'bound-direction\',\'BOUND_FIXTURE\',\'Fixture\',CURRENT_TIMESTAMP)');
 await q('INSERT INTO "Season"(id,name,year,"seriesCode","updatedAt") VALUES(\'bound-kz-season\',\'Fixture\',2193,\'KZ\',CURRENT_TIMESTAMP)');
 await q('INSERT INTO "SeasonClassification"(id,"seasonId","classId","protocolUrl","publishedAt","closedAt") VALUES(\'bound-edition\',\'bound-kz-season\',\'bound-class\',\'https://example.invalid/fixture\',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)');
 await q('INSERT INTO "SeasonClassificationEntry"("classificationId","participantId",place) VALUES(\'bound-edition\',\'chain-256\',1)');
 const [{blocked}]=(await q('SELECT usd_country_title_sanction_history($1,\'FORMAT\',NULL,NULL) blocked',['chain-1'])).rows;
 assert.equal(blocked,true);await assert.rejects(app.$transaction(tx=>appCheck(tx,'chain-1')),appHold);
 const insertBan=p=>q('INSERT INTO "Disqualification"(id,"participantId",scope,reason,"issuedByUserId","updatedAt") VALUES($1,$2,\'FORMAT\',\'Synthetic fixture\',$3,CURRENT_TIMESTAMP)',['bound-ban-'+p,p,actor]);
 await assert.rejects(insertBan('chain-1'),hold);
 console.log('PASS opposite-end retained title holds actual app and SQL mutation at inclusive bound');
 // A malformed raw graph can become oversized without a title. Do not
 // silently truncate it or infer a canonical identity from its first 256 IDs.
 await q('INSERT INTO "ParticipantMergeRedirect"("sourceId","targetId","mergedByUserId",recovery) VALUES(\'star-257\',\'star-1\',$1,\'{}\'::jsonb)',[actor]);
 for(const start of ['star-1','star-257']){
  await assert.rejects(q('SELECT usd_country_title_identity_ids($1)',[start]),hold);
  await assert.rejects(app.$transaction(tx=>appCheck(tx,start)),appHold);
  await assert.rejects(insertBan(start),hold);
 }
 const [{n:count}]=(await q('SELECT count(*) AS n FROM "Disqualification"')).rows;
 assert.equal(Number(count),0);
 console.log('PASS oversized graph fails closed in resolver, application precheck and database guard, no sanction written');
 console.log('PASS exact source history and synthetic alias boundary performance',source.length);
}finally{await app?.$disconnect();await db.end();}
