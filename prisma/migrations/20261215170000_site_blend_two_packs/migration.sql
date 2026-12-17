-- Two shared-pool packs to take over from Bit and Collector when their limited runs end (Trevor, Dec 15 2026).
-- Both start switched off for customers and on as Staff Test packs (staff/test accounts see and open them on the
-- live site: Trevor's Dec 17 2026 preview rule). Launch = Card Broker sitePack active:true. SITE_BLEND_PACKS turns their shared draw on, e.g.
--   crown=gold,collector*,ember|jp40    (Gold + Collector + Japanese pools, at most 40% Japanese)
--   sapphire=bit*,amethyst,prism|en     (English cards of the Bit, Wildcard and Booster pools)
-- "collector*" / "bit*" = retired pools: they keep lending and taking restocks after their own pack ends.
-- Their own pools hold only chases staff (or the automatic Reshuffle) move in. Tier floors follow Trevor's ladder
-- (Common ~40%, Uncommon ~30%, Rare from the pack price) measured on the live unions Dec 15 2026; tiers rank the union.

-- Gold + Collector + Japanese blend: 2,600 Cardbits, one card, English or Japanese (Japanese capped at 40% of the draw).
INSERT INTO "SitePack" (
  "id","title","priceBits","cardsPerPack","active","staffTest","sortOrder","kind",
  "evBandPct","minTopPer100","languages","eras","conditions",
  "minValueBits","maxValueBits","typeCaps","tierMix","topTierMin","autoDrafts","updatedAt"
) VALUES (
  'crown','Crown Pack',2600,1,false,true,9,'pack',
  3,NULL,'["English","Japanese"]'::jsonb,'["Modern","Vintage"]'::jsonb,NULL,
  2600,60000,NULL,
  '[{"name":"Common","pct":36.9},{"name":"Uncommon","pct":34.87,"min":1500},{"name":"Rare","pct":19.65,"min":2600},{"name":"Epic","pct":6.84,"min":6000},{"name":"Legendary","pct":1.64,"min":12600},{"name":"Mythic","pct":0.1}]'::jsonb,
  35000,false,CURRENT_TIMESTAMP
) ON CONFLICT ("id") DO NOTHING;

-- English-only pack: 350 Cardbits, one English card. Own pool: English chases only.
INSERT INTO "SitePack" (
  "id","title","priceBits","cardsPerPack","active","staffTest","sortOrder","kind",
  "evBandPct","minTopPer100","languages","eras","conditions",
  "minValueBits","maxValueBits","typeCaps","tierMix","topTierMin","autoDrafts","updatedAt"
) VALUES (
  'sapphire','Sapphire Pack',350,1,false,true,10,'pack',
  3,NULL,'["English"]'::jsonb,'["Modern","Vintage"]'::jsonb,NULL,
  1000,30000,NULL,
  '[{"name":"Common","pct":40},{"name":"Uncommon","pct":33,"min":150},{"name":"Rare","pct":21,"min":350},{"name":"Epic","pct":4,"min":1000},{"name":"Legendary","pct":1.8,"min":2500},{"name":"Mythic","pct":0.2}]'::jsonb,
  8000,false,CURRENT_TIMESTAMP
) ON CONFLICT ("id") DO NOTHING;
