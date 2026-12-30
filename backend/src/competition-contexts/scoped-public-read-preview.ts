import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {russianSeasonWhere} from '../common/sporting-scope';
import {resolveStageSchedule} from '../stages/stage-schedule';
import {assertScopedCatalogAdmin,assertFreshScopedCatalogAdmin} from './scoped-season-catalog-read';
import {draftCountryCode,registeredIsoCountryCodes} from './draft-catalog-validation';

type Db=Pick<PrismaService,'$transaction'>;
type Actor=AuthenticatedRequest['user'];
const RELEASE='ISOLATED_PUBLIC_PROJECTION_PREVIEW_V1';
const invalid=()=>new BadRequestException({code:'SPORT_PREVIEW_INPUT_INVALID',message:'Укажите точную спортивную серию, сезон и курсор'});
const unavailable=()=>new NotFoundException({code:'SPORT_PREVIEW_UNAVAILABLE',message:'Предпросмотр недоступен'});
const stale=()=>new BadRequestException({code:'SPORT_PREVIEW_CURSOR_INVALID',message:'Курсор устарел или относится к другой серии. Обновите список'});
const inconsistent=()=>new ConflictException({code:'SPORT_PREVIEW_INCONSISTENT',message:'Данные спортивной серии требуют сверки'});
const isSeries=(v:unknown):v is string=>typeof v==='string'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(v);
const isId=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const isYear=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=2000&&v<=3000;
const isNumber=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const isDateText=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const isCountry=(v:unknown):v is string=>{try{return typeof v==='string'&&draftCountryCode(v)===v;}catch{return false;}};

function assertPreview(actor:Actor){
 if(process.env.USD_PUBLIC_SCOPE_PREVIEW_RELEASE!==RELEASE)throw unavailable();
 assertScopedCatalogAdmin(actor);
}
function inputRecord(value:unknown,keys:readonly string[],required:readonly string[]){
 if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw invalid();
 const descriptors=Object.getOwnPropertyDescriptors(value);
 const actual=Reflect.ownKeys(descriptors);
 if(actual.some(k=>typeof k!=='string'||!keys.includes(k)||!descriptors[k].enumerable||!Object.hasOwn(descriptors[k],'value'))||required.some(k=>!Object.hasOwn(descriptors,k)))throw invalid();
 const copy:Record<string,unknown>=Object.create(null);
 for(const k of actual as string[])copy[k]=descriptors[k].value;
 return copy;
}
function decodeCursor(cursor:unknown):unknown[]|null{
 if(cursor===undefined)return null;
 if(typeof cursor!=='string'||cursor.length<1||cursor.length>1024||!/^[-_A-Za-z0-9]+$/.test(cursor))throw stale();
 try{
  const bytes=Buffer.from(cursor,'base64url');
  if(bytes.toString('base64url')!==cursor)throw stale();
  const tuple:unknown=JSON.parse(bytes.toString('utf8'));
  if(!Array.isArray(tuple)||Buffer.from(JSON.stringify(tuple),'utf8').toString('base64url')!==cursor)throw stale();
  return tuple;
 }catch{throw stale();}
}
const encodeCursor=(tuple:readonly unknown[])=>Buffer.from(JSON.stringify(tuple),'utf8').toString('base64url');
function seasonInput(raw:unknown){
 const input=inputRecord(raw,['seriesCode','cursor'],['seriesCode']);
 if(!isSeries(input.seriesCode))throw invalid();
 if(Object.hasOwn(input,'cursor')&&input.cursor===undefined)throw stale();
 const cursor=decodeCursor(input.cursor);
 if(cursor&&(cursor.length!==5||cursor[0]!==1||cursor[1]!=='SEASONS'||cursor[2]!==input.seriesCode||!isYear(cursor[3])||!isId(cursor[4])))throw stale();
 return {seriesCode:input.seriesCode,cursor:cursor?{year:cursor[3] as number,id:cursor[4] as string}:null};
}
function calendarInput(raw:unknown){
 const input=inputRecord(raw,['seriesCode','seasonId','cursor'],['seriesCode','seasonId']);
 if(!isSeries(input.seriesCode)||!isId(input.seasonId))throw invalid();
 if(Object.hasOwn(input,'cursor')&&input.cursor===undefined)throw stale();
 const cursor=decodeCursor(input.cursor);
 if(cursor&&(cursor.length!==7||cursor[0]!==1||cursor[1]!=='CALENDAR'||cursor[2]!==input.seriesCode||cursor[3]!==input.seasonId||!isDateText(cursor[4])||!isNumber(cursor[5])||!isId(cursor[6])))throw stale();
 return {seriesCode:input.seriesCode,seasonId:input.seasonId,cursor:cursor?{date:new Date(cursor[4] as string),stageNumber:cursor[5] as number,id:cursor[6] as string}:null};
}

