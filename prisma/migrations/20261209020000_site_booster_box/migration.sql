-- Booster Mystery Box (Trevor, Dec 8 2026): Cardbit's first sealed product. Each box holds FIVE different real
-- sealed booster packs, drawn like the 5-card Booster pack (no two of the same product in one box). itemKinds
-- "booster" = sealed product whose sealed type is a single booster pack (never booster boxes, bundles or ETBs).
-- style 'box' shows the box art and the box opening. 4,000 Cardbits ($40). Cheapest booster at least 250 Cardbits ($2.50; Trevor Dec 8: Japanese packs price at cost x 1.3).
-- Starts inactive with no Target EV, so Auto-Fill and Auto-Pick leave it alone until staff list booster packs,
-- set the Target EV, fill the pool and turn it on.
INSERT INTO "SitePack" (
  "id","title","priceBits","cardsPerPack","active","sortOrder","kind","style","itemKinds",
  "evBandPct","minTopPer100","languages","eras","conditions",
  "minValueBits","maxValueBits","typeCaps","tierMix","topTierMin","autoDrafts","updatedAt"
) VALUES (
  'booster-box','Booster Mystery Box',4000,5,false,10,'pack','box','["booster"]'::jsonb,
  3,1,'["English","Japanese"]'::jsonb,'["Modern","Vintage"]'::jsonb,NULL,
  250,200000,NULL,
  '[{"name":"Common","pct":50},{"name":"Uncommon","pct":25,"min":600},{"name":"Rare","pct":15,"min":900},{"name":"Epic","pct":8,"min":1500},{"name":"Legendary","pct":2}]'::jsonb,
  3000,false,CURRENT_TIMESTAMP
) ON CONFLICT ("id") DO NOTHING;
-- Staff Test (Trevor Dec 8 2026 "we'll need to test this in staff mode"): test accounts can see and open it while inactive.
UPDATE "SitePack" SET "staffTest" = true WHERE "id" = 'booster-box' AND "active" = false;
