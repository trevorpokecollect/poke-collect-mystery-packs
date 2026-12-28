-- Free Welcome Pack check (Trevor, Dec 28 2026): a free pack that waits for staff. New table only.
CREATE TABLE "SiteFreePackHold" (
    "customerId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "groupKey" TEXT NOT NULL,
    "browser" TEXT NOT NULL,
    "reasons" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),
    "decidedBy" TEXT,

    CONSTRAINT "SiteFreePackHold_pkey" PRIMARY KEY ("customerId")
);
CREATE INDEX "SiteFreePackHold_status_createdAt_idx" ON "SiteFreePackHold"("status", "createdAt");
