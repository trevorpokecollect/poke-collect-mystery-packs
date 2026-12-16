-- Gold Pack Sale (Trevor, Dec 16 2026: "Tonight we can do 5% off gold and double XP on gold, and 2x sparks for all
-- purchases, missions, pokedex etc"): 5% off Gold (3,500 -> 3,325) and Double XP on Gold only, Wed Dec 16 6 PM CT to
-- Thu Dec 17 12 AM CT. Same rules as earlier pack sales: cards from a pack bought at the sale price sell back at the
-- normal offer (no Ultimate +3%, no Sell Back Bonus). The 2x Sparks is the 12 Days "Day 3: Double Sparks" row already
-- live all of Dec 16 CT; from this release it also doubles Missions, Pokédex, Daily/Weekly, Community Goal and share Sparks.
-- Two small rows, fixed ids, safe to run twice. Staff can end either early with {op:"event-end", id}.
INSERT INTO "SiteEvent" ("id", "kind", "title", "multiplier", "packId", "startsAt", "endsAt", "createdBy")
VALUES
  ('evt_gold_sale_20261216', 'pack_sale', 'Gold Pack Sale', 5, 'gold', '2026-12-17 00:00:00', '2026-12-17 06:00:00', 'trevor (thread: Run tonight''s Gold sale and 2x Sparks)'),
  ('evt_gold_2xp_20261216', 'double_xp', 'Gold Pack Double XP', 2, 'gold', '2026-12-17 00:00:00', '2026-12-17 06:00:00', 'trevor (thread: Run tonight''s Gold sale and 2x Sparks)')
ON CONFLICT ("id") DO NOTHING;
