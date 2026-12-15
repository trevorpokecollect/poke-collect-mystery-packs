-- Top-Up Bonus event (Trevor, Dec 15 2026): the part of SiteTopup.bonusBits that came from a topup_bonus SiteEvent.
ALTER TABLE "SiteTopup" ADD COLUMN "eventBits" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "SiteTopup" ADD COLUMN "eventId" TEXT;

-- Tonight: +10% Bonus Cardbits on every top-up, no cap, 6 PM to midnight CT (00:00Z-06:00Z Dec 16).
-- End early with site-admin event-end evt_topup_bonus_20261215.
INSERT INTO "SiteEvent" ("id", "kind", "title", "multiplier", "capBits", "packId", "series", "startsAt", "endsAt", "createdBy", "createdAt")
VALUES ('evt_topup_bonus_20261215', 'topup_bonus', '+10% Bonus Cardbits on Every Top-Up', 10, NULL, NULL, NULL, '2026-12-16 00:00:00', '2026-12-16 06:00:00', 'migration', NOW())
ON CONFLICT ("id") DO NOTHING;