/** Registry flags are necessary, never sufficient for actual publication.
 * Preview is central-ADMIN-only and separately gated; neither the gate nor
 * a published DB lifecycle grants public routing or domestic/INT admission. */
export async function readEnabledPreviewSeries(tx:Prisma.TransactionClient,code:string){
 const row=await tx.competitionSeries.findUnique({where:{code},select:{code:true,kind:true,countryCode:true,isEnabled:true,country:{select:{code:true,isEnabled:true}}}});
 if(!row||row.code!==code||row.isEnabled!==true)throw unavailable();
 if(row.kind==='NATIONAL'){
  if(!row.country||row.country.isEnabled!==true||!isCountry(row.countryCode)||row.country.code!==row.countryCode||code==='INT'||(code==='RU')!==(row.countryCode==='RU'))throw unavailable();
 }else if(row.kind!=='INTERNATIONAL'||row.country!==null||row.countryCode!==null||code!=='INT')throw unavailable();
 return {code:row.code,kind:row.kind,countryCode:row.countryCode};
}
const scopeWhere=(seriesCode:string):Prisma.SeasonWhereInput=>seriesCode==='RU'?russianSeasonWhere():{seriesCode};
const visibleStageWhere=(seriesCode:string):Prisma.StageWhereInput=>({
 isDeleted:false,status:{in:['PUBLISHED','COMPLETED']},
 // Physical host does not determine the series; both active registry relations
 // are independently required. A legacy null host is allowed only for explicit RU.
 OR:[{hostCountry:{is:{isEnabled:true,code:{in:registeredIsoCountryCodes()}}}},...(seriesCode==='RU'?[{hostCountryCode:null}]:[])],
});
const visibleSeasonWhere=(seriesCode:string):Prisma.SeasonWhereInput=>({
 AND:[scopeWhere(seriesCode),{OR:[{status:'ACTIVE',isActive:true},{status:'ARCHIVED',isActive:false}]},
 {stages:{some:visibleStageWhere(seriesCode)}}],
});
const seasonSelect={id:true,year:true,name:true,seriesCode:true,status:true,isActive:true} as const satisfies Prisma.SeasonSelect;
type SeasonRow=Prisma.SeasonGetPayload<{select:typeof seasonSelect}>;
function seasonProjection(row:SeasonRow,code:string){
 if(!isId(row.id)||!isYear(row.year)||typeof row.name!=='string'||(row.seriesCode!==code&&!(code==='RU'&&row.seriesCode===null))||
    !((row.status==='ACTIVE'&&row.isActive===true)||(row.status==='ARCHIVED'&&row.isActive===false)))throw inconsistent();
 return {id:row.id,year:row.year,name:row.name,seriesCode:code,status:row.status};
}
const flags={version:1,capability:'ADMIN_PUBLIC_PROJECTION_PREVIEW',readOnly:true,publicActivationAuthorized:false,registrationAuthorized:false} as const;

/** Explicit season and calendar READ projection in a coherent snapshot.
 * Keyset order is deterministic for unchanged data; reordering/withdrawal
 * of an anchor returns 400, not a cursor into another context. No total or
 * unbounded name scan; page sizes are server-fixed. */
export async function previewPublicSeasons(db:Db,actor:Actor,raw:unknown){
 assertPreview(actor);
 const {seriesCode,cursor}=seasonInput(raw),limit=30;
 return db.$transaction(async tx=>{
  await tx.$executeRaw`SET TRANSACTION READ ONLY`;
  await assertFreshScopedCatalogAdmin(tx,actor);
  const series=await readEnabledPreviewSeries(tx,seriesCode),where=visibleSeasonWhere(seriesCode);
  if(cursor&&!await tx.season.findFirst({where:{AND:[where,{id:cursor.id,year:cursor.year}]},select:{id:true}}))throw stale();
  const rows=await tx.season.findMany({where:{AND:[where,...(cursor?[{OR:[{year:{lt:cursor.year}},{year:cursor.year,id:{gt:cursor.id}}]}]:[])]},orderBy:[{year:'desc'},{id:'asc'}],take:limit+1,select:seasonSelect});
  const page=rows.map(row=>seasonProjection(row,seriesCode)),items=page.slice(0,limit),last=items.at(-1);
  return {...flags,series,items,limit,nextCursor:page.length>limit&&last?encodeCursor([1,'SEASONS',seriesCode,last.year,last.id]):null};
 },{isolationLevel:'RepeatableRead'});
}

