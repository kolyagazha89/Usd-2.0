-- Separate opt-in partner proposal capability. No Stage, Role, registration,
-- financial, global or publication authority and no existing account update.
CREATE TYPE "PartnerEventDraftAuthorityKind" AS ENUM ('ACTIVE_DRAFT_ONLY','REVOKED_DRAFT_ONLY');
CREATE TYPE "PartnerEventDraftOperationKind" AS ENUM ('CREATE','EDIT');
CREATE TABLE "PartnerEventDraftAuthority" (
  "operationId" UUID PRIMARY KEY, "userId" TEXT NOT NULL, "actorId" TEXT,
  generation INTEGER NOT NULL, kind "PartnerEventDraftAuthorityKind" NOT NULL,
  "previousOperationId" UUID, "previousReceiptDigest" CHAR(64),
  "calendarOperationId" UUID NOT NULL, "calendarReceiptDigest" CHAR(64) NOT NULL,
  "countryCode" VARCHAR(2) NOT NULL, "seriesCode" VARCHAR(32) NOT NULL,
  "draftRevision" UUID NOT NULL, "policyDigest" CHAR(64) NOT NULL,
  "activationReleaseSha" CHAR(40) NOT NULL, "requestDigest" CHAR(64) NOT NULL,
  "revokedSessionCount" INTEGER NOT NULL, "receiptDigest" CHAR(64) NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "PartnerEventDraftAuthority_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT "PartnerEventDraftAuthority_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"(id) ON DELETE SET NULL ON UPDATE RESTRICT,
  CONSTRAINT "PartnerEventDraftAuthority_scope_check" CHECK ("countryCode" ~ '^[A-Z]{2}$' AND "countryCode"<>'RU' AND "seriesCode" ~ '^[A-Z][A-Z0-9_-]{1,31}$' AND "seriesCode" NOT IN ('RU','INT')),
  CONSTRAINT "PartnerEventDraftAuthority_generation_check" CHECK ((generation=1 AND kind='ACTIVE_DRAFT_ONLY' AND "previousOperationId" IS NULL AND "previousReceiptDigest" IS NULL) OR (generation=2 AND kind='REVOKED_DRAFT_ONLY' AND "previousOperationId" IS NOT NULL AND "previousReceiptDigest" IS NOT NULL AND "previousOperationId"<>"operationId")),
  CONSTRAINT "PartnerEventDraftAuthority_digest_check" CHECK ("calendarReceiptDigest" ~ '^[a-f0-9]{64}$' AND "policyDigest" ~ '^[a-f0-9]{64}$' AND "activationReleaseSha" ~ '^[a-f0-9]{40}$' AND "requestDigest" ~ '^[a-f0-9]{64}$' AND "receiptDigest" ~ '^[a-f0-9]{64}$' AND ("previousReceiptDigest" IS NULL OR "previousReceiptDigest" ~ '^[a-f0-9]{64}$')),
  CONSTRAINT "PartnerEventDraftAuthority_actor_check" CHECK ("actorId" IS NULL OR "actorId"<>"userId"),
  CONSTRAINT "PartnerEventDraftAuthority_count_check" CHECK ("revokedSessionCount">=0)
);
CREATE UNIQUE INDEX "PartnerEventDraftAuthority_userId_generation_key" ON "PartnerEventDraftAuthority"("userId",generation);
CREATE INDEX "PartnerEventDraftAuthority_actorId_idx" ON "PartnerEventDraftAuthority"("actorId");
CREATE TABLE "PartnerEventDraftProposal" (
 id UUID PRIMARY KEY, "ownerId" TEXT NOT NULL, "seasonId" TEXT NOT NULL,
 "countryCode" VARCHAR(2) NOT NULL, "seriesCode" VARCHAR(32) NOT NULL, "authorityOperationId" UUID NOT NULL,
 name VARCHAR(160) NOT NULL, city VARCHAR(120), "calendarDate" DATE NOT NULL,
 revision UUID NOT NULL, generation INTEGER NOT NULL, "lastOperationId" UUID NOT NULL,
 "receiptDigest" CHAR(64) NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL, "updatedAt" TIMESTAMPTZ(3) NOT NULL,
 CONSTRAINT "PartnerEventDraftProposal_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 CONSTRAINT "PartnerEventDraftProposal_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "Season"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 CONSTRAINT "PartnerEventDraftProposal_series_scope_fkey" FOREIGN KEY ("seriesCode","countryCode") REFERENCES "CompetitionSeries"(code,"countryCode") ON DELETE RESTRICT ON UPDATE RESTRICT,
 CONSTRAINT "PartnerEventDraftProposal_scope_check" CHECK ("countryCode" ~ '^[A-Z]{2}$' AND "countryCode"<>'RU' AND "seriesCode" ~ '^[A-Z][A-Z0-9_-]{1,31}$' AND "seriesCode" NOT IN ('RU','INT')),
 CONSTRAINT "PartnerEventDraftProposal_fields_check" CHECK (length(btrim(name))>0 AND (city IS NULL OR length(btrim(city))>0) AND "calendarDate">='2000-01-01'::date AND "calendarDate"<'3001-01-01'::date AND generation>=1 AND generation<=256 AND "receiptDigest" ~ '^[a-f0-9]{64}$' AND "updatedAt">="createdAt")
);
CREATE INDEX "PartnerEventDraftProposal_ownerId_idx" ON "PartnerEventDraftProposal"("ownerId");
CREATE INDEX "PartnerEventDraftProposal_seasonId_idx" ON "PartnerEventDraftProposal"("seasonId");
CREATE INDEX "PartnerEventDraftProposal_series_scope_idx" ON "PartnerEventDraftProposal"("seriesCode","countryCode");
-- A partner may not create duplicate exact civil-day proposals of their own.
CREATE UNIQUE INDEX "PartnerEventDraftProposal_natural_key" ON "PartnerEventDraftProposal"("ownerId","seasonId",name,COALESCE(city,''),"calendarDate");
CREATE TABLE "PartnerEventDraftOperation" (
 "operationId" UUID PRIMARY KEY, "proposalId" UUID NOT NULL, "ownerId" TEXT NOT NULL, kind "PartnerEventDraftOperationKind" NOT NULL,
 "authorityOperationId" UUID NOT NULL, "seasonId" TEXT NOT NULL, "countryCode" VARCHAR(2) NOT NULL, "seriesCode" VARCHAR(32) NOT NULL,
 generation INTEGER NOT NULL, "previousRevision" UUID, "previousReceiptDigest" CHAR(64), revision UUID NOT NULL,
 name VARCHAR(160) NOT NULL, city VARCHAR(120), "calendarDate" DATE NOT NULL,
 "requestDigest" CHAR(64) NOT NULL, "receiptDigest" CHAR(64) NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL,
 CONSTRAINT "PartnerEventDraftOperation_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 -- Receipt first, then one-shot proposal row transition in the same tx.
 CONSTRAINT "PartnerEventDraftOperation_proposalId_fkey" FOREIGN KEY ("proposalId") REFERENCES "PartnerEventDraftProposal"(id) ON DELETE CASCADE ON UPDATE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 CONSTRAINT "PartnerEventDraftOperation_generation_check" CHECK ((kind='CREATE' AND generation=1 AND "previousRevision" IS NULL AND "previousReceiptDigest" IS NULL) OR (kind='EDIT' AND generation BETWEEN 2 AND 256 AND "previousRevision" IS NOT NULL AND "previousReceiptDigest" IS NOT NULL AND "previousRevision"<>revision)),
 CONSTRAINT "PartnerEventDraftOperation_digest_check" CHECK ("requestDigest" ~ '^[a-f0-9]{64}$' AND "receiptDigest" ~ '^[a-f0-9]{64}$' AND ("previousReceiptDigest" IS NULL OR "previousReceiptDigest" ~ '^[a-f0-9]{64}$')),
 CONSTRAINT "PartnerEventDraftOperation_fields_check" CHECK (length(btrim(name))>0 AND (city IS NULL OR length(btrim(city))>0) AND "calendarDate">='2000-01-01'::date AND "calendarDate"<'3001-01-01'::date)
);
CREATE UNIQUE INDEX "PartnerEventDraftOperation_proposalId_generation_key" ON "PartnerEventDraftOperation"("proposalId",generation);
CREATE INDEX "PartnerEventDraftOperation_ownerId_idx" ON "PartnerEventDraftOperation"("ownerId");
-- Immutable receipt history. Confirmed erasure only; old app erasure fails closed.
CREATE FUNCTION usd_partner_draft_authority_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='TRUNCATE' THEN RAISE EXCEPTION 'partner draft authority cannot be truncated' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND OLD."actorId" IS NOT NULL AND NEW."actorId" IS NULL AND (to_jsonb(OLD)-'actorId')=(to_jsonb(NEW)-'actorId') AND current_setting('usd.partner_event_draft_erase_user',true)=OLD."actorId" AND NOT EXISTS(SELECT 1 FROM "User" WHERE id=OLD."actorId") THEN RETURN NEW; END IF;
 IF TG_OP='DELETE' AND current_setting('usd.partner_event_draft_erase_user',true)=OLD."userId" AND NOT EXISTS(SELECT 1 FROM "User" WHERE id=OLD."userId") THEN RETURN OLD; END IF;
 RAISE EXCEPTION 'partner draft authority is append-only' USING ERRCODE='23514';
