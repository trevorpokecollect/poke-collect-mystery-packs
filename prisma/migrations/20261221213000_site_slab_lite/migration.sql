-- Light phone copy of each slab's 360° turntable (same stacked-alpha video, 4x smaller file).
ALTER TABLE "SiteSlabRender" ADD COLUMN "videoLite" BYTEA;
ALTER TABLE "SiteSlabRender" ADD COLUMN "liteSize" INTEGER;
