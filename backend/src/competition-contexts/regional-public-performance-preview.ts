import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,Controller,Get,Header,NotFoundException,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {isBassRaceClass} from '../common/bassrace-class';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {assertFreshScopedCatalogAdmin,assertScopedCatalogAdmin} from './scoped-season-catalog-read';
import {readEnabledPreviewSeries} from './scoped-public-read-preview';
import {registeredIsoCountryCodes} from './draft-catalog-validation';

export type PerformanceKind='RESULTS'|'RECORDS';
type Kind=PerformanceKind;
type Actor=AuthenticatedRequest['user'];
type Db=Pick<PrismaService,'$transaction'>;
const invalid=()=>new BadRequestException('Укажите точную серию, сезон, этап и страницу');
const missing=()=>new NotFoundException('Опубликованный этап или предпросмотр не найден');
const conflict=()=>new ConflictException('Невозможно безопасно построить предпросмотр');
const idPattern=/^[A-Za-z0-9_-]{1,128}$/;
export const PERFORMANCE_PAGE_SIZE=50;
const PAGE_SIZE=PERFORMANCE_PAGE_SIZE;

export function readPerformancePreviewInput(value:unknown){
  if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw invalid();
  const d=Object.getOwnPropertyDescriptors(value),keys=Reflect.ownKeys(d);
  if(keys.length!==4||!['seriesCode','seasonId','stageId','page'].every(k=>Object.hasOwn(d,k)&&d[k].enumerable&&Object.hasOwn(d[k],'value')))throw invalid();
  const {seriesCode,seasonId,stageId,page:rawPage}=Object.fromEntries(Object.entries(d).map(([k,v])=>[k,v.value]));
  const page=typeof rawPage==='string'&&/^(?:[1-9]\d{0,4}|100000)$/.test(rawPage)?Number(rawPage):rawPage;
  if(typeof seriesCode!=='string'||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(seriesCode)||
     typeof seasonId!=='string'||!idPattern.test(seasonId)||typeof stageId!=='string'||!idPattern.test(stageId)||
     typeof page!=='number'||!Number.isSafeInteger(page)||page<1||page>100000)throw invalid();
  return {seriesCode,seasonId,stageId,page};
}
export type PerformanceInput=ReturnType<typeof readPerformancePreviewInput>;
type Input=PerformanceInput;
type ClassLabel={classCode:string;className:string;directionName:string};
export type ScoreRow=ClassLabel&{value:string;unit:string;place:number|null;isBest:boolean;isCurrent:boolean};
function checkLabels(row:ClassLabel){
  const valid=(v:unknown)=>typeof v==='string'&&v.trim().length>0&&v.length<=250&&!/[\p{Cc}\p{Cf}]/u.test(v);
  if(!valid(row.classCode)||!valid(row.className)||!valid(row.directionName))throw conflict();
  return {classCode:row.classCode,className:row.className,directionName:row.directionName};
}
export function projectPerformanceRow(row:ScoreRow,kind:Kind){
  const labels=checkLabels(row);
  if(typeof row.value!=='string'||! /^-?(?:0|[1-9]\d{0,6})(?:\.\d{1,3})?$/.test(row.value)||!['DB','MPS','OTHER'].includes(row.unit))throw conflict();
  const common={...labels,value:row.value,unit:row.unit};
  if(kind==='RECORDS'){
    if(typeof row.isCurrent!=='boolean')throw conflict();
    return {...common,isCurrent:row.isCurrent};
  }
  if((row.place!==null&&(!Number.isSafeInteger(row.place)||row.place<0))||typeof row.isBest!=='boolean')throw conflict();
  return {...common,place:row.place,isBest:row.isBest};
}
export function performanceProofFrom(input:Input,kind:Kind,join:Prisma.Sql=Prisma.empty,where:Prisma.Sql=Prisma.empty){
  const {seriesCode,seasonId,stageId}=input;
  const recordJoin=kind==='RECORDS'?Prisma.sql`JOIN "Record" rec ON rec."resultId"=score.id AND rec."classId"=c.id`:Prisma.empty;
  const recordWhere=kind==='RECORDS'?Prisma.sql`
    AND (rec."seriesCode"=${seriesCode} OR (${seriesCode}='RU' AND rec."seriesCode" IS NULL))
    AND (rec."seasonId" IS NULL OR rec."seasonId"=${seasonId})
    AND (rec."stageId" IS NULL OR rec."stageId"=reg."stageId")
    AND (rec."participantId" IS NULL OR rec."participantId"=reg."participantId")
    AND (rec."carId" IS NULL OR rec."carId"=reg."carId")
    AND rec.value=score.value AND rec.unit=score.unit`:Prisma.empty;
  // Independent FK relations do not establish that the class, start number and
  // result belong to the same registration. Prove every edge before counting.
  return Prisma.sql`FROM "Result" score
    JOIN "Registration" reg ON reg.id=score."registrationId"
    JOIN "RegistrationClass" rc ON rc.id=score."registrationClassId" AND rc."registrationId"=reg.id
    JOIN "RegistrationNumber" rn ON rn.id=rc."numberId" AND rn."registrationId"=reg.id AND rn."stageId"=reg."stageId"
    JOIN "Class" c ON c.id=rc."classId" JOIN "Direction" d ON d.id=c."directionId"
    ${recordJoin} ${join}
    WHERE reg."stageId"=${stageId} AND reg.status='ACTIVE'
      AND score."verificationStatus" IN ('NOT_REQUIRED','VERIFIED') AND (NOT score."isHistorical" OR score."verificationStatus"='VERIFIED') ${recordWhere} ${where}`;
}
export const performanceLabels=Prisma.sql`c.code AS "classCode",c.name AS "className",d.name AS "directionName"`;
type RecordClass=ClassLabel&{id:string};
export async function filterRegionalRecordClasses(tx:Prisma.TransactionClient,proof:Prisma.Sql){
  const classes=await tx.$queryRaw<RecordClass[]>(Prisma.sql`SELECT DISTINCT c.id,${performanceLabels} ${proof} LIMIT 1001`);
  return visibleRecordClassFilter(tx,classes);
}
/** Public reads bound classification work independently of the size of an event.
 * Never scan the score/record graph merely to discover distinct class labels. */
