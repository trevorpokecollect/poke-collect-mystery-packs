-- Collector Pack + Bit Pack (Trevor, Dec 3 2026 11:13 PM CT), built from the Card Shop singles no pack could take.
-- Collector Pack: one English or Japanese card for 1,500 Cardbits, any condition. Worst pull at least 40% of the
-- price (Pool Rules minimum 600 Cardbits = $6), maximum $600. Fills the gap between Mystery (1,000) and Gold (3,500).
-- Bit Pack: one English or Japanese card for 250 Cardbits, any condition. Minimum $1 (40% of the price), maximum $30.
-- Tier mix 72/16/7/3/2 (not the 50/25/15/8/2 pyramid) because the Card Shop has almost no $1.25-$5 cards today;
-- staff can switch it to the pyramid in Pool Rules once those are listed.
-- Both start inactive with no Target EV, so Auto-Fill and Auto-Pick leave them alone until staff set the Target EV,
-- fill the pool and turn them on.
INSERT INTO "SitePack" (
  "id","title","priceBits","cardsPerPack","active","sortOrder","kind",
  "evBandPct","minTopPer100","languages","eras","conditions",
  "minValueBits","maxValueBits","typeCaps","tierMix","topTierMin","autoDrafts","updatedAt"
) VALUES (
  'collector','Collector Pack',1500,1,false,6,'pack',
  3,1,'["English","Japanese"]'::jsonb,'["Modern","Vintage"]'::jsonb,NULL,
  600,60000,NULL,
  '[{"name":"Common","pct":48},{"name":"Uncommon","pct":25,"min":1100},{"name":"Rare","pct":15,"min":1400},{"name":"Epic","pct":8,"min":1700},{"name":"Legendary","pct":4}]'::jsonb,
  4500,false,CURRENT_TIMESTAMP
), (
  'bit','Bit Pack',250,1,false,7,'pack',
  3,1,'["English","Japanese"]'::jsonb,'["Modern","Vintage"]'::jsonb,NULL,
  100,3000,NULL,
  '[{"name":"Common","pct":72},{"name":"Uncommon","pct":16,"min":500},{"name":"Rare","pct":7,"min":600},{"name":"Epic","pct":3,"min":750},{"name":"Legendary","pct":2}]'::jsonb,
  1500,false,CURRENT_TIMESTAMP
) ON CONFLICT ("id") DO NOTHING;
