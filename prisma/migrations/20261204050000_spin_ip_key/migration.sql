-- Dec 3 2026 (Trevor): Daily Spins limited to a few accounts per internet connection per day. Additive only.
ALTER TABLE "CardbitSpin" ADD COLUMN IF NOT EXISTS "ipKey" TEXT;
CREATE INDEX IF NOT EXISTS "CardbitSpin_shop_day_ipKey_idx" ON "CardbitSpin"("shop", "day", "ipKey");
