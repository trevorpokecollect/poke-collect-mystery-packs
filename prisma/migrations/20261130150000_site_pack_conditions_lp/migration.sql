-- Trevor, Nov 30 2026: Lightly Played joins Near Mint in Mystery, Booster and Japanese (cobalt, prism, ember).
-- Only packs still on the Nov 29 "Near Mint only" setting change; a pack staff already set differently is left alone.
UPDATE "SitePack" SET "conditions" = '["Near Mint", "Lightly Played"]'::jsonb
WHERE "id" IN ('cobalt', 'prism', 'ember') AND "conditions" = '["Near Mint"]'::jsonb;
