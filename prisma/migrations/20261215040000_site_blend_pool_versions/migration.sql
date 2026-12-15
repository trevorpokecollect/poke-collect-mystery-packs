-- Shared-pool packs (Trevor, Dec 14 2026): an opening of a blended pack draws from several packs' pools at once, so it
-- records each pool's published version ([{packId, version}]). Null for every other opening (poolVersion covers those).
ALTER TABLE "SiteOpeningFair" ADD COLUMN IF NOT EXISTS "poolVersions" JSONB;

-- Pixel Pack (Trevor, Dec 14 2026 10:25 PM CT): 400 Cardbits ($4), one card. A shared-pool pack: with
-- SITE_BLEND_PACKS="pixel=bit,amethyst,prism" each opening draws from its own few chase cards plus every card left in
-- the Bit, Wildcard and Booster pools (app/site/store/blend.ts). Its own pool takes only big chases (min 5,000), which
-- staff move in by hand; no Target EV, so Auto-Fill, Reshuffle and Fresh Shuffle leave it alone. Tier shares follow
-- Trevor's ladder (Dec 10: Common ~40%, Uncommon ~30%, Rare = at least the pack price) and rank the whole union.
-- Starts switched off; staffTest lets test accounts open it before launch.
INSERT INTO "SitePack" (
  "id","title","priceBits","cardsPerPack","active","staffTest","sortOrder","kind",
  "evBandPct","minTopPer100","languages","eras","conditions",
  "minValueBits","maxValueBits","typeCaps","tierMix","topTierMin","autoDrafts","updatedAt"
) VALUES (
  'pixel','Pixel Pack',400,1,false,false,8,'pack',
  3,NULL,'["English","Japanese"]'::jsonb,'["Modern","Vintage"]'::jsonb,NULL,
  5000,60000,NULL,
  '[{"name":"Common","pct":40},{"name":"Uncommon","pct":30,"min":150},{"name":"Rare","pct":20,"min":400},{"name":"Epic","pct":7.5,"min":1000},{"name":"Legendary","pct":2,"min":2500},{"name":"Mythic","pct":0.5}]'::jsonb,
  10000,false,CURRENT_TIMESTAMP
) ON CONFLICT ("id") DO NOTHING;
