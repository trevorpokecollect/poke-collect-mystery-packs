-- Madness Box (Trevor, Dec 27 2026: "one pack that shares every card, slab, and booster pack on the website and draws 5
-- cards at a time", "only shows up on Monday", "We should probably make it a box"). 2,500 Cardbits, five different items:
-- singles, graded slabs and single booster packs, each worth at least 100 Cardbits, at most 3 of them Japanese, and a box
-- adds up to at least 1,100 Cardbits ("a minimum $11 value overall": draw rule 4). Its list borrows from the packs on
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
  'madness-box','Madness Box',2500,5,false,false,9,'pack','box','["card","slab","booster"]'::jsonb,
  3,1,'["English","Japanese"]'::jsonb,'["Modern","Vintage"]'::jsonb,NULL,NULL,NULL,NULL,
  '[{"name":"Common","min":0},{"name":"Uncommon","min":325},{"name":"Rare","min":500},{"name":"Epic","min":750},{"name":"Legendary","min":1250},{"name":"Mythic","min":5000}]'::jsonb,
  NULL,NULL,3,1100,false,CURRENT_TIMESTAMP
) ON CONFLICT ("id") DO NOTHING;
