-- Slab render stills everywhere (Dec 8 2026): a back still from each render, and each slab copy's render URLs.
ALTER TABLE "SiteSlabRender" ADD COLUMN IF NOT EXISTS "posterBack" BYTEA;
ALTER TABLE "SiteSlabRender" ADD COLUMN IF NOT EXISTS "posterBackSize" INTEGER;
ALTER TABLE "SiteCopy" ADD COLUMN IF NOT EXISTS "renderFront" TEXT;
ALTER TABLE "SiteCopy" ADD COLUMN IF NOT EXISTS "renderBack" TEXT;
ALTER TABLE "SiteCopy" ADD COLUMN IF NOT EXISTS "renderVideo" TEXT;
