-- Alabama sales tax on Cardbits top-ups (Trevor, Dec 4 2026). Tax is kept apart from the top-up price (cents) and from
-- Cardbits: cents stays the pre-tax price, taxCents is what the buyer paid on top, taxRefundedCents what refunds gave back.
ALTER TABLE "SiteTopup" ADD COLUMN "taxCents" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "SiteTopup" ADD COLUMN "taxState" TEXT;
ALTER TABLE "SiteTopup" ADD COLUMN "taxRefundedCents" INTEGER NOT NULL DEFAULT 0;
