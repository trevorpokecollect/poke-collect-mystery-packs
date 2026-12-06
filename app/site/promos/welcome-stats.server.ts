// Welcome Pack cost watch (Trevor, Dec 5 2026: "We need to monitor the free pack to make sure we aren't losing too much
// money. If we need to, we can tie it behind a first purchase"). Read-only numbers, logged hourly as one
// "[welcome-stats]" JSON line so the team can follow them in the Railway logs. Nothing here changes data.
import cluster from "node:cluster";
import type { PrismaClient } from "@prisma/client";
import { priceKey } from "../core/stock.server";

export type WelcomeStats = {
  claims: number;
  claims24h: number;
  /** List price of the packs given away (what they'd cost a paying member), in Cardbits. */
  packPriceBits: number;
  /** Shelf value (retail) of the cards delivered, in Cardbits. */
  cardsRetailBits: number;
  cards: number;
  soldBack: number;
  soldBackBits: number;
  shipped: number;
  stillHeld: number;
  /** Claimers who later topped up with real money, and how much they paid in (Cardbits = cents). */
  claimersToppedUp: number;
  topUpBits: number;
  /** Claimers who later opened a pack they paid for. */
  claimersPaidPack: number;
};

export async function welcomeStats(db: PrismaClient, now = new Date()): Promise<WelcomeStats> {
  const openings = await db.siteOpening.findMany({
    where: { priceBits: 0, demo: false, reversedAt: null, packId: { not: { startsWith: "spin-" } } },
    select: { id: true, customerId: true, packId: true, createdAt: true },
  });
  // Welcome Packs are the free, non-demo openings of a pack on sale; spins and Spark Shop items use their own pack ids.
  const welcome = openings.filter((o) => !["sparks-shop", "holiday-advent"].includes(o.packId));
  const ids = welcome.map((o) => o.id);
  const [packs, copies] = await Promise.all([
    db.sitePack.findMany({ where: { id: { in: [...new Set(welcome.map((o) => o.packId))] } }, select: { id: true, priceBits: true } }),
    ids.length ? db.siteCopy.findMany({ where: { openingId: { in: ids } }, select: { id: true, retailBits: true, status: true, ownerId: true, printingKey: true, condition: true } }) : Promise.resolve([]),
  ]);
  const price = new Map(packs.map((p) => [p.id, p.priceBits]));
  // Shelf value: the copy's own retail when stored, else today's price for that printing and condition.
  const keys = [...new Set(copies.filter((c) => c.retailBits == null).map((c) => priceKey(c.printingKey, c.condition)))];
  const shelf = new Map((keys.length ? await db.sitePrice.findMany({ where: { printingKey: { in: keys } }, select: { printingKey: true, retailBits: true } }) : []).map((p) => [p.printingKey, p.retailBits ?? 0]));
  const retailOf = (c: (typeof copies)[number]) => c.retailBits ?? shelf.get(priceKey(c.printingKey, c.condition)) ?? 0;
  const copyIds = copies.map((c) => c.id);
  const buybacks = copyIds.length
    ? await db.siteLedger.findMany({ where: { kind: "BUYBACK", ref: { in: copyIds } }, select: { ref: true, delta: true } })
    : [];
  const soldIds = new Set(buybacks.map((b) => b.ref));
  // First claim per member, then any real-money top-up or paid pack after it.
  const firstClaim = new Map<string, Date>();
  for (const o of welcome) if (!firstClaim.has(o.customerId) || o.createdAt < firstClaim.get(o.customerId)!) firstClaim.set(o.customerId, o.createdAt);
  const members = [...firstClaim.keys()];
  const [topups, paidPacks] = members.length
    ? await Promise.all([
        db.siteLedger.findMany({ where: { kind: "TOPUP", customerId: { in: members }, delta: { gt: 0 } }, select: { customerId: true, delta: true, createdAt: true } }),
        db.siteOpening.findMany({ where: { customerId: { in: members }, priceBits: { gt: 0 }, demo: false, reversedAt: null }, select: { customerId: true, createdAt: true } }),
      ])
    : [[], []];
  const after = (r: { customerId: string; createdAt: Date }) => r.createdAt >= firstClaim.get(r.customerId)!;
  const topAfter = topups.filter(after);
  return {
    claims: welcome.length,
    claims24h: welcome.filter((o) => now.getTime() - o.createdAt.getTime() < 864e5).length,
    packPriceBits: welcome.reduce((s, o) => s + (price.get(o.packId) ?? 0), 0),
    cardsRetailBits: copies.reduce((s, c) => s + retailOf(c), 0),
    cards: copies.length,
    soldBack: soldIds.size,
    soldBackBits: buybacks.reduce((s, b) => s + b.delta, 0),
    shipped: copies.filter((c) => !soldIds.has(c.id) && (c.status === "SHIPPED" || c.status === "SHIP_LOCKED")).length,
    stillHeld: copies.filter((c) => c.status === "VAULTED").length,
    claimersToppedUp: new Set(topAfter.map((t) => t.customerId)).size,
    topUpBits: topAfter.reduce((s, t) => s + t.delta, 0),
    claimersPaidPack: new Set(paidPacks.filter(after).map((p) => p.customerId)).size,
  };
}

export async function logWelcomeStats(db: PrismaClient) {
  if (cluster.worker && cluster.worker.id !== 1) return; // one line per hour, not one per worker
  try {
    console.info(`[welcome-stats] ${JSON.stringify(await welcomeStats(db))}`);
  } catch (e) {
    console.error("[welcome-stats] failed", (e as Error).message);
  }
}
