import type {VehicleCatalog,VehicleOverrides,VehicleBrand,VehicleModel} from './vehicle-catalog-management.ts';
import {aliasKey,defaultVehicleAliases} from './vehicle-alias-defaults.ts';
export {aliasKey,defaultVehicleAliases} from './vehicle-alias-defaults.ts';
type Kind='brand'|'model';
export const MAX_VEHICLE_ALIASES=30;
export function aliasesForVehicle(kind:Kind,row:VehicleBrand|VehicleModel):string[]{
 return Array.isArray(row.aliases)?[...row.aliases]:defaultVehicleAliases(kind,row.id);
}
export function parseVehicleAliasInput(value:string):string[]{
 return value.split(/[,;\n]+/).map(s=>s.trim()).filter(Boolean);
}
export function saveVehicleAliases(catalog:VehicleCatalog,overrides:VehicleOverrides,kind:Kind,id:string,input:string[]):VehicleOverrides{
 const row=kind==='brand'?catalog.brands.find(b=>b.id===id):catalog.models.find(m=>m.id===id);
 if(!row||!row.isActive||row.isArchived)throw new Error('Сначала включите марку или модель.');
 const parent='brandId' in row?catalog.brands.find(b=>b.id===row.brandId):null;
 if(parent&&(!parent.isActive||parent.isArchived))throw new Error('Сначала включите марку.');
 if(!Array.isArray(input)||input.length>MAX_VEHICLE_ALIASES)throw new Error('Не более 30 сокращений на запись.');
 const aliases=input.map(value=>{
  const clean=value.normalize('NFKC').trim().replace(/\s+/g,' ');
  if(!clean||clean.length>80||!aliasKey(clean)||/[\u0000-\u001f\u007f]/.test(value))throw new Error('Сокращение должно содержать от 1 до 80 символов.');
  return clean;
 });
 const keys=aliases.map(aliasKey);
 if(new Set(keys).size!==keys.length)throw new Error('Уберите повторяющиеся сокращения.');
 const others=kind==='brand'?catalog.brands:catalog.models.filter(m=>'brandId' in row&&m.brandId===row.brandId);
 const occupied=new Map<string,string>();
 for(const other of others){
  if(other.id===id)continue;
  for(const name of [other.name,...aliasesForVehicle(kind,other)])occupied.set(aliasKey(name),other.name);
 }
 for(const key of keys){
  const conflict=occupied.get(key);
  if(conflict)throw new Error('Сокращение уже используется: '+conflict+'.');
 }
 if(kind==='brand')return {...overrides,brands:[...overrides.brands.filter(b=>b.id!==id),{...(row as VehicleBrand),aliases}]};
 return {...overrides,models:[...overrides.models.filter(m=>m.id!==id),{...(row as VehicleModel),aliases}]};
}
