import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Native PG18 CI: USD_ENTRY_FEE_DB_ENGINE=pg DATABASE_URL=<disposable loopback DB> node ...
// Optional isolated local proof: USD_ENTRY_FEE_DB_ENGINE=pglite node ... (developer
// tool only; PGlite is not an application or CI dependency).
const engine = process.env.USD_ENTRY_FEE_DB_ENGINE;
let db, exec, rows, close;
if (engine === 'pg') {
  const url = new URL(process.env.DATABASE_URL ?? '');
  assert(['postgres:', 'postgresql:'].includes(url.protocol));
  assert(['127.0.0.1', 'localhost'].includes(url.hostname));
  assert.equal(url.pathname, '/usd_country_scope_test');
  assert(!url.search && !url.hash, 'Disposable URL only');
  const { Client } = await import('pg');
  db = new Client({ connectionString: url.href });
  await db.connect();
  exec = async sql => { await db.query(sql); };
  rows = async sql => (await db.query(sql)).rows;
  close = () => db.end();
} else if (engine === 'pglite') {
  const { PGlite } = await import('@electric-sql/pglite');
  db = new PGlite();
  exec = async sql => { await db.exec(sql); };
  rows = async sql => (await db.query(sql)).rows;
  close = () => db.close();
} else throw new Error('Set explicit USD_ENTRY_FEE_DB_ENGINE=pg or pglite');

let tests = 0;
const migration = await readFile(new URL('../prisma/migrations/20261230150000_entry_fee_tariff_expand/migration.sql', import.meta.url), 'utf8');
const schemas = 'usd_entry_fee_dbcheck';
async function reject(sql, code) {
  await exec('SAVEPOINT tariff_reject');
  let error;
  try { await exec(sql); } catch (e) { error = e; }
  finally { await exec('ROLLBACK TO SAVEPOINT tariff_reject; RELEASE SAVEPOINT tariff_reject'); }
  assert((Array.isArray(code)?code:[code]).includes(error?.code), `Expected SQLSTATE ${code}, got ${error?.code}: ${sql}`);
  tests++;
}
const country = (id, code, rev=1, currency='RUB', exponent=2, base='200000', extra='200000', enabled=true) =>
  `INSERT INTO "CountryEntryFeeTariffVersion" ("id","countryCode","revision","currencyCode","currencyExponent","baseMinor","additionalClassMinor","enabled") VALUES ('${id}','${code}',${rev},'${currency}',${exponent},${base},${extra},${enabled})`;
const stage = (id, stageId, code, rev=1, currency='KZT', exponent=2, base='500000', extra='100000', enabled=true) =>
  `INSERT INTO "StageEntryFeeTariffVersion" ("id","stageId","countryCode","revision","currencyCode","currencyExponent","baseMinor","additionalClassMinor","enabled") VALUES ('${id}','${stageId}','${code}',${rev},'${currency}',${exponent},${base},${extra},${enabled})`;
