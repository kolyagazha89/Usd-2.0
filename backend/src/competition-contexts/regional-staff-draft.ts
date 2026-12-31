import {hasCountryJudgeV2History} from './country-judge-assignment-v2-erasure';
import {randomUUID} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,ForbiddenException,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {assertCentralLegacyAuthority,isLegacyRawLockConflict,lockLegacyAuthority,requireLockedLegacyActorAndTarget} from '../auth/legacy-authority-lock';
import {isPrismaWriteConflict} from '../common/prisma-write-conflict';
import {isRegionalStaffRole,regionalStaffRoleTemplates,type RegionalStaffRole} from '../common/regional-staff-role-templates';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {draftCountryCode} from './draft-catalog-validation';

type Actor=AuthenticatedRequest['user'];
type Tx=Prisma.TransactionClient;
type Db=Pick<PrismaService,'$transaction'>;
type Input={expectedRevision:string|null;role:RegionalStaffRole;countryCode:string;stageId:string|null};
export const regionalStaffDraftSelect={role:true,countryCode:true,seriesCode:true,stageId:true,revision:true} as const satisfies Prisma.RegionalStaffAssignmentDraftSelect;
export type RegionalStaffDraftSnapshot=Prisma.RegionalStaffAssignmentDraftGetPayload<{select:typeof regionalStaffDraftSelect}>;
type CountryChoice={countryCode:string;countryName:string;seriesCode:string;seriesName:string;enabled:boolean};
type Projection={version:1;capability:'REGIONAL_STAFF_DRAFT_ONLY';userId:string;editable:boolean;assignment:RegionalStaffDraftSnapshot|null;roles:ReturnType<typeof regionalStaffRoleTemplates>;countries:CountryChoice[];activationAuthorized:false};
const id=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const revision=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
const invalid=()=>new BadRequestException('Укажите точные роль, страну, ограничение этапа и версию черновика');
const denied=()=>new ForbiddenException('Региональные назначения доступны только центральному ADMIN');
const stale=()=>new ConflictException('Черновик назначения изменился. Обновите карточку пользователя.');
const scopeConflict=()=>new ConflictException('Страна, спортивная серия или этап не соответствуют назначению. Обновите каталог.');

function exactOwnData(value:unknown,keys:readonly string[]):Record<string,unknown>{
 if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw invalid();
 const descriptors=Object.getOwnPropertyDescriptors(value);
 const actual=Reflect.ownKeys(descriptors);
 if(actual.length!==keys.length||keys.some(key=>!Object.hasOwn(descriptors,key)||!descriptors[key].enumerable||!Object.hasOwn(descriptors[key],'value')))throw invalid();
 return Object.fromEntries(keys.map(key=>[key,descriptors[key].value]));
}
export function readRegionalStaffDraftInput(value:unknown):Input{
 const row=exactOwnData(value,['expectedRevision','role','countryCode','stageId']);
 if(row.expectedRevision!==null&&!revision(row.expectedRevision)||!isRegionalStaffRole(row.role)||row.stageId!==null&&!id(row.stageId)||row.role==='PARTNER'&&row.stageId!==null)throw invalid();
 return {expectedRevision:row.expectedRevision,role:row.role,countryCode:draftCountryCode(row.countryCode),stageId:row.stageId};
}
export function readRegionalStaffWithdrawInput(value:unknown):string{
 const row=exactOwnData(value,['expectedRevision']);
 if(!revision(row.expectedRevision))throw invalid();
 return row.expectedRevision;
}
function assertActor(actor:Actor,userId:unknown):asserts userId is string{
 if(!actor||actor.role!=='ADMIN'||actor.sportAuthorityMode!=='LEGACY_RU'||!id(actor.sub))throw denied();
 assertCentralLegacyAuthority(actor.sub);
 if(!id(userId))throw new BadRequestException('Укажите точный ID пользователя');
}

function translate(error:unknown):never{
 if(isPrismaWriteConflict(error)||isLegacyRawLockConflict(error)||typeof error==='object'&&error!==null&&'code' in error&&['P2002','P2003','P2028'].includes(String(error.code)))throw stale();
 throw error;
}

