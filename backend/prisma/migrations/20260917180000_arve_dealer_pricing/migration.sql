-- ARVE Dealer: secondo dataset Excel per i prezzi di ritiro concessionario.
CREATE TABLE "ArveDealerReference" (
    "id" SERIAL NOT NULL,
    "make" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "trimLevel" TEXT,
    "fuelType" TEXT NOT NULL,
    "makeNormalized" TEXT NOT NULL,
    "modelNormalized" TEXT NOT NULL,
    "fuelNormalized" TEXT NOT NULL,
    "referenceYear" INTEGER NOT NULL,
    "kmMin" INTEGER,
    "kmMax" INTEGER,
    "withdrawalMin" INTEGER NOT NULL,
    "withdrawalMax" INTEGER NOT NULL,
    "quality" "ArveMarketDataQuality" NOT NULL,
    "qualityNote" TEXT,
    "source" TEXT NOT NULL DEFAULT 'ASCARI_ARVE_DEALER_XLSX',
    "sourceVersion" TEXT NOT NULL,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ArveDealerReference_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ArveDealerReference_vehicle_year_source_key"
ON "ArveDealerReference"("makeNormalized", "modelNormalized", "fuelNormalized", "referenceYear", "source");
CREATE INDEX "ArveDealerReference_vehicle_idx"
ON "ArveDealerReference"("makeNormalized", "modelNormalized", "fuelNormalized");
CREATE INDEX "ArveDealerReference_referenceYear_idx" ON "ArveDealerReference"("referenceYear");
CREATE INDEX "ArveDealerReference_quality_idx" ON "ArveDealerReference"("quality");
CREATE INDEX "ArveDealerReference_sourceVersion_idx" ON "ArveDealerReference"("sourceVersion");

ALTER TABLE "ArvePricingAnalysis"
ADD COLUMN "dealerPurchasePrice" INTEGER,
ADD COLUMN "dealerMarketMin" INTEGER,
ADD COLUMN "dealerMarketMax" INTEGER,
ADD COLUMN "dealerConfidence" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN "dealerReferenceMatchesCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "dealerReferenceQuality" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN "dealerReferenceMedian" INTEGER,
ADD COLUMN "dealerReferenceItems" JSONB;