try {
  if (engine === 'pg') {
    const [version] = await rows("SELECT current_setting('server_version_num') AS version");
    assert(version.version.startsWith('18'), 'PostgreSQL 18 required');
    const [counts] = await rows('SELECT (SELECT count(*) FROM public."Season")::int AS seasons,(SELECT count(*) FROM public."Stage")::int AS stages,(SELECT count(*) FROM public."Participant")::int AS participants');
    assert.deepEqual(counts, {seasons:0,stages:0,participants:0}, 'Empty migrated fixture only');
    const [{n}] = await rows("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('CountryEntryFeeTariffVersion','StageEntryFeeTariffVersion','CountryEntryFeeTariffCurrent','StageEntryFeeTariffCurrent')");
    assert.equal(n,4,'Actual migrated fixture contains all four pricing tables');
  }
  await exec(`BEGIN; CREATE SCHEMA ${schemas}; SET LOCAL search_path TO ${schemas};
    CREATE TABLE "Country"("code" VARCHAR(2) PRIMARY KEY,"name" TEXT NOT NULL,"currencyCode" VARCHAR(3) NOT NULL,"isEnabled" BOOLEAN NOT NULL);
    CREATE TABLE "Season"("id" TEXT PRIMARY KEY,"year" INT NOT NULL UNIQUE,"seriesCode" VARCHAR(32));
    CREATE TABLE "Stage"("id" TEXT PRIMARY KEY,"seasonId" TEXT NOT NULL REFERENCES "Season"("id"),"hostCountryCode" VARCHAR(2) REFERENCES "Country"("code"),"startTimeMsk" TEXT);
    CREATE TABLE "Registration"("id" TEXT PRIMARY KEY,"stageId" TEXT NOT NULL REFERENCES "Stage"("id"));
    INSERT INTO "Country" VALUES ('RU','Россия','RUB',true),('KZ','Казахстан','KZT',false),('BY','Беларусь','BYN',false);
    INSERT INTO "Season" VALUES ('legacy-season',2026,NULL),('int-season',2028,'INT');
    INSERT INTO "Stage" VALUES ('legacy','legacy-season',NULL,'10:00'),('kz-int','int-season','KZ','11:30'),('kz-other','int-season','KZ','12:00');
    INSERT INTO "Registration" VALUES ('legacy-reg','legacy');
  `);
  const tables = ['Country','Season','Stage','Registration'];
  const old = await Promise.all(tables.map(t => rows(`SELECT * FROM "${t}" ORDER BY 1`)));
  await exec(migration);
  const after = await Promise.all(tables.map(t => rows(`SELECT * FROM "${t}" ORDER BY 1`)));
  assert.deepEqual(after[0], old[0].map(row=>({...row,currencyExponent:null})));
  assert.deepEqual(after.slice(1), old.slice(1));
  assert.deepEqual((await rows('SELECT (SELECT count(*) FROM "CountryEntryFeeTariffVersion")::int AS c,(SELECT count(*) FROM "StageEntryFeeTariffVersion")::int AS s,(SELECT count(*) FROM "CountryEntryFeeTariffCurrent")::int AS cc,(SELECT count(*) FROM "StageEntryFeeTariffCurrent")::int AS sc'))[0], {c:0,s:0,cc:0,sc:0});
  tests++;

  await reject(country('unconfigured','RU'), '23514');
  await reject(stage('legacy-null','legacy','KZ'), '23514');
  await reject('UPDATE "Country" SET "currencyExponent"=5 WHERE code=\'RU\'', '23514');
  await exec('UPDATE "Country" SET "currencyExponent"=2');
  await reject(country('invalid-id','RU',1,'RUB',2,'0','0').replace("'invalid-id'","'invalid id'"), '23514');
  await reject(country('negative','RU',1,'RUB',2,'-1'), '23514');
  await reject(country('oversize','RU',1,'RUB',2,'9007199254740992'), '23514');
  await reject(country('extra-overflow','RU',1,'RUB',2,'0','9007199254740992'), '23514');
  await reject(country('zero-rev','RU',0), '23514');
  await reject(country('wrong-currency','RU',1,'KZT'), '23514');
  await reject(country('wrong-exponent','RU',1,'RUB',0), '23514');
  await reject(country('unknown-country','ZZ'), '23514');
  await reject(stage('wrong-host','kz-int','RU',1,'RUB'), '23514');
  await reject(stage('missing-stage','not-there','KZ'), '23514');
  await reject(stage('wrong-stage-exponent','kz-int','KZ',1,'KZT',0), '23514');
  await reject(stage('negative-stage','kz-int','KZ',1,'KZT',2,'0','-1'), '23514');

  await exec(country('ru1','RU'));
  await exec(country('ru2-disabled','RU',2,'RUB',2,'0','0',false));
  await exec(country('ru3-cap','RU',3,'RUB',2,'9007199254740991','0'));
  await exec(country('kz1','KZ',1,'KZT'));
  await exec(country('by1','BY',1,'BYN'));
  await exec("INSERT INTO \"Country\" (code,name,\"currencyCode\",\"isEnabled\",\"currencyExponent\") VALUES ('AZ','Synthetic same currency','RUB',false,2)");
  await exec(country('az1','AZ',1,'RUB'));
  await exec(stage('kzstage1','kz-int','KZ'));
  await exec(stage('kzstage2-disabled','kz-int','KZ',2,'KZT',2,'0','0',false));
  await exec(stage('otherstage1','kz-other','KZ'));
  await reject(country('duplicate-revision','RU'), '23505');
  await reject(stage('duplicate-stage-revision','kz-int','KZ'), '23505');
  await reject('INSERT INTO "CountryEntryFeeTariffCurrent" VALUES (\'RU\',\'az1\',\'RUB\',2)', '23503');
  await reject('INSERT INTO "CountryEntryFeeTariffCurrent" VALUES (\'RU\',\'kz1\',\'RUB\',2)', '23503');
  await reject('INSERT INTO "CountryEntryFeeTariffCurrent" VALUES (\'RU\',\'ru1\',\'KZT\',2)', '23503');
  await reject('INSERT INTO "CountryEntryFeeTariffCurrent" VALUES (\'RU\',\'ru1\',\'RUB\',0)', '23503');
  await reject('INSERT INTO "StageEntryFeeTariffCurrent" VALUES (\'kz-int\',\'KZ\',\'otherstage1\',\'KZT\',2)', '23503');
  await reject('INSERT INTO "StageEntryFeeTariffCurrent" VALUES (\'kz-int\',\'RU\',\'kzstage1\',\'RUB\',2)', '23503');
  await reject('INSERT INTO "StageEntryFeeTariffCurrent" VALUES (\'legacy\',\'KZ\',\'kzstage1\',\'KZT\',2)', '23503');

  await exec(`INSERT INTO "CountryEntryFeeTariffCurrent" VALUES ('RU','ru1','RUB',2),('KZ','kz1','KZT',2),('BY','by1','BYN',2);
    INSERT INTO "StageEntryFeeTariffCurrent" VALUES ('kz-int','KZ','kzstage1','KZT',2);
    UPDATE "CountryEntryFeeTariffCurrent" SET "versionId"='ru2-disabled' WHERE "countryCode"='RU';
    UPDATE "StageEntryFeeTariffCurrent" SET "versionId"='kzstage2-disabled' WHERE "stageId"='kz-int';
  `);
  assert.deepEqual(await rows('SELECT v.enabled,v.revision FROM "StageEntryFeeTariffCurrent" p JOIN "StageEntryFeeTariffVersion" v ON v.id=p."versionId"'), [{enabled:false,revision:2}]);
  assert.deepEqual(await rows('SELECT v.enabled,v.revision FROM "CountryEntryFeeTariffCurrent" p JOIN "CountryEntryFeeTariffVersion" v ON v.id=p."versionId" WHERE p."countryCode"=\'RU\''), [{enabled:false,revision:2}]);
  assert.equal((await rows('SELECT "baseMinor"::text AS amount FROM "CountryEntryFeeTariffVersion" WHERE id=\'ru1\''))[0].amount,'200000');
  tests++;

  await reject('UPDATE "Country" SET "currencyExponent"=0 WHERE code=\'RU\'', ['23503','23001']);
  await reject('UPDATE "Country" SET "currencyCode"=\'JPY\' WHERE code=\'KZ\'', ['23503','23001']);
  await reject('UPDATE "Stage" SET "hostCountryCode"=\'RU\' WHERE id=\'kz-int\'', ['23503','23001']);
  await reject('UPDATE "CountryEntryFeeTariffVersion" SET "baseMinor"=0 WHERE id=\'ru1\'', '55000');
  await reject('DELETE FROM "CountryEntryFeeTariffVersion" WHERE id=\'ru1\'', '55000');
  await reject('UPDATE "StageEntryFeeTariffVersion" SET "enabled"=false WHERE id=\'kzstage1\'', '55000');
  await reject('DELETE FROM "StageEntryFeeTariffVersion" WHERE id=\'kzstage1\'', '55000');
  await reject('TRUNCATE "CountryEntryFeeTariffVersion" CASCADE', '55000');
  await reject('TRUNCATE "StageEntryFeeTariffVersion" CASCADE', '55000');

  // A deliberately withdrawn pointer can fall back or permit an audited catalog
  // correction without deleting or rewriting any immutable historical version.
  await exec(`DELETE FROM "StageEntryFeeTariffCurrent" WHERE "stageId"='kz-int';
    DELETE FROM "CountryEntryFeeTariffCurrent" WHERE "countryCode"='KZ';
    UPDATE "Country" SET "currencyCode"='USD' WHERE code='KZ';
    UPDATE "Stage" SET "hostCountryCode"='RU' WHERE id='kz-int';`);
  assert.deepEqual(await rows('SELECT "countryCode","currencyCode","currencyExponent" FROM "StageEntryFeeTariffVersion" WHERE id=\'kzstage1\''), [{countryCode:'KZ',currencyCode:'KZT',currencyExponent:2}]);
  await reject('INSERT INTO "CountryEntryFeeTariffCurrent" VALUES (\'KZ\',\'kz1\',\'KZT\',2)', '23503');
  await reject('INSERT INTO "StageEntryFeeTariffCurrent" VALUES (\'kz-int\',\'KZ\',\'kzstage1\',\'KZT\',2)', '23503');
  tests++;
  await exec('ROLLBACK');
  const [clean] = await rows("SELECT count(*)::int AS n FROM information_schema.schemata WHERE schema_name='usd_entry_fee_dbcheck'");
  assert.equal(clean.n,0);
  if (engine === 'pg') {
    // Exercise the actual migrated public schema too (not just the exact SQL
    // applied to a legacy fixture). All rows/settings roll back.
    await exec('BEGIN; SET LOCAL search_path TO public');
    const [existing] = await rows('SELECT (SELECT count(*) FROM "CountryEntryFeeTariffVersion")::int AS c,(SELECT count(*) FROM "StageEntryFeeTariffVersion")::int AS s,(SELECT count(*) FROM "CountryEntryFeeTariffCurrent")::int AS cc,(SELECT count(*) FROM "StageEntryFeeTariffCurrent")::int AS sc');
    assert.deepEqual(existing,{c:0,s:0,cc:0,sc:0});
    assert.equal((await rows('SELECT count(*)::int AS n FROM "Country" WHERE "currencyExponent" IS NOT NULL'))[0].n,0,'Migration must not populate exponent');
    await exec(`UPDATE "Country" SET "currencyExponent"=2 WHERE code IN ('RU','KZ');
      INSERT INTO "Season" (id,name,year,"seriesCode","updatedAt") VALUES ('entry-price-native-season','Synthetic fee only',2199,'INT',now());
      INSERT INTO "Stage" (id,"seasonId","stageNumber",name,date,"hostCountryCode","updatedAt") VALUES ('entry-price-native-stage','entry-price-native-season',1,'Synthetic fee host','2199-01-01','KZ',now())`);
    await reject(stage('entry-price-native-wrong','entry-price-native-stage','RU',1,'RUB'),'23514');
    await exec(country('entry-price-native-kz','KZ',1,'KZT'));
    await exec(stage('entry-price-native-override','entry-price-native-stage','KZ',1,'KZT',2,'0','0',false));
    await exec(`INSERT INTO "CountryEntryFeeTariffCurrent" VALUES ('KZ','entry-price-native-kz','KZT',2);
      INSERT INTO "StageEntryFeeTariffCurrent" VALUES ('entry-price-native-stage','KZ','entry-price-native-override','KZT',2)`);
    await reject('UPDATE "Country" SET "currencyExponent"=0 WHERE code=\'KZ\'',['23503','23001']);
    await reject('UPDATE "Stage" SET "hostCountryCode"=\'RU\' WHERE id=\'entry-price-native-stage\'',['23503','23001']);
    await reject('UPDATE "StageEntryFeeTariffVersion" SET "enabled"=true WHERE id=\'entry-price-native-override\'','55000');
    await exec('ROLLBACK');
    assert.equal((await rows('SELECT count(*)::int AS n FROM public."Stage"'))[0].n,0);
    assert.deepEqual((await rows('SELECT (SELECT count(*) FROM public."CountryEntryFeeTariffVersion")::int AS c,(SELECT count(*) FROM public."StageEntryFeeTariffVersion")::int AS s'))[0],{c:0,s:0});
    tests++;
  }
  console.log(`entry-fee persistence: ${tests} invariant groups passed (${engine})`);
} finally {
  try { await exec('ROLLBACK'); } catch { /* connection may already have rolled back */ }
  await close();
}
