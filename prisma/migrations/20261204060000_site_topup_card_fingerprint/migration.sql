-- Dec 4 2026: Stripe card fingerprint on site top-ups (referral abuse check: same card on inviter and friend). Additive only.
ALTER TABLE "SiteTopup" ADD COLUMN IF NOT EXISTS "cardFingerprint" TEXT;
CREATE INDEX IF NOT EXISTS "SiteTopup_cardFingerprint_idx" ON "SiteTopup"("cardFingerprint");
