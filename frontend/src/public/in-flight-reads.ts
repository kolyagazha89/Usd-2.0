/** Coalesce only active reads. No persistent or settled response cache. */
export function createInFlightReads(){
 const pending=new Map<string,Promise<unknown>>();
 return {run<T>(key:string,read:()=>Promise<T>):Promise<T>{
  const active=pending.get(key);if(active)return active as Promise<T>;
  const request=Promise.resolve().then(read).finally(()=>{if(pending.get(key)===request)pending.delete(key)});
  pending.set(key,request);return request;
 },clear(){pending.clear()}};
}
