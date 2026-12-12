-- Gift Packs (Trevor, Dec 12 2026). Additive: one new table, nothing existing changes.
CREATE TABLE "SitePackGift" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "packId" TEXT NOT NULL,
    "priceBits" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "fromName" TEXT NOT NULL,
    "recipientName" TEXT,
    "recipientEmail" TEXT,
    "message" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "sentAt" TIMESTAMP(3),
    "sendAttempts" INTEGER NOT NULL DEFAULT 0,
    "sendError" TEXT,
    "claimedBy" TEXT,
    "openedAt" TIMESTAMP(3),
    "openingId" TEXT,
    "openedPackId" TEXT,
    "returnedBits" INTEGER NOT NULL DEFAULT 0,
    "endedAt" TIMESTAMP(3),
    "endReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SitePackGift_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SitePackGift_token_key" ON "SitePackGift"("token");
CREATE UNIQUE INDEX "SitePackGift_requestKey_key" ON "SitePackGift"("requestKey");
CREATE UNIQUE INDEX "SitePackGift_openingId_key" ON "SitePackGift"("openingId");
CREATE INDEX "SitePackGift_buyerId_createdAt_idx" ON "SitePackGift"("buyerId", "createdAt");
CREATE INDEX "SitePackGift_status_expiresAt_idx" ON "SitePackGift"("status", "expiresAt");
CREATE INDEX "SitePackGift_claimedBy_idx" ON "SitePackGift"("claimedBy");
