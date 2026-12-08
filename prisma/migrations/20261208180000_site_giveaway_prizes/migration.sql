-- Rotating Daily Giveaway prizes (Dec 8 2026). Additive only.
ALTER TABLE "CardbitGiveawayRound" ADD COLUMN "prizeId" TEXT;
ALTER TABLE "CardbitGiveawayRound" ADD COLUMN "prizeKind" TEXT;
ALTER TABLE "CardbitGiveawayRound" ADD COLUMN "prizeTitle" TEXT;
ALTER TABLE "CardbitGiveawayRound" ADD COLUMN "prizeImage" TEXT;
ALTER TABLE "CardbitGiveawayRound" ADD COLUMN "prizeBits" INTEGER;
ALTER TABLE "CardbitGiveawayRound" ADD COLUMN "prizeCopyId" TEXT;

CREATE TABLE "SiteGiveawayPrize" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'card',
    "copyId" TEXT,
    "bits" INTEGER,
    "title" TEXT NOT NULL,
    "subtitle" TEXT,
    "image" TEXT,
    "photo" BYTEA,
    "photoType" TEXT,
    "photoV" INTEGER NOT NULL DEFAULT 0,
    "theme" TEXT,
    "pinnedDay" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "usedDay" TEXT,
    "removedAt" TIMESTAMP(3),
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SiteGiveawayPrize_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SiteGiveawayPrize_copyId_key" ON "SiteGiveawayPrize"("copyId");
CREATE UNIQUE INDEX "SiteGiveawayPrize_usedDay_key" ON "SiteGiveawayPrize"("usedDay");
CREATE INDEX "SiteGiveawayPrize_usedDay_removedAt_pinnedDay_position_idx" ON "SiteGiveawayPrize"("usedDay", "removedAt", "pinnedDay", "position");

-- Daily Giveaway prize cards are held in status PRIZE (no pack, Card Shop, Auto-Fill or spin pool reads it).
ALTER TABLE "SiteCopy" DROP CONSTRAINT "SiteCopy_status_check";
ALTER TABLE "SiteCopy" ADD CONSTRAINT "SiteCopy_status_check" CHECK ("status" IN ('DRAFT','FOR_SALE','POOLED','VAULTED','SHIP_LOCKED','SHIPPED','REMOVED','PRIZE'));
