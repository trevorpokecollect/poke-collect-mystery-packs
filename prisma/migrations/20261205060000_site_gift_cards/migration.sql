-- Cardbits Gift Cards (additive only).
ALTER TABLE "SiteTopup" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'CARDBITS';

CREATE TABLE "SiteGiftCard" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "compact" TEXT NOT NULL,
    "bits" INTEGER NOT NULL,
    "cents" INTEGER NOT NULL,
    "buyerId" TEXT NOT NULL,
    "topupId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "recipientEmail" TEXT NOT NULL,
    "recipientName" TEXT,
    "fromName" TEXT NOT NULL,
    "message" TEXT,
    "design" TEXT NOT NULL DEFAULT 'snow',
    "deliverAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "sendAttempts" INTEGER NOT NULL DEFAULT 0,
    "sendError" TEXT,
    "redeemedBy" TEXT,
    "redeemedAt" TIMESTAMP(3),
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "clawedBits" INTEGER NOT NULL DEFAULT 0,
    "owedBits" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SiteGiftCard_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SiteGiftCard_code_key" ON "SiteGiftCard"("code");
CREATE UNIQUE INDEX "SiteGiftCard_compact_key" ON "SiteGiftCard"("compact");
CREATE UNIQUE INDEX "SiteGiftCard_topupId_key" ON "SiteGiftCard"("topupId");
CREATE INDEX "SiteGiftCard_buyerId_createdAt_idx" ON "SiteGiftCard"("buyerId", "createdAt");
CREATE INDEX "SiteGiftCard_status_deliverAt_idx" ON "SiteGiftCard"("status", "deliverAt");
CREATE INDEX "SiteGiftCard_redeemedBy_idx" ON "SiteGiftCard"("redeemedBy");
