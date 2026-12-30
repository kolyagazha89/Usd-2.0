import {BadRequestException,ConflictException,ForbiddenException,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {russianSeasonWhere} from '../common/sporting-scope';

type Actor=AuthenticatedRequest['user'];
type Db=Pick<PrismaService,'$transaction'>;
const yearFields=['seriesCode','year'] as const;
function invalidInput():never{
 throw new BadRequestException({code:'SPORT_SEASON_PREFLIGHT_INVALID',message:'Укажите точный код спортивной серии и год'});
}
export function readSeasonYearPreflightInput(input:unknown):{seriesCode:string;year:number}{
 if(!input||typeof input!=='object'||Array.isArray(input))invalidInput();
 const row=input as Record<string,unknown>;
 const keys=Object.keys(row);
 if(keys.length!==yearFields.length||!yearFields.every(key=>Object.hasOwn(row,key)))invalidInput();
 const {seriesCode,year}=row;
 if(typeof seriesCode!=='string'||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(seriesCode)||
    typeof year!=='number'||!Number.isInteger(year)||year<2000||year>3000)invalidInput();
 return {seriesCode,year};
}
function adminDenied():never{
 throw new ForbiddenException('Проверка сезона доступна только центральному ADMIN');
}
function assertClaim(actor:Actor|undefined){
 if(process.env.USD_VENUE_LAN_MODE==='true'||!actor||actor.role!=='ADMIN'||actor.sportAuthorityMode!=='LEGACY_RU'||typeof actor.sub!=='string'||!actor.sub.trim())adminDenied();
}
function invalidSeries():never{
 throw new ConflictException({code:'SPORT_SEASON_SERIES_INVALID',message:'Спортивная серия не соответствует каталогу стран'});
}
export type SeasonYearPreflightStatus='EXACT_SCOPE_CONFLICT'|'GLOBAL_YEAR_CONTRACT_REQUIRED'|'FOREIGN_DRAFT_WRITES_NOT_ENABLED'|'RU_AVAILABLE';
type IndexEvidence={globalKey:boolean;normalizedKey:boolean};
type SeasonIndexRow={
 name:string;method:string;definition:string;unique:boolean;primary:boolean;live:boolean;valid:boolean;ready:boolean;
 keyCount:number;attributeCount:number;key1:string;key2:string|null;expression:string|null;predicate:string|null;
 firstKeyYear:boolean;secondKeyYear:boolean;firstKeyExpression:boolean;
};
function schemaNotReady():never{
 throw new ServiceUnavailableException({code:'SPORT_SEASON_YEAR_SCHEMA_NOT_READY',message:'Индекс спортивных сезонов ещё не готов'});
}
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const booleans=['unique','primary','live','valid','ready','firstKeyYear','secondKeyYear','firstKeyExpression'] as const;
const nullableText=(v:unknown)=>v===null||typeof v==='string'&&v.length>0&&v.length<=4096;
function readIndexRow(value:unknown):SeasonIndexRow{
 if(!record(value)||typeof value.name!=='string'||!value.name||value.name.length>64||typeof value.method!=='string'||!value.method||typeof value.definition!=='string'||!value.definition||value.definition.length>8192||
  !booleans.every(key=>typeof value[key]==='boolean')||
  typeof value.keyCount!=='number'||!Number.isInteger(value.keyCount)||value.keyCount<1||
  typeof value.attributeCount!=='number'||!Number.isInteger(value.attributeCount)||value.attributeCount<value.keyCount||
  typeof value.key1!=='string'||!value.key1||!nullableText(value.key2)||!nullableText(value.expression)||!nullableText(value.predicate)||
  (value.keyCount===1?value.key2!==null:value.key2===null))schemaNotReady();
 return value as SeasonIndexRow;
}
const expectedCoalesce=(text:string|null)=>typeof text==='string'&&/^\s*COALESCE\(\s*"seriesCode"\s*,\s*'RU'\s*::\s*character\s+varying\s*\)\s*$/.test(text);
const plain=(r:SeasonIndexRow)=>r.method==='btree'&&r.unique&&r.live&&r.valid&&r.ready&&r.predicate===null&&r.attributeCount===r.keyCount;
const singleColumn=(r:SeasonIndexRow,key:string)=>plain(r)&&r.keyCount===1&&r.key1===key&&r.expression===null&&!r.firstKeyExpression&&!r.secondKeyYear;
const globalYear=(r:SeasonIndexRow)=>singleColumn(r,'year')&&r.firstKeyYear&&!r.primary&&/\bUSING btree\s*\(year\)\s*$/.test(r.definition);
const primaryId=(r:SeasonIndexRow)=>singleColumn(r,'id')&&r.primary&&!r.firstKeyYear&&/\bUSING btree\s*\(id\)\s*$/.test(r.definition);
const legacyId=(r:SeasonIndexRow)=>singleColumn(r,'"legacyId"')&&!r.primary&&!r.firstKeyYear&&/\bUSING btree\s*\("legacyId"\)\s*$/.test(r.definition);
const normalizedYear=(r:SeasonIndexRow)=>plain(r)&&!r.primary&&r.keyCount===2&&r.firstKeyExpression&&!r.firstKeyYear&&r.secondKeyYear&&r.key2==='year'&&expectedCoalesce(r.key1)&&expectedCoalesce(r.expression)&&/\bUSING btree\s*\(\s*COALESCE\(\s*"seriesCode"\s*,\s*'RU'\s*::\s*character\s+varying\s*\)\s*,\s*year\s*\)\s*$/.test(r.definition);
/** Deparser evidence, not merely an index name. Unknown unique constraints
 * fail closed; an alternate/renamed plain year uniqueness still blocks. */
export function readSeasonIndexEvidence(input:unknown):IndexEvidence{
 if(!Array.isArray(input)||!input.length||input.length>128)schemaNotReady();
 const names=new Set<string>();let globalKey=false,normalizedKey=false;
 for(const raw of input){
  const row=readIndexRow(raw);
  if(names.has(row.name))schemaNotReady();names.add(row.name);
  if(row.name==='Season_effectiveSeries_year_key'){
   if(!normalizedYear(row))schemaNotReady();
   normalizedKey=true;continue;
  }
  if(row.name==='Season_year_key'&&!globalYear(row))schemaNotReady();
  if(row.name==='Season_pkey'&&!primaryId(row))schemaNotReady();
  if(row.name==='Season_legacyId_key'&&!legacyId(row))schemaNotReady();
  if(!row.unique)continue;
  if(globalYear(row)){globalKey=true;continue;}
  if(primaryId(row)||legacyId(row))continue;
  // A partial, expression, INCLUDE, malformed or unexpected unique index
  // cannot be silently interpreted as "global year uniqueness absent".
  schemaNotReady();
 }
 if(!normalizedKey)schemaNotReady();
 return {globalKey,normalizedKey};
}

/** Actual catalog evidence shared with disposable PG18 contract fixture. */
export async function inspectSeasonYearIndexes(tx:Pick<Prisma.TransactionClient,'$queryRaw'>):Promise<IndexEvidence>{
  const indexRows=await tx.$queryRaw<unknown[]>`
   SELECT i.relname AS name,am.amname AS method,x.indisunique AS "unique",x.indisprimary AS "primary",
    x.indislive AS live,x.indisvalid AS valid,x.indisready AS ready,
    x.indnkeyatts::int AS "keyCount",x.indnatts::int AS "attributeCount",
    pg_catalog.pg_get_indexdef(x.indexrelid) AS definition,pg_catalog.pg_get_indexdef(x.indexrelid,1,true) AS key1,
    CASE WHEN x.indnkeyatts>1 THEN pg_catalog.pg_get_indexdef(x.indexrelid,2,true) END AS key2,
    pg_catalog.pg_get_expr(x.indexprs,x.indrelid,true) AS expression,pg_catalog.pg_get_expr(x.indpred,x.indrelid,true) AS predicate,
    COALESCE(x.indkey[0]=y.attnum,false) AS "firstKeyYear",
    COALESCE(x.indkey[1]=y.attnum,false) AS "secondKeyYear",
    COALESCE(x.indkey[0]=0,false) AS "firstKeyExpression"
   FROM pg_catalog.pg_index x JOIN pg_catalog.pg_class i ON i.oid=x.indexrelid JOIN pg_catalog.pg_am am ON am.oid=i.relam
   JOIN pg_catalog.pg_attribute y ON y.attrelid=x.indrelid AND y.attname='year' AND NOT y.attisdropped
   WHERE x.indrelid=pg_catalog.to_regclass('public."Season"')
   ORDER BY i.relname
  `;
 return readSeasonIndexEvidence(indexRows);
}

/**
 * Read-only administrative capability. Not a draft create or approval.
 * No global year reservation: a non-RU unused year is blocked while the
 * legacy global key exists, because reserving it would prevent future RU
 * creation. Removal of that key alone does not grant foreign draft writes.
 */
export async function preflightSeasonYear(db:Db,actor:Actor,body:unknown){
 assertClaim(actor);
 const input=readSeasonYearPreflightInput(body);
 return db.$transaction(async tx=>{
  // A consistent read-only snapshot of actual identity, registry and both
  // index facts. No audit insert, advisory mutex, row write or fake draft.
  await tx.$executeRaw`SET TRANSACTION READ ONLY`;
  const currentActor=await tx.user.findUnique({where:{id:actor.sub},select:{id:true,role:true,sportAuthorityMode:true,isActive:true,emailVerifiedAt:true}});
  if(currentActor?.id!==actor.sub||currentActor.role!=='ADMIN'||currentActor.sportAuthorityMode!=='LEGACY_RU'||!currentActor.isActive||!currentActor.emailVerifiedAt)adminDenied();
  const series=await tx.competitionSeries.findUnique({where:{code:input.seriesCode},select:{code:true,kind:true,countryCode:true,isEnabled:true,country:{select:{code:true,isEnabled:true}}}});
  if(!series||series.code!==input.seriesCode)throw new NotFoundException('Спортивная серия не найдена');
  if(series.kind==='NATIONAL'){
   if(!series.country||series.countryCode!==series.country.code||!/^[A-Z]{2}$/.test(series.country.code)||series.code==='INT')invalidSeries();
  }else if(series.kind==='INTERNATIONAL'){
   if(series.countryCode!==null||series.country!==null||series.code==='RU')invalidSeries();
  }else invalidSeries();
  if(series.code==='RU'&&(series.kind!=='NATIONAL'||series.countryCode!=='RU'||!series.isEnabled||!series.country?.isEnabled))invalidSeries();

  const scopes:Prisma.SeasonWhereInput=input.seriesCode==='RU'?russianSeasonWhere():{seriesCode:input.seriesCode};
  const exact=await tx.season.findMany({where:{year:input.year,...scopes},select:{id:true,year:true,seriesCode:true,status:true,isActive:true},take:2});
  if(exact.length>1)throw new ConflictException({code:'SPORT_SEASON_YEAR_AMBIGUOUS',message:'Год соответствует нескольким сезонам выбранной серии'});
  // Explicit NULL branch matters for foreign scopes: SQL "not equal" alone
  // does not match the legacy RU NULL value.
  const other:Prisma.SeasonWhereInput=input.seriesCode==='RU'?{AND:[{seriesCode:{not:'RU'}},{seriesCode:{not:null}}]}:{OR:[{seriesCode:null},{seriesCode:{not:input.seriesCode}}]};
  const occupiedByOtherSeries=Boolean(await tx.season.findFirst({where:{year:input.year,...other},select:{id:true}}));
  const indexes=await inspectSeasonYearIndexes(tx);
  let status:SeasonYearPreflightStatus;
  if(exact.length)status='EXACT_SCOPE_CONFLICT';
  else if(indexes.globalKey&&(input.seriesCode!=='RU'||occupiedByOtherSeries))status='GLOBAL_YEAR_CONTRACT_REQUIRED';
  else if(input.seriesCode!=='RU')status='FOREIGN_DRAFT_WRITES_NOT_ENABLED';
  else status='RU_AVAILABLE';
  return {version:1,capability:'READ_ONLY_SEASON_YEAR_PREFLIGHT' as const,status,seriesCode:series.code,seriesKind:series.kind,countryCode:series.countryCode,
   seriesEnabled:series.isEnabled,countryEnabled:series.country?.isEnabled??null,year:input.year,occupiedByOtherSeries,
   exactSeason:exact[0]?{id:exact[0].id,year:exact[0].year,seriesCode:exact[0].seriesCode??'RU',status:exact[0].status,isActive:exact[0].isActive}:null,
   globalYearKeyPresent:indexes.globalKey,normalizedYearKeyPresent:indexes.normalizedKey,
   createAuthorized:false,foreignDraftWritesEnabled:false,readOnly:true as const};
 },{isolationLevel:'RepeatableRead'});
}
