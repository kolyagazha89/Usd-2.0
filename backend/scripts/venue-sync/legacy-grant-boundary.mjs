// A v2 package is never an authorization for a legacy return journal, even
// when the operator supplies the independently known digest of that package.
// This helper belongs at central operator entrypoints before adapter writes.
export async function assertLegacyGrantFormat(client,baselineSha256){
 const {rows}=await client.query('SELECT "packageFormat" FROM public."VenueSyncAuthorization" WHERE "baselineSha256"=$1',[baselineSha256]);
 if(rows.some(row=>row.packageFormat!==1))throw Error('Pending equipment return requires new central writer');
}

// Invoke while holding the existing stage admission lock and inside the same
// transaction as the legacy writer. Old baselines issued before the cutover
// cannot update any stage containing pending registrations (even cancelled).
export async function assertLegacyStageCompatible(client,stageId){
 const {rows}=await client.query('SELECT 1 FROM public."Registration" WHERE "stageId"=$1 AND "configurationVersionId" IS NULL LIMIT 1',[stageId]);
 if(rows.length)throw Object.assign(Error('Pending equipment requires new central writer'),{code:'RETURN_SCHEMA_MISMATCH'});
}
