-- Internal prospective correction dossiers must not omit applicable sanctions
-- on either end of a historical participant alias. Preserve all old published
-- results, records and dossier receipts, and do not infer identity/revocation.
-- The established bounded alias resolver from 184 treats both directions as
-- connected evidence and HOLDs on more than 256 IDs. Check exact stage and
-- season membership; unrelated stage/season sanctions remain outside the scope.
CREATE FUNCTION usd_country_correction_sanction_graph_safe(nation TEXT, series TEXT)
RETURNS boolean LANGUAGE plpgsql VOLATILE AS $$
DECLARE member record; related_ids TEXT[]; member_count integer:=0;
BEGIN
 FOR member IN
  SELECT reg."participantId" AS person,
    array_agg(DISTINCT p."stageId") AS stages,
    array_agg(DISTINCT p."seasonId") AS seasons
  FROM usd_country_official_chain_receipts p
  JOIN "Registration" reg ON reg."stageId"=p."stageId"
  WHERE p."countryCode"=nation AND p."seriesCode"=series
    AND EXISTS(SELECT 1 FROM "Result" z WHERE z."registrationId"=reg.id)
  GROUP BY reg."participantId" ORDER BY reg."participantId" LIMIT 1001
 LOOP
  member_count:=member_count+1;
  IF member_count>1000 OR member.person IS NULL THEN RETURN false; END IF;
  related_ids:=usd_country_title_identity_ids(member.person);
  IF COALESCE(cardinality(related_ids),0)<1 OR (member.person=ANY(related_ids)) IS DISTINCT FROM true THEN RETURN false; END IF;
  IF EXISTS(SELECT 1 FROM "Disqualification" d
    WHERE d.status='ACTIVE' AND d."participantId"=ANY(related_ids)
    AND (d.scope='FORMAT' OR d.scope='SEASON' AND d."seasonId"=ANY(member.seasons)
     OR d.scope='STAGE' AND d."stageId"=ANY(member.stages))) THEN RETURN false; END IF;
 END LOOP;
 RETURN member_count>0;
EXCEPTION WHEN check_violation THEN
 -- Unknown identity coverage is itself a HOLD, not a truncated answer. Do
 -- not translate unrelated data/SQL failures.
 IF SQLERRM='NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED' THEN RETURN false; END IF;
 RAISE;
END; $$;

-- Fence the identity graph before the existing append proof. Authority,
-- Disqualification and official history keep their established locks; this
-- lock also survives through the existing deferred current_safe recheck.
CREATE FUNCTION usd_country_correction_revision_lock_aliases() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 LOCK TABLE "ParticipantMergeRedirect" IN SHARE MODE NOWAIT;
 RETURN NEW;
END; $$;
CREATE TRIGGER "CountryOfficialCorrectionRevision_00_identity_alias_lock"
 BEFORE INSERT ON "CountryOfficialCorrectionRevision" FOR EACH ROW
 EXECUTE FUNCTION usd_country_correction_revision_lock_aliases();

