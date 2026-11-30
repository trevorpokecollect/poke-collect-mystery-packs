-- Allowed conditions per pool (Trevor, Nov 29 2026): only Gold and Wildcard take cards below Near Mint.
-- null = any condition. Prize pools (Daily Spins, Spark Shop) stay any condition.
ALTER TABLE "SitePack" ADD COLUMN "conditions" JSONB;
UPDATE "SitePack" SET "conditions" = '["Near Mint"]'::jsonb WHERE "id" IN ('cobalt', 'prism', 'ember'); -- Mystery, Booster, Japanese
