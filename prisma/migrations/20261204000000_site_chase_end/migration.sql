-- Chase Pack runs 7 days from the site opening (Trevor, Dec 3 2026: "only have it open for 7 days"; site opens Fri Dec 4
-- 2026 5 PM CT), so it stops selling and restocking Fri Dec 11 2026 5 PM CT (23:00 UTC). Only fills an unset end date.
UPDATE "SitePack"
SET "limitedUntil" = TIMESTAMP '2026-12-11 23:00:00', "limitedLabel" = COALESCE("limitedLabel", 'Limited'), "updatedAt" = CURRENT_TIMESTAMP
WHERE "id" = 'chase' AND "limitedUntil" IS NULL;
