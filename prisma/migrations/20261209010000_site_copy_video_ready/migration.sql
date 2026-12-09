-- Slab 360° videos (Dec 8 2026): a slab joins a pack only once its turntable render is done.
ALTER TABLE "SiteCopy" ADD COLUMN IF NOT EXISTS "videoReadyAt" TIMESTAMP(3);
UPDATE "SiteCopy" c SET "videoReadyAt" = now()
FROM "SiteSlabRender" r
WHERE c."kind" = 'slab' AND c."videoReadyAt" IS NULL AND r."videoSize" IS NOT NULL
  AND r."grader" = upper(trim(c."grader")) AND r."cert" = regexp_replace(c."certNumber", '\s+', '', 'g');
