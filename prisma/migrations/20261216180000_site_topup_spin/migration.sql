-- Free Pack Spin on a $20+ top-up (Trevor, Dec 16 2026: "how expensive would it be to do a free pack spin on your first
-- $20 top up for the night?", then picked "Yes, $5 average spin"). SiteEvent kind topup_spin: multiplier = smallest
-- top-up in dollars, capBits = the spin's average card value in Cardbits. One spin per account per event.
-- SiteOpening.promo marks a free opening that is NOT a Welcome Pack ("topup-spin:<event id>"), so the Welcome Pack
-- rules (one per person, 7-day auto Sell Back) never count or touch it. Additive: a nullable column + one event row.
ALTER TABLE "SiteOpening" ADD COLUMN IF NOT EXISTS "promo" TEXT;
CREATE INDEX IF NOT EXISTS "SiteOpening_promo_idx" ON "SiteOpening"("promo");
INSERT INTO "SiteEvent" ("id", "kind", "title", "multiplier", "capBits", "startsAt", "endsAt", "createdBy")
VALUES ('evt_topup_spin_20261216', 'topup_spin', 'Free Pack Spin', 20, 500, '2026-12-17 00:00:00', '2026-12-17 06:00:00', 'trevor (thread: Run tonight''s Gold sale and 2x Sparks)')
ON CONFLICT ("id") DO NOTHING;
