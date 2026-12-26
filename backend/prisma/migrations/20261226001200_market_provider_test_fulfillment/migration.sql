-- New empty test-only ledger. No changes to existing orders, attempts or payment events.
CREATE TABLE "MarketProviderTestFulfillment" (
 "attemptId" TEXT NOT NULL,
 "eventId" TEXT NOT NULL,
 CONSTRAINT "MarketProviderTestFulfillment_pkey" PRIMARY KEY ("attemptId"),
 CONSTRAINT "MarketProviderTestFulfillment_attemptId_fkey" FOREIGN KEY ("attemptId")
  REFERENCES "MarketProviderTestAttempt" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
 CONSTRAINT "MarketProviderTestFulfillment_eventId_fkey" FOREIGN KEY ("eventId")
  REFERENCES "MarketSandboxPaymentEvent" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX "MarketProviderTestFulfillment_eventId_key" ON "MarketProviderTestFulfillment" ("eventId");
