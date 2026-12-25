// Live profit feed for Card Broker's Cardbit Analytics → Profit tab (/internal/site-analytics view "profit"), read-only
// (Trevor 2026-12-01: "We should be able to have live profit calculations on Cardbit").
//
// The site knows the money and the card movements; Card Broker knows what each copy cost (Poke-Collect invoice line),
// so this returns cash by day plus every card movement in the range with its copy id, and Card Broker prices it.
// - Cash: paid top-ups and Pack Pass payments (by charge time), refunds/chargebacks (top-ups by when they changed),
//   shipping paid in dollars, and postage bought.
// - Card movements: a copy LEAVES stock when it lands in a customer's vault from a pool or the Card Shop (pack opening,
//   Card Shop buy, Daily Spin, Spark Shop) and COMES BACK when it goes from a vault/shipment back to stock (sell-back,
//   staff reversal, returned package). Shipping a vaulted card is not a movement: it already left. Trades between
//   customers are not movements either.
// - Left out: staff accounts (SITE_STAFF_EMAILS), staff-marked demo copies and demo openings ("demo pack", "demo vault
//   card"), so test rips never count. A copy a staff account held is skipped in and out.
// - Free Welcome Packs (an opening with priceBits 0 that is not a demo; Trevor 2026-12-05: "free packs don't affect the
//   profit numbers for the packs, just the bottom line"): their openings and their cards' moves carry the source
//   "welcome" instead of the pack id, so Card Broker counts them as a promo cost, not as that pack's pulls.
// - Shipping: ids of moved copies that are on a shipment now (SHIP_LOCKED / SHIPPED), for the realistic profit.
// - Unspent Cardbits: the ledger summed for non-staff customers at the start and end of the range.
import { Prisma, type PrismaClient } from "@prisma/client";
import { testCustomerIds } from "../core/test-accounts.server";
import { compareRange, localDay, parseRange, type AnalyticsDeps, type ReportInput } from "./report.server";

const PAID_TOPUP = ["CREDITED", "REFUNDED", "CHARGEBACK", "CHARGEBACK_WON", "CHARGEBACK_LOST"];
const REFUNDED_TOPUP = ["REFUNDED", "CHARGEBACK", "CHARGEBACK_LOST"];
const REFUNDED_PASS = ["REFUNDED", "CHARGEBACK"];
const SHIP_DONE = ["DRAFT", "CANCELED"];
const HELD = ["VAULTED", "SHIP_LOCKED", "SHIPPED"];
const STOCK = ["DRAFT", "FOR_SALE", "POOLED"];
const SHIPPING = ["SHIP_LOCKED", "SHIPPED"];
const num = (v: unknown) => (v == null ? 0 : Number(v));

export type ProfitDay = {
  day: string;
  topups: number;
  topupCents: number;
  passPayments: number;
  passCents: number;
  shipUsd: number;
  shipCents: number;
  refundCents: number;
  postageCents: number;
  labels: number;
  bonusBits: number;
  rewardBits: number;
  adjustBits: number;
};
/** Source key for the free Welcome Pack's openings and card moves. */
export const WELCOME_SOURCE = "welcome";

export type ProfitMove = {
  copyId: string;
  day: string;
  /** +1 = left stock to a customer, -1 = came back to stock. */
  dir: 1 | -1;
  kind: "pack" | "single" | "spin" | "sparks" | "other" | "sellback" | "reversal" | "return";
  /** Where the copy went out from: a pack id, "single", "spin", "sparks" or "other". Back moves carry their out source. */
  source: string;
  /** Cardbits paid for it (Card Shop buy), paid out for it (sell-back) or handed back (reversed Card Shop buy). */
  bits: number;
  /** Card value (Poke-Collect retail, Cardbits) now, for estimating a missing cost. */
  retailBits: number;
};

const actorCustomer = (actor: string) => (actor.startsWith("customer:") ? actor.slice(9) : null);

function outKind(reason: string): { kind: ProfitMove["kind"]; ref: string | null; bits: number } | null {
  if (/^demo /.test(reason)) return null;
  let m = /^pack opening (\S+)/.exec(reason);
  if (m) return { kind: "pack", ref: m[1], bits: 0 };
  m = /^bought for (\d+) Cardbits/.exec(reason);
  if (m) return { kind: "single", ref: null, bits: Number(m[1]) };
  if (/^daily spin/.test(reason)) return { kind: "spin", ref: null, bits: 0 };
  if (/^spark shop/.test(reason)) return { kind: "sparks", ref: null, bits: 0 };
  return { kind: "other", ref: null, bits: 0 };
}
function backKind(reason: string): { kind: ProfitMove["kind"]; bits: number } {
  const m = /^buyback (\d+) Cardbits/.exec(reason);
  if (m) return { kind: "sellback", bits: Number(m[1]) };
  if (/^(pack|single) \S+ reversed/.test(reason)) return { kind: "reversal", bits: 0 };
  return { kind: "return", bits: 0 };
}

