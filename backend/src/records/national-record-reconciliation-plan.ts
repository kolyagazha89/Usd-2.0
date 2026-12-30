import {isProxy} from 'node:util/types';
import {BadRequestException,NotFoundException,ConflictException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {assertScopedCatalogAdmin,assertFreshScopedCatalogAdmin} from '../competition-contexts/scoped-season-catalog-read';
import {draftCountryCode,registeredIsoCountryCodes} from '../competition-contexts/draft-catalog-validation';
import {isRecordClassExcluded} from './record-publication';

/** Validation only, never a record writer, grant, route or public projection. */
export const NATIONAL_RECORD_PLAN_GATE='USD_NATIONAL_RECORD_RECONCILIATION_PREVIEW';
export const NATIONAL_RECORD_PLAN_GATE_VALUE='ISOLATED_NATIONAL_RECORD_PLAN_V1';
const limit=5000;
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)&&v.trim()===v;
const series=(v:unknown):v is string=>typeof v==='string'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(v)&&v.trim()===v&&v!=='RU'&&v!=='INT';
const iso=(v:unknown):v is string=>{try{return typeof v==='string'&&draftCountryCode(v)===v&&v!=='RU';}catch{return false;}};
const unit=(v:unknown):v is string=>typeof v==='string'&&['DB','MPS','OTHER'].includes(v);
const decimal=(v:unknown):v is string=>typeof v==='string'&&/^-?(?:0|[1-9]\d{0,6})(?:\.\d{1,3})?$/.test(v);
const unavailable=()=>new NotFoundException('Предпросмотр национального рекорда недоступен');
const invalid=()=>new BadRequestException('Укажите точный этап и класс');
const conflict=()=>new ConflictException('Данные рекорда требуют сверки');
type Actor=AuthenticatedRequest['user'];type Db=Pick<PrismaService,'$transaction'>;type Tx=Prisma.TransactionClient;
type Anchor={stageId:string;seasonId:string;classId:string;seriesCode:string;countryCode:string;classCode:string;className:string;directionName:string;classUnit:string};
type Candidate={id:string;stageId:string;seasonId:string;value:string;unit:string;canonical:boolean;writerEligible:boolean;publishedEligible:boolean;isBest:boolean};
type RecordRow={id:string;resultId:string|null;coherent:boolean;isCurrent:boolean;isManualOverride:boolean;refresh:boolean};
type Diff={winner:{resultId:string;stageId:string;seasonId:string;value:string;unit:string;manual:boolean}|null;recordAction:{kind:'CREATE'|'SET_CURRENT'|'UPDATE_CURRENT'|'KEEP_CURRENT';recordId:string|null;resultId:string}|null;clearCurrentRecordIds:string[];clearManualOverrideRecordIds:string[];clearBestResultIds:string[];setBestResultId:string|null};
const mandatory=['NATIONAL_RECORD_WRITER_NOT_RELEASED','FORMAT_SANCTIONS_SCOPE_NOT_APPROVED','PUBLICATION_AND_MANUAL_RECORD_POLICY_NOT_APPROVED','CROSS_ROUTE_LOCK_AND_DURABLE_RECEIPT_NOT_INSTALLED'] as const;
function exact(value:unknown,keys:readonly string[]){if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))return null;const d=Object.getOwnPropertyDescriptors(value);if(Reflect.ownKeys(d).length!==keys.length||keys.some(k=>!Object.hasOwn(d,k)||!d[k].enumerable||!Object.hasOwn(d[k],'value')))return null;return Object.fromEntries(keys.map(k=>[k,d[k].value]));}
function readInput(v:unknown){const r=exact(v,['stageId','classId']);if(!r||!id(r.stageId)||!id(r.classId))throw invalid();return {stageId:r.stageId,classId:r.classId};}
function anchor(v:unknown):Anchor|null{const a=exact(v,['stageId','seasonId','classId','seriesCode','countryCode','classCode','className','directionName','classUnit']);if(!a||!id(a.stageId)||!id(a.seasonId)||!id(a.classId)||!series(a.seriesCode)||!iso(a.countryCode)||!unit(a.classUnit)||![a.classCode,a.className,a.directionName].every(v=>typeof v==='string'&&v.trim().length>0&&v.length<=250&&!/[\p{Cc}\p{Cf}]/u.test(v)))return null;return a as Anchor;}
function candidate(v:unknown):Candidate|null{const r=exact(v,['id','stageId','seasonId','value','unit','canonical','writerEligible','publishedEligible','isBest']);if(!r||!id(r.id)||!id(r.stageId)||!id(r.seasonId)||!decimal(r.value)||!unit(r.unit)||![r.canonical,r.writerEligible,r.publishedEligible,r.isBest].every(v=>typeof v==='boolean')||r.publishedEligible===true&&r.writerEligible!==true)return null;return r as Candidate;}
function record(v:unknown):RecordRow|null{const r=exact(v,['id','resultId','coherent','isCurrent','isManualOverride','refresh']);if(!r||!id(r.id)||r.resultId!==null&&!id(r.resultId)||![r.coherent,r.isCurrent,r.isManualOverride,r.refresh].every(v=>typeof v==='boolean'))return null;return r as RecordRow;}
function compareDecimal(a:string,b:string){const convert=(v:string)=>{const neg=v.startsWith('-'),[whole,part='']=v.replace(/^-/,'').split('.');return (BigInt(whole)*1000n+BigInt(part.padEnd(3,'0')))*(neg?-1n:1n);};const x=convert(a),y=convert(b);return x>y?1:x<y?-1:0;}
/** Compute net expected flag changes, never executable mutations. Source
 * ordering comes from exact PostgreSQL numeric DESC/date/createdAt/id order. */
