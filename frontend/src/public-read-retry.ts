/** A bounded replay for anonymous read endpoints that can intermittently fail
 * behind the local prerelease edge. Do not retry mutations or session reads:
 * refreshing credentials/logout must never be duplicated by this layer.
 */
const RETRYABLE_PUBLIC_READ=/^\/(?:records\/current|stages\/public|site-settings\/public)(?:\?.*)?$/;
const RETRYABLE_STATUSES=new Set([502,503,504]);

export async function fetchWithPublicReadRetry(
 path:string,
 url:string,
 init:RequestInit,
 fetcher:typeof fetch=fetch,
):Promise<Response>{
 const method=String(init.method??'GET').toUpperCase();
 const eligible=method==='GET'&&RETRYABLE_PUBLIC_READ.test(path);
 let attempt=0;
 for(;;){
  try{
   const response=await fetcher(url,init);
   if(!eligible||attempt>=1||!RETRYABLE_STATUSES.has(response.status)||init.signal?.aborted)return response;
   await response.body?.cancel().catch(()=>undefined);
  }catch(error){
   // Only transport errors are replayable. AbortError and caller cancellation
   // are terminal and preserve the existing request timeout.
   if(!eligible||attempt>=1||init.signal?.aborted||!(error instanceof TypeError))throw error;
  }
  attempt++;
 }
}

// Only the public site view has this one-minute, integer-seconds contract.
// Never infer a timeout from an unrelated error or an unreadable response.
export function publicSettingsRetryAt(path:string,response:Response,now=Date.now()){
 if(!['/site-settings/public?view=site','/site-settings/public?view=compact'].includes(path)||response.status!==429)return;
 const seconds=response.headers.get('Retry-After');
 if(!seconds||!/^(?:[1-9]|[1-5]\d|60)$/.test(seconds))return;
 return now+Number(seconds)*1000;
}
