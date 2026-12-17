-- Vintage Pack (Trevor, Dec 17 2026: "WOTC through Black & White era", English and Japanese, any condition; picked
-- "$55 1-card now, 3-card later"). A shared-pool pack like Crown and Sapphire: one card drawn from its own chases plus
-- the WOTC-through-Black & White cards of the Gold, Grail, Collector (retired, keeps lending), Mystery and Japanese pools.
-- Bit, Booster and Wildcard are left out on purpose: their vintage cards are $1-5 fillers.
-- SITE_BLEND_PACKS entry (set only AFTER this code is live; older code ignores "|classic" and would draw every card):
--   vintage=gold,grail,collector*,cobalt,ember|classic
-- Starts switched off for customers and on as a Staff Test pack (Trevor's Dec 17 2026 preview rule).
-- Launch = Card Broker sitePack active:true. Tiers rank the live union (172 cards Dec 17 2026: median ~2,500,
-- 38 cards at 5,500+, 5 at 25,000+, Rocket's Mewtwo 126,000 the only Mythic-range card).
INSERT INTO "SitePack" (
  "id","title","priceBits","cardsPerPack","active","staffTest","sortOrder","kind",
  "evBandPct","minTopPer100","languages","eras","conditions",
  "minValueBits","maxValueBits","typeCaps","tierMix","topTierMin","autoDrafts","updatedAt"
) VALUES (
  'vintage','Vintage Pack',5500,1,false,true,11,'pack',
  3,NULL,'["English","Japanese"]'::jsonb,'["Modern","Vintage"]'::jsonb,NULL,
  5500,130000,NULL,
  '[{"name":"Common","pct":40},{"name":"Uncommon","pct":33,"min":2000},{"name":"Rare","pct":18,"min":5500},{"name":"Epic","pct":6,"min":12000},{"name":"Legendary","pct":2.4,"min":25000},{"name":"Mythic","pct":0.6}]'::jsonb,
  60000,false,CURRENT_TIMESTAMP
) ON CONFLICT ("id") DO NOTHING;
