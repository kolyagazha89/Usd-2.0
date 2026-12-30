import {createHash,randomUUID} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,ForbiddenException,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {isPrismaWriteConflict} from '../common/prisma-write-conflict';
import {lockStageSeason} from '../stages/stage-final-state';
import {stageCalendarDate} from '../stages/stage-schedule';
import {draftCountryCode} from './draft-catalog-validation';
import {inspectScopedSeasonYearWriteContract,isScopedSeasonLockUnavailable,requireScopedSeasonYearContract} from './scoped-season-draft';
import {scopedStageDraftReleaseEnabled} from './scoped-stage-draft';
import {lockLegacyAuthority,isLegacyRawLockConflict} from '../auth/legacy-authority-lock';
import {readScopedStageStamp,isCanonicalStageInstant,type StageDraftStamp} from './stage-draft-revision';
import {hasStageHostHistory} from './stage-host-history';

type Actor=AuthenticatedRequest['user'];
type Db=Pick<PrismaService,'$transaction'>;
type Scope={seriesCode:string;seasonId:string;year:number;hostCountryCode:string};
type Fields={name:string;city:string|null;calendarDate:string};
type Input=Scope&Fields&{expectedEditVersion:string};
type Blocker='SCOPED_STAGE_DRAFT_EDIT_GATE_CLOSED'|'SCOPED_STAGE_DRAFT_EDIT_SCHEMA_UNREADY'|'SCOPED_STAGE_DRAFT_EDIT_SCOPE_ACTIVE'|'SCOPED_STAGE_DRAFT_EDIT_PROTECTED_STATE'|'SCOPED_STAGE_DRAFT_EDIT_HISTORY'|'SCOPED_STAGE_DRAFT_EDIT_AUDIT_UNPROVEN';
const ready=()=>scopedStageDraftReleaseEnabled()&&process.env.USD_FOREIGN_STAGE_DRAFT_EDIT_RELEASE==='POST_CONTRACT_ROLLBACK_RETIRED_V1';
const invalid=()=>new BadRequestException('Укажите точные данные и версию отключённого черновика этапа');
const denied=()=>new ForbiddenException('Редактирование региональных черновиков доступно только центральному ADMIN');
const conflict=(code:string,message:string)=>new ConflictException({code,message});
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[0-9a-f]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const scopeKeys=['seriesCode','seasonId','year','hostCountryCode'] as const;
const fieldKeys=['name','city','calendarDate'] as const;
function exact(value:unknown,keys:readonly string[]){
 if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw invalid();
 const d=Object.getOwnPropertyDescriptors(value);
 if(Reflect.ownKeys(d).length!==keys.length||keys.some(k=>!Object.hasOwn(d,k)||!d[k].enumerable||!Object.hasOwn(d[k],'value')))throw invalid();
 return Object.fromEntries(keys.map(k=>[k,d[k].value])) as Record<string,unknown>;
}
function scopeOf(row:Record<string,unknown>):Scope{
 if(!id(row.seasonId)||typeof row.seriesCode!=='string'||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(row.seriesCode)||['RU','INT'].includes(row.seriesCode)||typeof row.year!=='number'||!Number.isInteger(row.year)||row.year<2000||row.year>3000)throw invalid();
 const hostCountryCode=draftCountryCode(row.hostCountryCode);if(hostCountryCode==='RU')throw invalid();
 return {seriesCode:row.seriesCode,seasonId:row.seasonId,year:row.year,hostCountryCode};
}
const text=(value:unknown,max:number)=>{
 if(typeof value!=='string'||/[\p{Cc}\p{Bidi_Control}]/u.test(value))throw invalid();
 const clean=value.trim().normalize('NFC');if(!clean||clean.length>max)throw invalid();return clean;
};
function fieldsOf(row:Record<string,unknown>,year:number):Fields{
 const calendarDate=row.calendarDate;
 if(typeof calendarDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(calendarDate)||stageCalendarDate(calendarDate)!==calendarDate||Number(calendarDate.slice(0,4))!==year)throw invalid();
 return {name:text(row.name,160),city:row.city===null?null:text(row.city,120),calendarDate};
}
function readInput(value:unknown):Input{
 const row=exact(value,[...scopeKeys,...fieldKeys,'expectedEditVersion']),scope=scopeOf(row);
 if(!digest(row.expectedEditVersion))throw invalid();
 return {...scope,...fieldsOf(row,scope.year),expectedEditVersion:row.expectedEditVersion};
}
function assertClaim(actor:Actor,stageId:unknown):asserts stageId is string{
 if(process.env.USD_VENUE_LAN_MODE==='true'||!actor||actor.role!=='ADMIN'||actor.sportAuthorityMode!=='LEGACY_RU'||!id(actor.sub))throw denied();
 if(!uuid(stageId))throw invalid();
}
const stageSelect={id:true,seasonId:true,hostCountryCode:true,stageNumber:true,name:true,city:true,status:true,isDeleted:true,registrationOpen:true,registrationStartsAt:true,registrationEndsAt:true,resultsPublishedAt:true,startTimeMsk:true,eventTimeZone:true,startsAt:true,rulesSnapshot:true,criticalNoticeBaseline:true,criticalNoticeRevision:true,criticalNoticeState:true,criticalNoticeSentAt:true,legacyId:true,description:true,venue:true,address:true,latitude:true,longitude:true,metadata:{select:{stageId:true}},activeSeasonFinal:{select:{stageId:true}},_count:{select:{stageClasses:true,userRoleGrants:true,regionalStaffDrafts:true}}} as const satisfies Prisma.StageSelect;
type Stage=Prisma.StageGetPayload<{select:typeof stageSelect}>;
const sameFields=(a:Fields,b:Fields)=>fieldKeys.every(k=>a[k]===b[k]);
const sameScope=(a:Scope,b:Scope)=>scopeKeys.every(k=>a[k]===b[k]);
function stageFields(row:Stage,scope:Scope,stamp:StageDraftStamp|null):Fields|null{
 if(row.status!=='DRAFT'||row.isDeleted!==false||row.registrationOpen!==false||row.registrationStartsAt!==null||row.registrationEndsAt!==null||row.resultsPublishedAt!==null||
 row.startTimeMsk!==null||row.eventTimeZone!==null||row.startsAt!==null||row.rulesSnapshot!==null||row.criticalNoticeBaseline!==null||row.criticalNoticeRevision!==0||row.criticalNoticeState!=='IDLE'||row.criticalNoticeSentAt!==null||row.legacyId!==null||
 row.description!==null||row.venue!==null||row.address!==null||row.latitude!==null||row.longitude!==null||row.metadata!==null||row.activeSeasonFinal!==null||
 !Number.isInteger(row.stageNumber)||row.stageNumber<1||row.stageNumber>999||!stamp)return null;
 const calendarDate=stamp.dateText.slice(0,10);
 if(stamp.dateText!==calendarDate+'T12:00:00.000Z')return null;
 try{const fields=fieldsOf({name:row.name,city:row.city,calendarDate},scope.year);return fields.name===row.name&&fields.city===row.city?fields:null;}catch{return null;}
}
function storedFields(value:unknown,year:number){
 const row=exact(value,fieldKeys),fields=fieldsOf(row,year);
 if(row.name!==fields.name||row.city!==fields.city)throw invalid();return fields;
}
/** Audit retention is not durable provenance. Any missing, unknown, branched,
 * truncated or inconsistent history blocks edits. Never recreate the chain. */
