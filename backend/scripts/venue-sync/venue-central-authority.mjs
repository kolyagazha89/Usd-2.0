import {postgresFullVenueAdapter} from './venue-full-adapter.mjs';

// HTTP-only boundary: the CLI/manual import has a different ADMIN authority.
// Validate after the shared stage lock and again before commit. The row lock
// serializes revocation/change with this transaction; every retry revalidates.
export function postgresAuthorizedVenueAdapter(client,grant,identityMode='shared'){
 const base=postgresFullVenueAdapter(client,grant.stageId,process.env,identityMode);
 const denied=()=>Object.assign(Error('Venue return authorization changed'),{code:'RETURN_AUTHORIZATION_EXPIRED'});
 const verify=async(stageId)=>{
  if(stageId!==grant.stageId)throw denied();
  const {rowCount}=await client.query(
   'SELECT id FROM "VenueSyncAuthorization" WHERE id=$1 AND "stageId"=$2 AND "tokenHash"=$3 AND "baselineSha256"=$4 AND "venueFingerprint"=$5 AND "revokedAt" IS NULL AND "expiresAt">clock_timestamp() FOR UPDATE',
   [grant.id,stageId,grant.tokenHash,grant.baselineSha256,grant.venueFingerprint]);
  if(rowCount!==1)throw denied();
 };
 return {...base,transaction(cb,options){
  return base.transaction(async tx=>{
   let checked=false;
   const report=await cb({...tx,async stage(stageId){
    const row=await tx.stage(stageId);
    await verify(stageId);
    checked=true;
    return row;
   }});
   if(!checked)throw denied();
   // Check expiry again at the commit boundary, not just at admission.
   await verify(grant.stageId);
   return report;
  },options);
 }};
}
