-- Madness Box (Trevor, Dec 27 2026: "one pack that shares every card, slab, and booster pack on the website and draws 5
-- cards at a time", "only shows up on Monday", "We should probably make it a box"). 3,500 Cardbits, five different items:
-- singles, graded slabs and single booster packs, each worth at least 100 Cardbits, at most 3 of them Japanese, and a box
-- adds up to at least 1,225 Cardbits ("no less than a 35% floor": draw rule 4). Its list borrows from the packs on
-- sale (app/site/store/pick-mix.ts); only slabs wait in its own pool.
-- Starts off sale. core/madness.server.ts switches it on and off every Monday once SITE_MADNESS is set, and while that
-- says "staff" (or just before it opens) staff accounts see it. No Target EV and no Auto-Fill: the list keeps its value range.
ALTER TABLE "SitePack" ADD COLUMN "minBoxBits" INTEGER;
ALTER TABLE "SiteOpeningFair" ADD COLUMN "drawFloor" JSONB;

INSERT INTO "SitePack" (
  "id","title","priceBits","cardsPerPack","active","staffTest","sortOrder","kind","style","itemKinds",
  "evBandPct","minTopPer100","languages","eras","conditions","minValueBits","maxValueBits","typeCaps",
  "tierRules","tierMix","topTierMin","maxJapanese","minBoxBits","autoDrafts","updatedAt"
) VALUES (
  'madness-box','Madness Box',3500,5,false,false,9,'pack','box','["card","slab","booster"]'::jsonb,
  3,1,'["English","Japanese"]'::jsonb,'["Modern","Vintage"]'::jsonb,NULL,NULL,NULL,NULL,
  '[{"name":"Common","min":0},{"name":"Uncommon","min":455},{"name":"Rare","min":700},{"name":"Epic","min":1050},{"name":"Legendary","min":1750},{"name":"Mythic","min":7000}]'::jsonb,
  NULL,NULL,3,1225,false,CURRENT_TIMESTAMP
) ON CONFLICT ("id") DO NOTHING;
