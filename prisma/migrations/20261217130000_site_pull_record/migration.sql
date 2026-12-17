-- Permanent pull record (Trevor, Dec 17 2026: "the legendary pulls mission loses progress"). Pulls missions counted
-- SiteCopy rows by openingId, but a sold-back copy that is pulled again gets the new opening's id, so the first
-- puller lost that pull. Additive: a new table only. Past pulls are filled in per customer the first time their
-- missions are read (app/site/engage/pulls.server.ts), never in this migration (keeps the deploy fast).
CREATE TABLE IF NOT EXISTS "SitePull" (
    "openingId" TEXT NOT NULL,
    "copyId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "tier" TEXT,
    "language" TEXT NOT NULL,
    "era" TEXT NOT NULL,
    "backfill" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SitePull_pkey" PRIMARY KEY ("openingId", "copyId")
);
CREATE INDEX IF NOT EXISTS "SitePull_customerId_idx" ON "SitePull"("customerId");
CREATE INDEX IF NOT EXISTS "SitePull_copyId_idx" ON "SitePull"("copyId");
