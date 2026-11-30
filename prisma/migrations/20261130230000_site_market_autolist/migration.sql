-- Market + pools (Trevor, Nov 30 2026): like Poke-Collect, every card that isn't in a pack pool is listed in the
-- market, and pools pull from Active listings as well as Drafts. One-time step: list the existing Drafts.
-- Left in Draft (staff holds): demo stock, cards staff moved to Drafts, cards taken out of a pool to fix, and
-- reversed single purchases waiting for a staff check, and sell-backs (the next hourly auto restock pools them or
-- lists them). Staged cards are listed too but stay hidden from the market
-- until their restock publishes (they join the pool) or they're unstaged (they stay on the market).
-- A copy staged for a restock may now be an Active listing (it's hidden from the market and can't be bought meanwhile).
ALTER TABLE "SiteCopy" DROP CONSTRAINT "SiteCopy_restock_status_check";
ALTER TABLE "SiteCopy" ADD CONSTRAINT "SiteCopy_restock_status_check" CHECK ("restockId" IS NULL OR "status" IN ('DRAFT','FOR_SALE','POOLED'));

WITH latest AS (
  SELECT DISTINCT ON ("copyId") "copyId", reason
  FROM "SiteCopyEvent"
  ORDER BY "copyId", "createdAt" DESC, id DESC
),
moved AS (
  UPDATE "SiteCopy" c
  SET status = 'FOR_SALE', "updatedAt" = now()
  WHERE c.status = 'DRAFT'
    AND c."ownerId" IS NULL
    AND c."orderId" IS NULL
    AND NOT c.demo
    AND NOT c."autoRestock" -- sell-backs wait for the hourly auto restock, which lists whatever it doesn't pool
    AND NOT EXISTS (
      SELECT 1 FROM latest l
      WHERE l."copyId" = c.id
        AND (l.reason LIKE 'moved to drafts%' OR l.reason LIKE 'correction v%: take out%' OR l.reason LIKE 'single % reversed:%')
    )
  RETURNING c.id
)
INSERT INTO "SiteCopyEvent" (id, "copyId", "fromStatus", "toStatus", actor, reason, "createdAt")
SELECT 'mkt' || md5(moved.id || clock_timestamp()::text), moved.id, 'DRAFT', 'FOR_SALE', 'market-autolist', 'listed: cards not in a pool are listed in the market', now()
FROM moved;
