-- CreateEnum
CREATE TYPE "WikiForumVisibility" AS ENUM ('VISIBLE', 'HIDDEN', 'REMOVED');

-- CreateEnum
CREATE TYPE "WikiForumReportStatus" AS ENUM ('OPEN', 'DISMISSED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "WikiForumReportReason" AS ENUM ('SPAM', 'ABUSE', 'UNSAFE', 'OTHER');

-- CreateTable
CREATE TABLE "WikiForumCategory" (
    "id" TEXT NOT NULL,
    "slug" VARCHAR(64) NOT NULL,
    "title" VARCHAR(80) NOT NULL,
    "description" VARCHAR(300) NOT NULL DEFAULT '',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "WikiForumCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WikiForumThread" (
    "id" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "authorUserId" TEXT,
    "authorParticipantId" TEXT,
    "title" VARCHAR(140) NOT NULL,
    "document" JSONB NOT NULL,
    "plainText" VARCHAR(12000) NOT NULL,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "requestKey" VARCHAR(36) NOT NULL,
    "requestDigest" VARCHAR(64) NOT NULL,
    "state" "WikiForumVisibility" NOT NULL DEFAULT 'VISIBLE',
    "locked" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "WikiForumThread_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WikiForumPost" (
    "id" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "authorUserId" TEXT,
    "authorParticipantId" TEXT,
    "replyToId" TEXT,
    "document" JSONB NOT NULL,
    "plainText" VARCHAR(12000) NOT NULL,
    "requestKey" VARCHAR(36) NOT NULL,
    "requestDigest" VARCHAR(64) NOT NULL,
    "state" "WikiForumVisibility" NOT NULL DEFAULT 'VISIBLE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "WikiForumPost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WikiForumBestAnswer" (
    "threadId" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "selectedByUserId" TEXT,
    "selectedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WikiForumBestAnswer_pkey" PRIMARY KEY ("threadId")
);

-- CreateTable
CREATE TABLE "WikiForumSubscription" (
    "threadId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WikiForumSubscription_pkey" PRIMARY KEY ("threadId","userId")
);

-- CreateTable
CREATE TABLE "WikiForumNotification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMPTZ(3),

    CONSTRAINT "WikiForumNotification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WikiForumReport" (
    "id" TEXT NOT NULL,
    "reporterUserId" TEXT,
    "resolverUserId" TEXT,
    "threadId" TEXT NOT NULL,
    "postId" TEXT,
    "targetKey" VARCHAR(80) NOT NULL,
    "reason" "WikiForumReportReason" NOT NULL,
    "note" VARCHAR(600) NOT NULL DEFAULT '',
    "resolutionNote" VARCHAR(600),
    "status" "WikiForumReportStatus" NOT NULL DEFAULT 'OPEN',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMPTZ(3),

    CONSTRAINT "WikiForumReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WikiForumCategory_slug_key" ON "WikiForumCategory"("slug");

-- CreateIndex
CREATE INDEX "WikiForumCategory_isActive_sortOrder_id_idx" ON "WikiForumCategory"("isActive", "sortOrder", "id");

-- CreateIndex
CREATE INDEX "WikiForumThread_categoryId_state_createdAt_id_idx" ON "WikiForumThread"("categoryId", "state", "createdAt", "id");

-- CreateIndex
CREATE INDEX "WikiForumThread_state_createdAt_id_idx" ON "WikiForumThread"("state", "createdAt", "id");

-- CreateIndex
CREATE INDEX "WikiForumThread_authorUserId_createdAt_idx" ON "WikiForumThread"("authorUserId", "createdAt");

-- CreateIndex
CREATE INDEX "WikiForumThread_authorParticipantId_idx" ON "WikiForumThread"("authorParticipantId");

-- CreateIndex
CREATE UNIQUE INDEX "WikiForumThread_authorUserId_requestKey_key" ON "WikiForumThread"("authorUserId", "requestKey");

-- CreateIndex
CREATE INDEX "WikiForumPost_threadId_state_createdAt_id_idx" ON "WikiForumPost"("threadId", "state", "createdAt", "id");

-- CreateIndex
CREATE INDEX "WikiForumPost_authorUserId_createdAt_idx" ON "WikiForumPost"("authorUserId", "createdAt");

-- CreateIndex
CREATE INDEX "WikiForumPost_authorParticipantId_idx" ON "WikiForumPost"("authorParticipantId");

-- CreateIndex
CREATE INDEX "WikiForumPost_replyToId_threadId_idx" ON "WikiForumPost"("replyToId", "threadId");

-- CreateIndex
CREATE UNIQUE INDEX "WikiForumPost_id_threadId_key" ON "WikiForumPost"("id", "threadId");

-- CreateIndex
CREATE UNIQUE INDEX "WikiForumPost_authorUserId_requestKey_key" ON "WikiForumPost"("authorUserId", "requestKey");

-- CreateIndex
CREATE UNIQUE INDEX "WikiForumBestAnswer_postId_key" ON "WikiForumBestAnswer"("postId");

-- CreateIndex
CREATE INDEX "WikiForumBestAnswer_selectedByUserId_idx" ON "WikiForumBestAnswer"("selectedByUserId");

-- CreateIndex
CREATE UNIQUE INDEX "WikiForumBestAnswer_postId_threadId_key" ON "WikiForumBestAnswer"("postId", "threadId");

-- CreateIndex
CREATE INDEX "WikiForumSubscription_userId_createdAt_idx" ON "WikiForumSubscription"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "WikiForumNotification_userId_readAt_createdAt_id_idx" ON "WikiForumNotification"("userId", "readAt", "createdAt", "id");

-- CreateIndex
CREATE INDEX "WikiForumNotification_threadId_userId_idx" ON "WikiForumNotification"("threadId", "userId");

-- CreateIndex
CREATE INDEX "WikiForumNotification_postId_threadId_idx" ON "WikiForumNotification"("postId", "threadId");

-- CreateIndex
CREATE UNIQUE INDEX "WikiForumNotification_userId_postId_key" ON "WikiForumNotification"("userId", "postId");

-- CreateIndex
CREATE INDEX "WikiForumReport_status_createdAt_id_idx" ON "WikiForumReport"("status", "createdAt", "id");

-- CreateIndex
CREATE INDEX "WikiForumReport_reporterUserId_createdAt_idx" ON "WikiForumReport"("reporterUserId", "createdAt");

-- CreateIndex
CREATE INDEX "WikiForumReport_resolverUserId_idx" ON "WikiForumReport"("resolverUserId");

-- CreateIndex
CREATE INDEX "WikiForumReport_threadId_postId_idx" ON "WikiForumReport"("threadId", "postId");

-- CreateIndex
CREATE UNIQUE INDEX "WikiForumReport_reporterUserId_targetKey_key" ON "WikiForumReport"("reporterUserId", "targetKey");

-- AddForeignKey
ALTER TABLE "WikiForumThread" ADD CONSTRAINT "WikiForumThread_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "WikiForumCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WikiForumThread" ADD CONSTRAINT "WikiForumThread_authorUserId_fkey" FOREIGN KEY ("authorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WikiForumThread" ADD CONSTRAINT "WikiForumThread_authorParticipantId_fkey" FOREIGN KEY ("authorParticipantId") REFERENCES "Participant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WikiForumPost" ADD CONSTRAINT "WikiForumPost_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "WikiForumThread"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WikiForumPost" ADD CONSTRAINT "WikiForumPost_authorUserId_fkey" FOREIGN KEY ("authorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WikiForumPost" ADD CONSTRAINT "WikiForumPost_authorParticipantId_fkey" FOREIGN KEY ("authorParticipantId") REFERENCES "Participant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WikiForumPost" ADD CONSTRAINT "WikiForumPost_replyToId_threadId_fkey" FOREIGN KEY ("replyToId", "threadId") REFERENCES "WikiForumPost"("id", "threadId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WikiForumBestAnswer" ADD CONSTRAINT "WikiForumBestAnswer_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "WikiForumThread"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WikiForumBestAnswer" ADD CONSTRAINT "WikiForumBestAnswer_postId_threadId_fkey" FOREIGN KEY ("postId", "threadId") REFERENCES "WikiForumPost"("id", "threadId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WikiForumBestAnswer" ADD CONSTRAINT "WikiForumBestAnswer_selectedByUserId_fkey" FOREIGN KEY ("selectedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WikiForumSubscription" ADD CONSTRAINT "WikiForumSubscription_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "WikiForumThread"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WikiForumSubscription" ADD CONSTRAINT "WikiForumSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WikiForumNotification" ADD CONSTRAINT "WikiForumNotification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WikiForumNotification" ADD CONSTRAINT "WikiForumNotification_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "WikiForumThread"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WikiForumNotification" ADD CONSTRAINT "WikiForumNotification_postId_threadId_fkey" FOREIGN KEY ("postId", "threadId") REFERENCES "WikiForumPost"("id", "threadId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WikiForumReport" ADD CONSTRAINT "WikiForumReport_reporterUserId_fkey" FOREIGN KEY ("reporterUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WikiForumReport" ADD CONSTRAINT "WikiForumReport_resolverUserId_fkey" FOREIGN KEY ("resolverUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WikiForumReport" ADD CONSTRAINT "WikiForumReport_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "WikiForumThread"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WikiForumReport" ADD CONSTRAINT "WikiForumReport_postId_threadId_fkey" FOREIGN KEY ("postId", "threadId") REFERENCES "WikiForumPost"("id", "threadId") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Publication and optimistic-concurrency invariants on new tables only.
ALTER TABLE "WikiForumCategory" ADD CONSTRAINT "WikiForumCategory_version_positive" CHECK ("version" > 0);
ALTER TABLE "WikiForumThread" ADD CONSTRAINT "WikiForumThread_version_positive" CHECK ("version" > 0);
ALTER TABLE "WikiForumThread" ADD CONSTRAINT "WikiForumThread_tags_bounded" CHECK (cardinality("tags") <= 6);
ALTER TABLE "WikiForumPost" ADD CONSTRAINT "WikiForumPost_version_positive" CHECK ("version" > 0);
ALTER TABLE "WikiForumPost" ADD CONSTRAINT "WikiForumPost_not_own_reply" CHECK ("replyToId" IS NULL OR "replyToId" <> "id");
ALTER TABLE "WikiForumReport" ADD CONSTRAINT "WikiForumReport_version_positive" CHECK ("version" > 0);
ALTER TABLE "WikiForumReport" ADD CONSTRAINT "WikiForumReport_resolution_consistent" CHECK (
  ("status" = 'OPEN' AND "resolvedAt" IS NULL AND "resolutionNote" IS NULL)
  OR ("status" IN ('DISMISSED','RESOLVED') AND "resolvedAt" IS NOT NULL AND "resolutionNote" IS NOT NULL)
);
CREATE INDEX "WikiForumThread_search_idx" ON "WikiForumThread" USING GIN (to_tsvector('simple', "title" || ' ' || "plainText"));
CREATE INDEX "WikiForumPost_search_idx" ON "WikiForumPost" USING GIN (to_tsvector('simple', "plainText"));
CREATE INDEX "WikiForumThread_tags_idx" ON "WikiForumThread" USING GIN ("tags");

-- Real, deterministic thematic structure. No fictional user topics or answers.
INSERT INTO "WikiForumCategory" ("id","slug","title","description","sortOrder","updatedAt") VALUES
('forum-basics','basics','Начинающим','Первый проект, выбор компонентов и базовые вопросы.',10,CURRENT_TIMESTAMP),
('forum-subwoofers','subwoofers','Сабвуферы и корпуса','Динамики, оформление, расчёт корпуса и настройка.',20,CURRENT_TIMESTAMP),
('forum-amplifiers','amplifiers','Усилители и питание','Согласование сопротивления, усиление, аккумуляторы, генераторы и проводка.',30,CURRENT_TIMESTAMP),
('forum-front','front','Фронт и акустика','Динамики, двери, кроссоверы и качественное звучание.',40,CURRENT_TIMESTAMP),
('forum-tuning','tuning','Настройка и измерения','DSP, фильтры, частоты, фаза и методы измерений.',50,CURRENT_TIMESTAMP),
('forum-installation','installation','Инсталляция','Монтаж, шумоизоляция, крепления и конфигурации автомобилей.',60,CURRENT_TIMESTAMP),
('forum-competition','competition','Соревнования USD','Подготовка к этапам, технические вопросы и опыт участников.',70,CURRENT_TIMESTAMP),
('forum-diagnostics','diagnostics','Диагностика и ремонт','Поиск причин неисправностей, безопасная эксплуатация и обслуживание.',80,CURRENT_TIMESTAMP),
('forum-other','other','Другие вопросы','Обсуждения автозвука, не вошедшие в остальные разделы.',90,CURRENT_TIMESTAMP);