function diff(rows:Candidate[],records:RecordRow[],eligible:(r:Candidate)=>boolean):Diff{
 const manual=records.find(r=>r.isCurrent&&r.isManualOverride&&r.resultId!==null),manualWinner=manual?rows.find(r=>r.id===manual.resultId&&eligible(r)):undefined;
 const winner=manualWinner??rows.find(eligible),existing=winner?records.find(r=>r.resultId===winner.id):undefined;
 return {winner:winner?{resultId:winner.id,stageId:winner.stageId,seasonId:winner.seasonId,value:winner.value,unit:winner.unit,manual:!!manualWinner}:null,
  recordAction:winner?{kind:!existing?'CREATE':existing.refresh?'UPDATE_CURRENT':!existing.isCurrent?'SET_CURRENT':'KEEP_CURRENT',recordId:existing?.id??null,resultId:winner.id}:null,
  clearCurrentRecordIds:records.filter(r=>r.isCurrent&&r.id!==existing?.id).map(r=>r.id).sort(),
  clearManualOverrideRecordIds:records.filter(r=>r.isManualOverride&&((r.isCurrent&&r.id!==existing?.id)||r.id===existing?.id&&!manualWinner)).map(r=>r.id).sort(),
  clearBestResultIds:rows.filter(r=>r.isBest&&r.id!==winner?.id).map(r=>r.id).sort(),setBestResultId:winner&&!winner.isBest?winner.id:null};
}
export function calculateNationalRecordPlan(scopeValue:unknown,rawCandidates:unknown,rawRecords:unknown){
 const scope=anchor(scopeValue);
 const base={status:'HOLD' as const,capability:'EXACT_NATIONAL_RECORD_RECONCILIATION_PREVIEW' as const,readOnly:true as const,writeAuthorized:false as const,activationAuthorized:false as const,stageId:scope?.stageId??null,classId:scope?.classId??null,seriesCode:scope?.seriesCode??null,countryCode:scope?.countryCode??null};
 const blocked=(reason:string)=>({...base,blockers:[reason,...mandatory],writerParity:null,publishedOnly:null});
 if(!scope)return blocked('SCOPE_INVALID');
 if(isRecordClassExcluded({code:scope.classCode,name:scope.className,direction:{name:scope.directionName}}))return blocked('BASSRACE_EXCLUDED');
 if(!Array.isArray(rawCandidates)||!Array.isArray(rawRecords)||rawCandidates.length>limit||rawRecords.length>limit)return blocked('PAIR_TOO_LARGE_OR_INVALID');
 const rows=rawCandidates.map(candidate),records=rawRecords.map(record);
 if(rows.some(r=>!r||!r.canonical||r.unit!==scope.classUnit)||records.some(r=>!r||!r.coherent))return blocked('CONTRADICTORY_PROVENANCE');
 const c=rows as Candidate[],rr=records as RecordRow[],ids=new Set(c.map(r=>r.id));
 if(ids.size!==c.length||new Set(rr.map(r=>r.id)).size!==rr.length||new Set(rr.filter(r=>r.resultId!==null).map(r=>r.resultId)).size!==rr.filter(r=>r.resultId!==null).length||rr.some(r=>r.resultId!==null&&!ids.has(r.resultId))||c.some((r,i)=>i>0&&compareDecimal(c[i-1].value,r.value)<0))return blocked('INCONSISTENT_PAIR');
 if(rr.some(r=>r.isCurrent&&r.resultId===null))return blocked('DETACHED_CURRENT_RECORD_REQUIRES_REVIEW');
 if(rr.filter(r=>r.isCurrent&&r.isManualOverride).length>1)return blocked('MULTIPLE_MANUAL_CURRENT_RECORDS');
 const writerParity=diff(c,rr,r=>r.writerEligible),publishedOnly=diff(c,rr,r=>r.publishedEligible);
 const extra=writerParity.winner?.resultId!==publishedOnly.winner?.resultId?['PUBLICATION_ELIGIBILITY_CHANGES_WINNER']:[];
 return {...base,blockers:[...extra,...mandatory],writerParity,publishedOnly};
}

