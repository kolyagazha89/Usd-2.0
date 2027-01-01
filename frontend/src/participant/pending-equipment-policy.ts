import {isBassRaceStageOption} from './registration-classes.ts';
type EquipmentClass = {class?:{name?:string|null;code?:string|null;direction?:{name?:string|null}|null}|null};
type EquipmentZone = 'SUB'|'FRONT'|'REAR';
const zoneLabel:Record<EquipmentZone,string>={SUB:'сабвуфер',FRONT:'фронтальная акустика',REAR:'тыловая акустика'};
const normalize=(value:unknown)=>String(value??'').trim().toLowerCase().replace(/[\s_-]/g,'');
// Mirror equipment-admission on the already returned class projection.
// This guides the UI only; registration and reminders use the server policy.
function requiredZone(row:EquipmentClass):EquipmentZone|null{
 const cls=row.class;
 const direction=normalize(cls?.direction?.name);
 const identity=[cls?.name,cls?.direction?.name,cls?.code].map(normalize).join(' ');
 if(isBassRaceStageOption(cls))return 'SUB';
 if(identity.includes('bfspl'))return 'FRONT';
 if(identity.includes('bdw')||identity.includes('dbwspl')||direction==='dbw')return 'REAR';
 if(['spl','hurrican','hurricane'].includes(direction)||identity.includes('stormwall'))return 'SUB';
 return null;
}
function currentDeferredZones(snapshot:Record<string,unknown>,classes?:readonly EquipmentClass[]|null):EquipmentZone[]|null{
 const zones=snapshot.deferredEquipmentZones;
 if(!Array.isArray(zones)||!zones.length||!zones.every(v=>v==='SUB'||v==='FRONT'||v==='REAR'))return null;
 if(!classes?.length||!classes.every(row=>typeof row?.class?.name==='string'))return zones;
 const current=new Set(classes.map(requiredZone));
 return zones.filter(zone=>current.has(zone));
}
export function equipmentDeferralLabels(snapshot:unknown,classes?:readonly EquipmentClass[]|null):string[]{
 if(!snapshot||typeof snapshot!=='object'||Array.isArray(snapshot))return [];
 return (currentDeferredZones(snapshot as Record<string,unknown>,classes)??[]).map(zone=>zoneLabel[zone]);
}

type PastRegistration = {
  id?: string;
  stageId?: string;
  status?: string;
  stage?: { id?: string; date?: string | Date | null; isDeleted?: boolean } | null;
  carId?: string;
  classes?: readonly EquipmentClass[];
  configurationSnapshot?: {
    configurationPending?: boolean;
    postStageCompletion?: { versionId?: string | null } | null;
  } | null;
};

/** Mirror the backend's fail-closed documentary status for arbitrary JSON snapshots. */
export function isUndocumentedEquipment(snapshot:unknown,classes?:readonly EquipmentClass[]|null):boolean {
 if(!snapshot||typeof snapshot!=='object'||Array.isArray(snapshot))return false;
 const data=snapshot as Record<string,unknown>;
 if(data.configurationPending!==true||currentDeferredZones(data,classes)?.length===0)return false;
 const completion=data.postStageCompletion;
 if(!completion||typeof completion!=='object'||Array.isArray(completion))return true;
 const version=(completion as Record<string,unknown>).versionId;
 return typeof version!=='string'||!version.trim();
}

/** The server is authoritative. This mirrors its guard only to guide the participant. */
export function overdueEquipment(registrations: PastRegistration[], nextStageId?: string | null, now: Date = new Date()): PastRegistration | null {
  const nowMs = now.getTime();
  return registrations.find(registration => {
    if (registration.status !== 'ACTIVE' || !isUndocumentedEquipment(registration.configurationSnapshot,registration.classes)) return false;
    if (registration.stage?.isDeleted || !registration.stage?.date) return false;
    const stageId = registration.stageId ?? registration.stage.id;
    if (nextStageId && stageId === nextStageId) return false;
    const stageDate = new Date(registration.stage.date).getTime();
    return Number.isFinite(stageDate) && stageDate < nowMs;
  }) ?? null;
}
