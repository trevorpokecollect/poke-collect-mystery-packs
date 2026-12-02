-- Targeted shipping hold: new-money hold + staff OK for big shipments from newer accounts (additive).
ALTER TABLE "SiteShipment" ADD COLUMN "holdUntil" TIMESTAMP(3);
ALTER TABLE "SiteShipment" ADD COLUMN "approvalNeeded" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SiteShipment" ADD COLUMN "holdReason" TEXT;
ALTER TABLE "SiteShipment" ADD COLUMN "approvedAt" TIMESTAMP(3);
ALTER TABLE "SiteShipment" ADD COLUMN "approvedBy" TEXT;
