-- Language cap (Trevor, Dec 9 2026): at most N Japanese items per pack; draw rule 3 records the cap per opening.
ALTER TABLE "SitePack" ADD COLUMN "maxJapanese" INTEGER;
ALTER TABLE "SiteOpeningFair" ADD COLUMN "drawCap" JSONB;
UPDATE "SitePack" SET "maxJapanese" = 3 WHERE "id" = 'booster-box';
