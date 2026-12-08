-- Slab Pack (Trevor, Dec 8 2026): Cardbit's first slabs-only pack. One graded slab per pack (itemKinds ["slab"]),
-- sold and opened like the regular packs (style 'pack': wrapper art and the normal opening); the reveal spins the
-- slab in 3D (its 360° turntable video when one is rendered, otherwise a live spin from its front and back photos).
-- 3,500 Cardbits ($35, Trevor Dec 8 2026). Worst slab at least 40% of the price (1,400 Cardbits = $14). Starts inactive with no Target
-- EV, so Auto-Fill and Auto-Pick leave it alone until staff list slabs, set the Target EV, fill the pool and turn it on.
INSERT INTO "SitePack" (
  "id","title","priceBits","cardsPerPack","active","sortOrder","kind","style","itemKinds",
  "evBandPct","minTopPer100","languages","eras","conditions",
  "minValueBits","maxValueBits","typeCaps","tierMix","topTierMin","autoDrafts","updatedAt"
) VALUES (
  'slab','Slab Pack',3500,1,false,9,'pack','pack','["slab"]'::jsonb,
  3,1,'["English","Japanese"]'::jsonb,'["Modern","Vintage"]'::jsonb,NULL,
  1400,500000,NULL,
  '[{"name":"Common","pct":50},{"name":"Uncommon","pct":25,"min":3200},{"name":"Rare","pct":15,"min":4200},{"name":"Epic","pct":8,"min":6300},{"name":"Legendary","pct":2}]'::jsonb,
  10500,false,CURRENT_TIMESTAMP
) ON CONFLICT ("id") DO NOTHING;