export async function filterRegionalRecordClassCatalog(tx:Prisma.TransactionClient){
  const classes=await tx.$queryRaw<RecordClass[]>(Prisma.sql`SELECT c.id,${performanceLabels}
    FROM "Class" c JOIN "Direction" d ON d.id=c."directionId" LIMIT 1001`);
  return visibleRecordClassFilter(tx,classes);
}
async function visibleRecordClassFilter(tx:Prisma.TransactionClient,classes:RecordClass[]){
  if(classes.length>1000)throw conflict();
  const settings=await tx.$queryRaw<{visibility:unknown}[]>`SELECT catalogs->'recordVisibility' AS visibility FROM "SiteSettings" WHERE id='default'`;
  const visibility=settings[0]?.visibility;
  if(visibility!=null&&(typeof visibility!=='object'||Array.isArray(visibility)))throw conflict();
  const visible=classes.filter(row=>{
    checkLabels(row);
    if(typeof row.id!=='string'||!idPattern.test(row.id))throw conflict();
    if(isBassRaceClass({code:row.classCode,name:row.className,direction:{name:row.directionName}}))return false;
    const override=visibility&&Object.hasOwn(visibility,row.id)?(visibility as Record<string,unknown>)[row.id]:undefined;
    return override===undefined||override===true;
  });
  return visible.length?Prisma.sql`AND c.id IN (${Prisma.join(visible.map(r=>r.id))})`:Prisma.sql`AND FALSE`;
}
/** Coherent exact stage proof shared with the separately gated future projection. */
export async function assertPublishedPerformanceStage(tx:Prisma.TransactionClient,{seriesCode,seasonId,stageId}:PerformanceInput){
  await readEnabledPreviewSeries(tx,seriesCode);
    const stage=await tx.$queryRaw<{id:string}[]>`SELECT st.id FROM "Stage" st
      JOIN "Season" s ON s.id=st."seasonId" LEFT JOIN "Country" host ON host.code=st."hostCountryCode"
      WHERE st.id=${stageId} AND s.id=${seasonId}
      AND (s."seriesCode"=${seriesCode} OR (${seriesCode}='RU' AND s."seriesCode" IS NULL))
      AND ((s.status='ACTIVE' AND s."isActive") OR (s.status='ARCHIVED' AND NOT s."isActive"))
      AND st.status IN ('PUBLISHED','COMPLETED') AND NOT st."isDeleted" AND st."resultsPublishedAt" IS NOT NULL
      AND ((st."hostCountryCode" IS NULL AND ${seriesCode}='RU') OR (host.code=st."hostCountryCode" AND host."isEnabled" AND host.code=ANY(${registeredIsoCountryCodes()}::text[])))`;
    if(stage.length!==1||stage[0].id!==stageId)throw missing();
}
/** Central ADMIN-only dry read against actual enabled registry and published
 * stage. Never exposes identities, number IDs, result IDs, vehicle or notes,
 * never changes RU runtime or authorizes public activation. */
