-- Optional and separate from the payment state; no update to historic orders.
CREATE TYPE "MarketFiscalRegistration" AS ENUM ('UNKNOWN', 'PENDING', 'REGISTERED', 'FAILED');
ALTER TABLE "MarketCommercialPayment" ADD COLUMN "receiptRegistration" "MarketFiscalRegistration";
