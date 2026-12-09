-- Free-floating slab renders (Dec 8 2026): transparent WebM next to the MP4.
ALTER TABLE "SiteSlabRender" ADD COLUMN IF NOT EXISTS "videoWebm" BYTEA;
ALTER TABLE "SiteSlabRender" ADD COLUMN IF NOT EXISTS "webmSize" INTEGER;
ALTER TABLE "SiteCopy" ADD COLUMN IF NOT EXISTS "renderWebm" TEXT;
