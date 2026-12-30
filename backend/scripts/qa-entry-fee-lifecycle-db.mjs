import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Native PG18 CI uses an empty disposable loopback migrated DB. The exact SQL
// is rehearsed inside a temporary synthetic schema and rolled back. Optional
// PGlite local proof is intentionally not an application dependency.
const engine=process.env.USD_ENTRY_FEE_DB_ENGINE;
let db,exec,rows,close;
if(engine==='pg'){
 const url=new URL(process.env.DATABASE_URL??'');
 assert(['postgres:','postgresql:'].includes(url.protocol));
 assert(['127.0.0.1','localhost'].includes(url.hostname));
 assert.equal(url.pathname,'/usd_country_scope_test');
 assert(!url.search&&!url.hash,'Disposable URL only');
 const {Client}=await import('pg');db=new Client({connectionString:url.href});await db.connect();
 exec=async sql=>{await db.query(sql)};rows=async sql=>(await db.query(sql)).rows;close=()=>db.end();
}else if(engine==='pglite'){
 const {PGlite}=await import('@electric-sql/pglite');db=new PGlite();
 exec=async sql=>{await db.exec(sql)};rows=async sql=>(await db.query(sql)).rows;close=()=>db.close();
}else throw Error('Set explicit USD_ENTRY_FEE_DB_ENGINE=pg or pglite');
let tests=0;
const schema='usd_entry_fee_lifecycle_dbcheck';
const tariff=await readFile(new URL('../prisma/migrations/20261230150000_entry_fee_tariff_expand/migration.sql',import.meta.url),'utf8');
const lifecycle=await readFile(new URL('../prisma/migrations/20261230161000_entry_fee_assessment_and_receipts_expand/migration.sql',import.meta.url),'utf8');
async function reject(sql,code){
 await exec('SAVEPOINT fee_reject');
 let error;
 try{await exec(sql)}catch(e){error=e}
 finally{await exec('ROLLBACK TO SAVEPOINT fee_reject; RELEASE SAVEPOINT fee_reject')}
 assert((Array.isArray(code)?code:[code]).includes(error?.code),`Expected SQLSTATE ${code}, got ${error?.code}: ${sql}`);tests++;
}
const assertCurrent=async()=>{await exec('SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED');tests++};
const countryTariff=(id,code,currency,revision=1,enabled=true,base=200000n,extra=100000n)=>
 `INSERT INTO "CountryEntryFeeTariffVersion"(id,"countryCode","revision","currencyCode","currencyExponent","enabled","baseMinor","additionalClassMinor") VALUES ('${id}','${code}',${revision},'${currency}',2,${enabled},${base},${extra})`;
const stageTariff=(id,stage,code,currency,revision=1,enabled=true)=>
 `INSERT INTO "StageEntryFeeTariffVersion"(id,"stageId","countryCode","revision","currencyCode","currencyExponent","enabled","baseMinor","additionalClassMinor") VALUES ('${id}','${stage}','${code}',${revision},'${currency}',2,${enabled},500000,150000)`;
const cycle=({id='c1',registration='r1',number=1,stage='ru-stage',season='legacy-season',car='car1',series='RU',country='RU',currency='RUB',source='PRE_REGISTRATION',policySource='COUNTRY',countryVersion='ru1',stageVersion=null}={})=>
 `INSERT INTO "EntryFeeParticipationCycle"(id,"registrationId","cycleNumber","stageId","seasonId","carId","seriesCode","countryCode","currencyCode","currencyExponent",source,"policySource","countryTariffVersionId","stageTariffVersionId") VALUES ('${id}','${registration}',${number},'${stage}','${season}','${car}','${series}','${country}','${currency}',2,'${source}','${policySource}',${countryVersion===null?'null':"'"+countryVersion+"'"},${stageVersion===null?'null':"'"+stageVersion+"'"})`;