async function auditHead(tx:Prisma.TransactionClient,stageId:string,scope:Scope,stageNumber:number,current:Fields,stamp:StageDraftStamp,lockHistory=false){
 const locked=lockHistory?await tx.$queryRaw<{id:string}[]>`SELECT id FROM public."AuditLog" WHERE entity='Stage' AND "entityId"=${stageId} ORDER BY id LIMIT 257 FOR SHARE`:null;
 const rows=await tx.auditLog.findMany({where:{entity:'Stage',entityId:stageId},select:{id:true,action:true,metadata:true},take:257});
 if(locked&&(locked.length!==rows.length||new Set(locked.map(row=>row.id)).size!==rows.length||rows.some(row=>!locked.some(x=>x.id===row.id))))return null;
 if(!rows.length||rows.length>=256||rows.some(r=>!uuid(r.id))||new Set(rows.map(r=>r.id)).size!==rows.length)return null;
 try{
  const starts=rows.filter(r=>r.action==='SCOPED_STAGE_DRAFT_CREATED');if(starts.length!==1)return null;
  const first=starts[0],meta=exact(first.metadata,['request','stageNumber','stageUpdatedAt']),request=exact(meta.request,['operationId','seasonId','expectedSeriesCode','expectedSeasonYear','hostCountryCode',...fieldKeys]);
  if(meta.stageNumber!==stageNumber||!isCanonicalStageInstant(meta.stageUpdatedAt)||request.operationId!==first.id||!sameScope(scope,scopeOf({seriesCode:request.expectedSeriesCode,seasonId:request.seasonId,year:request.expectedSeasonYear,hostCountryCode:request.hostCountryCode})))return null;
  let fields=storedFields(Object.fromEntries(fieldKeys.map(k=>[k,request[k]])),scope.year),head=first.id,revision=meta.stageUpdatedAt;
  const byPrior=new Map<string,{id:string;before:Fields;after:Fields;previousRevision:string;revision:string}>();
  for(const entry of rows){
   if(entry.id===first.id)continue;
   if(entry.action!=='SCOPED_STAGE_DRAFT_EDITED')return null;
   const data=exact(entry.metadata,['previousAuditId','previousStageUpdatedAt','stageUpdatedAt','scope','stageNumber','before','after']);
   if(!uuid(data.previousAuditId)||!isCanonicalStageInstant(data.previousStageUpdatedAt)||!isCanonicalStageInstant(data.stageUpdatedAt)||data.stageUpdatedAt<=data.previousStageUpdatedAt||data.previousAuditId===entry.id||byPrior.has(data.previousAuditId)||data.stageNumber!==stageNumber||!sameScope(scope,scopeOf(exact(data.scope,scopeKeys))))return null;
   const before=storedFields(data.before,scope.year),after=storedFields(data.after,scope.year);
   if(sameFields(before,after))return null;
   byPrior.set(data.previousAuditId,{id:entry.id,before,after,previousRevision:data.previousStageUpdatedAt,revision:data.stageUpdatedAt});
  }
  let traversed=1;
  while(byPrior.has(head)){
   const next=byPrior.get(head)!;byPrior.delete(head);
   if(!sameFields(fields,next.before)||next.previousRevision!==revision)return null;
   fields=next.after;head=next.id;revision=next.revision;traversed++;
  }
  return !byPrior.size&&traversed===rows.length&&sameFields(fields,current)&&revision===stamp.updatedAtText?{id:head,length:traversed}:null;
 }catch{return null;}
}
async function freshAdmin(tx:Prisma.TransactionClient,actor:Actor){
 const admin=await tx.user.findUnique({where:{id:actor.sub},select:{id:true,role:true,sportAuthorityMode:true,isActive:true,emailVerifiedAt:true}});
 if(admin?.id!==actor.sub||admin.role!=='ADMIN'||admin.sportAuthorityMode!=='LEGACY_RU'||!admin.isActive||!admin.emailVerifiedAt)throw denied();
}
function editToken(stage:Stage,scope:Scope,fields:Fields,head:string,stamp:StageDraftStamp){
 return createHash('sha256').update(JSON.stringify(['usd-regional-stage-draft-edit-v1',stage.id,scopeKeys.map(k=>scope[k]),stage.stageNumber,fieldKeys.map(k=>fields[k]),stamp.updatedAtText,head])).digest('hex');
}
function response(stageId:string,scope:Scope,reasonCode:Blocker|null,snapshot:Fields&{stageNumber:number}|null,editVersion:string|null){
 return {version:1,capability:'SCOPED_STAGE_DRAFT_EDIT_V1' as const,stageId,...scope,editable:reasonCode===null&&editVersion!==null,reasonCode,snapshot,editVersion,readOnly:true as const,editAuthorized:false as const};
}
async function context(tx:Prisma.TransactionClient,stageId:string,scope:Scope){
 const stage=await tx.stage.findUnique({where:{id:stageId},select:stageSelect});
 const season=await tx.season.findUnique({where:{id:scope.seasonId},select:{id:true,seriesCode:true,year:true,status:true,isActive:true}});
 const country=await tx.country.findUnique({where:{code:scope.hostCountryCode},select:{code:true,isEnabled:true}});
 const series=await tx.competitionSeries.findUnique({where:{code:scope.seriesCode},select:{code:true,kind:true,countryCode:true,isEnabled:true}});
 if(!stage)throw new NotFoundException('Этап не найден');
 if(!season||!country||!series||stage.id!==stageId||stage.seasonId!==scope.seasonId||stage.hostCountryCode!==scope.hostCountryCode||season.id!==scope.seasonId||season.seriesCode!==scope.seriesCode||season.year!==scope.year||country.code!==scope.hostCountryCode||series.code!==scope.seriesCode||series.countryCode!==scope.hostCountryCode||series.kind!=='NATIONAL')throw conflict('SCOPED_STAGE_DRAFT_EDIT_CONTEXT_CHANGED','Контекст этапа изменился. Обновите каталог.');
 return {stage,disabled:country.isEnabled===false&&series.isEnabled===false&&season.status==='DRAFT'&&season.isActive===false};
}
async function verifyEditable(tx:Prisma.TransactionClient,stageId:string,scope:Scope,ctx:Awaited<ReturnType<typeof context>>,lockHistory=false){
 const fail=(reasonCode:Blocker)=>({reasonCode,fields:null,head:null,stamp:null} as const);
 if(!ctx.disabled)return fail('SCOPED_STAGE_DRAFT_EDIT_SCOPE_ACTIVE');
 const stamp=await readScopedStageStamp(tx,stageId),fields=stageFields(ctx.stage,scope,stamp);
 if(!fields||!stamp)return fail('SCOPED_STAGE_DRAFT_EDIT_PROTECTED_STATE');
 const counts=ctx.stage._count;
 if(!counts||counts.stageClasses!==0||counts.userRoleGrants!==0||counts.regionalStaffDrafts!==0||await hasStageHostHistory(tx,stageId)||await tx.regionalStaffActivationHold.count({where:{stageId}})!==0||await tx.emailNotificationLog.count({where:{stageId}})!==0||await tx.pushMessage.count({where:{stageId}})!==0||await tx.venueReturnReview.count({where:{stageId}})!==0)return fail('SCOPED_STAGE_DRAFT_EDIT_HISTORY');
 const head=await auditHead(tx,stageId,scope,ctx.stage.stageNumber,fields,stamp,lockHistory);
 if(!head)return fail('SCOPED_STAGE_DRAFT_EDIT_AUDIT_UNPROVEN');
 return {reasonCode:null,fields,head,stamp} as const;
}
const conflictText:Record<Blocker,string>={
 SCOPED_STAGE_DRAFT_EDIT_GATE_CLOSED:'Редактирование иностранных черновиков отключено.',
 SCOPED_STAGE_DRAFT_EDIT_SCHEMA_UNREADY:'Не подтверждена структура ключей спортивных сезонов.',
 SCOPED_STAGE_DRAFT_EDIT_SCOPE_ACTIVE:'Страна, серия или сезон уже активированы либо изменились.',
 SCOPED_STAGE_DRAFT_EDIT_PROTECTED_STATE:'Этап не является чистым отключённым черновиком.',
 SCOPED_STAGE_DRAFT_EDIT_HISTORY:'У этапа есть связанные данные, тарифы, допуски, назначения или заказы.',
 SCOPED_STAGE_DRAFT_EDIT_AUDIT_UNPROVEN:'История создания или изменений черновика не подтверждена.',
};
export function getScopedStageDraftEdit(db:Db,actor:Actor,stageId:unknown,input:unknown){
 assertClaim(actor,stageId);const scope=scopeOf(exact(input,scopeKeys));
 return db.$transaction(async tx=>{
  await tx.$executeRaw`SET TRANSACTION READ ONLY`;await freshAdmin(tx,actor);
  const ctx=await context(tx,stageId,scope);
  if(!ready())return response(stageId,scope,'SCOPED_STAGE_DRAFT_EDIT_GATE_CLOSED',null,null);
  try{await inspectScopedSeasonYearWriteContract(tx)}catch(e){if(e instanceof ConflictException||e instanceof ServiceUnavailableException)return response(stageId,scope,'SCOPED_STAGE_DRAFT_EDIT_SCHEMA_UNREADY',null,null);throw e;}
  const proof=await verifyEditable(tx,stageId,scope,ctx);
  if(proof.reasonCode!==null)return response(stageId,scope,proof.reasonCode,null,null);
  return response(stageId,scope,null,{...proof.fields,stageNumber:ctx.stage.stageNumber},editToken(ctx.stage,scope,proof.fields,proof.head.id,proof.stamp));
 },{isolationLevel:'RepeatableRead'});
}
/** Only the existing disabled, never-operated scoped stage. No partner or
 * public authority, no schedule/time/number/host/status/fee writes. */
