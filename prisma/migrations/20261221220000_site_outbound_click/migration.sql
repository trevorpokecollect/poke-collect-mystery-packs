-- Taps on links from cardbit.com to Poke-Collect and Whatnot (additive).
CREATE TABLE "SiteOutboundClick" (
    "id" TEXT NOT NULL,
    "visitorId" TEXT NOT NULL,
    "customerId" TEXT,
    "staff" BOOLEAN NOT NULL DEFAULT false,
    "dest" TEXT NOT NULL,
    "place" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SiteOutboundClick_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SiteOutboundClick_createdAt_idx" ON "SiteOutboundClick"("createdAt");
