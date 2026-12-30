/** Native PostgreSQL-18 acceptance for expand-only international foundation.
 * The reusable checks also run with a local synthetic SQL engine fixture.
 * Never point this script at a running USD database.
 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {readFile} from 'node:fs/promises';

export async function verifyCompetitionFoundation(query) {
 const countries=await query('SELECT code, "currencyCode", "isEnabled" FROM "Country" ORDER BY code');
 assert.deepEqual(countries.rows, [
  {code:'KZ',currencyCode:'KZT',isEnabled:false},
  {code:'RU',currencyCode:'RUB',isEnabled:true},
 ]);
 const series=await query('SELECT code, kind, "countryCode", "isEnabled" FROM "CompetitionSeries" ORDER BY code');
 assert.deepEqual(series.rows,[
  {code:'INT',kind:'INTERNATIONAL',countryCode:null,isEnabled:false},
  {code:'KZ',kind:'NATIONAL',countryCode:'KZ',isEnabled:false},
  {code:'RU',kind:'NATIONAL',countryCode:'RU',isEnabled:true},
 ]);
 const saved=(await query('SELECT id, year, "seriesCode" FROM "Season" ORDER BY id')).rows;
 await query('BEGIN');
 const reject=async(sql,code)=>{
  await query('SAVEPOINT country_fixture');
  try{await assert.rejects(query(sql),err=>err?.code===code);}
  finally{await query('ROLLBACK TO SAVEPOINT country_fixture');await query('RELEASE SAVEPOINT country_fixture')}
 };
 try{
  await reject(`INSERT INTO "CompetitionSeries" (code,name,kind) VALUES ('TEST_NATIONAL','bad','NATIONAL')`,'23514');
  await reject(`INSERT INTO "CompetitionSeries" (code,name,kind,"countryCode") VALUES ('TEST_INT','bad','INTERNATIONAL','RU')`,'23514');
  await reject(`INSERT INTO "CompetitionSeries" (code,name,kind,"countryCode") VALUES ('TEST_RU','duplicate','NATIONAL','RU')`,'23505');
  await reject(`INSERT INTO "Season" (id,name,year,"updatedAt","seriesCode") VALUES ('bad_series','Fixture',2197,now(),'UNKNOWN')`,'23503');
  // The legacy writer does not know about the extra nullable columns.
  await query(`INSERT INTO "Season" (id,name,year,"updatedAt") VALUES ('country-qa-russian','Legacy RU',2198,now())`);
  await query(`INSERT INTO "Stage" (id,"seasonId","stageNumber",name,date,"startTimeMsk","updatedAt")
    VALUES ('country-qa-old-stage','country-qa-russian',1,'Legacy stage','2198-05-01 12:00:00','10:00',now())`);
  const legacy=(await query(`SELECT s."seriesCode", t."hostCountryCode",t."eventTimeZone",t."startTimeMsk",t."startsAt"
    FROM "Season" s JOIN "Stage" t ON s.id=t."seasonId" WHERE t.id='country-qa-old-stage'`)).rows[0];
  assert.deepEqual(legacy,{seriesCode:null,hostCountryCode:null,eventTimeZone:null,startTimeMsk:'10:00',startsAt:null});
  // Intentional release gate: the old global year key remains in phase 1.
  await reject(`INSERT INTO "Season" (id,name,year,"seriesCode","updatedAt")
    VALUES ('country-qa-kz','KZ same year',2198,'KZ',now())`,'23505');
  await query(`INSERT INTO "Season" (id,name,year,"seriesCode","updatedAt")
    VALUES ('country-qa-int','International fixture',2199,'INT',now())`);
  await query(`INSERT INTO "SeasonEligibleCountry" ("seasonId","countryCode")
    VALUES ('country-qa-int','RU'),('country-qa-int','KZ')`);
  await reject(`INSERT INTO "SeasonEligibleCountry" ("seasonId","countryCode") VALUES ('country-qa-int','RU')`,'23505');
  await reject(`INSERT INTO "Stage" (id,"seasonId","stageNumber",name,date,"hostCountryCode","updatedAt")
    VALUES ('bad-host','country-qa-int',2,'Fixture',now(),'XX',now())`,'23503');
  await reject(`INSERT INTO "Stage" (id,"seasonId","stageNumber",name,date,"startsAt","updatedAt")
    VALUES ('bad-time','country-qa-int',2,'Fixture',now(),now(),now())`,'23514');
  await query(`INSERT INTO "Stage" (id,"seasonId","stageNumber",name,date,"hostCountryCode","eventTimeZone","startsAt","updatedAt")
    VALUES ('country-qa-int-stage','country-qa-int',1,'International final in KZ','2199-05-01 12:00:00','KZ','Asia/Almaty','2199-05-01 06:00:00+00',now())`);
  const intl=(await query(`SELECT s."seriesCode", t."hostCountryCode", t."eventTimeZone"
    FROM "Season" s JOIN "Stage" t ON s.id=t."seasonId" WHERE t.id='country-qa-int-stage'`)).rows[0];
  assert.deepEqual(intl,{seriesCode:'INT',hostCountryCode:'KZ',eventTimeZone:'Asia/Almaty'});
  const eligible=(await query(`SELECT "countryCode" FROM "SeasonEligibleCountry" WHERE "seasonId"='country-qa-int' ORDER BY "countryCode"`)).rows;
  assert.deepEqual(eligible,[{countryCode:'KZ'},{countryCode:'RU'}]);
 }finally{await query('ROLLBACK')}
 assert.deepEqual((await query('SELECT id, year, "seriesCode" FROM "Season" ORDER BY id')).rows,saved);
 console.log('Competition foundation: seed, compatibility, scope/host separation and blocked activation constraints passed.');
}

/** Execute the exact additive DDL against pre-existing synthetic legacy rows
 * in a private transactional schema, after the complete real migration chain
 * has separately been validated in the migrated PostgreSQL-18 template.
 */
