import {validId,type Scope} from './model.ts';
export const selfPath='/participant/national-register';
const validCountry=(value:string|null):value is string=>value!==null&&value!=='RU'&&/^[A-Z]{2}$/.test(value);
const validSeries=(value:string|null):value is string=>value!==null&&!['RU','INT'].includes(value)&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(value);
export function selfHref(scope:Scope){return selfPath+'?'+new URLSearchParams({stageId:scope.stageId,country:scope.countryCode,series:scope.seriesCode})}
export function readSelfRoute(path:string):Scope|null{
 try{
  const url=new URL(path,'https://route.invalid'),params=url.searchParams;
  if(url.origin!=='https://route.invalid'||url.pathname!==selfPath||url.hash||[...params.keys()].length!==3)return null;
  const stageId=params.get('stageId'),countryCode=params.get('country'),seriesCode=params.get('series');
  return validId(stageId)&&validCountry(countryCode)&&validSeries(seriesCode)?{stageId,countryCode,seriesCode}:null;
 }catch{return null}
}