export async function editScopedStageDraft(db:Db,actor:Actor,stageId:unknown,raw:unknown,ipAddress?:string){
 assertClaim(actor,stageId);
 if(!ready())throw conflict('SCOPED_STAGE_DRAFT_EDIT_GATE_CLOSED',conflictText.SCOPED_STAGE_DRAFT_EDIT_GATE_CLOSED);
 const input=readInput(raw),scope=scopeOf(input),fields=fieldsOf(input,scope.year);
 const auditIp=typeof ipAddress==='string'&&ipAddress.length<=128&&!/[\p{Cc}\p{Bidi_Control}]/u.test(ipAddress)?ipAddress:null;
 try{return await db.$transaction(async tx=>{
  // Existing global authority gate is first, before domain locks, to serialize
  // actor erasure and its audit purge. Preliminary identity then shared index/number and
  // stage mutex used by admission, export, tariffs and host changes. Recheck
  // actor under SHARE after exact target/country/series row locks.
  await tx.$executeRaw`SET LOCAL lock_timeout='3s'`;await lockLegacyAuthority(tx);
  const pre=await tx.$queryRaw<{id:string}[]>`SELECT id FROM public."User" WHERE id=${actor.sub} AND role='ADMIN' AND "sportAuthorityMode"='LEGACY_RU' AND "isActive"=true AND "emailVerifiedAt" IS NOT NULL`;
  if(pre.length!==1||pre[0].id!==actor.sub)throw denied();
  await requireScopedSeasonYearContract(tx);await lockStageSeason(tx,scope.seasonId);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${stageId}))`;
  const rows=await tx.$queryRaw<{id:string;seasonId:string;seriesCode:string|null;year:number;hostCountryCode:string|null}[]>`SELECT st.id,st."seasonId",se."seriesCode",se.year,st."hostCountryCode" FROM public."Stage" st JOIN public."Season" se ON se.id=st."seasonId" WHERE st.id=${stageId} FOR UPDATE OF st FOR SHARE OF se`;
  if(rows.length===0)throw new NotFoundException('Этап не найден');
  if(rows.length!==1||rows[0].id!==stageId||rows[0].seasonId!==scope.seasonId||rows[0].seriesCode!==scope.seriesCode||rows[0].year!==scope.year||rows[0].hostCountryCode!==scope.hostCountryCode)throw conflict('SCOPED_STAGE_DRAFT_EDIT_CONTEXT_CHANGED','Контекст этапа изменился. Обновите каталог.');
  const countries=await tx.$queryRaw<{code:string;isEnabled:boolean}[]>`SELECT code,"isEnabled" FROM public."Country" WHERE code=${scope.hostCountryCode} FOR SHARE`;
  const series=await tx.$queryRaw<{code:string;kind:string;countryCode:string|null;isEnabled:boolean}[]>`SELECT code,kind::text AS kind,"countryCode","isEnabled" FROM public."CompetitionSeries" WHERE code=${scope.seriesCode} FOR SHARE`;
  const admin=await tx.$queryRaw<{id:string}[]>`SELECT id FROM public."User" WHERE id=${actor.sub} AND role='ADMIN' AND "sportAuthorityMode"='LEGACY_RU' AND "isActive"=true AND "emailVerifiedAt" IS NOT NULL FOR SHARE`;
  if(admin.length!==1||admin[0].id!==actor.sub)throw denied();
  if(countries.length!==1||countries[0].code!==scope.hostCountryCode||countries[0].isEnabled!==false||series.length!==1||series[0].code!==scope.seriesCode||series[0].kind!=='NATIONAL'||series[0].countryCode!==scope.hostCountryCode||series[0].isEnabled!==false)throw conflict('SCOPED_STAGE_DRAFT_EDIT_SCOPE_ACTIVE',conflictText.SCOPED_STAGE_DRAFT_EDIT_SCOPE_ACTIVE);
  const ctx=await context(tx,stageId,scope),proof=await verifyEditable(tx,stageId,scope,ctx,true);
  if(proof.reasonCode!==null)throw conflict(proof.reasonCode,conflictText[proof.reasonCode]);
  if(input.expectedEditVersion!==editToken(ctx.stage,scope,proof.fields,proof.head.id,proof.stamp))throw conflict('SCOPED_STAGE_DRAFT_EDIT_STALE','Черновик изменился. Обновите каталог.');
  if(sameFields(fields,proof.fields))throw conflict('SCOPED_STAGE_DRAFT_EDIT_UNCHANGED','Изменений нет.');
  // The civil-day duplicate guard uses timestamp without time zone in SQL,
  // including archived rows and every time within that day, not session time.
  const duplicates=await tx.$queryRaw<{id:string}[]>`SELECT id FROM public."Stage"
   WHERE id<>${stageId} AND "seasonId"=${scope.seasonId} AND "hostCountryCode"=${scope.hostCountryCode} AND name=${fields.name} AND city IS NOT DISTINCT FROM ${fields.city}::text
    AND date>=${fields.calendarDate}::date::timestamp AND date<(${fields.calendarDate}::date+1)::timestamp LIMIT 1`;
  if(duplicates.length)throw conflict('SCOPED_STAGE_DRAFT_EDIT_DUPLICATE','Этап с таким названием, городом и датой уже существует в сезоне.');
  const nextRevision=new Date(Math.max(Date.now(),Date.parse(proof.stamp.updatedAtText)+1));
  if(!isCanonicalStageInstant(nextRevision.toISOString()))throw conflict('SCOPED_STAGE_DRAFT_EDIT_STALE','Версия черновика недоступна.');
  // The PrismaPg Date parameter for timestamptz is session-zone sensitive
  // (native Europe/Paris rehearsal). Bind canonical textual values explicitly
  // to the correct PostgreSQL types; all identifiers are static. Also keep
  // the exact original UTC revision in the SQL CAS predicate.
  const updated=await tx.$executeRaw`UPDATE public."Stage"
   SET name=${fields.name},city=${fields.city}::text,date=${fields.calendarDate+'T12:00:00.000'}::timestamp,"updatedAt"=${nextRevision.toISOString()}::timestamptz
   WHERE id=${stageId} AND "seasonId"=${scope.seasonId} AND "hostCountryCode"=${scope.hostCountryCode} AND "stageNumber"=${ctx.stage.stageNumber}
    AND name=${proof.fields.name} AND city IS NOT DISTINCT FROM ${proof.fields.city}::text AND date=${proof.stamp.dateText.slice(0,-1)}::timestamp AND "updatedAt"=${proof.stamp.updatedAtText}::timestamptz
    AND status='DRAFT' AND "isDeleted"=false AND "registrationOpen"=false`;
  if(updated!==1)throw conflict('SCOPED_STAGE_DRAFT_EDIT_STALE','Черновик изменился. Обновите каталог.');
  const saved=await tx.stage.findUnique({where:{id:stageId},select:stageSelect}),savedStamp=await readScopedStageStamp(tx,stageId),after=saved&&stageFields(saved,scope,savedStamp);
  if(!saved||!after||!savedStamp||saved.id!==stageId||saved.seasonId!==scope.seasonId||saved.hostCountryCode!==scope.hostCountryCode||saved.stageNumber!==ctx.stage.stageNumber||!sameFields(after,fields)||savedStamp.updatedAtText!==nextRevision.toISOString())throw conflict('SCOPED_STAGE_DRAFT_EDIT_STALE','Сохранённый черновик не соответствует операции.');
  const auditId=randomUUID();
  await tx.auditLog.create({data:{id:auditId,userId:actor.sub,action:'SCOPED_STAGE_DRAFT_EDITED',entity:'Stage',entityId:stageId,ipAddress:auditIp,metadata:{previousAuditId:proof.head.id,previousStageUpdatedAt:proof.stamp.updatedAtText,stageUpdatedAt:savedStamp.updatedAtText,scope,stageNumber:saved.stageNumber,before:proof.fields,after}}});
  // A bounded audit read never silently truncates provenance. Reaching the
  // limit closes the next edit; the current exact committed receipt is valid.
  return proof.head.length+1>=256?response(stageId,scope,'SCOPED_STAGE_DRAFT_EDIT_AUDIT_UNPROVEN',{...after,stageNumber:saved.stageNumber},null):response(stageId,scope,null,{...after,stageNumber:saved.stageNumber},editToken(saved,scope,after,auditId,savedStamp));
 },{isolationLevel:'ReadCommitted',maxWait:5000,timeout:15000});}catch(e){
  if(isScopedSeasonLockUnavailable(e)||isLegacyRawLockConflict(e)||isPrismaWriteConflict(e)||(typeof e==='object'&&e!==null&&'code' in e&&e.code==='P2002'))throw conflict('SCOPED_STAGE_DRAFT_EDIT_BUSY','Черновик изменяется или занят. Обновите каталог.');
  throw e;
 }
}
