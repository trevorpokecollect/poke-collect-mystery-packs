-- Grail Pack (Trevor, Dec 10 2026 3:17 PM CT): replaces the limited Chase Pack when it ends Fri Dec 11 2026 5 PM CT.
-- One high-value English or Japanese card for 6,500 Cardbits, any condition, sold until the end of Dec 25 2026 CT
-- (Dec 26 06:00 UTC). Worst pull at least 40% of the price (Pool Rules minimum 2,600 Cardbits = $26); maximum 15x the
-- price (97,500). Tier floors follow the Dec 6 curve (Uncommon 75% / Rare 105% / Epic 170% / Legendary 360% of the
-- price); shares start from the Chase Pool's live mix. Staff move the Chase cards + the new grails in at launch.
-- Starts inactive with no Target EV and Auto-Fill off, so nothing fills it until staff set it up and turn it on.
INSERT INTO "SitePack" (
  "id","title","priceBits","cardsPerPack","active","sortOrder","kind",
  "evBandPct","minTopPer100","languages","eras","conditions",
  "minValueBits","maxValueBits","typeCaps","tierMix","topTierMin","autoDrafts",
  "limitedUntil","limitedLabel","limitedEnds","updatedAt"
) VALUES (
  'grail','Grail Pack',6500,1,false,0,'pack',
  3,1,'["English","Japanese"]'::jsonb,'["Modern","Vintage"]'::jsonb,NULL,
  2600,97500,NULL,
  '[{"name":"Common","pct":56},{"name":"Uncommon","pct":20,"min":4875},{"name":"Rare","pct":16.2,"min":6825},{"name":"Epic","pct":4.8,"min":11050},{"name":"Legendary","pct":3}]'::jsonb,
  23400,false,
  TIMESTAMP '2026-12-26 06:00:00','Limited',true,CURRENT_TIMESTAMP
) ON CONFLICT ("id") DO NOTHING;

-- Same pack tag chips as the Chase Pack it replaces.
UPDATE "SitePack" g SET "packTags" = c."packTags"
FROM "SitePack" c
WHERE g."id" = 'grail' AND c."id" = 'chase' AND g."packTags" IS NULL;