/** Walks every copy's history in time order and keeps the moves inside the range. Pure (tested). */
export function cardMoves(
  events: { copyId: string; fromStatus: string | null; toStatus: string; actor: string; reason: string; at: Date }[],
  opts: { start: Date; end: Date; staff: Set<string>; demo: Set<string>; openingPack: Map<string, string>; retail: Map<string, number>; tz?: string },
): ProfitMove[] {
  const holds = new Map<string, { source: string; skip: boolean; bits: number } | null>();
  const out: ProfitMove[] = [];
  const sorted = [...events].sort((a, b) => a.at.getTime() - b.at.getTime());
  for (const e of sorted) {
    const from = e.fromStatus ?? "";
    const inRange = e.at >= opts.start && e.at < opts.end;
    if (e.toStatus === "VAULTED" && !HELD.includes(from)) {
      const k = outKind(e.reason);
      const who = actorCustomer(e.actor);
      const skip = !k || opts.demo.has(e.copyId) || (who != null && opts.staff.has(who));
      const source = !k ? "demo" : k.kind === "pack" ? opts.openingPack.get(k.ref ?? "") ?? "pack" : k.kind;
      holds.set(e.copyId, { source, skip, bits: k?.bits ?? 0 });
      if (inRange && !skip && k) out.push({ copyId: e.copyId, day: localDay(e.at, opts.tz), dir: 1, kind: k.kind, source, bits: k.bits, retailBits: opts.retail.get(e.copyId) ?? 0 });
    } else if (HELD.includes(from) && STOCK.includes(e.toStatus)) {
      const h = holds.get(e.copyId);
      holds.set(e.copyId, null);
      if (!h || h.skip) continue;
      const k = backKind(e.reason);
      // A reversed Card Shop buy hands back what was paid for it.
      const bits = k.kind === "reversal" && h.source === "single" ? h.bits : k.bits;
      if (inRange) out.push({ copyId: e.copyId, day: localDay(e.at, opts.tz), dir: -1, kind: k.kind, source: h.source, bits, retailBits: opts.retail.get(e.copyId) ?? 0 });
    }
  }
  return out;
}

/**
 * The profit feed for the range, or (`side: "compare"`) for the range it is compared with, cut at the same time of day
 * when the range runs through now. Card Broker prices each feed and shows the change (Trevor 2026-12-05).
 */