export async function readRegionalPerformancePreview(db:Db,actor:Actor,input:unknown,kind:Kind){
  if(process.env.USD_PUBLIC_SCOPE_PREVIEW_RELEASE!=='ISOLATED_PUBLIC_PROJECTION_PREVIEW_V1')throw missing();
  assertScopedCatalogAdmin(actor);
  if(kind!=='RESULTS'&&kind!=='RECORDS')throw invalid();
  const parsed=readPerformancePreviewInput(input),{seriesCode,seasonId,stageId,page}=parsed;
  return db.$transaction(async tx=>{
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    await assertFreshScopedCatalogAdmin(tx,actor);
    await assertPublishedPerformanceStage(tx,parsed);
    const proof=performanceProofFrom(parsed,kind);
    const filter=kind==='RECORDS'?await filterRegionalRecordClasses(tx,proof):Prisma.empty;
    const counts=await tx.$queryRaw<{count:number}[]>(Prisma.sql`SELECT COUNT(*)::int AS count ${proof} ${filter}`);
    const total=counts[0]?.count;
    if(counts.length!==1||!Number.isSafeInteger(total)||total<0)throw conflict();
    const selection=kind==='RECORDS'?Prisma.sql`rec.value::text AS value,rec.unit::text AS unit,rec."isCurrent"`:Prisma.sql`score.value::text AS value,score.unit::text AS unit,score.place,score."isBest"`;
    const order=kind==='RECORDS'?Prisma.sql`rec."isCurrent" DESC,rec."achievedAt" DESC,rec.id`:Prisma.sql`score.place NULLS LAST,score."createdAt",score.id`;
    const offset=(page-1)*PAGE_SIZE;
    const rows=await tx.$queryRaw<ScoreRow[]>(Prisma.sql`SELECT ${performanceLabels},${selection} ${proof} ${filter}
      ORDER BY d."sortOrder",c."sortOrder",c.code,c.id,${order} LIMIT ${PAGE_SIZE} OFFSET ${offset}`);
    if(rows.length!==Math.min(PAGE_SIZE,Math.max(0,total-offset)))throw conflict();
    return {version:1,capability:'READ_ONLY_REGIONAL_PERFORMANCE_PREVIEW' as const,readOnly:true as const,activationAuthorized:false as const,kind,seriesCode,seasonId,stageId,items:rows.map(row=>projectPerformanceRow(row,kind)),pagination:{page,limit:PAGE_SIZE,total,pages:Math.ceil(total/PAGE_SIZE)}};
  },{isolationLevel:'RepeatableRead'});
}

@Controller('competition-contexts/admin/public-read-preview')
export class RegionalPublicPerformancePreviewController {
  constructor(private readonly prisma:PrismaService){}
  @Roles('ADMIN')
  @Header('Cache-Control','private, no-store, max-age=0')
  @Get('results')
  results(@Req() req:AuthenticatedRequest,@Query() query:unknown){
    return readRegionalPerformancePreview(this.prisma,req.user,query,'RESULTS');
  }
  @Roles('ADMIN')
  @Header('Cache-Control','private, no-store, max-age=0')
  @Get('records')
  records(@Req() req:AuthenticatedRequest,@Query() query:unknown){
    return readRegionalPerformancePreview(this.prisma,req.user,query,'RECORDS');
  }
}
