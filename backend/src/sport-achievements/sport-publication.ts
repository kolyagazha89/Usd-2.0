import { Prisma } from '../generated/prisma/client';

// Trim the same Unicode characters as String.trim() in mayPublish().
const consentWhitespace = '\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff';

export function publicAwardConsent(version: string | null) {
  const document = version?.slice(version.indexOf('@') + 1);
  if (!document) return Prisma.sql`FALSE`;
  return Prisma.sql`p."isPublic" AND p."publicationConsentAt" IS NOT NULL
    AND p."publicationConsentVersion" ~ '^publication-v[^@]+@legal-document-photoProfileConsent-[A-Za-z0-9-]+$'
    AND split_part(p."publicationConsentVersion", '@', 2) = ${document}
    AND btrim(coalesce(p."publicationRestrictions", ''), ${consentWhitespace}) = ''
    AND jsonb_typeof(p."publicationConsent") = 'object'
    AND p."publicationConsent" @> '{"identity":true,"results":true}'::jsonb`;
}
