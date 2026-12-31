-- Additive calendar-only publication, independently gated. Central admin
-- policy sets explicit approved IANA zones per country, never approves an
-- individual event. No existing data/visibility/financial authority changes.
CREATE TABLE "CountryPartnerCalendarZonePolicy" (
 "operationId" UUID PRIMARY KEY, "actorId" TEXT,
 "countryCode" VARCHAR(2) NOT NULL, "seriesCode" VARCHAR(32) NOT NULL,
 generation INTEGER NOT NULL, "previousOperationId" UUID, "previousReceiptDigest" CHAR(64),
 zones TEXT[] NOT NULL, "releaseSha" CHAR(40) NOT NULL, "requestDigest" CHAR(64) NOT NULL,
 "receiptDigest" CHAR(64) NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL,
 CONSTRAINT "CountryPartnerCalendarZonePolicy_actor_fkey" FOREIGN KEY ("actorId") REFERENCES "User"(id) ON DELETE SET NULL ON UPDATE RESTRICT,
 CONSTRAINT "CountryPartnerCalendarZonePolicy_scope_fkey" FOREIGN KEY ("seriesCode","countryCode") REFERENCES "CompetitionSeries"(code,"countryCode") ON DELETE RESTRICT ON UPDATE RESTRICT,
 CONSTRAINT "CountryPartnerCalendarZonePolicy_scope_check" CHECK ("countryCode" ~ '^[A-Z]{2}$' AND "countryCode"<>'RU' AND "seriesCode" ~ '^[A-Z][A-Z0-9_-]{1,31}$' AND "seriesCode" NOT IN ('RU','INT')),
 CONSTRAINT "CountryPartnerCalendarZonePolicy_generation_check" CHECK (generation BETWEEN 1 AND 256 AND
 ((generation=1 AND "previousOperationId" IS NULL AND "previousReceiptDigest" IS NULL) OR (generation>1 AND "previousOperationId" IS NOT NULL AND "previousReceiptDigest" IS NOT NULL AND "previousOperationId"<>"operationId"))),
 CONSTRAINT "CountryPartnerCalendarZonePolicy_digest_check" CHECK ("releaseSha" ~ '^[a-f0-9]{40}$' AND "requestDigest" ~ '^[a-f0-9]{64}$' AND "receiptDigest" ~ '^[a-f0-9]{64}$' AND ("previousReceiptDigest" IS NULL OR "previousReceiptDigest" ~ '^[a-f0-9]{64}$')),
 CONSTRAINT "CountryPartnerCalendarZonePolicy_zones_check" CHECK (cardinality(zones)<=64 AND array_position(zones,NULL) IS NULL AND isfinite("createdAt"))
);
CREATE UNIQUE INDEX "CountryPartnerCalendarZonePolicy_countryId_generation_key" ON "CountryPartnerCalendarZonePolicy"("countryCode",generation);
CREATE INDEX "CountryPartnerCalendarZonePolicy_actorId_idx" ON "CountryPartnerCalendarZonePolicy"("actorId");

