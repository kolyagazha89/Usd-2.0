import {BadRequestException,Controller,Get,Header,NotFoundException,ConflictException,Query} from '@nestjs/common';
import {Public} from '../auth/public.decorator';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {mayPublish,publicationVersion,PUBLICATION_BLANK_PATTERN} from '../participants/publication-consent';
import {assertPublishedPerformanceStage,filterRegionalRecordClassCatalog,performanceLabels,performanceProofFrom,projectPerformanceRow,readPerformancePreviewInput,PERFORMANCE_PAGE_SIZE,type PerformanceKind,type ScoreRow} from './regional-public-performance-preview';

export const PERFORMANCE_MAX_PUBLIC_PAGE=20;
const RELEASE='ISOLATED_PUBLIC_CONSENTED_PERFORMANCE_READ_V1';
const missing=()=>new NotFoundException('Региональная витрина результатов недоступна');
const conflict=()=>new ConflictException('Региональная витрина результатов требует сверки');
const scopeCode=/^[A-Z][A-Z0-9_-]{1,31}$/;
const documentRegex='^publication-v[^@]+@(legal-document-photoProfileConsent-[A-Za-z0-9-]+)$';
/** No production config is introduced. Exact separate scope allowlist has no
 * wildcard, implicit RU, or dependence on administrative preview permission. */
export function publicPerformanceAllowed(seriesCode:string){
 if(process.env.USD_VENUE_LAN_MODE==='true'||process.env.USD_PUBLIC_PERFORMANCE_RELEASE!==RELEASE)return false;
 const raw=process.env.USD_PUBLIC_PERFORMANCE_SERIES_CODES;
 if(!raw||raw.length>2048)return false;
 const codes=raw.split(',');
 return codes.length<=64&&codes.every(code=>scopeCode.test(code)&&code!=='RU')&&new Set(codes).size===codes.length&&codes.includes(seriesCode);
}
type ConsentScoreRow=ScoreRow&{firstName:string;lastName:string;isPublic:boolean;publicationConsent:unknown;publicationConsentAt:Date|null;publicationConsentVersion:string|null;publicationRestrictions:string|null};
// Exact Unicode Cc/Cf set supported by Node, excluding NUL (PostgreSQL text
// cannot contain it). Regression test compares every Unicode scalar with the
// runtime regex, forcing a review if Unicode tables change.
const forbiddenNameRanges=[[0x1,0x1f],[0x7f,0x9f],[0xad,0xad],[0x600,0x605],[0x61c,0x61c],[0x6dd,0x6dd],[0x70f,0x70f],[0x890,0x891],[0x8e2,0x8e2],[0x180e,0x180e],[0x200b,0x200f],[0x202a,0x202e],[0x2060,0x2064],[0x2066,0x206f],[0xfeff,0xfeff],[0xfff9,0xfffb],[0x110bd,0x110bd],[0x110cd,0x110cd],[0x13430,0x1343f],[0x1bca0,0x1bca3],[0x1d173,0x1d17a],[0xe0001,0xe0001],[0xe0020,0xe007f]];
export const PUBLIC_PERFORMANCE_FORBIDDEN_NAME_CHARS=forbiddenNameRanges.map(([lo,hi])=>Array.from({length:hi-lo+1},(_,i)=>String.fromCodePoint(lo+i)).join('')).join('');
const nonSupplementaryPattern='[^'+String.fromCodePoint(0x10000)+'-'+String.fromCodePoint(0x10ffff)+']';
const name=(value:unknown)=>typeof value==='string'&&value.trim().length>0&&value.length<=160&&!/[\p{Cc}\p{Cf}]/u.test(value);
function nameWhere(column:Prisma.Sql){
 // Match the JS UTF-16 limit: a supplementary scalar has two code units.
 return Prisma.sql`${column} !~ ${PUBLICATION_BLANK_PATTERN}
   AND translate(${column},${PUBLIC_PERFORMANCE_FORBIDDEN_NAME_CHARS},'')=${column}
   AND char_length(${column})+char_length(regexp_replace(${column} COLLATE "C",${nonSupplementaryPattern},'','g'))<=160`;
}
function consentedProject(row:ConsentScoreRow,kind:PerformanceKind,version:string){
 if(!name(row.firstName)||!name(row.lastName)||!mayPublish(row,'identity',version)||!mayPublish(row,'results',version))throw conflict();
 return {...projectPerformanceRow(row,kind),athlete:{firstName:row.firstName,lastName:row.lastName}};
}
/** This is a consented, PARTIAL result display rather than an official
 * leaderboard. No counts of omitted rows, no linkable identifiers, no routes
 * for participants, full archive, championships or live operations. */
