-- Additive, no existing rows are rewritten. A provider intake can never close as a simulated refund.
ALTER TABLE "MarketSandboxReturn"
 ADD COLUMN "providerIntakeAttemptId" TEXT,
 ADD CONSTRAINT "MarketSandboxReturn_providerIntakeAttemptId_fkey" FOREIGN KEY ("providerIntakeAttemptId")
 REFERENCES "MarketProviderTestAttempt"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 ADD CONSTRAINT "MarketSandboxReturn_provider_no_simulation" CHECK (
  "providerIntakeAttemptId" IS NULL OR (state IN ('REQUESTED','QUARANTINED','REJECTED') AND disposition IS NULL)
 );
