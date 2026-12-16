// Welcome Pack cost watch (Trevor, Dec 5 2026: "We need to monitor the free pack to make sure we aren't losing too much
// money. If we need to, we can tie it behind a first purchase"). Read-only numbers, logged hourly as one
// "[welcome-stats]" JSON line so the team can follow them in the Railway logs. Nothing here changes data.
import cluster from "node:cluster";
import { testCustomerIds } from "../core/test-accounts.server";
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
  const testIds = await testCustomerIds(db); // test accounts' claims don't count (Dec 5 2026)
  const openings = await db.siteOpening.findMany({
    where: { priceBits: 0, demo: false, promo: null, reversedAt: null, packId: { not: { startsWith: "spin-" } }, ...(testIds.length ? { customerId: { notIn: testIds } } : {}) },
    select: { id: true, customerId: true, packId: true, createdAt: true },
  });
  // Welcome Packs are the free, non-demo openings of a pack on sale; spins and Spark Shop items use their own pack ids.
  const welcome = openings.filter((o) => !["sparks-shop", "holiday-advent"].includes(o.packId));
  const byReason = new Map(welcome.map((o) => [`pack opening ${o.id}`, o]));
  // Each copy's delivery is kept in SiteCopyEvent. A copy that is sold back goes on sale again and can be won by someone
  // else, which moves its openingId, so count the deliveries from the event log, not from the copy's current openingId.
  const delivered = byReason.size
    ? await db.siteCopyEvent.findMany({ where: { reason: { in: [...byReason.keys()] } }, select: { copyId: true, reason: true, createdAt: true } })
    : [];
  const copyIds = [...new Set(delivered.map((d) => d.copyId))];
  const [packs, copies] = await Promise.all([
    db.sitePack.findMany({ where: { id: { in: [...new Set(welcome.map((o) => o.packId))] } }, select: { id: true, priceBits: true } }),
    copyIds.length ? db.siteCopy.findMany({ where: { id: { in: copyIds } }, select: { id: true, openingId: true, retailBits: true, status: true, ownerId: true, printingKey: true, condition: true } }) : Promise.resolve([]),
  ]);
  const price = new Map(packs.map((p) => [p.id, p.priceBits]));
  const copyById = new Map(copies.map((c) => [c.id, c]));
  // Shelf value: the copy's own retail when stored, else today's price for that printing and condition.
  const keys = [...new Set(copies.filter((c) => c.retailBits == null).map((c) => priceKey(c.printingKey, c.condition)))];
  const shelf = new Map((keys.length ? await db.sitePrice.findMany({ where: { printingKey: { in: keys } }, select: { printingKey: true, retailBits: true } }) : []).map((p) => [p.printingKey, p.retailBits ?? 0]));
  const retailOf = (c: (typeof copies)[number]) => c.retailBits ?? shelf.get(priceKey(c.printingKey, c.condition)) ?? 0;
  const buybacks = copyIds.length
    ? await db.siteLedger.findMany({ where: { kind: "BUYBACK", ref: { in: copyIds }, delta: { gt: 0 } }, select: { ref: true, delta: true, customerId: true, createdAt: true }, orderBy: { createdAt: "asc" } })
    : [];
  // One row per Welcome delivery: the claimer's own first sale of that copy after the delivery, if any.
  const rows = delivered.map((d) => {
    const o = byReason.get(d.reason)!;
    const sale = buybacks.find((b) => b.ref === d.copyId && b.customerId === o.customerId && b.createdAt >= d.createdAt);
    const c = copyById.get(d.copyId);
    const stillTheirs = !sale && !!c && c.openingId === o.id && c.ownerId === o.customerId;
    return { c, sale, held: stillTheirs && c!.status === "VAULTED", shipped: stillTheirs && (c!.status === "SHIPPED" || c!.status === "SHIP_LOCKED") };
  });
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
    cardsRetailBits: rows.reduce((s, r) => s + (r.c ? retailOf(r.c) : 0), 0),
    cards: rows.length,
    soldBack: rows.filter((r) => r.sale).length,
    soldBackBits: rows.reduce((s, r) => s + (r.sale?.delta ?? 0), 0),
    shipped: rows.filter((r) => r.shipped).length,
    stillHeld: rows.filter((r) => r.held).length,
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
