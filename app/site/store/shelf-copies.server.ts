/**
 * Every copy the shop shows (pack pools + Card Shop singles), without re-reading the ones that didn't change
 * (Dec 21 2026, Trevor: "look into the slow pack openings and buying"). Each buy, open and Sell Back rebuilds the shop
 * catalog before it answers, and most of that time was the same ~11,000 full rows coming out of the database again when
 * only a few had moved.
 *
 * Each read asks the database for the id and row version of every shelf copy, then loads only the rows whose version is
 * new. The version is Postgres's own xmin (it changes on every write to the row, raw SQL included) plus updatedAt, so a
 * kept row is always exactly what a full read would return. Display only, like the catalog: paid actions read and lock
 * their own rows. SITE_CACHE=off (and Vitest unless SITE_CACHE=on) goes back to reading every row.
 * The returned rows are shared between reads: never mutate them.
 */
import type { PrismaClient, SiteCopy } from "@prisma/client";
import { cacheOn } from "../core/memo.server";

type Kept = { v: string; row: SiteCopy };
let kept = new Map<string, Kept>();
/** More changed rows than this (a new process, a big restock): load the shelves whole instead of by id. */
const BY_ID_MAX = 2_000;

const onPoolShelf = (c: SiteCopy) => c.status === "POOLED" && c.packId != null;
// Copies staged for a pack restock are spoken for: hidden from the market until the restock publishes or unstages them.
// Slabs and sealed are sold only through mystery products, never as Card Shop singles (Trevor, Dec 8 2026).
const onSaleShelf = (c: SiteCopy) => c.status === "FOR_SALE" && c.restockId == null && c.kind === "card";

const readWhole = (db: PrismaClient) =>
  Promise.all([
    db.siteCopy.findMany({ where: { status: "POOLED", packId: { not: null } } }),
    db.siteCopy.findMany({ where: { status: "FOR_SALE", restockId: null, kind: "card" }, orderBy: { createdAt: "asc" } }),
  ]);

export async function shelfCopies(db: PrismaClient): Promise<{ pooled: SiteCopy[]; forSale: SiteCopy[] }> {
  if (!cacheOn()) {
    const [pooled, forSale] = await readWhole(db);
    return { pooled, forSale };
  }
  // Versions first, rows second: a row written in between is kept under its older version, so the next read loads it again.
  const versions = await db.$queryRaw<{ id: string; v: string }[]>`
    SELECT "id", xmin::text || ':' || extract(epoch FROM "updatedAt")::text AS v FROM "SiteCopy"
    WHERE ("status" = 'POOLED' AND "packId" IS NOT NULL) OR ("status" = 'FOR_SALE' AND "restockId" IS NULL AND "kind" = 'card')
    ORDER BY "createdAt" ASC`;
  const before = kept;
  const changed = versions.filter((x) => before.get(x.id)?.v !== x.v).map((x) => x.id);
  const rows = !changed.length ? [] : changed.length > BY_ID_MAX ? (await readWhole(db)).flat() : await db.siteCopy.findMany({ where: { id: { in: changed } } });
  const loaded = new Map(rows.map((r) => [r.id, r]));
  const next = new Map<string, Kept>();
  const pooled: SiteCopy[] = [], forSale: SiteCopy[] = [];
  for (const { id, v } of versions) {
    const old = before.get(id);
    const row = old?.v === v ? old.row : loaded.get(id);
    if (!row) continue; // left the shelves between the two reads
    next.set(id, { v, row });
    if (onPoolShelf(row)) pooled.push(row);
    else if (onSaleShelf(row)) forSale.push(row);
  }
  kept = next;
  return { pooled, forSale };
}

/** Test helper. */
export function resetShelfCopies() {
  kept = new Map();
}
