import type {ScopedSeason,ScopedStage,SeasonSeriesOption} from './season-year-readiness';
export type StageEditScope={stageId:string;stageNumber:number;seriesCode:string;seasonId:string;year:number;hostCountryCode:string};
export type StageEditFields={name:string;city:string|null;calendarDate:string};
export const editBlockerLabels={
 SCOPED_STAGE_DRAFT_EDIT_GATE_CLOSED:'Редактирование иностранных черновиков пока отключено.',
 SCOPED_STAGE_DRAFT_EDIT_SCHEMA_UNREADY:'Не подтверждена структура ключей спортивных сезонов.',
 SCOPED_STAGE_DRAFT_EDIT_SCOPE_ACTIVE:'Страна, серия или сезон уже активированы либо изменились.',
 SCOPED_STAGE_DRAFT_EDIT_PROTECTED_STATE:'Этап больше не является чистым отключённым черновиком.',
 SCOPED_STAGE_DRAFT_EDIT_HISTORY:'У этапа есть связанные данные, тарифы, допуски, назначения или заказы.',
 SCOPED_STAGE_DRAFT_EDIT_AUDIT_UNPROVEN:'История создания или изменений черновика не подтверждена.',
} as const;
type Blocker=keyof typeof editBlockerLabels;
export type StageEditProof={editable:boolean;reasonCode:Blocker|null;editVersion:string|null;snapshot:(StageEditFields&{stageNumber:number})|null};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[0-9a-f]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const scopeValid=(s:StageEditScope)=>uuid(s.stageId)&&id(s.seasonId)&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(s.seriesCode)&&!['RU','INT'].includes(s.seriesCode)&&/^[A-Z]{2}$/.test(s.hostCountryCode)&&s.hostCountryCode!=='RU'&&Number.isInteger(s.year)&&s.year>=2000&&s.year<=3000&&Number.isInteger(s.stageNumber)&&s.stageNumber>=1&&s.stageNumber<=999;
const label=(v:unknown,max:number):string|null=>{if(typeof v!=='string'||/[\p{Cc}\p{Bidi_Control}]/u.test(v))return null;const t=v.trim().normalize('NFC');return t&&t.length<=max?t:null};
const dateValid=(v:unknown,year:number):v is string=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||Number(v.slice(0,4))!==year)return false;const date=new Date(v+'T12:00:00.000Z');return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===v};
function readSnapshot(v:unknown,scope:StageEditScope){
 if(!object(v)||Object.keys(v).length!==4||v.stageNumber!==scope.stageNumber||!label(v.name,160)||label(v.name,160)!==v.name||(v.city!==null&&(!label(v.city,120)||label(v.city,120)!==v.city))||!dateValid(v.calendarDate,scope.year))return null;
 return {name:v.name as string,city:v.city as string|null,calendarDate:v.calendarDate,stageNumber:scope.stageNumber};
}
export function parseStageDraftEdit(v:unknown,scope:StageEditScope):StageEditProof|null{
 if(!scopeValid(scope)||!object(v)||v.version!==1||v.capability!=='SCOPED_STAGE_DRAFT_EDIT_V1'||v.readOnly!==true||v.editAuthorized!==false||v.stageId!==scope.stageId||v.seriesCode!==scope.seriesCode||v.seasonId!==scope.seasonId||v.year!==scope.year||v.hostCountryCode!==scope.hostCountryCode||typeof v.editable!=='boolean')return null;
 const snapshot=v.snapshot===null?null:readSnapshot(v.snapshot,scope);
 if(v.snapshot!==null&&!snapshot)return null;
 if(v.editable)return v.reasonCode===null&&digest(v.editVersion)&&snapshot?{editable:true,reasonCode:null,editVersion:v.editVersion,snapshot}:null;
 if(typeof v.reasonCode!=='string'||!Object.hasOwn(editBlockerLabels,v.reasonCode)||v.editVersion!==null||(snapshot&&v.reasonCode!=='SCOPED_STAGE_DRAFT_EDIT_AUDIT_UNPROVEN'))return null;
 return {editable:false,reasonCode:v.reasonCode as Blocker,editVersion:null,snapshot};
}
export function stageEditBody(scope:StageEditScope,proof:StageEditProof|null,fields:{name:string;city:string;calendarDate:string}){
 const name=label(fields.name,160),city=fields.city.trim()?label(fields.city,120):null;
 if(!scopeValid(scope)||!proof?.editable||!proof.snapshot||!digest(proof.editVersion)||!name||(fields.city.trim()&&!city)||!dateValid(fields.calendarDate,scope.year))return null;
 if(proof.snapshot.name===name&&proof.snapshot.city===city&&proof.snapshot.calendarDate===fields.calendarDate)return null;
 return {seriesCode:scope.seriesCode,seasonId:scope.seasonId,year:scope.year,hostCountryCode:scope.hostCountryCode,expectedEditVersion:proof.editVersion,name,city,calendarDate:fields.calendarDate};
}
type Body=NonNullable<ReturnType<typeof stageEditBody>>;
export function confirmsStageEdit(proof:StageEditProof|null,body:Body){
 return !!proof?.snapshot&&proof.snapshot.name===body.name&&proof.snapshot.city===body.city&&proof.snapshot.calendarDate===body.calendarDate&&proof.editVersion!==body.expectedEditVersion;
}
export function canOpenStageDraftEdit(option:SeasonSeriesOption,season:ScopedSeason,row:ScopedStage){
 return option.kind==='NATIONAL'&&option.countryCode!==null&&season.status==='DRAFT'&&season.isActive===false&&row.status==='DRAFT'&&row.registrationOpen===false&&row.kind===null&&row.isActiveFinal===false&&row.seasonId===season.id&&row.seriesCode===option.code&&row.hostCountryCode===option.countryCode&&scopeValid({stageId:row.id,stageNumber:row.stageNumber,seriesCode:row.seriesCode,seasonId:row.seasonId,year:season.year,hostCountryCode:option.countryCode});
}