CREATE TABLE "CountryPartnerStageCalendarPublication" (
 "operationId" UUID PRIMARY KEY, "stageId" TEXT NOT NULL, "actorId" TEXT, "grantOperationId" UUID NOT NULL, "grantReceiptDigest" CHAR(64) NOT NULL,
 "seasonId" TEXT NOT NULL, "countryCode" VARCHAR(2) NOT NULL, "seriesCode" VARCHAR(32) NOT NULL, "stageNumber" INTEGER NOT NULL,
 "sourceStageOperationId" UUID NOT NULL, "sourceStageReceiptDigest" CHAR(64) NOT NULL,
 "zonePolicyOperationId" UUID NOT NULL, "zonePolicyReceiptDigest" CHAR(64) NOT NULL,
 "previousRevision" TIMESTAMPTZ(3) NOT NULL, revision TIMESTAMPTZ(3) NOT NULL,
 name VARCHAR(160) NOT NULL, city VARCHAR(120), "calendarDate" DATE NOT NULL,
 "localTime" VARCHAR(5) NOT NULL, "timeZone" VARCHAR(64) NOT NULL, "startsAt" TIMESTAMPTZ(3) NOT NULL,
 "releaseSha" CHAR(40) NOT NULL, "requestDigest" CHAR(64) NOT NULL, "receiptDigest" CHAR(64) NOT NULL,
 CONSTRAINT "CountryPartnerStageCalendarPublication_stage_fkey" FOREIGN KEY ("stageId") REFERENCES "Stage"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 CONSTRAINT "CountryPartnerStageCalendarPublication_policy_fkey" FOREIGN KEY ("zonePolicyOperationId") REFERENCES "CountryPartnerCalendarZonePolicy"("operationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
 CONSTRAINT "CountryPartnerStageCalendarPublication_source_fkey" FOREIGN KEY ("sourceStageOperationId") REFERENCES "CountryPartnerStageOperation"("operationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
 CONSTRAINT "CountryPartnerStageCalendarPublication_actor_fkey" FOREIGN KEY ("actorId") REFERENCES "User"(id) ON DELETE SET NULL ON UPDATE RESTRICT,
 CONSTRAINT "CountryPartnerStageCalendarPublication_scope_check" CHECK ("countryCode" ~ '^[A-Z]{2}$' AND "countryCode"<>'RU' AND "seriesCode" ~ '^[A-Z][A-Z0-9_-]{1,31}$' AND "seriesCode" NOT IN ('RU','INT') AND "stageNumber" BETWEEN 1 AND 999),
 CONSTRAINT "CountryPartnerStageCalendarPublication_digest_check" CHECK ("grantReceiptDigest" ~ '^[a-f0-9]{64}$' AND "sourceStageReceiptDigest" ~ '^[a-f0-9]{64}$' AND "zonePolicyReceiptDigest" ~ '^[a-f0-9]{64}$' AND "releaseSha" ~ '^[a-f0-9]{40}$' AND "requestDigest" ~ '^[a-f0-9]{64}$' AND "receiptDigest" ~ '^[a-f0-9]{64}$'),
 CONSTRAINT "CountryPartnerStageCalendarPublication_fields_check" CHECK (length(btrim(name))>0 AND (city IS NULL OR length(btrim(city))>0) AND "calendarDate">='2000-01-01'::date AND "calendarDate"<'3001-01-01'::date AND "localTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND isfinite("startsAt") AND isfinite(revision) AND isfinite("previousRevision") AND revision>"previousRevision")
);
CREATE UNIQUE INDEX "CountryPartnerStageCalendarPublication_stageId_key" ON "CountryPartnerStageCalendarPublication"("stageId");
CREATE INDEX "CountryPartnerStageCalendarPublication_actorId_idx" ON "CountryPartnerStageCalendarPublication"("actorId");

CREATE FUNCTION usd_country_partner_calendar_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='TRUNCATE' THEN RAISE EXCEPTION 'country calendar receipts cannot be truncated' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND OLD."actorId" IS NOT NULL AND NEW."actorId" IS NULL AND (to_jsonb(OLD)-'actorId')=(to_jsonb(NEW)-'actorId') AND current_setting('usd.country_partner_admin_erase_user',true)=OLD."actorId" AND NOT EXISTS(SELECT 1 FROM "User" WHERE id=OLD."actorId") THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'country calendar receipt is append-only' USING ERRCODE='23514';
END; $$;
CREATE TRIGGER "CountryPartnerCalendarZonePolicy_immutable" BEFORE UPDATE OR DELETE ON "CountryPartnerCalendarZonePolicy" FOR EACH ROW EXECUTE FUNCTION usd_country_partner_calendar_immutable();
CREATE TRIGGER "CountryPartnerCalendarZonePolicy_no_truncate" BEFORE TRUNCATE ON "CountryPartnerCalendarZonePolicy" FOR EACH STATEMENT EXECUTE FUNCTION usd_country_partner_calendar_immutable();
CREATE TRIGGER "CountryPartnerStageCalendarPublication_immutable" BEFORE UPDATE OR DELETE ON "CountryPartnerStageCalendarPublication" FOR EACH ROW EXECUTE FUNCTION usd_country_partner_calendar_immutable();
CREATE TRIGGER "CountryPartnerStageCalendarPublication_no_truncate" BEFORE TRUNCATE ON "CountryPartnerStageCalendarPublication" FOR EACH STATEMENT EXECUTE FUNCTION usd_country_partner_calendar_immutable();

CREATE FUNCTION usd_country_partner_zone_append() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior "CountryPartnerCalendarZonePolicy"%ROWTYPE; zone_name TEXT;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('usd-country-calendar-zone-policy'),hashtext(NEW."countryCode"));
 IF NEW."actorId" IS NULL OR NOT EXISTS(SELECT 1 FROM "User" a WHERE a.id=NEW."actorId" AND a.role='ADMIN' AND a."sportAuthorityMode"='LEGACY_RU' AND a."customRoleId" IS NULL AND a."isActive" AND a."emailVerifiedAt" IS NOT NULL) THEN RAISE EXCEPTION 'country calendar zone policy requires central administrator' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM "Country" c JOIN "CompetitionSeries" s ON s."countryCode"=c.code WHERE c.code=NEW."countryCode" AND s.code=NEW."seriesCode" AND s.kind='NATIONAL' AND c."isEnabled"=s."isEnabled") THEN RAISE EXCEPTION 'invalid country calendar zone policy scope' USING ERRCODE='23514'; END IF;
 -- SQL independently proves that every accepted name exists in its own tzdb.
 -- Service separately roundtrips the exact civil minute through Intl.
 IF cardinality(NEW.zones)<>(SELECT count(DISTINCT value) FROM unnest(NEW.zones) value) THEN RAISE EXCEPTION 'duplicate country zones' USING ERRCODE='23514'; END IF;
 FOREACH zone_name IN ARRAY NEW.zones LOOP
  IF length(zone_name)>64 OR (zone_name<>'UTC' AND zone_name !~ '^[A-Za-z][A-Za-z0-9._+-]*(/[A-Za-z0-9._+-]+){1,2}$') OR NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=zone_name) THEN RAISE EXCEPTION 'unrecognized country zone' USING ERRCODE='23514'; END IF;
 END LOOP;
 SELECT * INTO prior FROM "CountryPartnerCalendarZonePolicy" WHERE "countryCode"=NEW."countryCode" ORDER BY generation DESC LIMIT 1;
 IF prior."operationId" IS NULL THEN
  IF NEW.generation<>1 THEN RAISE EXCEPTION 'invalid initial country zone policy' USING ERRCODE='23514'; END IF;
 ELSIF NEW."seriesCode"<>prior."seriesCode" OR NEW.generation<>prior.generation+1 OR NEW."previousOperationId" IS DISTINCT FROM prior."operationId" OR NEW."previousReceiptDigest" IS DISTINCT FROM prior."receiptDigest" OR NEW."createdAt"<=prior."createdAt" OR NEW.zones=prior.zones THEN
  RAISE EXCEPTION 'country zone policy revision conflict' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "CountryPartnerCalendarZonePolicy_append" BEFORE INSERT ON "CountryPartnerCalendarZonePolicy" FOR EACH ROW EXECUTE FUNCTION usd_country_partner_zone_append();

