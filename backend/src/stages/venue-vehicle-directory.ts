/** Minimal, allowlisted public vehicle catalog overlay for the signed venue policy. */
import {ServiceUnavailableException} from '@nestjs/common';
import {assertBundledVehicleDirectoryLinks} from '../site-settings/vehicle-overrides-validation';
type Brand={id:string;name:string;isActive:boolean;isArchived?:boolean;aliases?:string[]};
type Model=Brand&{brandId:string};
export type VenueVehicleDirectory={brands:Brand[];models:Model[]};
const invalid=()=>new ServiceUnavailableException('Не удалось включить изменения справочника автомобилей в подписанный пакет этапа.');
export function projectVenueVehicleDirectory(catalogs:unknown):VenueVehicleDirectory{
 const stored=(catalogs as Record<string,unknown>|null)?.vehicleDirectory;
 if(stored===undefined||stored===null)return {brands:[],models:[]};
 if(typeof stored!=='object'||Array.isArray(stored))throw invalid();
 const source=stored as Record<string,unknown>;
 const project=(rows:unknown,kind:'brand'|'model')=>{
  if(!Array.isArray(rows)||rows.length>10000)throw invalid();
  const ids=new Set<string>();
  return rows.map(raw=>{
   if(!raw||typeof raw!=='object'||Array.isArray(raw))throw invalid();
   const row=raw as Record<string,unknown>;
   if(typeof row.id!=='string'||!row.id||row.id.length>1024||ids.has(row.id)
    ||typeof row.name!=='string'||!row.name.trim()||row.name.length>(kind==='brand'?100:120)||/[\u0000-\u001f\u007f]/.test(row.name)
    ||typeof row.isActive!=='boolean'||(row.isArchived!==undefined&&typeof row.isArchived!=='boolean')
    ||(row.isArchived===true&&row.isActive===true)
    ||(kind==='model'&&(typeof row.brandId!=='string'||!row.brandId||row.brandId.length>1024))
    ||(row.aliases!==undefined&&(!Array.isArray(row.aliases)||row.aliases.length>30||row.aliases.some(a=>typeof a!=='string'||!a.trim()||a.length>80||/[\u0000-\u001f\u007f]/.test(a)))))
    throw invalid();
   ids.add(row.id);
   return {id:row.id,name:row.name,isActive:row.isActive,
    ...(row.isArchived!==undefined?{isArchived:row.isArchived as boolean}:{}),
    ...(row.aliases!==undefined?{aliases:[...row.aliases as string[]]}:{}),
    ...(kind==='model'?{brandId:row.brandId as string}:{})};
  });
 };
 const result={brands:project(source.brands,'brand'),models:project(source.models,'model') as Model[]};
 if(Buffer.byteLength(JSON.stringify(result),'utf8')>2*1024*1024)throw invalid();
 try{assertBundledVehicleDirectoryLinks(result)}catch{throw invalid()}
 return result;
}
