-- Trial di 60 giorni e scelta del piano per i nuovi concessionari.
-- I record già presenti restano invariati: la prova viene inizializzata
-- dall'endpoint di registrazione dei nuovi profili.
ALTER TABLE "DealerSubscription"
  ADD COLUMN "selectedPlan" "DealerPlan",
  ADD COLUMN "trialStartedAt" TIMESTAMP(3),
  ADD COLUMN "trialEndsAt" TIMESTAMP(3);

CREATE INDEX "DealerSubscription_trialEndsAt_idx"
  ON "DealerSubscription"("trialEndsAt");
