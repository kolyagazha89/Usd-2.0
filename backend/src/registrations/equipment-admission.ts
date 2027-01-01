import {isBassRaceClass} from '../common/bassrace-class';

/** The same equipment predicate is used to preview a walk-in and to admit it.
 * No capacity, consent or sporting eligibility is implied by these fields. */
export type EquipmentZone='SUB'|'FRONT'|'REAR';
type ClassIdentity={name:string;code?:string|null;direction?:{name?:string|null}|null};
type Equipment={direction:string;type:string;brand?:string|null;model?:string|null;quantity?:number|null};
const normalize=(value:unknown)=>String(value??'').trim().toLowerCase().replace(/[\s_-]/g,'');

export function requiredEquipmentZone(cls:ClassIdentity):EquipmentZone|null{
 // BassRace has a SUB requirement even for imports with a generic/mismatched direction.
 if(isBassRaceClass(cls))return 'SUB';
 const direction=normalize(cls.direction?.name);
 const identity=[cls.name,cls.direction?.name,cls.code].map(normalize).join(' ');
 if(identity.includes('bfspl'))return 'FRONT';
 if(identity.includes('bdw')||identity.includes('dbwspl')||direction==='dbw')return 'REAR';
 if(['spl','hurrican','hurricane'].includes(direction)||identity.includes('stormwall'))return 'SUB';
 return null;
}
export function equipmentZoneFilled(rows:readonly Equipment[],zone:EquipmentZone):boolean{
 return rows.some(item=>item.direction===zone&&(zone!=='SUB'||item.type==='SUBWOOFER')
  &&Boolean(String(item.brand??'').trim())&&Boolean(String(item.model??'').trim())
  &&Number.isSafeInteger(Number(item.quantity))&&Number(item.quantity)>0);
}
export function filledEquipmentZones(rows:readonly Equipment[]):EquipmentZone[]{
 return (['SUB','FRONT','REAR'] as const).filter(zone=>equipmentZoneFilled(rows,zone));
}
export function missingEquipmentRequirement(cls:ClassIdentity,rows:readonly Equipment[]):string|null{
 const zone=requiredEquipmentZone(cls);
 if(!zone||equipmentZoneFilled(rows,zone))return null;
 return {FRONT:'Для участия в BFSPL необходимо заполнить фронтальную акустику в конфигурации автомобиля.',
  REAR:'Для участия в BDW необходимо заполнить тыловую акустику в конфигурации автомобиля.',
  SUB:'Для направлений SPL, BassRace и Hurrican необходимо добавить сабвуфер в конфигурацию автомобиля.'}[zone];
}
