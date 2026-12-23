-- Trevor, Dec 23 2026: shipped cards kept their storage pocket forever, so rows stayed "full" at 600 after cards left.
-- markShipped now frees the pocket; this frees the ones shipped before that. Only cards already SHIPPED are touched.
-- Where each card used to sit stays in "SiteShipmentItem" (slot, pocket).
UPDATE "SiteCopy" SET "slot" = NULL, "pocket" = NULL WHERE "status" = 'SHIPPED' AND "slot" IS NOT NULL;
