-- Shared pool (Trevor, Dec 13 2026): a pack can draw from another pack's pool instead of holding its own.
ALTER TABLE "SitePack" ADD COLUMN "poolOf" TEXT;

-- Single sealed pack (Trevor, Dec 13 2026: "a single booster pack mystery product that uses the same pool as the
-- mystery box ... 750 cardbits for one pack"). One real sealed booster pack drawn from the Booster Mystery Box pool.
-- Starts switched off and visible to test accounts only (staffTest) until Trevor turns it on.
INSERT INTO "SitePack" (
  "id","title","priceBits","cardsPerPack","active","staffTest","sortOrder","kind","style","itemKinds",
  "evBandPct","languages","eras","poolOf","autoDrafts","updatedAt"
) VALUES (
  'sealed-pack','Sealed Pack Mystery',750,1,false,true,11,'pack','pack','["booster"]'::jsonb,
  5,NULL,NULL,'booster-box',false,CURRENT_TIMESTAMP
) ON CONFLICT ("id") DO NOTHING;
