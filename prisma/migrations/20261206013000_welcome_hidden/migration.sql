-- Free Welcome Pack banner dismissed (Trevor, Dec 5 2026): no banner and no auto-opening spin on any device.
ALTER TABLE "SiteCustomer" ADD COLUMN "welcomeHiddenAt" TIMESTAMP(3);
