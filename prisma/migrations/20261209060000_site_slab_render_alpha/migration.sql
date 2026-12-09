-- Transparent slab video for every browser (Dec 8 2026): stacked-alpha MP4 (colour on top, alpha below), drawn
-- through WebGL on the site, so iPhones get a free-floating slab too and Chrome no longer decodes VP9 alpha.
ALTER TABLE "SiteSlabRender" ADD COLUMN IF NOT EXISTS "videoAlpha" BYTEA;
ALTER TABLE "SiteSlabRender" ADD COLUMN IF NOT EXISTS "alphaSize" INTEGER;
ALTER TABLE "SiteCopy" ADD COLUMN IF NOT EXISTS "renderAlpha" TEXT;
