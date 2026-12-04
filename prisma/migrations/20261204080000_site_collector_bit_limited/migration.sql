-- Collector and Bit Packs run as Limited packs (Trevor, Dec 4 2026): they stop selling and stop taking restocks at the
-- end time, like the Chase Pack. Only fills an unset end date.
UPDATE "SitePack"
SET "limitedUntil" = TIMESTAMP '2026-12-18 23:00:00', "limitedLabel" = COALESCE("limitedLabel", 'Limited'), "limitedEnds" = true, "updatedAt" = CURRENT_TIMESTAMP
WHERE "id" IN ('collector', 'bit') AND "limitedUntil" IS NULL;
