-- Mystery Box (Trevor, Dec 6 2026): packs can take graded slabs and sealed product, and a box opens with its own look.
-- Additive only. itemKinds null = raw cards only (every existing pack and prize pool).
ALTER TABLE "SitePack" ADD COLUMN "itemKinds" JSONB;
ALTER TABLE "SitePack" ADD COLUMN "style" TEXT NOT NULL DEFAULT 'pack';
CREATE INDEX IF NOT EXISTS "SiteCopy_kind_grader_certNumber_idx" ON "SiteCopy"("kind", "grader", "certNumber");
