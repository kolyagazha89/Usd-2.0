ALTER TABLE "SeasonClassificationEntry"
  DROP CONSTRAINT "SeasonClassificationEntry_participantId_fkey",
  ALTER COLUMN "participantId" DROP NOT NULL,
  ADD CONSTRAINT "SeasonClassificationEntry_participantId_fkey" FOREIGN KEY ("participantId")
    REFERENCES "Participant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
