-- Staff Test (Dec 8 2026): an inactive pack test accounts can see and open in private. The Slab Pack starts in it.
ALTER TABLE "SitePack" ADD COLUMN IF NOT EXISTS "staffTest" BOOLEAN NOT NULL DEFAULT false;
UPDATE "SitePack" SET "staffTest" = true WHERE "id" = 'slab' AND "active" = false;
