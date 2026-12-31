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
import { Prisma, type PrismaClient, type SiteCopy } from "@prisma/client";
import { cacheOn } from "../core/memo.server";

type Kept = { v: string; row: SiteCopy };
let kept = new Map<string, Kept>();
/** More changed rows than this (a new process, a big restock): load the shelves whole instead of by id. */
const BY_ID_MAX = 2_000;

const onPoolShelf = (c: SiteCopy) => c.status === "POOLED" && c.packId != null;
// Copies staged for a pack restock are spoken for: hidden from the market until the restock publishes or unstages them.
// Graded slabs staff put on sale show too (Trevor, Dec 31 2026: "You can put excess slabs in the card shop"), once their
// picture is finished. Sealed product is sold only through mystery products.
const SALE_KINDS = ["card", "slab"];
export const onSaleWhere = { status: "FOR_SALE", restockId: null, OR: [{ kind: "card" }, { kind: "slab", videoReadyAt: { not: null } }] } satisfies Prisma.SiteCopyWhereInput;
const onSaleShelf = (c: SiteCopy) => c.status === "FOR_SALE" && c.restockId == null && SALE_KINDS.includes(c.kind) && (c.kind === "card" || c.videoReadyAt != null);

const readWhole = (db: PrismaClient) =>
  Promise.all([
    db.siteCopy.findMany({ where: { status: "POOLED", packId: { not: null } } }),
    db.siteCopy.findMany({ where: onSaleWhere, orderBy: { createdAt: "asc" } }),
  ]);

export async function shelfCopies(db: PrismaClient): Promise<{ pooled: SiteCopy[]; forSale: SiteCopy[] }> {
  if (!cacheOn()) {
    const [pooled, forSale] = await readWhole(db);
    return { pooled, forSale };
  }
  // Versions first, rows second: a row written in between is kept under its older version, so the next read loads it again.
  const versions = await db.$queryRaw<{ id: string; v: string }[]>`
    SELECT "id", xmin::text || ':' || extract(epoch FROM "updatedAt")::text AS v FROM "SiteCopy"
    WHERE ("status" = 'POOLED' AND "packId" IS NOT NULL) OR ("status" = 'FOR_SALE' AND "restockId" IS NULL AND ("kind" = 'card' OR ("kind" = 'slab' AND "videoReadyAt" IS NOT NULL)))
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

/**
 * The pooled copies of these packs, lowest id first: exactly `findMany({ packId in, status POOLED }, orderBy id)`, but rows
 * this process already holds at their current version aren't sent again. A paid opening calls it inside its own transaction
 * after taking every pack's lock, so the versions are read from the database at that moment; the draw still claims its
 * copies with a conditional update.
 */
export async function pooledIn(tx: PrismaClient | Prisma.TransactionClient, packIds: string[]): Promise<SiteCopy[]> {
  if (!packIds.length) return [];
  if (!cacheOn()) return tx.siteCopy.findMany({ where: { packId: { in: packIds }, status: "POOLED" }, orderBy: { id: "asc" } });
  const versions = await tx.$queryRaw<{ id: string; v: string }[]>`
    SELECT "id", xmin::text || ':' || extract(epoch FROM "updatedAt")::text AS v FROM "SiteCopy"
    WHERE "status" = 'POOLED' AND "packId" IN (${Prisma.join(packIds)})
    ORDER BY "id" ASC`;
  const known = kept;
  const changed = versions.filter((x) => known.get(x.id)?.v !== x.v).map((x) => x.id);
  const rows = !changed.length ? []
    : changed.length > BY_ID_MAX ? await tx.siteCopy.findMany({ where: { packId: { in: packIds }, status: "POOLED" } })
    : await tx.siteCopy.findMany({ where: { id: { in: changed } } });
  const loaded = new Map(rows.map((r) => [r.id, r]));
  const wanted = new Set(packIds);
  const out: SiteCopy[] = [];
  for (const { id, v } of versions) {
    const old = known.get(id);
    const row = old?.v === v ? old.row : loaded.get(id);
    // A row loaded in the second read may have left the pool since the first.
    if (!row || row.status !== "POOLED" || !row.packId || !wanted.has(row.packId)) continue;
    if (row !== old?.row) known.set(id, { v, row });
    out.push(row);
  }
  return out;
}

/** Test helper. */
export function resetShelfCopies() {
  kept = new Map();
}
