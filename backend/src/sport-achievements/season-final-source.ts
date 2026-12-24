import {Prisma} from '../generated/prisma/client';
import {bassRaceClassSql} from '../common/bassrace-class';
import {verifiedSportResult} from './sport-publication';

/** Official stored places already contain the discipline's tie-breaks.
 * Identity publication is applied after validity, to avoid promoting anyone. */
export function seasonFinalSource(year:number|null,classId:string|null,directionId:string|null) {
 return Prisma.sql`
  WITH season_finals AS (
   SELECT g.*,s.year,
    CASE WHEN meta."programPublishedAt"=g."resultsPublishedAt" THEN COALESCE(meta."publishedBassRaceClassesV2",meta."publishedBassRaceClasses") END AS "publishedBassRaceClasses",
    meta."publishedBassRaceClassesV2" IS NOT NULL AS "strictBassRaceProgramme",
    meta."protectedBassRaceClassIdsV2" AS "protectedBassRaceClassIdsV2"
   FROM "Stage" g
   JOIN "Season" s ON s.id=g."seasonId"
   JOIN "SeasonActiveFinal" pointer ON pointer."seasonId"=g."seasonId" AND pointer."stageId"=g.id
   JOIN "StageMetadata" meta ON meta."stageId"=g.id AND meta.kind='FINAL'
   WHERE g.status='COMPLETED' AND NOT g."isDeleted"
    AND g."resultsPublishedAt" IS NOT NULL
    ${year!==null?Prisma.sql`AND s.year=${year}`:Prisma.empty}
  ), official_placements AS (
   SELECT g."seasonId",g.id AS "sourceStageId",g.name AS "sourceStageName",g.year,ec."classId",
     p.id AS "participantId",m.place,m.value,m.unit,g."strictBassRaceProgramme",g."protectedBassRaceClassIdsV2", ${verifiedSportResult()} AS eligible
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
  ), strict_programme_classes AS (
   -- A late class assignment, imported measurement or class rename can change
   -- eligibility after the freeze. Read from current rows in the same SQL
   -- snapshot; never mutate the frozen list to make a nomination eligible.
   SELECT g.id AS "sourceStageId",sc."classId"
   FROM season_finals g JOIN "StageClass" sc ON sc."stageId"=g.id
   WHERE g."strictBassRaceProgramme" AND sc."isActive"
   UNION
   SELECT g.id AS "sourceStageId",rc."classId"
   FROM season_finals g
   JOIN "Registration" e ON e."stageId"=g.id AND e.status='ACTIVE'
   JOIN "RegistrationClass" rc ON rc."registrationId"=e.id
   JOIN "Result" m ON m."registrationId"=e.id AND m."registrationClassId"=rc.id
   WHERE g."strictBassRaceProgramme"
  ), king_classes AS (
   SELECT g.id AS "sourceStageId",program."classId"
   FROM season_finals g
   CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(g."publishedBassRaceClasses")='array' THEN g."publishedBassRaceClasses" ELSE '[]'::jsonb END) program("classId")
   WHERE NOT g."strictBassRaceProgramme" OR NOT EXISTS (
     SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(g."publishedBassRaceClasses")='array'
        THEN g."publishedBassRaceClasses" ELSE '[]'::jsonb END) item(value)
     WHERE jsonb_typeof(item.value)<>'string'
   )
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
   WHERE NOT EXISTS (
     SELECT 1 FROM official_placements f
     JOIN "Class" extra ON extra.id=f."classId"
     JOIN "Direction" d ON d.id=extra."directionId"
     WHERE f."sourceStageId"=k."sourceStageId"
      AND regexp_replace(lower(d.name),'[[:space:]_-]','','g')='bassrace'
      AND NOT EXISTS (SELECT 1 FROM king_classes enrolled WHERE enrolled."sourceStageId"=k."sourceStageId" AND enrolled."classId"=f."classId")
   )
   AND NOT EXISTS (
     SELECT 1 FROM strict_programme_classes extra
     JOIN "Class" c ON c.id=extra."classId"
     JOIN "Direction" d ON d.id=c."directionId"
     JOIN season_finals g ON g.id=extra."sourceStageId"
     WHERE extra."sourceStageId"=k."sourceStageId"
      AND (g."protectedBassRaceClassIdsV2" ? extra."classId" OR ${bassRaceClassSql(Prisma.sql`c.name`,Prisma.sql`c.code`,Prisma.sql`d.name`)})
      AND NOT EXISTS (SELECT 1 FROM king_classes enrolled WHERE enrolled."sourceStageId"=k."sourceStageId" AND enrolled."classId"=extra."classId")
   )
   AND NOT EXISTS (
     SELECT 1 FROM king_classes enrolled
     JOIN season_finals g ON g.id=enrolled."sourceStageId" AND g."strictBassRaceProgramme"
     LEFT JOIN "Class" c ON c.id=enrolled."classId"
     LEFT JOIN "Direction" d ON d.id=c."directionId"
     WHERE enrolled."sourceStageId"=k."sourceStageId"
      AND NOT COALESCE(${bassRaceClassSql(Prisma.sql`c.name`,Prisma.sql`c.code`,Prisma.sql`d.name`)},false)
   )
   GROUP BY k."sourceStageId"
   HAVING COUNT(*)=COUNT(DISTINCT k."classId") AND COUNT(*)=COUNT(c."winnerId")
    AND COUNT(DISTINCT c."winnerId")=1
  )`;
}
