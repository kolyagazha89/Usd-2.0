import {requiredEquipmentZone} from './equipment-admission';

export const pendingEquipmentClassProjection = {select:{class:{select:{name:true,code:true,direction:{select:{name:true}}}}}} as const;
type CurrentClass = {class?:{name:string;code?:string|null;direction?:{name?:string|null}|null}|null};

/** Preserve the immutable entry-day snapshot; later documentation is an addendum. */
export function configurationStillPending(snapshot: unknown, currentClasses?: readonly CurrentClass[]): boolean {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return false;
  const data = snapshot as Record<string, unknown>;
  if (data.configurationPending !== true) return false;
  const zones=data.deferredEquipmentZones;
  if (Array.isArray(zones) && zones.length && zones.every(zone=>zone==='SUB'||zone==='FRONT'||zone==='REAR') &&
      currentClasses?.length && currentClasses.every(row=>typeof row?.class?.name==='string') &&
      !currentClasses.some(row=>zones.includes(requiredEquipmentZone(row.class!)))) return false;
  const completed = data.postStageCompletion;
  return !completed || typeof completed !== 'object' || Array.isArray(completed) ||
    typeof (completed as Record<string, unknown>).versionId !== 'string' ||
    !(completed as Record<string, string>).versionId.trim();
}
