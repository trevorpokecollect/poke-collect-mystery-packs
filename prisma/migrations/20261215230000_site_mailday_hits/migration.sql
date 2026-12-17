-- Automatic Mail Day Reward (Trevor, Dec 15 2026): one row per rewarded shipment, holding the cropped photo shown on /hits.
-- Additive only.
CREATE TABLE IF NOT EXISTS "SiteMailDayHit" (
  "id" TEXT NOT NULL,
  "shipmentId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'LIVE',
  "alt" TEXT NOT NULL,
  "img480" BYTEA NOT NULL,
  "img1080" BYTEA NOT NULL,
  "v480" TEXT NOT NULL,
  "v1080" TEXT NOT NULL,
  "ledgerId" TEXT,
  "gmailThreadId" TEXT,
  "fromEmail" TEXT NOT NULL,
  "aiNote" TEXT,
  "hiddenBy" TEXT,
  "hiddenAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SiteMailDayHit_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "SiteMailDayHit_shipmentId_key" ON "SiteMailDayHit"("shipmentId");
CREATE INDEX IF NOT EXISTS "SiteMailDayHit_status_createdAt_idx" ON "SiteMailDayHit"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "SiteMailDayHit_customerId_idx" ON "SiteMailDayHit"("customerId");
