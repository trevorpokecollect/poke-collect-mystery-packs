-- Trade Market add-ons (Trevor, Dec 13 2026): counter-offers + trade chat, Looking For posts, full-catalog Want List cards.
ALTER TABLE "SiteTrade" ADD COLUMN "parentId" TEXT, ADD COLUMN "threadId" TEXT;
CREATE INDEX "SiteTrade_threadId_idx" ON "SiteTrade"("threadId");

CREATE TABLE "SiteTradeMessage" (
    "id" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),
    "hiddenAt" TIMESTAMP(3),
    CONSTRAINT "SiteTradeMessage_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SiteTradeMessage_threadId_createdAt_idx" ON "SiteTradeMessage"("threadId", "createdAt");
CREATE INDEX "SiteTradeMessage_senderId_createdAt_idx" ON "SiteTradeMessage"("senderId", "createdAt");

CREATE TABLE "SiteTradePost" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "note" TEXT,
    "cardKeys" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "closedAt" TIMESTAMP(3),
    CONSTRAINT "SiteTradePost_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SiteTradePost_closedAt_expiresAt_idx" ON "SiteTradePost"("closedAt", "expiresAt");
CREATE INDEX "SiteTradePost_customerId_createdAt_idx" ON "SiteTradePost"("customerId", "createdAt");

CREATE TABLE "SiteCatalogRef" (
    "cardKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "setName" TEXT NOT NULL,
    "number" TEXT,
    "finish" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "image" TEXT,
    "tcgplayerId" INTEGER,
    "rarity" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SiteCatalogRef_pkey" PRIMARY KEY ("cardKey")
);
