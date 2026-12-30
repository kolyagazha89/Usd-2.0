import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const engine=process.env.USD_ENTRY_FEE_DB_ENGINE;
let db,exec,rows,close;
if(engine==='pglite'){
  const {PGlite}=await import('@electric-sql/pglite');db=new PGlite();
  exec=async sql=>{await db.exec(sql);};rows=async sql=>(await db.query(sql)).rows;close=()=>db.close();
}else if(engine==='pg'){
  const url=new URL(process.env.DATABASE_URL??'');
  assert(['postgres:','postgresql:'].includes(url.protocol)&&['127.0.0.1','localhost'].includes(url.hostname)&&url.pathname==='/usd_country_scope_test'&&!url.search&&!url.hash,'Use disposable native PG18 loopback database');
  const {Client}=await import('pg');db=new Client({connectionString:url.href});await db.connect();
  exec=async sql=>{await db.query(sql);};rows=async sql=>(await db.query(sql)).rows;close=()=>db.end();
}else throw Error('Explicit USD_ENTRY_FEE_DB_ENGINE required');
let groups=0;
const op1='11111111-1111-4111-8111-111111111111',op2='22222222-2222-4222-8222-222222222222',op3='33333333-3333-4333-8333-333333333333',op4='44444444-4444-4444-8444-444444444444';
const op5='55555555-5555-4555-8555-555555555555';
const hash='a'.repeat(64);
const operation=({id=op1,actor='admin',kind='STAGE',mode='SET',country='KZ',stage='s',season='season',series='INT',currency='KZT',exponent=2,digest=hash,expected=null,original=null,result=id}={})=>{
 const q=x=>x===null?'NULL':`'${x}'`;
 return `INSERT INTO "EntryFeeTariffOperation" ("id","actorId","scopeKind","mode","countryCode","stageId","seasonId","seriesCode","currencyCode","currencyExponent","requestDigest","expectedCurrentVersionId","originalVersionId","resultVersionId") VALUES (${[id,actor,kind,mode,country,stage,season,series,currency,exponent,digest,expected,original,result].map(q).join(',')})`;
};
async function reject(sql,code){
 await exec('SAVEPOINT reject_operation');
 let failure;try{await exec(sql);}catch(e){failure=e;}finally{await exec('ROLLBACK TO SAVEPOINT reject_operation; RELEASE SAVEPOINT reject_operation');}
 assert.equal(failure?.code,code,sql);groups++;
}
try{
 if(engine==='pg'){
  assert((await rows("SELECT current_setting('server_version_num') AS value"))[0].value.startsWith('18'));
  assert.deepEqual((await rows('SELECT (SELECT count(*) FROM public."Stage")::int AS s,(SELECT count(*) FROM public."Season")::int AS e,(SELECT count(*) FROM public."Participant")::int AS p,(SELECT count(*) FROM public."EntryFeeTariffOperation")::int AS o'))[0],{s:0,e:0,p:0,o:0});
  // Real separate-connection contention on the exact service lock keys.
  // No synthetic writes or public schema changes are committed.
  const {Client}=await import('pg');
  const competitor=new Client({connectionString:process.env.DATABASE_URL});
  await competitor.connect();
  try{
    await exec(`BEGIN; SELECT pg_advisory_xact_lock(hashtext('USD_ENTRY_FEE_ADMIN_OPERATION'),hashtext('${op1}')); SELECT pg_advisory_xact_lock(hashtext('synthetic-fee-stage'))`);
    await competitor.query('BEGIN');
    const tryOperation=`SELECT pg_try_advisory_xact_lock(hashtext('USD_ENTRY_FEE_ADMIN_OPERATION'),hashtext('${op1}')) AS locked`;
    const tryStage="SELECT pg_try_advisory_xact_lock(hashtext('synthetic-fee-stage')) AS locked";
    assert.equal((await competitor.query(tryOperation)).rows[0].locked,false);
    assert.equal((await competitor.query(tryStage)).rows[0].locked,false);
    await exec('ROLLBACK');
    assert.equal((await competitor.query(tryOperation)).rows[0].locked,true);
    assert.equal((await competitor.query(tryStage)).rows[0].locked,true);
    groups++;
  }finally{await competitor.query('ROLLBACK');await competitor.end();}

 }
 await exec(`BEGIN; CREATE SCHEMA usd_entry_fee_operation_check; SET LOCAL search_path TO usd_entry_fee_operation_check;
  CREATE TABLE "Country"("code" VARCHAR(2) PRIMARY KEY,"currencyCode" VARCHAR(3) NOT NULL);
  CREATE TABLE "Season"("id" TEXT PRIMARY KEY,"seriesCode" VARCHAR(32));
  CREATE TABLE "Stage"("id" TEXT PRIMARY KEY,"seasonId" TEXT NOT NULL REFERENCES "Season"("id"),"hostCountryCode" VARCHAR(2) REFERENCES "Country"("code"));
  INSERT INTO "Country" VALUES ('RU','RUB'),('KZ','KZT');
  INSERT INTO "Season" VALUES ('season','INT'),('old-season',NULL);
  INSERT INTO "Stage" VALUES ('s','season','KZ'),('other','season','KZ'),('legacy','old-season',NULL);
 `);
 for(const migration of ['20261230150000_entry_fee_tariff_expand','20261230151000_entry_fee_tariff_operation_expand'])await exec(await readFile(new URL(`../prisma/migrations/${migration}/migration.sql`,import.meta.url),'utf8'));
 assert.equal((await rows('SELECT count(*)::int AS n FROM "EntryFeeTariffOperation"'))[0].n,0);
 assert.equal((await rows('SELECT "hostCountryCode" FROM "Stage" WHERE id=\'legacy\''))[0].hostCountryCode,null);groups++;
 await exec(`UPDATE "Country" SET "currencyExponent"=2;
 INSERT INTO "StageEntryFeeTariffVersion" ("id","stageId","countryCode","revision","currencyCode","currencyExponent","enabled","baseMinor","additionalClassMinor") VALUES ('${op1}','s','KZ',1,'KZT',2,true,100,50),('${op2}','s','KZ',2,'KZT',2,false,0,0),('foreign','other','KZ',1,'KZT',2,true,10,5);
 INSERT INTO "StageEntryFeeTariffCurrent" VALUES ('s','KZ','${op1}','KZT',2)`);
 await reject(operation({series:'RU'}),'23514');
 await reject(operation({country:'RU',currency:'RUB'}),'23514');
 await reject(operation({stage:'other'}),'23514');
 await reject(operation({season:'old-season'}),'23514');
 await reject(operation({digest:'bad'}),'23514');
 await reject(operation({expected:'foreign',original:null}),'23514');
 await reject(operation({expected:'foreign',original:'foreign'}),'23514');
 await reject(operation({result:op2}),'23514');
 await reject(operation({mode:'INHERIT',result:null}),'23514');
 await exec(operation());
 assert.deepEqual((await rows('SELECT "originalVersionId","resultVersionId" FROM "EntryFeeTariffOperation"'))[0],{originalVersionId:null,resultVersionId:op1});groups++;
 await reject(operation(),'23505');
 await exec(`UPDATE "StageEntryFeeTariffCurrent" SET "versionId"='${op2}' WHERE "stageId"='s'`);
 await exec(operation({id:op2,expected:op1,original:op1}));
 await exec('DELETE FROM "StageEntryFeeTariffCurrent" WHERE "stageId"=\'s\'');
 await exec(operation({id:op3,mode:'INHERIT',expected:op2,original:op2,result:null}));
 await exec(operation({id:op4,mode:'INHERIT',result:null}));
 assert.equal((await rows('SELECT count(*)::int AS n FROM "EntryFeeTariffOperation"'))[0].n,4);groups++;
 await reject(`UPDATE "EntryFeeTariffOperation" SET "actorId"='another' WHERE id='${op1}'`,'55000');
 await reject(`DELETE FROM "EntryFeeTariffOperation" WHERE id='${op1}'`,'55000');
 await reject('TRUNCATE "EntryFeeTariffOperation"','55000');
 await exec(`INSERT INTO "CountryEntryFeeTariffVersion" ("id","countryCode","revision","currencyCode","currencyExponent","enabled","baseMinor","additionalClassMinor") VALUES ('${op5}','RU',1,'RUB',2,true,100,50);
 INSERT INTO "CountryEntryFeeTariffCurrent" VALUES ('RU','${op5}','RUB',2)`);
 const countryOp={id:op5,kind:'COUNTRY',country:'RU',stage:null,season:null,series:null,currency:'RUB'};
 await reject(operation({...countryOp,mode:'INHERIT',result:null}),'23514');
 await reject(operation({...countryOp,country:'KZ',currency:'KZT'}),'23514');
 await exec(operation(countryOp));
 assert.equal((await rows('SELECT count(*)::int AS n FROM "EntryFeeTariffOperation" WHERE "scopeKind"=\'COUNTRY\''))[0].n,1);
 groups++;

 await exec('ROLLBACK');
 assert.equal((await rows("SELECT count(*)::int AS n FROM information_schema.schemata WHERE schema_name='usd_entry_fee_operation_check'"))[0].n,0);
 console.log(`entry-fee operation schema: ${groups} invariant groups passed (${engine})`);
}finally{try{await exec('ROLLBACK');}catch{}await close();}
