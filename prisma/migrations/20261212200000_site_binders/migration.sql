-- Showcase binders + Trade Matches (Trevor, Dec 12 2026).
ALTER TABLE "SiteCustomer" ADD COLUMN IF NOT EXISTS "wantsShared" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS "SiteBinder" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "theme" TEXT NOT NULL DEFAULT 'cyan',
    "forTrade" BOOLEAN NOT NULL DEFAULT false,
    "public" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SiteBinder_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "SiteBinder_customerId_sortOrder_idx" ON "SiteBinder"("customerId", "sortOrder");

CREATE TABLE IF NOT EXISTS "SiteBinderCard" (
    "copyId" TEXT NOT NULL,
    "binderId" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SiteBinderCard_pkey" PRIMARY KEY ("copyId")
);
CREATE INDEX IF NOT EXISTS "SiteBinderCard_binderId_position_idx" ON "SiteBinderCard"("binderId", "position");
DO $$ BEGIN
  ALTER TABLE "SiteBinderCard" ADD CONSTRAINT "SiteBinderCard_binderId_fkey" FOREIGN KEY ("binderId") REFERENCES "SiteBinder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