async function preflight(tx:Tx,{stageId,classId}:ReturnType<typeof readInput>){
 const rows=await tx.$queryRaw<Anchor[]>`SELECT st.id AS "stageId",se.id AS "seasonId",cl.id AS "classId",cs.code AS "seriesCode",c.code AS "countryCode",cl.code AS "classCode",cl.name AS "className",d.name AS "directionName",cl.unit::text AS "classUnit" FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" JOIN "CompetitionSeries" cs ON cs.code=se."seriesCode" JOIN "Country" c ON c.code=cs."countryCode" JOIN "Country" host ON host.code=st."hostCountryCode" JOIN "StageClass" sc ON sc."stageId"=st.id JOIN "Class" cl ON cl.id=sc."classId" JOIN "Direction" d ON d.id=cl."directionId" WHERE st.id=${stageId} AND cl.id=${classId} AND cs.kind='NATIONAL' AND cs.code NOT IN ('RU','INT') AND cs."isEnabled" AND c."isEnabled" AND host."isEnabled" AND host.code=ANY(${registeredIsoCountryCodes()}::text[]) AND NOT st."isDeleted" AND st.status IN ('PUBLISHED','COMPLETED') AND st."resultsPublishedAt" IS NOT NULL AND ((se.status='ACTIVE' AND se."isActive") OR (se.status='ARCHIVED' AND NOT se."isActive"))`;
 const target=rows.length===1?anchor(rows[0]):null;if(!target||target.stageId!==stageId||target.classId!==classId)throw unavailable();return target;
}
/** Two-key record pair mutex compatible with the RU RecordService namespace.
 * ReadCommitted and one post-lock statement are intentional: a Serializable or
 * RepeatableRead snapshot taken before waiting can miss a newly committed score. */
