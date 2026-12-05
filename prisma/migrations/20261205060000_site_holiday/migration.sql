-- Holiday events (Trevor, Dec 4 2026): Latch's Advent Calendar, 12 Days of Cardbit deals, Christmas Eve Mega Giveaway.
-- Additive only.
ALTER TABLE "SiteEvent" ADD COLUMN "capBits" INTEGER;
ALTER TABLE "SiteEvent" ADD COLUMN "packId" TEXT;
ALTER TABLE "SiteEvent" ADD COLUMN "series" TEXT;
ALTER TABLE "CardbitGiveawayRound" ADD COLUMN "winnerIds" JSONB;

CREATE TABLE "SiteAdventClaim" (
    "id" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "door" INTEGER NOT NULL,
    "day" TEXT NOT NULL,
    "ipKey" TEXT,
    "bits" INTEGER NOT NULL DEFAULT 0,
    "sparks" INTEGER NOT NULL DEFAULT 0,
    "xp" INTEGER NOT NULL DEFAULT 0,
    "entries" INTEGER NOT NULL DEFAULT 0,
    "copyId" TEXT,
    "valueBits" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SiteAdventClaim_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SiteAdventClaim_event_customerId_door_key" ON "SiteAdventClaim"("event", "customerId", "door");
CREATE UNIQUE INDEX "SiteAdventClaim_copyId_key" ON "SiteAdventClaim"("copyId");
CREATE INDEX "SiteAdventClaim_event_day_ipKey_idx" ON "SiteAdventClaim"("event", "day", "ipKey");

-- The Dec 25 Advent card prize pool. Staff fill it in Card Broker -> Pools like a Daily Spin pool.
-- Max card value = the Official Rules cap for the Advent card ($10).
INSERT INTO "SitePack" ("id","title","priceBits","cardsPerPack","active","sortOrder","kind","maxValueBits","updatedAt") VALUES
  ('holiday-advent','Advent Calendar Card',0,1,false,301,'holiday',1000,CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
