import {setTimeout as delay} from 'node:timers/promises';

const invalid=()=>Object.assign(Error('VENUE DB: missing or mismatched trusted stage'),{code:'STAGE_UNAVAILABLE'});
export function assertTrustedVenueStage(expectedStageId,actualStageId=expectedStageId,environment=process.env){
 if(typeof expectedStageId!=='string'||!expectedStageId||expectedStageId.length>128||expectedStageId!==actualStageId)throw invalid();
 if(environment.USD_VENUE_LAN_MODE==='true')throw Error('Central return is forbidden on a venue LAN');
}

/** A SERIALIZABLE snapshot cannot begin while waiting on the fee writer's
 * advisory lock: it might otherwise miss a cycle committed during the wait.
 * Acquire the selected identity session mutex, then use the independently
 * trusted stage ID for the stage session lock, both BEFORE BEGIN. Existing xact/record locks stay intact.
 * A failed unlock closes the dedicated client rather than returning a lock
 * to a caller or retrying unsafely. */
export async function withVenueStageSessionLock(client,expectedStageId,operation,environment=process.env,identityMode='shared'){
 if(!['shared','exclusive'].includes(identityMode))throw invalid();
 assertTrustedVenueStage(expectedStageId,expectedStageId,environment);
 const deadline=Date.now()+12000;
 let identityLocked=false,stageLocked=false,closed=false;
 const close=async()=>{if(!closed){closed=true;try{await client.end()}catch{}}};
 async function acquire(sql,params=[]){
  for(;;){
   let result;
   // If the server may have acquired a lock before the connection failed,
   // the outcome is ambiguous: close the session rather than leak a lock.
   try{result=await client.query(sql,params);}catch(error){await close();throw error;}
   if(result.rows[0]?.locked===true)return;
   if(Date.now()>=deadline)throw Object.assign(Error('VENUE DB: stage/identity lock busy'),{code:'55P03'});
   await delay(50);
  }
 }
 try{
  // Exactly the namespace used by central registration/receipt shared xact
  // locks and the exclusive identity merge barrier. Select mode before any
  // lock; forbidden to upgrade in-flight. Ordinary returns use shared.
  await acquire(identityMode==='exclusive'
   ?"SELECT pg_try_advisory_lock(hashtext('usd-entry-fee-identity-v1'),1) AS locked"
   :"SELECT pg_try_advisory_lock_shared(hashtext('usd-entry-fee-identity-v1'),1) AS locked");identityLocked=true;
  await acquire('SELECT pg_try_advisory_lock(hashtext($1)) AS locked',[expectedStageId]);stageLocked=true;
  return await operation();
 }finally{
  let failed;
  if(stageLocked&&!closed){
   try{
    const {rows:[row]}=await client.query('SELECT pg_advisory_unlock(hashtext($1)) AS unlocked',[expectedStageId]);
    if(row?.unlocked!==true)throw Error('VENUE DB: session stage lock not released');
   }catch(error){failed=error;}
  }
  if(identityLocked&&!closed){
   try{
    const {rows:[row]}=await client.query(identityMode==='exclusive'
     ?"SELECT pg_advisory_unlock(hashtext('usd-entry-fee-identity-v1'),1) AS unlocked"
     :"SELECT pg_advisory_unlock_shared(hashtext('usd-entry-fee-identity-v1'),1) AS unlocked");
    if(row?.unlocked!==true)throw Error('VENUE DB: session identity lock not released');
   }catch(error){failed??=error;}
  }
  if(failed){await close();throw failed;}
 }
}

/** Central-only exact stage, always check even with fee feature gate off.
 * Already-issued signed v1 returns for no-fee stages may be reconciled.
 * A missing fee table is a deployment/schema mismatch, never a free pass.
 */
export async function assertVenueV1ReplayAllowed(client,stageId,environment=process.env){
 assertTrustedVenueStage(stageId,stageId,environment);
 const {rows:[row]}=await client.query(
  'SELECT EXISTS(SELECT 1 FROM "EntryFeeParticipationCycle" WHERE "stageId"=$1) AS blocked',[stageId]);
 if(row?.blocked!==false)throw Object.assign(Error('VENUE_V1_FEE_STAGE: сохранить локальный журнал, требуется финансовая сверка'),{code:'VENUE_V1_FEE_STAGE'});
}

/** Called only with the verified journal before the adapter starts. Raw
 * unchanged owner values stay unchanged through approved identity remapping;
 * the SQL writer also checks the actual before/after pair and refuses an
 * unanticipated transfer under a shared lock. Malformed owner rows fail closed. */
export function venueIdentityModeForSignedJournal(snapshot){
 if(!Array.isArray(snapshot?.events))return 'exclusive';
 return snapshot.events.some(event=>{
  const p=event?.payload;
  return p?.table==='Car'&&p.operation==='UPDATE'&&
   (typeof p.before?.participantId!=='string'||typeof p.after?.participantId!=='string'||
    p.before.participantId!==p.after.participantId);
 })?'exclusive':'shared';
}

/** The actual central Car ownership change can affect financial identity in
 * another stage. Exclusive mutex serializes against all central fee writers,
 * so the history query cannot become stale while a first cycle is created.
 * Legacy OFF/no-fee transfer remains allowed; normal non-owner edits unchanged. */
export async function assertVenueV1CarOwnerChangeAllowed(client,identityMode,carId,oldOwner,newOwner,environment=process.env){
 if(oldOwner===newOwner)return;
 const deny=()=>Object.assign(Error('VENUE_V1_IDENTITY_RECONCILIATION_REQUIRED: preserve journal for ADMIN identity/financial reconciliation'),{code:'VENUE_V1_IDENTITY_RECONCILIATION_REQUIRED'});
 if(identityMode!=='exclusive'||environment.USD_VENUE_LAN_MODE==='true'||environment.USD_ENTRY_FEES_ENABLED==='1'||
   [carId,oldOwner,newOwner].some(id=>typeof id!=='string'||!id||id.length>128))throw deny();
 const {rows:[row]}=await client.query(`SELECT EXISTS(
  SELECT 1 FROM "EntryFeeParticipationCycle" c
    JOIN "Registration" r ON r.id=c."registrationId" JOIN "Car" car ON car.id=c."carId"
    WHERE c."carId"=$1 OR r."participantId" IN ($2,$3) OR car."participantId" IN ($2,$3)
 ) AS blocked`,[carId,oldOwner,newOwner]);
 if(row?.blocked!==false)throw deny();
}
