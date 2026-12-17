-- Double Giveaway Entries weekend (Trevor, Dec 17 2026: "For this weekend, let's run a promotion on bonus giveaway entries
-- on cardbits since we have better giveaways"; picked "2x, Fri 12 AM to Sun 8 PM"). Fri Dec 18 12:00 AM CT (06:00Z) to
-- Sun Dec 20 8:00 PM CT (Dec 21 02:00Z): Cardbits top-ups credited in the window earn 2x Daily Giveaway entries, and a
-- Mail-In postcard logged in the Dec 18, 19 or 20 Entry Period earns 2x (Official Rules B3 Bonus Entry Events).
-- One row, fixed id, safe to run twice. Staff can end it early with {op:"event-end", id}.
INSERT INTO "SiteEvent" ("id", "kind", "title", "multiplier", "startsAt", "endsAt", "createdBy")
VALUES ('evt_giveaway_2x_20261218', 'giveaway_entries', 'Double Giveaway Entries', 2, '2026-12-18 06:00:00', '2026-12-21 02:00:00', 'trevor (thread: Run weekend bonus giveaway entries promo)')
ON CONFLICT ("id") DO NOTHING;