async function countries(tx:Tx):Promise<CountryChoice[]>{
 const rows=await tx.$queryRaw<CountryChoice[]>`SELECT c.code AS "countryCode",c.name AS "countryName",s.code AS "seriesCode",s.name AS "seriesName",c."isEnabled" AND s."isEnabled" AS enabled
  FROM "Country" c JOIN "CompetitionSeries" s ON s."countryCode"=c.code AND s.kind='NATIONAL'
  WHERE s.code<>'INT' AND (s.code<>'RU' OR c.code='RU') AND (c.code<>'RU' OR s.code='RU') ORDER BY c.code`;
 // The country registry is canonical, not a series synonym or a guessed host.
 for(const row of rows){
  try{draftCountryCode(row.countryCode);}catch{throw scopeConflict();}
  if(typeof row.countryName!=='string'||!row.countryName.trim()||typeof row.seriesName!=='string'||!row.seriesName.trim()||typeof row.enabled!=='boolean'||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(row.seriesCode))throw scopeConflict();
 }
 return rows;
}

async function project(tx:Tx,userId:string,editable:boolean,assignment:RegionalStaffDraftSnapshot|null):Promise<Projection>{
 const choices=await countries(tx);
 if(assignment&&!choices.some(c=>c.countryCode===assignment.countryCode&&c.seriesCode===assignment.seriesCode))throw scopeConflict();
 return {version:1,capability:'REGIONAL_STAFF_DRAFT_ONLY',userId,editable,assignment,roles:regionalStaffRoleTemplates(),countries:choices,activationAuthorized:false};
}

/** All draft changes share central legacy authority serialization. Actor and
 * target User locks are taken in existing canonical sort order. Following
 * scope locks use NOWAIT to avoid stage/season/registry->User inversion;
 * bounded contention aborts rather than guessing an authority or scope.
 * These rows are never read by authentication or runtime authority. */
async function withTarget<T>(db:Db,actor:Actor,userId:string,run:(tx:Tx,editable:boolean,current:RegionalStaffDraftSnapshot|null)=>Promise<T>):Promise<T>{
 assertActor(actor,userId);
 try{return await db.$transaction(async tx=>{
  await tx.$executeRaw`SET LOCAL lock_timeout = '3000ms'`;
  await lockLegacyAuthority(tx);
  if(!await requireLockedLegacyActorAndTarget(tx,actor.sub,userId))throw new NotFoundException('Пользователь не найден');
  const target=await tx.user.findUnique({where:{id:userId},select:{id:true,role:true,sportAuthorityMode:true,isActive:true,emailVerifiedAt:true}});
  if(!target||target.id!==userId)throw new NotFoundException('Пользователь не найден');
  const editable=target.role==='PARTICIPANT'&&target.isActive===true&&target.emailVerifiedAt instanceof Date&&Number.isFinite(target.emailVerifiedAt.getTime())&&!(target.sportAuthorityMode==='SCOPED'&&await hasCountryJudgeV2History(tx,userId));
  const current=await tx.regionalStaffAssignmentDraft.findUnique({where:{userId},select:regionalStaffDraftSelect});
  return run(tx,editable,current);
 },{isolationLevel:'ReadCommitted',maxWait:3000,timeout:10000});}catch(error){return translate(error);}
}

