import type {EquipmentCategory} from './public-equipment-model';

export function equipmentSnapshotField(category:EquipmentCategory){
 switch(category){
  case 'HEAD_UNIT':return 'headUnits';
  case 'AMPLIFIER':return 'amplifiers';
  case 'SUBWOOFER':
  case 'AUDIO_COMPONENT':return 'audioComponents';
  default:return null;
 }
}

export function snapshotHasCatalogModel(value:unknown,category:EquipmentCategory,id:string):boolean{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const snapshot=value as Record<string,unknown>;
 if(snapshot.configurationPending===true||snapshot.legacyImport===true||snapshot.configurationAvailable===false)return false;
 const field=equipmentSnapshotField(category);
 if(!field)return false;
 const parts=snapshot[field];
 return Array.isArray(parts)&&parts.some(part=>{
  if(!part||typeof part!=='object'||Array.isArray(part)||part.catalogEntryId!==id)return false;
  if(category==='SUBWOOFER')return part.type==='SUBWOOFER';
  if(category==='AUDIO_COMPONENT')return typeof part.type==='string'&&part.type!=='SUBWOOFER';
  return true;
 });
}
