import {BadRequestException,ConflictException} from '@nestjs/common';
import type {PrismaService} from '../prisma/prisma.service';

type Stage={id:string;status:string};
type ArchivedResult={verificationStatus?:string;isHistorical?:boolean};
type Entry={stageId:string;participantId:string;status:string;classes:{results:ArchivedResult[]}[]};
export type SeasonRetentionCohort={seasonId:string;seriesCode:string;year:number;participantIds:string[]};
type PriorCoverage={priorStageCount:number;priorStagesWithResults:number;returningAthletes:number};
type PriorCohort=PriorCoverage&Pick<SeasonRetentionCohort,'seasonId'|'seriesCode'|'year'>;

export function measuredSeasonAthletes(stages:Stage[],entries:Entry[]){
 const completed=new Set(stages.filter(stage=>stage.status==='COMPLETED').map(stage=>stage.id));
 return [...new Set(entries.filter(row=>row.status==='ACTIVE'&&completed.has(row.stageId)&&row.classes.some(entry=>
  entry.results.some(result=>result.verificationStatus==='VERIFIED'||(!result.isHistorical&&result.verificationStatus==='NOT_REQUIRED')),
 )).map(row=>row.participantId))];
}

export function summarizeSeasonRetention(measuredAthletes:number,prior?:PriorCoverage){
 const {priorStageCount=0,priorStagesWithResults=0,returningAthletes=0}=prior??{};
 const covered=measuredAthletes>0&&priorStagesWithResults>0;
 return {
  measuredAthletes,
  withPriorResult:covered?returningAthletes:null,
  withoutPriorResult:covered?measuredAthletes-returningAthletes:null,
  priorStageCount,
  priorStagesWithResults,
 };
}

/** Identity is the exact season and its canonical series, never year alone.
 * The selected athletes' prior existence is counted without returning identities. */
export async function readSeasonRetention(db:PrismaService,cohorts:SeasonRetentionCohort[]):Promise<PriorCohort[]>{
 if(!cohorts.length)return [];
 const requested=new Map<string,SeasonRetentionCohort>();
 for(const cohort of cohorts){
  if(typeof cohort.seasonId!=='string'||!cohort.seasonId.trim()||
   typeof cohort.seriesCode!=='string'||cohort.seriesCode.trim()!==cohort.seriesCode||
   !/^[A-Z][A-Z0-9_-]{1,31}$/.test(cohort.seriesCode)||!Number.isSafeInteger(cohort.year)||
   !Array.isArray(cohort.participantIds)||cohort.participantIds.some(id=>typeof id!=='string'||!id.trim())||
   requested.has(cohort.seasonId))throw new BadRequestException('Некорректная или повторяющаяся выборка сезона');
  requested.set(cohort.seasonId,{...cohort,participantIds:[...new Set(cohort.participantIds)]});
 }
 const rows=await db.$queryRaw<PriorCohort[]>`
 WITH requested AS MATERIALIZED (
  SELECT * FROM jsonb_to_recordset(${JSON.stringify([...requested.values()])}::jsonb)
   AS a("seasonId" text, "seriesCode" text, year int, "participantIds" jsonb)
 ), scope AS MATERIALIZED (
  SELECT sc.* FROM requested sc JOIN "Season" s ON s.id=sc."seasonId"
   AND COALESCE(s."seriesCode",'RU')=sc."seriesCode" AND s.year=sc.year
 ), scope_people AS MATERIALIZED (
  SELECT DISTINCT sc."seasonId", p.id
  FROM scope sc CROSS JOIN LATERAL jsonb_array_elements_text(sc."participantIds") AS p(id)
 ), prior_stages AS MATERIALIZED (
  SELECT sc."seasonId" AS "cohortId", st.id
  FROM scope sc JOIN "Season" s ON COALESCE(s."seriesCode",'RU')=sc."seriesCode" AND s.year < sc.year
  JOIN "Stage" st ON st."seasonId"=s.id
  WHERE st.status='COMPLETED' AND NOT st."isDeleted"
 ), coverage AS (
  SELECT ps."cohortId", count(*)::int AS stages, count(*) FILTER (WHERE EXISTS (
   SELECT 1 FROM "Registration" r JOIN "Result" score ON score."registrationId"=r.id
   JOIN "RegistrationClass" rc ON rc.id=score."registrationClassId" AND rc."registrationId"=r.id
   JOIN "RegistrationNumber" rn ON rn.id=rc."numberId" AND rn."registrationId"=r.id AND rn."stageId"=r."stageId"
   WHERE r."stageId"=ps.id AND r.status='ACTIVE' AND (
    score."verificationStatus"='VERIFIED' OR (NOT score."isHistorical" AND score."verificationStatus"='NOT_REQUIRED')
   )
  ))::int AS covered
  FROM prior_stages ps GROUP BY ps."cohortId"
 ), returning_athletes AS (
  SELECT p."seasonId",count(*)::int AS athletes
  FROM scope_people p WHERE EXISTS (
   SELECT 1 FROM "Registration" r JOIN prior_stages ps ON ps.id=r."stageId"
   WHERE r."participantId"=p.id AND ps."cohortId"=p."seasonId" AND r.status='ACTIVE' AND EXISTS (
    SELECT 1 FROM "Result" score
    JOIN "RegistrationClass" rc ON rc.id=score."registrationClassId" AND rc."registrationId"=r.id
    JOIN "RegistrationNumber" rn ON rn.id=rc."numberId" AND rn."registrationId"=r.id AND rn."stageId"=r."stageId"
    WHERE score."registrationId"=r.id AND (
     score."verificationStatus"='VERIFIED' OR (NOT score."isHistorical" AND score."verificationStatus"='NOT_REQUIRED')
    )
   )
  ) GROUP BY p."seasonId"
 )
 SELECT sc."seasonId",sc."seriesCode",sc.year,
  coalesce(c.stages,0)::int AS "priorStageCount",
  coalesce(c.covered,0)::int AS "priorStagesWithResults",
  coalesce(r.athletes,0)::int AS "returningAthletes"
 FROM scope sc
 LEFT JOIN coverage c ON c."cohortId"=sc."seasonId"
 LEFT JOIN returning_athletes r ON r."seasonId"=sc."seasonId"`;
 // A stale or inconsistent season cannot be displayed as zero history.
 const byId=new Map(rows.map(row=>[row.seasonId,row]));
 if(rows.length!==requested.size||byId.size!==requested.size||[...requested].some(([id,cohort])=>{
  const row=byId.get(id);
  return !row||row.seriesCode!==cohort.seriesCode||row.year!==cohort.year;
 }))throw new ConflictException('Состав сезонов изменился. Обновите отчёт.');
 return [...requested.keys()].map(id=>byId.get(id)!);
}
