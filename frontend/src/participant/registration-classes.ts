/** USD competition stickers: five classes belong to the primary number.
 * Additional BassRace classes each receive a separate number.
 */
export const MAX_PRIMARY_NUMBER_CLASSES=5;
export const MAX_REGISTRATION_CLASSES=100; // transport guard; NOT a primary-number cap.
type DirectionChoice={id?:string|null;name?:string|null;sortOrder?:number|null};
type ClassChoice={id?:string|null;name?:string|null;code?:string|null;direction?:DirectionChoice|null;directionId?:string|null;directionName?:string|null};
export type StageClassChoice=ClassChoice&{classId?:string|null;class?:ClassChoice|null};
export function isBassRaceStageOption(item:StageClassChoice|undefined|null):boolean{
 const cls=item?.class??item;
 // Mirrors backend common/bassrace-class.ts. Imported classes may retain a
 // generic direction, and a numeric class limit alone is not BassRace.
 return [cls?.direction?.name??cls?.directionName??item?.direction?.name??item?.directionName,cls?.code,cls?.name].some(label=>
  typeof label==='string'&&/(?:^|[^\p{L}\p{N}])(?:bass[^\p{L}\p{N}]*race|басс?[^\p{L}\p{N}]*рейс)(?!\p{L})/iu.test(label));
}
const classChoiceId=(item:StageClassChoice)=>String(item.classId??item.class?.id??item.id??'');
const directionLabel=(item:StageClassChoice,fallback='Без направления')=>item.class?.direction?.name??item.class?.directionName??item.direction?.name??item.directionName??fallback;
export const registrationDirectionLabel=(item:StageClassChoice|undefined|null,fallback='Без направления')=>isBassRaceStageOption(item)?'BassRace':item?directionLabel(item,fallback):fallback;
/** The BassRace discipline is separate even when stored under a generic SPL
 * direction. Regular directions use real identity, not their display labels. */
export function registrationDirectionKey(item:StageClassChoice):string{
 if(isBassRaceStageOption(item))return 'bassrace';
 const directionId=item.class?.direction?.id??item.class?.directionId??item.direction?.id??item.directionId;
 return directionId?'direction:'+directionId:'name:'+directionLabel(item);
}
export type RegistrationClassGroup<T extends StageClassChoice=StageClassChoice>={id:string;name:string;bass:boolean;sortOrder:number;items:T[]};
export function groupRegistrationClasses<T extends StageClassChoice>(classes:readonly T[]):RegistrationClassGroup<T>[]{
 const groups=new Map<string,RegistrationClassGroup<T>>();
 for(const item of classes){
  const id=registrationDirectionKey(item),bass=isBassRaceStageOption(item);
  let group=groups.get(id);
  if(!group){
   group={id,name:registrationDirectionLabel(item),bass,sortOrder:Number(item.class?.direction?.sortOrder??item.direction?.sortOrder??0),items:[]};
   groups.set(id,group);
  }
  group.items.push(item);
 }
 return [...groups.values()];
}
/** Match by the catalog class ID rather than trusting a possibly incomplete
 * registration projection. Preserve legacy selections for explicit correction. */
export function initialInspectionClassSelections(groups:readonly RegistrationClassGroup[],sourceClasses:readonly StageClassChoice[]):Record<string,string[]>{
 const selected=[...new Set(sourceClasses.map(classChoiceId).filter(Boolean))];
 return Object.fromEntries(groups.map(group=>{
  const available=new Set(group.items.map(classChoiceId));
  const ids=selected.filter(id=>available.has(id));
  return [group.id,ids.length?ids:group.bass?[]:['']];
 }));
}
export function primaryNumberClassCount(ids:readonly string[],classes:readonly StageClassChoice[]):number{
 const lookup=new Map(classes.map(item=>[String(item.classId??item.class?.id??item.id),item]));
 const regular=ids.filter(id=>!isBassRaceStageOption(lookup.get(id))).length;
 const bass=ids.length-regular;
 return regular+(bass>0&&regular<MAX_PRIMARY_NUMBER_CLASSES?1:0);
}
export function nextRegistrationClassIds(
 ids:readonly string[],id:string,checked:boolean,classes:readonly StageClassChoice[],
):string[]{
 if(!checked)return ids.filter(value=>value!==id);
 if(!id||ids.includes(id)||ids.length>=MAX_REGISTRATION_CLASSES)return [...ids];
 const item=classes.find(option=>String(option.classId??option.class?.id??option.id)===id);
 if(!item)return [...ids];
 const next=[...ids,id];
 return primaryNumberClassCount(next,classes)>MAX_PRIMARY_NUMBER_CLASSES?[...ids]:next;
}
export type ConfigurationReviewAnswer=''|'unchanged'|'updated';
export function canContinueVehicleRegistration(vehicleReady:boolean,repeatVehicle:boolean,answer:ConfigurationReviewAnswer,updatedReviewed:boolean):boolean{
 if(!vehicleReady)return false;
 if(!repeatVehicle)return true;
 return answer==='unchanged'||(answer==='updated'&&updatedReviewed);
}
