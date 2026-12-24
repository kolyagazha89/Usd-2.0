// Laboratory-only. Use an EMPTY locally created PostgreSQL 18 database migrated
// from this checkout. Nothing is committed; this is not a production migration,
// a normal API writer or a safe way to roll back a live deployment.
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
import {verifyPendingEquipmentBaseline,preparePendingEquipmentReturn,verifyPendingEquipmentReturn} from '../../deploy/venue-lan/pending-equipment-interchange.mjs';
import {inspectPendingVenueStageImport} from '../../deploy/venue-lan/import-stage.mjs';
import {FULL_RETURN_COVERAGE_TABLES,signVenueReturnSnapshot,encryptVenueReturn} from '../../deploy/venue-lan/venue-return-package.mjs';

const dburl=new URL(process.env.USD_REHEARSAL_DB_URL);
if(dburl.protocol!=='postgresql:'||dburl.hostname!=='127.0.0.1'||!dburl.port||dburl.username!=='usd_venue_root'
 ||dburl.pathname!=='/usd_venue_rehearsal'||dburl.hash||dburl.search)throw Error('Requires dedicated loopback rehearsal DB');
const db=new pg.Client({host:'127.0.0.1',port:Number(dburl.port),database:'usd_venue_rehearsal',
 user:'usd_venue_root',password:decodeURIComponent(dburl.password),connectionTimeoutMillis:5000,statement_timeout:5000});
const query=(text,values)=>db.query(text,values);
const scalar=async(text,values)=>(await query(text,values)).rows[0].n;
const key=()=>{const {publicKey,privateKey}=generateKeyPairSync('ed25519');return {pub:publicKey.export({format:'pem',type:'spki'}),
 priv:privateKey.export({format:'pem',type:'pkcs8'}),fingerprint:createHash('sha256').update(publicKey.export({format:'der',type:'spki'})).digest('hex')}};
const center=key(),venue=key(),stageId=randomUUID(),seasonId=randomUUID(),participantId=randomUUID(),carId=randomUUID(),regId=randomUUID();
const otherCarId=randomUUID(),configId=randomUUID(),versionA=randomUUID(),versionB=randomUUID(),now=new Date(),date=now.toISOString();
const mark={configurationPending:true,entryEquipmentNotProvided:true};
const selectActual='SELECT to_jsonb(r) AS row FROM "Registration" r WHERE id=$1';
const read=async()=> (await query(selectActual,[regId])).rows[0].row;
const count=async(table)=> Number(await scalar('SELECT count(*) AS n FROM "'+table+'"'));
const state=async()=>[await count('Registration'),await count('CarConfiguration'),await count('CarConfigurationVersion')];
const rejected=async(code,fn)=>{await query('SAVEPOINT expected_rejection');await assert.rejects(fn,{code});
 await query('ROLLBACK TO SAVEPOINT expected_rejection');await query('RELEASE SAVEPOINT expected_rejection')};
