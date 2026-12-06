-- Locked Cardbits (Trevor, Dec 6 2026): part of each Sell Back before the first top-up waits until that top-up.
CREATE TABLE "SiteLockedBits" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "bits" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "ref" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "releasedAt" TIMESTAMP(3),
    "releasedRef" TEXT,
    CONSTRAINT "SiteLockedBits_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SiteLockedBits_idempotencyKey_key" ON "SiteLockedBits"("idempotencyKey");
CREATE INDEX "SiteLockedBits_customerId_releasedAt_idx" ON "SiteLockedBits"("customerId", "releasedAt");
