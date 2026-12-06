// What happened to the cards pulled from packs, by card value (Card Broker Analytics → Profit, "Where Pulled Cards Go").
// Trevor 2026-12-05: see whether low-end cards stay in the Sell Back loop while bigger hits get shipped. Read-only.
//
// - One row per PULL (a copy delivered by a pack opening in the range), not per copy: a copy that is sold back, goes back
//   in a pool and is pulled again counts once per pull, and each pull ends at the copy's next delivery.
// - Counted: paid openings and free Welcome Packs (priceBits 0). Left out: staff/test accounts, demo openings, demo
//   copies, reversed openings, Daily Spin, Spark Shop and Advent openings (they are not pack pulls).
// - Fate, in order after the pull: sold back (a buyback), shipped (left the building, or swapped/returned off a
//   shipment), shipping (locked on a shipment not yet shipped), held (still in a vault, the puller's or a trade
//   partner's). A staff reversal or any other staff move back to stock drops the pull.
// - Value band: the copy's shelf value now (its own retail, else today's price for that printing and condition).
import type { PrismaClient } from "@prisma/client";
import { testCustomerIds } from "../core/test-accounts.server";
import { priceKey } from "../core/stock.server";
import { parseRange, type AnalyticsDeps, type ReportInput } from "./report.server";

const HELD = ["VAULTED", "SHIP_LOCKED", "SHIPPED"];
const NOT_PACKS = ["sparks-shop", "holiday-advent"];

/** Band floors in Cardbits (100 = $1): under $2, $2–5, $5–10, $10–25, $25–100, $100+. */
export const FATE_BANDS = [
  { id: "u2", label: "Under $2", min: 0 },
  { id: "2-5", label: "$2–$5", min: 200 },
  { id: "5-10", label: "$5–$10", min: 500 },
  { id: "10-25", label: "$10–$25", min: 1000 },
  { id: "25-100", label: "$25–$100", min: 2500 },
  { id: "100", label: "$100+", min: 10000 },
] as const;

export type Fate = "soldBack" | "shipped" | "shipping" | "held";
export type FateCounts = { pulls: number; valueBits: number; soldBack: number; shipped: number; shipping: number; held: number; soldBackBits: number };
export type FateRow = { band: string; label: string; paid: FateCounts; free: FateCounts };

export type Pull = { copyId: string; at: Date; free: boolean };
export type CopyEvent = { copyId: string; fromStatus: string | null; toStatus: string; reason: string; at: Date };

const empty = (): FateCounts => ({ pulls: 0, valueBits: 0, soldBack: 0, shipped: 0, shipping: 0, held: 0, soldBackBits: 0 });
export const bandOf = (bits: number) => [...FATE_BANDS].reverse().find((b) => bits >= b.min)!.id;

/** The fate of one pull from its copy's later events (sorted, after the pull). null = dropped (reversal/staff move). Pure. */
export function fateOf(after: CopyEvent[]): { fate: Fate; bits: number } | null {
  let state: "held" | "shipping" = "held";
  for (const e of after) {
    const from = e.fromStatus ?? "";
    if (e.toStatus === "VAULTED" && !HELD.includes(from)) break; // the copy's next delivery: this pull ended earlier
    if (HELD.includes(from) && !HELD.includes(e.toStatus)) {
      const m = /^buyback (\d+) Cardbits/.exec(e.reason);
      if (m) return { fate: "soldBack", bits: Number(m[1]) };
      if (state === "shipping") return { fate: "shipped", bits: 0 }; // swapped out or returned package
      return null; // staff reversal or other move back to stock
    }
    if (e.toStatus === "SHIPPED") return { fate: "shipped", bits: 0 };
    if (e.toStatus === "SHIP_LOCKED") state = "shipping";
    else if (e.toStatus === "VAULTED" && from === "SHIP_LOCKED") state = "held"; // shipment canceled before the label
  }
  return { fate: state, bits: 0 };
}

/** Rows by band from pulls, every later event of those copies, and each copy's value. Pure (tested). */
export function fateRows(pulls: Pull[], events: CopyEvent[], value: Map<string, number>): FateRow[] {
  const byCopy = new Map<string, CopyEvent[]>();
  for (const e of [...events].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    const list = byCopy.get(e.copyId) ?? [];
    list.push(e);
    byCopy.set(e.copyId, list);
  }
  const rows = new Map(FATE_BANDS.map((b) => [b.id as string, { band: b.id as string, label: b.label as string, paid: empty(), free: empty() }]));
  for (const p of pulls) {
    const later = (byCopy.get(p.copyId) ?? []).filter((e) => e.at > p.at);
    const f = fateOf(later);
    if (!f) continue;
    const v = value.get(p.copyId) ?? 0;
    const c = rows.get(bandOf(v))![p.free ? "free" : "paid"];
    c.pulls++;
    c.valueBits += v;
    c[f.fate]++;
    c.soldBackBits += f.bits;
  }
  return [...rows.values()];
}

/** View "pull-fates": pulls whose opening falls in the range, followed to now. */
export async function pullFates(db: PrismaClient, input: ReportInput, deps: AnalyticsDeps = {}) {
  const tz = deps.tz ?? "America/Chicago";
  const now = deps.now ?? new Date();
  const r = deps.range ?? parseRange(input.from, input.to, now, tz);
  const ids = await testCustomerIds(db, deps.env ?? process.env, { fresh: true });
  const pulls = await db.$queryRaw<{ copyId: string; at: Date; free: boolean }[]>`
    SELECT e."copyId", e."createdAt" at, (o."priceBits" = 0) free
    FROM "SiteOpening" o JOIN "SiteCopyEvent" e ON e.reason = 'pack opening ' || o.id AND e."toStatus" = 'VAULTED'
    JOIN "SiteCopy" c ON c.id = e."copyId"
    WHERE NOT o.demo AND o."reversedAt" IS NULL AND NOT c.demo
      AND o."createdAt" >= ${r.start} AND o."createdAt" < ${r.end}
      AND NOT (o."packId" = ANY(${NOT_PACKS}::text[])) AND o."packId" NOT LIKE 'spin-%'
      AND NOT (o."customerId" = ANY(${ids}::text[]))`;
  const copyIds = [...new Set(pulls.map((p) => p.copyId))];
  const [events, copies] = copyIds.length
    ? await Promise.all([
        db.$queryRaw<CopyEvent[]>`
          SELECT "copyId", "fromStatus", "toStatus", reason, "createdAt" at FROM "SiteCopyEvent"
          WHERE "copyId" = ANY(${copyIds}::text[]) AND "createdAt" >= ${r.start}`,
        db.siteCopy.findMany({ where: { id: { in: copyIds } }, select: { id: true, retailBits: true, printingKey: true, condition: true } }),
      ])
    : [[], []];
  const keys = [...new Set(copies.filter((c) => c.retailBits == null).map((c) => priceKey(c.printingKey, c.condition)))];
  const shelf = new Map(
    (keys.length ? await db.sitePrice.findMany({ where: { printingKey: { in: keys } }, select: { printingKey: true, retailBits: true } }) : []).map((p) => [p.printingKey, p.retailBits ?? 0]),
  );
  const value = new Map(copies.map((c) => [c.id, c.retailBits ?? shelf.get(priceKey(c.printingKey, c.condition)) ?? 0]));
  return {
    range: { from: r.from, to: r.to, days: r.days, tz },
    bands: FATE_BANDS.map((b) => ({ id: b.id, label: b.label, minBits: b.min })),
    rows: fateRows(pulls, events, value),
  };
}
export type PullFates = Awaited<ReturnType<typeof pullFates>>;
