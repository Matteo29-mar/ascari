ALTER TYPE "DealerPlan" ADD VALUE IF NOT EXISTS 'MIDDLE';

CREATE TYPE "DealerAddonType" AS ENUM ('DEVICE', 'TOKEN');

CREATE TABLE "DealerAddonPurchase" (
  "id" TEXT NOT NULL,
  "dealerProfileId" TEXT NOT NULL,
  "type" "DealerAddonType" NOT NULL,
  "quantity" INTEGER NOT NULL,
  "amountCents" INTEGER NOT NULL,
  "stripeSessionId" TEXT NOT NULL,
  "stripePaymentIntentId" TEXT,
  "purchasedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "validUntil" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DealerAddonPurchase_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DealerAddonPurchase_dealerProfileId_fkey" FOREIGN KEY ("dealerProfileId") REFERENCES "DealerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "DealerAddonPurchase_stripeSessionId_key" ON "DealerAddonPurchase"("stripeSessionId");
CREATE INDEX "DealerAddonPurchase_dealerProfileId_type_validUntil_idx" ON "DealerAddonPurchase"("dealerProfileId", "type", "validUntil");

CREATE TABLE "DealerArveUsage" (
  "id" TEXT NOT NULL,
  "dealerProfileId" TEXT NOT NULL,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "includedUsed" INTEGER NOT NULL DEFAULT 0,
  "extraUsed" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DealerArveUsage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DealerArveUsage_dealerProfileId_fkey" FOREIGN KEY ("dealerProfileId") REFERENCES "DealerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "DealerArveUsage_dealerProfileId_periodStart_key" ON "DealerArveUsage"("dealerProfileId", "periodStart");
CREATE INDEX "DealerArveUsage_dealerProfileId_periodEnd_idx" ON "DealerArveUsage"("dealerProfileId", "periodEnd");
