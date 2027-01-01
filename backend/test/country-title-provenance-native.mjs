import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import pg from 'pg';
if(process.env.USD_COUNTRY_TITLE_PROVENANCE_NATIVE_TEST!=='1'||process.env.USD_VENUE_LAN_MODE)throw Error('Explicit isolated test only');
const u=new URL(process.env.DATABASE_URL??'');
if(!['postgresql:','postgres:'].includes(u.protocol)||!['127.0.0.1','localhost'].includes(u.hostname)||u.pathname!=='/usd_country_title_provenance_test'||u.search||u.hash)throw Error('Dedicated loopback synthetic fixture only');
const db=new pg.Client({connectionString:u.toString()}),stale=new pg.Client({connectionString:u.toString()}),other=new pg.Client({connectionString:u.toString()});
const q=(sql,args=[])=>db.query(sql,args);
const hold=p=>assert.rejects(p,e=>e.code==='23514'&&e.message.includes('NATIONAL_PUBLISHED_TITLE_PROVENANCE_REVIEW_REQUIRED'));
const actor='prov-admin',classId='prov-class';
const participant=p=>q('INSERT INTO "Participant"(id,"firstName","lastName","updatedAt") VALUES($1,$2,$3,CURRENT_TIMESTAMP)',[p,'Fixture',p]);
const season=(s,code,year)=>q('INSERT INTO "Season"(id,name,year,"seriesCode","updatedAt") VALUES($1,$1,$2,$3,CURRENT_TIMESTAMP)',[s,year,code]);
const edition=(id,se,pub=false)=>q('INSERT INTO "SeasonClassification"(id,"seasonId","classId","protocolUrl","publishedAt","closedAt") VALUES($1,$2,$3,$4,CASE WHEN $5 THEN CURRENT_TIMESTAMP ELSE NULL END,CASE WHEN $5 THEN CURRENT_TIMESTAMP ELSE NULL END)',[id,se,classId,'https://example.invalid/protocol',pub]);
const entry=(id,p,place=1)=>q('INSERT INTO "SeasonClassificationEntry"("classificationId","participantId",place) VALUES($1,$2,$3)',[id,p,place]);
const alias=(s,t)=>q('INSERT INTO "ParticipantMergeRedirect"("sourceId","targetId","mergedByUserId",recovery) VALUES($1,$2,$3,\'{}\'::jsonb)',[s,t,actor]);
const publish=(client,id)=>client.query('UPDATE "SeasonClassification" SET "publishedAt"=CURRENT_TIMESTAMP,"closedAt"=CURRENT_TIMESTAMP WHERE id=$1',[id]);
const eraseAlias=(client,id)=>client.query('DELETE FROM "ParticipantMergeRedirect" WHERE "sourceId"=$1',[id]);
try{
 await db.connect();await stale.connect();await other.connect();
 for(const c of [db,stale,other])await c.query("SET statement_timeout='8000ms'; SET lock_timeout='5000ms'; SET TIME ZONE 'UTC'");
 const [{version}]=(await q("SELECT current_setting('server_version_num')::int version")).rows;assert.ok(version>=180000&&version<190000);
 const [{n}]=(await q('SELECT (SELECT count(*) FROM "User")+(SELECT count(*) FROM "Stage")+(SELECT count(*) FROM "Season")+(SELECT count(*) FROM "Participant")+(SELECT count(*) FROM "SeasonClassification") AS n')).rows;assert.equal(n,'0');
 const dir=resolve('prisma/migrations'),source=readdirSync(dir,{withFileTypes:true}).filter(x=>x.isDirectory()).map(x=>x.name).sort().map(name=>({name,sha256:createHash('sha256').update(readFileSync(resolve(dir,name,'migration.sql'))).digest('hex')}));
 const actual=(await q('SELECT migration_name AS name,checksum AS sha256,finished_at IS NOT NULL AND rolled_back_at IS NULL AS done FROM "_prisma_migrations" ORDER BY migration_name')).rows;
 assert.ok(actual.every(r=>r.done===true));assert.deepEqual(actual.map(({name,sha256})=>({name,sha256})),source);
 const witness={name:'20270101004000_country_sanction_title_retention',sha256:'7a3944a5261709ca3b9d98c36c49897780507362c87977e6c17fb89bc333c3e5'};
 const correction={name:'20270101005000_country_official_correction_revision',sha256:'4a77b4959d107b7575637ea3d8547140834ad2bf738bfbe15c352bb036c2ca8c'};
 const provenance={name:'20270101006000_country_title_provenance',sha256:'08fbaf63af9de233cd1f057dcf1a6546524ecb0b61fec13bf0a66ed840b8f040'};
 const representation={name:'20270101007000_athlete_registration_representation_receipt',sha256:'21f76d845f0aa405e7b1122cd0fb100408e268fa1be5294d170c03f6d714cc8e'};
 const correctionAlias={name:'20270101008000_country_correction_alias_sanction_guard',sha256:'1443b5f69664e306cc9d03a890863543963d531bf9782845567d49bf4b2ef3da'};
 const generalAlias={name:'20270101009000_country_sanction_result_alias_guard',sha256:'fceb0fc5abbb617d3372c996064982c05d6194d6443d04d73899d2031c4dda6a'};
 const pinned={185:'887ceb5107c2034a3a82fbac64095f302d4b57a6f93d4010d9cc1d86e4ab8d4c',187:'737f272cc400af3e44ba655bdfab3bc7d6b7e55f7d93ef5b2281efe7f66a1303',188:'986a705fc87e0623bd0dfc7e283170e833508ea141fc1a9e73860e9c3b1882f0',189:'0fa174081ee8ac92392df43bb2a2fac1e51c78aa51b2b4d4bd0381db8fa916ef'};
 assert.ok(Object.hasOwn(pinned,source.length),'exact standalone185 or reviewed integrated187/188/189 only');
 assert.equal(createHash('sha256').update(JSON.stringify(source)).digest('hex'),pinned[source.length]);
 assert.deepEqual(source.slice(183),source.length===185?[witness,provenance]:[witness,correction,provenance,representation,...(source.length>=188?[correctionAlias]:[]),...(source.length===189?[generalAlias]:[])]);
 await q('INSERT INTO "User"(id,email,"passwordHash",role,"updatedAt") VALUES($1,$2,$3,\'ADMIN\',CURRENT_TIMESTAMP)',[actor,'fixture-prov@example.invalid','synthetic']);
 await q('INSERT INTO "Direction"(id,name,"updatedAt") VALUES(\'prov-direction\',\'Fixture\',CURRENT_TIMESTAMP)');
 await q('INSERT INTO "Class"(id,"directionId",code,name,"updatedAt") VALUES($1,\'prov-direction\',\'TEST_PROV_CLASS\',\'Fixture\',CURRENT_TIMESTAMP)',[classId]);
 for(const [id,code,year] of [['kz','KZ',2198],['ru','RU',2198],['int','INT',2198],['legacy',null,2197],['stale-season','KZ',2196]])await season(id,code,year);
 for(const p of ['athlete','new','ru-person','draft-person','alias-source','alias-mid','alias-target','unrelated-source','unrelated-target','rr-source','rr-target','rc-source','rc-target','stale-entry','rc-entry','stale-season-person','erasable'])await participant(p);
 await edition('russian','ru',true);await entry('russian','ru-person');
 await edition('draft','kz');await entry('draft','draft-person');
 // Truncation does not hold foreign scope when no retained source is affected.
 await alias('unrelated-source','unrelated-target');await q('TRUNCATE "ParticipantMergeRedirect"');await q('TRUNCATE "SeasonClassificationEntry"');await q('TRUNCATE "SeasonClassification" CASCADE');
 await edition('russian','ru',true);await entry('russian','ru-person');await edition('draft','kz');await entry('draft','draft-person');
 await edition('legacy-edition','legacy',true);await entry('legacy-edition','ru-person');
 await edition('title','kz');await entry('title','athlete');
 await stale.query('BEGIN ISOLATION LEVEL REPEATABLE READ');await stale.query('SELECT count(*) FROM "SeasonClassificationEntry"');
 try{await publish(db,'title');await assert.rejects(stale.query('TRUNCATE "SeasonClassificationEntry"'),e=>e.code==='40001');}finally{await stale.query('ROLLBACK');}
await edition('int-title','int',true);await entry('int-title',null);
 await q('UPDATE "SeasonClassification" SET "closedAt"=CURRENT_TIMESTAMP WHERE id=\'title\'');
 const snapshot=async()=>JSON.stringify((await q('SELECT sc.*,e."participantId",e.place FROM "SeasonClassification" sc LEFT JOIN "SeasonClassificationEntry" e ON e."classificationId"=sc.id WHERE sc.id IN(\'title\',\'int-title\') ORDER BY sc.id,e.place')).rows);
 const before=await snapshot();
 for(const sql of [
  'DELETE FROM "SeasonClassification" WHERE id=\'title\'',
  'UPDATE "SeasonClassification" SET "publishedAt"=NULL WHERE id=\'title\'',
  'UPDATE "SeasonClassification" SET "publishedAt"="publishedAt"+interval \'1 second\' WHERE id=\'title\'',
  'UPDATE "SeasonClassification" SET "protocolUrl"=\'https://example.invalid/changed\' WHERE id=\'title\'',
  'UPDATE "SeasonClassification" SET "createdAt"="createdAt"+interval \'1 second\' WHERE id=\'title\'',
  'UPDATE "SeasonClassification" SET "seasonId"=\'ru\' WHERE id=\'title\'',
  'UPDATE "SeasonClassificationEntry" SET "participantId"=\'new\' WHERE "classificationId"=\'title\'',
  'UPDATE "SeasonClassificationEntry" SET "participantId"=NULL WHERE "classificationId"=\'title\'',
  'UPDATE "SeasonClassificationEntry" SET place=2 WHERE "classificationId"=\'title\'',
  'UPDATE "SeasonClassificationEntry" SET "classificationId"=\'draft\' WHERE "classificationId"=\'title\'',
  'DELETE FROM "SeasonClassificationEntry" WHERE "classificationId" IN(\'title\',\'int-title\')',
  'DELETE FROM "Participant" WHERE id=\'athlete\'',
  'UPDATE "Participant" SET id=\'other-id\' WHERE id=\'athlete\'',
  'UPDATE "Season" SET "seriesCode"=\'RU\' WHERE id=\'kz\'',
  'UPDATE "Season" SET "seriesCode"=NULL WHERE id=\'kz\'',
  'UPDATE "Season" SET "seriesCode"=\'INT\' WHERE id=\'kz\'',
  'TRUNCATE "SeasonClassificationEntry"',
  'TRUNCATE "SeasonClassification" CASCADE',
 ])await hold(q(sql));
 assert.equal(await snapshot(),before);
 await q('UPDATE "SeasonClassification" SET "publishedAt"=NULL,"closedAt"=NULL WHERE id=\'russian\'');
 await q('UPDATE "SeasonClassificationEntry" SET "participantId"=NULL WHERE "classificationId"=\'legacy-edition\'');
 await q('DELETE FROM "SeasonClassification" WHERE id=\'legacy-edition\'');
 await q('UPDATE "SeasonClassificationEntry" SET place=2 WHERE "classificationId"=\'draft\'');
 await q('DELETE FROM "SeasonClassificationEntry" WHERE "classificationId"=\'draft\'');
 await q('DELETE FROM "Participant" WHERE id IN(\'ru-person\',\'erasable\')');
 console.log('PASS raw preservation of published source, including closed and null-participant editions, FK erasure/PK rewrite, scope changes, TRUNCATE; RU/legacy/draft preserved');
 await edition('alias-edition','kz',true);await entry('alias-edition','alias-target');
 await alias('alias-source','alias-mid');await alias('alias-mid','alias-target');await alias('unrelated-source','unrelated-target');
 await hold(eraseAlias(db,'alias-source'));await hold(eraseAlias(db,'alias-mid'));
 await hold(q('UPDATE "ParticipantMergeRedirect" SET "targetId"=\'new\' WHERE "sourceId"=\'alias-source\''));
 await hold(q('TRUNCATE "ParticipantMergeRedirect"'));await eraseAlias(db,'unrelated-source');
 await q('UPDATE "ParticipantMergeRedirect" SET "mergedAt"=CURRENT_TIMESTAMP WHERE "sourceId"=\'alias-source\'');
 await assert.rejects(q('INSERT INTO "Disqualification"(id,"participantId",scope,reason,"issuedByUserId","updatedAt") VALUES(\'new-ban\',\'alias-source\',\'FORMAT\',\'fixture\',$1,CURRENT_TIMESTAMP)',[actor]),e=>e.code==='23514'&&e.message.includes('NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED'));
 console.log('PASS multi-hop alias deletion/repoint/TRUNCATE HOLD, unrelated alias removal, original sanction guard still holds');
 await edition('rr-edition','kz');await entry('rr-edition','rr-target');await alias('rr-source','rr-target');
 await stale.query('BEGIN ISOLATION LEVEL REPEATABLE READ');await stale.query('SELECT count(*) FROM "SeasonClassification"');
 try{await publish(db,'rr-edition');await assert.rejects(eraseAlias(stale,'rr-source'),e=>e.code==='40001');}finally{await stale.query('ROLLBACK');}
 await hold(eraseAlias(db,'rr-source'));
 await edition('rc-edition','kz');await entry('rc-edition','rc-target');await alias('rc-source','rc-target');
 await other.query('BEGIN');await publish(other,'rc-edition');
 const pending=eraseAlias(stale,'rc-source').then(value=>({value,error:null}),error=>({value:null,error}));
 try{let blocked=false;for(let i=0;i<60;i++){const [{blocked:b}]=(await q('SELECT cardinality(pg_blocking_pids($1))>0 AS blocked',[stale.processID])).rows;if(b){blocked=true;break;}await new Promise(r=>setTimeout(r,25));}assert.equal(blocked,true);await other.query('COMMIT');}finally{await other.query('ROLLBACK');}
 const outcome=await pending;assert.equal(outcome.value,null);assert.equal(outcome.error?.code,'23514');assert.match(outcome.error.message,/NATIONAL_PUBLISHED_TITLE_PROVENANCE_REVIEW_REQUIRED/);
 await edition('rr-entry-edition','kz');await entry('rr-entry-edition','stale-entry');
 await stale.query('BEGIN ISOLATION LEVEL REPEATABLE READ');await stale.query('SELECT count(*) FROM "SeasonClassificationEntry"');
 try{await publish(db,'rr-entry-edition');await assert.rejects(stale.query('DELETE FROM "SeasonClassificationEntry" WHERE "classificationId"=\'rr-entry-edition\''),e=>e.code==='40001');}finally{await stale.query('ROLLBACK');}
 await hold(q('DELETE FROM "SeasonClassificationEntry" WHERE "classificationId"=\'rr-entry-edition\''));
 await edition('rc-entry-edition','kz');await entry('rc-entry-edition','rc-entry');
 await other.query('BEGIN');await publish(other,'rc-entry-edition');
 try{await assert.rejects(stale.query('DELETE FROM "SeasonClassificationEntry" WHERE "classificationId"=\'rc-entry-edition\''),e=>e.code==='55P03');await other.query('COMMIT');}finally{await other.query('ROLLBACK');}
 await hold(q('DELETE FROM "SeasonClassificationEntry" WHERE "classificationId"=\'rc-entry-edition\''));
 await edition('rr-season-edition','stale-season');await entry('rr-season-edition','stale-season-person');
 await stale.query('BEGIN ISOLATION LEVEL REPEATABLE READ');await stale.query('SELECT count(*) FROM "SeasonClassification"');
 try{await publish(db,'rr-season-edition');await assert.rejects(stale.query('UPDATE "Season" SET id=\'changed-season\' WHERE id=\'stale-season\''),e=>e.code==='40001');}finally{await stale.query('ROLLBACK');}
 await hold(q('UPDATE "Season" SET id=\'changed-season\' WHERE id=\'stale-season\''));
 console.log('PASS true stale RR and blocked RC alias changes; stale/during publication member deletion cannot pass');
 const m=await import('../src/admin-deletion/admin-deletion.service.ts'),p=await import('../src/prisma/prisma.service.ts');
 const PrismaService=p.PrismaService??p.default?.PrismaService,AdminDeletionService=m.AdminDeletionService??m.default?.AdminDeletionService;
 const app=new PrismaService();
 try{const svc=new AdminDeletionService(app,{}, {}, {}),req={user:{sub:actor,role:'ADMIN'}};
  await assert.rejects(svc.preview('participant','athlete',req),e=>e.status===409&&e.response?.code==='NATIONAL_PUBLISHED_TITLE_PROVENANCE_REVIEW_REQUIRED');
  await assert.rejects(svc.preview('participant','alias-source',req),e=>e.status===409&&e.response?.code==='NATIONAL_PUBLISHED_TITLE_PROVENANCE_REVIEW_REQUIRED');

  await q('INSERT INTO "User"(id,email,"passwordHash","participantId","updatedAt") VALUES(\'prov-linked\',\'fixture-prov-linked@example.invalid\',\'synthetic\',\'athlete\',CURRENT_TIMESTAMP)');
  await assert.rejects(svc.preview('user','prov-linked',req),e=>e.status===409&&e.response?.code==='NATIONAL_PUBLISHED_TITLE_PROVENANCE_REVIEW_REQUIRED');
  await participant('ordinary-ru-participant');await edition('ordinary-ru','ru',true);await entry('ordinary-ru','ordinary-ru-participant');
  const unrelated=await svc.preview('participant','ordinary-ru-participant',req);assert.equal(unrelated.counts.participants,1);
  await q('INSERT INTO "User"(id,email,"passwordHash","updatedAt") VALUES(\'prov-unlinked\',\'fixture-prov-unlinked@example.invalid\',\'synthetic\',CURRENT_TIMESTAMP)');
  const account=await svc.preview('user','prov-unlinked',req);assert.equal(account.counts.accounts,1);assert.equal(account.counts.participants,0);
  // The old 184 helper can accept the final link forming a 257-node graph
  // (each pre-join component is <=256); bounded preview cannot authorize erase.
  await q('INSERT INTO "Participant"(id,"firstName","lastName","updatedAt") SELECT \'oversized-\'||n,\'Fixture\',n::text,CURRENT_TIMESTAMP FROM generate_series(1,257) AS n');
  for(let n=1;n<257;n++)await alias('oversized-'+n,'oversized-'+(n+1));
  await assert.rejects(svc.preview('participant','oversized-1',req),e=>e.status===409&&e.response?.code==='NATIONAL_PUBLISHED_TITLE_PROVENANCE_REVIEW_REQUIRED'&&String(e.message).includes('обширны'));


 }finally{await app.$disconnect();}
 console.log('PASS actual admin preview explicit participant and linked account erasure HOLD (no lawful erasure authority)');
 console.log('PASS national title source provenance native',source.length);
}finally{await Promise.allSettled([db.end(),stale.end(),other.end()]);}
