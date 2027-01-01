-- Emerald Pack (Trevor, Jan 1 2027: "We should probably create another pack to fill collector"; he tapped "1,500, every kind of
-- card"). One English or Japanese card for 1,500 Cardbits, any era and condition, sold from a published list on the shared
-- tier ladder (app/site/store/pick-list.ts). Starts off sale with the Staff Test switch on, no Target EV and no Auto-Fill.
-- Goes on sale through core/lineup.ts (Jan 2 2027, midnight CT, taking over the Collector Pack's cards and restocks) only once
-- SITE_LIST_PACKS has emerald:on.
INSERT INTO "SitePack" (
  "id","title","priceBits","cardsPerPack","active","staffTest","sortOrder","kind",
  "evBandPct","minTopPer100","languages","eras","conditions","minValueBits","maxValueBits","typeCaps",
  "tierRules","tierMix","topTierMin","autoDrafts","updatedAt"
) VALUES (
  'emerald','Emerald Pack',1500,1,false,true,6,'pack',
  3,1,'["English","Japanese"]'::jsonb,'["Modern","Vintage"]'::jsonb,NULL,600,30000,'{"Japanese":40}'::jsonb,
  '[{"name":"Common","min":0},{"name":"Uncommon","min":975},{"name":"Rare","min":1500},{"name":"Epic","min":2250},{"name":"Legendary","min":3750},{"name":"Mythic","min":15000}]'::jsonb,
  '[{"name":"Common","pct":40},{"name":"Uncommon","pct":29,"min":975},{"name":"Rare","pct":18,"min":1500},{"name":"Epic","pct":9,"min":2250},{"name":"Legendary","pct":3.7,"min":3750},{"name":"Mythic","pct":0.3}]'::jsonb,
  15000,false,CURRENT_TIMESTAMP
) ON CONFLICT ("id") DO NOTHING;
