-- Rip Replays (Trevor, Dec 12 2026): one public replay link per pack opening. See app/site/engage/replay.server.ts.
CREATE TABLE "SiteReplay" (
    "token" TEXT NOT NULL,
    "openingId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "packId" TEXT NOT NULL,
    "packName" TEXT NOT NULL,
    "cards" JSONB NOT NULL,
    "openedAt" TIMESTAMP(3) NOT NULL,
    "views" INTEGER NOT NULL DEFAULT 0,
    "stoppedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SiteReplay_pkey" PRIMARY KEY ("token")
);
CREATE UNIQUE INDEX "SiteReplay_openingId_key" ON "SiteReplay"("openingId");
CREATE INDEX "SiteReplay_customerId_createdAt_idx" ON "SiteReplay"("customerId", "createdAt");
