-- Limited Chase Pack (Trevor, Dec 3 2026): one high-value English or Japanese card for 9,500 Cardbits, sold for a limited
-- time. Worst pull at least 40% of the price (Pool Rules minimum 3,800 Cardbits = $38), maximum $600.
-- Starts inactive with no Target EV, so Auto-Fill and Auto-Pick leave it alone until staff set the Target EV, fill the
-- pool, set the Limited end date and turn it on.
ALTER TABLE "SitePack" ADD COLUMN "limitedEnds" BOOLEAN NOT NULL DEFAULT false;

INSERT INTO "SitePack" (
  "id","title","priceBits","cardsPerPack","active","sortOrder","kind",
  "evBandPct","minTopPer100","languages","eras","conditions",
  "minValueBits","maxValueBits","typeCaps","tierMix","topTierMin","autoDrafts",
  "limitedLabel","limitedEnds","updatedAt"
) VALUES (
  'chase','Chase Pack',9500,1,false,0,'pack',
  3,1,'["English","Japanese"]'::jsonb,'["Modern","Vintage"]'::jsonb,NULL,
  3800,60000,NULL,
  '[{"name":"Common","pct":50},{"name":"Uncommon","pct":25,"min":6000},{"name":"Rare","pct":15,"min":10000},{"name":"Epic","pct":8,"min":14000},{"name":"Legendary","pct":2}]'::jsonb,
  30000,false,'Limited',true,CURRENT_TIMESTAMP
) ON CONFLICT ("id") DO NOTHING;
