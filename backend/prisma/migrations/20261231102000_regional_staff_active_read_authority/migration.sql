-- Separate, gated calendar-read authority. Existing accounts keep NULL marker.
ALTER TABLE "User" ADD COLUMN "regionalReadAuthorityRevision" UUID;
CREATE TYPE "RegionalStaffReadAuthorityKind" AS ENUM ('ACTIVE_READ_ONLY','REVOKED_READ_ONLY');
CREATE TABLE "RegionalStaffReadAuthority" (
  "operationId" UUID NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "actorId" TEXT,
  "generation" INTEGER NOT NULL,
  "kind" "RegionalStaffReadAuthorityKind" NOT NULL,
  "previousOperationId" UUID,
  "previousReceiptDigest" CHAR(64),
  "holdOperationId" UUID NOT NULL,
  "holdReceiptDigest" CHAR(64) NOT NULL,
  "role" "RegionalStaffDraftRole" NOT NULL,
  "countryCode" VARCHAR(2) NOT NULL,
  "seriesCode" VARCHAR(32) NOT NULL,
  "stageId" TEXT,
  "draftRevision" UUID NOT NULL,
  "readPolicyDigest" CHAR(64) NOT NULL,
  "activationReleaseSha" CHAR(40) NOT NULL,
  "requestDigest" CHAR(64) NOT NULL,
  "revokedSessionCount" INTEGER NOT NULL,
  "receiptDigest" CHAR(64) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "RegionalStaffReadAuthority_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT "RegionalStaffReadAuthority_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE RESTRICT,
  CONSTRAINT "RegionalStaffReadAuthority_scope_check" CHECK (("role"='JUDGE' OR "stageId" IS NULL) AND "countryCode" ~ '^[A-Z]{2}$' AND "seriesCode" ~ '^[A-Z][A-Z0-9_-]{1,31}$' AND "seriesCode"<>'INT' AND ("seriesCode"='RU')=("countryCode"='RU')),
  CONSTRAINT "RegionalStaffReadAuthority_generation_check" CHECK (("generation"=1 AND "kind"='ACTIVE_READ_ONLY' AND "previousOperationId" IS NULL AND "previousReceiptDigest" IS NULL) OR ("generation"=2 AND "kind"='REVOKED_READ_ONLY' AND "previousOperationId" IS NOT NULL AND "previousReceiptDigest" IS NOT NULL AND "previousOperationId"<>"operationId")),
  CONSTRAINT "RegionalStaffReadAuthority_digest_check" CHECK ("holdReceiptDigest" ~ '^[a-f0-9]{64}$' AND "readPolicyDigest" ~ '^[a-f0-9]{64}$' AND "activationReleaseSha" ~ '^[a-f0-9]{40}$' AND "requestDigest" ~ '^[a-f0-9]{64}$' AND "receiptDigest" ~ '^[a-f0-9]{64}$' AND ("previousReceiptDigest" IS NULL OR "previousReceiptDigest" ~ '^[a-f0-9]{64}$')),
  CONSTRAINT "RegionalStaffReadAuthority_count_check" CHECK ("revokedSessionCount">=0),
  CONSTRAINT "RegionalStaffReadAuthority_actor_check" CHECK ("actorId" IS NULL OR "actorId"<>"userId")
);
CREATE UNIQUE INDEX "RegionalStaffReadAuthority_userId_generation_key" ON "RegionalStaffReadAuthority"("userId","generation");
CREATE INDEX "RegionalStaffReadAuthority_actorId_idx" ON "RegionalStaffReadAuthority"("actorId");
CREATE FUNCTION usd_regional_staff_read_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='TRUNCATE' THEN RAISE EXCEPTION 'regional read authority cannot be truncated' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND OLD."actorId" IS NOT NULL AND NEW."actorId" IS NULL AND (to_jsonb(OLD)-'actorId')=(to_jsonb(NEW)-'actorId') AND current_setting('usd.regional_staff_read_erase_user',true)=OLD."actorId" AND NOT EXISTS (SELECT 1 FROM "User" WHERE id=OLD."actorId") THEN RETURN NEW; END IF;
 IF TG_OP='DELETE' AND current_setting('usd.regional_staff_read_erase_user',true)=OLD."userId" AND NOT EXISTS (SELECT 1 FROM "User" WHERE id=OLD."userId") THEN RETURN OLD; END IF;
 RAISE EXCEPTION 'regional read authority is append-only' USING ERRCODE='23514';
