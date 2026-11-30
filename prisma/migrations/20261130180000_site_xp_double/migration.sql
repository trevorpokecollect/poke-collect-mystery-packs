-- Nov 30 2026 (Trevor): cardbit.com XP per paid pack halved (2 -> 1 per 100 Cardbits) and the XP needed for every
-- level doubled (xpForLevel = 2 x (n^3 + 9n^2 + 10n)). So that no one loses a level, each standalone-site account's
-- existing XP is doubled once, by adding one "carryover" XP event equal to its current total. Only shop
-- 'cardbit-site' rows are touched. Existing events and Sparks are left as they are. Re-running adds nothing
-- (unique shop + eventKey).

BEGIN;
LOCK TABLE "CardbitXpEvent", "CardbitProfile" IN SHARE ROW EXCLUSIVE MODE;

WITH added AS (
  INSERT INTO "CardbitXpEvent" (id, shop, "customerId", "eventKey", kind, xp, source, "createdAt")
  SELECT 'xpd' || md5(p."customerId" || ':2026-11-30'), p.shop, p."customerId",
         'carryover:2026-11-30:' || p."customerId", 'carryover', p.xp, 'level-curve-2026-11-30', NOW()
  FROM "CardbitProfile" p
  WHERE p.shop = 'cardbit-site' AND p.xp > 0
  ON CONFLICT (shop, "eventKey") DO NOTHING
  RETURNING shop, "customerId", xp
)
UPDATE "CardbitProfile" p
SET xp = p.xp + added.xp, "updatedAt" = NOW()
FROM added
WHERE p.shop = added.shop AND p."customerId" = added."customerId";

COMMIT;
