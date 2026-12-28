import {Prisma} from '../generated/prisma/client';
import {verifiedSportResult} from './sport-publication';

/** Official stored places already contain the discipline's tie-breaks.
 * Identity publication is applied after validity, to avoid promoting anyone. */
export function seasonFinalSource(year:number|null,classId:string|null,directionId:string|null) {
 return Prisma.sql`
  WITH season_finals AS (
   SELECT g.*,s.year,
    CASE WHEN meta."programPublishedAt"=g."resultsPublishedAt" THEN meta."publishedBassRaceClasses" END AS "publishedBassRaceClasses"
   FROM "Stage" g
   JOIN "Season" s ON s.id=g."seasonId"
   JOIN "SeasonActiveFinal" pointer ON pointer."seasonId"=g."seasonId" AND pointer."stageId"=g.id
   JOIN "StageMetadata" meta ON meta."stageId"=g.id AND meta.kind='FINAL'
   WHERE g.status='COMPLETED' AND NOT g."isDeleted"
    AND g."resultsPublishedAt" IS NOT NULL
    ${year!==null?Prisma.sql`AND s.year=${year}`:Prisma.empty}
  ), official_placements AS (
   SELECT g."seasonId",g.id AS "sourceStageId",g.name AS "sourceStageName",g.year,ec."classId",
     p.id AS "participantId",m.place,m.value,m.unit, ${verifiedSportResult()} AS eligible
   FROM season_finals g
   JOIN "Registration" e ON e."stageId"=g.id
   JOIN "RegistrationClass" ec ON ec."registrationId"=e.id
   JOIN "Result" m ON m."registrationId"=e.id AND m."registrationClassId"=ec.id
   LEFT JOIN "ParticipantMergeRedirect" alias ON alias."sourceId"=e."participantId"
   JOIN "Participant" p ON p.id=coalesce(alias."targetId",e."participantId")
   -- A recorded but unplaced BassRace result must still count when checking
   -- completeness. Cancelled registrations never enter the official field.
   WHERE e.status='ACTIVE'
  ), final_placements AS (
   SELECT f.* FROM official_placements f JOIN "Class" c ON c.id=f."classId"
   WHERE f.place BETWEEN 1 AND 3
    ${classId?Prisma.sql`AND c.id=${classId}`:Prisma.empty}
    ${directionId?Prisma.sql`AND c."directionId"=${directionId}`:Prisma.empty}
    AND NOT EXISTS (
     SELECT 1 FROM "SeasonClassification" sc WHERE sc."seasonId"=f."seasonId"
      AND sc."classId"=f."classId" AND sc."publishedAt" IS NOT NULL
    )
  ), valid_final_classes AS (
   SELECT "sourceStageId","classId" FROM final_placements GROUP BY "sourceStageId","classId"
   -- Check conflicting places before filtering out unconfirmed rows.
   HAVING COUNT(*) FILTER(WHERE place=1 AND eligible)=1
    AND COUNT(*)=COUNT(DISTINCT place) AND COUNT(*)=COUNT(DISTINCT "participantId")
  ), king_programmes AS (
   SELECT id AS "sourceStageId",
    CASE WHEN jsonb_typeof("publishedBassRaceClasses")='array' THEN "publishedBassRaceClasses"
         WHEN "publishedBassRaceClasses"->'version'='2'::jsonb
          AND jsonb_typeof("publishedBassRaceClasses"->'classIds')='array'
          AND jsonb_typeof("publishedBassRaceClasses"->'otherClasses')='object'
         THEN "publishedBassRaceClasses"->'classIds'
         ELSE '[]'::jsonb END AS classes,
    CASE WHEN "publishedBassRaceClasses"->'version'='2'::jsonb
         THEN "publishedBassRaceClasses"->'otherClasses' END AS others
   FROM season_finals
  ), king_classes AS (
   SELECT g."sourceStageId",program."classId"
   FROM king_programmes g
   CROSS JOIN LATERAL jsonb_array_elements_text(g.classes) program("classId")
  ), checked_king_classes AS (
   SELECT k."sourceStageId",k."classId",MIN(f."participantId") FILTER(WHERE f.place=1) AS "winnerId"
   FROM king_classes k LEFT JOIN official_placements f
    ON f."sourceStageId"=k."sourceStageId" AND f."classId"=k."classId"
   GROUP BY k."sourceStageId",k."classId"
   HAVING COUNT(*) FILTER(WHERE f.place=1)=1 AND BOOL_AND(f.eligible)
    AND MIN(f.place)>=1 AND COUNT(*)=COUNT(DISTINCT f.place)
    AND COUNT(*)=COUNT(DISTINCT f."participantId")
  ), kings AS (
   SELECT k."sourceStageId",MIN(c."winnerId") AS "participantId"
   FROM king_classes k LEFT JOIN checked_king_classes c USING("sourceStageId","classId")
   JOIN king_programmes programme ON programme."sourceStageId"=k."sourceStageId"
   WHERE NOT EXISTS (
     SELECT 1 FROM official_placements f
     JOIN "Class" extra ON extra.id=f."classId"
     JOIN "Direction" d ON d.id=extra."directionId"
     WHERE f."sourceStageId"=k."sourceStageId"
      AND (
       (programme.others IS NULL AND regexp_replace(lower(d.name),'[[:space:]_-]','','g')='bassrace')
       OR (programme.others IS NOT NULL AND programme.others->extra.id
           IS DISTINCT FROM jsonb_build_array(extra."directionId",d.name,extra.code,extra.name))
      )
      AND NOT EXISTS (SELECT 1 FROM king_classes enrolled WHERE enrolled."sourceStageId"=k."sourceStageId" AND enrolled."classId"=f."classId")
   )
   AND NOT EXISTS (
     SELECT 1 FROM "StageClass" assigned
     JOIN "Class" extra ON extra.id=assigned."classId"
     JOIN "Direction" d ON d.id=extra."directionId"
     WHERE assigned."stageId"=k."sourceStageId" AND assigned."isActive"
      AND programme.others IS NOT NULL
      AND programme.others->extra.id IS DISTINCT FROM jsonb_build_array(extra."directionId",d.name,extra.code,extra.name)
      AND NOT EXISTS (SELECT 1 FROM king_classes enrolled WHERE enrolled."sourceStageId"=k."sourceStageId" AND enrolled."classId"=extra.id)
   )
   GROUP BY k."sourceStageId"
   HAVING COUNT(*)=COUNT(DISTINCT k."classId") AND COUNT(*)=COUNT(c."winnerId")
    AND COUNT(DISTINCT c."winnerId")=1
  )`;
}
