CREATE TYPE "StudioApplicationState" AS ENUM ('PENDING','ACCEPTED','DECLINED');
CREATE TABLE "StudioApplication" (
 "id" TEXT PRIMARY KEY, "userId" TEXT NOT NULL, "name" VARCHAR(120) NOT NULL, "nameKey" VARCHAR(220) NOT NULL,
 "profile" JSONB NOT NULL, "description" VARCHAR(1000) NOT NULL DEFAULT '',
 "state" "StudioApplicationState" NOT NULL DEFAULT 'PENDING',
 "partnerId" VARCHAR(100), "decisionReason" VARCHAR(400), "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "resolvedAt" TIMESTAMPTZ(3),
 CONSTRAINT "StudioApplication_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "StudioApplication_resolution" CHECK (("state"='PENDING')=("resolvedAt" IS NULL) AND ("state"='ACCEPTED')=("partnerId" IS NOT NULL))
);
CREATE UNIQUE INDEX "StudioApplication_userId_nameKey_key" ON "StudioApplication" ("userId","nameKey");
CREATE INDEX "StudioApplication_state_createdAt_idx" ON "StudioApplication" (state,"createdAt");