await db.connect();
try{
 const info=(await query("SELECT current_database() AS name, current_setting('server_version_num') AS pg, current_setting('usd.rehearsal',true) AS purpose")).rows[0];
 assert.equal(info.name,'usd_venue_rehearsal');assert.equal(Math.floor(Number(info.pg)/10000),18);assert.equal(info.purpose,'registration_823');
 for(const table of ['Participant','Car','Stage','Registration','CarConfiguration','CarConfigurationVersion'])assert.equal(await count(table),0);
 await query('BEGIN');await query("SET LOCAL lock_timeout='2s'");
 await query('INSERT INTO "Participant" (id,"firstName","lastName","updatedAt") VALUES ($1,\'Тест\',\'Лаборатория\',now())',[participantId]);
 await query('INSERT INTO "Season" (id,name,year,"updatedAt") VALUES ($1,\'Rehearsal\',2099,now())',[seasonId]);
 await query('INSERT INTO "Stage" (id,"seasonId","stageNumber",name,date,"updatedAt",status) VALUES ($1,$2,1,\'Offline rehearsal\',now(),now(),\'PUBLISHED\')',[stageId,seasonId]);
 for(const [id,plate] of [[carId,'FIXTURE-1'],[otherCarId,'FIXTURE-2']])await query('INSERT INTO "Car" (id,"participantId",brand,model,"registrationNumber","updatedAt") VALUES($1,$2,\'Fixture\',\'Test\',$3,now())',[id,participantId,plate]);
 await query('INSERT INTO "CarConfiguration" (id,"carId",name,"currentVersion","updatedAt") VALUES($1,$2,\'Оборудование\',2,now())',[configId,carId]);
 for(const [v,n] of [[versionA,1],[versionB,2]])await query('INSERT INTO "CarConfigurationVersion" (id,version,"configurationId") VALUES ($1,$2,$3)',[v,n,configId]);
 const insert=(id,car,version,snap,source,num)=>query('INSERT INTO "Registration" (id,"stageId","participantId","carId","configurationVersionId","configurationSnapshot","participantNumber",source) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[id,stageId,participantId,car,version,snap,num,source]);
 // The shipping schema and old API cannot store a null registration. Prove
 // the boundary before modeling a future expansion inside this transaction.
 await rejected('23502',()=>insert(regId,carId,null,mark,'ON_SITE',1));
 await query('ALTER TABLE "Registration" ALTER COLUMN "configurationVersionId" DROP NOT NULL');
 await query(`ALTER TABLE "Registration" ADD CONSTRAINT usd_rehearsal_pending_only CHECK (
  "configurationVersionId" IS NOT NULL OR (source='ON_SITE' AND "configurationSnapshot" @> '{"configurationPending":true,"entryEquipmentNotProvided":true}'::jsonb))`);
 await rejected('23514',()=>insert(regId,carId,null,mark,'PRE_REGISTRATION',1));
 await rejected('23514',()=>insert(regId,carId,null,{},'ON_SITE',1));
 await rejected('23503',()=>insert(regId,carId,randomUUID(),{},'ON_SITE',1));
 await insert(regId,carId,null,mark,'ON_SITE',1);
 await rejected('23505',()=>insert(randomUUID(),carId,null,mark,'ON_SITE',2));
 await rejected('23505',()=>insert(randomUUID(),otherCarId,null,mark,'ON_SITE',1));
 const cfg={id:configId,carId,name:'Оборудование',isActive:true,currentVersion:2,createdAt:date,updatedAt:date,
  versions:[versionA,versionB].map((id,i)=>({id,configurationId:configId,version:i+1,vibrationIsolation:null,additionalDescription:null,createdAt:date,amplifiers:[],audioComponents:[],headUnits:[],batteries:[],generators:[]}))};
 const baseRow=await read(),stageStatus=await scalar('SELECT status AS n FROM "Stage" WHERE id=$1',[stageId]);
 assert.equal(stageStatus,'PUBLISHED');
 const snap={format:2,purpose:'USD_VENUE_STAGE_READONLY',stageId,generatedAt:date,expiresAt:new Date(+now+3600000).toISOString(),
  stage:{id:stageId,seasonId,stageNumber:1,name:'Offline rehearsal',date,status:stageStatus,season:{id:seasonId,year:2099,name:'Rehearsal'},stageClasses:[]},registrations:[{id:regId,stageId,participantId,carId,configurationVersionId:null,
   configurationSnapshot:baseRow.configurationSnapshot,participantNumber:baseRow.participantNumber,source:baseRow.source,status:baseRow.status,
   registeredAt:baseRow.registeredAt,participant:{id:participantId,firstName:'Тест',lastName:'Лаборатория'},car:{id:carId,participantId,brand:'Fixture',model:'Test',registrationNumber:'FIXTURE-1'},numbers:[],classes:[],results:[]}],configurations:[cfg]};
 const bytes=Buffer.from(JSON.stringify(snap)),sha=createHash('sha256').update(bytes).digest('hex');
 const signed={snapshot:snap,integrity:{algorithm:'Ed25519',sha256:sha,publicKeyFingerprint:center.fingerprint,signature:sign(null,bytes,center.priv).toString('base64url')}};
 const base=verifyPendingEquipmentBaseline(signed,center.pub,{stageId,baselineSha256:sha,now:+now});
 // Synthetic installer environment has no network connection; the imported
 // plan is inspected only and cannot reach current or candidate DB writers.
 const compatibility=await inspectPendingVenueStageImport(signed,center.pub,{
  USD_VENUE_LAN_MODE:'true',VENUE_STAGE_ID:stageId,VENUE_SIGNING_KEY_FINGERPRINT:center.fingerprint,
  DATABASE_URL:'postgresql://usd_venue:fixture@db:5432/usd_venue',VENUE_DB_NAME:'usd_venue',
  VENUE_DB_USER:'usd_venue',VENUE_DB_PASSWORD:'fixture',
 },sha,+now);
 assert.equal(compatibility.applicable,false);assert.equal(compatibility.awaitingDocumentation,1);
 assert.deepEqual(await state(),[1,1,2]);
 // Real loopback PostgreSQL row images; the order, before/after fields,
 // participant, car, FK and uniqueness constraints are not simulated by stubs.
 const changes=[];
 async function change(status,num,version,snapshot){
  const before=await read();
  await query('UPDATE "Registration" SET status=$2,"participantNumber"=$3,"configurationVersionId"=$4,"configurationSnapshot"=$5 WHERE id=$1',[regId,status,num,version,snapshot]);
  const after=await read(),seq=changes.length+1,prev=changes.at(-1)?.hash??'0'.repeat(64);
  const payload={sequence:seq,stageId,table:'Registration',recordId:regId,operation:'UPDATE',before,after,recordedAt:date};
  const h=await scalar("SELECT encode(sha256(convert_to($1 || ($2::jsonb)::text,'UTF8')),'hex') AS n",[prev,payload]);
  changes.push({sequence:seq,previousHash:prev,hash:h,payload});
 }
 const selected={configurationPending:false};
 await change('CANCELLED',-1,null,mark);await change('ACTIVE',2,versionA,selected);
 await change('CANCELLED',-1,versionA,selected);await change('ACTIVE',3,versionB,selected);
 await change('CANCELLED',-1,versionB,selected);await change('ACTIVE',4,null,mark);
 const returned=preparePendingEquipmentReturn(base,{stageId,baselineSha256:sha,events:changes,generatedAt:date,journalCoverage:{fromSequence:0,tables:FULL_RETURN_COVERAGE_TABLES}});
 const phrase='Local-Rehearsal-'+randomUUID()+'!aA1',envelope=encryptVenueReturn(signVenueReturnSnapshot(returned,venue.priv),phrase);
 for(let i=0;i<2;i++)assert.equal(verifyPendingEquipmentReturn(base,envelope,phrase,venue.pub,{stageId,trustedFingerprint:venue.fingerprint,now:+now}).eventCount,6);
 assert.deepEqual(await state(),[1,1,2]);assert.equal((await read()).configurationVersionId,null);
 await query('ROLLBACK');assert.deepEqual(await state(),[0,0,0]);assert.equal(await scalar(`SELECT is_nullable AS n FROM information_schema.columns WHERE table_schema='public' AND table_name='Registration' AND column_name='configurationVersionId'`),'NO');
 console.log('PASS PG18: shipping NOT NULL, candidate constraints + FK/unique rejection, v2 installer read-only plan, 6 retained-ID transitions, two signed inspections, 0 fabricated equipment, baseline schema and rows restored. No central journal apply.');
}finally{try{await query('ROLLBACK')}finally{await db.end()}}