CREATE FUNCTION usd_country_partner_calendar_publish_append() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE a "CountryPartnerAdminAuthority"%ROWTYPE; u "User"%ROWTYPE; source_op "CountryPartnerStageOperation"%ROWTYPE; policy "CountryPartnerCalendarZonePolicy"%ROWTYPE; st "Stage"%ROWTYPE;
BEGIN
 SELECT * INTO u FROM "User" WHERE id=NEW."actorId" FOR SHARE;
 SELECT * INTO a FROM "CountryPartnerAdminAuthority" WHERE "userId"=NEW."actorId" ORDER BY generation DESC LIMIT 1;
 IF NEW."actorId" IS NULL OR a.kind IS DISTINCT FROM 'ACTIVE_COUNTRY_ADMIN' OR a."operationId" IS DISTINCT FROM NEW."grantOperationId" OR a."receiptDigest" IS DISTINCT FROM NEW."grantReceiptDigest" OR (a."seriesCode",a."countryCode") IS DISTINCT FROM (NEW."seriesCode",NEW."countryCode") OR u.role IS DISTINCT FROM 'PARTICIPANT'::"UserRole" OR u."sportAuthorityMode"<>'SCOPED' OR u."customRoleId" IS NOT NULL OR NOT u."isActive" OR u."emailVerifiedAt" IS NULL OR u."regionalReadAuthorityRevision" IS DISTINCT FROM a."calendarOperationId" OR
 NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" cal WHERE cal."operationId"=a."calendarOperationId" AND cal."userId"=u.id AND cal.kind='ACTIVE_READ_ONLY' AND cal.role='PARTNER' AND cal."stageId" IS NULL AND cal."receiptDigest"=a."calendarReceiptDigest" AND NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" terminal WHERE terminal."userId"=u.id AND terminal.generation>cal.generation)) OR
 NOT EXISTS(SELECT 1 FROM "RegionalStaffAssignmentDraft" d WHERE d."userId"=u.id AND d.role='PARTNER' AND d."stageId" IS NULL AND (d.revision,d."seriesCode",d."countryCode")=(a."draftRevision",a."seriesCode",a."countryCode")) OR
 NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" cr JOIN "RegionalStaffActivationHold" h ON h."operationId"=cr."holdOperationId" AND h."receiptDigest"=cr."holdReceiptDigest" WHERE cr."operationId"=a."calendarOperationId" AND h."userId"=u.id AND h.kind='PREPARED_HOLD' AND NOT EXISTS(SELECT 1 FROM "RegionalStaffActivationHold" later WHERE later."userId"=u.id AND later.generation>h.generation)) OR
 EXISTS(SELECT 1 FROM "UserSeriesRoleGrant" WHERE "userId"=u.id) OR EXISTS(SELECT 1 FROM "UserStageRoleGrant" WHERE "userId"=u.id) OR
 NOT EXISTS(SELECT 1 FROM "Season" se JOIN "CompetitionSeries" cs ON cs.code=se."seriesCode" JOIN "Country" c ON c.code=cs."countryCode" WHERE se.id=NEW."seasonId" AND se.year=EXTRACT(YEAR FROM NEW."calendarDate") AND se.status='ACTIVE' AND se."isActive" AND cs.kind='NATIONAL' AND cs.code=NEW."seriesCode" AND c.code=NEW."countryCode" AND cs."isEnabled" AND c."isEnabled") THEN RAISE EXCEPTION 'country calendar publication lacks current authority' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('usd-country-calendar-zone-policy'),hashtext(NEW."countryCode"));
 SELECT * INTO policy FROM "CountryPartnerCalendarZonePolicy" WHERE "countryCode"=NEW."countryCode" ORDER BY generation DESC LIMIT 1;
 IF policy."operationId" IS DISTINCT FROM NEW."zonePolicyOperationId" OR policy."receiptDigest" IS DISTINCT FROM NEW."zonePolicyReceiptDigest" OR policy."seriesCode" IS DISTINCT FROM NEW."seriesCode" OR NOT NEW."timeZone"=ANY(policy.zones) OR
 (NEW."startsAt" AT TIME ZONE NEW."timeZone") IS DISTINCT FROM NEW."calendarDate" + NEW."localTime"::time THEN RAISE EXCEPTION 'country calendar publication zone evidence invalid' USING ERRCODE='23514'; END IF;
 SELECT * INTO source_op FROM "CountryPartnerStageOperation" WHERE "stageId"=NEW."stageId" ORDER BY generation DESC LIMIT 1;
 SELECT * INTO st FROM "Stage" WHERE id=NEW."stageId" FOR UPDATE;
 IF source_op."operationId" IS DISTINCT FROM NEW."sourceStageOperationId" OR source_op."receiptDigest" IS DISTINCT FROM NEW."sourceStageReceiptDigest" OR
 (source_op."seasonId",source_op."countryCode",source_op."seriesCode",source_op."stageNumber",source_op.revision,source_op.name,source_op.city,source_op."calendarDate") IS DISTINCT FROM (NEW."seasonId",NEW."countryCode",NEW."seriesCode",NEW."stageNumber",NEW."previousRevision",NEW.name,NEW.city,NEW."calendarDate") OR
 st.id IS NULL OR (st."seasonId",st."hostCountryCode",st."stageNumber",st."updatedAt",st.name,st.city,st.date) IS DISTINCT FROM (source_op."seasonId",source_op."countryCode",source_op."stageNumber",source_op.revision,source_op.name,source_op.city,source_op."calendarDate"::timestamp+interval '12 hours') OR
 st.status<>'DRAFT' OR st."isDeleted" OR st."registrationOpen" OR st."registrationStartsAt" IS NOT NULL OR st."registrationEndsAt" IS NOT NULL OR st."resultsPublishedAt" IS NOT NULL OR st."startTimeMsk" IS NOT NULL OR st."eventTimeZone" IS NOT NULL OR st."startsAt" IS NOT NULL OR st."rulesSnapshot" IS NOT NULL OR st."criticalNoticeBaseline" IS NOT NULL OR st."criticalNoticeRevision"<>0 OR st."criticalNoticeState"<>'IDLE' OR st."criticalNoticeSentAt" IS NOT NULL OR st."legacyId" IS NOT NULL OR st.description IS NOT NULL OR st.venue IS NOT NULL OR st.address IS NOT NULL OR st.latitude IS NOT NULL OR st.longitude IS NOT NULL OR
 EXISTS(SELECT 1 FROM "StageClass" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "Registration" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "StageMetadata" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "SeasonActiveFinal" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "RegistrationNumber" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "ParticipantStageInspection" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "Record" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "ImportJob" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "Disqualification" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "EntryFeeParticipationCycle" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "StageEntryFeeTariffVersion" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "StageEntryFeeTariffCurrent" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "EntryFeeTariffOperation" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "VenueSyncAuthorization" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "MarketOfflineBatch" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "MarketOrder" x WHERE x."receivingStageId"=st.id) OR
 EXISTS(SELECT 1 FROM "MarketCommercialOrder" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "MarketEventPickupProof" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "MarketSandboxCheckout" x WHERE x."eventId"=st.id) OR
 EXISTS(SELECT 1 FROM "MarketCommercialPickupProof" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "UserStageRoleGrant" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "RegionalStaffAssignmentDraft" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "RegionalStaffActivationHold" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "EmailNotificationLog" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "PushMessage" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "VenueReturnReview" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "PartnerEventDraftReview" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "MarketIssueGrant" x WHERE x.method='EVENT' AND x."eventRef"=st.id) THEN RAISE EXCEPTION 'country calendar publication source changed' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "CountryPartnerStageCalendarPublication_append" BEFORE INSERT ON "CountryPartnerStageCalendarPublication" FOR EACH ROW EXECUTE FUNCTION usd_country_partner_calendar_publish_append();

