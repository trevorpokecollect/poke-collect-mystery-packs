-- Collector Pack Sale (Trevor, Dec 14 2026: "let's do a sale on collector pack"): 5% off Collector and Double XP on
-- Collector only, Mon Dec 14 6 PM CT to Tue Dec 15 6 AM CT. Same rules as the Dec 13 box sale: cards from a pack bought at
-- the sale price sell back at the normal offer (no Ultimate +3%, no Sell Back Bonus).
-- Two small rows, fixed ids, safe to run twice. Staff can end either early with {op:"event-end", id}.
INSERT INTO "SiteEvent" ("id", "kind", "title", "multiplier", "packId", "startsAt", "endsAt", "createdBy")
VALUES
  ('evt_collector_sale_20261214', 'pack_sale', 'Collector Pack Sale', 5, 'collector', '2026-12-15 00:00:00', '2026-12-15 12:00:00', 'trevor (thread: Gold chase and Collector sale)'),
  ('evt_collector_2xp_20261214', 'double_xp', 'Collector Pack Double XP', 2, 'collector', '2026-12-15 00:00:00', '2026-12-15 12:00:00', 'trevor (thread: Gold chase and Collector sale)')
ON CONFLICT ("id") DO NOTHING;