END; $$;
CREATE TRIGGER "PartnerEventDraftAuthority_immutable" BEFORE UPDATE OR DELETE ON "PartnerEventDraftAuthority" FOR EACH ROW EXECUTE FUNCTION usd_partner_draft_authority_immutable();
CREATE TRIGGER "PartnerEventDraftAuthority_no_truncate" BEFORE TRUNCATE ON "PartnerEventDraftAuthority" FOR EACH STATEMENT EXECUTE FUNCTION usd_partner_draft_authority_immutable();
CREATE FUNCTION usd_partner_draft_authority_append() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior "PartnerEventDraftAuthority"%ROWTYPE; u "User"%ROWTYPE; cal "RegionalStaffReadAuthority"%ROWTYPE;
BEGIN
 SELECT * INTO u FROM "User" WHERE id=NEW."userId" FOR NO KEY UPDATE;
 SELECT * INTO prior FROM "PartnerEventDraftAuthority" WHERE "userId"=NEW."userId" ORDER BY generation DESC LIMIT 1;
 IF NEW."actorId" IS NULL OR NOT EXISTS(SELECT 1 FROM "User" a WHERE a.id=NEW."actorId" AND a.role='ADMIN' AND a."sportAuthorityMode"='LEGACY_RU' AND a."isActive" AND a."emailVerifiedAt" IS NOT NULL) THEN RAISE EXCEPTION 'partner draft authority requires current central actor' USING ERRCODE='23514'; END IF;
 IF prior."operationId" IS NULL THEN
  SELECT * INTO cal FROM "RegionalStaffReadAuthority" WHERE "userId"=NEW."userId" ORDER BY generation DESC LIMIT 1;
  IF NEW.generation<>1 OR NEW.kind<>'ACTIVE_DRAFT_ONLY' OR u.role<>'PARTICIPANT' OR u."sportAuthorityMode"<>'SCOPED' OR u."customRoleId" IS NOT NULL OR NOT u."isActive" OR u."emailVerifiedAt" IS NULL OR u."regionalReadAuthorityRevision" IS DISTINCT FROM NEW."calendarOperationId" OR cal.kind IS DISTINCT FROM 'ACTIVE_READ_ONLY'::"RegionalStaffReadAuthorityKind" OR cal.role IS DISTINCT FROM 'PARTNER'::"RegionalStaffDraftRole" OR cal."stageId" IS NOT NULL OR (NEW."calendarOperationId",NEW."calendarReceiptDigest",NEW."draftRevision",NEW."seriesCode",NEW."countryCode") IS DISTINCT FROM (cal."operationId",cal."receiptDigest",cal."draftRevision",cal."seriesCode",cal."countryCode") THEN RAISE EXCEPTION 'invalid initial partner proposal authority' USING ERRCODE='23514'; END IF;
 ELSIF prior.kind<>'ACTIVE_DRAFT_ONLY' OR NEW.generation<>2 OR NEW.kind<>'REVOKED_DRAFT_ONLY' OR NEW."previousOperationId" IS DISTINCT FROM prior."operationId" OR NEW."previousReceiptDigest" IS DISTINCT FROM prior."receiptDigest" OR NEW."createdAt"<prior."createdAt" OR (NEW."calendarOperationId",NEW."calendarReceiptDigest",NEW."draftRevision",NEW."seriesCode",NEW."countryCode",NEW."policyDigest",NEW."activationReleaseSha") IS DISTINCT FROM (prior."calendarOperationId",prior."calendarReceiptDigest",prior."draftRevision",prior."seriesCode",prior."countryCode",prior."policyDigest",prior."activationReleaseSha") THEN RAISE EXCEPTION 'invalid terminal partner proposal authority' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "PartnerEventDraftAuthority_append" BEFORE INSERT ON "PartnerEventDraftAuthority" FOR EACH ROW EXECUTE FUNCTION usd_partner_draft_authority_append();
