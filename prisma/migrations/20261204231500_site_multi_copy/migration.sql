-- Multi-copy app-site: chat presence and rate limits move from process memory to the DB.
CREATE TABLE IF NOT EXISTS "SitePresence" (
    "customerId" TEXT NOT NULL,
    "room" TEXT NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SitePresence_pkey" PRIMARY KEY ("customerId")
);
CREATE INDEX IF NOT EXISTS "SitePresence_seenAt_idx" ON "SitePresence"("seenAt");

CREATE TABLE IF NOT EXISTS "SiteRateHit" (
    "id" BIGSERIAL NOT NULL,
    "key" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SiteRateHit_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "SiteRateHit_key_at_idx" ON "SiteRateHit"("key", "at");
CREATE INDEX IF NOT EXISTS "SiteRateHit_at_idx" ON "SiteRateHit"("at");
