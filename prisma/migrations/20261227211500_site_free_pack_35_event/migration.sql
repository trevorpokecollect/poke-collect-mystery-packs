-- Free Pack for every $35 topped up (Trevor, Dec 27 2026: "we'll run free pack on $35 top up tomorrow, replace the $25
-- with the $35 button for the promo"; picked "Yes, a free pack for every $35", then "Is the free
-- pack all day? It should be"): all day Mon Dec 28, midnight to midnight CT (06:00Z-06:00Z). "Every" in the title = no limit, one pack per full $35 of each top-up (topup-spin.server.ts).
-- One row, fixed id, safe to run twice. Staff can end it early with {op:"event-end", id}.
INSERT INTO "SiteEvent" ("id", "kind", "title", "multiplier", "capBits", "startsAt", "endsAt", "createdBy")
VALUES ('evt_topup_spin_20261228', 'topup_spin', 'Free Pack for Every $35 Topped Up', 35, 500, '2026-12-28 06:00:00', '2026-12-29 06:00:00', 'trevor (thread: Run Monday''s $35 free pack promo)')
ON CONFLICT ("id") DO NOTHING;
