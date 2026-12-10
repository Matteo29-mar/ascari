CREATE TABLE "DealerSavedSearch" (
    "id" TEXT NOT NULL,
    "dealerProfileId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "brands" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "models" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "fuelTypes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "transmissions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "yearMin" INTEGER,
    "yearMax" INTEGER,
    "mileageMin" INTEGER,
    "mileageMax" INTEGER,
    "horsepowerMin" INTEGER,
    "horsepowerMax" INTEGER,
    "priceMin" INTEGER,
    "priceMax" INTEGER,
    "radiusKm" INTEGER NOT NULL DEFAULT 70,
    "notificationsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DealerSavedSearch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DealerSavedSearchMatch" (
    "id" TEXT NOT NULL,
    "savedSearchId" TEXT NOT NULL,
    "carId" INTEGER NOT NULL,
    "emailedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DealerSavedSearchMatch_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DealerSavedSearch_dealerProfileId_createdAt_idx" ON "DealerSavedSearch"("dealerProfileId", "createdAt");
CREATE UNIQUE INDEX "DealerSavedSearchMatch_savedSearchId_carId_key" ON "DealerSavedSearchMatch"("savedSearchId", "carId");
CREATE INDEX "DealerSavedSearchMatch_carId_idx" ON "DealerSavedSearchMatch"("carId");
CREATE INDEX "DealerSavedSearchMatch_emailedAt_idx" ON "DealerSavedSearchMatch"("emailedAt");

ALTER TABLE "DealerSavedSearch" ADD CONSTRAINT "DealerSavedSearch_dealerProfileId_fkey" FOREIGN KEY ("dealerProfileId") REFERENCES "DealerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DealerSavedSearchMatch" ADD CONSTRAINT "DealerSavedSearchMatch_savedSearchId_fkey" FOREIGN KEY ("savedSearchId") REFERENCES "DealerSavedSearch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DealerSavedSearchMatch" ADD CONSTRAINT "DealerSavedSearchMatch_carId_fkey" FOREIGN KEY ("carId") REFERENCES "Car"("id") ON DELETE CASCADE ON UPDATE CASCADE;
