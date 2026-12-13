-- Booster Mystery Box Pack Sale (Trevor, Dec 13 2026: "Let's do 5% off and double XP for the same 12 hour duration as the
-- Umbreon event"): 5% off the box and Double XP on the box only, Sun Dec 13 6 PM CT to Mon Dec 14 6 AM CT.
-- Two small rows, fixed ids, safe to run twice. Staff can end either early with {op:"event-end", id}.
INSERT INTO "SiteEvent" ("id", "kind", "title", "multiplier", "packId", "startsAt", "endsAt", "createdBy")
VALUES
  ('evt_box_sale_20261213', 'pack_sale', 'Booster Mystery Box Sale', 5, 'booster-box', '2026-12-14 00:00:00', '2026-12-14 12:00:00', 'trevor (thread: Booster Mystery Box sale)'),
  ('evt_box_2xp_20261213', 'double_xp', 'Booster Mystery Box Double XP', 2, 'booster-box', '2026-12-14 00:00:00', '2026-12-14 12:00:00', 'trevor (thread: Booster Mystery Box sale)')
ON CONFLICT ("id") DO NOTHING;
