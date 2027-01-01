import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import pg from 'pg';

if(process.env.USD_COUNTRY_SANCTION_TITLE_NATIVE_TEST!=='1'||process.env.USD_VENUE_LAN_MODE)throw new Error('Explicit isolated native fixture only');
const u=new URL(process.env.DATABASE_URL??'');
if(!['postgresql:','postgres:'].includes(u.protocol)||!['127.0.0.1','localhost'].includes(u.hostname)||u.pathname!=='/usd_country_sanction_title_test'||u.search||u.hash)throw new Error('Use an empty dedicated loopback PG18 fixture');
const prepare=process.env.USD_COUNTRY_SANCTION_TITLE_PREPARE_183==='1';
const db=new pg.Client({connectionString:u.toString()}),stale=new pg.Client({connectionString:u.toString()}),other=new pg.Client({connectionString:u.toString()});
const q=(sql,args=[])=>db.query(sql,args);
const rejectHold=p=>assert.rejects(p,e=>e.code==='23514'&&e.message.includes('NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED'));
const actor='title-fixture-admin',classId='title-fixture-class',now=new Date();
const insertSanction=(c,p,scope,stageId=null,seasonId=null,id=randomUUID())=>c.query('INSERT INTO "Disqualification"(id,"participantId",scope,"stageId","seasonId",reason,"issuedByUserId","updatedAt") VALUES($1,$2,$3,$4,$5,$6,$7,CURRENT_TIMESTAMP) RETURNING id',[id,p,scope,stageId,seasonId,'Synthetic sanction',actor]);
const participant=p=>q('INSERT INTO "Participant"(id,"firstName","lastName","updatedAt") VALUES($1,$2,$3,CURRENT_TIMESTAMP)',[p,'Fixture',p]);
const season=(s,seriesCode,year)=>q('INSERT INTO "Season"(id,name,year,"seriesCode","updatedAt") VALUES($1,$1,$2,$3,CURRENT_TIMESTAMP)',[s,year,seriesCode]);
const stage=(s,se,n)=>q('INSERT INTO "Stage"(id,"seasonId","stageNumber",name,date,"updatedAt") VALUES($1,$2,$3,$1,$4,CURRENT_TIMESTAMP)',[s,se,n,now]);
const classification=(id,se,published=false,closed=true,c=classId)=>q('INSERT INTO "SeasonClassification"(id,"seasonId","classId","protocolUrl","publishedAt","closedAt") VALUES($1,$2,$3,$4,$5,$6)',[id,se,c,'https://example.invalid/synthetic-protocol',published?now:null,published&&closed?now:null]); // historically published/closed editions may coexist
const entry=(id,p,place=1)=>q('INSERT INTO "SeasonClassificationEntry"("classificationId","participantId",place) VALUES($1,$2,$3)',[id,p,place]);
const publish=(c,id)=>c.query('UPDATE "SeasonClassification" SET "publishedAt"=CURRENT_TIMESTAMP,"closedAt"=CURRENT_TIMESTAMP WHERE id=$1',[id]);
const epoch=async()=>Number((await q('SELECT generation FROM "CountryOfficialSanctionEpoch" WHERE id=1')).rows[0].generation);
const activeCount=async(p)=>Number((await q('SELECT count(*) FROM "Disqualification" WHERE "participantId"=$1 AND status=\'ACTIVE\'',[p])).rows[0].count);
const titleOnly=async(p)=>{assert.equal(Number((await q('SELECT count(*) FROM "Registration" WHERE "participantId"=$1',[p])).rows[0].count),0);assert.equal(Number((await q('SELECT count(*) FROM "Record" WHERE "participantId"=$1',[p])).rows[0].count),0);};
async function rrCase(p,scope,stageId,seasonId,mutation){
 await stale.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
 await stale.query('SELECT count(*) FROM "SeasonClassification"'); // establish old snapshot
 try{await mutation();await assert.rejects(insertSanction(stale,p,scope,stageId,seasonId),e=>e.code==='40001');}
 finally{await stale.query('ROLLBACK');}
 await rejectHold(insertSanction(db,p,scope,stageId,seasonId));
 assert.equal(await activeCount(p),0);
}
try{
 await db.connect();await stale.connect();await other.connect();
 for(const c of [db,stale,other])await c.query("SET statement_timeout='8000ms'; SET lock_timeout='5000ms'; SET TIME ZONE 'UTC'");
 const [server]=(await q("SELECT current_database() db,current_setting('server_version_num')::int version")).rows;
 assert.equal(server.db,'usd_country_sanction_title_test');assert.ok(server.version>=180000&&server.version<190000);
 const [{n}]=(await q('SELECT (SELECT count(*) FROM "User")+(SELECT count(*) FROM "Stage")+(SELECT count(*) FROM "Season")+(SELECT count(*) FROM "Participant")+(SELECT count(*) FROM "Disqualification")+(SELECT count(*) FROM "SeasonClassification") AS n')).rows;if(prepare)assert.equal(Number(n),0,'fresh fixture required for preseed');else assert.ok(Number(n)>0,'expected exact synthetic preseed');
 const dir=resolve('prisma/migrations'),source=readdirSync(dir,{withFileTypes:true}).filter(x=>x.isDirectory()).map(x=>x.name).sort().map(name=>({name,sha256:createHash('sha256').update(readFileSync(resolve(dir,name,'migration.sql'))).digest('hex')}));
 const actual=(await q('SELECT migration_name AS name,checksum AS sha256,finished_at IS NOT NULL AND rolled_back_at IS NULL AS done FROM "_prisma_migrations" ORDER BY migration_name')).rows;
 assert.ok(actual.every(r=>r.done===true));const expected=prepare?source.slice(0,183):source;assert.deepEqual(actual.map(({name,sha256})=>({name,sha256})),expected);assert.equal(expected.length,prepare?183:184);
 if(prepare){
 await q('INSERT INTO "User"(id,email,"passwordHash",role,"updatedAt") VALUES($1,$2,$3,\'ADMIN\',CURRENT_TIMESTAMP)',[actor,'fixture-title@example.invalid','synthetic']);
 await q('INSERT INTO "Direction"(id,name,"updatedAt") VALUES(\'title-fixture-direction\',\'Fixture\',CURRENT_TIMESTAMP)');
 await q('INSERT INTO "Class"(id,"directionId",code,name,"updatedAt") VALUES($1,\'title-fixture-direction\',\'TEST_TITLE_CLASS\',\'Fixture\',CURRENT_TIMESTAMP)',[classId]);
 for(const [id,series,year] of [['kz-title','KZ',2198],['kz-other','KZ',2199],['ru-title','RU',2198],['int-title','INT',2198],['legacy-title',null,2197],['legacy-move',null,2196],['reverse-legacy-move',null,2195],['stale-ru-move','RU',2194]])await season(id,series,year);
 for(const [id,se,n] of [['same-stage','kz-title',1],['same-season-stage','kz-title',3],['other-kz-stage','kz-other',1],['ru-stage','ru-title',1],['int-stage','int-title',1],['move-stage','kz-other',2],['reverse-move-stage','kz-other',4]])await stage(id,se,n);
 for(const p of ['title-athlete','ru-athlete','legacy-athlete','revoke-athlete','different-athlete','rr-athlete','rc-athlete','entry-athlete','alias-source','alias-target','move-athlete','season-move-athlete','int-athlete','draft-athlete','reverse-entry','reverse-alias-source','reverse-alias-target','reverse-rc','reverse-rr','reverse-stage','reverse-season','reverse-ru','chain-source','chain-mid','chain-target','opposite-source','opposite-target','stale-draft-athlete','stale-ru-athlete','cte-athlete','cte-sanction-athlete'])await participant(p);
 await classification('published-kz','kz-title',true,false);await entry('published-kz','title-athlete');await titleOnly('title-athlete');
 await classification('preexisting-ru','ru-title',true);await entry('preexisting-ru','ru-athlete');
 await classification('preexisting-legacy','legacy-title',true);await entry('preexisting-legacy','legacy-athlete');
 // Old exact183 already permitted a conflicting title after a sanction.
 // Preserve it byte-for-byte, then prove future active changes refuse on 184.
 await insertSanction(db,'revoke-athlete','FORMAT',null,null,'legacy-active-ban');
 await classification('published-revoke','kz-title',true);await entry('published-revoke','revoke-athlete');
 const pm=await import('../src/prisma/prisma.service.ts'),hm=await import('../src/disqualifications/national-sanction-reconciliation.ts');
 const PrismaService=pm.PrismaService??pm.default?.PrismaService,appCheck=hm.assertNationalFormatSanctionReconciled??hm.default?.assertNationalFormatSanctionReconciled;
 const app=new PrismaService();
 try{
  await assert.rejects(app.$transaction(tx=>appCheck(tx,'title-athlete')),e=>e.status===409&&e.response?.code==='NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED');
  await app.$transaction(tx=>appCheck(tx,'ru-athlete'));await app.$transaction(tx=>appCheck(tx,'legacy-athlete'));
 }finally{await app.$disconnect();}
 console.log('PASS actual app-only FORMAT precheck on exact183; prepared existing contradictory title solely for migration test');
 }else{
 const actualPreseed=await q('SELECT (SELECT count(*) FROM "User") users,(SELECT count(*) FROM "SeasonClassification") titles,(SELECT count(*) FROM "SeasonClassificationEntry") entries,(SELECT count(*) FROM "Disqualification") bans');
 assert.deepEqual(actualPreseed.rows[0],{users:'1',titles:'4',entries:'4',bans:'1'});
 await titleOnly('title-athlete');
 await rejectHold(insertSanction(db,'title-athlete','FORMAT'));
 await rejectHold(insertSanction(db,'title-athlete','SEASON',null,'kz-title'));
 await rejectHold(insertSanction(db,'title-athlete','STAGE','same-stage'));
 await rejectHold(insertSanction(db,'title-athlete','STAGE','same-season-stage'));
 assert.equal(await activeCount('title-athlete'),0);
 await insertSanction(db,'title-athlete','STAGE','other-kz-stage');
 await insertSanction(db,'title-athlete','STAGE','ru-stage');
 await insertSanction(db,'title-athlete','SEASON',null,'int-title');
 await classification('draft-only','kz-title');await entry('draft-only','draft-athlete');await insertSanction(db,'draft-athlete','FORMAT');
 console.log('PASS active published title-only scope FORMAT/SEASON/same-season STAGE; draft/foreign scope allowed');
 const beforeRU=await epoch();await classification('published-ru','ru-title',true);await entry('published-ru','ru-athlete');assert.equal(await epoch(),beforeRU);
 await classification('published-legacy','legacy-title',true);await entry('published-legacy','legacy-athlete');assert.equal(await epoch(),beforeRU);
 const ru=(await insertSanction(db,'ru-athlete','FORMAT')).rows[0].id;
 await q('UPDATE "Disqualification" SET status=\'REVOKED\' WHERE id=$1',[ru]);
 await insertSanction(db,'legacy-athlete','FORMAT');
 console.log('PASS RU and legacy-null title-only ordinary sanctions/revoke, no title epoch touch');
 const ban='legacy-active-ban';
 await rejectHold(q('UPDATE "Disqualification" SET status=\'REVOKED\' WHERE id=$1',[ban]));
 await rejectHold(q('DELETE FROM "Disqualification" WHERE id=$1',[ban]));
 await rejectHold(q('UPDATE "Disqualification" SET scope=\'STAGE\',"stageId"=\'ru-stage\' WHERE id=$1',[ban]));
 await q('UPDATE "Disqualification" SET reason=\'Synthetic metadata only\' WHERE id=$1',[ban]);
 const otherBan=(await insertSanction(db,'different-athlete','FORMAT')).rows[0].id;
 await rejectHold(q('UPDATE "Disqualification" SET "participantId"=\'revoke-athlete\' WHERE id=$1',[otherBan]));
 assert.equal(await activeCount('revoke-athlete'),1);await rejectHold(q('TRUNCATE "Disqualification"'));
 console.log('PASS closed published old and new sanction edge held, metadata-only permitted, active TRUNCATE refused');
 await classification('draft-rr','kz-title');await entry('draft-rr','rr-athlete');
 await rrCase('rr-athlete','FORMAT',null,null,()=>publish(db,'draft-rr'));
 console.log('PASS stale RepeatableRead before title publication fails 40001');
 await classification('draft-rc','kz-title');await entry('draft-rc','rc-athlete');
 await other.query('BEGIN');await publish(other,'draft-rc');
 const pid=stale.processID;
 const pending=insertSanction(stale,'rc-athlete','FORMAT').then(value=>({value,error:null}),error=>({value:null,error}));
 try{
  let blocked=false;
  for(let i=0;i<60;i++){const [{blocked:b}]=(await q('SELECT cardinality(pg_blocking_pids($1))>0 AS blocked',[pid])).rows;if(b){blocked=true;break;}await new Promise(r=>setTimeout(r,25));}
  assert.equal(blocked,true,'expected real epoch lock wait');
  await other.query('COMMIT');
 }finally{await other.query('ROLLBACK');}
 const outcome=await pending;assert.equal(outcome.value,null);assert.equal(outcome.error?.code,'23514');assert.match(outcome.error.message,/NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED/);
 assert.equal(await activeCount('rc-athlete'),0);
 console.log('PASS read committed statement started before publication waits epoch then reads fresh title');
 await classification('published-empty','kz-title',true);
 await rrCase('entry-athlete','SEASON',null,'kz-title',()=>entry('published-empty','entry-athlete'));
 await classification('published-alias','kz-title',true);await entry('published-alias','alias-source');
 await rrCase('alias-target','FORMAT',null,null,()=>q('INSERT INTO "ParticipantMergeRedirect"("sourceId","targetId","mergedByUserId",recovery) VALUES($1,$2,$3,\'{}\'::jsonb)',['alias-source','alias-target',actor]));
 await rejectHold(insertSanction(db,'alias-source','FORMAT'));
 console.log('PASS stale reverse entry and canonical alias lineage, source + target both held');
 await classification('published-move','kz-title',true);await entry('published-move','move-athlete');
 await rrCase('move-athlete','STAGE','move-stage',null,()=>q('UPDATE "Stage" SET "seasonId"=\'kz-title\' WHERE id=\'move-stage\''));
 await classification('published-season-move','legacy-move',true);await entry('published-season-move','season-move-athlete');
 await rrCase('season-move-athlete','SEASON',null,'legacy-move',()=>q('UPDATE "Season" SET "seriesCode"=\'KZ\' WHERE id=\'legacy-move\''));
 await classification('published-int','int-title',true);await entry('published-int','int-athlete');await rejectHold(insertSanction(db,'int-athlete','FORMAT'));
 console.log('PASS stage/season scope relocation freshness, international title history');
 // Reverse ordering: no new non-RU published title membership with any
 // existing applicable active sanction; drafts remain editable and no actual
 // ranking/correction policy inferred.
 await rejectHold(publish(db,'draft-only'));
 await insertSanction(db,'reverse-entry','SEASON',null,'kz-title');
 await rejectHold(entry('published-empty','reverse-entry',2));
 await classification('reverse-alias','kz-title',true);await entry('reverse-alias','reverse-alias-target');
 await insertSanction(db,'reverse-alias-source','FORMAT');
 await rejectHold(q('INSERT INTO "ParticipantMergeRedirect"("sourceId","targetId","mergedByUserId",recovery) VALUES($1,$2,$3,\'{}\'::jsonb)',['reverse-alias-source','reverse-alias-target',actor]));
 await classification('reverse-stage-title','kz-title',true);await entry('reverse-stage-title','reverse-stage');
 await insertSanction(db,'reverse-stage','STAGE','reverse-move-stage');
 await rejectHold(q('UPDATE "Stage" SET "seasonId"=\'kz-title\' WHERE id=\'reverse-move-stage\''));
 await classification('reverse-season-title','reverse-legacy-move',true);await entry('reverse-season-title','reverse-season');
 await insertSanction(db,'reverse-season','SEASON',null,'reverse-legacy-move');
 await rejectHold(q('UPDATE "Season" SET "seriesCode"=\'KZ\' WHERE id=\'reverse-legacy-move\''));
 await insertSanction(db,'reverse-ru','FORMAT');const beforeReverseRU=await epoch();
 await classification('reverse-ru-title','ru-title',true);await entry('reverse-ru-title','reverse-ru');assert.equal(await epoch(),beforeReverseRU);
 console.log('PASS reverse guard title publication, member, opposite alias, stage and season relocation; RU raw behavior unchanged');
 await classification('reverse-rr-title','kz-title');await entry('reverse-rr-title','reverse-rr');
 await stale.query('BEGIN ISOLATION LEVEL REPEATABLE READ');await stale.query('SELECT count(*) FROM "Disqualification"');
 try{await insertSanction(db,'reverse-rr','FORMAT');await assert.rejects(publish(stale,'reverse-rr-title'),e=>e.code==='40001');}finally{await stale.query('ROLLBACK');}
 await rejectHold(publish(db,'reverse-rr-title'));
 await classification('reverse-rc-title','kz-title');await entry('reverse-rc-title','reverse-rc');
 await other.query('BEGIN');await insertSanction(other,'reverse-rc','FORMAT');
 const pendingReverse=publish(stale,'reverse-rc-title').then(value=>({value,error:null}),error=>({value:null,error}));
 try{
  let blocked=false;
  for(let i=0;i<60;i++){const [{blocked:b}]=(await q('SELECT cardinality(pg_blocking_pids($1))>0 AS blocked',[stale.processID])).rows;if(b){blocked=true;break;}await new Promise(r=>setTimeout(r,25));}
  assert.equal(blocked,true,'expected real reverse epoch wait');await other.query('COMMIT');
 }finally{await other.query('ROLLBACK');}
 const reverseOutcome=await pendingReverse;assert.equal(reverseOutcome.value,null);assert.equal(reverseOutcome.error?.code,'23514');
 assert.equal((await q('SELECT "publishedAt" FROM "SeasonClassification" WHERE id=\'reverse-rc-title\'')).rows[0].publishedAt,null);
 console.log('PASS reverse stale RR and blocked RC publication observe committed sanction');
 // Draft/RU member edits deliberately don't touch the epoch. The actual
 // reverse publication / scope change must still reject an old snapshot.
 await insertSanction(db,'stale-draft-athlete','FORMAT');
 await classification('stale-draft-title','kz-title');
 await stale.query('BEGIN ISOLATION LEVEL REPEATABLE READ');await stale.query('SELECT count(*) FROM "SeasonClassificationEntry"');
 try{const before=await epoch();await entry('stale-draft-title','stale-draft-athlete');assert.equal(await epoch(),before);await rejectHold(publish(stale,'stale-draft-title'));}finally{await stale.query('ROLLBACK');}
 await rejectHold(publish(db,'stale-draft-title'));
 await insertSanction(db,'stale-ru-athlete','FORMAT');
 await classification('stale-ru-title','stale-ru-move',true);
 await stale.query('BEGIN ISOLATION LEVEL REPEATABLE READ');await stale.query('SELECT count(*) FROM "SeasonClassificationEntry"');
 try{const before=await epoch();await entry('stale-ru-title','stale-ru-athlete');assert.equal(await epoch(),before);await rejectHold(stale.query('UPDATE "Season" SET "seriesCode"=\'KZ\' WHERE id=\'stale-ru-move\''));}finally{await stale.query('ROLLBACK');}
 await rejectHold(q('UPDATE "Season" SET "seriesCode"=\'KZ\' WHERE id=\'stale-ru-move\''));
 console.log('PASS explicit non-RC reverse HOLD for stale un-epoched draft membership and RU scope crossing');

 await classification('chain-title','kz-title',true);await entry('chain-title','chain-source');
 await q('INSERT INTO "ParticipantMergeRedirect"("sourceId","targetId","mergedByUserId",recovery) VALUES($1,$2,$3,\'{}\'::jsonb),($2,$4,$3,\'{}\'::jsonb)',['chain-source','chain-mid',actor,'chain-target']);
 await rejectHold(insertSanction(db,'chain-target','FORMAT'));
 await classification('opposite-title','kz-title',true);await entry('opposite-title','opposite-target');
 await q('INSERT INTO "ParticipantMergeRedirect"("sourceId","targetId","mergedByUserId",recovery) VALUES($1,$2,$3,\'{}\'::jsonb)',['opposite-source','opposite-target',actor]);
 await rejectHold(insertSanction(db,'opposite-source','FORMAT'));
 console.log('PASS opposite and malformed multi-hop alias history conservatively holds, no identity inferred');
 // Sibling data-modifying CTEs share a statement snapshot. Neither order may
 // publish a conflicting title by hiding the concurrent membership change.
 await insertSanction(db,'cte-athlete','FORMAT');
 await classification('cte-title-first','kz-title');await classification('cte-member-first','kz-title');
 await rejectHold(q('WITH published AS (UPDATE "SeasonClassification" SET "publishedAt"=CURRENT_TIMESTAMP,"closedAt"=CURRENT_TIMESTAMP WHERE id=\'cte-title-first\' RETURNING id) INSERT INTO "SeasonClassificationEntry"("classificationId","participantId",place) SELECT id,\'cte-athlete\',1 FROM published'));
 await rejectHold(q('WITH member AS (INSERT INTO "SeasonClassificationEntry"("classificationId","participantId",place) VALUES(\'cte-member-first\',\'cte-athlete\',1) RETURNING "classificationId") UPDATE "SeasonClassification" SET "publishedAt"=CURRENT_TIMESTAMP,"closedAt"=CURRENT_TIMESTAMP WHERE id IN(SELECT "classificationId" FROM member)'));
 await classification('cte-sanction-title','kz-title');await entry('cte-sanction-title','cte-sanction-athlete');
 await rejectHold(q('WITH sanctioned AS (INSERT INTO "Disqualification"(id,"participantId",scope,reason,"issuedByUserId","updatedAt") VALUES($1,\'cte-sanction-athlete\',\'FORMAT\',\'Synthetic CTE\',$2,CURRENT_TIMESTAMP) RETURNING id) UPDATE "SeasonClassification" SET "publishedAt"=CURRENT_TIMESTAMP,"closedAt"=CURRENT_TIMESTAMP WHERE id=\'cte-sanction-title\' AND EXISTS(SELECT 1 FROM sanctioned)',[randomUUID(),actor]));
 assert.equal((await q('SELECT count(*) n FROM "SeasonClassification" WHERE id IN(\'cte-title-first\',\'cte-member-first\',\'cte-sanction-title\') AND "publishedAt" IS NOT NULL')).rows[0].n,'0');
 assert.equal(await activeCount('cte-sanction-athlete'),0);
 console.log('PASS same-statement publication and membership/active sanction CTE orders fail atomically');

 console.log('PASS national title retention native complete',source.length);
 }
}finally{await Promise.allSettled([db.end(),stale.end(),other.end()]);}
