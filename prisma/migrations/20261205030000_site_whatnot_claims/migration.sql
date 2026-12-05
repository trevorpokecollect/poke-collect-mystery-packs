-- Whatnot Welcome Bonus claims (additive). Staff review them in Card Broker.
CREATE TABLE "SiteWhatnotClaim" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "usernameKey" TEXT NOT NULL,
    "orderNumber" TEXT NOT NULL,
    "orderKey" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "ipRegion" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "bits" INTEGER NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "denyReason" TEXT,
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "ledgerId" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SiteWhatnotClaim_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SiteWhatnotClaim_customerId_key" ON "SiteWhatnotClaim"("customerId");
CREATE UNIQUE INDEX "SiteWhatnotClaim_usernameKey_key" ON "SiteWhatnotClaim"("usernameKey");
CREATE UNIQUE INDEX "SiteWhatnotClaim_orderKey_key" ON "SiteWhatnotClaim"("orderKey");
CREATE INDEX "SiteWhatnotClaim_status_submittedAt_idx" ON "SiteWhatnotClaim"("status", "submittedAt");
