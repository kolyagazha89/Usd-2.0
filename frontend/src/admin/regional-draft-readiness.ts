export type DraftScope={kind:'SEASON'|'STAGE';seriesCode:string;year:number;seasonId:string|null;seriesKind:'NATIONAL'|'INTERNATIONAL';countryCode:string|null};
export const draftBlockerLabels={
 SEASON_DRAFT_GATE_CLOSED:'Создание иностранных сезонов пока отключено.',
 STAGE_DRAFT_GATE_CLOSED:'Создание иностранных этапов пока отключено.',
 GLOBAL_YEAR_CONTRACT_REQUIRED:'Сохраняется общий ключ года. Необходимо отдельно завершить переход на ключ серии и года.',
 SEASON_INDEX_CONTRACT_NOT_PROVEN:'Не подтверждена структура ключей спортивных сезонов.',
 EXISTING_RUSSIAN_EDITOR_REQUIRED:'Для российских сезонов используется действующий редактор.',
 SERIES_ENABLED:'Спортивная серия уже активирована.',
 COUNTRY_ENABLED:'Страна уже активирована.',
 SERIES_REGISTRY_INVALID:'Связь серии со страной не соответствует справочнику.',
 SEASON_ALREADY_EXISTS:'Сезон этой серии и года уже существует.',
 STAGE_PARENT_UNAVAILABLE:'Родительский сезон не является отключённым черновиком выбранной серии.',
 INTERNATIONAL_STAGE_POLICY_UNAVAILABLE:'Создание международных этапов пока требует отдельной политики проведения.',
 STAGE_NUMBER_EXHAUSTED:'Нет допустимого следующего номера этапа.',
} as const;
type Blocker=keyof typeof draftBlockerLabels;
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function parseDraftReadiness(raw:unknown,scope:DraftScope):{ready:boolean;blockers:Blocker[]}|null{
 if(!record(raw)||raw.version!==1||raw.capability!=='DRAFT_CREATION_READINESS_V1'||raw.readOnly!==true||raw.createAuthorized!==false||
  raw.kind!==scope.kind||raw.seriesCode!==scope.seriesCode||raw.year!==scope.year||raw.seasonId!==scope.seasonId||raw.seriesKind!==scope.seriesKind||raw.countryCode!==scope.countryCode||
  typeof raw.writePreflightReady!=='boolean'||!Array.isArray(raw.blockers)||raw.blockers.some(x=>typeof x!=='string'||!Object.hasOwn(draftBlockerLabels,x))||
  new Set(raw.blockers).size!==raw.blockers.length||raw.writePreflightReady!==(raw.blockers.length===0))return null;
 return {ready:raw.writePreflightReady,blockers:raw.blockers as Blocker[]};
}
const label=(v:string,max:number)=>{const clean=v.trim().normalize('NFC');return clean&&clean.length<=max&&!/[\p{Cc}\p{Bidi_Control}]/u.test(v)?clean:null};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const id=/^[A-Za-z0-9_-]{1,128}$/;
const seriesCode=/^[A-Z][A-Z0-9_-]{1,31}$/;
const validScope=(s:DraftScope)=>seriesCode.test(s.seriesCode)&&s.seriesCode!=='RU'&&Number.isInteger(s.year)&&s.year>=2000&&s.year<=3000&&
 (s.seriesKind==='NATIONAL'?s.countryCode!==null&&/^[A-Z]{2}$/.test(s.countryCode)&&s.countryCode!=='RU'&&s.seriesCode!=='INT':s.countryCode===null&&s.seriesKind==='INTERNATIONAL');
export function seasonDraftBody(scope:DraftScope,name:string){
 const clean=label(name,160);
 return scope.kind==='SEASON'&&scope.seasonId===null&&validScope(scope)&&clean?{seriesCode:scope.seriesCode,year:scope.year,expectedKind:scope.seriesKind,expectedCountryCode:scope.countryCode,name:clean}:null;
}
export function stageDraftBody(scope:DraftScope,fields:{name:string;city:string;date:string},operationId:string){
 const clean=label(fields.name,160),city=fields.city.trim()?label(fields.city,120):null;
 const date=fields.date,parsed=new Date(date+'T12:00:00.000Z');
 if(scope.kind!=='STAGE'||!validScope(scope)||scope.seriesKind!=='NATIONAL'||scope.countryCode===null||scope.seasonId===null||!id.test(scope.seasonId)||!uuid.test(operationId)||!clean||
  (fields.city.trim()&&!city)||!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number(date.slice(0,4))!==scope.year||!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date)return null;
 return {operationId,seasonId:scope.seasonId,expectedSeriesCode:scope.seriesCode,expectedSeasonYear:scope.year,hostCountryCode:scope.countryCode,name:clean,city,calendarDate:date};
}
export function isDraftReceipt(raw:unknown,scope:DraftScope,name:string,stage:{city:string|null;date:string}|null){
 if(!record(raw)||typeof raw.id!=='string'||!id.test(raw.id)||raw.seriesCode!==scope.seriesCode||raw.name!==name||raw.status!=='DRAFT')return false;
 if(scope.kind==='SEASON')return stage===null&&raw.year===scope.year&&raw.isActive===false;
 return !!stage&&uuid.test(raw.id)&&raw.seasonId===scope.seasonId&&raw.hostCountryCode===scope.countryCode&&raw.city===stage.city&&raw.calendarDate===stage.date&&
 typeof raw.stageNumber==='number'&&Number.isInteger(raw.stageNumber)&&raw.stageNumber>=1&&raw.stageNumber<=999&&raw.isDeleted===false&&raw.registrationOpen===false&&raw.startTimeMsk===null&&raw.eventTimeZone===null&&raw.startsAt===null&&raw.replayed===false;
}