const stageSelect={id:true,seasonId:true,stageNumber:true,name:true,city:true,date:true,startTimeMsk:true,hostCountryCode:true,eventTimeZone:true,status:true,isDeleted:true,metadata:{select:{kind:true}},hostCountry:{select:{code:true,isEnabled:true}}} as const satisfies Prisma.StageSelect;
type StageRow=Prisma.StageGetPayload<{select:typeof stageSelect}>;
function stageProjection(row:StageRow,seriesCode:string,seasonId:string,startsAt:string|null){
 const kind=row.metadata?.kind??null;
 if(!isId(row.id)||row.seasonId!==seasonId||!isNumber(row.stageNumber)||row.isDeleted!==false||!['PUBLISHED','COMPLETED'].includes(row.status)||typeof row.name!=='string'||!(row.city===null||typeof row.city==='string')||
   (kind!==null&&!['OPENING','REGULAR','FINAL','WINTER_CUP'].includes(kind))||
   (row.hostCountryCode===null?seriesCode!=='RU'||row.hostCountry!==null:!isCountry(row.hostCountryCode)||row.hostCountry?.code!==row.hostCountryCode||row.hostCountry.isEnabled!==true)||
   !(row.date instanceof Date)||!Number.isFinite(row.date.getTime())||!isDateText(row.date.toISOString()))throw inconsistent();
 return {id:row.id,seasonId,seriesCode,stageNumber:row.stageNumber,name:row.name,city:row.city,date:row.date.toISOString(),hostCountryCode:row.hostCountryCode,status:row.status,kind,
   schedule:resolveStageSchedule({date:row.date,startTimeMsk:row.startTimeMsk,hostCountryCode:row.hostCountryCode,eventTimeZone:row.eventTimeZone,startsAt,season:{seriesCode}})};
}
export async function previewPublicCalendar(db:Db,actor:Actor,raw:unknown){
 assertPreview(actor);
 const {seriesCode,seasonId,cursor}=calendarInput(raw),limit=12;
 return db.$transaction(async tx=>{
  await tx.$executeRaw`SET TRANSACTION READ ONLY`;
  await assertFreshScopedCatalogAdmin(tx,actor);
  const series=await readEnabledPreviewSeries(tx,seriesCode);
  const seasonRow=await tx.season.findFirst({where:{AND:[visibleSeasonWhere(seriesCode),{id:seasonId}]},select:seasonSelect});
  if(!seasonRow||seasonRow.id!==seasonId)throw unavailable();
  const season=seasonProjection(seasonRow,seriesCode);
  const where:Prisma.StageWhereInput={AND:[visibleStageWhere(seriesCode),{seasonId,season:visibleSeasonWhere(seriesCode)}]};
  if(cursor&&!await tx.stage.findFirst({where:{AND:[where,{id:cursor.id,date:cursor.date,stageNumber:cursor.stageNumber}]},select:{id:true}}))throw stale();
  const seek:Prisma.StageWhereInput[] = cursor?[{OR:[{date:{gt:cursor.date}},{date:cursor.date,stageNumber:{gt:cursor.stageNumber}},{date:cursor.date,stageNumber:cursor.stageNumber,id:{gt:cursor.id}}]}]:[];
  const rows=await tx.stage.findMany({where:{AND:[where,...seek]},orderBy:[{date:'asc'},{stageNumber:'asc'},{id:'asc'}],take:limit+1,select:stageSelect});
  const ids=rows.map(row=>row.id);
  // PostgreSQL native UTC text is read from the same snapshot. PrismaPg's
  // offset-losing timestamptz decoding is not used for a public schedule.
  const instantRows=ids.length?await tx.$queryRaw<{id:string;startsAt:string|null}[]>`SELECT id, CASE WHEN "startsAt" IS NULL THEN NULL WHEN isfinite("startsAt") AND "startsAt">='0001-01-01T00:00:00Z'::timestamptz AND "startsAt"<'10000-01-01T00:00:00Z'::timestamptz THEN to_char("startsAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') ELSE 'INVALID' END AS "startsAt" FROM "Stage" WHERE "seasonId"=${seasonId} AND "isDeleted"=false AND status IN ('PUBLISHED','COMPLETED') AND id=ANY(${ids}::text[])`:[];
  const byId=new Map(instantRows.map(row=>[row.id,row.startsAt]));
  if(instantRows.length!==ids.length||byId.size!==ids.length||ids.some(id=>!byId.has(id))||instantRows.some(row=>row.startsAt!==null&&typeof row.startsAt!=='string'))throw inconsistent();
  const page=rows.map(row=>stageProjection(row,seriesCode,seasonId,byId.get(row.id)!)),items=page.slice(0,limit),last=items.at(-1);
  return {...flags,series,season,items,limit,nextCursor:page.length>limit&&last?encodeCursor([1,'CALENDAR',seriesCode,seasonId,last.date,last.stageNumber,last.id]):null};
 },{isolationLevel:'RepeatableRead'});
}
