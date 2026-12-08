-- Ad spend by week and platform for the Card Broker Ad Cohorts card (Trevor, Dec 6 2026). Additive only.
CREATE TABLE "SiteAdSpend" (
    "id" TEXT NOT NULL,
    "weekStart" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "cents" INTEGER NOT NULL,
    "note" TEXT,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SiteAdSpend_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SiteAdSpend_weekStart_platform_key" ON "SiteAdSpend"("weekStart", "platform");
