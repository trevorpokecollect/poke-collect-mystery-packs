-- Pre-launch features (Trevor, Nov 30 2026).
-- F10 streak saver
ALTER TABLE "CardbitProfile" ADD COLUMN IF NOT EXISTS "saverUsedDay" TEXT;
-- F4 public collector profiles
ALTER TABLE "SiteCustomer" ADD COLUMN IF NOT EXISTS "profileSlug" TEXT;
ALTER TABLE "SiteCustomer" ADD COLUMN IF NOT EXISTS "profilePublic" BOOLEAN NOT NULL DEFAULT true;
CREATE UNIQUE INDEX IF NOT EXISTS "SiteCustomer_profileSlug_key" ON "SiteCustomer"("profileSlug");
-- F2 wishlist restock alerts
ALTER TABLE "SiteWant" ADD COLUMN IF NOT EXISTS "available" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SiteWant" ADD COLUMN IF NOT EXISTS "alertedAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "SiteWant_cardKey_idx" ON "SiteWant"("cardKey");
-- F12 notification bell
CREATE TABLE IF NOT EXISTS "SiteNotice" (
  "id" TEXT NOT NULL, "customerId" TEXT NOT NULL, "kind" TEXT NOT NULL, "title" TEXT NOT NULL, "body" TEXT, "href" TEXT,
  "dedupeKey" TEXT NOT NULL, "readAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SiteNotice_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX IF NOT EXISTS "SiteNotice_dedupeKey_key" ON "SiteNotice"("dedupeKey");
CREATE INDEX IF NOT EXISTS "SiteNotice_customerId_createdAt_idx" ON "SiteNotice"("customerId", "createdAt");
-- F1 missions
CREATE TABLE IF NOT EXISTS "SiteMissionClaim" (
  "customerId" TEXT NOT NULL, "missionId" TEXT NOT NULL, "xp" INTEGER NOT NULL DEFAULT 0, "sparks" INTEGER NOT NULL DEFAULT 0,
  "claimedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SiteMissionClaim_pkey" PRIMARY KEY ("customerId", "missionId"));
-- F6 referrals
CREATE TABLE IF NOT EXISTS "SiteReferralCode" (
  "customerId" TEXT NOT NULL, "code" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SiteReferralCode_pkey" PRIMARY KEY ("customerId"));
CREATE UNIQUE INDEX IF NOT EXISTS "SiteReferralCode_code_key" ON "SiteReferralCode"("code");
CREATE TABLE IF NOT EXISTS "SiteReferral" (
  "id" TEXT NOT NULL, "referrerId" TEXT NOT NULL, "refereeId" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'PENDING',
  "topupId" TEXT, "qualifiedAt" TIMESTAMP(3), "paidAt" TIMESTAMP(3), "voidReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SiteReferral_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX IF NOT EXISTS "SiteReferral_refereeId_key" ON "SiteReferral"("refereeId");
CREATE INDEX IF NOT EXISTS "SiteReferral_referrerId_createdAt_idx" ON "SiteReferral"("referrerId", "createdAt");
CREATE INDEX IF NOT EXISTS "SiteReferral_status_idx" ON "SiteReferral"("status");
-- F11 events and limited editions
CREATE TABLE IF NOT EXISTS "SiteEvent" (
  "id" TEXT NOT NULL, "kind" TEXT NOT NULL, "title" TEXT NOT NULL, "multiplier" DOUBLE PRECISION NOT NULL DEFAULT 2,
  "startsAt" TIMESTAMP(3) NOT NULL, "endsAt" TIMESTAMP(3) NOT NULL, "createdBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SiteEvent_pkey" PRIMARY KEY ("id"));
CREATE INDEX IF NOT EXISTS "SiteEvent_startsAt_endsAt_idx" ON "SiteEvent"("startsAt", "endsAt");
ALTER TABLE "SitePack" ADD COLUMN IF NOT EXISTS "limitedUntil" TIMESTAMP(3);
ALTER TABLE "SitePack" ADD COLUMN IF NOT EXISTS "limitedLabel" TEXT;
-- F1 best streak (missions never go backward)
ALTER TABLE "CardbitProfile" ADD COLUMN IF NOT EXISTS "bestStreak" INTEGER NOT NULL DEFAULT 0;
UPDATE "CardbitProfile" SET "bestStreak" = "streak" WHERE "bestStreak" < "streak";
-- F3 Pokédex
CREATE TABLE IF NOT EXISTS "SiteDexEntry" (
  "customerId" TEXT NOT NULL, "dex" INTEGER NOT NULL, "copyId" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SiteDexEntry_pkey" PRIMARY KEY ("customerId", "dex"));