const assessment=({id='a1',cycle='c1',revision=1,source=revision===1?'REGISTRATION':'CLASS_CHANGE',classes="ARRAY['a','b']",base=200000n,extra=100000n,total=300000n,digest='a'.repeat(64),actor='participant-fixture'}={})=>
 `INSERT INTO "EntryFeeAssessment"(id,"cycleId",revision,source,"quoteVersion","quoteDigest","classIds","baseMinor","additionalClassMinor","totalMinor","createdByActorId") VALUES ('${id}','${cycle}',${revision},'${source}',1,'${digest}',${classes},${base},${extra},${total},'${actor}')`;
const state=({cycle='c1',registration='r1',assessment='a1',revision=1,status='ACTIVE'}={})=>
 `INSERT INTO "EntryFeeCycleState"("cycleId","registrationId","currentAssessmentId","currentRevision",status) VALUES ('${cycle}','${registration}','${assessment}',${revision},'${status}')`;
const payment=({id='p1',op=id,cycle='c1',assessment='a1',revision=1,kind='COLLECTION',amount=300000n,actor='cashier-fixture',tender='CASH',occurred="now()",evidence=null,reason=null,original=null,originalKind=null,digest='b'.repeat(64)}={})=>{
 const q=v=>v===null?'null':"'"+v+"'";
 return `INSERT INTO "EntryFeeReceipt"(id,"operationId","requestDigest","cycleId","assessmentId","assessmentRevision",kind,"amountMinor","actorId",tender,"occurredAt","evidenceRef",reason,"originalCollectionId","originalKind") VALUES ('${id}','${op}','${digest}','${cycle}','${assessment}',${revision},'${kind}',${amount},'${actor}',${q(tender)},${occurred},${q(evidence)},${q(reason)},${q(original)},${q(originalKind)})`;
};
try{
 if(engine==='pg'){
  const [v]=await rows("SELECT current_setting('server_version_num') AS version");
  assert(v.version.startsWith('18'),'PostgreSQL 18 required');
  assert.deepEqual((await rows('SELECT (SELECT count(*) FROM public."Season")::int AS seasons,(SELECT count(*) FROM public."Stage")::int AS stages,(SELECT count(*) FROM public."Participant")::int AS people'))[0],{seasons:0,stages:0,people:0});
  assert.equal((await rows("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('EntryFeeParticipationCycle','EntryFeeAssessment','EntryFeeCycleState','EntryFeeReceipt')"))[0].n,4);
  assert.deepEqual((await rows('SELECT (SELECT count(*) FROM public."EntryFeeParticipationCycle")::int AS cycles,(SELECT count(*) FROM public."EntryFeeAssessment")::int AS fees,(SELECT count(*) FROM public."EntryFeeCycleState")::int AS pointers,(SELECT count(*) FROM public."EntryFeeReceipt")::int AS receipts'))[0],{cycles:0,fees:0,pointers:0,receipts:0});
 }
 await exec(`BEGIN; CREATE SCHEMA ${schema}; SET LOCAL search_path TO ${schema};
  CREATE TABLE "Country"(code varchar(2) PRIMARY KEY,name text,"currencyCode" varchar(3) NOT NULL,"isEnabled" boolean);
  CREATE TABLE "CompetitionSeries"(code varchar(32) PRIMARY KEY);
  CREATE TABLE "Season"(id text PRIMARY KEY,year int,"seriesCode" varchar(32) REFERENCES "CompetitionSeries"(code));
  CREATE TABLE "Stage"(id text PRIMARY KEY,"seasonId" text REFERENCES "Season"(id),"hostCountryCode" varchar(2) REFERENCES "Country"(code));
  CREATE TABLE "Registration"(id text PRIMARY KEY,"stageId" text REFERENCES "Stage"(id),"carId" text NOT NULL,source text,status text);
  INSERT INTO "Country" VALUES ('RU','Synthetic RU','RUB',true),('KZ','Synthetic KZ','KZT',false),('BY','Synthetic BY','BYN',false);
  INSERT INTO "CompetitionSeries" VALUES ('RU'),('KZ'),('INT'),('BY');
  INSERT INTO "Season" VALUES ('legacy-season',2026,null),('int-season',2028,'INT'),('by-season',2028,'BY');
  INSERT INTO "Stage" VALUES ('legacy','legacy-season',null),('ru-stage','legacy-season','RU'),('int-stage','int-season','KZ'),('int-other','int-season','KZ'),('by-stage','by-season','BY');
  INSERT INTO "Registration" VALUES ('legacy-reg','legacy','old-car','IMPORT','ACTIVE'),('r1','ru-stage','car1','PRE_REGISTRATION','ACTIVE'),('r2','int-stage','car2','ON_SITE','ACTIVE'),('r3','by-stage','car3','ON_SITE','ACTIVE'),('r4','ru-stage','car4','IMPORT','ACTIVE'),('r5','ru-stage','car5','ON_SITE','CANCELLED'),('r6','ru-stage','car6','ON_SITE','ACTIVE'),('r7','int-other','car7','ON_SITE','ACTIVE');`);
 await exec(tariff);
 const legacyTables=['Country','CompetitionSeries','Season','Stage','Registration'];
 const legacy=await Promise.all(legacyTables.map(t=>rows(`SELECT * FROM "${t}" ORDER BY 1`)));
 await exec(lifecycle);
 assert.deepEqual(await Promise.all(legacyTables.map(t=>rows(`SELECT * FROM "${t}" ORDER BY 1`))),legacy);
 assert.deepEqual((await rows('SELECT (SELECT count(*) FROM "EntryFeeParticipationCycle")::int AS cycles,(SELECT count(*) FROM "EntryFeeAssessment")::int AS fees,(SELECT count(*) FROM "EntryFeeCycleState")::int AS pointers,(SELECT count(*) FROM "EntryFeeReceipt")::int AS receipts'))[0],{cycles:0,fees:0,pointers:0,receipts:0});tests++;

 await exec('UPDATE "Country" SET "currencyExponent"=2');
 await exec(countryTariff('ru1','RU','RUB'));
 await exec(countryTariff('ru2','RU','RUB',2,true,9007199254740991n,0n));
 await exec(countryTariff('kz1','KZ','KZT'));
 await exec(countryTariff('by1','BY','BYN',1,true,0n,0n));
 await exec(stageTariff('int1','int-stage','KZ','KZT'));
 await exec(stageTariff('int2-disabled','int-stage','KZ','KZT',2,false));
 await exec(stageTariff('int-other1','int-other','KZ','KZT'));
 await exec(`INSERT INTO "CountryEntryFeeTariffCurrent" VALUES ('RU','ru1','RUB',2),('KZ','kz1','KZT',2),('BY','by1','BYN',2);
  INSERT INTO "StageEntryFeeTariffCurrent" VALUES ('int-stage','KZ','int1','KZT',2),('int-other','KZ','int-other1','KZT',2);`);
 await reject(cycle({id:'bad-car',car:'wrong'}),'23514');
 await reject(cycle({id:'bad-stage',stage:'int-stage'}),'23514');
 await reject(cycle({id:'bad-season',season:'int-season'}),'23514');
 await reject(cycle({id:'bad-series',series:'INT'}),'23514');
 await reject(cycle({id:'bad-country',country:'KZ'}),'23514');
 await reject(cycle({id:'bad-currency',currency:'KZT'}),'23514');
 await reject(cycle({id:'import',registration:'r4',car:'car4'}),'23514');
 await reject(cycle({id:'cancelled',registration:'r5',car:'car5',source:'ON_SITE'}),'23514');
 await reject(cycle({id:'legacy',registration:'legacy-reg',stage:'legacy',car:'old-car'}),'23514');
 await reject(cycle({id:'bad-source',source:'ON_SITE'}),'23514');
 await reject(cycle({id:'stale',countryVersion:'ru2'}),'23514');
 await reject(cycle({id:'xor',stageVersion:'int1'}),'23514');
 await reject(cycle({id:'gap',number:2}),'23514');
 await reject(cycle({id:'fallback',registration:'r2',car:'car2',stage:'int-stage',season:'int-season',series:'INT',country:'KZ',currency:'KZT',source:'ON_SITE',countryVersion:'kz1'}),'23514');
 await reject(cycle({id:'wrong-stage-policy',registration:'r2',car:'car2',stage:'int-stage',season:'int-season',series:'INT',country:'KZ',currency:'KZT',source:'ON_SITE',policySource:'STAGE',countryVersion:null,stageVersion:'int-other1'}),'23514');
 await exec("UPDATE \"StageEntryFeeTariffCurrent\" SET \"versionId\"='int2-disabled' WHERE \"stageId\"='int-stage'");
 await reject(cycle({id:'disabled',registration:'r2',car:'car2',stage:'int-stage',season:'int-season',series:'INT',country:'KZ',currency:'KZT',source:'ON_SITE',policySource:'STAGE',countryVersion:null,stageVersion:'int2-disabled'}),'23514');
 await exec("UPDATE \"StageEntryFeeTariffCurrent\" SET \"versionId\"='int1' WHERE \"stageId\"='int-stage'");

 // A cycle or assessment may not be committed without its active/current pointer.
 await reject(cycle({id:'orphan',registration:'r6',car:'car6',source:'ON_SITE'})+'; SET CONSTRAINTS ALL IMMEDIATE','23514');
 await exec(cycle());
 await reject(assessment({id:'bad-rates',base:200001n,total:300001n}),'23514');
 await reject(assessment({id:'bad-total',total:300001n}),'23514');
 await reject(assessment({id:'duplicate',classes:"ARRAY['a','a']"}),'23514');
 await reject(assessment({id:'null',classes:'null',total:200000n}),'23514');
 await reject(assessment({id:'empty',classes:'ARRAY[]::text[]',total:0n}),'23514');
 await reject(assessment({id:'null-member',classes:"ARRAY['a',null]"}),'23514');
 await reject(assessment({id:'bad-digest',digest:'x'.repeat(64)}),'23514');
 await reject(assessment({id:'bad-source',source:'CLASS_CHANGE'}),'23514');
 await reject(assessment({id:'overflow',total:9007199254740992n}),'23514');
 await exec(assessment());
 await reject(state({registration:'r2'}),'23503');
 await reject(state({revision:2}),'23514');
 await exec(state());await assertCurrent();
 await reject(cycle({id:'new-while-active',number:2}),'23514');
 await exec("UPDATE \"Registration\" SET status='CANCELLED' WHERE id='r1'");
 await reject(assessment({id:'raw-cancelled',revision:2,classes:"ARRAY['a']",total:200000n}),'23514');
 await reject(payment({id:'raw-cancelled-payment'}),'23514');
 await exec("UPDATE \"Registration\" SET status='ACTIVE' WHERE id='r1'");

 // Raw DB cannot claim PASS as receipt; explicit exact revision, actor/tender
 // and actual time required. Zero or impossible amount rejected per event.
 await reject(payment({id:'stale',assessment:'nonexistent'}),'23514');
 await reject(payment({id:'zero',amount:0n}),'23514');
 await reject(payment({id:'over',amount:300001n}),'23514');
 await reject(payment({id:'no-tender',tender:null}),'23514');
 await reject(payment({id:'no-time',occurred:'null'}),'23514');
 await reject(payment({id:'missing-origin',kind:'REFUND',evidence:'actual-1',reason:'Refund'}),'23514');
 await exec(payment());
 await reject(payment({id:'same-operation',op:'p1'}),'23505');
 await reject(payment({id:'invalid-request',digest:'x'}),'23514');

 // Edit tariff pointer, but current cycle uses original rates for revision 2.
 await exec("UPDATE \"CountryEntryFeeTariffCurrent\" SET \"versionId\"='ru2' WHERE \"countryCode\"='RU'");
 await reject(assessment({id:'same-classes',revision:2,classes:"ARRAY['b','a']"}),'23514');
 await reject(assessment({id:'gap-revision',revision:3,classes:"ARRAY['a','b','c']",total:400000n}),'23514');
 await reject(assessment({id:'wrong-new-rate',revision:2,classes:"ARRAY['a']",base:9007199254740991n,extra:0n,total:9007199254740991n}),'23514');
 await reject(assessment({id:'orphan-revision',revision:2,classes:"ARRAY['a','b','c']",total:400000n})+'; SET CONSTRAINTS ALL IMMEDIATE','23514');
 await exec(assessment({id:'a2',revision:2,classes:"ARRAY['a','b','c']",total:400000n}));
 await exec('UPDATE "EntryFeeCycleState" SET "currentAssessmentId"=\'a2\',"currentRevision"=2 WHERE "cycleId"=\'c1\'');await assertCurrent();
 await reject(payment({id:'old-revision'}),'23514');
 await reject('UPDATE "EntryFeeCycleState" SET "currentAssessmentId"=\'a1\',"currentRevision"=1 WHERE "cycleId"=\'c1\'','23514');

 // Exact separate currencies and source override, including a zero-fee BY.
 await exec(cycle({id:'c2',registration:'r2',car:'car2',stage:'int-stage',season:'int-season',series:'INT',country:'KZ',currency:'KZT',source:'ON_SITE',policySource:'STAGE',countryVersion:null,stageVersion:'int1'}));
 await exec(assessment({id:'a-int',cycle:'c2',base:500000n,extra:150000n,total:650000n}));
 await exec(state({cycle:'c2',registration:'r2',assessment:'a-int'}));
 await exec(cycle({id:'c3',registration:'r3',car:'car3',stage:'by-stage',season:'by-season',series:'BY',country:'BY',currency:'BYN',source:'ON_SITE',countryVersion:'by1'}));
 await exec(assessment({id:'a-by',cycle:'c3',base:0n,extra:0n,total:0n}));
 await exec(state({cycle:'c3',registration:'r3',assessment:'a-by'}));await assertCurrent();
 await reject(payment({id:'zero-cycle',cycle:'c3',assessment:'a-by',amount:1n}),'23514');
 await reject(payment({id:'cross-cycle',cycle:'c2',assessment:'a-int',kind:'REFUND',amount:100n,original:'p1',originalKind:'COLLECTION',reason:'Test refund',evidence:'actual-2'}),'23514');

 // Corrections clarify an erroneous assertion; actual refund is distinct,
 // tender/time/evidence required, original collection immutable.
 await reject(payment({id:'fake-correction',assessment:'a2',revision:2,kind:'CORRECTION_REVERSAL',amount:100n,original:'p1',originalKind:'COLLECTION',reason:'No actual reversal'}),'23514');
 await exec(payment({id:'corr1',assessment:'a2',revision:2,kind:'CORRECTION_REVERSAL',amount:100n,original:'p1',originalKind:'COLLECTION',reason:'Clerical correction',tender:null,occurred:'null'}));
 await reject(payment({id:'correction-of-correction',assessment:'a2',revision:2,kind:'CORRECTION_REVERSAL',amount:100n,original:'corr1',originalKind:'CORRECTION_REVERSAL',reason:'Clerical correction',tender:null,occurred:'null'}),'23514');
 await reject(payment({id:'refund-no-proof',assessment:'a2',revision:2,kind:'REFUND',amount:100n,original:'p1',originalKind:'COLLECTION',reason:'Refund'}),'23514');
 await reject(payment({id:'refund-over',assessment:'a2',revision:2,kind:'REFUND',amount:300001n,original:'p1',originalKind:'COLLECTION',reason:'Refund',evidence:'actual-3'}),'23514');
 await exec(payment({id:'refund1',assessment:'a2',revision:2,kind:'REFUND',amount:100n,original:'p1',originalKind:'COLLECTION',reason:'Actual refund',evidence:'actual-4'}));

 // Closing a cycle retains all immutable rows; Registration ID can be reused
 // only by creating a fresh numbered cycle after reopening.
 await reject('UPDATE "EntryFeeCycleState" SET status=\'CANCELLED\' WHERE "cycleId"=\'c1\'','23514');
 await exec(`UPDATE "EntryFeeCycleState" SET status='CANCELLED',"closedAt"=now(),"closedByActorId"='cashier-fixture',"closeReason"='Cancellation' WHERE "cycleId"='c1';
  UPDATE "Registration" SET status='CANCELLED' WHERE id='r1';`);
 await reject(payment({id:'after-close',assessment:'a2',revision:2,amount:100n}),'23514');
 await reject(assessment({id:'after-close',revision:3,classes:"ARRAY['a']",total:200000n}),'23514');
 await reject('UPDATE "EntryFeeCycleState" SET status=\'ACTIVE\',"closedAt"=null,"closeReason"=null,"closedByActorId"=null WHERE "cycleId"=\'c1\'','23514');
 await exec("UPDATE \"Registration\" SET status='ACTIVE' WHERE id='r1'");
 await exec(cycle({id:'c1-new',number:2,countryVersion:'ru2'}));
 await exec(assessment({id:'a1-new',cycle:'c1-new',classes:"ARRAY['a']",base:9007199254740991n,extra:0n,total:9007199254740991n}));
 await exec(state({cycle:'c1-new',assessment:'a1-new'}));await assertCurrent();
 assert.deepEqual(await rows('SELECT e.id,e."cycleNumber",s.status,a."totalMinor"::text AS amount FROM "EntryFeeParticipationCycle" e JOIN "EntryFeeCycleState" s ON s."cycleId"=e.id JOIN "EntryFeeAssessment" a ON a.id=s."currentAssessmentId" WHERE e."registrationId"=\'r1\' ORDER BY e."cycleNumber"'),[
  {id:'c1',cycleNumber:1,status:'CANCELLED',amount:'400000'},{id:'c1-new',cycleNumber:2,status:'ACTIVE',amount:'9007199254740991'}
 ]);tests++;
 await reject(payment({id:'cross-new-cycle',cycle:'c1-new',assessment:'a1-new',kind:'REFUND',amount:100n,original:'p1',originalKind:'COLLECTION',reason:'Wrong cycle',evidence:'actual-5'}),'23514');
 // Historical evidence can still be corrected against the frozen closed cycle,
 // not against the latest registration cycle.
 await exec(payment({id:'closed-refund',assessment:'a2',revision:2,kind:'REFUND',amount:100n,original:'p1',originalKind:'COLLECTION',reason:'Verified return',evidence:'actual-6'}));
 await reject('UPDATE "EntryFeeReceipt" SET "amountMinor"=1 WHERE id=\'p1\'','55000');
 await reject('DELETE FROM "EntryFeeReceipt" WHERE id=\'p1\'','55000');
 await reject('UPDATE "EntryFeeAssessment" SET "totalMinor"=1 WHERE id=\'a1\'','55000');
 await reject('DELETE FROM "EntryFeeAssessment" WHERE id=\'a1\'','55000');
 await reject('UPDATE "EntryFeeParticipationCycle" SET "cycleNumber"=99 WHERE id=\'c1\'','55000');
 await reject('DELETE FROM "EntryFeeCycleState" WHERE "cycleId"=\'c1\'','55000');
 await reject('TRUNCATE "EntryFeeParticipationCycle" CASCADE','55000');
 await reject('DELETE FROM "Registration" WHERE id=\'r1\'',['23503','23001']);
 await reject('UPDATE "Registration" SET "stageId"=\'int-stage\' WHERE id=\'r1\'',['23503','23001']);
 assert.equal((await rows('SELECT "amountMinor"::text AS amount FROM "EntryFeeReceipt" WHERE id=\'p1\''))[0].amount,'300000');tests++;
 assert.equal((await rows('SELECT count(*)::int AS n FROM "EntryFeeParticipationCycle" WHERE "registrationId"=\'legacy-reg\''))[0].n,0);tests++;
 await exec('ROLLBACK');
 assert.equal((await rows(`SELECT count(*)::int AS n FROM information_schema.schemata WHERE schema_name='${schema}'`))[0].n,0);
 if(engine==='pg'){
  // Exercise migrated public schema too, including the actual enum/FK shapes
  // and a real PASS row (which must never create financial evidence).
  await exec(`BEGIN; SET LOCAL search_path TO public;
    UPDATE "Country" SET "currencyExponent"=2 WHERE code='KZ';
    INSERT INTO "Season"(id,name,year,"seriesCode","updatedAt") VALUES ('fee-life-native-season','Synthetic lifecycle season',2198,'INT',now());
    INSERT INTO "Stage"(id,"seasonId","stageNumber",name,date,"hostCountryCode","updatedAt") VALUES ('fee-life-native-stage','fee-life-native-season',1,'Synthetic fee host','2198-01-01','KZ',now());
    INSERT INTO "Participant"(id,"firstName","lastName","updatedAt") VALUES ('fee-life-native-person','Synthetic','Person',now());
    INSERT INTO "Car"(id,"participantId",brand,model,"registrationNumber","updatedAt") VALUES ('fee-life-native-car','fee-life-native-person','Synthetic','Car','SYNTH-FEE',now());
    INSERT INTO "CarConfiguration"(id,"carId",name,"updatedAt") VALUES ('fee-life-native-config','fee-life-native-car','Synthetic',now());
    INSERT INTO "CarConfigurationVersion"(id,"configurationId",version) VALUES ('fee-life-native-version','fee-life-native-config',1);
    INSERT INTO "Registration"(id,"stageId","participantId","carId","configurationVersionId","configurationSnapshot","participantNumber",source)
      VALUES ('fee-life-native-reg','fee-life-native-stage','fee-life-native-person','fee-life-native-car','fee-life-native-version','{}',1,'ON_SITE');
    INSERT INTO "Inspection"(id,"registrationId",status,"updatedAt") VALUES ('fee-life-native-pass','fee-life-native-reg','PASSED',now());`);
  assert.equal((await rows('SELECT count(*)::int AS n FROM "EntryFeeReceipt"'))[0].n,0);
  assert.equal((await rows('SELECT count(*)::int AS n FROM "EntryFeeParticipationCycle"'))[0].n,0);tests++;
  await exec(stageTariff('fee-life-native-tariff','fee-life-native-stage','KZ','KZT'));
  await exec(`INSERT INTO "StageEntryFeeTariffCurrent" VALUES ('fee-life-native-stage','KZ','fee-life-native-tariff','KZT',2)`);
  await exec(cycle({id:'fee-life-native-cycle',registration:'fee-life-native-reg',car:'fee-life-native-car',stage:'fee-life-native-stage',season:'fee-life-native-season',series:'INT',country:'KZ',currency:'KZT',source:'ON_SITE',policySource:'STAGE',countryVersion:null,stageVersion:'fee-life-native-tariff'}));
  await exec(assessment({id:'fee-life-native-assessment',cycle:'fee-life-native-cycle',base:500000n,extra:150000n,total:650000n}));
  await exec(state({cycle:'fee-life-native-cycle',registration:'fee-life-native-reg',assessment:'fee-life-native-assessment'}));await assertCurrent();
  await exec(payment({id:'fee-life-native-receipt',cycle:'fee-life-native-cycle',assessment:'fee-life-native-assessment',amount:650000n}));
  await reject(payment({id:'fee-life-native-retry',op:'fee-life-native-receipt',cycle:'fee-life-native-cycle',assessment:'fee-life-native-assessment',amount:650000n}),'23505');
  await reject('DELETE FROM "Registration" WHERE id=\'fee-life-native-reg\'',['23503','23001']);
  await exec('ROLLBACK');
  assert.deepEqual((await rows('SELECT (SELECT count(*) FROM public."Registration")::int AS registrations,(SELECT count(*) FROM public."EntryFeeParticipationCycle")::int AS cycles,(SELECT count(*) FROM public."EntryFeeReceipt")::int AS receipts'))[0],{registrations:0,cycles:0,receipts:0});tests++;
 }
 console.log(`entry fee lifecycle exact SQL: ${tests}/${tests} passed (${engine}); rollback verified`);
}finally{
 try{await exec('ROLLBACK')}catch{}
 await close();
}
