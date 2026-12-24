/** A transport failure may happen after stock was already recorded. */
export function marketIssueNeedsReadback(error:unknown):boolean{
 if(error===null||typeof error!=='object'||!('status' in error))return true;
 const status=error.status;
 return typeof status!=='number'||status===408||status===409||status>=500;
}
