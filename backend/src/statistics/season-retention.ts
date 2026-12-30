import type {PrismaService} from '../prisma/prisma.service';

type Stage={id:string;status:string};
type ArchivedResult={verificationStatus?:string;isHistorical?:boolean};
type Entry={stageId:string;participantId:string;status:string;classes:{results:ArchivedResult[]}[]};
type Scope={year:number;participantIds:string[]};
type PriorCoverage={priorStageCount:number;priorStagesWithResults:number;returningAthletes:number};
type PriorYear=PriorCoverage&{year:number};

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

/** One read for both report years. Only selected athletes' prior existence
 * is counted; neither unfiltered historical rosters nor identities are returned. */
export function readSeasonRetention(db:PrismaService,cohorts:Scope[]){
 return db.$queryRaw<PriorYear[]>`
 WITH scope AS MATERIALIZED (
  SELECT * FROM jsonb_to_recordset(${JSON.stringify(cohorts)}::jsonb) AS a(year int, "participantIds" jsonb)
 ), scope_people AS MATERIALIZED (
  SELECT sc.year, p.id
  FROM scope sc CROSS JOIN LATERAL jsonb_array_elements_text(sc."participantIds") AS p(id)
 ), prior_stages AS MATERIALIZED (
  SELECT st.id, s.year FROM "Stage" st JOIN "Season" s ON s.id=st."seasonId"
  WHERE st.status='COMPLETED' AND NOT st."isDeleted"
   AND (s."seriesCode" = 'RU' OR s."seriesCode" IS NULL) AND s.year < (SELECT max(year) FROM scope)
 ), coverage AS (
  SELECT ps.year, count(*)::int AS stages, count(*) FILTER (WHERE EXISTS (
   SELECT 1 FROM "Registration" r JOIN "Result" score ON score."registrationId"=r.id
   WHERE r."stageId"=ps.id AND r.status='ACTIVE' AND (
    score."verificationStatus"='VERIFIED' OR (NOT score."isHistorical" AND score."verificationStatus"='NOT_REQUIRED')
   )
  ))::int AS covered
  FROM prior_stages ps GROUP BY ps.year
 ), earliest AS (
  SELECT r."participantId" AS id, min(ps.year) AS year
  FROM (SELECT DISTINCT id FROM scope_people) athlete
  JOIN "Registration" r ON r."participantId"=athlete.id
  JOIN prior_stages ps ON ps.id=r."stageId"
  WHERE r.status='ACTIVE' AND EXISTS (
   SELECT 1 FROM "Result" score WHERE score."registrationId"=r.id AND (
    score."verificationStatus"='VERIFIED' OR (NOT score."isHistorical" AND score."verificationStatus"='NOT_REQUIRED')
   )
  )
  GROUP BY r."participantId"
 )
 SELECT sc.year,
  (SELECT coalesce(sum(c.stages),0)::int FROM coverage c WHERE c.year<sc.year) AS "priorStageCount",
  (SELECT coalesce(sum(c.covered),0)::int FROM coverage c WHERE c.year<sc.year) AS "priorStagesWithResults",
  (SELECT count(*)::int FROM scope_people p JOIN earliest e ON e.id=p.id WHERE p.year=sc.year AND e.year<sc.year) AS "returningAthletes"
 FROM scope sc`;
}
