-- Empty test-only ledger. No order, inventory or existing shipment is rewritten.
CREATE TABLE "MarketCdekSandboxAction" (
 "shipmentId" TEXT NOT NULL REFERENCES "MarketCdekSandboxShipment"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 kind VARCHAR(12) NOT NULL CHECK (kind IN ('WAYBILL','CANCEL')),
 "actorId" TEXT NOT NULL,
 state VARCHAR(12) NOT NULL CHECK (state IN ('SUBMITTED','UNKNOWN','ACCEPTED','CONFIRMED')),
 "documentId" UUID UNIQUE,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY ("shipmentId",kind),
 CHECK ((kind='CANCEL' AND "documentId" IS NULL) OR
        (kind='WAYBILL' AND (state IN ('ACCEPTED','CONFIRMED'))=("documentId" IS NOT NULL)))
);
CREATE FUNCTION usd_market_cdek_action_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (NEW."shipmentId",NEW.kind,NEW."actorId",NEW."createdAt") IS DISTINCT FROM
    (OLD."shipmentId",OLD.kind,OLD."actorId",OLD."createdAt") OR
    (OLD."documentId" IS NOT NULL AND NEW."documentId" IS DISTINCT FROM OLD."documentId") OR
    (OLD.state='CONFIRMED' AND NEW.state<>OLD.state)
 THEN RAISE EXCEPTION 'immutable CDEK action identity'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER market_cdek_action_identity BEFORE UPDATE ON "MarketCdekSandboxAction" FOR EACH ROW EXECUTE FUNCTION usd_market_cdek_action_guard();