CREATE FUNCTION usd_partner_draft_operation_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='TRUNCATE' THEN RAISE EXCEPTION 'partner draft operations cannot be truncated' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' AND current_setting('usd.partner_event_draft_erase_user',true)=OLD."ownerId" AND NOT EXISTS(SELECT 1 FROM "User" WHERE id=OLD."ownerId") THEN RETURN OLD; END IF;
 RAISE EXCEPTION 'partner draft operations are append-only' USING ERRCODE='23514';
END; $$;
CREATE TRIGGER "PartnerEventDraftOperation_immutable" BEFORE UPDATE OR DELETE ON "PartnerEventDraftOperation" FOR EACH ROW EXECUTE FUNCTION usd_partner_draft_operation_immutable();
CREATE TRIGGER "PartnerEventDraftOperation_no_truncate" BEFORE TRUNCATE ON "PartnerEventDraftOperation" FOR EACH STATEMENT EXECUTE FUNCTION usd_partner_draft_operation_immutable();
CREATE FUNCTION usd_partner_draft_operation_append() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE a "PartnerEventDraftAuthority"%ROWTYPE; p "PartnerEventDraftProposal"%ROWTYPE; u "User"%ROWTYPE;
BEGIN
 SELECT * INTO u FROM "User" WHERE id=NEW."ownerId" FOR SHARE;
 SELECT * INTO a FROM "PartnerEventDraftAuthority" WHERE "userId"=NEW."ownerId" ORDER BY generation DESC LIMIT 1;
 IF a.kind IS DISTINCT FROM 'ACTIVE_DRAFT_ONLY'::"PartnerEventDraftAuthorityKind" OR a."operationId" IS DISTINCT FROM NEW."authorityOperationId" OR (a."seriesCode",a."countryCode") IS DISTINCT FROM (NEW."seriesCode",NEW."countryCode") OR u.role<>'PARTICIPANT' OR u."sportAuthorityMode"<>'SCOPED' OR u."customRoleId" IS NOT NULL OR NOT u."isActive" OR u."emailVerifiedAt" IS NULL OR u."regionalReadAuthorityRevision" IS DISTINCT FROM a."calendarOperationId" OR NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" cal WHERE cal."operationId"=a."calendarOperationId" AND cal."userId"=u.id AND cal.kind='ACTIVE_READ_ONLY' AND cal.role='PARTNER' AND cal."receiptDigest"=a."calendarReceiptDigest" AND NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" terminal WHERE terminal."userId"=u.id AND terminal.generation>cal.generation)) OR EXISTS(SELECT 1 FROM "UserSeriesRoleGrant" g WHERE g."userId"=u.id) OR EXISTS(SELECT 1 FROM "UserStageRoleGrant" g WHERE g."userId"=u.id) OR NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" cr JOIN "RegionalStaffActivationHold" h ON h."operationId"=cr."holdOperationId" AND h."receiptDigest"=cr."holdReceiptDigest" WHERE cr."operationId"=a."calendarOperationId" AND h."userId"=u.id AND h.kind='PREPARED_HOLD' AND NOT EXISTS(SELECT 1 FROM "RegionalStaffActivationHold" later WHERE later."userId"=u.id AND later.generation>h.generation)) OR NOT EXISTS(SELECT 1 FROM "RegionalStaffAssignmentDraft" d WHERE d."userId"=u.id AND d.role='PARTNER' AND d."stageId" IS NULL AND d.revision=a."draftRevision" AND d."seriesCode"=a."seriesCode" AND d."countryCode"=a."countryCode") OR NOT EXISTS(SELECT 1 FROM "Season" se JOIN "CompetitionSeries" cs ON cs.code=se."seriesCode" JOIN "Country" c ON c.code=cs."countryCode" WHERE se.id=NEW."seasonId" AND se.year=EXTRACT(YEAR FROM NEW."calendarDate") AND se.status='ACTIVE' AND se."isActive" AND cs.kind='NATIONAL' AND cs.code=NEW."seriesCode" AND c.code=NEW."countryCode" AND cs."isEnabled" AND c."isEnabled") THEN RAISE EXCEPTION 'partner draft operation lacks exact current capability' USING ERRCODE='23514'; END IF;
 SELECT * INTO p FROM "PartnerEventDraftProposal" WHERE id=NEW."proposalId" FOR UPDATE;
 IF NEW.kind='CREATE' THEN
  IF p.id IS NOT NULL THEN RAISE EXCEPTION 'proposal already exists' USING ERRCODE='23514'; END IF;
 ELSIF p.id IS NULL OR (p."ownerId",p."seasonId",p."seriesCode",p."countryCode",p."authorityOperationId",p.revision,p."receiptDigest",p.generation+1) IS DISTINCT FROM (NEW."ownerId",NEW."seasonId",NEW."seriesCode",NEW."countryCode",NEW."authorityOperationId",NEW."previousRevision",NEW."previousReceiptDigest",NEW.generation) OR NEW."createdAt"<=p."updatedAt" THEN RAISE EXCEPTION 'proposal revision conflict' USING ERRCODE='23514'; END IF;
 PERFORM set_config('usd.partner_event_draft_transition',json_build_array(NEW."ownerId",NEW."proposalId"::text,NEW."operationId"::text,NEW.revision::text,NEW."receiptDigest"::text)::text,true);
 RETURN NEW;
