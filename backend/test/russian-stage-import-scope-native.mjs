/** Native exact189 regression: imports may not change foreign or incoherent graph rows. */
import assert from 'node:assert/strict';
import pg from 'pg';
import {createHash} from 'node:crypto';
import {readdirSync,readFileSync} from 'node:fs';
import {PrismaService} from '../src/prisma/prisma.service.ts';
import {NameNormalizerService} from '../src/common/names/name-normalizer.service.ts';
import {ImportsService} from '../src/imports/imports.service.ts';
import {ImportsController} from '../src/imports/imports.controller.ts';
const u=new URL(process.env.DATABASE_URL??'');
if(process.env.USD_RUSSIAN_STAGE_IMPORT_SCOPE_TEST!=='1'||process.env.USD_VENUE_LAN_MODE||u.protocol!=='postgresql:'||u.hostname!=='127.0.0.1'||u.username!=='postgres'||u.pathname!=='/usd_russian_stage_import_scope_test'||!u.port||u.search||u.hash)throw Error('Explicit disposable loopback PostgreSQL only');
const c=new pg.Client({connectionString:u.toString()}),locker=new pg.Client({connectionString:u.toString()}),app=new PrismaService();
const q=(sql,args=[])=>c.query(sql,args),hash=v=>createHash('sha256').update(v).digest('hex');
try{
 await c.connect();await locker.connect();
 const [details]=(await q("SELECT current_database() db,current_setting('server_version_num')::int version,current_user username")).rows;
 assert.equal(details.db,'usd_russian_stage_import_scope_test');assert.equal(details.username,'postgres');assert.ok(details.version>=180000&&details.version<190000);
 const source=readdirSync('prisma/migrations',{withFileTypes:true}).filter(x=>x.isDirectory()).map(x=>x.name).sort().map(name=>({name,sha256:hash(readFileSync('prisma/migrations/'+name+'/migration.sql'))}));
 assert.equal(hash(JSON.stringify(source)),'0fa174081ee8ac92392df43bb2a2fac1e51c78aa51b2b4d4bd0381db8fa916ef');
 const actual=(await q('SELECT migration_name AS name,checksum AS sha256,finished_at IS NOT NULL AND rolled_back_at IS NULL AS done FROM "_prisma_migrations" ORDER BY migration_name')).rows;
 assert.ok(actual.every(r=>r.done===true));assert.deepEqual(actual.map(({name,sha256})=>({name,sha256})),source);
 assert.equal(Number((await q('SELECT count(*) AS n FROM "Participant"')).rows[0].n),0);
 await q('INSERT INTO "Direction"(id,name,"updatedAt") VALUES(\'scope-dir\',\'Scope fixture\',CURRENT_TIMESTAMP)');
 await q('INSERT INTO "Class"(id,"directionId",code,name,"updatedAt") VALUES(\'scope-class\',\'scope-dir\',\'SCOPE\',\'Scope fixture\',CURRENT_TIMESTAMP)');
 for(const [id,series] of [['scope-ru','RU'],['scope-kz','KZ'],['scope-null',null]])await q('INSERT INTO "Season"(id,name,year,"seriesCode","updatedAt") VALUES($1,\'Scope fixture\',$3,$2,CURRENT_TIMESTAMP)',[id,series,series===null?2194:2195]);
 await q(`INSERT INTO "User"(id,email,"passwordHash",role,"updatedAt") VALUES('scope-actor','scope@example.invalid','synthetic','ADMIN',CURRENT_TIMESTAMP)`);
 const request={user:{sub:'scope-actor',role:'ADMIN'}};
 let n=100;
 async function stage(id,season='scope-ru'){
  await q('INSERT INTO "Stage"(id,"seasonId","stageNumber",name,date,status,"updatedAt") VALUES($1,$2,$3,\'Scope fixture\',CURRENT_TIMESTAMP,\'COMPLETED\',CURRENT_TIMESTAMP)',[id,season,++n]);
  await q('INSERT INTO "StageClass"(id,"stageId","classId") VALUES($1,$1,\'scope-class\')',[id]);
 }
 async function person(id,stageId){
  const number=++n;
  await q('INSERT INTO "Participant"(id,"firstName","lastName","createdAt","updatedAt") VALUES($1,\'Synthetic\',\'Person\',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)',[id]);
  await q('INSERT INTO "Car"(id,"participantId",brand,model,"registrationNumber","updatedAt") VALUES($1,$1,\'Fixture\',\'Fixture\',$2,CURRENT_TIMESTAMP)',[id,'G'+number+'AA72']);
  await q('INSERT INTO "CarConfiguration"(id,"carId",name,"updatedAt") VALUES($1,$1,\'Fixture\',CURRENT_TIMESTAMP)',[id]);
  await q('INSERT INTO "CarConfigurationVersion"(id,"configurationId",version) VALUES($1,$1,1)',[id]);
  await q('INSERT INTO "Registration"(id,"stageId","participantId","carId","configurationVersionId","configurationSnapshot","participantNumber",source) VALUES($1,$2,$1,$1,$1,\'{}\'::jsonb,$3,\'IMPORT\')',[id,stageId,number]);
  await q('INSERT INTO "RegistrationNumber"(id,"stageId","registrationId",number,"isPrimary") VALUES($1,$2,$1,$3,true)',[id,stageId,number]);
  await q('INSERT INTO "RegistrationClass"(id,"registrationId","classId","numberId") VALUES($1,$1,\'scope-class\',$1)',[id]);
 }
 async function result(id,registrationId,classId){await q('INSERT INTO "Result"(id,"registrationId","registrationClassId",value,unit,place,"isHistorical","updatedAt") VALUES($1,$2,$3,100,\'DB\',2,true,CURRENT_TIMESTAMP)',[id,registrationId,classId]);}
 async function job(id,stageId,registrationId,action='REPLACE'){
  await q('INSERT INTO "ImportJob"(id,"stageId",metadata,"updatedAt") VALUES($1,$2,$3,CURRENT_TIMESTAMP)',[id,stageId,{historicalResults:true,carMetadataPolicy:'REGISTRATION_NAME_REQUIRED_V1'}]);
  const resolution={registration:{action:'USE_EXISTING',registrationId},classId:'scope-class',value:110,place:1,existingResultAction:action};
  await q('INSERT INTO "ImportRow"(id,"importJobId",type,"rowNumber",status,"rawData",resolution,"updatedAt") VALUES($1,$1,\'RESULT\',1,\'RESOLVED\',\'{}\'::jsonb,$2,CURRENT_TIMESTAMP)',[id,resolution]);
 }
 const service=new ImportsService(app,new NameNormalizerService()),controller=new ImportsController(service);
 const snapshot=async()=>{
  const rows=[];for(const table of ['Car','Registration','RegistrationNumber','RegistrationClass','Result','Record','Stage','ImportJob','ImportRow','Participant','AuditLog'])rows.push([table,(await q('SELECT row_to_json(t) AS row FROM "'+table+'" t ORDER BY id')).rows]);return JSON.stringify(rows);
 };
 async function blocked(id){const before=await snapshot();await assert.rejects(controller.commitImport(id,request),e=>e?.status===409&&e?.response?.code==='RU_IMPORT_GRAPH_UNPROVEN');assert.equal(await snapshot(),before);}
 await stage('foreign','scope-kz');await person('foreign-p','foreign');
 await stage('direct');await person('direct-p','direct');await result('direct-result','foreign-p','direct-p');await job('direct-job','direct','direct-p');
 await blocked('direct-job'); // 189 RED: commits REPLACE through a RU parent class and foreign direct Result.
 await stage('class');await person('class-p','class');await person('foreign-class-p','foreign');await result('class-result','class-p','foreign-class-p');await job('class-job','class','class-p');await blocked('class-job');
 await stage('number-stage');await person('number-stage-p','number-stage');await q(`UPDATE "RegistrationNumber" SET "stageId"='foreign' WHERE id='number-stage-p'`);await job('number-stage-job','number-stage','number-stage-p');await blocked('number-stage-job');
 await stage('number');await person('number-p','number');await q(`UPDATE "RegistrationClass" SET "numberId"='foreign-p' WHERE id='number-p'`);await result('number-result','number-p','number-p');await job('number-job','number','number-p','KEEP_EXISTING');await blocked('number-job');
 await stage('reverse');await person('reverse-p','reverse');await person('other-p','foreign');await q(`UPDATE "RegistrationClass" SET "numberId"='reverse-p' WHERE id='other-p'`);await result('other-result','other-p','other-p');await job('reverse-job','reverse','reverse-p');await blocked('reverse-job');
 await stage('record');await person('record-p','record');await result('record-result','record-p','record-p');await q(`INSERT INTO "Record"(id,"classId","resultId","seriesCode","participantId",value,unit,"achievedAt","isCurrent","updatedAt") VALUES('foreign-linked','scope-class','record-result','KZ','record-p',100,'DB',CURRENT_TIMESTAMP,false,CURRENT_TIMESTAMP)`);await job('record-job','record','record-p','KEEP_EXISTING');await blocked('record-job');
 await stage('car');await person('car-p','car');await q(`UPDATE "Registration" SET "carId"='foreign-p',"configurationVersionId"='foreign-p' WHERE id='car-p'`);await job('car-job','car','car-p');await blocked('car-job');
 await stage('valid','scope-null');await person('valid-p','valid');await result('valid-result','valid-p','valid-p');await job('valid-job','valid','valid-p');
 await locker.query('BEGIN');await locker.query('LOCK TABLE "RegistrationNumber" IN ROW EXCLUSIVE MODE');try{await blocked('valid-job');}finally{await locker.query('ROLLBACK');}
 assert.equal((await controller.commitImport('valid-job',request)).success,true);assert.equal(Number((await q(`SELECT value FROM "Result" WHERE id='valid-result'`)).rows[0].value),110);
 await stage('valid-create','scope-ru');await person('create-p','valid-create');await job('create-job','valid-create','create-p');assert.equal((await controller.commitImport('create-job',request)).success,true);assert.equal(Number((await q(`SELECT value FROM "Result" WHERE "registrationId"='create-p'`)).rows[0].value),110);
 await job('valid-keep-job','valid','valid-p','KEEP_EXISTING');assert.equal((await controller.commitImport('valid-keep-job',request)).success,true);
 assert.equal(Number((await q(`SELECT value FROM "Result" WHERE id='direct-result'`)).rows[0].value),100);
 console.log('PASS actual controller service entry: foreign direct/class/number/linked Record, reverse number and wrong owner held with unchanged graph; concurrent writer rejected; valid explicit RU CREATE and legacy RU REPLACE and KEEP succeed despite malformed unrelated stages');
}finally{await app.$disconnect();await locker.end();await c.end();}
