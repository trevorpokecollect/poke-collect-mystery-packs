-- Gift Packs sent to a Cardbit friend (Dec 13 2026): only that friend can open them. Additive.
ALTER TABLE "SitePackGift" ADD COLUMN "recipientId" TEXT;
CREATE INDEX "SitePackGift_recipientId_status_idx" ON "SitePackGift"("recipientId", "status");