export async function readPublicRegionalPerformance(db:Pick<PrismaService,'$transaction'>,input:unknown,kind:PerformanceKind){
 if(process.env.USD_VENUE_LAN_MODE==='true'||process.env.USD_PUBLIC_PERFORMANCE_RELEASE!==RELEASE)throw missing();
 if(kind!=='RESULTS'&&kind!=='RECORDS')throw missing();
 const parsed=readPerformancePreviewInput(input),{seriesCode,seasonId,stageId,page}=parsed;
 if(!publicPerformanceAllowed(seriesCode))throw missing();
 if(page>PERFORMANCE_MAX_PUBLIC_PAGE)throw new BadRequestException('Доступно не более 20 страниц региональной витрины');
 return db.$transaction(async tx=>{
  await tx.$executeRaw`SET TRANSACTION READ ONLY`;
  await tx.$executeRaw`SET LOCAL statement_timeout='2s'`;
  await assertPublishedPerformanceStage(tx,parsed);
  const settings=await tx.siteSettings.findUnique({where:{id:'default'},select:{legal:true}});
  const version=publicationVersion(settings?.legal),document=version?.match(new RegExp(documentRegex))?.[1];
  // Public display requires the separately approved active document. Nothing
  // is disclosed on missing or malformed legal evidence.
  if(!version||!document)throw missing();
  const join=Prisma.sql`JOIN "Participant" person ON person.id=reg."participantId"`;
  // Apply current identity AND results consent, not profile visibility alone.
  // PostgreSQL exact JSON booleans; version matching mirrors mayPublish.
  // Filter BEFORE totals/pages and record class visibility, so excluded
  // participants do not contribute even anonymous measurements or counts.
  const consent=Prisma.sql`AND person."isPublic"=true AND person."publicationConsentAt" IS NOT NULL
    AND coalesce(person."publicationRestrictions",'') ~ ${PUBLICATION_BLANK_PATTERN}
    AND jsonb_typeof(person."publicationConsent")='object'
    AND person."publicationConsent"->'identity'='true'::jsonb
    AND person."publicationConsent"->'results'='true'::jsonb
    AND substring(person."publicationConsentVersion" FROM ${documentRegex})=${document}
    AND ${nameWhere(Prisma.sql`person."firstName"`)} AND ${nameWhere(Prisma.sql`person."lastName"`)}
    AND NOT EXISTS(SELECT 1 FROM "ParticipantMergeRedirect" gone WHERE gone."sourceId"=person.id)`;
  const proof=performanceProofFrom(parsed,kind,join,consent);
  // The capped global class registry is much smaller than the event graph.
  const filter=kind==='RECORDS'?await filterRegionalRecordClassCatalog(tx):Prisma.empty;
  const selection=kind==='RECORDS'?Prisma.sql`rec.value::text AS value,rec.unit::text AS unit,rec."isCurrent"`:Prisma.sql`score.value::text AS value,score.unit::text AS unit,score.place,score."isBest"`;
  const order=kind==='RECORDS'?Prisma.sql`rec."isCurrent" DESC,rec."achievedAt" DESC,rec.id`:Prisma.sql`score.place NULLS LAST,score."createdAt",score.id`;
  const offset=(page-1)*PERFORMANCE_PAGE_SIZE;
  const rows=await tx.$queryRaw<ConsentScoreRow[]>(Prisma.sql`SELECT ${performanceLabels},${selection},
    person."firstName",person."lastName",person."isPublic",person."publicationConsent",person."publicationConsentAt",person."publicationConsentVersion",person."publicationRestrictions"
    ${proof} ${filter} ORDER BY d."sortOrder",c."sortOrder",c.code,c.id,${order} LIMIT ${PERFORMANCE_PAGE_SIZE+1} OFFSET ${offset}`);
  if(rows.length>PERFORMANCE_PAGE_SIZE+1)throw conflict();
  const extra=rows.length>PERFORMANCE_PAGE_SIZE;
  const items=rows.map(row=>consentedProject(row,kind,version)).slice(0,PERFORMANCE_PAGE_SIZE);
  return {version:1,capability:'PUBLIC_CONSENTED_PERFORMANCE_PARTIAL_V1' as const,readOnly:true as const,publicActivationAuthorized:false as const,registrationAuthorized:false as const,officialProtocol:false as const,complete:false as const,storedPlacementNotRecomputed:true as const,kind,seriesCode,seasonId,stageId,items,pagination:{page,limit:PERFORMANCE_PAGE_SIZE,hasMore:extra&&page<PERFORMANCE_MAX_PUBLIC_PAGE,windowLimitReached:extra&&page===PERFORMANCE_MAX_PUBLIC_PAGE}};
 },{isolationLevel:'RepeatableRead',maxWait:1000,timeout:5000});
}

/** Optional future route registration; both exact gates still default OFF. */
@Controller('competition-contexts/public/performance-v1')
export class PublicRegionalPerformanceReadController {
 constructor(private readonly prisma:PrismaService){}
 @Public()
 @Header('Cache-Control','private, no-store, max-age=0')
 @Get('results')
 results(@Query() input:unknown){return readPublicRegionalPerformance(this.prisma,input,'RESULTS');}
 @Public()
 @Header('Cache-Control','private, no-store, max-age=0')
 @Get('records')
 records(@Query() input:unknown){return readPublicRegionalPerformance(this.prisma,input,'RECORDS');}
}
