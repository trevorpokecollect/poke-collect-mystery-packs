// Room on the storage shelves (Trevor, Dec 23 2026). A card's box keeps an empty pocket once its shipping label is made,
// but the pocket stays recorded on the copy, so a row is only ever refilled on purpose. For each row this works out:
//   here  = cards still in the row (vaulted, pooled, listed, and requested shipments with no label yet)
//   last  = the furthest position ever filed; the row's untouched room starts after it
//   empty = the pockets before `last` with no card in them now
// Card Broker shows these on the box map and lets a lister file at the end of a row or only into its empty pockets.
import { Prisma, type PrismaClient } from "@prisma/client";
import { SLAB_FIRST_SLOT, SLAB_LAST_SLOT, SLABS_PER_ROW, isSlabSlot } from "./slab-shelf";

type Db = PrismaClient | Prisma.TransactionClient;

/** Where Card Broker files a new copy: after the row's last card, or only in pockets left empty before it. */
export type FilePlace = "end" | "gaps";

/** SQL: the copy `c` has left its box (shipped, or its shipment's label is made). A canceled label brings it back. */
const LEFT_BOX = Prisma.sql`(c.status = 'SHIPPED' OR (c.status = 'SHIP_LOCKED' AND EXISTS (
  SELECT 1 FROM "SiteShipment" s WHERE s.id = c."orderId" AND s.status IN ('LABEL_PURCHASED', 'IN_TRANSIT', 'EXCEPTION', 'DELIVERED', 'RETURNED'))))`;

type Held = { id: string; slot: number; pocket: number; left: boolean };
const heldIn = (db: Db, first: number, last: number) =>
  db.$queryRaw<Held[]>`SELECT c.id, c.slot, c.pocket, ${LEFT_BOX} AS "left" FROM "SiteCopy" c
    WHERE c.slot >= ${first} AND c.slot <= ${last} AND c.pocket IS NOT NULL`;

export type Layout = { first: number; slotsPerRow: number; perSlot: number };
export type RowRoom = { index: number; here: number; last: number; empty: Record<number, number[]> };

/** Pure: groups copies into rows and finds each row's last filed position and empty pockets (slot in the row → pockets). */
export function rowRooms(copies: Pick<Held, "slot" | "pocket" | "left">[], o: Layout): RowRoom[] {
  const rows = new Map<number, { here: Set<number>; last: number }>();
  for (const c of copies) {
    const i = c.slot - o.first;
    const index = Math.floor(i / o.slotsPerRow);
    const pos = (i % o.slotsPerRow) * o.perSlot + c.pocket;
    const r = rows.get(index) ?? { here: new Set<number>(), last: 0 };
    r.last = Math.max(r.last, pos);
    if (!c.left) r.here.add(pos);
    rows.set(index, r);
  }
  return [...rows]
    .sort((a, b) => a[0] - b[0])
    .map(([index, r]) => {
      const empty: Record<number, number[]> = {};
      for (let pos = 1; pos <= r.last; pos++)
        if (!r.here.has(pos)) (empty[Math.floor((pos - 1) / o.perSlot) + 1] ??= []).push(((pos - 1) % o.perSlot) + 1);
      return { index, here: r.here.size, last: r.last, empty };
    });
}

export const slabLayout: Layout = { first: SLAB_FIRST_SLOT, slotsPerRow: 1, perSlot: SLABS_PER_ROW };

export async function shelfRooms(db: Db, layout: Layout, lastSlot: number) {
  return new Map(rowRooms(await heldIn(db, layout.first, lastSlot), layout).map((r) => [r.index, r]));
}
export const slabRooms = (db: Db) => shelfRooms(db, slabLayout, SLAB_LAST_SLOT);

/**
 * The next `count` spots in a claimed range, in slot order; fewer when it runs out. "end" never goes back into a pocket
 * before a row's last card. "gaps" uses only those; `frees` is the copy that left the box but still holds the pocket.
 */
export async function claimedSpots(tx: Db, range: { first: number; last: number }, place: FilePlace, count: number, cards: Layout) {
  const o = isSlabSlot(range.first) ? slabLayout : cards;
  const copies = await heldIn(tx, range.first, range.last);
  const rooms = new Map(rowRooms(copies, o).map((r) => [r.index, r]));
  const leftAt = new Map(copies.filter((c) => c.left).map((c) => [`${c.slot}:${c.pocket}`, c.id]));
  const out: { slot: number; pocket: number; frees: string | null }[] = [];
  for (let slot = range.first; slot <= range.last && out.length < count; slot++) {
    const i = slot - o.first;
    const room = rooms.get(Math.floor(i / o.slotsPerRow));
    const rowSlot = i % o.slotsPerRow;
    const pockets =
      place === "gaps"
        ? room?.empty[rowSlot + 1] ?? []
        : Array.from({ length: o.perSlot }, (_, p) => p + 1).filter((p) => rowSlot * o.perSlot + p > (room?.last ?? 0));
    for (const pocket of pockets) {
      if (out.length >= count) break;
      out.push({ slot, pocket, frees: leftAt.get(`${slot}:${pocket}`) ?? null });
    }
  }
  return out;
}
