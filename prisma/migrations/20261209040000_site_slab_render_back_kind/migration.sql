-- Slabs listed without a back photo render their back from the standard card back (Dec 8 2026).
ALTER TABLE "SiteSlabRender" ADD COLUMN IF NOT EXISTS "backKind" TEXT;
