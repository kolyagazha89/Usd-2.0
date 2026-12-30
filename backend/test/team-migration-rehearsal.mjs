// Run only on an explicitly created, empty, local synthetic PostgreSQL 18 database.
import assert from 'node:assert/strict';
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import pg from 'pg';
const baselineRef=process.env.USD_TEAMS_BASELINE_REF??'aa55edbf65ed5aa79272de5843dec27464165ed8';
const url=new URL(process.env.DATABASE_URL??'');
assert.ok(['localhost','127.0.0.1'].includes(url.hostname)&&(url.pathname==='/usd_teams_test'||/^\/usd_teams_rehearsal_[a-z0-9_]+$/.test(url.pathname)),'Refusing non-local/non-rehearsal database');
const db=new pg.Client({connectionString:url.toString()});await db.connect();
try{
 assert.match((await db.query('SHOW server_version')).rows[0].server_version,/^18\./);
 assert.equal(Number((await db.query("SELECT count(*) FROM pg_tables WHERE schemaname='public'")).rows[0].count),0,'Rehearsal requires a fresh, empty database');
 const migrations=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../prisma/migrations');
 const target='20261030060000_team_commanders';
 // Rehearse this additive change on the current-main schema snapshot. Historical
 // migrations include enum-add-and-use SQL that cannot be replayed as one PG query.
 const scratch=await mkdtemp(path.join(tmpdir(),'usd-team-baseline-'));
 try {
  const schema=path.join(scratch,'baseline.prisma');
  await writeFile(schema,execFileSync('git',['show',baselineRef+':backend/prisma/schema.prisma']));
  const baseline=execFileSync('npx',['prisma','migrate','diff','--from-empty','--to-schema',schema,'--script'],{encoding:'utf8'});
  await db.query(baseline);
 } finally {await rm(scratch,{recursive:true,force:true})}
 await db.query(`INSERT INTO "Participant" (id,"firstName","lastName",team,"updatedAt") VALUES ('teams-rehearsal-sentinel','Synthetic','Migration','  Historic Team Unchanged  ',now())`);
 const before=(await db.query('SELECT row_to_json(p) AS data FROM "Participant" p')).rows;
 await db.query(await readFile(path.join(migrations,target,'migration.sql'),'utf8'));
 // Rehearse the new strictly nullable team-photo column on the same PG18 DB.
 await db.query(await readFile(path.join(migrations,'20261102134500_team_post_photo_gallery','migration.sql'),'utf8'));
 const galleryColumn=await db.query(`SELECT attnotnull FROM pg_attribute WHERE attrelid='"TeamPost"'::regclass AND attname='images' AND NOT attisdropped`);
 assert.equal(galleryColumn.rows.length,1,'TeamPost gallery column must exist');
 assert.equal(galleryColumn.rows[0].attnotnull,false,'Gallery migration must remain nullable for old posts');
 assert.deepEqual((await db.query('SELECT row_to_json(p) AS data FROM "Participant" p')).rows,before,'Existing participant fields must be byte-for-byte unchanged');
 // This suite starts from a pre-feature baseline; the generated Prisma
 // client requires every later additive column before running team E2E.
 await db.query(await readFile(path.join(migrations,'20261116180000_participant_publication_consent','migration.sql'),'utf8'));
 await db.query(await readFile(path.join(migrations,'20261116184500_official_protocol_consent','migration.sql'),'utf8'));
 await db.query(await readFile(path.join(migrations,'20261214065500_market_storefront_settings','migration.sql'),'utf8'));
 // Country/series and authority expansion must be rehearsed on this historical
 // schema before the exact new Prisma User client and role relations are used.
 for(const migration of [
  '20261230130000_country_competition_series_foundation',
  '20261230133000_record_series_provenance_expand',
  '20261230140000_sport_authority_grants_expand',
 ])await db.query(await readFile(path.join(migrations,migration,'migration.sql'),'utf8'));

 const marketColumn=await db.query(`SELECT column_default FROM information_schema.columns WHERE table_schema='public' AND table_name='SiteSettings' AND column_name='market'`);
 assert.equal(marketColumn.rows[0]?.column_default,"'{}'::jsonb",'Fresh team settings must retain the market JSON default');
 assert.equal((await db.query('SELECT count(*) FROM "Registration"')).rows[0].count,'0',
   'protocol consent migration must never create or expose historic registrations');
 for(const table of ['Team','TeamMembership','TeamPost'])assert.equal((await db.query(`SELECT count(*) FROM "${table}"`)).rows[0].count,'0','No linking or backfill during migration');
 await assert.rejects(db.query(`INSERT INTO "Team" (id,name,"nameKey","updatedAt") VALUES ('invalid','','',now())`));
 console.log('PostgreSQL 18 baseline → team migration passed; sentinel unchanged, three empty tables, nullable image column and storage constraints enforced.');
}finally{await db.end()}
