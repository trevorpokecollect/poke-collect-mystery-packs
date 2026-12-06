-- Repeat-buyer-only promo codes (Trevor Dec 6 2026): COMEBACK10 must not stack with the First Top-Up Bonus.
ALTER TABLE "SitePromoCode" ADD COLUMN "repeatOnly" BOOLEAN NOT NULL DEFAULT false;
UPDATE "SitePromoCode" SET "repeatOnly" = true WHERE "code" = 'COMEBACK10';
