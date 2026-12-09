-- Pack tags (Trevor, Dec 9 2026): staff-picked chips under the pack title; NULL = default set.
ALTER TABLE "SitePack" ADD COLUMN IF NOT EXISTS "packTags" JSONB;
