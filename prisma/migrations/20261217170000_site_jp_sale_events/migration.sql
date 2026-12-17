-- Japanese Pack Sale (Trevor, Dec 17 2026, picked "JP special only"): 5% off the Japanese Pack (ember, 1,000 -> 950) and
-- Double XP on the Japanese Pack only, Thu Dec 17 6 PM CT to Fri Dec 18 12 AM CT. Same rules as earlier pack sales: cards
-- from a pack bought at the sale price sell back at the normal offer (no Ultimate +3%, no Sell Back Bonus).
-- Two small rows, fixed ids, safe to run twice. Staff can end either early with {op:"event-end", id}.
INSERT INTO "SiteEvent" ("id", "kind", "title", "multiplier", "packId", "startsAt", "endsAt", "createdBy")
VALUES
  ('evt_jp_sale_20261217', 'pack_sale', 'Japanese Pack Sale', 5, 'ember', '2026-12-18 00:00:00', '2026-12-18 06:00:00', 'trevor (thread: Plan tonight''s marketing and Japanese packs)'),
  ('evt_jp_2xp_20261217', 'double_xp', 'Japanese Pack Double XP', 2, 'ember', '2026-12-18 00:00:00', '2026-12-18 06:00:00', 'trevor (thread: Plan tonight''s marketing and Japanese packs)')
ON CONFLICT ("id") DO NOTHING;
