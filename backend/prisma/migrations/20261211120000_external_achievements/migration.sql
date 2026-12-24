CREATE TYPE "ExternalAchievementStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "ExternalAchievement" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "format" VARCHAR(120) NOT NULL,
    "event" VARCHAR(180) NOT NULL,
    "year" INTEGER NOT NULL,
    "eventDate" DATE,
    "direction" VARCHAR(120) NOT NULL,
    "className" VARCHAR(120) NOT NULL,
    "result" VARCHAR(120) NOT NULL,
    "place" INTEGER,
    "title" VARCHAR(120),
    "evidenceUrl" VARCHAR(2000) NOT NULL,
    "publish" BOOLEAN NOT NULL DEFAULT false,
    "status" "ExternalAchievementStatus" NOT NULL DEFAULT 'PENDING',
    "rejectionReason" VARCHAR(500),
    "revision" INTEGER NOT NULL DEFAULT 1,
    "submittedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ExternalAchievement_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ExternalAchievement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ExternalAchievement_userId_fingerprint_key" ON "ExternalAchievement"("userId", "fingerprint");
CREATE INDEX "ExternalAchievement_userId_submittedAt_id_idx" ON "ExternalAchievement"("userId", "submittedAt", "id");
CREATE INDEX "ExternalAchievement_status_submittedAt_id_idx" ON "ExternalAchievement"("status", "submittedAt", "id");
