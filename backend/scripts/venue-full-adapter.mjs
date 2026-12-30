import {assertTrustedVenueStage,withVenueStageSessionLock,assertVenueV1ReplayAllowed,assertVenueV1CarOwnerChangeAllowed} from './venue-sync/venue-fee-stage-guard.mjs';
import {RETURN_COLUMNS} from '../../deploy/venue-lan/full-return-apply.mjs';
const TABLES=new Set(Object.keys(RETURN_COLUMNS));
const LINK_SQL=`(substr(md5("amplifierId"::text || '/' || "componentId"::text),1,12)||'5'||substr(md5("amplifierId"::text || '/' || "componentId"::text),14,3)||'8'||substr(md5("amplifierId"::text || '/' || "componentId"::text),18))::uuid`;
const ident=table=>{
 if(!TABLES.has(table))throw Error('VENUE DB: table is not allowlisted');
 return '"'+table+'"';
};

/**
 * Minimal audited SQL boundary: signed rows are typed by the real PostgreSQL
 * composite type. Never concatenate user-supplied names or column lists.
 * The database's UNIQUE/FK/CHECK constraints remain authoritative.
 */
export function postgresFullVenueAdapter(client,expectedStageId,environment=process.env,identityMode='shared'){
 assertTrustedVenueStage(expectedStageId,expectedStageId,environment);
 const schemaCache=new Map();
 async function assertSchema(table,row){
  const permitted=RETURN_COLUMNS[table];
  if(!permitted||Object.keys(row).some(c=>!permitted.includes(c)))
   throw Error('VENUE DB: unexpected table column');
  if(!schemaCache.has(table)){
   const {rows}=await client.query(
    'SELECT column_name FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2',
    ['public',table]);
   const actual=new Set(rows.map(r=>r.column_name));
   if((table!=='CarAmplifierComponent'&&!actual.has('id'))
    ||permitted.some(c=>c!=='id'&&!actual.has(c)))
    throw Object.assign(Error('VENUE DB: schema incompatible with signed import: '+table),
     {code:'RETURN_SCHEMA_MISMATCH'});
   schemaCache.set(table,actual);
  }
 }
 return {
  async transaction(cb,{readOnly=false}={}){
   return withVenueStageSessionLock(client,expectedStageId,async()=>{
   await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
   try{
    await client.query("SET LOCAL statement_timeout = '55000ms'");
    await client.query("SET LOCAL lock_timeout = '12000ms'");
    let cachedParticipantFios=null;
    let cachedCarPlates=null;
    const recordPairClasses=new Set();
    async function detachRecord(resultId){
      const {rows:[source]}=await client.query(
       `SELECT rc."classId",r."stageId",st."seasonId" FROM "Result" res JOIN "Registration" r ON r.id=res."registrationId" JOIN "RegistrationClass" rc ON rc.id=res."registrationClassId" AND rc."registrationId"=r.id JOIN "RegistrationNumber" n ON n.id=rc."numberId" AND n."registrationId"=r.id AND n."stageId"=r."stageId" JOIN "Stage" st ON st.id=r."stageId" JOIN "Season" s ON s.id=st."seasonId" WHERE res.id=$1 AND (s."seriesCode" IS NULL OR s."seriesCode"='RU')`,[resultId]);
      if(!source||!recordPairClasses.has(source.classId))throw Error('VENUE DB: unproven record pair');
      const {rows:conflict}=await client.query(
       `SELECT id FROM "Record" WHERE "resultId"=$1 AND (("seriesCode" IS NOT NULL AND "seriesCode"<>'RU') OR "classId"<>$2 OR ("stageId" IS NOT NULL AND "stageId"<>$3) OR ("seasonId" IS NOT NULL AND "seasonId"<>$4))`,[resultId,source.classId,source.stageId,source.seasonId]);
      if(conflict.length)throw Error('VENUE DB: contradictory record provenance');
      await client.query(`UPDATE "Record" SET "seriesCode"='RU',"resultId"=NULL,"isCurrent"=false,"isManualOverride"=false WHERE "resultId"=$1`,[resultId]);
    }
    const tx={
     async stage(stageId){
      assertTrustedVenueStage(expectedStageId,stageId,environment);
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[stageId]);
      const stageSql=`SELECT st.id,st.status,st."isDeleted",st."resultsPublishedAt" FROM "Stage" st JOIN "Season" s ON s.id=st."seasonId" WHERE st.id=$1 AND (s."seriesCode" IS NULL OR s."seriesCode"='RU')`;
      const {rows:[before]}=await client.query(stageSql,[stageId]);
      if(!before)return null;
      await assertVenueV1ReplayAllowed(client,stageId,environment);
      const classSql='SELECT "classId" FROM "StageClass" WHERE "stageId"=$1 UNION SELECT rc."classId" FROM "RegistrationClass" rc JOIN "Registration" r ON r.id=rc."registrationId" WHERE r."stageId"=$1 ORDER BY "classId"';
      const {rows:classes}=await client.query(classSql,[stageId]);
      // Take record pairs before any Stage FOR UPDATE or Result row lock.
      // A record writer takes its pair before the Stage FK's KEY SHARE;
      // reversing that order here can deadlock with a record creation.
      for(const item of classes){
       await client.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))',['usd-record:RU',item.classId]);
       recordPairClasses.add(item.classId);
      }
      const {rows:[current]}=await client.query(stageSql+' FOR UPDATE OF st',[stageId]);
      if(!current)return null;
      const {rows:checkedClasses}=await client.query(classSql,[stageId]);
      if(JSON.stringify(checkedClasses)!==JSON.stringify(classes))throw Error('VENUE DB: stage classes changed during record locking');
      return current;
     },
     async linkedIds(stageId){
      const {rows}=await client.query(
       'SELECT r.id AS reg,r."participantId" AS participant,r."carId" AS car,r."configurationVersionId" AS version,v."configurationId" AS config FROM "Registration" r LEFT JOIN "CarConfigurationVersion" v ON v.id=r."configurationVersionId" WHERE r."stageId"=$1',
       [stageId]);
      const {rows:allCars}=await client.query(
       'SELECT c.id AS car,cf.id AS config,v.id AS version FROM "Car" c JOIN "Registration" r ON r."carId"=c.id AND r."stageId"=$1 LEFT JOIN "CarConfiguration" cf ON cf."carId"=c.id LEFT JOIN "CarConfigurationVersion" v ON v."configurationId"=cf.id',[stageId]);
      const {rows:classes}=await client.query(
       'SELECT rc.id FROM "RegistrationClass" rc JOIN "Registration" r ON r.id=rc."registrationId" WHERE r."stageId"=$1',[stageId]);
      const set=(arr,key)=>new Set(arr.map(o=>o[key]).filter(Boolean));
      const {rows:amps}=await client.query(
       'SELECT a.id FROM "CarAmplifier" a JOIN "CarConfigurationVersion" v ON v.id=a."versionId" JOIN "CarConfiguration" cf ON cf.id=v."configurationId" JOIN "Registration" r ON r."carId"=cf."carId" WHERE r."stageId"=$1',[stageId]);
      const {rows:components}=await client.query(
       'SELECT a.id FROM "CarAudioComponent" a JOIN "CarConfigurationVersion" v ON v.id=a."versionId" JOIN "CarConfiguration" cf ON cf.id=v."configurationId" JOIN "Registration" r ON r."carId"=cf."carId" WHERE r."stageId"=$1',[stageId]);
      return {amplifiers:set(amps,'id'),components:set(components,'id'),
       registrations:set(rows,'reg'),participants:set(rows,'participant'),
       cars:set(rows,'car'),configurations:new Set([...set(rows,'config'),...set(allCars,'config')]),
       versions:new Set([...set(rows,'version'),...set(allCars,'version')]),
       classes:set(classes,'id')};
     },
     async listReceipts(stageId){
      const {rows}=await client.query(
       "SELECT action,\"entityId\",metadata->>'venueRegistrationId' AS \"venueRegistrationId\",metadata->>'eventHash' AS \"eventHash\",(metadata->>'sequence')::bigint AS sequence,metadata->>'baselineSha256' AS \"baselineSha256\",metadata->>'journalEndHash' AS \"journalEndHash\",metadata->>'resolutionHash' AS \"resolutionHash\" FROM \"AuditLog\" WHERE action='VENUE_FULL_EVENT_IMPORTED' AND metadata->>'stageId'=$1",[stageId]);
      return rows.map(r=>({...r,sequence:Number(r.sequence)}));
     },
     async completedReturnsBefore(stageId,issuedAt){
      const {rows}=await client.query('SELECT "baselineSha256","lastJournalHash" FROM "VenueSyncAuthorization" WHERE "stageId"=$1 AND "acceptedAt" < $2 AND "lastJournalHash" IS NOT NULL',[stageId,issuedAt]);
      return rows;
     },
     async findRegistrationForCar(stageId,carId){
      const {rows}=await client.query(`SELECT to_jsonb(r) AS row,c."participantId" AS "carOwner",
       (EXISTS(SELECT 1 FROM "RegistrationNumber" n WHERE n."registrationId"=r.id)
        OR EXISTS(SELECT 1 FROM "RegistrationClass" rc WHERE rc."registrationId"=r.id)
        OR EXISTS(SELECT 1 FROM "Inspection" i WHERE i."registrationId"=r.id)
        OR EXISTS(SELECT 1 FROM "Result" res WHERE res."registrationId"=r.id)) AS "hasCompetitionData"
       FROM "Registration" r JOIN "Car" c ON c.id=r."carId"
       WHERE r."stageId"=$1 AND r."carId"=$2 FOR UPDATE OF r,c`,[stageId,carId]);
      return rows[0]??null;
     },
     async getRow(table,id){
      if(table==='CarAmplifierComponent'){
       const {rows}=await client.query(
        `SELECT to_jsonb(t)||jsonb_build_object('id',$1::uuid) AS data FROM "CarAmplifierComponent" t WHERE `+LINK_SQL+'=$1::uuid',[id]);
       return rows[0]?.data??null;
      }
      const {rows}=await client.query(
       'SELECT to_jsonb(t) AS data FROM '+ident(table)+' t WHERE id=$1 FOR UPDATE',[id]);
      return rows[0]?.data??null;
     },
     async canonical(table,row){
      await assertSchema(table,row);
      const {rows}=await client.query(
       'SELECT to_jsonb(t)'+(table==='CarAmplifierComponent'?`||jsonb_build_object('id',$2::uuid)`:'')+
       ' AS data FROM jsonb_populate_record(NULL::'+ident(table)+', $1::jsonb) t',
       table==='CarAmplifierComponent'?[JSON.stringify(row),row.id]:[JSON.stringify(row)]);
      return rows[0].data;
     },

     async findStageSlot(table,row,stageId){
      // Only these four unique per-stage competition slots can supersede
      // provisional online rows. Never search identity/equipment by name.
      const sql={
       Result:'SELECT to_jsonb(t) AS data FROM "Result" t JOIN "Registration" r ON r.id=t."registrationId" WHERE r."stageId"=$3 AND t."registrationId"=$2 AND t."registrationClassId"=$1 FOR UPDATE OF t',
       Inspection:'SELECT to_jsonb(t) AS data FROM "Inspection" t JOIN "Registration" r ON r.id=t."registrationId" WHERE r."stageId"=$2 AND t."registrationId"=$1 FOR UPDATE OF t',
       ParticipantStageInspection:'SELECT to_jsonb(t) AS data FROM "ParticipantStageInspection" t WHERE t."stageId"=$2 AND t."participantId"=$1 FOR UPDATE OF t',
       RegistrationClassInspection:'SELECT to_jsonb(t) AS data FROM "RegistrationClassInspection" t JOIN "RegistrationClass" rc ON rc.id=t."registrationClassId" JOIN "Registration" r ON r.id=rc."registrationId" WHERE r."stageId"=$2 AND t."registrationClassId"=$1 FOR UPDATE OF t',
      };
      if(!Object.hasOwn(sql,table))throw Error('VENUE DB: unsafe stage-slot lookup');
      const args=table==='Result'?[row.registrationClassId,row.registrationId,stageId]:
       table==='Inspection'?[row.registrationId,stageId]:
       table==='ParticipantStageInspection'?[row.participantId,stageId]:
       [row.registrationClassId,stageId];
      const {rows}=await client.query(sql[table],args);
      return rows[0]?.data??null;
     },
     async removeStageSlot(table,displaced,stageId){
      // Re-check ownership under the same SERIALIZABLE transaction before
      // deleting a different-UUID provisional stage record.
      const row=await this.findStageSlot(table,displaced,stageId);
      if(!row||row.id!==displaced.id)throw Error('VENUE DB: stage slot changed before replacement');
      if(table==='Result'){
       // A previously computed central record must not keep pointing at an
       // obsolete measurement. Final ranking/record rebuild follows import.
       await detachRecord(displaced.id);
      }
      const allowed=new Set(['Result','Inspection','ParticipantStageInspection','RegistrationClassInspection']);
      if(!allowed.has(table))throw Error('VENUE DB: unsafe stage-slot replacement');
      const {rowCount}=await client.query('DELETE FROM '+ident(table)+' WHERE id=$1',[displaced.id]);
      if(rowCount!==1)throw Error('VENUE DB: displaced stage row disappeared');
     },
     async auditOverride(item){
      const {stageId,eventHash,operator,table,recordId,reason,before,after}=item;
      if(!/^[a-f0-9]{64}$/.test(eventHash??'')||!TABLES.has(table)
       ||!['OFFLINE_STAGE_PREVAILS','OFFLINE_STAGE_SLOT_REPLACED','OFFLINE_CANCELLED_REGISTRATION_REOPENED'].includes(reason))
       throw Error('VENUE DB: invalid stage override audit');
      // Store before and after in protected AuditLog as evidence. This does
      // not grant an ADMIN the ability to overwrite participant identity.
      await client.query(
       'INSERT INTO "AuditLog" (id,action,entity,"entityId",metadata,"createdAt") VALUES (gen_random_uuid(),$1,$2,$3,$4::jsonb,now())',
       ['VENUE_OFFLINE_STAGE_OVERRIDE',table,recordId,
        JSON.stringify({stageId,eventHash,operator,table,recordId,reason,before,after})]);
     },
     async stageClassAllowed(stageId,classId){
      const {rows}=await client.query(
       'SELECT 1 FROM "StageClass" sc JOIN "Class" c ON c.id=sc."classId" WHERE sc."stageId"=$1 AND sc."classId"=$2 AND sc."isActive"=true AND c."isActive"=true LIMIT 1',
       [stageId,classId]);
      return rows.length>0;
     },
     async participantIdentityCandidates(person){
      // Read fresh central profiles inside the SERIALIZABLE return transaction.
      // Never use the stale offline signed roster for online duplicate decisions.
      if(typeof person?.firstName!=='string'||typeof person?.lastName!=='string')
       throw Error('VENUE DB: invalid person for duplicate review');
      if(!cachedParticipantFios){
       const result=await client.query(
        'SELECT p.id,p."firstName",p."lastName",p."middleName" FROM "Participant" p LEFT JOIN "ParticipantMergeRedirect" m ON m."sourceId"=p.id WHERE m."sourceId" IS NULL'
       );
       cachedParticipantFios=result.rows;
      }
      return cachedParticipantFios;
     },
     async carPlateCandidates(car){
      if(typeof car?.registrationNumber!=='string'||!car.registrationCountry)
       return [];
      if(!cachedCarPlates){
       const result=await client.query('SELECT id,"registrationCountry","registrationNumber","participantId" FROM "Car"');
       cachedCarPlates=result.rows;
      }
      return cachedCarPlates;
     },
     async participantEligible(participantId,stageId){
      const {rows}=await client.query(
       'SELECT 1 FROM "Disqualification" d JOIN "Stage" s ON s.id=$2 WHERE d."participantId"=$1 AND d.status=$3 AND (d.scope=$4 OR (d.scope=$5 AND d."seasonId"=s."seasonId") OR (d.scope=$6 AND d."stageId"=$2)) LIMIT 1',
       [participantId,stageId,'ACTIVE','FORMAT','SEASON','STAGE']);
      return rows.length===0;
     },
     async resultAdmission(result,stageId){
      const {rows}=await client.query(
       'SELECT 1 FROM "Registration" r JOIN "RegistrationClass" rc ON rc."registrationId"=r.id AND rc.id=$2 JOIN "Class" c ON c.id=rc."classId" LEFT JOIN "ParticipantStageInspection" ps ON ps."participantId"=r."participantId" AND ps."stageId"=r."stageId" LEFT JOIN "Inspection" i ON i."registrationId"=r.id LEFT JOIN "RegistrationClassInspection" ci ON ci."registrationClassId"=rc.id WHERE r.id=$1 AND r."stageId"=$3 AND r.status=$4 AND c.unit=$5 AND COALESCE(ci.status,ps.status,i.status)=$6 LIMIT 1',
       [result.registrationId,result.registrationClassId,stageId,'ACTIVE',result.unit,'PASSED']);
      return rows.length>0;
     },
     async numberOwner(stageId,number){
      const {rows}=await client.query(
       'SELECT id FROM "RegistrationNumber" WHERE "stageId"=$1 AND number=$2 FOR UPDATE',
       [stageId,number]);
      return rows[0]??null;
     },
     async write(table,operation,row,before){
      const name=ident(table);
      const kind=operation.kind,content=row??before;
      if(table==='Car'&&kind==='UPDATE')
       await assertVenueV1CarOwnerChangeAllowed(client,identityMode,row.id,before?.participantId,row.participantId,environment);
      await assertSchema(table,content);
      if(table==='CarAmplifierComponent'){
       const json=JSON.stringify(row??before);
       if(kind==='INSERT'){
        const {rowCount}=await client.query(
         'INSERT INTO "CarAmplifierComponent" SELECT * FROM jsonb_populate_record(NULL::"CarAmplifierComponent",$1::jsonb)',[json]);
        if(rowCount!==1)throw Error('Venue link insert refused');
       }else if(kind==='UPDATE'){
        const {rowCount}=await client.query(
         'UPDATE "CarAmplifierComponent" SET quantity=$1 WHERE "amplifierId"=$2 AND "componentId"=$3',
         [row.quantity,before.amplifierId,before.componentId]);
        if(rowCount!==1)throw Error('Venue link update refused');
       }else if(kind==='DELETE'){
        const {rowCount}=await client.query(
         'DELETE FROM "CarAmplifierComponent" WHERE "amplifierId"=$1 AND "componentId"=$2',
         [before.amplifierId,before.componentId]);
        if(rowCount!==1)throw Error('Venue link deletion refused');
       }else throw Error('Unrecognized link operation');
       return;
      }
      if(kind==='INSERT'){
       const {rowCount}=await client.query(
        'INSERT INTO '+name+' SELECT * FROM jsonb_populate_record(NULL::'+name+',$1::jsonb)',
        [JSON.stringify(row)]);
       if(rowCount!==1)throw Error('VENUE DB: expected one insert');
      }else if(kind==='UPDATE'){
       const fields=RETURN_COLUMNS[table].filter(c=>c!=='id');
       const quoted=fields.map(c=>'"'+c+'"').join(',');
       const {rowCount}=await client.query(
        'UPDATE '+name+' SET ('+quoted+')=(SELECT '+quoted+
        ' FROM jsonb_populate_record(NULL::'+name+',$1::jsonb)) WHERE id=$2',
        [JSON.stringify(row),row.id]);
       if(rowCount!==1)throw Error('VENUE DB: updated row disappeared');
      }else if(kind==='DELETE'){
       if(table==='Result')await detachRecord(before.id);
       const {rowCount}=await client.query('DELETE FROM '+name+' WHERE id=$1',[before.id]);
       if(rowCount!==1)throw Error('VENUE DB: deleted row disappeared');
      }else throw Error('VENUE DB: invalid operation');
     },
     async auditResolution(decision){
      const {stageId,journalEndHash,reviewId,approvedBy,table,sourceId,
       action,targetId,reason,resolutionHash}=decision;
      await client.query(
       'INSERT INTO "AuditLog" (id,"userId",action,entity,"entityId",metadata,"createdAt") VALUES (gen_random_uuid(),$1,$2,$3,$4,$5::jsonb,now())',
       [approvedBy,'VENUE_RETURN_IDENTITY_RESOLVED',table,sourceId,
        JSON.stringify({stageId,journalEndHash,reviewId,sourceId,action,targetId,reason,resolutionHash})]);
     },
     async receipt(event){
      const {stageId,eventHash,sequence,journalEndHash,
       baselineSha256,entity,entityId,operator,operation,action,resolutionHash,venueRegistrationId}=event;
      if(action!=='VENUE_FULL_EVENT_IMPORTED')throw Error('VENUE DB: unknown receipt');
      const metadata={stageId,eventHash,sequence,journalEndHash,baselineSha256,operator,operation,resolutionHash,venueRegistrationId};
      await client.query(
       'INSERT INTO "AuditLog" (id,action,entity,"entityId",metadata,"createdAt") VALUES (gen_random_uuid(),$1,$2,$3,$4::jsonb,now())',
       [action,entity,entityId,JSON.stringify(metadata)]);
     },
    };
    const report=await cb(tx);
    await client.query(readOnly?'ROLLBACK':'COMMIT');
    return report;
   }catch(error){
    try{await client.query('ROLLBACK')}catch{}
    throw error;
   }
   },environment,identityMode);
  },
 };
}
