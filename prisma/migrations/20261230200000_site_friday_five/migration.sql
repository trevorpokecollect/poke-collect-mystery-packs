-- Friday Five (Trevor, Dec 30 2026: "a pack that worked like madness where it draws from every pack and is 2500 cardbits
-- instead, with a 1100 floor", "maybe we make it friday exclusive and call it the Friday Five or something"). 2,500 Cardbits,
-- five different singles, at most 3 of them Japanese, and a pack adds up to at least 1,100 Cardbits (draw rule 4). Its list
-- borrows from the packs on sale (app/site/store/pick-mix.ts); it has no cards of its own.
-- Starts off sale. core/friday.server.ts switches it on and off every Friday once SITE_FRIDAY is set, and while that says
-- "staff" (or just before it opens) staff accounts see it. No Target EV and no Auto-Fill: the list keeps its value range.
INSERT INTO "SitePack" (
  "id","title","priceBits","cardsPerPack","active","staffTest","sortOrder","kind","style","itemKinds",
  "evBandPct","minTopPer100","languages","eras","conditions","minValueBits","maxValueBits","typeCaps",
  "tierRules","tierMix","topTierMin","maxJapanese","minBoxBits","autoDrafts","updatedAt"
) VALUES (
  'friday-five','Friday Five',2500,5,false,false,9,'pack','pack','["card"]'::jsonb,
  3,1,'["English","Japanese"]'::jsonb,'["Modern","Vintage"]'::jsonb,NULL,NULL,NULL,NULL,
  '[{"name":"Common","min":0},{"name":"Uncommon","min":300},{"name":"Rare","min":450},{"name":"Epic","min":750},{"name":"Legendary","min":1250},{"name":"Mythic","min":5000}]'::jsonb,
  NULL,NULL,3,1100,false,CURRENT_TIMESTAMP
) ON CONFLICT ("id") DO NOTHING;
