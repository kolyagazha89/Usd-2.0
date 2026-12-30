import { Prisma } from '../generated/prisma/client';

// Trim the same Unicode characters as String.trim() in mayPublish().
const consentWhitespace = '\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff';

export function publicIdentityConsent(version: string | null) {
  const document = version?.slice(version.indexOf('@') + 1);
  if (!document) return Prisma.sql`FALSE`;
  return Prisma.sql`p."isPublic" AND p."publicationConsentAt" IS NOT NULL
    AND p."publicationConsentVersion" ~ '^publication-v[^@]+@legal-document-photoProfileConsent-[A-Za-z0-9-]+$'
    AND split_part(p."publicationConsentVersion", '@', 2) = ${document}
    AND btrim(coalesce(p."publicationRestrictions", ''), ${consentWhitespace}) = ''
    AND jsonb_typeof(p."publicationConsent") = 'object'
    AND p."publicationConsent" @> '{"identity":true}'::jsonb`;
}

export function publicAwardConsent(version: string | null) {
  return Prisma.sql`${publicIdentityConsent(version)} AND p."publicationConsent" @> '{"results":true}'::jsonb`;
}

/** e = registration, p = participant, m = result, g = stage. */
export function verifiedSportResult() {
  return Prisma.sql`e.status = 'ACTIVE' AND NOT g."isDeleted"
    AND g.status IN ('PUBLISHED','COMPLETED') AND g."resultsPublishedAt" IS NOT NULL
    AND (m."verificationStatus" = 'VERIFIED' OR (NOT m."isHistorical" AND m."verificationStatus" = 'NOT_REQUIRED'))
    AND NOT EXISTS (
      SELECT 1 FROM "Disqualification" x WHERE x."participantId" = p.id AND x.status = 'ACTIVE'
        AND (x.scope = 'FORMAT' OR (x.scope = 'STAGE' AND x."stageId" = g.id)
          OR (x.scope = 'SEASON' AND x."seasonId" = g."seasonId"))
    )`;
}

export function verifiedSeasonParticipation() {
  return Prisma.sql`EXISTS (
    SELECT 1 FROM "Registration" e
    JOIN "Stage" g ON g.id=e."stageId" AND g."seasonId"=sc."seasonId"
    JOIN "RegistrationClass" ec ON ec."registrationId"=e.id AND ec."classId"=sc."classId"
    JOIN "RegistrationNumber" n ON n.id=ec."numberId" AND n."registrationId"=e.id AND n."stageId"=g.id
    JOIN "Result" m ON m."registrationId"=e.id AND m."registrationClassId"=ec.id
    WHERE e."participantId"=p.id AND ${verifiedSportResult()}
  ) AND NOT EXISTS (SELECT 1 FROM "ParticipantMergeRedirect" x WHERE x."sourceId"=p.id)`;
}

// Preserve the approved edition. A profile merge resolves to the current identity
// unless two places in the same edition would now belong to that person.
export function canonicalSeasonAthlete() {
  return Prisma.sql`LEFT JOIN "ParticipantMergeRedirect" forward ON forward."sourceId"=e."participantId"
    JOIN "Participant" p ON p.id=coalesce(forward."targetId",e."participantId")`;
}

export function uniqueSeasonPlacement() {
  return Prisma.sql`NOT EXISTS (
    SELECT 1 FROM "SeasonClassificationEntry" sibling
    LEFT JOIN "ParticipantMergeRedirect" other ON other."sourceId"=sibling."participantId"
    WHERE sibling."classificationId"=sc.id AND sibling.place<>e.place
      AND coalesce(other."targetId",sibling."participantId")=p.id
  )`;
}
