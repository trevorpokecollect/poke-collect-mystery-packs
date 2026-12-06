-- Free Welcome Pack: one per browser instead of one per internet connection (Trevor, Dec 6 2026).
ALTER TABLE "SiteOpening" ADD COLUMN "welcomeBrowser" TEXT;
CREATE INDEX "SiteOpening_welcomeBrowser_idx" ON "SiteOpening"("welcomeBrowser");
