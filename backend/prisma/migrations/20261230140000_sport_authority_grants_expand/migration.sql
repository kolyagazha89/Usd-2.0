-- Additive, inert authority foundation. PostgreSQL uses a metadata-only
-- constant default for existing rows; do not rewrite or seed any accounts.
CREATE TYPE "SportAuthorityMode" AS ENUM ('LEGACY_RU', 'SCOPED');
ALTER TABLE "User" ADD COLUMN "sportAuthorityMode" "SportAuthorityMode" NOT NULL DEFAULT 'LEGACY_RU',
  ADD CONSTRAINT "User_sportAuthorityMode_admin_check" CHECK ("role" <> 'ADMIN' OR "sportAuthorityMode" = 'LEGACY_RU');

CREATE TABLE "UserSeriesRoleGrant" (
  "userId" TEXT NOT NULL,
  "seriesCode" VARCHAR(32) NOT NULL,
  "roleId" TEXT NOT NULL,
  "grantedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserSeriesRoleGrant_pkey" PRIMARY KEY ("userId", "seriesCode", "roleId"),
  CONSTRAINT "UserSeriesRoleGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "UserSeriesRoleGrant_seriesCode_fkey" FOREIGN KEY ("seriesCode") REFERENCES "CompetitionSeries"("code") ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT "UserSeriesRoleGrant_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "UserSeriesRoleGrant_seriesCode_roleId_idx" ON "UserSeriesRoleGrant"("seriesCode", "roleId");
CREATE INDEX "UserSeriesRoleGrant_roleId_idx" ON "UserSeriesRoleGrant"("roleId");

CREATE TABLE "UserStageRoleGrant" (
  "userId" TEXT NOT NULL,
  "stageId" TEXT NOT NULL,
  "roleId" TEXT NOT NULL,
  "grantedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserStageRoleGrant_pkey" PRIMARY KEY ("userId", "stageId", "roleId"),
  CONSTRAINT "UserStageRoleGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "UserStageRoleGrant_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "Stage"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "UserStageRoleGrant_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "UserStageRoleGrant_stageId_roleId_idx" ON "UserStageRoleGrant"("stageId", "roleId");
CREATE INDEX "UserStageRoleGrant_roleId_idx" ON "UserStageRoleGrant"("roleId");
