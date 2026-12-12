-- Shared Hit reward (Trevor, Dec 12 2026): 200 Bonus Cardbits once per paid opening with a 2,000+ Cardbit,
-- Rare-or-better card, for sharing it. See app/site/engage/share-hit.server.ts.
CREATE TABLE "SiteShareHit" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "openingId" TEXT NOT NULL,
    "copyId" TEXT NOT NULL,
    "cardName" TEXT NOT NULL,
    "valueBits" INTEGER NOT NULL,
    "mode" TEXT NOT NULL,
    "sharerVisitorId" TEXT,
    "sharerIp" TEXT,
    "visits" INTEGER NOT NULL DEFAULT 0,
    "paidAt" TIMESTAMP(3),
    "paidBits" INTEGER,
    "payVisitorId" TEXT,
    "payIp" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SiteShareHit_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SiteShareHit_token_key" ON "SiteShareHit"("token");
CREATE UNIQUE INDEX "SiteShareHit_openingId_key" ON "SiteShareHit"("openingId");
CREATE INDEX "SiteShareHit_customerId_createdAt_idx" ON "SiteShareHit"("customerId", "createdAt");
CREATE INDEX "SiteShareHit_paidAt_idx" ON "SiteShareHit"("paidAt");
