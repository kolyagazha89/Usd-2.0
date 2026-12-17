import { createHash } from 'node:crypto';

type Vehicle = { id:string; participantId:string; isActive:boolean; isPublic:boolean; photoUrl:string|null; legacyId:string|null };
export type MergeFacts = {
  source:Vehicle; target:Vehicle|null;
  sourceStageIds:string[]; targetStageIds:string[]; openStages:string[];
  pendingVenue:number; pendingVenueDetails?:string[]; pendingUploads:number; sourceUploads:number; targetUploads:number;
  sourcePrivateContent:boolean; keyCollisions:number; foreignRecords:number;
  unknownForeignKeys:string[]; otherPendingRequests:number; sourceDataCount:number;
};

export function carMergeConflicts(f:MergeFacts):string[]{
  const conflicts:string[]=[];
  if(f.target){
    if(f.source.id===f.target.id)conflicts.push('Выберите два разных автомобиля');
    if(f.source.participantId!==f.target.participantId)conflicts.push('Разные владельцы автомобилей');
    if(!f.target.isActive)conflicts.push('Целевой автомобиль должен быть активным');
    if(f.sourceStageIds.some(id=>f.targetStageIds.includes(id)))conflicts.push('Обе машины зарегистрированы на одном этапе');
    if(f.source.legacyId&&f.target.legacyId&&f.source.legacyId!==f.target.legacyId)conflicts.push('Обе карточки имеют разные импортные идентификаторы');
    if(f.sourcePrivateContent&&f.target.isPublic)conflicts.push('Сначала скройте целевую карточку от публичного доступа');
    if(f.keyCollisions)conflicts.push('Обнаружены совпадающие ключи записей гаража; требуется ручная проверка');
    if(f.foreignRecords)conflicts.push('Найдены спортивные или гаражные записи другого владельца');
  }else if(f.sourceDataCount)conflicts.push('У автомобиля есть связанные данные; сначала объедините карточки');
  if(f.openStages.length)conflicts.push('Есть регистрации на незавершённых этапах');
  if(f.pendingVenue)conflicts.push(...(f.pendingVenueDetails?.length?f.pendingVenueDetails:['Есть незавершённый офлайн-возврат']));
  if(f.pendingUploads)conflicts.push('Есть незавершённые загрузки фото');
  if(f.unknownForeignKeys.length)conflicts.push('Найдены непроверенные связи автомобилей');
  if(f.otherPendingRequests)conflicts.push('Сначала обработайте другие заявки на объединение этих автомобилей');
  return conflicts;
}

export function mergeFingerprint(value:unknown){
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

/** Existing target cover wins; older uploads must not enter its latest-photo selection. */
export function carMergePhotoPlan(source:Pick<Vehicle,'id'|'photoUrl'>,target:Pick<Vehicle,'id'|'photoUrl'>,targetUploads:number){
  const keepTarget=Boolean(target.photoUrl||targetUploads);
  return {photoUrl:keepTarget?target.photoUrl:source.photoUrl,
    uploadTargetId:keepTarget?'car-merge-archive:'+source.id:target.id,
    keepTarget};
}

type ImportedVersion={vibrationIsolation:string|null;additionalDescription:string|null;_count:{amplifiers:number;audioComponents:number;batteries:number;generators:number;headUnits:number;historicalConfirmations:number}};
const LEGACY_PLACEHOLDER_NOTES=new Set(['','LEGACY_IMPORT: точная конфигурация автомобиля в историческом импорте отсутствовала.','LEGACY_IMPORT: виброизоляция из новой исторической регистрации или не указана.']);
/** Keep every version and registration reference; only archive genuinely empty import placeholders. */
export function isEmptyImportedConfiguration(config:{name:string;versions:ImportedVersion[]}):boolean{
  return config.name==='LEGACY_IMPORT'&&config.versions.every(v=>
    !v.vibrationIsolation?.trim()&&LEGACY_PLACEHOLDER_NOTES.has(v.additionalDescription?.trim()??'')&&Object.values(v._count).every(n=>n===0));
}