-- Keep the exact existing authority/legal/venue/direct sanction checks.
-- Both existing BEFORE INSERT and deferred completion invoke this function.
CREATE OR REPLACE FUNCTION usd_country_correction_current_safe(r "CountryOfficialCorrectionRevision") RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(
  SELECT 1 FROM "CountryPartnerAdminAuthority" g JOIN "User" u ON u.id=g."userId"
  JOIN "RegionalStaffAssignmentDraft" d ON d."userId"=u.id
  JOIN "RegionalStaffReadAuthority" cal ON cal."operationId"=g."calendarOperationId" AND cal."userId"=u.id
  JOIN "RegionalStaffActivationHold" h ON h."operationId"=cal."holdOperationId" AND h."userId"=u.id
  JOIN "CompetitionSeries" cs ON cs.code=g."seriesCode" JOIN "Country" c ON c.code=cs."countryCode"
  WHERE g."operationId"=r."grantOperationId" AND g."receiptDigest"=r."grantReceiptDigest" AND g."userId"=r."actorId" AND g.kind='ACTIVE_COUNTRY_ADMIN' AND g."countryCode"=r."countryCode" AND g."seriesCode"=r."seriesCode"
   AND u.role='PARTICIPANT' AND u."sportAuthorityMode"='SCOPED' AND u."customRoleId" IS NULL AND u."isActive" AND u."emailVerifiedAt" IS NOT NULL AND u."regionalReadAuthorityRevision"=g."calendarOperationId"
   AND d.role='PARTNER' AND d."stageId" IS NULL AND (d.revision,d."seriesCode",d."countryCode")=(g."draftRevision",g."seriesCode",g."countryCode")
   AND cal.kind='ACTIVE_READ_ONLY' AND cal.role='PARTNER' AND cal."stageId" IS NULL AND cal."receiptDigest"=g."calendarReceiptDigest" AND h.kind='PREPARED_HOLD' AND h."receiptDigest"=cal."holdReceiptDigest"
   AND cs.kind='NATIONAL' AND cs."isEnabled" AND c."isEnabled" AND c.code=r."countryCode"
   AND NOT EXISTS(SELECT 1 FROM "CountryPartnerAdminAuthority" n WHERE n."userId"=u.id AND n.generation>g.generation)
   AND NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" n WHERE n."userId"=u.id AND n.generation>cal.generation)
   AND NOT EXISTS(SELECT 1 FROM "RegionalStaffActivationHold" n WHERE n."userId"=u.id AND n.generation>h.generation)
   AND NOT EXISTS(SELECT 1 FROM "UserSeriesRoleGrant" WHERE "userId"=u.id) AND NOT EXISTS(SELECT 1 FROM "UserStageRoleGrant" WHERE "userId"=u.id)
 ) AND EXISTS(SELECT 1 FROM "SiteSettings" ss JOIN "Stage" st ON st.id=r."stageId" WHERE ss.id='default'
  AND ss.legal->'legalApproved'='true'::jsonb AND ss.legal->>'legalVersion'=r."legalVersion"
  AND jsonb_typeof(ss.legal#>'{documents,officialProtocolConsent,targetId}')='string' AND ss.legal#>>'{documents,officialProtocolConsent,targetId}' LIKE 'legal-document-officialProtocolConsent-%' AND length(ss.legal#>>'{documents,officialProtocolConsent,targetId}')>length('legal-document-officialProtocolConsent-')
  AND jsonb_typeof(ss.legal#>'{documents,officialProtocolConsent,url}')='string' AND btrim(ss.legal#>>'{documents,officialProtocolConsent,url}')<>''
  AND r."protocolVersion"=btrim(ss.legal->>'legalVersion')||'@'||(ss.legal#>>'{documents,officialProtocolConsent,targetId}')
  AND ss.registration->'rulesDocument'->'published'->>'id'=r."rulesRevision" AND st."rulesSnapshot"->>'revisionId'=r."rulesRevision"
  AND (ss.registration->'rulesDocument'->'published'->'blocks')=(st."rulesSnapshot"->'blocks'))
 AND NOT EXISTS(SELECT 1 FROM usd_country_official_chain_receipts p JOIN "VenueSyncAuthorization" v ON v."stageId"=p."stageId" WHERE p."countryCode"=r."countryCode" AND p."seriesCode"=r."seriesCode")
 AND NOT EXISTS(SELECT 1 FROM usd_country_official_chain_receipts p JOIN "VenueReturnReview" v ON v."stageId"=p."stageId" WHERE p."countryCode"=r."countryCode" AND p."seriesCode"=r."seriesCode")
 AND NOT EXISTS(SELECT 1 FROM usd_country_official_chain_receipts p JOIN "Registration" reg ON reg."stageId"=p."stageId" JOIN "Result" z ON z."registrationId"=reg.id JOIN "Disqualification" d ON d."participantId"=reg."participantId" AND d.status='ACTIVE' AND (d.scope='FORMAT' OR d.scope='SEASON' AND d."seasonId"=p."seasonId" OR d.scope='STAGE' AND d."stageId"=p."stageId") WHERE p."countryCode"=r."countryCode" AND p."seriesCode"=r."seriesCode")
 AND usd_country_correction_sanction_graph_safe(r."countryCode",r."seriesCode") IS TRUE;
$$;