export async function profit(db: PrismaClient, input: ReportInput & { side?: unknown }, deps: AnalyticsDeps = {}) {
  const tz = deps.tz ?? "America/Chicago";
  const now = deps.now ?? new Date();
  const main = deps.range ?? parseRange(input.from, input.to, now, tz);
  const r = input.side === "compare" ? compareRange(main, input, now, tz) : main;
  if (!r) return null;
  const ids = await testCustomerIds(db, deps.env ?? process.env, { fresh: true }); // staff + test accounts (core/test-accounts.server.ts)
  const ns = (col: string) => Prisma.sql`(${Prisma.raw(col)} IS NULL OR NOT (${Prisma.raw(col)} = ANY(${ids}::text[])))`;
  const day = (col: string) => Prisma.sql`to_char((${Prisma.raw(col)} AT TIME ZONE 'UTC') AT TIME ZONE ${tz}, 'YYYY-MM-DD')`;
  const inR = (col: string) => Prisma.sql`${Prisma.raw(col)} >= ${r.start} AND ${Prisma.raw(col)} < ${r.end}`;
  const vaultMove = Prisma.sql`((e."toStatus" = 'VAULTED' AND (e."fromStatus" IS NULL OR NOT (e."fromStatus" = ANY(${HELD}::text[]))))
          OR (e."fromStatus" = ANY(${HELD}::text[]) AND e."toStatus" = ANY(${STOCK}::text[])))`;

  const [topups, refunds, pass, passRefunds, ship, postage, issued, liab, openings, events] = await Promise.all([
    db.$queryRaw<{ k: string; n: bigint; cents: bigint }[]>`
      SELECT ${day('"createdAt"')} k, count(*) n, coalesce(sum(cents), 0) cents FROM "SiteTopup"
      WHERE status = ANY(${PAID_TOPUP}::text[]) AND ${inR('"createdAt"')} AND ${ns('"customerId"')} GROUP BY 1`,
    db.$queryRaw<{ k: string; cents: bigint }[]>`
      SELECT ${day('"updatedAt"')} k, coalesce(sum(cents), 0) cents FROM "SiteTopup"
      WHERE status = ANY(${REFUNDED_TOPUP}::text[]) AND ${inR('"updatedAt"')} AND ${ns('"customerId"')} GROUP BY 1`,
    db.$queryRaw<{ k: string; n: bigint; cents: bigint }[]>`
      SELECT ${day('"createdAt"')} k, count(*) n, coalesce(sum(cents), 0) cents FROM "SiteSubscriptionPayment"
      WHERE ${inR('"createdAt"')} AND ${ns('"customerId"')} GROUP BY 1`,
    db.$queryRaw<{ k: string; cents: bigint }[]>`
      SELECT ${day('"createdAt"')} k, coalesce(sum(cents), 0) cents FROM "SiteSubscriptionPayment"
      WHERE status = ANY(${REFUNDED_PASS}::text[]) AND ${inR('"createdAt"')} AND ${ns('"customerId"')} GROUP BY 1`,
    db.$queryRaw<{ k: string; n: bigint; cents: bigint }[]>`
      SELECT ${day('"createdAt"')} k, count(*) n, coalesce(sum("feeCents"), 0) cents FROM "SiteShipment"
      WHERE "feeKind" = 'USD' AND "feeCents" > 0 AND NOT (status = ANY(${SHIP_DONE}::text[])) AND ${inR('"createdAt"')} AND ${ns('"customerId"')} GROUP BY 1`,
    db.$queryRaw<{ k: string; n: bigint; cents: bigint }[]>`
      SELECT ${day('coalesce("shippedAt", "createdAt")')} k, count(*) n, coalesce(sum("postageCents"), 0) cents FROM "SiteShipment"
      WHERE "postageCents" IS NOT NULL AND NOT (status = ANY(${SHIP_DONE}::text[])) AND ${inR('coalesce("shippedAt", "createdAt")')} AND ${ns('"customerId"')} GROUP BY 1`,
    db.$queryRaw<{ k: string; kind: string; bits: bigint }[]>`
      SELECT ${day('"createdAt"')} k, kind, coalesce(sum(delta), 0) bits FROM "SiteLedger"
      WHERE kind IN ('BONUS', 'REWARD', 'ADJUST') AND delta > 0 AND ${inR('"createdAt"')} AND ${ns('"customerId"')} GROUP BY 1, 2`,
    db.$queryRaw<{ before: bigint; after: bigint; now: bigint; holders: bigint }[]>`
      SELECT coalesce(sum(delta) FILTER (WHERE "createdAt" < ${r.start}), 0) before,
             coalesce(sum(delta) FILTER (WHERE "createdAt" < ${r.end}), 0) after,
             (SELECT coalesce(sum(balance), 0) FROM "SiteWallet" WHERE ${ns('"customerId"')}) now,
             (SELECT count(*) FROM "SiteWallet" WHERE balance > 0 AND ${ns('"customerId"')}) holders
      FROM "SiteLedger" WHERE ${ns('"customerId"')}`,
    db.$queryRaw<{ id: string; title: string | null; n: bigint; bits: bigint }[]>`
      SELECT CASE WHEN o."priceBits" = 0 AND o."promo" LIKE 'topup-spin:%' THEN 'topup-spin' WHEN o."priceBits" = 0 THEN 'welcome' ELSE o."packId" END id,
             CASE WHEN bool_and(o."priceBits" = 0 AND o."promo" LIKE 'topup-spin:%') THEN 'Free Pack Spins (Top-Up)' WHEN bool_and(o."priceBits" = 0) THEN 'Welcome Packs (Free)' ELSE max(p.title) END title,
             count(*) n, coalesce(sum(o."priceBits"), 0) bits
      FROM "SiteOpening" o LEFT JOIN "SitePack" p ON p.id = o."packId"
      WHERE NOT o.demo AND o."reversedAt" IS NULL AND ${inR('o."createdAt"')} AND ${ns('o."customerId"')}
      GROUP BY 1`,
    // Movements in or out of a vault in the range, plus each moved copy's last one before it (who held it, and from which
    // pack). Reading only these keeps the feed as fast as the range is short, however long the history gets.
    db.$queryRaw<{ copyId: string; fromStatus: string | null; toStatus: string; actor: string; reason: string; at: Date }[]>`
      WITH moved AS (
        SELECT e."copyId", e."fromStatus", e."toStatus", e.actor, e.reason, e."createdAt" at FROM "SiteCopyEvent" e
        WHERE ${inR('e."createdAt"')} AND ${vaultMove}
        ORDER BY e."createdAt", e.ctid)
      SELECT p.* FROM (SELECT DISTINCT "copyId" FROM moved) m CROSS JOIN LATERAL (
        SELECT e."copyId", e."fromStatus", e."toStatus", e.actor, e.reason, e."createdAt" at FROM "SiteCopyEvent" e
        WHERE e."copyId" = m."copyId" AND e."createdAt" < ${r.start} AND ${vaultMove}
        ORDER BY e."createdAt" DESC, e.ctid DESC LIMIT 1) p
      UNION ALL SELECT * FROM moved`,
  ]);

  const copyIds = [...new Set(events.map((e) => e.copyId))];
  const openingIds = [...new Set(events.map((e) => /^pack opening (\S+)/.exec(e.reason)?.[1]).filter((x): x is string => !!x))];
  const [copies, opens, packs] = await Promise.all([
    copyIds.length
      ? db.$queryRaw<{ id: string; demo: boolean; status: string; retail: number | null }[]>`
          SELECT c.id, c.demo, c.status, coalesce(c."retailBits", sp."retailBits") retail FROM "SiteCopy" c
          LEFT JOIN "SitePrice" sp ON sp."printingKey" = c."printingKey" || '|' || lower(regexp_replace(btrim(c.condition), '[[:space:]]+', ' ', 'g')) WHERE c.id = ANY(${copyIds}::text[])`
      : Promise.resolve([]),
    openingIds.length ? db.siteOpening.findMany({ where: { id: { in: openingIds } }, select: { id: true, packId: true, priceBits: true, demo: true } }) : Promise.resolve([]),
    db.sitePack.findMany({ select: { id: true, title: true, kind: true } }),
  ]);
  const moves = cardMoves(events, {
    start: r.start,
    end: r.end,
    staff: new Set(ids),
    demo: new Set(copies.filter((c) => c.demo).map((c) => c.id)),
    openingPack: new Map(opens.map((o) => [o.id, o.priceBits === 0 && !o.demo ? WELCOME_SOURCE : o.packId])),
    retail: new Map(copies.map((c) => [c.id, num(c.retail)])),
    tz,
  });

  const moveIds = new Set(moves.map((m) => m.copyId));
  const byDay = new Map<string, ProfitDay>();
  const row = (k: string) => {
    let v = byDay.get(k);
    if (!v) byDay.set(k, (v = { day: k, topups: 0, topupCents: 0, passPayments: 0, passCents: 0, shipUsd: 0, shipCents: 0, refundCents: 0, postageCents: 0, labels: 0, bonusBits: 0, rewardBits: 0, adjustBits: 0 }));
    return v;
  };
  for (const x of topups) Object.assign(row(x.k), { topups: num(x.n), topupCents: num(x.cents) });
  for (const x of refunds) row(x.k).refundCents += num(x.cents);
  for (const x of pass) Object.assign(row(x.k), { passPayments: num(x.n), passCents: num(x.cents) });
  for (const x of passRefunds) row(x.k).refundCents += num(x.cents);
  for (const x of ship) Object.assign(row(x.k), { shipUsd: num(x.n), shipCents: num(x.cents) });
  for (const x of postage) Object.assign(row(x.k), { labels: num(x.n), postageCents: num(x.cents) });
  for (const x of issued) {
    const v = row(x.k);
    if (x.kind === "BONUS") v.bonusBits += num(x.bits);
    else if (x.kind === "REWARD") v.rewardBits += num(x.bits);
    else v.adjustBits += num(x.bits);
  }
  const days: ProfitDay[] = [];
  for (let i = 0; i < r.days; i++) {
    const k = localDay(new Date(r.start.getTime() + i * 864e5 + 12 * 3600e3), tz);
    days.push(byDay.get(k) ?? row(k));
  }
  const l = liab[0];
  return {
    range: { from: r.from, to: r.to, days: r.days, tz, until: r.cut ? r.end.toISOString() : null },
    days,
    moves,
    packs: packs.map((p) => ({ id: p.id, title: p.title, kind: p.kind })),
    openings: openings.map((o) => ({ id: o.id, title: o.title ?? o.id, n: num(o.n), bits: num(o.bits) })),
    unspent: { startBits: num(l?.before), endBits: num(l?.after), nowBits: num(l?.now), holders: num(l?.holders) },
    // Copies in the moves that are on a shipment NOW (locked or shipped). Card Broker's realistic profit charges these at
    // full cost because they are leaving for good (Trevor 2026-12-06); other held copies are charged by their odds of shipping.
    shipping: copies.filter((c) => SHIPPING.includes(c.status) && moveIds.has(c.id)).map((c) => c.id),
  };
}
export type ProfitFeed = Awaited<ReturnType<typeof profit>>;