END; $$;
CREATE TRIGGER "RegionalStaffReadAuthority_immutable" BEFORE UPDATE OR DELETE ON "RegionalStaffReadAuthority" FOR EACH ROW EXECUTE FUNCTION usd_regional_staff_read_immutable();
CREATE TRIGGER "RegionalStaffReadAuthority_no_truncate" BEFORE TRUNCATE ON "RegionalStaffReadAuthority" FOR EACH STATEMENT EXECUTE FUNCTION usd_regional_staff_read_immutable();
CREATE FUNCTION usd_regional_staff_read_append() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous "RegionalStaffReadAuthority"%ROWTYPE; hold "RegionalStaffActivationHold"%ROWTYPE; target "User"%ROWTYPE;
BEGIN
 IF NEW."actorId" IS NULL THEN RAISE EXCEPTION 'regional read authority requires actor' USING ERRCODE='23514'; END IF;
 SELECT * INTO target FROM "User" WHERE id=NEW."userId" FOR NO KEY UPDATE;
 SELECT * INTO previous FROM "RegionalStaffReadAuthority" WHERE "userId"=NEW."userId" ORDER BY "generation" DESC LIMIT 1;
 IF NOT FOUND THEN
  SELECT * INTO hold FROM "RegionalStaffActivationHold" WHERE "userId"=NEW."userId" ORDER BY "generation" DESC LIMIT 1;
  IF NEW."generation"<>1 OR NEW."kind"<>'ACTIVE_READ_ONLY' OR target.role<>'PARTICIPANT' OR target."sportAuthorityMode"<>'LEGACY_RU' OR target."customRoleId" IS NOT NULL OR target."regionalReadAuthorityRevision" IS NOT NULL OR target."isActive" IS NOT TRUE OR target."emailVerifiedAt" IS NULL OR hold."kind" IS DISTINCT FROM 'PREPARED_HOLD'::"RegionalStaffActivationHoldKind" OR (NEW."holdOperationId",NEW."holdReceiptDigest",NEW."role",NEW."countryCode",NEW."seriesCode",NEW."stageId",NEW."draftRevision") IS DISTINCT FROM (hold."operationId",hold."receiptDigest",hold."role",hold."countryCode",hold."seriesCode",hold."stageId",hold."draftRevision") THEN RAISE EXCEPTION 'invalid initial regional read authority' USING ERRCODE='23514'; END IF;
  PERFORM set_config('usd.regional_staff_read_activation',json_build_array(NEW."userId",NEW."operationId"::text,NEW."receiptDigest"::text)::text,true);
 ELSIF previous."kind"<>'ACTIVE_READ_ONLY' OR NEW."generation"<>2 OR NEW."kind"<>'REVOKED_READ_ONLY' OR NEW."previousOperationId" IS DISTINCT FROM previous."operationId" OR NEW."previousReceiptDigest" IS DISTINCT FROM previous."receiptDigest" OR NEW."createdAt"<previous."createdAt" OR (NEW."holdOperationId",NEW."holdReceiptDigest",NEW."role",NEW."countryCode",NEW."seriesCode",NEW."stageId",NEW."draftRevision",NEW."readPolicyDigest",NEW."activationReleaseSha") IS DISTINCT FROM (previous."holdOperationId",previous."holdReceiptDigest",previous."role",previous."countryCode",previous."seriesCode",previous."stageId",previous."draftRevision",previous."readPolicyDigest",previous."activationReleaseSha") THEN
  RAISE EXCEPTION 'invalid terminal regional read authority' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "RegionalStaffReadAuthority_append" BEFORE INSERT ON "RegionalStaffReadAuthority" FOR EACH ROW EXECUTE FUNCTION usd_regional_staff_read_append();
-- Marker is not an entitlement by itself. Existing user writers do not know
-- this column; relevant authority changes irreversibly invalidate the marker.
CREATE FUNCTION usd_regional_staff_read_marker_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW."regionalReadAuthorityRevision" IS NOT NULL THEN RAISE EXCEPTION 'regional read authority marker requires transition' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 -- Historic active receipt irrevocably opts this account out of legacy/global
 -- authority, including on an older app image. A future return requires a
 -- separately reviewed migration, not an ordinary account edit.
 IF EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" a WHERE a."userId"=NEW.id AND a."kind"='ACTIVE_READ_ONLY') AND (NEW.role<>'PARTICIPANT' OR NEW."customRoleId" IS NOT NULL OR NEW."sportAuthorityMode"<>'SCOPED') THEN RAISE EXCEPTION 'regional read account cannot recover global authority' USING ERRCODE='23514'; END IF;
 IF NEW."regionalReadAuthorityRevision" IS DISTINCT FROM OLD."regionalReadAuthorityRevision" AND NEW."regionalReadAuthorityRevision" IS NOT NULL THEN
  IF OLD."regionalReadAuthorityRevision" IS NOT NULL OR OLD."sportAuthorityMode"<>'LEGACY_RU' OR NEW."sportAuthorityMode"<>'SCOPED' OR NEW.role<>'PARTICIPANT' OR NEW."customRoleId" IS NOT NULL OR NEW."isActive" IS NOT TRUE OR NEW."emailVerifiedAt" IS NULL OR NOT EXISTS (SELECT 1 FROM "RegionalStaffReadAuthority" a WHERE a."operationId"=NEW."regionalReadAuthorityRevision" AND a."userId"=NEW.id AND a."kind"='ACTIVE_READ_ONLY' AND current_setting('usd.regional_staff_read_activation',true)=json_build_array(a."userId",a."operationId"::text,a."receiptDigest"::text)::text AND NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" terminal WHERE terminal."userId"=NEW.id AND terminal."generation">a."generation")) THEN RAISE EXCEPTION 'invalid regional read authority marker' USING ERRCODE='23514'; END IF;
  PERFORM set_config('usd.regional_staff_read_activation','',true);
 ELSIF OLD."regionalReadAuthorityRevision" IS NOT NULL AND (NEW.role,NEW."sportAuthorityMode",NEW."customRoleId",NEW."isActive",NEW."emailVerifiedAt",NEW.email) IS DISTINCT FROM (OLD.role,OLD."sportAuthorityMode",OLD."customRoleId",OLD."isActive",OLD."emailVerifiedAt",OLD.email) THEN
  NEW."regionalReadAuthorityRevision"=NULL;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "User_regionalReadAuthorityRevision_guard" BEFORE INSERT OR UPDATE OF "regionalReadAuthorityRevision",role,"sportAuthorityMode","customRoleId","isActive","emailVerifiedAt",email ON "User" FOR EACH ROW EXECUTE FUNCTION usd_regional_staff_read_marker_guard();
