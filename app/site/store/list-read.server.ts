// What a list pack draws from right now (pick-list.ts): the copies on its published list that are still pooled.
// Read by the shop, the opening, the free packs and the tier/EV checks; written only by core/pick-list.server.ts.
import type { Prisma, PrismaClient, SiteCopy } from "@prisma/client";
import { LIST_RULES } from "./pick-list";

type Db = PrismaClient | Prisma.TransactionClient;

/** The list in force. `version` = its SiteRestock row under listVersionId(pack). */
export type PublishedList = { ids: string[]; version: number; at: string };
export const listKey = (packId: string) => `cardbit-site:list:${packId}`;

export async function readList(db: Db, packId: string): Promise<PublishedList | null> {
  const row = await db.appValue.findUnique({ where: { key: listKey(packId) } });
  if (!row) return null;
  try {
    const v = JSON.parse(row.value) as PublishedList;
    return Array.isArray(v.ids) && Number.isInteger(v.version) ? v : null;
  } catch {
    return null;
  }
}

/** Timed event cards (Grail Escape, spotlights) use the "grail-escape:" lock; the list never picks one up. */
const eventLocked = (c: { restockId: string | null }) => !!c.restockId?.startsWith("grail-escape:");
const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** From the shop's own read of every pooled copy (display). A listed slab is on the list for a Slab Invasion. */
export function listedFrom<T extends { id: string; packId: string | null; restockId: string | null }>(list: PublishedList | null, packId: string, pooled: readonly T[]): T[] {
  if (!list) return [];
  const on = new Set(list.ids);
  return pooled.filter((c) => (c.packId === packId && eventLocked(c)) || (on.has(c.id) && !eventLocked(c))).sort(byId);
}

/** The live pool of a list pack, copy id ascending: listed copies still pooled, plus a timed event card placed in this pack. */
export async function listedCopies(db: Db, packId: string, list?: PublishedList | null): Promise<SiteCopy[]> {
  const l = list === undefined ? await readList(db, packId) : list;
  if (!l || !LIST_RULES[packId]) return [];
  const rows = await db.siteCopy.findMany({ where: { status: "POOLED", OR: [{ id: { in: l.ids } }, { packId, restockId: { startsWith: "grail-escape:" } }] } });
  return listedFrom(l, packId, rows);
}