export async function verifyLegacyUpgrade(query,migrationSql) {
 await query('BEGIN');
 try{
  await query('CREATE SCHEMA country_upgrade_qa');
  await query('SET LOCAL search_path TO country_upgrade_qa, pg_catalog');
  await query(`CREATE TABLE "Season"(id TEXT PRIMARY KEY, name TEXT NOT NULL, year INT UNIQUE NOT NULL, "updatedAt" TIMESTAMPTZ NOT NULL);
    CREATE TABLE "Stage"(id TEXT PRIMARY KEY, "seasonId" TEXT NOT NULL REFERENCES "Season"(id),
      "stageNumber" INT NOT NULL, name TEXT NOT NULL, date TIMESTAMP NOT NULL, "startTimeMsk" TEXT,
      "updatedAt" TIMESTAMPTZ NOT NULL, UNIQUE("seasonId","stageNumber"));
    INSERT INTO "Season" VALUES('historical-ru-id','Legacy historical',2026,now());
    INSERT INTO "Stage" VALUES('historic-stage-id','historical-ru-id',1,'Historic stage','2026-04-04 12:00','11:30',now());`);
  const beforeSeason=(await query('SELECT id,name,year FROM "Season"')).rows;
  const beforeStage=(await query('SELECT id,"seasonId","stageNumber",name,date,"startTimeMsk" FROM "Stage"')).rows;
  await query(migrationSql);
  assert.deepEqual((await query('SELECT id,name,year FROM "Season"')).rows,beforeSeason);
  assert.deepEqual((await query('SELECT id,"seasonId","stageNumber",name,date,"startTimeMsk" FROM "Stage"')).rows,beforeStage);
  assert.equal((await query('SELECT "seriesCode" FROM "Season"')).rows[0].seriesCode,null);
  assert.equal((await query('SELECT "hostCountryCode" FROM "Stage"')).rows[0].hostCountryCode,null);
  console.log('Exact additive migration preserves pre-existing synthetic legacy IDs/date/time.');
 }finally{await query('ROLLBACK')}
}

