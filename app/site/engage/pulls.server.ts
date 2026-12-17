// Permanent pull record (Trevor, Dec 17 2026: "Someone says the legendary pulls mission loses progress").
//
// SiteCopy.openingId and pulledTier describe a copy's LATEST pull. A card sold back goes back into a pack and, when
// someone pulls it again, both fields move to that new opening, so the first puller's Pulls missions (Legendary, Epic,
// Vintage, Japanese) used to drop. SitePull keeps one row per card per opening, written in the opening's transaction
// and never changed.
//
// Openings from before this table existed are filled in per customer the first time their missions are read, from
// the Verified Shuffle record (SiteOpeningFair.pickIds, the exact copies each opening drew). A copy that has been
// pulled again since only remembers its latest tier, so a filled-in row uses that (same card, same value band).
import type { Prisma, PrismaClient, SiteCopy } from "@prisma/client";
import { eraOf } from "../core/restock.server";

type Db = PrismaClient | Prisma.TransactionClient;
type Pulled = Pick<SiteCopy, "id" | "language" | "era" | "setName">;

/** Record the cards an opening delivered (inside the opening's transaction). */
export async function recordPulls(tx: Db, customerId: string, openingId: string, copies: (Pulled & { tier: string | null })[]) {
  if (!copies.length) return;
  await tx.sitePull.createMany({
    data: copies.map((c) => ({ openingId, copyId: c.id, customerId, tier: c.tier, language: c.language, era: eraOf(c) })),
    skipDuplicates: true,
  });
}

const CHUNK = 500;

/** Fill in pulls for these openings of this customer that have no SitePull rows yet. Idempotent. */
export async function backfillPulls(db: Db, customerId: string, openingIds: string[]) {
  if (!openingIds.length) return 0;
  const done = new Set((await db.sitePull.findMany({ where: { customerId }, distinct: ["openingId"], select: { openingId: true } })).map((r) => r.openingId));
  const missing = openingIds.filter((id) => !done.has(id));
  if (!missing.length) return 0;
  const picks = new Map<string, string[]>();
  for (let i = 0; i < missing.length; i += CHUNK) {
    // pickIds only: never read poolIds (large) here.
    const rows = await db.siteOpeningFair.findMany({ where: { openingId: { in: missing.slice(i, i + CHUNK) } }, select: { openingId: true, pickIds: true } });
    for (const r of rows) picks.set(r.openingId, Array.isArray(r.pickIds) ? (r.pickIds as unknown[]).filter((x): x is string => typeof x === "string") : []);
  }
  // An opening with no shuffle record (none expected for paid packs) falls back to the copies that still point at it.
  const noFair = missing.filter((id) => !picks.has(id));
  for (let i = 0; i < noFair.length; i += CHUNK) {
    const rows = await db.siteCopy.findMany({ where: { openingId: { in: noFair.slice(i, i + CHUNK) } }, select: { id: true, openingId: true } });
    for (const r of rows) picks.set(r.openingId!, [...(picks.get(r.openingId!) ?? []), r.id]);
  }
  const ids = [...new Set([...picks.values()].flat())];
  const copies = new Map<string, Pulled & { pulledTier: string | null }>();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const rows = await db.siteCopy.findMany({ where: { id: { in: ids.slice(i, i + CHUNK) } }, select: { id: true, language: true, era: true, setName: true, pulledTier: true } });
    for (const r of rows) copies.set(r.id, r);
  }
  const data: Prisma.SitePullCreateManyInput[] = [];
  for (const [openingId, list] of picks) {
    for (const id of list) {
      const c = copies.get(id);
      if (c) data.push({ openingId, copyId: id, customerId, tier: c.pulledTier, language: c.language, era: eraOf(c), backfill: true });
    }
  }
  if (!data.length) return 0;
  const r = await db.sitePull.createMany({ data, skipDuplicates: true });
  return r.count;
}

/** Every card this customer pulled from these (paid, unreversed) openings, filling in old openings first. */
export async function pullsOf(db: Db, customerId: string, openingIds: string[]) {
  if (!openingIds.length) return [];
  await backfillPulls(db, customerId, openingIds);
  const valid = new Set(openingIds);
  const rows = await db.sitePull.findMany({ where: { customerId }, select: { openingId: true, tier: true, language: true, era: true } });
  return rows.filter((r) => valid.has(r.openingId));
}
