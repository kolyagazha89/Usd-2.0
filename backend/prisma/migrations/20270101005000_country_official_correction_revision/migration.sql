-- Internal prospective correction dossier only. No official result or record
-- projection is authorized by these receipts; old sporting journals untouched.
CREATE TABLE "CountryOfficialCorrectionRevision" (
 "operationId" uuid PRIMARY KEY,
 "countryCode" varchar(2) NOT NULL,
 "seriesCode" varchar(32) NOT NULL,
 generation integer NOT NULL CHECK(generation BETWEEN 1 AND 128),
 action varchar(8) NOT NULL CHECK(action IN ('PROPOSE','APPROVE')),
 "priorOperationId" uuid REFERENCES "CountryOfficialCorrectionRevision"("operationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
 "priorReceiptDigest" char(64),
 "proposalOperationId" uuid UNIQUE REFERENCES "CountryOfficialCorrectionRevision"("operationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
 "stageId" text NOT NULL REFERENCES "Stage"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "seasonId" text NOT NULL,
 "resultId" text NOT NULL REFERENCES "Result"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "publicationOperationId" uuid NOT NULL,
 "publicationReceiptDigest" char(64) NOT NULL,
 "mainHeadOrdinal" integer NOT NULL CHECK("mainHeadOrdinal" BETWEEN 2 AND 32),
 "mainHeadOperationId" uuid NOT NULL,
 "mainHeadReceiptDigest" char(64) NOT NULL,
 "mainHistoryDigest" char(64) NOT NULL,
 "measurementOperationId" uuid NOT NULL,
 "measurementReceiptDigest" char(64) NOT NULL,
 "classId" text NOT NULL,
 unit varchar(3) NOT NULL CHECK(unit IN ('DB','MPS')),
 "originalValue" varchar(11) NOT NULL,
 "proposedValue" varchar(11) NOT NULL,
 reason varchar(240) NOT NULL,
 "reasonDigest" char(64) NOT NULL,
 "proposalEvidenceDigest" char(64) NOT NULL,
 "approvalMode" varchar(24) NOT NULL CHECK("approvalMode" IN ('SAME_COUNTRY_PARTNER','DISTINCT_COUNTRY_PARTNER')),
 "policyEvidenceDigest" char(64) NOT NULL,
 "policyDigest" char(64) NOT NULL,
 "legalEvidenceDigest" char(64) NOT NULL,
 "legalVersion" varchar(160) NOT NULL,
 "protocolVersion" varchar(160) NOT NULL,
 "rulesRevision" varchar(160) NOT NULL,
 "releaseSha" char(40) NOT NULL,
 "actorId" text NOT NULL REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "grantOperationId" uuid NOT NULL REFERENCES "CountryPartnerAdminAuthority"("operationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
 "grantReceiptDigest" char(64) NOT NULL,
 "hypothesisDigest" char(64) NOT NULL,
 "previewPlanDigest" char(64) NOT NULL,
 projection jsonb NOT NULL,
 "projectionDigest" char(64) NOT NULL,
 "requestDigest" char(64) NOT NULL,
 "receiptDigest" char(64) NOT NULL,
 "createdAt" timestamptz(3) NOT NULL,
 UNIQUE("seriesCode",generation),
 CHECK((generation=1 AND "priorOperationId" IS NULL AND "priorReceiptDigest" IS NULL) OR (generation>1 AND "priorOperationId" IS NOT NULL AND "priorReceiptDigest" IS NOT NULL)),
 CHECK((action='PROPOSE' AND "proposalOperationId" IS NULL) OR (action='APPROVE' AND "proposalOperationId" IS NOT NULL AND "proposalOperationId"="priorOperationId")),
 CHECK("countryCode"~'^[A-Z]{2}$' AND "countryCode"<>'RU' AND "seriesCode"~'^[A-Z][A-Z0-9_-]{1,31}$' AND "seriesCode" NOT IN ('RU','INT')),
 CHECK("stageId"~'^[A-Za-z0-9_-]{1,128}$' AND "seasonId"~'^[A-Za-z0-9_-]{1,128}$' AND "resultId"~'^[A-Za-z0-9_-]{1,128}$' AND "classId"~'^[A-Za-z0-9_-]{1,128}$' AND "actorId"~'^[A-Za-z0-9_-]{1,128}$'),
 CHECK("originalValue"~'^(0|[1-9][0-9]{0,6})\.[0-9]{3}$' AND "proposedValue"~'^(0|[1-9][0-9]{0,6})\.[0-9]{3}$' AND "originalValue"<>"proposedValue"),
 CHECK(char_length(reason) BETWEEN 1 AND 240 AND btrim(reason)=reason AND reason!~'[[:cntrl:]]'),
 CHECK("legalVersion"~'^[A-Za-z0-9_.@:-]{1,160}$' AND "protocolVersion"~'^[A-Za-z0-9_.@:-]{1,160}$' AND "rulesRevision"~'^[A-Za-z0-9_.@:-]{1,160}$'),
 CHECK("releaseSha"~'^[a-f0-9]{40}$' AND isfinite("createdAt")),
 CHECK("priorReceiptDigest" IS NULL OR "priorReceiptDigest"~'^[a-f0-9]{64}$'),
 CHECK("publicationReceiptDigest"~'^[a-f0-9]{64}$' AND "mainHeadReceiptDigest"~'^[a-f0-9]{64}$' AND "mainHistoryDigest"~'^[a-f0-9]{64}$' AND "measurementReceiptDigest"~'^[a-f0-9]{64}$' AND "reasonDigest"~'^[a-f0-9]{64}$' AND "proposalEvidenceDigest"~'^[a-f0-9]{64}$' AND "policyEvidenceDigest"~'^[a-f0-9]{64}$' AND "policyDigest"~'^[a-f0-9]{64}$' AND "legalEvidenceDigest"~'^[a-f0-9]{64}$' AND "grantReceiptDigest"~'^[a-f0-9]{64}$' AND "hypothesisDigest"~'^[a-f0-9]{64}$' AND "previewPlanDigest"~'^[a-f0-9]{64}$' AND "projectionDigest"~'^[a-f0-9]{64}$' AND "requestDigest"~'^[a-f0-9]{64}$' AND "receiptDigest"~'^[a-f0-9]{64}$'),
 CHECK("operationId"::text~'^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'),
 CHECK(jsonb_typeof(projection)='array' AND jsonb_array_length(projection)=4 AND octet_length(projection::text)<=65536)
);
CREATE UNIQUE INDEX "CountryOfficialCorrectionRevision_proposedResult_key" ON "CountryOfficialCorrectionRevision"("resultId") WHERE action='PROPOSE';
CREATE INDEX "CountryOfficialCorrectionRevision_actorId_idx" ON "CountryOfficialCorrectionRevision"("actorId");
CREATE INDEX "CountryOfficialCorrectionRevision_stageId_idx" ON "CountryOfficialCorrectionRevision"("stageId");
CREATE INDEX "CountryOfficialCorrectionRevision_grantOperationId_idx" ON "CountryOfficialCorrectionRevision"("grantOperationId");
CREATE INDEX "CountryOfficialCorrectionRevision_resultId_idx" ON "CountryOfficialCorrectionRevision"("resultId");
CREATE INDEX "CountryOfficialCorrectionRevision_priorOperationId_idx" ON "CountryOfficialCorrectionRevision"("priorOperationId");
CREATE UNIQUE INDEX "AuditLog_country_correction_entity_key" ON "AuditLog"(entity,"entityId") WHERE entity='CountryOfficialCorrectionRevision';

-- All compact JSON inputs here are restricted ASCII scalars or the independently
-- proven ASCII projection tuples. Human reason is hashed as exact UTF8 first.
CREATE FUNCTION usd_country_correction_policy_digest(r "CountryOfficialCorrectionRevision") RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT encode(sha256(convert_to(replace(json_build_array('usd-national-correction-dossier-policy',1,r."countryCode",r."seriesCode",r."legalVersion",r."protocolVersion",r."rulesRevision",r."legalEvidenceDigest"::text,r."policyEvidenceDigest"::text,r."approvalMode")::text,' ',''),'UTF8')),'hex');
$$;
CREATE FUNCTION usd_country_correction_request_digest(r "CountryOfficialCorrectionRevision") RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT encode(sha256(convert_to(replace(json_build_array('usd-national-correction-dossier-request',1,r."operationId"::text,r."countryCode",r."seriesCode",r.generation,r.action,r."priorOperationId"::text,r."priorReceiptDigest"::text,r."proposalOperationId"::text,r."stageId",r."seasonId",r."resultId",r."publicationOperationId"::text,r."publicationReceiptDigest"::text,r."mainHeadOrdinal",r."mainHeadOperationId"::text,r."mainHeadReceiptDigest"::text,r."mainHistoryDigest"::text,r."measurementOperationId"::text,r."measurementReceiptDigest"::text,r."classId",r.unit,r."originalValue",r."proposedValue",r."reasonDigest"::text,r."proposalEvidenceDigest"::text,r."policyDigest"::text,r."releaseSha"::text,r."actorId",r."grantOperationId"::text,r."grantReceiptDigest"::text,r."hypothesisDigest"::text,r."previewPlanDigest"::text,r."projectionDigest"::text)::text,' ',''),'UTF8')),'hex');
$$;
CREATE FUNCTION usd_country_correction_receipt_digest(r "CountryOfficialCorrectionRevision") RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT encode(sha256(convert_to(replace(json_build_array('usd-national-correction-dossier-receipt',1,r."requestDigest"::text,to_char(r."createdAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))::text,' ',''),'UTF8')),'hex');
$$;

-- Independently reconstruct the previous and hypothetical display of one
-- class from actual immutable official prefix; no result/record table write.
CREATE FUNCTION usd_country_correction_projection(nation text,series text,target text,proposed text) RETURNS jsonb
LANGUAGE sql STABLE AS $$
 WITH p AS MATERIALIZED(SELECT ordinal,"stageId",results FROM usd_country_official_chain_receipts WHERE "countryCode"=nation AND "seriesCode"=series),
 target_row AS (SELECT z.id,rc."classId",z.unit,r."stageId" FROM "Result" z JOIN "RegistrationClass" rc ON rc.id=z."registrationClassId" JOIN "Registration" r ON r.id=z."registrationId" WHERE z.id=target AND EXISTS(SELECT 1 FROM p WHERE p."stageId"=r."stageId" AND EXISTS(SELECT 1 FROM jsonb_array_elements(p.results) item WHERE item->>'resultId'=z.id))),
 entries AS (
  SELECT p.ordinal,p."stageId",z.id,z.value AS oldvalue,z.place AS oldplace,z.unit,CASE WHEN z.id=target THEN proposed::numeric(10,3) ELSE z.value END AS newvalue
  FROM p CROSS JOIN LATERAL jsonb_array_elements(p.results) item JOIN "Result" z ON z.id=item->>'resultId' JOIN "RegistrationClass" rc ON rc.id=z."registrationClassId" JOIN target_row t ON t."classId"=rc."classId"
 ), ranks AS (SELECT *,row_number() OVER(PARTITION BY ordinal ORDER BY newvalue DESC,id) AS newplace FROM entries),
 winners AS (SELECT * FROM ranks WHERE newplace=1),
 progression AS (
  SELECT p.ordinal,p."stageId",oldw.id AS oldid,oldw.newvalue AS oldbest,neww.id AS newid,neww.newvalue AS newbest,
    currentw.id AS projectedid,currentw.newvalue AS projectedvalue
  FROM p LEFT JOIN winners neww ON neww.ordinal=p.ordinal
  LEFT JOIN LATERAL(SELECT w.id,w.newvalue FROM winners w WHERE w.ordinal<p.ordinal ORDER BY w.newvalue DESC,w.ordinal LIMIT 1) oldw ON true
  LEFT JOIN LATERAL(SELECT w.id,w.newvalue FROM winners w WHERE w.ordinal<=p.ordinal ORDER BY w.newvalue DESC,w.ordinal LIMIT 1) currentw ON true
  WHERE EXISTS(SELECT 1 FROM winners w WHERE w.ordinal<=p.ordinal)
 ), prior_record AS (SELECT rec."resultId",rec.id,rec.value FROM "Record" rec JOIN target_row t ON t."classId"=rec."classId" WHERE rec."seriesCode"=series AND rec."isCurrent" AND NOT rec."isManualOverride")
 SELECT CASE WHEN
   (SELECT count(*) FROM target_row)=1 AND (SELECT count(*) FROM prior_record)=1 AND (SELECT count(*) FROM entries WHERE id=target)=1
   AND NOT EXISTS(SELECT 1 FROM entries e JOIN target_row t ON true WHERE e.unit<>t.unit OR e.id!~'^[A-Za-z0-9_-]{1,128}$' OR e."stageId"!~'^[A-Za-z0-9_-]{1,128}$')
   AND NOT EXISTS(SELECT 1 FROM entries GROUP BY ordinal,newvalue HAVING count(*)>1)
   AND NOT EXISTS(SELECT 1 FROM progression WHERE oldid IS NOT NULL AND newid IS NOT NULL AND oldbest=newbest)
   AND NOT EXISTS(SELECT 1 FROM prior_record WHERE id!~'^[A-Za-z0-9_-]{1,128}$' OR "resultId"!~'^[A-Za-z0-9_-]{1,128}$')
   AND EXISTS(SELECT 1 FROM ranks r JOIN target_row t ON t."stageId"=r."stageId" WHERE r.oldvalue<>r.newvalue OR r.oldplace<>r.newplace)
 THEN jsonb_build_array(
  (SELECT jsonb_agg(jsonb_build_array(r.id,r.oldvalue::text,r.newvalue::text,r.oldplace,r.newplace) ORDER BY r.newplace) FROM ranks r JOIN target_row t ON t."stageId"=r."stageId" WHERE r.oldvalue<>r.newvalue OR r.oldplace<>r.newplace),
  (SELECT jsonb_agg(jsonb_build_array(ordinal,"stageId",CASE WHEN oldid IS NULL THEN 'CREATE' WHEN newid IS NOT NULL AND newbest>oldbest THEN 'SUPERSEDE' ELSE 'RETAIN' END,projectedid,projectedvalue::text) ORDER BY ordinal) FROM progression),
  (SELECT jsonb_build_array("resultId",id,value::text) FROM prior_record),
  (SELECT jsonb_build_array(projectedid,projectedvalue::text) FROM progression ORDER BY ordinal DESC LIMIT 1))
 ELSE NULL END;
$$;

CREATE FUNCTION usd_country_correction_revision_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'correction dossier is append-only; retention review required' USING ERRCODE='23514'; END; $$;
CREATE TRIGGER "CountryOfficialCorrectionRevision_immutable" BEFORE UPDATE OR DELETE ON "CountryOfficialCorrectionRevision" FOR EACH ROW EXECUTE FUNCTION usd_country_correction_revision_immutable();
CREATE TRIGGER "CountryOfficialCorrectionRevision_no_truncate" BEFORE TRUNCATE ON "CountryOfficialCorrectionRevision" FOR EACH STATEMENT EXECUTE FUNCTION usd_country_correction_revision_immutable();

-- Symmetric UUID fence across official publication and correction receipt domains.
CREATE OR REPLACE FUNCTION usd_country_official_global_operation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT pg_try_advisory_xact_lock(hashtext('usd-official-protocol-operation'),hashtext(NEW."operationId"::text)) THEN RAISE EXCEPTION 'protocol operation is locked' USING ERRCODE='55P03'; END IF;
 IF EXISTS(SELECT 1 FROM "CountryFirstOfficialProtocolPublication" WHERE "operationId"=NEW."operationId") OR EXISTS(SELECT 1 FROM "CountrySecondOfficialProtocolPublication" WHERE "operationId"=NEW."operationId") OR EXISTS(SELECT 1 FROM "CountrySubsequentOfficialProtocolPublication" WHERE "operationId"=NEW."operationId") OR EXISTS(SELECT 1 FROM "CountryOfficialCorrectionRevision" WHERE "operationId"=NEW."operationId") THEN RAISE EXCEPTION 'official protocol operation UUID already used' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "CountryOfficialCorrectionRevision_00_authority_lock" BEFORE INSERT ON "CountryOfficialCorrectionRevision" FOR EACH ROW EXECUTE FUNCTION usd_country_official_append_lock_authority();
CREATE TRIGGER "CountryOfficialCorrectionRevision_0_global_operation" BEFORE INSERT ON "CountryOfficialCorrectionRevision" FOR EACH ROW EXECUTE FUNCTION usd_country_official_global_operation();

-- Both append and deferred commit must still see the exact current actor
-- grant, calendar/hold/draft authority, registry and matching legal documents.
-- These checks are independent of the app's separate file-policy pin.
CREATE FUNCTION usd_country_correction_current_safe(r "CountryOfficialCorrectionRevision") RETURNS boolean LANGUAGE sql STABLE AS $$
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
 AND NOT EXISTS(SELECT 1 FROM usd_country_official_chain_receipts p JOIN "Registration" reg ON reg."stageId"=p."stageId" JOIN "Result" z ON z."registrationId"=reg.id JOIN "Disqualification" d ON d."participantId"=reg."participantId" AND d.status='ACTIVE' AND (d.scope='FORMAT' OR d.scope='SEASON' AND d."seasonId"=p."seasonId" OR d.scope='STAGE' AND d."stageId"=p."stageId") WHERE p."countryCode"=r."countryCode" AND p."seriesCode"=r."seriesCode");
$$;

CREATE FUNCTION usd_country_correction_revision_append() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior "CountryOfficialCorrectionRevision"%ROWTYPE; main_head record; original record; actual_projection jsonb;
BEGIN
 -- The existing authority lock rejects stale isolation and acquires actor,
 -- registry and settings. This additional graph lock fences detached rows
 -- and future official publication. NOWAIT prevents wait cycles.
 LOCK TABLE "Stage","StageMetadata","SeasonActiveFinal","Season","CompetitionSeries","Country","Result","Record","Registration","RegistrationClass","RegistrationNumber","StageClass","Class","Direction","AuditLog","CountryJudgeAssignmentOperation","CountryFirstOfficialProtocolPublication","CountrySecondOfficialProtocolPublication","CountrySubsequentOfficialProtocolPublication","VenueSyncAuthorization","VenueReturnReview","Disqualification","ImportJob","CountryOfficialCorrectionRevision" IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF usd_country_correction_current_safe(NEW) IS DISTINCT FROM true THEN RAISE EXCEPTION 'correction dossier current authority or legal documents required' USING ERRCODE='23514'; END IF;
 SELECT * INTO prior FROM "CountryOfficialCorrectionRevision" WHERE "seriesCode"=NEW."seriesCode" ORDER BY generation DESC LIMIT 1;
 IF NEW.generation<>COALESCE(prior.generation,0)+1 OR NEW."priorOperationId" IS DISTINCT FROM prior."operationId" OR NEW."priorReceiptDigest" IS DISTINCT FROM prior."receiptDigest" OR prior."operationId" IS NOT NULL AND (prior."countryCode"<>NEW."countryCode" OR NEW."createdAt"<=prior."createdAt") THEN RAISE EXCEPTION 'correction dossier head changed' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM "AuditLog" a WHERE a.entity='CountryOfficialCorrectionRevision' AND a."entityId"=NEW."operationId"::text) THEN RAISE EXCEPTION 'correction dossier audit must be new' USING ERRCODE='23514'; END IF;
 IF NEW.action='PROPOSE' AND prior."operationId" IS NOT NULL AND prior.action<>'APPROVE' THEN RAISE EXCEPTION 'correction dossier pending proposal' USING ERRCODE='23514'; END IF;
 IF NEW.action='APPROVE' AND (prior.action IS DISTINCT FROM 'PROPOSE' OR NEW."proposalOperationId" IS DISTINCT FROM prior."operationId" OR (NEW."stageId",NEW."seasonId",NEW."resultId",NEW."publicationOperationId",NEW."publicationReceiptDigest",NEW."mainHeadOrdinal",NEW."mainHeadOperationId",NEW."mainHeadReceiptDigest",NEW."mainHistoryDigest",NEW."measurementOperationId",NEW."measurementReceiptDigest",NEW."classId",NEW.unit,NEW."originalValue",NEW."proposedValue",NEW.reason,NEW."reasonDigest",NEW."proposalEvidenceDigest",NEW."policyDigest",NEW."releaseSha",NEW."hypothesisDigest",NEW.projection,NEW."projectionDigest") IS DISTINCT FROM (prior."stageId",prior."seasonId",prior."resultId",prior."publicationOperationId",prior."publicationReceiptDigest",prior."mainHeadOrdinal",prior."mainHeadOperationId",prior."mainHeadReceiptDigest",prior."mainHistoryDigest",prior."measurementOperationId",prior."measurementReceiptDigest",prior."classId",prior.unit,prior."originalValue",prior."proposedValue",prior.reason,prior."reasonDigest",prior."proposalEvidenceDigest",prior."policyDigest",prior."releaseSha",prior."hypothesisDigest",prior.projection,prior."projectionDigest") OR NEW."approvalMode"='DISTINCT_COUNTRY_PARTNER' AND NEW."actorId"=prior."actorId") THEN RAISE EXCEPTION 'correction dossier proposal mismatch' USING ERRCODE='23514'; END IF;
 IF usd_country_official_chain_graph(NEW."countryCode",NEW."seriesCode",false) IS DISTINCT FROM true THEN RAISE EXCEPTION 'correction dossier requires exact official graph' USING ERRCODE='23514'; END IF;
 SELECT ordinal,"operationId","receiptDigest" INTO main_head FROM usd_country_official_chain_receipts WHERE "seriesCode"=NEW."seriesCode" AND "countryCode"=NEW."countryCode" ORDER BY ordinal DESC LIMIT 1;
 IF (NEW."mainHeadOrdinal",NEW."mainHeadOperationId",NEW."mainHeadReceiptDigest") IS DISTINCT FROM (main_head.ordinal,main_head."operationId",main_head."receiptDigest") OR NEW."mainHistoryDigest" IS DISTINCT FROM usd_country_official_prefix_digest(NEW."countryCode",NEW."seriesCode",NEW."mainHeadOrdinal") THEN RAISE EXCEPTION 'correction dossier official head changed' USING ERRCODE='23514'; END IF;
 SELECT p."operationId",p."receiptDigest",p."legalEvidenceDigest",p."seasonId",item->>'measurementOperationId' AS measurement_op,item->>'receiptDigest' AS measurement_digest,z.value::text AS original_value,z.unit::text AS unit,rc."classId",st."rulesSnapshot"->>'revisionId' AS rules_revision INTO original
 FROM usd_country_official_chain_receipts p CROSS JOIN LATERAL jsonb_array_elements(p.results) item JOIN "Result" z ON z.id=item->>'resultId' JOIN "RegistrationClass" rc ON rc.id=z."registrationClassId" JOIN "Stage" st ON st.id=p."stageId" WHERE p."countryCode"=NEW."countryCode" AND p."seriesCode"=NEW."seriesCode" AND p."stageId"=NEW."stageId" AND z.id=NEW."resultId";
 IF NOT FOUND OR (NEW."publicationOperationId",NEW."publicationReceiptDigest",NEW."legalEvidenceDigest",NEW."seasonId",NEW."measurementOperationId"::text,NEW."measurementReceiptDigest"::text,NEW."originalValue",NEW.unit,NEW."classId",NEW."rulesRevision") IS DISTINCT FROM (original."operationId",original."receiptDigest",original."legalEvidenceDigest",original."seasonId",original.measurement_op,original.measurement_digest,original.original_value,original.unit,original."classId",original.rules_revision) THEN RAISE EXCEPTION 'correction dossier original evidence mismatch' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM "SiteSettings" ss WHERE ss.id='default' AND ss.legal->'legalApproved'='true'::jsonb AND ss.legal->>'legalVersion'=NEW."legalVersion" AND ss.registration->'rulesDocument'->'published'->>'id'=NEW."rulesRevision") THEN RAISE EXCEPTION 'correction dossier current legal documents required' USING ERRCODE='23514'; END IF;
 actual_projection:=usd_country_correction_projection(NEW."countryCode",NEW."seriesCode",NEW."resultId",NEW."proposedValue");
 IF actual_projection IS NULL OR NEW.projection IS DISTINCT FROM actual_projection OR NEW."projectionDigest" IS DISTINCT FROM encode(sha256(convert_to(replace(actual_projection::text,' ',''),'UTF8')),'hex') OR NEW."reasonDigest" IS DISTINCT FROM encode(sha256(convert_to(NEW.reason,'UTF8')),'hex') OR NEW."policyDigest" IS DISTINCT FROM usd_country_correction_policy_digest(NEW) OR NEW."previewPlanDigest" IS DISTINCT FROM encode(sha256(convert_to(replace(json_build_array('usd-national-official-correction-bound-preview',1,NEW."releaseSha"::text,NEW."actorId",NEW."grantOperationId"::text,NEW."grantReceiptDigest"::text,json_build_array(NEW."countryCode",NEW."seriesCode",NEW."legalVersion",NEW."protocolVersion",NEW."rulesRevision",NEW."legalEvidenceDigest"::text),NEW."hypothesisDigest"::text)::text,' ',''),'UTF8')),'hex') OR NEW."requestDigest" IS DISTINCT FROM usd_country_correction_request_digest(NEW) OR NEW."receiptDigest" IS DISTINCT FROM usd_country_correction_receipt_digest(NEW) THEN RAISE EXCEPTION 'correction dossier digest or prospective projection mismatch' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "CountryOfficialCorrectionRevision_append" BEFORE INSERT ON "CountryOfficialCorrectionRevision" FOR EACH ROW EXECUTE FUNCTION usd_country_correction_revision_append();

-- Each accepted dossier row also consumes its own exact audit in the same tx.
CREATE FUNCTION usd_country_correction_revision_audit_safe(r "CountryOfficialCorrectionRevision") RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT (SELECT count(*) FROM "AuditLog" a WHERE a.entity='CountryOfficialCorrectionRevision' AND a."entityId"=r."operationId"::text AND a."userId"=r."actorId" AND a.action=CASE WHEN r.action='PROPOSE' THEN 'COUNTRY_OFFICIAL_CORRECTION_DOSSIER_PROPOSED' ELSE 'COUNTRY_OFFICIAL_CORRECTION_DOSSIER_APPROVED' END AND a.metadata->>'receiptDigest'=r."receiptDigest"::text AND a.metadata->>'operationId'=r."operationId"::text AND a.metadata->'generation'=to_jsonb(r.generation) AND a.metadata->'prospectiveOnly'='true'::jsonb AND a.metadata->'publicationAuthorized'='false'::jsonb AND a.metadata->'officialProjectionApplied'='false'::jsonb)=1;
$$;
CREATE FUNCTION usd_country_correction_revision_completed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF usd_country_correction_revision_audit_safe(NEW) IS DISTINCT FROM true OR usd_country_correction_current_safe(NEW) IS DISTINCT FROM true OR usd_country_official_chain_graph(NEW."countryCode",NEW."seriesCode",false) IS DISTINCT FROM true OR NEW."mainHeadOrdinal" IS DISTINCT FROM (SELECT max(ordinal) FROM usd_country_official_chain_receipts WHERE "countryCode"=NEW."countryCode" AND "seriesCode"=NEW."seriesCode") OR NEW."mainHistoryDigest" IS DISTINCT FROM usd_country_official_prefix_digest(NEW."countryCode",NEW."seriesCode",NEW."mainHeadOrdinal") THEN RAISE EXCEPTION 'unconsumed correction dossier audit or changed official graph' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE CONSTRAINT TRIGGER "CountryOfficialCorrectionRevision_completed" AFTER INSERT ON "CountryOfficialCorrectionRevision" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION usd_country_correction_revision_completed();
CREATE FUNCTION usd_country_correction_audit_retention() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='TRUNCATE' THEN
  LOCK TABLE "CountryOfficialCorrectionRevision" IN SHARE MODE NOWAIT;
  IF current_setting('transaction_isolation')<>'read committed' OR EXISTS(SELECT 1 FROM "CountryOfficialCorrectionRevision") THEN RAISE EXCEPTION 'correction dossier audit retained' USING ERRCODE='23514'; END IF;
  RETURN NULL;
 END IF;
 IF OLD.entity='CountryOfficialCorrectionRevision' AND EXISTS(SELECT 1 FROM "CountryOfficialCorrectionRevision" r WHERE r."operationId"::text=OLD."entityId") THEN RAISE EXCEPTION 'correction dossier audit retained' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND NEW.entity='CountryOfficialCorrectionRevision' AND EXISTS(SELECT 1 FROM "CountryOfficialCorrectionRevision" r WHERE r."operationId"::text=NEW."entityId") THEN RAISE EXCEPTION 'correction dossier audit retained' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END; $$;
CREATE TRIGGER "AuditLog_country_correction_retained" BEFORE UPDATE OR DELETE ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION usd_country_correction_audit_retention();
CREATE TRIGGER "AuditLog_country_correction_no_truncate" BEFORE TRUNCATE ON "AuditLog" FOR EACH STATEMENT EXECUTE FUNCTION usd_country_correction_audit_retention();