async function lockScope(tx:Tx,input:Input):Promise<string>{
 // For a specific stage, its current season is authoritative, not its host
 // or any client-supplied series. Legacy null Season.seriesCode is RU only.
 let stageSeries:string|null=null;
 if(input.stageId!==null){
  const [stage]=await tx.$queryRaw<{seriesCode:string;isDeleted:boolean;status:string}[]>`SELECT COALESCE(se."seriesCode",'RU') AS "seriesCode",st."isDeleted",st.status::text AS status
   FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE st.id=${input.stageId} FOR SHARE OF st,se NOWAIT`;
  if(!stage||stage.isDeleted!==false||!['DRAFT','PUBLISHED','COMPLETED'].includes(stage.status))throw scopeConflict();
  stageSeries=stage.seriesCode;
 }
 const [country]=await tx.$queryRaw<{code:string}[]>`SELECT code FROM "Country" WHERE code=${input.countryCode} FOR SHARE NOWAIT`;
 if(!country||country.code!==input.countryCode)throw scopeConflict();
 const [series]=await tx.$queryRaw<{code:string;kind:string;countryCode:string|null}[]>`SELECT code,kind::text AS kind,"countryCode" FROM "CompetitionSeries" WHERE "countryCode"=${input.countryCode} FOR SHARE NOWAIT`;
 if(!series||series.kind!=='NATIONAL'||series.countryCode!==input.countryCode||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(series.code)||series.code==='INT'||(series.code==='RU')!==(input.countryCode==='RU')||stageSeries!==null&&stageSeries!==series.code)throw scopeConflict();
 return series.code;
}

export function getRegionalStaffDraft(db:Db,actor:Actor,userId:string){
 return withTarget(db,actor,userId,(tx,editable,current)=>project(tx,userId,editable,current));
}

export function putRegionalStaffDraft(db:Db,actor:Actor,userId:string,value:unknown,ipAddress?:string){
 assertActor(actor,userId);
 const input=readRegionalStaffDraftInput(value);
 return withTarget(db,actor,userId,async(tx,editable,current)=>{
  if(!editable)throw new ConflictException('Назначение возможно только для активного пользователя с подтверждённой почтой без системной роли ADMIN');
  if((current?.revision??null)!==input.expectedRevision)throw stale();
  const seriesCode=await lockScope(tx,input);
  if(current&&current.role===input.role&&current.countryCode===input.countryCode&&current.seriesCode===seriesCode&&current.stageId===input.stageId)return project(tx,userId,editable,current);
  const next={role:input.role,countryCode:input.countryCode,seriesCode,stageId:input.stageId,revision:randomUUID()};
  if(current){
   const changed=await tx.regionalStaffAssignmentDraft.updateMany({where:{userId,revision:current.revision},data:next});
   if(changed.count!==1)throw stale();
  }else await tx.regionalStaffAssignmentDraft.create({data:{userId,...next}});
  const persisted=await tx.regionalStaffAssignmentDraft.findUnique({where:{userId},select:regionalStaffDraftSelect});
  if(!persisted||persisted.revision!==next.revision||persisted.role!==next.role||persisted.countryCode!==next.countryCode||persisted.seriesCode!==next.seriesCode||persisted.stageId!==next.stageId)throw stale();
  await tx.auditLog.create({data:{userId:actor.sub,action:current?'REGIONAL_STAFF_DRAFT_UPDATED':'REGIONAL_STAFF_DRAFT_CREATED',entity:'User',entityId:userId,ipAddress,metadata:{before:current,after:persisted,stageId:persisted.stageId,activationAuthorized:false}}});
  return project(tx,userId,editable,persisted);
 });
}

export function withdrawRegionalStaffDraft(db:Db,actor:Actor,userId:string,value:unknown,ipAddress?:string){
 assertActor(actor,userId);
 const expectedRevision=readRegionalStaffWithdrawInput(value);
 return withTarget(db,actor,userId,async(tx,editable,current)=>{
  // Withdrawal remains available after the target is demoted/promoted or
  // disabled, and if a once-valid specific stage has since been soft-deleted.
  if(!current||current.revision!==expectedRevision)throw stale();
  const deleted=await tx.regionalStaffAssignmentDraft.deleteMany({where:{userId,revision:expectedRevision}});
  if(deleted.count!==1)throw stale();
  await tx.auditLog.create({data:{userId:actor.sub,action:'REGIONAL_STAFF_DRAFT_WITHDRAWN',entity:'User',entityId:userId,ipAddress,metadata:{before:current,after:null,stageId:current.stageId,activationAuthorized:false}}});
  return project(tx,userId,editable,null);
 });
}
