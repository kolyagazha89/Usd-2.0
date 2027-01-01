import {Prisma} from '../generated/prisma/client';
import {verifiedSportResult} from './sport-publication';
import {bassRaceClassSql} from '../common/bassrace-sql';

/** Official stored places already contain the discipline's tie-breaks.
 * Identity publication is applied after validity, to avoid promoting anyone. */
export function seasonFinalSource(year:number|null,classId:string|null,directionId:string|null,seasonId:string|null=null) {
 return Prisma.sql`
  WITH season_finals AS (
   SELECT g.*,s.year,
    CASE WHEN meta."programPublishedAt"=g."resultsPublishedAt" THEN meta."publishedBassRaceClasses" END AS "publishedBassRaceClasses"
   FROM "Stage" g
   JOIN "Season" s ON s.id=g."seasonId"
   JOIN "SeasonActiveFinal" pointer ON pointer."seasonId"=g."seasonId" AND pointer."stageId"=g.id
   JOIN "StageMetadata" meta ON meta."stageId"=g.id AND meta.kind='FINAL'
   WHERE g.status='COMPLETED' AND NOT g."isDeleted"
    AND (s."seriesCode" = 'RU' OR s."seriesCode" IS NULL)
    AND g."resultsPublishedAt" IS NOT NULL
    -- A pointer is necessary but not sufficient: older import/rollback paths
    -- may have left another independently active final. Never award from an
    -- ambiguous season, even if its pointer still references a valid stage.
    AND NOT EXISTS (
      SELECT 1 FROM "Stage" other JOIN "StageMetadata" om ON om."stageId"=other.id AND om.kind='FINAL'
      WHERE other."seasonId"=g."seasonId" AND other.id<>g.id AND NOT other."isDeleted"
       AND other.status IN ('PUBLISHED','COMPLETED')
    )
    ${year!==null?Prisma.sql`AND s.year=${year}`:Prisma.empty}
    ${seasonId!==null?Prisma.sql`AND s.id=${seasonId}`:Prisma.empty}
  ), official_placements AS (
   SELECT g."seasonId",g.id AS "sourceStageId",g.name AS "sourceStageName",g.year,ec."classId",
     p.id AS "participantId",m.place,m.value,m.unit, (n.id IS NOT NULL AND ${verifiedSportResult()}) AS eligible
   FROM season_finals g
   JOIN "Registration" e ON e."stageId"=g.id
   JOIN "RegistrationClass" ec ON ec."registrationId"=e.id
   -- Preserve malformed placements for conflict/completeness checks; never award them.
   LEFT JOIN "RegistrationNumber" n ON n.id=ec."numberId" AND n."registrationId"=e.id AND n."stageId"=g.id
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
  ), king_classes AS (
   SELECT g.id AS "sourceStageId",program."classId"
   FROM season_finals g
   CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(g."publishedBassRaceClasses")='array' THEN g."publishedBassRaceClasses" ELSE '[]'::jsonb END) program("classId")
   WHERE NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(g."publishedBassRaceClasses")='array' THEN g."publishedBassRaceClasses" ELSE '[]'::jsonb END) value
    WHERE jsonb_typeof(value) IS DISTINCT FROM 'string'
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
     SELECT 1 FROM king_classes kc LEFT JOIN "Class" cls ON cls.id=kc."classId"
     LEFT JOIN "Direction" direction ON direction.id=cls."directionId"
     WHERE kc."sourceStageId"=k."sourceStageId"
       AND (cls.id IS NULL OR direction.id IS NULL OR NOT ${bassRaceClassSql(Prisma.sql`direction.name`,Prisma.sql`cls.name`,Prisma.sql`cls.code`)})
   ) AND NOT EXISTS (
     SELECT 1 FROM official_placements f
     JOIN "Class" extra ON extra.id=f."classId"
     JOIN "Direction" d ON d.id=extra."directionId"
     WHERE f."sourceStageId"=k."sourceStageId"
      AND ${bassRaceClassSql(Prisma.sql`d.name`,Prisma.sql`extra.name`,Prisma.sql`extra.code`)}
      AND NOT EXISTS (SELECT 1 FROM king_classes enrolled WHERE enrolled."sourceStageId"=k."sourceStageId" AND enrolled."classId"=f."classId")
   )
   GROUP BY k."sourceStageId"
   HAVING COUNT(*)=COUNT(DISTINCT k."classId") AND COUNT(*)=COUNT(c."winnerId")
    AND COUNT(DISTINCT c."winnerId")=1
  )`;
}