END; $$;
CREATE TRIGGER "PartnerEventDraftOperation_append" BEFORE INSERT ON "PartnerEventDraftOperation" FOR EACH ROW EXECUTE FUNCTION usd_partner_draft_operation_append();
CREATE FUNCTION usd_partner_draft_proposal_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE op "PartnerEventDraftOperation"%ROWTYPE;
BEGIN
 IF TG_OP='TRUNCATE' THEN RAISE EXCEPTION 'partner proposals cannot be truncated' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN
  IF current_setting('usd.partner_event_draft_erase_user',true)=OLD."ownerId" AND NOT EXISTS(SELECT 1 FROM "User" WHERE id=OLD."ownerId") THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'partner proposal cannot be deleted without confirmed erasure' USING ERRCODE='23514';
 END IF;
 SELECT * INTO op FROM "PartnerEventDraftOperation" WHERE "operationId"=NEW."lastOperationId";
 IF op."operationId" IS NULL OR current_setting('usd.partner_event_draft_transition',true) IS DISTINCT FROM json_build_array(NEW."ownerId",NEW.id::text,NEW."lastOperationId"::text,NEW.revision::text,NEW."receiptDigest"::text)::text OR (NEW.id,NEW."ownerId",NEW."seasonId",NEW."countryCode",NEW."seriesCode",NEW."authorityOperationId",NEW.generation,NEW.revision,NEW.name,NEW.city,NEW."calendarDate",NEW."receiptDigest",NEW."updatedAt") IS DISTINCT FROM (op."proposalId",op."ownerId",op."seasonId",op."countryCode",op."seriesCode",op."authorityOperationId",op.generation,op.revision,op.name,op.city,op."calendarDate",op."receiptDigest",op."createdAt") THEN RAISE EXCEPTION 'proposal must consume exact receipt' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN
  IF op.kind<>'CREATE' OR NEW."createdAt" IS DISTINCT FROM op."createdAt" THEN RAISE EXCEPTION 'invalid initial proposal' USING ERRCODE='23514'; END IF;
 ELSIF op.kind<>'EDIT' OR (NEW.id,NEW."ownerId",NEW."seasonId",NEW."countryCode",NEW."seriesCode",NEW."authorityOperationId",NEW."createdAt") IS DISTINCT FROM (OLD.id,OLD."ownerId",OLD."seasonId",OLD."countryCode",OLD."seriesCode",OLD."authorityOperationId",OLD."createdAt") OR (OLD.revision,OLD."receiptDigest",OLD.generation+1) IS DISTINCT FROM (op."previousRevision",op."previousReceiptDigest",op.generation) THEN RAISE EXCEPTION 'invalid proposal update' USING ERRCODE='23514'; END IF;
 PERFORM set_config('usd.partner_event_draft_transition','',true);
 RETURN NEW;