CREATE FUNCTION usd_country_partner_calendar_publish_completed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM "Stage" st WHERE st.id=NEW."stageId" AND (st."seasonId",st."hostCountryCode",st."stageNumber",st."updatedAt",st.name,st.city,st.date,st."eventTimeZone",st."startsAt") IS NOT DISTINCT FROM (NEW."seasonId",NEW."countryCode",NEW."stageNumber",NEW.revision,NEW.name,NEW.city,NEW."calendarDate"::timestamp+interval '12 hours',NEW."timeZone",NEW."startsAt") AND st.status='PUBLISHED' AND NOT st."isDeleted" AND NOT st."registrationOpen" AND st."registrationStartsAt" IS NULL AND st."registrationEndsAt" IS NULL AND st."resultsPublishedAt" IS NULL AND st."startTimeMsk" IS NULL AND st."rulesSnapshot" IS NULL) THEN
  RAISE EXCEPTION 'unconsumed country calendar publication' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;
CREATE CONSTRAINT TRIGGER "CountryPartnerStageCalendarPublication_completed" AFTER INSERT ON "CountryPartnerStageCalendarPublication" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION usd_country_partner_calendar_publish_completed();

-- A reverted status/stamp cannot make a genuinely published stage a fresh
-- never-published draft again, including applications that retain the older
-- direct-stage code while the new schema is installed.
CREATE FUNCTION usd_country_partner_stage_no_calendar_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM "CountryPartnerStageCalendarPublication" p WHERE p."stageId"=NEW."stageId") THEN RAISE EXCEPTION 'published calendar stage is not a never-published draft' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "CountryPartnerStageOperation_no_calendar_history" BEFORE INSERT ON "CountryPartnerStageOperation" FOR EACH ROW EXECUTE FUNCTION usd_country_partner_stage_no_calendar_history();
