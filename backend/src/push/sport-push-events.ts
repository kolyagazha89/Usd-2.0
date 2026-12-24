import {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {isRecordClassExcluded,recordClassVisibility} from '../records/record-publication';
import {canonicalSeasonAthlete,uniqueSeasonPlacement,verifiedSeasonParticipation,verifiedSportResult} from '../sport-achievements/sport-publication';
import type {PushTemplateKey} from './push-templates';

type SportEvent = {eventKey:string;userId:string;template:PushTemplateKey};
export const sportEventPrefix='sport:';
export const sportAccountPath='/participant?tab=profile&section=achievements';

export async function sportPushEvents(db:PrismaService, now:Date,
  {queuedKeys,enabledTemplates}:{queuedKeys?:string[];enabledTemplates?:PushTemplateKey[]} = {}) {
  if (queuedKeys?.length===0 || enabledTemplates?.length===0) return [];
  const since=new Date(now.getTime()-86400000);
  const [settings,classes]=await Promise.all([
    db.siteSettings.findUnique({where:{id:'default'},select:{catalogs:true}}),
    db.class.findMany({select:{id:true,code:true,name:true,direction:{select:{name:true}}}}),
  ]);
  const visibility=recordClassVisibility(settings?.catalogs);
  const excluded=classes.filter(row=>visibility[row.id]===false||isRecordClassExcluded(row)).map(row=>row.id);
  const visibleClass=excluded.length ? Prisma.sql`c."classId" NOT IN (${Prisma.join(excluded)})` : Prisma.sql`TRUE`;
  const recordable=Prisma.sql`${visibleClass} AND NOT EXISTS (SELECT 1 FROM "StageMetadata" meta
    WHERE meta."stageId"=c.stage AND meta."protectedBassRaceClassIdsV2" ? c."classId")`;
  return db.$queryRaw<SportEvent[]>`
    WITH subscribed AS (
      SELECT u.id,u."participantId" FROM "User" u
      WHERE u."isActive" AND u."emailVerifiedAt" IS NOT NULL AND u."participantId" IS NOT NULL
      AND EXISTS(SELECT 1 FROM "PushSubscription" d WHERE d."userId"=u.id AND d.announcements)
    ), recent AS (
      SELECT p.id AS person,u.id AS "userId",g.id AS stage,g.date,g."resultsPublishedAt",
        ec."classId",e."rulesVersion",m.id,m.place,m.unit,m.value,m."isHistorical"
      FROM subscribed u JOIN "Participant" p ON p.id=u."participantId"
      JOIN "Registration" e ON e."participantId"=p.id
      JOIN "Stage" g ON g.id=e."stageId"
      JOIN "RegistrationClass" ec ON ec."registrationId"=e.id
      JOIN "Result" m ON m."registrationId"=e.id AND m."registrationClassId"=ec.id
      WHERE ${verifiedSportResult()}
      AND NOT EXISTS(SELECT 1 FROM "ParticipantMergeRedirect" x WHERE x."sourceId"=p.id)
      AND (g."resultsPublishedAt" BETWEEN ${since} AND ${now} OR
        (NOT m."isHistorical" AND m."updatedAt" BETWEEN ${since} AND ${now}) OR
        EXISTS(SELECT 1 FROM "Record" r WHERE r."resultId"=m.id AND r."isCurrent" AND r."createdAt" BETWEEN ${since} AND ${now}))
    ), events AS (
      SELECT 'sport:stage:'||stage||':'||"userId" AS "eventKey","userId",'sportResults' AS template
      FROM recent WHERE "resultsPublishedAt" BETWEEN ${since} AND ${now}
      UNION
      SELECT 'sport:podium:'||stage||':'||"classId"||':'||person,"userId",'sportAward'
      FROM recent WHERE place BETWEEN 1 AND 3 AND NOT "isHistorical"
      UNION
      SELECT 'sport:record:'||c.id,c."userId",'sportRecord'
      FROM recent c JOIN "Record" r ON r."resultId"=c.id AND r."classId"=c."classId"
      WHERE r."isCurrent" AND ${recordable} AND NOT c."isHistorical"
      UNION
      SELECT 'sport:personal:'||c.id,c."userId",'sportPersonalBest'
      FROM recent c WHERE ${recordable} AND NOT c."isHistorical" AND c.value > (
        SELECT MAX(m.value)
        FROM "Registration" e JOIN "Stage" g ON g.id=e."stageId"
        JOIN "RegistrationClass" ec ON ec."registrationId"=e.id AND ec."classId"=c."classId"
        JOIN "Result" m ON m."registrationId"=e.id AND m."registrationClassId"=ec.id
        JOIN "Participant" p ON p.id=e."participantId"
        WHERE e."participantId"=c.person AND ${verifiedSportResult()}
          AND g.date<c.date AND m.unit=c.unit AND e."rulesVersion" IS NOT DISTINCT FROM c."rulesVersion"
          AND NOT EXISTS (SELECT 1 FROM "StageMetadata" meta WHERE meta."stageId"=g.id AND meta."protectedBassRaceClassIdsV2" ? ec."classId")
      )
      UNION
      SELECT 'sport:season:'||sc."seasonId"||':'||sc."classId"||':'||p.id,u.id,'sportAward'
      FROM "SeasonClassification" sc JOIN "SeasonClassificationEntry" e ON e."classificationId"=sc.id
      ${canonicalSeasonAthlete()} JOIN subscribed u ON u."participantId"=p.id
      WHERE sc."publishedAt" BETWEEN ${since} AND ${now} AND sc."closedAt" IS NULL AND ${verifiedSeasonParticipation()} AND ${uniqueSeasonPlacement()}
      UNION
      SELECT 'sport:review:'||a.id||':'||((extract(epoch FROM a."reviewedAt")*1000)::bigint)::text,u.id,
        CASE a.status WHEN 'APPROVED' THEN 'sportExternalApproved'
          WHEN 'REVOKED' THEN 'sportExternalRevoked' ELSE 'sportExternalRejected' END
      FROM "ExternalAchievement" a JOIN subscribed u ON u.id=a."userId"
      WHERE a.status IN ('APPROVED','REJECTED','REVOKED') AND a."reviewedAt" BETWEEN ${since} AND ${now}
    )
    SELECT * FROM events
    WHERE ${queuedKeys
      ? Prisma.sql`"eventKey" IN (${Prisma.join(queuedKeys)})`
      : Prisma.sql`NOT EXISTS(SELECT 1 FROM "PushMessage" m WHERE m."eventKey"=events."eventKey")`}
    ${enabledTemplates?Prisma.sql`AND template IN (${Prisma.join(enabledTemplates)})`:Prisma.empty}
    ORDER BY "eventKey" LIMIT 200
  `;
}
