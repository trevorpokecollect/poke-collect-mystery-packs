-- Monday Madness (Trevor, Dec 28 2026: "is there anything else we can add to the Monday madness box ... other sealed products
-- etc?", then "we can set it up for next week"): the box also takes tins, blisters, bundles, collections and Elite Trainer
-- Boxes. "product" never lets a booster box, display, case or lot in (kindOk, app/site/core/restock.server.ts). An older
-- version of the site skips the word and keeps taking booster packs only.
UPDATE "SitePack" SET "itemKinds" = '["card","slab","booster","product"]'::jsonb WHERE "id" = 'madness-box';