/** Verify the record expand on already populated legacy record history. */
export async function verifyRecordProvenanceExpand(query,migrationSql) {
 await query('BEGIN');
 try{
  await query('CREATE SCHEMA record_upgrade_qa');
  await query('SET LOCAL search_path TO record_upgrade_qa, pg_catalog');
  await query(`CREATE TABLE "CompetitionSeries"(code VARCHAR(32) PRIMARY KEY NOT NULL);
    INSERT INTO "CompetitionSeries" VALUES ('RU'),('KZ'),('INT');
    CREATE TABLE "Record"(id TEXT PRIMARY KEY, "classId" TEXT NOT NULL, "seasonId" TEXT, "stageId" TEXT,
      "resultId" TEXT UNIQUE, value DECIMAL(10,3) NOT NULL, "isCurrent" BOOLEAN NOT NULL,
      "isManualOverride" BOOLEAN NOT NULL, "createdAt" TIMESTAMPTZ NOT NULL, "updatedAt" TIMESTAMPTZ NOT NULL);
    INSERT INTO "Record" VALUES
      ('historic-current','shared','season-ru','stage-ru','result-ru',155.125,true,true,'2026-04-04T11:00:00Z','2026-04-04T12:00:00Z'),
      ('historic-detached','shared','season-ru',NULL,NULL,153.500,false,false,'2025-03-03T11:00:00Z','2025-03-03T12:00:00Z');`);
  const selectOld='SELECT id,"classId","seasonId","stageId","resultId",value,"isCurrent","isManualOverride","createdAt","updatedAt" FROM "Record" ORDER BY id';
  const before=(await query(selectOld)).rows;
  await query(migrationSql);
  assert.deepEqual((await query(selectOld)).rows,before);
  assert.deepEqual((await query('SELECT "seriesCode" FROM "Record" ORDER BY id')).rows,[{seriesCode:null},{seriesCode:null}]);
  await query(`INSERT INTO "Record" VALUES ('future-kz','shared','season-kz','stage-kz','result-kz',159,true,false,now(),now(),'KZ')`);
  await query('SAVEPOINT record_orphan');
  try{
   await assert.rejects(query(`INSERT INTO "Record" VALUES ('orphan','shared',NULL,NULL,'orphan-result',1,true,false,now(),now(),'XX')`),error=>error?.code==='23503');
  }finally{await query('ROLLBACK TO SAVEPOINT record_orphan');await query('RELEASE SAVEPOINT record_orphan')}
  await query('SAVEPOINT unique_result');
  try{
   await assert.rejects(query(`INSERT INTO "Record" VALUES ('duplicate','shared',NULL,NULL,'result-ru',1,true,false,now(),now(),'INT')`),error=>error?.code==='23505');
  }finally{await query('ROLLBACK TO SAVEPOINT unique_result');await query('RELEASE SAVEPOINT unique_result')}
  console.log('Exact record provenance expand preserves history, flags, timestamps and unique source result.');
 }finally{await query('ROLLBACK')}
}

