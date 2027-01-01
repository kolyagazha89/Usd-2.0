import {isProxy} from 'node:util/types';
import {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import type {NationalProtocolScope} from '../competition-contexts/country-official-protocol-chain';
import {readNationalOfficialChainEvidence} from '../competition-contexts/country-official-protocol-chain-evidence';
import {appliesToTarget,nationalSanctionImpactHold,planNationalSanctionImpact,readNationalSanctionTarget,sanctionEvidenceHash,type SanctionTarget} from './national-sanction-impact';

type Tx=Prisma.TransactionClient;
const CAP=1000;
const sort=(a:string,b:string)=>a<b?-1:a>b?1:0;
const scopeId=(x:string)=>/^[A-Za-z0-9_-]{1,128}$/.test(x);
function bounded<T>(a:T[]){if(a.length>CAP)throw nationalSanctionImpactHold();return a;}
function exactScope(raw:unknown):NationalProtocolScope{
 if(!raw||typeof raw!=='object'||isProxy(raw)||Array.isArray(raw)||![Object.prototype,null].includes(Object.getPrototypeOf(raw)))throw nationalSanctionImpactHold();
 const d=Object.getOwnPropertyDescriptors(raw),keys=['countryCode','seriesCode'];
 if(Reflect.ownKeys(raw).length!==2||keys.some(k=>!Object.hasOwn(d,k)||!d[k].enumerable||!Object.hasOwn(d[k],'value')))throw nationalSanctionImpactHold();
 const countryCode=d.countryCode.value,seriesCode=d.seriesCode.value;
 if(typeof countryCode!=='string'||!/^[A-Z]{2}$/.test(countryCode)||countryCode==='RU'||typeof seriesCode!=='string'||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(seriesCode)||['RU','INT'].includes(seriesCode))throw nationalSanctionImpactHold();
 return {countryCode,seriesCode};
}
function sameIds(a:string[],b:string[]){return JSON.stringify([...a].sort(sort))===JSON.stringify([...b].sort(sort));}
function edgeTarget(t:SanctionTarget,stage:Prisma.Sql,season:Prisma.Sql){
 return t.scope==='FORMAT'?Prisma.sql`TRUE`:t.scope==='STAGE'?Prisma.sql`${stage}=${t.stageId}`:Prisma.sql`${season}=${t.seasonId}`;
}
function exactEffectiveTarget(t:SanctionTarget,s:{scope:string;stageId:string|null;seasonId:string|null}){
 if(t.scope!==s.scope)return false;
 return t.scope==='FORMAT'?s.stageId===null&&s.seasonId===null:t.scope==='STAGE'?s.stageId===t.stageId&&s.seasonId===null:s.seasonId===t.seasonId&&s.stageId===null;
}
type ResultSource={id:string;reg:string;classReg:string;person:string;classPerson:string;stage:string;classStage:string;season:string;classSeason:string;series:string|null;classSeries:string|null;value:string;unit:string;place:number|null;isBest:boolean};
type RecordSource={id:string;recordPerson:string|null;recordStage:string|null;recordSeason:string|null;stageSeason:string|null;recordSeries:string|null;stageSeries:string|null;seasonSeries:string|null;resultId:string|null;reg:string|null;classReg:string|null;person:string|null;classPerson:string|null;stage:string|null;classStage:string|null;season:string|null;classSeason:string|null;series:string|null;classSeries:string|null;value:string;unit:string;isCurrent:boolean;isManualOverride:boolean};
function resultLocal(x:ResultSource,series:string){return x.series===series||x.classSeries===series;}
function recordLocal(x:RecordSource,series:string){return [x.recordSeries,x.stageSeries,x.seasonSeries,x.series,x.classSeries].includes(series);}
function resultCoherent(x:ResultSource){return x.reg===x.classReg&&x.person===x.classPerson&&x.stage===x.classStage&&x.season===x.classSeason&&x.series===x.classSeries;}
function recordCoherent(x:RecordSource){
 const agree=(xs:Array<string|null>)=>new Set(xs.filter(v=>v!==null)).size<=1;
 return agree([x.recordSeries,x.stageSeries,x.seasonSeries,x.series,x.classSeries])&&agree([x.recordStage,x.stage,x.classStage])&&agree([x.recordSeason,x.stageSeason,x.season,x.classSeason])&&agree([x.recordPerson,x.person,x.classPerson])&&(!x.resultId||x.reg!==null&&x.reg===x.classReg);
}
/** Internal exact snapshot only. This is intentionally NOT mounted, NOT a
 * permission check, and NOT an operator-facing response. Even fully verified
 * local evidence is HOLD. FORMAT never means "selected country only". No
 * request credentials or authority are accepted; a future operation-specific
 * reviewed grant, policy and fresh revision are required before exposure. */
export async function readInternalNationalSanctionImpact(tx:Tx,rawScope:NationalProtocolScope,raw:unknown){
 const scope=exactScope(rawScope),target=readNationalSanctionTarget(raw);
 if(process.env.USD_VENUE_LAN_MODE==='true')throw nationalSanctionImpactHold();
 const runtime=await tx.$queryRaw<{readOnly:string;isolation:string;schemaReady:boolean}[]>`SELECT current_setting('transaction_read_only') AS "readOnly",current_setting('transaction_isolation') AS isolation,to_regclass('public."CountryOfficialSanctionEpoch"') IS NOT NULL AND to_regclass('public."CountrySubsequentOfficialProtocolPublication"') IS NOT NULL AS "schemaReady"`;
 if(runtime.length!==1||runtime[0].readOnly!=='on'||!['repeatable read','serializable'].includes(runtime[0].isolation)||runtime[0].schemaReady!==true)throw nationalSanctionImpactHold();
 const epochs=await tx.$queryRaw<{generation:string}[]>`SELECT generation::text AS generation FROM "CountryOfficialSanctionEpoch" WHERE id=1`;
 if(epochs.length!==1||!/^\d+$/.test(epochs[0].generation))throw nationalSanctionImpactHold();
 if(!await tx.participant.findUnique({where:{id:target.participantId},select:{id:true}}))throw nationalSanctionImpactHold();
 const history=await readNationalOfficialChainEvidence(tx,scope);
 if(target.scope==='STAGE'&&!history.publications.some(p=>p.stage.stageId===target.stageId)||target.scope==='SEASON'&&!history.publications.some(p=>p.stage.seasonId===target.seasonId))throw nationalSanctionImpactHold();
 const all=history.publications.flatMap(p=>p.results);
 const scoped=all.filter(z=>z.participantId===target.participantId&&appliesToTarget(target,z.stageId,z.seasonId));
 const selectedSeasons=target.scope==='STAGE'?history.publications.filter(p=>p.stage.stageId===target.stageId).map(p=>p.stage.seasonId):target.scope==='SEASON'?[target.seasonId!]:[...new Set(history.publications.map(p=>p.stage.seasonId))];
 if(!selectedSeasons.length||!selectedSeasons.every(scopeId))throw nationalSanctionImpactHold();
 const participantIds=[...new Set([target.participantId,...all.map(z=>z.participantId)])];
 const redirects=bounded(await tx.participantMergeRedirect.findMany({where:{OR:[{sourceId:{in:participantIds}},{targetId:{in:participantIds}}]},select:{sourceId:true,targetId:true,mergedAt:true},orderBy:{sourceId:'asc'},take:CAP+1}));
 // Identity remapping is an independent sporting policy. An old receipt
 // remains bound to its true raw participant. Never silently substitute alias
 // IDs, nor infer that removing one raw row removes the merged athlete.
 const identityReconciliationRequired=redirects.length>0;
 const sanctions=bounded(await tx.disqualification.findMany({where:{participantId:{in:participantIds},OR:[{status:'ACTIVE'},...(target.sanctionId?[{id:target.sanctionId}]:[])]},select:{id:true,participantId:true,scope:true,status:true,stageId:true,seasonId:true,issuedAt:true,revokedAt:true,updatedAt:true},orderBy:{id:'asc'},take:CAP+1}));
 if(target.action==='REVOKE'){
  const exact=sanctions.find(s=>s.id===target.sanctionId);
  if(!exact||exact.status!=='ACTIVE'||exact.participantId!==target.participantId||!exactEffectiveTarget(target,exact))throw nationalSanctionImpactHold();
 }
 const active=sanctions.filter(s=>s.status==='ACTIVE');
 // FORMAT is effective globally even in a legacy malformed row with extra
 // target fields. Targeted scopes are not allowed to be interpreted broadly.
 if(active.some(s=>s.scope==='STAGE'&&(!s.stageId||s.seasonId!==null)||s.scope==='SEASON'&&(!s.seasonId||s.stageId!==null)))throw nationalSanctionImpactHold();
 const activeIntersection=all.filter(z=>active.some(s=>s.participantId===z.participantId&&appliesToTarget(s,z.stageId,z.seasonId))).map(z=>z.resultId).sort(sort);
 const duplicateActive=target.action==='ISSUE'&&active.some(s=>s.participantId===target.participantId&&s.scope===target.scope&&(s.scope==='FORMAT'||exactEffectiveTarget(target,s)));
 const baselineSafe=!identityReconciliationRequired&&!activeIntersection.length&&!duplicateActive;
 const resultSources=bounded(await tx.$queryRaw<ResultSource[]>`SELECT z.id,r.id AS reg,r2.id AS "classReg",r."participantId" AS person,r2."participantId" AS "classPerson",st.id AS stage,st2.id AS "classStage",se.id AS season,se2.id AS "classSeason",se."seriesCode" AS series,se2."seriesCode" AS "classSeries",z.value::text AS value,z.unit::text AS unit,z.place,z."isBest"
  FROM "Result" z JOIN "Registration" r ON r.id=z."registrationId" JOIN "Stage" st ON st.id=r."stageId" JOIN "Season" se ON se.id=st."seasonId"
  JOIN "RegistrationClass" rc ON rc.id=z."registrationClassId" JOIN "Registration" r2 ON r2.id=rc."registrationId" JOIN "Stage" st2 ON st2.id=r2."stageId" JOIN "Season" se2 ON se2.id=st2."seasonId"
  WHERE (r."participantId"=${target.participantId} AND ${edgeTarget(target,Prisma.sql`st.id`,Prisma.sql`se.id`)}) OR (r2."participantId"=${target.participantId} AND ${edgeTarget(target,Prisma.sql`st2.id`,Prisma.sql`se2.id`)}) ORDER BY z.id LIMIT ${CAP+1}`);
 const recordSources=bounded(await tx.$queryRaw<RecordSource[]>`SELECT rec.id,rec."participantId" AS "recordPerson",rec."stageId" AS "recordStage",rec."seasonId" AS "recordSeason",rs.id AS "stageSeason",rec."seriesCode" AS "recordSeries",rs."seriesCode" AS "stageSeries",ds."seriesCode" AS "seasonSeries",rec."resultId",r.id AS reg,r2.id AS "classReg",r."participantId" AS person,r2."participantId" AS "classPerson",st.id AS stage,st2.id AS "classStage",se.id AS season,se2.id AS "classSeason",se."seriesCode" AS series,se2."seriesCode" AS "classSeries",rec.value::text AS value,rec.unit::text AS unit,rec."isCurrent",rec."isManualOverride"
  FROM "Record" rec LEFT JOIN "Stage" rst ON rst.id=rec."stageId" LEFT JOIN "Season" rs ON rs.id=rst."seasonId" LEFT JOIN "Season" ds ON ds.id=rec."seasonId"
  LEFT JOIN "Result" z ON z.id=rec."resultId" LEFT JOIN "Registration" r ON r.id=z."registrationId" LEFT JOIN "Stage" st ON st.id=r."stageId" LEFT JOIN "Season" se ON se.id=st."seasonId"
  LEFT JOIN "RegistrationClass" rc ON rc.id=z."registrationClassId" LEFT JOIN "Registration" r2 ON r2.id=rc."registrationId" LEFT JOIN "Stage" st2 ON st2.id=r2."stageId" LEFT JOIN "Season" se2 ON se2.id=st2."seasonId"
  WHERE (rec."participantId"=${target.participantId} AND (${edgeTarget(target,Prisma.sql`rec."stageId"`,Prisma.sql`rec."seasonId"`)} OR ${edgeTarget(target,Prisma.sql`rst.id`,Prisma.sql`rs.id`)}))
   OR (r."participantId"=${target.participantId} AND ${edgeTarget(target,Prisma.sql`st.id`,Prisma.sql`se.id`)})
   OR (r2."participantId"=${target.participantId} AND ${edgeTarget(target,Prisma.sql`st2.id`,Prisma.sql`se2.id`)}) ORDER BY rec.id LIMIT ${CAP+1}`);
 const localResults=resultSources.filter(x=>resultLocal(x,scope.seriesCode));
 const localRecords=recordSources.filter(x=>recordLocal(x,scope.seriesCode));
 const selectedRecordIds=history.records.filter(r=>r.participantId===target.participantId&&appliesToTarget(target,r.stageId,r.seasonId)).map(r=>r.recordId);
 if(!sameIds(localResults.map(x=>x.id),scoped.map(x=>x.resultId))||!sameIds(localRecords.map(x=>x.id),selectedRecordIds)||localResults.some(x=>!resultCoherent(x))||localRecords.some(x=>!recordCoherent(x)))throw nationalSanctionImpactHold();
 // Global inventory retains other-series counts only. Unreconciled or
 // detached provenance is reported rather than silently treated as RU.
 const outsideResults=resultSources.filter(x=>!resultLocal(x,scope.seriesCode));
 const outsideRecords=recordSources.filter(x=>!recordLocal(x,scope.seriesCode));
 const unresolvedOutsideResults=outsideResults.filter(x=>!resultCoherent(x)||x.series===null).length;
 const unresolvedOutsideRecords=outsideRecords.filter(x=>!recordCoherent(x)||![x.recordSeries,x.stageSeries,x.seasonSeries,x.series,x.classSeries].some(v=>v!==null)||x.resultId===null).length;
 const affectedPairs=new Set(scoped.map(z=>z.seasonId+'|'+z.classId));
 const editionRows=bounded(await tx.$queryRaw<{id:string;seasonId:string;classId:string;seriesCode:string|null;publishedAt:Date;closedAt:Date|null;createdAt:Date;protocolUrl:string;hasSubject:boolean}[]>`SELECT sc.id,sc."seasonId",sc."classId",s."seriesCode",sc."publishedAt",sc."closedAt",sc."createdAt",sc."protocolUrl",EXISTS(SELECT 1 FROM "SeasonClassificationEntry" e WHERE e."classificationId"=sc.id AND e."participantId"=${target.participantId}) AS "hasSubject"
 FROM "SeasonClassification" sc JOIN "Season" s ON s.id=sc."seasonId"
 WHERE sc."publishedAt" IS NOT NULL
 AND ((s."seriesCode"=${scope.seriesCode} AND sc."seasonId"=ANY(${selectedSeasons}::text[]) AND sc."classId"=ANY(${[...new Set(scoped.map(z=>z.classId))]}::text[]))
 OR (EXISTS(SELECT 1 FROM "SeasonClassificationEntry" e WHERE e."classificationId"=sc.id AND e."participantId"=${target.participantId}) AND (${target.scope==='FORMAT'} OR sc."seasonId"=ANY(${selectedSeasons}::text[])))) ORDER BY sc.id LIMIT ${CAP+1}`);
 const relevantEditions=editionRows.filter(x=>x.hasSubject||x.seriesCode===scope.seriesCode&&affectedPairs.has(x.seasonId+'|'+x.classId));
 const localEditions=relevantEditions.filter(x=>x.seriesCode===scope.seriesCode);
 const outsideEditions=relevantEditions.filter(x=>x.seriesCode!==scope.seriesCode);
 // Hash every entry of each relevant official edition, including null
 // identities and sibling positions; counts alone miss exact title changes.
 const entries=bounded(await tx.seasonClassificationEntry.findMany({where:{classificationId:{in:relevantEditions.map(x=>x.id)}},select:{classificationId:true,participantId:true,place:true},orderBy:[{classificationId:'asc'},{place:'asc'}],take:CAP+1}));
 const finalSlots=bounded(await tx.$queryRaw<{stageId:string;seasonId:string;kind:string|null;status:string;deleted:boolean;publishedAt:Date|null;updatedAt:Date;programPublishedAt:Date|null;publishedBassRaceClasses:unknown;pointer:boolean|null}[]>`SELECT st.id AS "stageId",st."seasonId",m.kind::text AS kind,st.status::text AS status,st."isDeleted" AS deleted,st."resultsPublishedAt" AS "publishedAt",st."updatedAt",m."programPublishedAt",m."publishedBassRaceClasses",f."stageId"=st.id AS pointer
 FROM "Stage" st JOIN "Season" s ON s.id=st."seasonId" LEFT JOIN "StageMetadata" m ON m."stageId"=st.id LEFT JOIN "SeasonActiveFinal" f ON f."seasonId"=s.id WHERE s."seriesCode"=${scope.seriesCode} AND st."seasonId"=ANY(${[...new Set([...scoped.map(z=>z.seasonId),...localEditions.map(x=>x.seasonId)])]}::text[]) AND (m.kind='FINAL' OR f."stageId"=st.id) ORDER BY st.id LIMIT ${CAP+1}`);
 const projection=planNationalSanctionImpact(history,target,baselineSafe);
 const scopeTitleSources=localEditions.map(x=>({editionId:x.id,seasonId:x.seasonId,classId:x.classId,hasSubject:x.hasSubject,entryCount:entries.filter(e=>e.classificationId===x.id).length}));
 const currentGuard=await tx.$queryRaw<{blocked:boolean}[]>`SELECT usd_non_ru_sanction_history(${target.participantId},${target.scope},${target.stageId},${target.seasonId}) AS blocked`;
 if(currentGuard.length!==1||typeof currentGuard[0].blocked!=='boolean')throw nationalSanctionImpactHold();
 const hasNonRuTitle=relevantEditions.some(x=>x.hasSubject&&x.seriesCode!==null&&x.seriesCode!=='RU');
 const titleOnlyGuardGap=hasNonRuTitle&&!currentGuard[0].blocked;
 const blockers=['SPORTING_SANCTION_POLICY_NOT_APPROVED','EXACT_REVISION_WRITER_NOT_AVAILABLE'];
 if(target.scope==='FORMAT')blockers.push('GLOBAL_SCOPE_REQUIRES_ALL_SERIES_RECONCILIATION');
 if(target.action==='REVOKE')blockers.push('REINSTATEMENT_REQUIRES_INDEPENDENT_SOURCE_EVIDENCE');
 if(identityReconciliationRequired)blockers.push('ATHLETE_IDENTITY_RECONCILIATION_REQUIRED');
 if(activeIntersection.length)blockers.push('CURRENT_SANCTIONS_INTERSECT_IMMUTABLE_HISTORY');
 if(duplicateActive)blockers.push('DUPLICATE_ACTIVE_SANCTION');
 if(relevantEditions.length||finalSlots.length||projection.stages.length)blockers.push('TITLE_AND_FINAL_SOURCE_RECONCILIATION_REQUIRED');
 if(unresolvedOutsideResults||unresolvedOutsideRecords)blockers.push('OTHER_SERIES_PROVENANCE_REQUIRES_RECONCILIATION');
 if(titleOnlyGuardGap)blockers.push('TITLE_SOURCE_NOT_COVERED_BY_EXISTING_RETENTION_GUARD');
 const evidenceDigest=sanctionEvidenceHash(['usd-national-sanction-impact-evidence',1,projection.projectionDigest,epochs[0].generation,redirects,sanctions,resultSources,recordSources,relevantEditions,entries,finalSlots,currentGuard[0].blocked,blockers]);
 return {status:'HOLD' as const,authorization:'NOT_EVALUATED_INTERNAL_ONLY' as const,scope:{...scope},sanctionScope:target.scope,action:target.action,
  ...projection,evidenceDigest,epoch:epochs[0].generation,
  coverage:{verifiedLocalChain:true as const,globalCoverageVerified:false as const,projectionScope:'EXACT_NATIONAL_SERIES_ONLY' as const,
   localResultCount:localResults.length,localRecordCount:localRecords.length,otherSeriesResultCount:outsideResults.length,otherSeriesRecordCount:outsideRecords.length,
   otherSeriesPublishedTitleEditionCount:outsideEditions.length,unresolvedOutsideResults,unresolvedOutsideRecords,identityReconciliationRequired,activeIntersectionCount:activeIntersection.length,duplicateActive},
  titles:{decision:'NOT_EVALUATED' as const,publishedEditions:scopeTitleSources,finalSlotCount:finalSlots.length,finalPointerCount:finalSlots.filter(x=>x.pointer===true).length,stageAwardProjectionOnly:true as const},
  retention:{currentGuardBlocked:currentGuard[0].blocked,titleOnlyGuardGap},blockers};
}
export async function inspectInternalNationalSanctionImpact(db:Pick<PrismaService,'$transaction'>,rawScope:NationalProtocolScope,raw:unknown){
 // Validate the request before opening a transaction. No credential grants a
 // write; this helper is reserved to the internal review/rehearsal workflow.
 const scope=exactScope(rawScope),target=readNationalSanctionTarget(raw);
 return db.$transaction(async tx=>{await tx.$executeRaw`SET TRANSACTION READ ONLY`;return readInternalNationalSanctionImpact(tx,scope,target);},{isolationLevel:'RepeatableRead',maxWait:3000,timeout:30000});
}
