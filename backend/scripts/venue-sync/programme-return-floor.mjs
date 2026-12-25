// Session-level lease on a dedicated pg.Client, NOT a pooled client. The
// caller closes it in finally after import, derived rankings and acknowledgement.
// Autocommit statements intentionally use separate fresh READ COMMITTED
// snapshots after lock acquisition, before any journal mutation.
export async function admitLegacyProgrammeReturn(client,stageId,recheckAuthority){
 const lease=await client.query(
  "SELECT pg_try_advisory_lock_shared(hashtext('usd-venue-programme'),hashtext($1)) AS ok",[stageId]);
 if(lease.rows[0]?.ok!==true)throw Object.assign(Error('Programme changing'),{code:'RETURN_PROGRAMME_BUSY'});
 const stage=await client.query(
  'SELECT EXISTS(SELECT 1 FROM "StageMetadata" WHERE "stageId"=$1 AND "protectedBassRaceClassIdsV2" IS NOT NULL) AS protected',[stageId]);
 if(stage.rows[0]?.protected!==false)throw Object.assign(Error('Protected programme'),{code:'RETURN_PROGRAMME_INCOMPATIBLE'});
 if(recheckAuthority&&await recheckAuthority()!==true)
  throw Object.assign(Error('Venue grant no longer valid'),{code:'RETURN_AUTHORITY_INACTIVE'});
}
