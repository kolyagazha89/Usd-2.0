/** Disposable exact189 PostgreSQL18 archive consolidation regression. */
import assert from 'node:assert/strict';
import pg from 'pg';
import {createHash} from 'node:crypto';
import {readdirSync,readFileSync} from 'node:fs';
import {PrismaService} from '../src/prisma/prisma.service.ts';
import {NameNormalizerService} from '../src/common/names/name-normalizer.service.ts';
import {consolidateApprovedHistoricalIdentities} from '../src/imports/historical-identity-consolidation.ts';
const u=new URL(process.env.DATABASE_URL??'');
if(process.env.USD_HISTORICAL_IDENTITY_SCOPE_TEST!=='1'||process.env.USD_VENUE_LAN_MODE||u.protocol!=='postgresql:'||u.hostname!=='127.0.0.1'||u.username!=='postgres'||u.pathname!=='/usd_historical_identity_scope_test'||!u.port||u.search||u.hash)throw Error('Explicit disposable loopback PostgreSQL only');
const c=new pg.Client({connectionString:u.toString()}),locker=new pg.Client({connectionString:u.toString()}),app=new PrismaService();
const q=(sql,args=[])=>c.query(sql,args),hash=v=>createHash('sha256').update(v).digest('hex');
try{
 await c.connect();await locker.connect();
 const [details]=(await q("SELECT current_database() db,current_setting('server_version_num')::int version,current_user username")).rows;
 assert.equal(details.db,'usd_historical_identity_scope_test');assert.equal(details.username,'postgres');assert.ok(details.version>=180000&&details.version<190000);
 const source=readdirSync('prisma/migrations',{withFileTypes:true}).filter(x=>x.isDirectory()).map(x=>x.name).sort().map(name=>({name,sha256:hash(readFileSync('prisma/migrations/'+name+'/migration.sql'))}));
 assert.equal(hash(JSON.stringify(source)),'0fa174081ee8ac92392df43bb2a2fac1e51c78aa51b2b4d4bd0381db8fa916ef');
 const actual=(await q('SELECT migration_name AS name,checksum AS sha256,finished_at IS NOT NULL AND rolled_back_at IS NULL AS done FROM "_prisma_migrations" ORDER BY migration_name')).rows;
 assert.ok(actual.every(r=>r.done===true));assert.deepEqual(actual.map(({name,sha256})=>({name,sha256})),source);
 assert.equal(Number((await q('SELECT count(*) AS n FROM "Participant"')).rows[0].n),0);
 await q('INSERT INTO "Direction"(id,name,"updatedAt") VALUES(\'scope-dir\',\'Scope fixture\',CURRENT_TIMESTAMP)');
 await q('INSERT INTO "Class"(id,"directionId",code,name,"updatedAt") VALUES(\'scope-class\',\'scope-dir\',\'SCOPE\',\'Scope fixture\',CURRENT_TIMESTAMP)');
 for(const [id,series] of [['scope-ru','RU'],['scope-kz','KZ']])await q('INSERT INTO "Season"(id,name,year,"seriesCode","updatedAt") VALUES($1,\'Scope fixture\',2196,$2,CURRENT_TIMESTAMP)',[id,series]);
 const stages=[['scope-ru-a','scope-ru',1],['scope-ru-b','scope-ru',2],['scope-kz-a','scope-kz',1]];
 for(const [id,se,num] of stages)await q('INSERT INTO "Stage"(id,"seasonId","stageNumber",name,date,"updatedAt") VALUES($1,$2,$3,\'Scope fixture\',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)',[id,se,num]);
 let counter=20;
 async function person(id,label,stage,archival=true){
  const n=++counter;
  await q('INSERT INTO "Participant"(id,"firstName","lastName","legacyId","historicalAlias","createdAt","updatedAt") VALUES($1,\'\',$2,$3,$4,to_timestamp($5),CURRENT_TIMESTAMP)',[id,label,archival?'HISTORICAL_ALIAS:'+hash(id):null,archival?label:null,n]);
  await q('INSERT INTO "Car"(id,"participantId",brand,model,"registrationNumber","updatedAt") VALUES($1,$1,\'Fixture\',\'Fixture\',$2,CURRENT_TIMESTAMP)',[id,'G'+n+'AA72']);
  await q('INSERT INTO "CarConfiguration"(id,"carId",name,"updatedAt") VALUES($1,$1,\'Fixture\',CURRENT_TIMESTAMP)',[id]);
  await q('INSERT INTO "CarConfigurationVersion"(id,"configurationId",version) VALUES($1,$1,1)',[id]);
  await q('INSERT INTO "Registration"(id,"stageId","participantId","carId","configurationVersionId","configurationSnapshot","participantNumber",source) VALUES($1,$2,$1,$1,$1,\'{}\'::jsonb,$3,\'IMPORT\')',[id,stage,n]);
  await q('INSERT INTO "RegistrationNumber"(id,"stageId","registrationId",number,"isPrimary") VALUES($1,$2,$1,$3,true)',[id,stage,n]);
  await q('INSERT INTO "RegistrationClass"(id,"registrationId","classId","numberId") VALUES($1,$1,\'scope-class\',$1)',[id]);
 }
 await person('ru-a','34sound','scope-ru-a');await person('ru-b','34 Sound','scope-ru-b');
 await person('foreign-a','Bassmarket','scope-ru-a');await person('foreign-b','Bass Market','scope-kz-a');
 await person('detached-a','Car Audio Bryansk','scope-ru-a');await person('detached-b','CarAudioBryansk','scope-ru-b');
 await q('INSERT INTO "Record"(id,"classId","seasonId","participantId",value,unit,"achievedAt","isCurrent","updatedAt") VALUES(\'foreign-detached\',\'scope-class\',\'scope-kz\',\'detached-a\',100,\'DB\',CURRENT_TIMESTAMP,false,CURRENT_TIMESTAMP)');
 await person('split-a','Aleksey SF','scope-ru-a');await person('split-b','AlekseySF','scope-ru-b');await person('split-outsider','Synthetic','scope-kz-a',false);
 await q('INSERT INTO "Result"(id,"registrationId","registrationClassId",value,unit,place,"isHistorical","updatedAt") VALUES(\'foreign-split\',\'split-a\',\'split-outsider\',101,\'DB\',2,true,CURRENT_TIMESTAMP)');
 // Scope via a malformed legacy number only: direct and class owners are
 // outside the proposed archive group; its RU registration owns that number.
 await person('number-a','Antoha SF','scope-ru-a');await person('number-b','AntohaSF','scope-ru-b');await person('number-outsider','Synthetic','scope-kz-a',false);
 await q(`UPDATE "RegistrationClass" SET "numberId"='number-a' WHERE id='number-outsider'`);
 await q(`INSERT INTO "Result"(id,"registrationId","registrationClassId",value,unit,place,"isHistorical","updatedAt") VALUES('foreign-number','number-outsider','number-outsider',101,'DB',2,true,CURRENT_TIMESTAMP)`);
 // Scope via the moved Car but not a participant match.
 await person('car-a','Igor Bassfix63','scope-ru-a');await person('car-b','IgorBassfix63','scope-ru-b');await person('car-outsider','Synthetic','scope-kz-a',false);
 await q(`UPDATE "Registration" SET "carId"='car-a',"configurationVersionId"='car-a' WHERE id='car-outsider'`);
 await person('car-record-a','Maks SF','scope-ru-a');await person('car-record-b','MaksSF','scope-ru-b');
 await q(`INSERT INTO "Record"(id,"classId","seasonId","carId",value,unit,"achievedAt","isCurrent","updatedAt") VALUES('foreign-car-record','scope-class','scope-kz','car-record-a',100,'DB',CURRENT_TIMESTAMP,false,CURRENT_TIMESTAMP)`);
 // Ancillary identity rows are transferred too; do not treat FORMAT as
 // foreign without a country-specific source.
 await q(`INSERT INTO "User"(id,email,"passwordHash",role,"updatedAt") VALUES('scope-actor','scope@example.invalid','synthetic','ADMIN',CURRENT_TIMESTAMP)`);
 await person('sanction-a','Alladin SF','scope-ru-a');await person('sanction-b','AlladinSF','scope-ru-b');
 await q(`INSERT INTO "Disqualification"(id,"participantId",scope,"stageId",reason,"issuedByUserId","updatedAt") VALUES('foreign-stage-ban','sanction-a','STAGE','scope-kz-a','Synthetic','scope-actor',CURRENT_TIMESTAMP)`);
 await person('season-ban-a','Team ACV','scope-ru-a');await person('season-ban-b','TeamACV','scope-ru-b');
 await q(`INSERT INTO "Disqualification"(id,"participantId",scope,"seasonId",reason,"issuedByUserId","updatedAt") VALUES('foreign-season-ban','season-ban-a','SEASON','scope-kz','Synthetic','scope-actor',CURRENT_TIMESTAMP)`);
 await person('inspection-a','Dksound','scope-ru-a');await person('inspection-b','DKSound','scope-ru-b');
 await q(`INSERT INTO "ParticipantStageInspection"(id,"participantId","stageId",status,"updatedAt") VALUES('foreign-inspection','inspection-a','scope-kz-a','PASSED',CURRENT_TIMESTAMP)`);
 await person('title-a','Shpion 007','scope-ru-a');await person('title-b','Shpion007','scope-ru-b');
 await q(`INSERT INTO "SeasonClassification"(id,"seasonId","classId","protocolUrl") VALUES('foreign-title','scope-kz','scope-class','synthetic')`);
 await q(`INSERT INTO "SeasonClassificationEntry"("classificationId","participantId",place) VALUES('foreign-title','title-a',1)`);
 await q(`INSERT INTO "Disqualification"(id,"participantId",scope,reason,"issuedByUserId","updatedAt") VALUES('ru-format-ban','ru-b','FORMAT','Synthetic','scope-actor',CURRENT_TIMESTAMP)`);
 await person('import-a','Sound Of','scope-ru-a');await person('import-b','SoundOf','scope-ru-b');
 await q(`INSERT INTO "ImportJob"(id,"stageId","updatedAt") VALUES('foreign-import','scope-kz-a',CURRENT_TIMESTAMP)`);
 await q(`INSERT INTO "ImportRow"(id,"importJobId",type,"rowNumber","rawData","participantId","updatedAt") VALUES('foreign-import-row','foreign-import','RESULT',1,'{}'::jsonb,'import-a',CURRENT_TIMESTAMP)`);
 const groups=()=>q('SELECT id,"participantId" FROM "Registration" ORDER BY id').then(x=>x.rows);
 const initial=await groups();
 await locker.query('BEGIN');await locker.query('LOCK TABLE "Car" IN ROW EXCLUSIVE MODE');
 try{const locked=await consolidateApprovedHistoricalIdentities(app,new NameNormalizerService());
  assert.equal(locked.profilesMerged,0);assert.equal(locked.skipped.length,12);assert.deepEqual(await groups(),initial);
 }finally{await locker.query('ROLLBACK');}
 const outcome=await consolidateApprovedHistoricalIdentities(app,new NameNormalizerService());
 assert.equal(outcome.profilesMerged,1);assert.equal(outcome.groupsMerged,1);
 assert.deepEqual(outcome.skipped.map(x=>x.label).sort(),['Aleksey SF','Bassmarket','Car Audio Bryansk','Antoha SF','Igor Bassfix63','Maks SF','Alladin SF','Team ACV','Dksound','Shpion 007','Sound Of'].sort());
 assert.ok(outcome.skipped.every(x=>x.reason.includes('другой спортивной серии')));
 const after=await groups();
 assert.deepEqual(after,initial.map(r=>r.id==='ru-b'?{...r,participantId:'ru-a'}:r));
 assert.equal(Number((await q('SELECT count(*) AS n FROM "Participant" WHERE id IN (\'foreign-a\',\'foreign-b\',\'detached-a\',\'detached-b\',\'split-a\',\'split-b\')')).rows[0].n),6);
 assert.deepEqual((await q(`SELECT id,"participantId" FROM "Car" WHERE id IN ('car-a','car-b','car-record-a','car-record-b') ORDER BY id`)).rows.map(x=>[x.id,x.participantId]),[['car-a','car-a'],['car-b','car-b'],['car-record-a','car-record-a'],['car-record-b','car-record-b']]);
 assert.equal((await q(`SELECT "participantId" FROM "Disqualification" WHERE id='ru-format-ban'`)).rows[0].participantId,'ru-a');
 assert.equal((await q(`SELECT "participantId" FROM "Disqualification" WHERE id='foreign-stage-ban'`)).rows[0].participantId,'sanction-a');
 assert.equal((await q(`SELECT "participantId" FROM "ParticipantStageInspection" WHERE id='foreign-inspection'`)).rows[0].participantId,'inspection-a');
 console.log('PASS actual legacy archive RU consolidation; foreign sanction/inspection/title/import row held, FORMAT alone remains RU; foreign registration, detached season, split class and number-only Results, moved-car-only registration and Record held; concurrent Car graph lock leaves all rows unchanged');
}finally{await app.$disconnect();await locker.end();await c.end();}
