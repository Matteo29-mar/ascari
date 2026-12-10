CREATE TYPE "CarAudience" AS ENUM ('PRIVATE', 'DEALERS', 'BOTH');

ALTER TABLE "Car"
  ADD COLUMN "audience" "CarAudience" NOT NULL DEFAULT 'BOTH',
  ADD COLUMN "pricingSource" TEXT NOT NULL DEFAULT 'OWNER';
CREATE INDEX "Car_audience_marketStatus_idx" ON "Car"("audience", "marketStatus");

ALTER TABLE "User"
  ADD COLUMN "accountStatus" TEXT NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN "paymentDueAt" TIMESTAMP(3),
  ADD COLUMN "accountStatusChangedAt" TIMESTAMP(3);

ALTER TABLE "InspectionRequest"
  ADD COLUMN "sellerPaymentStatus" TEXT NOT NULL DEFAULT 'NOT_REQUIRED',
  ADD COLUMN "sellerPaymentIntentId" TEXT,
  ADD COLUMN "sellerCheckoutSessionId" TEXT,
  ADD COLUMN "sellerPaymentDueAt" TIMESTAMP(3),
  ADD COLUMN "sellerPaidAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "InspectionRequest_sellerPaymentIntentId_key"
  ON "InspectionRequest"("sellerPaymentIntentId");
CREATE UNIQUE INDEX "InspectionRequest_sellerCheckoutSessionId_key"
  ON "InspectionRequest"("sellerCheckoutSessionId");

CREATE TABLE "EmailBlacklist" (
  "id" SERIAL NOT NULL,
  "email" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EmailBlacklist_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EmailBlacklist_email_key" ON "EmailBlacklist"("email");
CREATE INDEX "EmailBlacklist_expiresAt_idx" ON "EmailBlacklist"("expiresAt");
