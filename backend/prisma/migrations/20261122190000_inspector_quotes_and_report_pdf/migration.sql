ALTER TABLE "InspectorProfile"
  ADD COLUMN "inspectionPriceCents" INTEGER NOT NULL DEFAULT 12000 CHECK ("inspectionPriceCents" > 0),
  ADD COLUMN "priceDescription" TEXT NOT NULL DEFAULT 'Tariffa standard ASCARI per la perizia del veicolo.';

ALTER TABLE "InspectionRequest"
  ADD COLUMN "quotedPriceCents" INTEGER NOT NULL DEFAULT 12000 CHECK ("quotedPriceCents" > 0),
  ADD COLUMN "quotedPriceDescription" TEXT NOT NULL DEFAULT 'Tariffa standard ASCARI per la perizia del veicolo.';

CREATE TABLE "InspectionReportPdf" (
  "reportId" INTEGER NOT NULL,
  "fileName" TEXT NOT NULL,
  "content" BYTEA NOT NULL,
  CONSTRAINT "InspectionReportPdf_pkey" PRIMARY KEY ("reportId"),
  CONSTRAINT "InspectionReportPdf_reportId_fkey" FOREIGN KEY ("reportId")
    REFERENCES "InspectionReport"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- Aggiorna solo i titoli proposti automaticamente da ASCARI.
UPDATE "InspectionReport" AS r
SET "title" = concat_ws(' ', 'Report', c."make", c."model", c."year")
FROM "Car" AS c
WHERE c."id" = r."carId"
  AND r."title" = concat_ws(' ', 'Resoconto', c."make", c."model", c."year");
