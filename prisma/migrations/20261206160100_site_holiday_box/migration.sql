-- Holiday Mystery Box (Trevor, Dec 6 2026): Cardbit's first box. One item per box for 5,000 Cardbits, and the item can
-- be a graded slab, a sealed product or a single card (itemKinds). style 'box' shows the gift-box art and opening.
-- Holiday Edition, stops selling and taking restocks at the end of Dec 25 Central (Dec 26 06:00 UTC).
-- Worst pull at least 40% of the price (2,000 Cardbits = $20). Starts inactive with no Target EV, so Auto-Fill and
-- Auto-Pick leave it alone until staff set the Target EV (98), fill the box pool and turn it on.
INSERT INTO "SitePack" (
  "id","title","priceBits","cardsPerPack","active","sortOrder","kind","style","itemKinds",
  "evBandPct","minTopPer100","languages","eras","conditions",
  "minValueBits","maxValueBits","typeCaps","tierMix","topTierMin","autoDrafts",
  "limitedUntil","limitedLabel","limitedEnds","updatedAt"
) VALUES (
  'holiday-box','Holiday Mystery Box',5000,1,false,8,'pack','box','["slab","sealed","card"]'::jsonb,
  3,1,'["English","Japanese"]'::jsonb,'["Modern","Vintage"]'::jsonb,NULL,
  2000,500000,NULL,
  '[{"name":"Common","pct":50},{"name":"Uncommon","pct":25,"min":4500},{"name":"Rare","pct":15,"min":6000},{"name":"Epic","pct":8,"min":9000},{"name":"Legendary","pct":2}]'::jsonb,
  15000,false,
  TIMESTAMP '2026-12-26 06:00:00','Holiday Edition',true,CURRENT_TIMESTAMP
) ON CONFLICT ("id") DO NOTHING;
