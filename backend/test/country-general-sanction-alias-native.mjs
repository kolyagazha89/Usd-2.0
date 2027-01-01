/** Exact isolated PG18 test: preexisting alias conflict and new writes. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readdirSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import pg from 'pg';
const mode=process.env.USD_COUNTRY_GENERAL_SANCTION_ALIAS_TEST;
if(!['SEED','RED','VERIFY'].includes(mode)||process.env.USD_VENUE_LAN_MODE)throw new Error('Explicit isolated test mode required');
const u=new URL(process.env.DATABASE_URL??'');
if(u.protocol!=='postgresql:'||u.hostname!=='127.0.0.1'||u.username!=='postgres'||u.pathname!=='/usd_country_sanction_alias_test'||!u.port||u.search||u.hash)throw new Error('Dedicated synthetic loopback PostgreSQL only');
const db=new pg.Client({connectionString:u.toString()}),other=new pg.Client({connectionString:u.toString()}),stale=new pg.Client({connectionString:u.toString()});
const q=(sql,args=[])=>db.query(sql,args),hash=v=>createHash('sha256').update(v).digest('hex');
const h188='986a705fc87e0623bd0dfc7e283170e833508ea141fc1a9e73860e9c3b1882f0',h189='0fa174081ee8ac92392df43bb2a2fac1e51c78aa51b2b4d4bd0381db8fa916ef';
const hold=e=>e.code==='23514'&&e.message.includes('NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED');
const appHold=e=>e.status===409&&e.response?.code==='NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED';
const actor='general-alias-fixture-actor';
let app;
const person=id=>q('INSERT INTO "Participant"(id,"firstName","lastName","updatedAt") VALUES($1,\'Synthetic\',\'Fixture\',CURRENT_TIMESTAMP)',[id]);
const alias=(subject,target,client=db)=>client.query('INSERT INTO "ParticipantMergeRedirect"("sourceId","targetId","mergedByUserId",recovery) VALUES($1,$2,$3,\'{}\'::jsonb)',[subject,target,actor]);
const sanction=(id,person,scope='FORMAT',sid=null,seid=null,status='ACTIVE',client=db)=>client.query('INSERT INTO "Disqualification"(id,"participantId",scope,"stageId","seasonId",status,reason,"issuedByUserId","updatedAt") VALUES($1,$2,$3,$4,$5,$6,\'Synthetic fixture\',$7,CURRENT_TIMESTAMP)',[id,person,scope,sid,seid,status,actor]);
const waitBlocked=async(client)=>{for(let i=0;i<80;i++){if((await q('SELECT cardinality(pg_blocking_pids($1))>0 AS blocked',[client.processID])).rows[0].blocked)return;await new Promise(r=>setTimeout(r,25));}throw Error('Expected writer to wait on sanction epoch');};
try{
 await db.connect();await other.connect();await stale.connect();
 const [details]=(await q("SELECT current_database() db,current_setting('server_version_num')::int version,current_user username")).rows;
 assert.equal(details.db,'usd_country_sanction_alias_test');assert.equal(details.username,'postgres');assert.ok(details.version>=180000&&details.version<190000);
 const dir=resolve('prisma/migrations'),source=readdirSync(dir,{withFileTypes:true}).filter(x=>x.isDirectory()).map(x=>x.name).sort().map(name=>({name,sha256:hash(readFileSync(resolve(dir,name,'migration.sql')))}));
 assert.equal(hash(JSON.stringify(source.slice(0,188))),h188);assert.equal(source.length,189);assert.equal(hash(JSON.stringify(source)),h189);assert.deepEqual(source[188],{name:'20270101009000_country_sanction_result_alias_guard',sha256:'fceb0fc5abbb617d3372c996064982c05d6194d6443d04d73899d2031c4dda6a'});
 const actual=(await q('SELECT migration_name AS name,checksum AS sha256,finished_at IS NOT NULL AND rolled_back_at IS NULL AS done FROM "_prisma_migrations" ORDER BY migration_name')).rows;
 assert.ok(actual.every(r=>r.done===true));assert.deepEqual(actual.map(({name,sha256})=>({name,sha256})),source.slice(0,mode==='VERIFY'?189:188));
 if(mode==='SEED'){
  const [clean]=(await q('SELECT (SELECT count(*) FROM "User")+(SELECT count(*) FROM "Participant")+(SELECT count(*) FROM "Season")+(SELECT count(*) FROM "Record")+(SELECT count(*) FROM "Disqualification") AS n')).rows;assert.equal(Number(clean.n),0);
  await q('INSERT INTO "User"(id,email,"passwordHash",role,"emailVerifiedAt","updatedAt") VALUES($1,\'general-alias@example.invalid\',\'synthetic\',\'ADMIN\',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)',[actor]);
  await q('INSERT INTO "Direction"(id,name,"updatedAt") VALUES(\'alias-dir\',\'Fixture\',CURRENT_TIMESTAMP)');
  await q('INSERT INTO "Class"(id,"directionId",code,name,"updatedAt") VALUES(\'alias-class\',\'alias-dir\',\'ALIAS_TEST\',\'Fixture\',CURRENT_TIMESTAMP)');
  for(const [id,series,year] of [['kz-season','KZ',2198],['int-season','INT',2198],['ru-season','RU',2198]])await q('INSERT INTO "Season"(id,name,year,"seriesCode","updatedAt") VALUES($1,\'Fixture\',$2,$3,CURRENT_TIMESTAMP)',[id,year,series]);
  for(const [id,se,num] of [['kz-stage','kz-season',1],['kz-other','kz-season',2],['int-stage','int-season',1],['ru-stage','ru-season',1]])await q('INSERT INTO "Stage"(id,"seasonId","stageNumber",name,date,"updatedAt") VALUES($1,$2,$3,\'Fixture\',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)',[id,se,num]);
  for(const id of ['record-owner','alias-mid','alias-root','legacy-banned','another-record','detached-alias','reverse-ban','race-a','race-b','race-c','cte-source-a','cte-source-b','ru-owner','ru-alias','other-profile','result-direct','result-class','alias-result-direct','alias-result-class'])await person(id);
  await q('INSERT INTO "Record"(id,"classId","seasonId","stageId","seriesCode","participantId",value,unit,"achievedAt","isCurrent","updatedAt") VALUES(\'historic-record\',\'alias-class\',\'kz-season\',\'kz-stage\',\'KZ\',\'record-owner\',100,\'DB\',CURRENT_TIMESTAMP,false,CURRENT_TIMESTAMP),(\'detached-record\',\'alias-class\',\'int-season\',NULL,NULL,\'another-record\',110,\'DB\',CURRENT_TIMESTAMP,false,CURRENT_TIMESTAMP),(\'ru-record\',\'alias-class\',\'ru-season\',\'ru-stage\',\'RU\',\'ru-owner\',120,\'DB\',CURRENT_TIMESTAMP,false,CURRENT_TIMESTAMP)');
  // A raw legacy imported result has both a direct Registration owner
  // and a different class Registration owner, no Record, no official
  // receipt or invented eligibility. Both provenance edges must HOLD.
  for(const [id,p,num] of [['legacy-reg-a','result-direct',31],['legacy-reg-b','result-class',32]]){
   await q(`INSERT INTO "Car"(id,"participantId",brand,model,"registrationNumber","updatedAt") VALUES($1,$2,'Fixture','Fixture',$3,CURRENT_TIMESTAMP)`,[id,p,'G'+num+'AA72']);
   await q(`INSERT INTO "CarConfiguration"(id,"carId",name,"updatedAt") VALUES($1,$1,'Fixture',CURRENT_TIMESTAMP)`,[id]);
   await q(`INSERT INTO "CarConfigurationVersion"(id,"configurationId",version) VALUES($1,$1,1)`,[id]);
   await q(`INSERT INTO "Registration"(id,"stageId","participantId","carId","configurationVersionId","configurationSnapshot","participantNumber",source) VALUES($1,'kz-stage',$2,$1,$1,'{}'::jsonb,$3,'IMPORT')`,[id,p,num]);
   await q(`INSERT INTO "RegistrationNumber"(id,"stageId","registrationId",number,"isPrimary") VALUES($1,'kz-stage',$1,$2,true)`,[id,num]);
   await q(`INSERT INTO "RegistrationClass"(id,"registrationId","classId","numberId") VALUES($1,$1,'alias-class',$1)`,[id]);
  }
  await q(`INSERT INTO "Result"(id,"registrationId","registrationClassId",value,unit,place,"isHistorical","updatedAt") VALUES('legacy-split-result','legacy-reg-a','legacy-reg-b',101,'DB',2,true,CURRENT_TIMESTAMP)`);
  await alias('alias-result-direct','result-direct');await alias('result-class','alias-result-class');
  await alias('record-owner','alias-mid');await alias('alias-root','alias-mid');await alias('legacy-banned','alias-root');
  await alias('ru-alias','ru-owner');await alias('detached-alias','another-record');
  await sanction('legacy-active','legacy-banned');await sanction('reverse-active','reverse-ban');
  console.log('PASS exact188 synthetic preexisting active alias conflict created (old direct history guard omitted it)');
 }else{
  const {PrismaService}=await import('../src/prisma/prisma.service.ts');
  const {DisqualificationsService}=await import('../src/disqualifications/disqualifications.service.ts');
  const {assertNationalFormatSanctionReconciled}=await import('../src/disqualifications/national-sanction-reconciliation.ts');
  app=new PrismaService();
  const [legacy]=(await q('SELECT status,reason,"participantId" FROM "Disqualification" WHERE id=\'legacy-active\'')).rows;
  assert.deepEqual(legacy,{status:'ACTIVE',reason:'Synthetic fixture',participantId:'legacy-banned'});
  if(mode==='RED'){
   await assert.rejects(app.$transaction(tx=>assertNationalFormatSanctionReconciled(tx,'legacy-banned')),appHold);
  }else{
   let recalc=0;const service=new DisqualificationsService(app,{recalculateForDisqualification:async()=>{recalc++;}});
   const audits=Number((await q('SELECT count(*) AS n FROM "AuditLog"')).rows[0].n);
   await assert.rejects(service.create({participantId:'alias-mid',scope:'FORMAT',reason:'Synthetic refusal',issuedByUserId:actor}),appHold);
   await assert.rejects(service.revoke('legacy-active',{revokedByUserId:actor,revokeReason:'Synthetic refusal'}),appHold);
   assert.equal(recalc,0);assert.equal(Number((await q('SELECT count(*) AS n FROM "AuditLog"')).rows[0].n),audits);
   // Exact raw scope and both orientations, including detached direct-season record.
   await assert.rejects(sanction('new-global','alias-mid'),hold);
   await assert.rejects(sanction('new-stage','alias-root','STAGE','kz-stage'),hold);
   await assert.rejects(sanction('new-season','alias-root','SEASON',null,'kz-season'),hold);
   for(const subject of ['alias-result-direct','alias-result-class']){
    await assert.rejects(sanction(subject+'-format',subject),hold);
    await assert.rejects(sanction(subject+'-stage',subject,'STAGE','kz-stage'),hold);
    await assert.rejects(sanction(subject+'-season',subject,'SEASON',null,'kz-season'),hold);
    await assert.rejects(service.create({participantId:subject,scope:'FORMAT',reason:'Synthetic result edge refusal',issuedByUserId:actor}),appHold);
   }
   assert.equal(Number((await q(`SELECT count(*) AS n FROM "Record" WHERE "participantId" IN ('result-direct','result-class')`)).rows[0].n),0);
   await assert.rejects(sanction('new-global-detached','detached-alias'),hold);
   await assert.rejects(sanction('new-season-detached','detached-alias','SEASON',null,'int-season'),hold);
   await assert.rejects(service.create({participantId:'detached-alias',scope:'FORMAT',reason:'Synthetic detached refusal',issuedByUserId:actor}),appHold);
   await sanction('detached-wrong-season','detached-alias','SEASON',null,'kz-season');
   await sanction('detached-wrong-stage','detached-alias','STAGE','int-stage');
   await sanction('unrelated-stage','alias-root','STAGE','kz-other');
   await sanction('unrelated-season','alias-root','SEASON',null,'int-season');
   await sanction('ru-alias-ok','ru-alias');
   await sanction('revoked-history','alias-mid','FORMAT',null,null,'REVOKED');
   await q('DELETE FROM "Disqualification" WHERE id=\'revoked-history\'');
   for(const sql of [
    'DELETE FROM "Disqualification" WHERE id=\'legacy-active\'',
    'UPDATE "Disqualification" SET status=\'REVOKED\' WHERE id=\'legacy-active\'',
    'UPDATE "Disqualification" SET "participantId"=\'other-profile\' WHERE id=\'legacy-active\'',
    'TRUNCATE "Disqualification"',
    'DELETE FROM "ParticipantMergeRedirect" WHERE "sourceId"=\'legacy-banned\'',
    'UPDATE "ParticipantMergeRedirect" SET "targetId"=\'other-profile\' WHERE "sourceId"=\'legacy-banned\'',
    'TRUNCATE "ParticipantMergeRedirect"'
   ])await assert.rejects(q(sql),hold);
   await assert.rejects(alias('reverse-ban','record-owner'),hold);
   await q('UPDATE "Disqualification" SET reason=\'Synthetic metadata only\' WHERE id=\'legacy-active\'');
   assert.equal((await q('SELECT status FROM "Disqualification" WHERE id=\'legacy-active\'')).rows[0].status,'ACTIVE');
   console.log('PASS preserved preexisting active conflict, app/raw new issuance and revocation, exact scope, detached record, reverse alias mutation and truncate');
   // Both writer orders use the same epoch. Waiting RC must refresh after
   // commit; stale RR must not authorize stale identity coverage.
   await other.query('BEGIN');await alias('race-a','another-record',other);
   let outcome=sanction('race-a-ban','race-a','FORMAT',null,null,'ACTIVE',stale).then(()=>null,e=>e);
   await waitBlocked(stale);await other.query('COMMIT');assert.ok(hold(await outcome));
   await other.query('BEGIN');await sanction('race-b-ban','race-b','FORMAT',null,null,'ACTIVE',other);
   outcome=alias('race-b','another-record',stale).then(()=>null,e=>e);
   await waitBlocked(stale);await other.query('COMMIT');assert.ok(hold(await outcome));
   await stale.query('BEGIN ISOLATION LEVEL REPEATABLE READ');await stale.query('SELECT count(*) FROM "ParticipantMergeRedirect"');
   try{await alias('race-c','another-record');await assert.rejects(sanction('race-c-ban','race-c','FORMAT',null,null,'ACTIVE',stale),e=>e.code==='40001');}finally{await stale.query('ROLLBACK');}
   assert.equal(Number((await q('SELECT count(*) AS n FROM "Disqualification" WHERE id IN (\'race-a-ban\',\'race-c-ban\')')).rows[0].n),0);
   assert.equal(Number((await q('SELECT count(*) AS n FROM "ParticipantMergeRedirect" WHERE "sourceId"=\'race-b\'')).rows[0].n),0);
   console.log('PASS real RC wait/refresh both orders and stale RR conflict');
   await assert.rejects(q(`WITH edge AS (INSERT INTO "ParticipantMergeRedirect"("sourceId","targetId","mergedByUserId",recovery) VALUES('cte-source-a','another-record',$1,'{}'::jsonb) RETURNING "sourceId") INSERT INTO "Disqualification"(id,"participantId",scope,reason,"issuedByUserId","updatedAt") SELECT 'cte-alias-first',"sourceId",'FORMAT','Synthetic CTE',$1,CURRENT_TIMESTAMP FROM edge`,[actor]),hold);
   await assert.rejects(q(`WITH ban AS (INSERT INTO "Disqualification"(id,"participantId",scope,reason,"issuedByUserId","updatedAt") VALUES('cte-sanction-first','cte-source-b','FORMAT','Synthetic CTE',$1,CURRENT_TIMESTAMP) RETURNING "participantId") INSERT INTO "ParticipantMergeRedirect"("sourceId","targetId","mergedByUserId",recovery) SELECT "participantId",'another-record',$1,'{}'::jsonb FROM ban`,[actor]),hold);
   assert.equal(Number((await q(`SELECT count(*) AS n FROM "ParticipantMergeRedirect" WHERE "sourceId" IN ('cte-source-a','cte-source-b')`)).rows[0].n),0);
   assert.equal(Number((await q(`SELECT count(*) AS n FROM "Disqualification" WHERE id IN ('cte-alias-first','cte-sanction-first')`)).rows[0].n),0);
   console.log('PASS same-statement dependency-ordered CTE alias/sanction both orders');

  }
 }
}finally{await app?.$disconnect();await other.query('ROLLBACK').catch(()=>undefined);await stale.query('ROLLBACK').catch(()=>undefined);await Promise.all([db.end(),other.end(),stale.end()]);}