/** Exact authority DDL against accounts existing before expansion. */
export async function verifySportAuthorityExpand(query,migrationSql) {
 await query('BEGIN');
 try{
  await query('CREATE SCHEMA sport_authority_upgrade_qa');
  await query('SET LOCAL search_path TO sport_authority_upgrade_qa, pg_catalog');
  await query(`CREATE TYPE "UserRole" AS ENUM ('ADMIN','PARTICIPANT');
    CREATE TABLE "Role"(id TEXT PRIMARY KEY, permissions JSONB NOT NULL);
    CREATE TABLE "User"(id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, role "UserRole" NOT NULL,
      "customRoleId" TEXT REFERENCES "Role"(id),"passwordHash" TEXT NOT NULL,"updatedAt" TIMESTAMPTZ NOT NULL);
    CREATE TABLE "CompetitionSeries"(code VARCHAR(32) PRIMARY KEY NOT NULL);
    CREATE TABLE "Stage"(id TEXT PRIMARY KEY);
    INSERT INTO "Role" VALUES ('judge-fixture','{"registrations":["view","create"]}');
    INSERT INTO "User" VALUES
      ('historic-admin','admin@example.invalid','ADMIN',NULL,'synthetic-admin-hash','2025-01-02T03:04:05Z'),
      ('historic-judge','judge@example.invalid','PARTICIPANT','judge-fixture','synthetic-judge-hash','2025-02-02T03:04:05Z'),
      ('historic-member','member@example.invalid','PARTICIPANT',NULL,'synthetic-member-hash','2025-03-02T03:04:05Z');
    INSERT INTO "CompetitionSeries" VALUES ('RU'),('KZ'),('INT');
    INSERT INTO "Stage" VALUES ('stage-fixture');`);
  const selectOld='SELECT ctid::text AS location,id,email,role,"customRoleId","passwordHash","updatedAt" FROM "User" ORDER BY id';
  const before=(await query(selectOld)).rows;
  await query(migrationSql);
  assert.deepEqual((await query(selectOld)).rows,before,'existing users and their physical tuples must not be rewritten');
  assert.deepEqual((await query('SELECT "sportAuthorityMode" FROM "User" ORDER BY id')).rows,Array(3).fill({sportAuthorityMode:'LEGACY_RU'}));
  assert.equal((await query('SELECT count(*)::int AS n FROM "UserStageRoleGrant"')).rows[0].n,0);
  assert.equal((await query('SELECT count(*)::int AS n FROM "UserSeriesRoleGrant"')).rows[0].n,0);
  // A pre-upgrade writer omitting the new property remains valid.
  await query(`INSERT INTO "User"(id,email,role,"passwordHash","updatedAt") VALUES('old-client','old-client@example.invalid','PARTICIPANT','synthetic',now())`);
  assert.equal((await query(`SELECT "sportAuthorityMode" FROM "User" WHERE id='old-client'`)).rows[0].sportAuthorityMode,'LEGACY_RU');
  await query('SAVEPOINT bad_admin_mode');
  try{await assert.rejects(query(`UPDATE "User" SET "sportAuthorityMode"='SCOPED' WHERE id='historic-admin'`),error=>error?.code==='23514')}
  finally{await query('ROLLBACK TO SAVEPOINT bad_admin_mode');await query('RELEASE SAVEPOINT bad_admin_mode')}
  console.log('Exact authority expansion preserves legacy accounts, roles, stored hashes, timestamps and physical row identity.');
 }finally{await query('ROLLBACK')}
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
 const require=createRequire(new URL('../backend/package.json',import.meta.url));
 const {Client}=require('pg');
 const url=new URL(process.env.USD_COUNTRY_FOUNDATION_TEST_DATABASE_URL??'postgresql://invalid/');
 assert.equal(url.protocol,'postgresql:');
 assert.equal(url.hostname,'127.0.0.1');
 assert.equal(url.pathname,'/usd_country_foundation_test');
 assert.equal(url.search,'');assert.equal(url.hash,'');
 const db=new Client({connectionString:url.href});
 await db.connect();
 try{
  const {rows:[version]}=await db.query("SELECT current_setting('server_version_num') AS value");
  assert.ok(version.value.startsWith('18'),'PostgreSQL 18 required');
  assert.equal((await db.query('SELECT count(*)::int AS n FROM "Season"')).rows[0].n,0,'fresh disposable database required');
  await verifyCompetitionFoundation((sql)=>db.query(sql));
  const migrationSql=await readFile(new URL('../backend/prisma/migrations/20261230130000_country_competition_series_foundation/migration.sql',import.meta.url),'utf8');
  await verifyLegacyUpgrade((sql)=>db.query(sql),migrationSql);
  const recordMigration=await readFile(new URL('../backend/prisma/migrations/20261230133000_record_series_provenance_expand/migration.sql',import.meta.url),'utf8');
  await verifyRecordProvenanceExpand((sql)=>db.query(sql),recordMigration);
  const authorityMigration=await readFile(new URL('../backend/prisma/migrations/20261230140000_sport_authority_grants_expand/migration.sql',import.meta.url),'utf8');
  await verifySportAuthorityExpand((sql)=>db.query(sql),authorityMigration);
 }finally{await db.end()}
}
