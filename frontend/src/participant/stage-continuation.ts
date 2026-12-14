// Only a short-lived public stage hint crosses tabs. Never store identity, credentials or verification links.
const key='usd:public-stage-intent:v1';
type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
const id=(value:unknown)=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value)?value:'';
export const stageFromNext=(next:string|null)=>/^\/participant\/register\?stageId=([A-Za-z0-9_-]{1,128})$/.exec(next??'')?.[1]??'';
export function rememberStage(stage:string,store?:Store,now=Date.now()){
 try{
  const storage=store??window.localStorage;
  if(id(stage))storage.setItem(key,JSON.stringify({stage,at:now}));
  else storage.removeItem(key);
 }catch{/* The original sign-in tab still holds next. */}
}
export function pendingStage(store?:Store,now=Date.now()){
 try{
  const value=JSON.parse((store??window.localStorage).getItem(key)??'null');
  return Number.isFinite(value?.at)&&value.at<=now&&now-value.at<=3600000?id(value.stage):'';
 }catch{return ''}
}
export function queryId(params:URLSearchParams,name:string){
 return params.getAll(name).length===1?id(params.get(name)):'';
}
export const stagePath=(stage:string,car?:string)=>id(stage)?'/participant/register?stageId='+stage+(id(car)?'&resumeCar='+car:''):'/participant';
export const stageLogin=(stage:string)=>id(stage)?'/login?next='+encodeURIComponent(stagePath(stage)):'/login';
export function garagePath(stage:string,car?:string){
 const route=car?'/participant/configurations?carId='+encodeURIComponent(car):'/participant/car/new';
 return route+(id(stage)?(car?'&':'?')+'stageId='+stage:'');
}
export function resumableCar(params:URLSearchParams,stage:string,cars:Array<{id:string;isActive?:boolean}>,registered:(car:string)=>boolean){
 const car=queryId(params,'resumeCar');
 return car&&queryId(params,'stageId')===stage&&cars.some(c=>c.id===car&&c.isActive!==false)&&!registered(car)?car:'';
}