export async function planNationalRecordReconciliation(db:Db,actor:Actor,input:unknown){
 if(process.env[NATIONAL_RECORD_PLAN_GATE]!==NATIONAL_RECORD_PLAN_GATE_VALUE)throw unavailable();assertScopedCatalogAdmin(actor);const request=readInput(input);
 return db.$transaction(async tx=>{
  await tx.$executeRaw`SET TRANSACTION READ ONLY`;await tx.$executeRaw`SET LOCAL lock_timeout='3000ms'`;await tx.$executeRaw`SET LOCAL statement_timeout='8000ms'`;
  await assertFreshScopedCatalogAdmin(tx,actor);const target=await preflight(tx,request);
  if(isRecordClassExcluded({code:target.classCode,name:target.className,direction:{name:target.directionName}}))return calculateNationalRecordPlan(target,[],[]);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'usd-record:'+target.seriesCode}),hashtext(${target.classId}))`;
  const rows=await tx.$queryRaw<{anchor:unknown;candidates:unknown;records:unknown}[]>`
 WITH anchor AS (
  SELECT st.id AS "stageId",se.id AS "seasonId",cl.id AS "classId",cs.code AS "seriesCode",c.code AS "countryCode",cl.code AS "classCode",cl.name AS "className",d.name AS "directionName",cl.unit::text AS "classUnit"
  FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" JOIN "CompetitionSeries" cs ON cs.code=se."seriesCode" JOIN "Country" c ON c.code=cs."countryCode" JOIN "Country" host ON host.code=st."hostCountryCode" JOIN "StageClass" sc ON sc."stageId"=st.id JOIN "Class" cl ON cl.id=sc."classId" JOIN "Direction" d ON d.id=cl."directionId"
  WHERE st.id=${target.stageId} AND cl.id=${target.classId} AND cs.code=${target.seriesCode} AND c.code=${target.countryCode} AND cs.kind='NATIONAL' AND cs."isEnabled" AND c."isEnabled" AND host."isEnabled" AND host.code=ANY(${registeredIsoCountryCodes()}::text[]) AND NOT st."isDeleted" AND st.status IN ('PUBLISHED','COMPLETED') AND st."resultsPublishedAt" IS NOT NULL AND ((se.status='ACTIVE' AND se."isActive") OR (se.status='ARCHIVED' AND NOT se."isActive"))
  AND EXISTS(SELECT 1 FROM "User" u WHERE u.id=${actor.sub} AND u.role='ADMIN' AND u."sportAuthorityMode"='LEGACY_RU' AND u."isActive" AND u."emailVerifiedAt" IS NOT NULL)
 ), candidates_raw AS (
  SELECT score.id,st.id AS "stageId",se.id AS "seasonId",reg."participantId",reg."carId",score.value,score.unit::text AS unit,score.notes,st.date AS "stageDate",score."createdAt" AS "resultCreatedAt",score."isBest",
   (se."seriesCode"=a."seriesCode" AND rc."registrationId"=reg.id AND rn.id=rc."numberId" AND rn."registrationId"=reg.id AND rn."stageId"=st.id AND isfinite(st.date) AND isfinite(score."createdAt") AND EXISTS(SELECT 1 FROM "StageClass" sc WHERE sc."stageId"=st.id AND sc."classId"=a."classId")) IS TRUE AS canonical,
   (reg.status='ACTIVE' AND (NOT score."isHistorical" OR score."verificationStatus"='VERIFIED') AND NOT EXISTS(SELECT 1 FROM "Disqualification" ban WHERE ban."participantId"=reg."participantId" AND ban.status='ACTIVE' AND (ban.scope='FORMAT' OR (ban.scope='SEASON' AND ban."seasonId"=se.id) OR (ban.scope='STAGE' AND ban."stageId"=st.id)))) AS "writerEligible",
   (NOT st."isDeleted" AND st.status IN ('PUBLISHED','COMPLETED') AND st."resultsPublishedAt" IS NOT NULL AND score."verificationStatus" IN ('NOT_REQUIRED','VERIFIED') AND ((se.status='ACTIVE' AND se."isActive") OR (se.status='ARCHIVED' AND NOT se."isActive")) AND EXISTS(SELECT 1 FROM "Country" h WHERE h.code=st."hostCountryCode" AND h."isEnabled" AND h.code=ANY(${registeredIsoCountryCodes()}::text[]))) AS published
  FROM anchor a JOIN "RegistrationClass" rc ON rc."classId"=a."classId" JOIN "Result" score ON score."registrationClassId"=rc.id JOIN "Registration" reg ON reg.id=score."registrationId" JOIN "Stage" st ON st.id=reg."stageId" JOIN "Season" se ON se.id=st."seasonId" JOIN "Registration" class_reg ON class_reg.id=rc."registrationId" JOIN "Stage" class_stage ON class_stage.id=class_reg."stageId" JOIN "Season" class_season ON class_season.id=class_stage."seasonId" LEFT JOIN "RegistrationNumber" rn ON rn.id=rc."numberId"
  WHERE se."seriesCode"=a."seriesCode" OR class_season."seriesCode"=a."seriesCode"
  ORDER BY score.value DESC,st.date ASC,score."createdAt" ASC,score.id ASC LIMIT 5001
 ), records_raw AS (
  SELECT rec.id,rec."resultId",rec."isCurrent",rec."isManualOverride",
   (rec."seriesCode"=a."seriesCode" AND rec."classId"=a."classId" AND (CASE WHEN rec."resultId" IS NULL THEN (rec."stageId" IS NULL OR EXISTS(SELECT 1 FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE st.id=rec."stageId" AND se."seriesCode"=a."seriesCode" AND (rec."seasonId" IS NULL OR rec."seasonId"=se.id))) AND (rec."seasonId" IS NULL OR EXISTS(SELECT 1 FROM "Season" se WHERE se.id=rec."seasonId" AND se."seriesCode"=a."seriesCode")) ELSE src.canonical AND (rec."stageId" IS NULL OR rec."stageId"=src."stageId") AND (rec."seasonId" IS NULL OR rec."seasonId"=src."seasonId") AND (rec."participantId" IS NULL OR rec."participantId"=src."participantId") AND (rec."carId" IS NULL OR rec."carId"=src."carId") END)) IS TRUE AS coherent,
   (CASE WHEN rec."resultId" IS NULL THEN false ELSE rec.value IS DISTINCT FROM src.value OR rec.unit::text IS DISTINCT FROM src.unit OR rec."achievedAt" IS DISTINCT FROM src."stageDate" OR rec."stageId" IS NULL OR rec."seasonId" IS NULL OR rec."participantId" IS NULL OR rec."carId" IS NULL OR (NOT(rec."isCurrent" AND rec."isManualOverride") AND rec.notes IS DISTINCT FROM src.notes) END) AS refresh
  FROM anchor a JOIN "Record" rec ON (rec."classId"=a."classId" AND (rec."seriesCode"=a."seriesCode" OR EXISTS(SELECT 1 FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE st.id=rec."stageId" AND se."seriesCode"=a."seriesCode") OR EXISTS(SELECT 1 FROM "Season" se WHERE se.id=rec."seasonId" AND se."seriesCode"=a."seriesCode"))) OR EXISTS(SELECT 1 FROM candidates_raw r WHERE r.id=rec."resultId")
  LEFT JOIN candidates_raw src ON src.id=rec."resultId" ORDER BY rec.id LIMIT 5001
 ) SELECT (SELECT to_jsonb(a) FROM anchor a) AS anchor,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('id',r.id,'stageId',r."stageId",'seasonId',r."seasonId",'value',r.value::text,'unit',r.unit,'canonical',r.canonical,'writerEligible',r."writerEligible",'publishedEligible',r."writerEligible" AND r.published,'isBest',r."isBest") ORDER BY r.value DESC,r."stageDate" ASC,r."resultCreatedAt" ASC,r.id ASC) FROM candidates_raw r),'[]'::jsonb) AS candidates,
  COALESCE((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.id) FROM records_raw r),'[]'::jsonb) AS records`;
  if(rows.length!==1)throw conflict();const final=anchor(rows[0].anchor);
  if(!final||JSON.stringify(final)!==JSON.stringify(target)){
   // JSONB object key order is storage-dependent, compare explicit fields.
   if(!final||Object.keys(target).some(k=>target[k as keyof Anchor]!==final[k as keyof Anchor]))throw conflict();
  }
  return calculateNationalRecordPlan(final!,rows[0].candidates,rows[0].records);
 },{isolationLevel:'ReadCommitted',maxWait:3000,timeout:15000});
}