END; $$;
CREATE TRIGGER "PartnerEventDraftProposal_guard" BEFORE INSERT OR UPDATE OR DELETE ON "PartnerEventDraftProposal" FOR EACH ROW EXECUTE FUNCTION usd_partner_draft_proposal_guard();
CREATE TRIGGER "PartnerEventDraftProposal_no_truncate" BEFORE TRUNCATE ON "PartnerEventDraftProposal" FOR EACH STATEMENT EXECUTE FUNCTION usd_partner_draft_proposal_guard();
-- Deferred FK proves create has a proposal; this deferred trigger also proves
-- an EDIT's receipt was actually consumed into the current proposal or a
-- later ordered revision within the same transaction. No dangling receipt.
CREATE FUNCTION usd_partner_draft_operation_completed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM "PartnerEventDraftProposal" p WHERE p.id=NEW."proposalId" AND p."ownerId"=NEW."ownerId" AND p.generation>=NEW.generation AND (p.generation>NEW.generation OR (p.revision=NEW.revision AND p."lastOperationId"=NEW."operationId" AND p."receiptDigest"=NEW."receiptDigest"))) THEN RAISE EXCEPTION 'unconsumed partner draft receipt' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE CONSTRAINT TRIGGER "PartnerEventDraftOperation_completed" AFTER INSERT ON "PartnerEventDraftOperation" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION usd_partner_draft_operation_completed();
