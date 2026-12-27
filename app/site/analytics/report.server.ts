// Analytics reports for Card Broker's Cardbit Analytics tab (/internal/site-analytics), read-only.
// Money is kept apart the way the ledger keeps it: dollars charged (top-ups, $ shipping, Club),
// paid Cardbits vs bonus Cardbits from top-ups, Cardbits spent, buybacks issued and rewards issued.
// Staff accounts (SITE_STAFF_EMAILS), any browser a staff account used, and demo openings are left out.
import { Prisma, type PrismaClient } from "@prisma/client";
import { testCustomerIds } from "../core/test-accounts.server";
import { klaviyoAudience } from "../marketing/klaviyo.server";
import { waitlistOnly } from "../core/customer-records.server";

export const TZ = "America/Chicago";
const LIVE_MS = 5 * 60_000;
const PAID_TOPUP = ["CREDITED", "REFUNDED", "CHARGEBACK", "CHARGEBACK_WON", "CHARGEBACK_LOST"];
const REFUNDED_TOPUP = ["REFUNDED", "CHARGEBACK", "CHARGEBACK_LOST"];
// Since the one-tap Buy sheet went live (Dec 6 2026 1:09 PM CT) a PENDING top-up is made the moment Buy Cardbits opens, so
// a pending row alone means "looked at Buy". From then on a checkout counts as started only when the window reported a Pay
// tap (checkout-steps.server.ts). Older rows came from the "Continue to Payment" form, which was a real start.
const SHEET_FROM = new Date("2026-12-06T19:09:00Z");
const tried = (t: string) =>
  Prisma.sql`(${Prisma.raw(t)}.status <> 'PENDING' OR ${Prisma.raw(t)}.kind <> 'CARDBITS' OR ${Prisma.raw(t)}."createdAt" < ${SHEET_FROM} OR ${Prisma.raw(t)}."checkoutSteps"->>'tap' IS NOT NULL)`;
const paidAfter = (t: string) =>
  Prisma.sql`EXISTS (SELECT 1 FROM "SiteTopup" pl WHERE pl."customerId" = ${Prisma.raw(t)}."customerId" AND pl.status = ANY(${PAID_TOPUP}::text[]) AND pl."createdAt" > ${Prisma.raw(t)}."createdAt")`;
const SHIP_DONE = ["DRAFT", "CANCELED"];

// ---------- Dates ----------

/** Offset (ms) of a time zone from UTC at an instant. */
function tzOffset(at: Date, tz: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** The instant a local calendar day starts in `tz`. */
export function zonedMidnight(day: string, tz = TZ): Date {
  const [y, m, d] = day.split("-").map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d));
  const first = new Date(guess.getTime() - tzOffset(guess, tz));
  return new Date(guess.getTime() - tzOffset(first, tz));
}

// One formatter per time zone: building one takes far longer than using it, and the profit feed asks per card movement.
const dayFormats = new Map<string, Intl.DateTimeFormat>();
export const localDay = (at: Date, tz = TZ) => {
  let f = dayFormats.get(tz);
  if (!f) dayFormats.set(tz, (f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" })));
  return f.format(at);
};

const addDays = (day: string, n: number) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

export type Range = { from: string; to: string; start: Date; end: Date; days: number; hourly: boolean; cut?: boolean };

/** Inclusive local days → [start, end) instants. Defaults to the last 30 days; at most 400 days. */
export function parseRange(fromRaw: unknown, toRaw: unknown, now = new Date(), tz = TZ): Range {
  const today = localDay(now, tz);
  let to = okDay(toRaw) ? (toRaw as string) : today;
  if (to > today) to = today;
  let from = okDay(fromRaw) ? (fromRaw as string) : addDays(to, -29);
  if (from > to) from = to;
  if (daysBetween(from, to) > 399) from = addDays(to, -399);
  const days = daysBetween(from, to) + 1;
  return { from, to, start: zonedMidnight(from, tz), end: zonedMidnight(addDays(to, 1), tz), days, hourly: days === 1 };
}
const okDay = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

/** The period right before, same length. Kept for callers that want it; reports use compareRange. */
export function previousRange(r: Range, tz = TZ): Range {
  const to = addDays(r.from, -1);
  const from = addDays(to, -(r.days - 1));
  return { from, to, start: zonedMidnight(from, tz), end: r.start, days: r.days, hourly: r.hourly };
}

// ---------- Compare to (Trevor 2026-12-05: compare like Shopify, in real time) ----------

export type CompareMode = "period" | "year" | "year_weekday" | "custom" | "none";
export type CompareInput = { compare?: unknown; compareFrom?: unknown; compareTo?: unknown };
const MODES: CompareMode[] = ["period", "year", "year_weekday", "custom", "none"];

const lastOfMonth = (day: string) => {
  const [y, m] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
/** Same day of the month `n` months away, clamped to that month's last day (Mar 31 − 1 month = Feb 28). */
const addMonths = (day: string, n: number) => {
  const [y, m, d] = day.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
  const last = Number(lastOfMonth(first).slice(8));
  return first.slice(0, 8) + String(Math.min(d, last)).padStart(2, "0");
};
const monthSpan = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7)) + 1;

/**
 * The range to compare against, or null for "No Comparison".
 * - period (default): ranges that start on the 1st of a month (Month/Quarter/Year to Date, Last Month, Last Year…)
 *   compare with the same days that many months earlier (Dec 1–5 → Nov 1–5; Nov → Oct); any other range compares with
 *   the same number of days right before it (Last 7 Days → the 7 days before).
 * - year: the same dates a year earlier. year_weekday: 364 days earlier, so weekdays line up.
 * - custom: compareFrom–compareTo as given.
 * Like Shopify, when this range runs through right now (it includes today), the comparison stops at the same point in
 * time: today until 9:18 AM is compared with yesterday until 9:18 AM, not with all of yesterday. A custom range of a
 * different length is compared whole.
 */
export function compareRange(r: Range, input: CompareInput = {}, now = new Date(), tz = TZ): Range | null {
  let mode: CompareMode = MODES.includes(input.compare as CompareMode) ? (input.compare as CompareMode) : "period";
  if (mode === "none") return null;
  let from: string, to: string;
  if (mode === "custom" && okDay(input.compareFrom) && okDay(input.compareTo)) {
    [from, to] = [input.compareFrom as string, input.compareTo as string].sort();
    const today = localDay(now, tz);
    if (to > today) to = today;
    if (from > to) from = to;
    if (daysBetween(from, to) > 399) from = addDays(to, -399);
  } else if (mode === "year") {
    from = addMonths(r.from, -12);
    to = r.to === lastOfMonth(r.to) ? lastOfMonth(addMonths(r.to, -12)) : addMonths(r.to, -12);
  } else if (mode === "year_weekday") {
    from = addDays(r.from, -364);
    to = addDays(r.to, -364);
  } else {
    mode = "period";
    if (r.days > 1 && r.from.endsWith("-01")) {
      const n = monthSpan(r.from, r.to);
      from = addMonths(r.from, -n);
      to = r.to === lastOfMonth(r.to) ? lastOfMonth(addMonths(r.to, -n)) : addMonths(r.to, -n);
    } else {
      to = addDays(r.from, -1);
      from = addDays(to, -(r.days - 1));
    }
  }
  const days = daysBetween(from, to) + 1;
  const start = zonedMidnight(from, tz);
  let end = zonedMidnight(addDays(to, 1), tz);
  let cut = false;
  if (r.end.getTime() > now.getTime() && (mode !== "custom" || days === r.days)) {
    // Same day number and the same clock time (wall clock, so a daylight-saving change in between doesn't shift it).
    const today = localDay(now, tz);
    const sinceMidnight = now.getTime() - zonedMidnight(today, tz).getTime();
    const until = new Date(zonedMidnight(addDays(from, daysBetween(r.from, today)), tz).getTime() + sinceMidnight);
    if (until < end) (end = until), (cut = true);
  }
  return { from, to, start, end, days, hourly: days === 1, cut };
}

/** What the reports send back about the comparison: its days, and the time it stops at when cut to match now. */
export const compareInfo = (c: Range | null, tz = TZ) =>
  c ? { from: c.from, to: c.to, until: c.cut ? c.end.toISOString() : null, untilLabel: c.cut ? timeLabel(c.end, tz) : null } : null;
const timeLabel = (at: Date, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(at);

/** Bucket keys for a chart: hours of one day, or every day of the range. */
function buckets(r: Range, now: Date, tz: string): string[] {
  if (r.hourly) {
    // Today stops at the current hour, like Shopify; past days show all 24 (a comparison day cut to match now stops there too).
    const hours = r.cut
      ? Math.min(24, Math.max(1, Math.ceil((r.end.getTime() - r.start.getTime()) / 3600_000)))
      : r.from === localDay(now, tz) ? Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(now)) + 1 : 24;
    return Array.from({ length: hours }, (_, h) => `${r.from} ${String(h).padStart(2, "0")}`);
  }
  return Array.from({ length: r.days }, (_, i) => addDays(r.from, i));
}

// ---------- Shared SQL ----------

const num = (v: unknown) => (v == null ? 0 : Number(v));

// Staff + test accounts (SITE_STAFF_EMAILS, SITE_TEST_EMAILS, company-domain emails): core/test-accounts.server.ts.
export const staffIds = (db: PrismaClient, env: NodeJS.ProcessEnv) => testCustomerIds(db, env, { fresh: true });

export const notStaff = (col: Prisma.Sql, ids: string[]) => Prisma.sql`(${col} IS NULL OR NOT (${col} = ANY(${ids}::text[])))`;
export const bucketSql = (col: Prisma.Sql, r: Range, tz: string) =>
  r.hourly
    ? Prisma.sql`to_char((${col} AT TIME ZONE 'UTC') AT TIME ZONE ${tz}, 'YYYY-MM-DD HH24')`
    : Prisma.sql`to_char((${col} AT TIME ZONE 'UTC') AT TIME ZONE ${tz}, 'YYYY-MM-DD')`;

/**
 * Money a customer actually paid: charged top-ups (gift cards included), Pack Pass payments and dollar
 * shipping fees. Trevor, Dec 6 2026: a buyer / paying customer is someone who spent money, not someone who
 * only opened packs with free or bonus Cardbits, so every buyer count, spend average and cohort uses this.
 */
export const paymentsSql = () => Prisma.sql`
  SELECT "customerId", "createdAt", cents FROM "SiteTopup" WHERE status = ANY(${PAID_TOPUP}::text[]) AND cents > 0
  UNION ALL SELECT "customerId", "createdAt", cents FROM "SiteSubscriptionPayment" WHERE cents > 0
  UNION ALL SELECT "customerId", "createdAt", "feeCents" FROM "SiteShipment"
    WHERE "feeKind" = 'USD' AND "feeCents" > 0 AND NOT (status = ANY(${SHIP_DONE}::text[]))`;

/**
 * Likely bots (Trevor, Dec 26 2026: they make the site "seem busier than it is"). Every day 600 to 1,200 visits open
 * one customer's private page (an opening, vault card or shipment) from a new proxy address and leave in the same
 * instant. All of these must be true: a visitor we have never seen, not signed in, no link or ad behind the visit, a
 * private page first, and nothing after it: no second page, and gone before the first "still here" ping.
 * Device, browser, country and VPN are left out on purpose, so a real customer is never dropped for those. The visit
 * itself stays in SiteVisit; reports count it as `bots` instead of as a session. `v` is the SiteVisit alias.
 */
const botSql = (v: string) => Prisma.raw(`(${v}."newVisitor" AND ${v}."customerId" IS NULL AND ${v}.source = 'direct' AND ${v}.pageviews <= 1
  AND ${v}."lastSeenAt" = ${v}."startedAt" AND ${v}."landingPath" ~ '^/(openings|vault|shipments|ship-together/select|rip|orders)/.')`);

/**
 * Every visit in a window, staff left out, with two flags. `bot`: see botSql. `converted`: the signed-in customer
 * paid money (a top-up, a Pack Pass payment or dollar shipping) between the visit's start and 30 minutes after its
 * last page.
 */
function allVisitsSql(start: Date, end: Date, ids: string[]) {
  return Prisma.sql`
    SELECT v.*, ${botSql("v")} AS bot,
      (v."customerId" IS NOT NULL AND EXISTS (
        SELECT 1 FROM (${paymentsSql()}) pay WHERE pay."customerId" = v."customerId"
          AND pay."createdAt" BETWEEN v."startedAt" AND v."lastSeenAt" + interval '30 minutes'
      )) AS converted
    FROM "SiteVisit" v
    WHERE v."startedAt" >= ${start} AND v."startedAt" < ${end}
      AND NOT v.staff
      AND ${notStaff(Prisma.sql`v."customerId"`, ids)}
      AND NOT EXISTS (SELECT 1 FROM "SiteVisit" s WHERE s."visitorId" = v."visitorId" AND s.staff)`;
}

/** The visits reports count as sessions: allVisitsSql without the likely bots. */
export const visitsSql = (start: Date, end: Date, ids: string[]) => Prisma.sql`SELECT * FROM (${allVisitsSql(start, end, ids)}) seen WHERE NOT bot`;

/** Same rule as tried() for one row already loaded. */
const startedPay = (t: { status: string; kind: string; createdAt: Date; checkoutSteps: unknown }) =>
  t.status !== "PENDING" || t.kind !== "CARDBITS" || t.createdAt < SHEET_FROM || !!(t.checkoutSteps as { tap?: string } | null)?.tap;

// ---------- Overview ----------

type Totals = Awaited<ReturnType<typeof totalsFor>>;

async function totalsFor(db: PrismaClient, start: Date, end: Date, ids: string[]) {
  const ns = (col: string) => notStaff(Prisma.raw(col), ids);
  const [topups, ship, club, opens, ledger, buyers, signups, visits] = await Promise.all([
    db.$queryRaw<{ n: bigint; cents: bigint; base: bigint; bonus: bigint; refunds: bigint; refunded_n: bigint; abandoned: bigint; browsed: bigint }[]>`
      SELECT count(*) FILTER (WHERE status = ANY(${PAID_TOPUP}::text[])) n,
             coalesce(sum(cents) FILTER (WHERE status = ANY(${PAID_TOPUP}::text[])), 0) cents,
             coalesce(sum("baseBits") FILTER (WHERE status = ANY(${PAID_TOPUP}::text[])), 0) base,
             coalesce(sum("bonusBits") FILTER (WHERE status = ANY(${PAID_TOPUP}::text[])), 0) bonus,
             coalesce(sum(cents) FILTER (WHERE status = ANY(${REFUNDED_TOPUP}::text[])), 0) refunds,
             count(*) FILTER (WHERE status = ANY(${REFUNDED_TOPUP}::text[])) refunded_n,
             -- People, not rows: tapped Pay (or used the old form), never paid, and haven't paid since.
             count(DISTINCT "customerId") FILTER (WHERE status = 'PENDING' AND "createdAt" < now() - interval '1 hour' AND ${tried('t')} AND NOT ${paidAfter('t')}) abandoned,
             -- Opened Buy Cardbits and closed it without tapping Pay (and haven't paid since).
             count(DISTINCT "customerId") FILTER (WHERE status = 'PENDING' AND "createdAt" < now() - interval '1 hour' AND NOT ${tried('t')} AND NOT ${paidAfter('t')}) browsed
      FROM "SiteTopup" t WHERE "createdAt" >= ${start} AND "createdAt" < ${end} AND ${ns('"customerId"')}`,
    db.$queryRaw<{ n: bigint; usd: bigint; bits: bigint; free: bigint; cards: bigint }[]>`
      SELECT count(*) n,
             coalesce(sum("feeCents") FILTER (WHERE "feeKind" = 'USD'), 0) usd,
             coalesce(sum("feeBits") FILTER (WHERE "feeKind" = 'CARDBITS'), 0) bits,
             count(*) FILTER (WHERE "feeKind" = 'FREE') free,
             coalesce(sum("cardCount"), 0) cards
      FROM "SiteShipment" WHERE "createdAt" >= ${start} AND "createdAt" < ${end}
        AND NOT (status = ANY(${SHIP_DONE}::text[])) AND ${ns('"customerId"')}`,
    db.$queryRaw<{ n: bigint; cents: bigint; refunds: bigint }[]>`
      SELECT count(*) n, coalesce(sum(cents), 0) cents,
             coalesce(sum(cents) FILTER (WHERE status IN ('REFUNDED', 'CHARGEBACK')), 0) refunds
      FROM "SiteSubscriptionPayment" WHERE "createdAt" >= ${start} AND "createdAt" < ${end} AND ${ns('"customerId"')}`,
    db.$queryRaw<{ n: bigint; bits: bigint }[]>`
      SELECT count(*) n, coalesce(sum("priceBits"), 0) bits
      FROM "SiteOpening" WHERE "createdAt" >= ${start} AND "createdAt" < ${end} AND NOT demo AND ${ns('"customerId"')}`,
    db.$queryRaw<{ kind: string; n: bigint; bits: bigint }[]>`
      SELECT kind, count(*) n, coalesce(sum(delta), 0) bits
      FROM "SiteLedger" WHERE "createdAt" >= ${start} AND "createdAt" < ${end} AND ${ns('"customerId"')}
      GROUP BY kind`,
    db.$queryRaw<{ buyers: bigint; repeat_buyers: bigint }[]>`
      WITH p AS (${paymentsSql()}), b AS (SELECT DISTINCT "customerId" FROM p WHERE "createdAt" >= ${start} AND "createdAt" < ${end} AND ${ns('"customerId"')})
      SELECT count(*) buyers,
             count(*) FILTER (WHERE EXISTS (SELECT 1 FROM p WHERE p."customerId" = b."customerId" AND p."createdAt" < ${start})) repeat_buyers
      FROM b`,
    db.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) n FROM "SiteCustomer" WHERE "createdAt" >= ${start} AND "createdAt" < ${end} AND ${ns("id")}`,
    db.$queryRaw<{ sessions: bigint; visitors: bigint; converted: bigint; bots: bigint }[]>`
      WITH v AS (${allVisitsSql(start, end, ids)})
      SELECT count(*) FILTER (WHERE NOT bot) sessions, count(DISTINCT "visitorId") FILTER (WHERE NOT bot) visitors,
             count(*) FILTER (WHERE converted) converted, count(*) FILTER (WHERE bot) bots FROM v`,
  ]);
  const t = topups[0];
  const k = Object.fromEntries(ledger.map((l) => [l.kind, { n: num(l.n), bits: num(l.bits) }]));
  const kind = (name: string) => k[name] ?? { n: 0, bits: 0 };
  const grossCents = num(t.cents) + num(ship[0].usd) + num(club[0].cents);
  const refundCents = num(t.refunds) + num(club[0].refunds);
  const packs = { n: num(opens[0].n), bits: num(opens[0].bits) };
  const singles = { n: kind("SINGLE").n, bits: -kind("SINGLE").bits };
  const shipments = num(ship[0].n);
  const orders = packs.n + singles.n + shipments;
  const sessions = num(visits[0].sessions);
  return {
    grossCents,
    refundCents,
    netCents: grossCents - refundCents,
    topups: { n: num(t.n), cents: num(t.cents), paidBits: num(t.base), bonusBits: num(t.bonus), avgCents: num(t.n) ? Math.round(num(t.cents) / num(t.n)) : 0, refunded: num(t.refunded_n), abandoned: num(t.abandoned), browsed: num(t.browsed) },
    shipping: { n: shipments, usdCents: num(ship[0].usd), bits: num(ship[0].bits), free: num(ship[0].free), cards: num(ship[0].cards) },
    club: { n: num(club[0].n), cents: num(club[0].cents) },
    orders,
    packs,
    singles,
    spentBits: packs.bits + singles.bits + -kind("SHIPPING").bits,
    buybacks: { n: kind("BUYBACK").n, bits: kind("BUYBACK").bits },
    rewardsBits: kind("REWARD").bits,
    bonusBits: kind("BONUS").bits,
    adjustBits: kind("ADJUST").bits,
    clawbackBits: kind("REFUND").bits + kind("CHARGEBACK").bits,
    customers: { signups: num(signups[0].n), buyers: num(buyers[0].buyers), returning: num(buyers[0].repeat_buyers) },
    returningRate: num(buyers[0].buyers) ? num(buyers[0].repeat_buyers) / num(buyers[0].buyers) : 0,
    sessions,
    visitors: num(visits[0].visitors),
    converted: num(visits[0].converted),
    conversionRate: sessions ? num(visits[0].converted) / sessions : 0,
    bots: num(visits[0].bots),
  };
}

async function seriesFor(db: PrismaClient, r: Range, ids: string[], tz: string, now = new Date()) {
  const b = (col: string) => bucketSql(Prisma.raw(col), r, tz);
  const ns = (col: string) => notStaff(Prisma.raw(col), ids);
  const [sales, orders, visits] = await Promise.all([
    db.$queryRaw<{ k: string; cents: bigint }[]>`
      SELECT k, sum(cents) cents FROM (
        SELECT ${b('"createdAt"')} k, cents FROM "SiteTopup"
          WHERE status = ANY(${PAID_TOPUP}::text[]) AND "createdAt" >= ${r.start} AND "createdAt" < ${r.end} AND ${ns('"customerId"')}
        UNION ALL SELECT ${b('"createdAt"')} k, "feeCents" FROM "SiteShipment"
          WHERE "feeKind" = 'USD' AND NOT (status = ANY(${SHIP_DONE}::text[])) AND "createdAt" >= ${r.start} AND "createdAt" < ${r.end} AND ${ns('"customerId"')}
        UNION ALL SELECT ${b('"createdAt"')} k, cents FROM "SiteSubscriptionPayment"
          WHERE "createdAt" >= ${r.start} AND "createdAt" < ${r.end} AND ${ns('"customerId"')}
      ) x GROUP BY k`,
    db.$queryRaw<{ k: string; n: bigint; bits: bigint }[]>`
      SELECT k, count(*) n, sum(bits) bits FROM (
        SELECT ${b('"createdAt"')} k, "priceBits" bits FROM "SiteOpening"
          WHERE NOT demo AND "createdAt" >= ${r.start} AND "createdAt" < ${r.end} AND ${ns('"customerId"')}
        UNION ALL SELECT ${b('"createdAt"')} k, -delta FROM "SiteLedger"
          WHERE kind = 'SINGLE' AND "createdAt" >= ${r.start} AND "createdAt" < ${r.end} AND ${ns('"customerId"')}
        UNION ALL SELECT ${b('"createdAt"')} k, 0 FROM "SiteShipment"
          WHERE NOT (status = ANY(${SHIP_DONE}::text[])) AND "createdAt" >= ${r.start} AND "createdAt" < ${r.end} AND ${ns('"customerId"')}
      ) x GROUP BY k`,
    db.$queryRaw<{ k: string; sessions: bigint; visitors: bigint; converted: bigint; bots: bigint }[]>`
      WITH v AS (${allVisitsSql(r.start, r.end, ids)})
      SELECT ${b('"startedAt"')} k, count(*) FILTER (WHERE NOT bot) sessions, count(DISTINCT "visitorId") FILTER (WHERE NOT bot) visitors,
             count(*) FILTER (WHERE converted) converted, count(*) FILTER (WHERE bot) bots
      FROM v GROUP BY 1`,
  ]);
  const by = <T extends { k: string }>(rows: T[]) => new Map(rows.map((x) => [x.k, x]));
  const s = by(sales), o = by(orders), v = by(visits);
  return buckets(r, now, tz).map((k) => ({
    k,
    cents: num(s.get(k)?.cents),
    orders: num(o.get(k)?.n),
    spentBits: num(o.get(k)?.bits),
    sessions: num(v.get(k)?.sessions),
    visitors: num(v.get(k)?.visitors),
    converted: num(v.get(k)?.converted),
    bots: num(v.get(k)?.bots),
  }));
}

export type AnalyticsDeps = { now?: Date; env?: NodeJS.ProcessEnv; tz?: string; range?: Range };
export type ReportInput = { from?: unknown; to?: unknown } & CompareInput;

/** This report's range and the range it is compared with (none when deps.range is given: that is a comparison run). */
export function rangesFor(input: ReportInput, deps: AnalyticsDeps) {
  const tz = deps.tz ?? TZ;
  const now = deps.now ?? new Date();
  const r = deps.range ?? parseRange(input.from, input.to, now, tz);
  return { tz, now, r, c: deps.range ? null : compareRange(r, input, now, tz) };
}

/**
 * Runs a report for its range and, unless "No Comparison", again for the comparison range, so every tab can show
 * changes. `previous` is the whole report for the comparison range.
 */
async function withCompare<T extends object>(input: ReportInput, deps: AnalyticsDeps, run: (d: AnalyticsDeps) => Promise<T>) {
  const { tz, r, c } = rangesFor(input, deps);
  const [current, previous] = await Promise.all([run({ ...deps, range: r }), c ? run({ ...deps, range: c }) : Promise.resolve(null)]);
  return { ...current, previousRange: compareInfo(c, tz), previous };
}

export async function overview(db: PrismaClient, input: ReportInput, deps: AnalyticsDeps = {}) {
  const { tz, r, c: p } = rangesFor(input, deps);
  const ids = await staffIds(db, deps.env ?? process.env);
  const [current, previous, series, previousSeries, topPacks] = await Promise.all([
    totalsFor(db, r.start, r.end, ids),
    p ? totalsFor(db, p.start, p.end, ids) : Promise.resolve(null),
    seriesFor(db, r, ids, tz, deps.now),
    p ? seriesFor(db, p, ids, tz, deps.now) : Promise.resolve(null),
    db.$queryRaw<{ id: string; title: string | null; n: bigint; bits: bigint }[]>`
      SELECT o."packId" id, max(p.title) title, count(*) n, coalesce(sum(o."priceBits"), 0) bits
      FROM "SiteOpening" o LEFT JOIN "SitePack" p ON p.id = o."packId"
      WHERE NOT o.demo AND o."createdAt" >= ${r.start} AND o."createdAt" < ${r.end} AND ${notStaff(Prisma.sql`o."customerId"`, ids)}
      GROUP BY o."packId" ORDER BY n DESC LIMIT 10`,
  ]);
  return {
    range: { from: r.from, to: r.to, days: r.days, hourly: r.hourly, tz },
    previousRange: compareInfo(p, tz),
    current,
    previous,
    series,
    previousSeries,
    topPacks: topPacks.map((x) => ({ id: x.id, title: x.title ?? x.id, n: num(x.n), bits: num(x.bits) })),
  };
}

export type OverviewReport = Awaited<ReturnType<typeof overview>>;
export type { Totals };

// ---------- Live view ----------

const dayStats = (from: string, t: Totals) => ({
  from, grossCents: t.grossCents, orders: t.orders, sessions: t.sessions, visitors: t.visitors, conversionRate: t.conversionRate, signups: t.customers.signups, bots: t.bots,
});

export async function live(db: PrismaClient, deps: AnalyticsDeps = {}) {
  const tz = deps.tz ?? TZ;
  const now = deps.now ?? new Date();
  const ids = await staffIds(db, deps.env ?? process.env);
  const since = new Date(now.getTime() - LIVE_MS);
  const today = parseRange(localDay(now, tz), localDay(now, tz), now, tz);
  const yday = compareRange(today, { compare: "period" }, now, tz)!; // yesterday up to this time of day
  const hour = new Date(now.getTime() - 3600_000);
  const half = new Date(now.getTime() - 30 * 60_000);
  const liveV = (bots = false) => Prisma.sql`
    SELECT v.* FROM "SiteVisit" v
    WHERE v."lastSeenAt" >= ${since} AND ${bots ? Prisma.empty : Prisma.sql`NOT`} ${botSql("v")} AND NOT v.staff AND ${notStaff(Prisma.sql`v."customerId"`, ids)}
      AND NOT EXISTS (SELECT 1 FROM "SiteVisit" s WHERE s."visitorId" = v."visitorId" AND s.staff)`;
  const group = (col: string, limit = 8) =>
    db.$queryRaw<{ key: string | null; n: bigint }[]>`
      WITH v AS (${liveV()}) SELECT ${Prisma.raw(col)} key, count(*) n FROM v GROUP BY 1 ORDER BY n DESC LIMIT ${limit}`;
  const ns = (col: string) => notStaff(Prisma.raw(col), ids);
  const [count, bots, pages, sources, devices, places, minutes, todayTotals, ydayTotals, checkout, feedTopups, feedOpens, feedLedger, feedShip, feedSignups] = await Promise.all([
    db.$queryRaw<{ n: bigint; signed: bigint }[]>`WITH v AS (${liveV()}) SELECT count(*) n, count(*) FILTER (WHERE "customerId" IS NOT NULL) signed FROM v`,
    db.$queryRaw<{ n: bigint }[]>`WITH v AS (${liveV(true)}) SELECT count(*) n FROM v`,
    group(`"exitPath"`, 10),
    group(`source`),
    group(`device`),
    group(`coalesce(region || ', ' || country, country)`),
    db.$queryRaw<{ m: string; n: bigint }[]>`
      SELECT to_char(date_trunc('minute', pv."createdAt"), 'YYYY-MM-DD"T"HH24:MI') m, count(DISTINCT pv."visitId") n
      FROM "SitePageView" pv JOIN "SiteVisit" v ON v.id = pv."visitId"
      WHERE pv."createdAt" >= ${half} AND NOT ${botSql("v")} AND NOT v.staff AND ${notStaff(Prisma.sql`v."customerId"`, ids)}
      GROUP BY 1`,
    totalsFor(db, today.start, today.end, ids),
    totalsFor(db, yday.start, yday.end, ids),
    db.$queryRaw<{ pending: bigint; opened: bigint; paid: bigint }[]>`
      SELECT count(*) FILTER (WHERE status = 'PENDING' AND ${tried('t')}) pending,
             count(DISTINCT "customerId") FILTER (WHERE status = 'PENDING' AND NOT ${tried('t')}) opened,
             count(*) FILTER (WHERE status = ANY(${PAID_TOPUP}::text[])) paid
      FROM "SiteTopup" t WHERE "createdAt" >= ${half} AND ${ns('"customerId"')}`,
    db.siteTopup.findMany({ where: { createdAt: { gte: hour }, customerId: { notIn: ids } }, orderBy: { createdAt: "desc" }, take: 20 }),
    db.siteOpening.findMany({ where: { createdAt: { gte: hour }, demo: false, customerId: { notIn: ids } }, orderBy: { createdAt: "desc" }, take: 20 }),
    db.siteLedger.findMany({ where: { createdAt: { gte: hour }, kind: { in: ["SINGLE", "BUYBACK"] }, customerId: { notIn: ids } }, orderBy: { createdAt: "desc" }, take: 20 }),
    db.siteShipment.findMany({ where: { createdAt: { gte: hour }, status: { notIn: SHIP_DONE }, customerId: { notIn: ids } }, orderBy: { createdAt: "desc" }, take: 20 }),
    db.siteCustomer.findMany({ where: { createdAt: { gte: hour }, id: { notIn: ids } }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, createdAt: true } }),
  ]);
  const packs = new Map((await db.sitePack.findMany({ select: { id: true, title: true } })).map((p) => [p.id, p.title]));
  type Event = { at: string; kind: string; label: string; customerId: string; cents?: number; bits?: number };
  const feed: Event[] = [
    ...feedTopups.map((t) => ({
      at: t.createdAt.toISOString(),
      kind: t.status === "PENDING" ? "checkout" : "topup",
      label: t.status !== "PENDING" ? "Bought Cardbits" : startedPay(t) ? "Tapped Pay, not paid yet" : "Opened Buy Cardbits",
      customerId: t.customerId,
      cents: t.cents,
      bits: t.baseBits + t.bonusBits,
    })),
    ...feedOpens.map((o) => ({ at: o.createdAt.toISOString(), kind: "pack", label: `Opened ${packs.get(o.packId) ?? o.packId}`, customerId: o.customerId, bits: o.priceBits })),
    ...feedLedger.map((l) => ({
      at: l.createdAt.toISOString(),
      kind: l.kind === "SINGLE" ? "single" : "buyback",
      label: l.kind === "SINGLE" ? "Bought a single" : "Sold a card back",
      customerId: l.customerId,
      bits: Math.abs(l.delta),
    })),
    ...feedShip.map((s) => ({ at: s.createdAt.toISOString(), kind: "ship", label: `Asked to ship ${s.cardCount} card${s.cardCount === 1 ? "" : "s"}`, customerId: s.customerId, cents: s.feeCents || undefined, bits: s.feeBits || undefined })),
    ...feedSignups.map((c) => ({ at: c.createdAt.toISOString(), kind: "signup", label: "Created an account", customerId: c.id })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 40);
  const emails = new Map(
    (await db.siteCustomer.findMany({ where: { id: { in: [...new Set(feed.map((f) => f.customerId))] } }, select: { id: true, email: true } })).map((c) => [c.id, c.email]),
  );
  const minuteMap = new Map(minutes.map((m) => [m.m, num(m.n)]));
  const perMinute = Array.from({ length: 30 }, (_, i) => {
    const t = new Date(Math.floor(now.getTime() / 60_000) * 60_000 - (29 - i) * 60_000);
    return { m: t.toISOString().slice(0, 16), n: minuteMap.get(t.toISOString().slice(0, 16)) ?? 0 };
  });
  const rows = (x: { key: string | null; n: bigint }[]) => x.map((r) => ({ key: r.key ?? "Unknown", n: num(r.n) }));
  return {
    at: now.toISOString(),
    windowMinutes: LIVE_MS / 60_000,
    visitors: num(count[0].n),
    signedIn: num(count[0].signed),
    bots: num(bots[0].n),
    pages: rows(pages),
    sources: rows(sources),
    devices: rows(devices),
    places: rows(places),
    perMinute,
    checkout: { pending: num(checkout[0].pending), opened: num(checkout[0].opened), paid: num(checkout[0].paid) },
    today: dayStats(today.from, todayTotals),
    // Same totals for yesterday up to this time of day, so Live compares like Shopify.
    yesterday: { ...dayStats(yday.from, ydayTotals), until: yday.end.toISOString(), untilLabel: timeLabel(yday.end, tz) },
    feed: feed.map((f) => ({ ...f, email: emails.get(f.customerId) ?? null })),
  };
}

// ---------- Traffic ----------

export async function traffic(db: PrismaClient, input: ReportInput, deps: AnalyticsDeps = {}) {
  const { tz, r, c: p } = rangesFor(input, deps);
  const ids = await staffIds(db, deps.env ?? process.env);
  const V = visitsSql(r.start, r.end, ids);
  const totals = (start: Date, end: Date) =>
    db.$queryRaw<{ sessions: bigint; visitors: bigint; pageviews: bigint; bounces: bigint; seconds: number | null; fresh: bigint; converted: bigint; bots: bigint }[]>`
      WITH a AS (${allVisitsSql(start, end, ids)}), v AS (SELECT * FROM a WHERE NOT bot)
      SELECT count(*) sessions, count(DISTINCT "visitorId") visitors, coalesce(sum(pageviews), 0) pageviews,
             count(*) FILTER (WHERE pageviews <= 1) bounces,
             avg(extract(epoch FROM ("lastSeenAt" - "startedAt")))::float8 seconds,
             count(*) FILTER (WHERE "newVisitor") fresh,
             count(*) FILTER (WHERE converted) converted,
             (SELECT count(*) FROM a WHERE bot) bots
      FROM v`;
  const breakdown = (col: string, limit = 15, where = "TRUE") =>
    db.$queryRaw<{ key: string | null; sessions: bigint; visitors: bigint; converted: bigint; pageviews: bigint }[]>`
      WITH v AS (${V})
      SELECT ${Prisma.raw(col)} key, count(*) sessions, count(DISTINCT "visitorId") visitors,
             count(*) FILTER (WHERE converted) converted, coalesce(sum(pageviews), 0) pageviews
      FROM v WHERE ${Prisma.raw(where)} GROUP BY 1 ORDER BY sessions DESC LIMIT ${limit}`;
  const [cur, prev, series, sources, referrers, campaigns, devices, browsers, oses, countries, regions, landing, pages] = await Promise.all([
    totals(r.start, r.end),
    p ? totals(p.start, p.end) : Promise.resolve(null),
    seriesFor(db, r, ids, tz, deps.now),
    breakdown("source", 12),
    breakdown(`coalesce("sourceName", "referrerHost")`, 15, `source <> 'direct'`),
    breakdown(`concat_ws(' / ', coalesce("utmSource", '—'), coalesce("utmMedium", '—'), coalesce("utmCampaign", '—'))`, 15, `"utmSource" IS NOT NULL OR "utmMedium" IS NOT NULL OR "utmCampaign" IS NOT NULL`),
    breakdown("device", 5),
    breakdown("browser", 8),
    breakdown("os", 8),
    breakdown("country", 12),
    breakdown("region", 15, `country = 'US'`),
    breakdown(`"landingPath"`, 15),
    db.$queryRaw<{ key: string; views: bigint; visits: bigint }[]>`
      WITH v AS (${V})
      SELECT pv.path key, count(*) views, count(DISTINCT pv."visitId") visits
      FROM "SitePageView" pv JOIN v ON v.id = pv."visitId"
      GROUP BY pv.path ORDER BY views DESC LIMIT 20`,
  ]);
  const t = (x: (typeof cur)[number]) => {
    const sessions = num(x.sessions);
    return {
      sessions,
      visitors: num(x.visitors),
      pageviews: num(x.pageviews),
      bounceRate: sessions ? num(x.bounces) / sessions : 0,
      avgSeconds: Math.round(x.seconds ?? 0),
      newVisitorRate: sessions ? num(x.fresh) / sessions : 0,
      converted: num(x.converted),
      conversionRate: sessions ? num(x.converted) / sessions : 0,
      pagesPerSession: sessions ? num(x.pageviews) / sessions : 0,
      bots: num(x.bots),
    };
  };
  const rows = (x: Awaited<ReturnType<typeof breakdown>>) =>
    x.map((row) => ({ key: row.key ?? "Unknown", sessions: num(row.sessions), visitors: num(row.visitors), converted: num(row.converted), pageviews: num(row.pageviews) }));
  return {
    range: { from: r.from, to: r.to, days: r.days, hourly: r.hourly, tz },
    previousRange: compareInfo(p, tz),
    current: t(cur[0]),
    previous: prev ? t(prev[0]) : null,
    series: series.map(({ k, sessions, visitors, converted, bots }) => ({ k, sessions, visitors, converted, bots })),
    sources: rows(sources),
    referrers: rows(referrers),
    campaigns: rows(campaigns),
    devices: rows(devices),
    browsers: rows(browsers),
    os: rows(oses),
    countries: rows(countries),
    regions: rows(regions),
    landing: rows(landing),
    pages: pages.map((x) => ({ key: x.key, views: num(x.views), visits: num(x.visits) })),
  };
}

// ---------- Funnel (stage 2) ----------

/**
 * Two funnels. Sessions: visit → signed in → started a Cardbits checkout → paid (money during the
 * visit, see paymentsSql). Accounts: new accounts in the range → spent money → opened a pack after
 * paying → paid again (2+ payments), counted up to the end of the range.
 */
export async function funnel(db: PrismaClient, input: ReportInput, deps: AnalyticsDeps = {}) {
  const { tz, r, c: p } = rangesFor(input, deps);
  const ids = await staffIds(db, deps.env ?? process.env);
  const sessionSteps = (start: Date, end: Date) =>
    db.$queryRaw<{ sessions: bigint; signed: bigint; checkout: bigint; bought: bigint; bots: bigint }[]>`
      WITH a AS (${allVisitsSql(start, end, ids)}), v AS (SELECT * FROM a WHERE NOT bot)
      SELECT count(*) sessions,
             count(*) FILTER (WHERE "customerId" IS NOT NULL) signed,
             count(*) FILTER (WHERE "customerId" IS NOT NULL AND EXISTS (
               SELECT 1 FROM "SiteTopup" t WHERE t."customerId" = v."customerId" AND ${tried('t')}
                 AND t."createdAt" BETWEEN v."startedAt" AND v."lastSeenAt" + interval '30 minutes')) checkout,
             count(*) FILTER (WHERE converted) bought,
             (SELECT count(*) FROM a WHERE bot) bots
      FROM v`;
  const accountSteps = (start: Date, end: Date) =>
    db.$queryRaw<{ accounts: bigint; topped: bigint; opened: bigint; again: bigint }[]>`
      WITH c AS (SELECT id FROM "SiteCustomer" WHERE "createdAt" >= ${start} AND "createdAt" < ${end} AND ${notStaff(Prisma.sql`id`, ids)}),
      p AS (SELECT "customerId", "createdAt" FROM (${paymentsSql()}) pay WHERE "createdAt" < ${end}),
      f AS (SELECT "customerId", min("createdAt") first FROM p GROUP BY 1)
      SELECT count(*) accounts,
             count(*) FILTER (WHERE EXISTS (SELECT 1 FROM f WHERE f."customerId" = c.id)) topped,
             count(*) FILTER (WHERE EXISTS (SELECT 1 FROM f JOIN "SiteOpening" o ON o."customerId" = f."customerId"
                                            WHERE f."customerId" = c.id AND NOT o.demo AND o."createdAt" >= f.first AND o."createdAt" < ${end})) opened,
             count(*) FILTER (WHERE (SELECT count(*) FROM p WHERE p."customerId" = c.id) >= 2) again
      FROM c`;
  const [s, sp, a, ap, abandoned] = await Promise.all([
    sessionSteps(r.start, r.end),
    p ? sessionSteps(p.start, p.end) : Promise.resolve(null),
    accountSteps(r.start, r.end),
    p ? accountSteps(p.start, p.end) : Promise.resolve(null),
    db.$queryRaw<{ id: string; createdAt: Date; cents: number; baseBits: number; bonusBits: number; email: string; paidLater: boolean }[]>`
      SELECT t.id, t."createdAt", t.cents, t."baseBits", t."bonusBits", c.email,
             EXISTS (SELECT 1 FROM "SiteTopup" t2 WHERE t2."customerId" = t."customerId" AND t2.status = ANY(${PAID_TOPUP}::text[]) AND t2."createdAt" > t."createdAt") "paidLater"
      FROM "SiteTopup" t JOIN "SiteCustomer" c ON c.id = t."customerId"
      WHERE t.status = 'PENDING' AND t."createdAt" < now() - interval '1 hour' AND ${tried('t')}
        AND t."createdAt" >= ${r.start} AND t."createdAt" < ${r.end} AND ${notStaff(Prisma.sql`t."customerId"`, ids)}
      ORDER BY t."createdAt" DESC LIMIT 100`,
  ]);
  const sess = (x: (typeof s)[number]) => [
    { step: "Sessions", n: num(x.sessions) },
    { step: "Signed In", n: num(x.signed) },
    { step: "Tapped Pay", n: num(x.checkout) },
    { step: "Paid", n: num(x.bought) },
  ];
  const acct = (x: (typeof a)[number]) => [
    { step: "New Accounts", n: num(x.accounts) },
    { step: "Spent Money", n: num(x.topped) },
    { step: "Opened a Pack After Paying", n: num(x.opened) },
    { step: "Paid Again", n: num(x.again) },
  ];
  return {
    range: { from: r.from, to: r.to, days: r.days, hourly: r.hourly, tz },
    previousRange: compareInfo(p, tz),
    sessions: sess(s[0]),
    previousSessions: sp ? sess(sp[0]) : null,
    bots: num(s[0].bots),
    accounts: acct(a[0]),
    previousAccounts: ap ? acct(ap[0]) : null,
    abandoned: abandoned.map((t) => ({ id: t.id, at: t.createdAt.toISOString(), cents: t.cents, bits: t.baseBits + t.bonusBits, email: t.email, paidLater: t.paidLater })),
  };
}

// ---------- Sales reports (stage 2) ----------

/** Sales by day, by product, top-ups by tier, top-ups by billing state (tax), refunds, and the Cardbits owed to customers. */
export function sales(db: PrismaClient, input: ReportInput, deps: AnalyticsDeps = {}) {
  return withCompare(input, deps, (d) => salesFor(db, d));
}
async function salesFor(db: PrismaClient, deps: AnalyticsDeps) {
  const tz = deps.tz ?? TZ;
  const r = deps.range!;
  const ids = await staffIds(db, deps.env ?? process.env);
  const ns = (col: string) => notStaff(Prisma.raw(col), ids);
  const day = (col: string) => bucketSql(Prisma.raw(col), { ...r, hourly: false }, tz);
  const inR = (col: string) => Prisma.sql`${Prisma.raw(col)} >= ${r.start} AND ${Prisma.raw(col)} < ${r.end}`;
  const [daily, packs, ledger, tiers, states, ship, refunds, owed] = await Promise.all([
    db.$queryRaw<{ k: string; topups: bigint; topup_cents: bigint; paid_bits: bigint; bonus_bits: bigint; refund_cents: bigint }[]>`
      SELECT ${day('"createdAt"')} k, count(*) topups, coalesce(sum(cents), 0) topup_cents,
             coalesce(sum("baseBits"), 0) paid_bits, coalesce(sum("bonusBits"), 0) bonus_bits,
             coalesce(sum(cents) FILTER (WHERE status = ANY(${REFUNDED_TOPUP}::text[])), 0) refund_cents
      FROM "SiteTopup" WHERE status = ANY(${PAID_TOPUP}::text[]) AND ${inR('"createdAt"')} AND ${ns('"customerId"')}
      GROUP BY 1`,
    db.$queryRaw<{ id: string; title: string | null; n: bigint; bits: bigint; buyers: bigint }[]>`
      SELECT o."packId" id, max(p.title) title, count(*) n, coalesce(sum(o."priceBits"), 0) bits, count(DISTINCT o."customerId") FILTER (WHERE EXISTS (
               SELECT 1 FROM (${paymentsSql()}) pay WHERE pay."customerId" = o."customerId" AND pay."createdAt" < ${r.end})) buyers
      FROM "SiteOpening" o LEFT JOIN "SitePack" p ON p.id = o."packId"
      WHERE NOT o.demo AND ${inR('o."createdAt"')} AND ${notStaff(Prisma.sql`o."customerId"`, ids)}
      GROUP BY o."packId" ORDER BY bits DESC`,
    db.$queryRaw<{ k: string; kind: string; n: bigint; bits: bigint }[]>`
      SELECT ${day('"createdAt"')} k, kind, count(*) n, coalesce(sum(delta), 0) bits
      FROM "SiteLedger" WHERE ${inR('"createdAt"')} AND ${ns('"customerId"')} GROUP BY 1, 2`,
    db.$queryRaw<{ cents: number; n: bigint; paid_bits: bigint; bonus_bits: bigint }[]>`
      SELECT cents, count(*) n, coalesce(sum("baseBits"), 0) paid_bits, coalesce(sum("bonusBits"), 0) bonus_bits
      FROM "SiteTopup" WHERE status = ANY(${PAID_TOPUP}::text[]) AND ${inR('"createdAt"')} AND ${ns('"customerId"')}
      GROUP BY cents ORDER BY cents`,
    db.$queryRaw<{ state: string; n: bigint; cents: bigint; refund_cents: bigint }[]>`
      SELECT "billingState" state, count(*) n, coalesce(sum(cents), 0) cents,
             coalesce(sum(cents) FILTER (WHERE status = ANY(${REFUNDED_TOPUP}::text[])), 0) refund_cents
      FROM "SiteTopup" WHERE status = ANY(${PAID_TOPUP}::text[]) AND ${inR('"createdAt"')} AND ${ns('"customerId"')}
      GROUP BY 1 ORDER BY cents DESC`,
    db.$queryRaw<{ k: string; kind: string; n: bigint; cents: bigint; bits: bigint; postage: bigint }[]>`
      SELECT ${day('"createdAt"')} k, "feeKind" kind, count(*) n, coalesce(sum("feeCents"), 0) cents, coalesce(sum("feeBits"), 0) bits,
             coalesce(sum("postageCents"), 0) postage
      FROM "SiteShipment" WHERE NOT (status = ANY(${SHIP_DONE}::text[])) AND ${inR('"createdAt"')} AND ${ns('"customerId"')}
      GROUP BY 1, 2`,
    db.$queryRaw<{ id: string; at: Date; status: string; cents: number; clawed: number; owed: number; email: string }[]>`
      SELECT t.id, t."updatedAt" at, t.status, t.cents, t."clawedBits" clawed, t."owedBits" owed, c.email
      FROM "SiteTopup" t JOIN "SiteCustomer" c ON c.id = t."customerId"
      WHERE t.status = ANY(${REFUNDED_TOPUP.concat("CHARGEBACK_WON")}::text[]) AND t."updatedAt" >= ${r.start} AND t."updatedAt" < ${r.end}
        AND ${notStaff(Prisma.sql`t."customerId"`, ids)}
      ORDER BY t."updatedAt" DESC LIMIT 100`,
    db.$queryRaw<{ total: bigint; holders: bigint }[]>`
      SELECT coalesce(sum(balance), 0) total, count(*) FILTER (WHERE balance > 0) holders FROM "SiteWallet" WHERE ${ns('"customerId"')}`,
  ]);
  type DayRow = { topups: number; topupCents: number; paidBits: number; bonusBits: number; refundCents: number; shipCents: number; packBits: number; packs: number; singleBits: number; singles: number; shipBits: number; buybackBits: number; rewardBits: number };
  const byDay = new Map<string, DayRow>();
  const row = (k: string) => {
    let v = byDay.get(k);
    if (!v) byDay.set(k, (v = { topups: 0, topupCents: 0, paidBits: 0, bonusBits: 0, refundCents: 0, shipCents: 0, packBits: 0, packs: 0, singleBits: 0, singles: 0, shipBits: 0, buybackBits: 0, rewardBits: 0 }));
    return v;
  };
  for (const d of daily) Object.assign(row(d.k), { topups: num(d.topups), topupCents: num(d.topup_cents), paidBits: num(d.paid_bits), bonusBits: num(d.bonus_bits), refundCents: num(d.refund_cents) });
  for (const l of ledger) {
    const v = row(l.k);
    if (l.kind === "PACK") (v.packBits += -num(l.bits)), (v.packs += num(l.n));
    if (l.kind === "SINGLE") (v.singleBits += -num(l.bits)), (v.singles += num(l.n));
    if (l.kind === "SHIPPING") v.shipBits += -num(l.bits);
    if (l.kind === "BUYBACK") v.buybackBits += num(l.bits);
    if (l.kind === "REWARD") v.rewardBits += num(l.bits);
  }
  for (const s of ship) if (s.kind === "USD") row(s.k).shipCents += num(s.cents);
  const days = Array.from({ length: r.days }, (_, i) => {
    const k = localDay(new Date(r.start.getTime() + i * 864e5 + 12 * 3600e3), tz);
    const v = byDay.get(k) ?? row(k);
    return { day: k, ...v, netCents: v.topupCents + v.shipCents - v.refundCents };
  });
  const shipKinds: Record<string, { n: number; cents: number; bits: number; postage: number }> = {};
  for (const s of ship) {
    const v = (shipKinds[s.kind] ??= { n: 0, cents: 0, bits: 0, postage: 0 });
    v.n += num(s.n), v.cents += num(s.cents), v.bits += num(s.bits), v.postage += num(s.postage);
  }
  const sum = (kind: string) => ledger.filter((l) => l.kind === kind).reduce((a, l) => ({ n: a.n + num(l.n), bits: a.bits + num(l.bits) }), { n: 0, bits: 0 });
  return {
    range: { from: r.from, to: r.to, days: r.days, hourly: false, tz },
    days,
    products: [
      ...packs.map((p) => ({ key: p.title ?? p.id, kind: "pack", n: num(p.n), bits: num(p.bits), buyers: num(p.buyers) })),
      { key: "Singles", kind: "single", n: sum("SINGLE").n, bits: -sum("SINGLE").bits, buyers: null },
      { key: "Shipping (Cardbits)", kind: "shipping", n: shipKinds.CARDBITS?.n ?? 0, bits: shipKinds.CARDBITS?.bits ?? 0, buyers: null },
    ],
    shipping: Object.entries(shipKinds).map(([kind, v]) => ({ kind, ...v })),
    tiers: tiers.map((t) => ({ cents: t.cents, n: num(t.n), paidBits: num(t.paid_bits), bonusBits: num(t.bonus_bits) })),
    states: states.map((s) => ({ state: s.state, n: num(s.n), cents: num(s.cents), refundCents: num(s.refund_cents), netCents: num(s.cents) - num(s.refund_cents) })),
    refunds: refunds.map((x) => ({ id: x.id, at: x.at.toISOString(), status: x.status, cents: x.cents, clawedBits: x.clawed, owedBits: x.owed, email: x.email })),
    outstanding: { bits: num(owed[0].total), holders: num(owed[0].holders) },
  };
}

// ---------- Customers (stage 2) ----------

/**
 * New vs returning buyers, signups by method, top spenders, lifetime value and weekly cohort retention.
 * A buyer is a paying customer (paymentsSql): opening packs with free or bonus Cardbits alone doesn't count.
 */
export function customers(db: PrismaClient, input: ReportInput, deps: AnalyticsDeps = {}) {
  return withCompare(input, deps, (d) => customersFor(db, d));
}
async function customersFor(db: PrismaClient, deps: AnalyticsDeps) {
  const tz = deps.tz ?? TZ;
  const r = deps.range!;
  const ids = await staffIds(db, deps.env ?? process.env);
  const ns = (col: string) => notStaff(Prisma.raw(col), ids);
  const purchases = paymentsSql();
  const inR = (col: string) => Prisma.sql`${Prisma.raw(col)} >= ${r.start} AND ${Prisma.raw(col)} < ${r.end}`;
  const [methods, buyers, top, ltv, cohorts] = await Promise.all([
    db.$queryRaw<{ method: string | null; n: bigint }[]>`
      SELECT "signupMethod" method, count(*) n FROM "SiteCustomer"
      WHERE "createdAt" >= ${r.start} AND "createdAt" < ${r.end} AND ${ns("id")} GROUP BY 1 ORDER BY n DESC`,
    db.$queryRaw<{ fresh: bigint; repeat_n: bigint; fresh_cents: bigint; repeat_cents: bigint }[]>`
      WITH p AS (${purchases}),
      b AS (
        SELECT "customerId", sum(cents) cents,
               bool_or(EXISTS (SELECT 1 FROM p p2 WHERE p2."customerId" = p."customerId" AND p2."createdAt" < ${r.start})) repeat_buyer
        FROM p WHERE "createdAt" >= ${r.start} AND "createdAt" < ${r.end} AND ${ns('"customerId"')} GROUP BY 1
      )
      SELECT count(*) FILTER (WHERE NOT repeat_buyer) fresh, count(*) FILTER (WHERE repeat_buyer) repeat_n,
             coalesce(sum(cents) FILTER (WHERE NOT repeat_buyer), 0) fresh_cents, coalesce(sum(cents) FILTER (WHERE repeat_buyer), 0) repeat_cents
      FROM b`,
    db.$queryRaw<{ id: string; email: string; cents: bigint; bits: bigint; orders: bigint; last: Date; first: Date }[]>`
      WITH p AS (${purchases}),
      m AS (SELECT "customerId", sum(cents) cents, max("createdAt") last FROM p WHERE ${inR('"createdAt"')} GROUP BY 1),
      a AS (
        SELECT "customerId", "priceBits" bits FROM "SiteOpening" WHERE NOT demo AND ${inR('"createdAt"')}
        UNION ALL SELECT "customerId", -delta FROM "SiteLedger" WHERE kind = 'SINGLE' AND ${inR('"createdAt"')}
      )
      SELECT c.id, c.email, m.cents, coalesce((SELECT sum(a.bits) FROM a WHERE a."customerId" = c.id), 0) bits,
             (SELECT count(*) FROM a WHERE a."customerId" = c.id) orders, m.last, c."createdAt" first
      FROM m JOIN "SiteCustomer" c ON c.id = m."customerId"
      WHERE ${notStaff(Prisma.sql`c.id`, ids)}
      ORDER BY cents DESC, bits DESC LIMIT 25`,
    db.$queryRaw<{ customers: bigint; buyers: bigint; cents: bigint }[]>`
      WITH p AS (${purchases})
      SELECT (SELECT count(*) FROM "SiteCustomer" WHERE ${ns("id")}) customers,
             count(DISTINCT "customerId") buyers, coalesce(sum(cents), 0) cents
      FROM p WHERE ${ns('"customerId"')}`,
    db.$queryRaw<{ week: string; size: bigint; w: number[] }[]>`
      WITH p AS (${purchases}),
      c AS (
        SELECT id, date_trunc('week', ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}) wk FROM "SiteCustomer"
        WHERE "createdAt" >= ${new Date(r.end.getTime() - 8 * 7 * 864e5)} AND "createdAt" < ${r.end} AND ${ns("id")}
      )
      SELECT to_char(c.wk, 'YYYY-MM-DD') week, count(*) size,
             ARRAY(SELECT count(DISTINCT c2.id)::int FROM generate_series(0, 7) g
                   LEFT JOIN c c2 ON c2.wk = c.wk AND EXISTS (
                     SELECT 1 FROM p WHERE p."customerId" = c2.id
                       AND date_trunc('week', (p."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}) = c.wk + g * interval '1 week')
                   GROUP BY g ORDER BY g) w
      FROM c GROUP BY c.wk ORDER BY c.wk`,
  ]);
  const b = buyers[0];
  const l = ltv[0];
  return {
    range: { from: r.from, to: r.to, days: r.days, hourly: false, tz },
    methods: methods.map((m) => ({ key: m.method ?? "unknown", n: num(m.n) })),
    buyers: { fresh: num(b.fresh), returning: num(b.repeat_n), freshCents: num(b.fresh_cents), returningCents: num(b.repeat_cents) },
    lifetime: { customers: num(l.customers), buyers: num(l.buyers), cents: num(l.cents), avgCentsPerBuyer: num(l.buyers) ? Math.round(num(l.cents) / num(l.buyers)) : 0 },
    top: top.map((t) => ({ id: t.id, email: t.email, cents: num(t.cents), bits: num(t.bits), orders: num(t.orders), last: t.last.toISOString(), since: t.first.toISOString() })),
    cohorts: cohorts.map((c) => ({ week: c.week, size: num(c.size), weeks: c.w.map(Number) })),
  };
}

// ---------- Cardbit metrics (stage 3) ----------

/**
 * Pack results, pool health, buybacks, vault, shipping and rewards cost. Card value = the copy's
 * retail Cardbits (Poke-Collect retail basis, 100 Cardbits = $1), falling back to the printing's price.
 * Range numbers cover openings, buybacks, shipments and rewards in the range; pools and vault are "now".
 */
export function metrics(db: PrismaClient, input: ReportInput, deps: AnalyticsDeps = {}) {
  return withCompare(input, deps, (d) => metricsFor(db, d));
}
async function metricsFor(db: PrismaClient, deps: AnalyticsDeps) {
  const tz = deps.tz ?? TZ;
  const r = deps.range!;
  const ids = await staffIds(db, deps.env ?? process.env);
  const ns = (col: string) => notStaff(Prisma.raw(col), ids);
  const value = Prisma.sql`coalesce(c."retailBits", sp."retailBits", 0)`;
  const [packs, tiers, pools, vault, ship, late, rewards] = await Promise.all([
    // Per pack: openings, Cardbits taken, retail value of the cards pulled, and buybacks paid on those pulls.
    db.$queryRaw<{ id: string; title: string | null; price: number | null; n: bigint; bits: bigint; cards: bigint; value: bigint; sold_back: bigint; buyback_bits: bigint }[]>`
      WITH o AS (
        SELECT o.id, o."packId", o."priceBits" FROM "SiteOpening" o
        WHERE NOT o.demo AND o."createdAt" >= ${r.start} AND o."createdAt" < ${r.end} AND ${notStaff(Prisma.sql`o."customerId"`, ids)}
      ),
      c AS (
        SELECT c.id, c."openingId", ${value} v FROM "SiteCopy" c LEFT JOIN "SitePrice" sp ON sp."printingKey" = c."printingKey" || '|' || lower(regexp_replace(btrim(c.condition), '[[:space:]]+', ' ', 'g'))
        WHERE c."openingId" IN (SELECT id FROM o)
      ),
      b AS (SELECT l.ref, sum(l.delta) bits FROM "SiteLedger" l WHERE l.kind = 'BUYBACK' AND l.ref IN (SELECT id FROM c) GROUP BY l.ref)
      SELECT o."packId" id, max(p.title) title, max(p."priceBits") price, count(DISTINCT o.id) n,
             coalesce((SELECT sum(o2."priceBits") FROM o o2 WHERE o2."packId" = o."packId"), 0) bits,
             count(c.id) cards, coalesce(sum(c.v), 0) value, count(b.ref) sold_back, coalesce(sum(b.bits), 0) buyback_bits
      FROM o LEFT JOIN "SitePack" p ON p.id = o."packId" LEFT JOIN c ON c."openingId" = o.id LEFT JOIN b ON b.ref = c.id
      GROUP BY o."packId" ORDER BY bits DESC`,
    db.$queryRaw<{ tier: string | null; n: bigint; value: bigint }[]>`
      SELECT c."pulledTier" tier, count(*) n, coalesce(sum(${value}), 0) value
      FROM "SiteCopy" c LEFT JOIN "SitePrice" sp ON sp."printingKey" = c."printingKey" || '|' || lower(regexp_replace(btrim(c.condition), '[[:space:]]+', ' ', 'g'))
      JOIN "SiteOpening" o ON o.id = c."openingId"
      WHERE NOT o.demo AND o."createdAt" >= ${r.start} AND o."createdAt" < ${r.end} AND ${notStaff(Prisma.sql`o."customerId"`, ids)}
      GROUP BY 1 ORDER BY value DESC`,
    // Pools now: cards, packs left, retail value, internal EV vs target, last restock.
    db.$queryRaw<{ id: string; title: string; active: boolean; price: number; per: number; target: number | null; band: number; cards: bigint; value: bigint; top: bigint | null; version: number | null; live_at: Date | null }[]>`
      SELECT p.id, p.title, p.active, p."priceBits" price, p."cardsPerPack" per, p."targetEvPct" target, p."evBandPct" band,
             count(c.id) cards, coalesce(sum(${value}), 0) value, max(${value}) top,
             (SELECT max(version) FROM "SiteRestock" s WHERE s."packId" = p.id AND s.status = 'LIVE') version,
             (SELECT max("liveAt") FROM "SiteRestock" s WHERE s."packId" = p.id AND s.status = 'LIVE') live_at
      FROM "SitePack" p
      LEFT JOIN "SiteCopy" c ON c."packId" = p.id AND c.status = 'POOLED' AND NOT c.demo
      LEFT JOIN "SitePrice" sp ON sp."printingKey" = c."printingKey" || '|' || lower(regexp_replace(btrim(c.condition), '[[:space:]]+', ' ', 'g'))
      WHERE p.kind = 'pack'
      GROUP BY p.id ORDER BY p.active DESC, p."sortOrder", p.title`,
    db.$queryRaw<{ status: string; n: bigint; value: bigint; holders: bigint }[]>`
      SELECT c.status, count(*) n, coalesce(sum(${value}), 0) value, count(DISTINCT c."ownerId") holders
      FROM "SiteCopy" c LEFT JOIN "SitePrice" sp ON sp."printingKey" = c."printingKey" || '|' || lower(regexp_replace(btrim(c.condition), '[[:space:]]+', ' ', 'g'))
      WHERE NOT c.demo AND c.status IN ('VAULTED', 'SHIP_LOCKED', 'FOR_SALE', 'DRAFT') AND (c."ownerId" IS NULL OR ${ns('c."ownerId"')})
      GROUP BY 1`,
    db.$queryRaw<{ n: bigint; cards: bigint; fee_cents: bigint; fee_bits: bigint; postage: bigint; labeled: bigint; shipped: bigint; delivered: bigint; avg_hours: number | null }[]>`
      SELECT count(*) n, coalesce(sum("cardCount"), 0) cards, coalesce(sum("feeCents"), 0) fee_cents, coalesce(sum("feeBits"), 0) fee_bits,
             coalesce(sum("postageCents"), 0) postage, count(*) FILTER (WHERE "postageCents" IS NOT NULL) labeled,
             count(*) FILTER (WHERE "shippedAt" IS NOT NULL) shipped, count(*) FILTER (WHERE "deliveredAt" IS NOT NULL) delivered,
             avg(extract(epoch FROM ("shippedAt" - "createdAt")) / 3600) FILTER (WHERE "shippedAt" IS NOT NULL) avg_hours
      FROM "SiteShipment" WHERE NOT (status = ANY(${SHIP_DONE}::text[])) AND "createdAt" >= ${r.start} AND "createdAt" < ${r.end} AND ${ns('"customerId"')}`,
    db.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) n FROM "SiteShipment"
      WHERE status = 'PAID' AND "shippedAt" IS NULL AND "processBy" < ${deps.now ?? new Date()} AND ${ns('"customerId"')}`,
    // Free Cardbits handed out, by where they came from (idempotency key prefix: welcome, giveaway, spin…).
    db.$queryRaw<{ kind: string; source: string; n: bigint; bits: bigint }[]>`
      SELECT kind, split_part("idempotencyKey", ':', 1) source, count(*) n, coalesce(sum(delta), 0) bits
      FROM "SiteLedger"
      WHERE kind IN ('REWARD', 'BONUS') AND delta > 0 AND "createdAt" >= ${r.start} AND "createdAt" < ${r.end} AND ${ns('"customerId"')}
      GROUP BY 1, 2 ORDER BY bits DESC`,
  ]);
  const packRows = packs.map((p) => {
    const bits = num(p.bits), val = num(p.value), bb = num(p.buyback_bits);
    return {
      id: p.id, title: p.title ?? p.id, priceBits: p.price ?? 0, opened: num(p.n), bits, cards: num(p.cards), valueBits: val,
      returnPct: bits ? val / bits : 0, soldBack: num(p.sold_back), buybackBits: bb, buybackRate: num(p.cards) ? num(p.sold_back) / num(p.cards) : 0,
      netBits: bits - bb,
    };
  });
  const totalBits = packRows.reduce((a, p) => a + p.bits, 0), totalVal = packRows.reduce((a, p) => a + p.valueBits, 0);
  const totalCards = packRows.reduce((a, p) => a + p.cards, 0), totalSold = packRows.reduce((a, p) => a + p.soldBack, 0);
  const totalBb = packRows.reduce((a, p) => a + p.buybackBits, 0);
  const v = (s: string) => vault.find((x) => x.status === s);
  const s = ship[0];
  const rewardRows = rewards.map((x) => ({ kind: x.kind, source: x.source, n: num(x.n), bits: num(x.bits) }));
  return {
    range: { from: r.from, to: r.to, days: r.days, hourly: false, tz },
    packs: {
      opened: packRows.reduce((a, p) => a + p.opened, 0), bits: totalBits, cards: totalCards, valueBits: totalVal,
      returnPct: totalBits ? totalVal / totalBits : 0, soldBack: totalSold, buybackBits: totalBb,
      buybackRate: totalCards ? totalSold / totalCards : 0, netBits: totalBits - totalBb, rows: packRows,
    },
    tiers: tiers.map((t) => ({ tier: t.tier ?? "No Tier", n: num(t.n), valueBits: num(t.value) })),
    pools: pools.map((p) => {
      const cards = num(p.cards), left = p.per ? Math.floor(cards / p.per) : 0, val = num(p.value);
      const ev = left && p.price ? val / (left * p.price) : 0;
      return {
        id: p.id, title: p.title, active: p.active, priceBits: p.price, cardsPerPack: p.per, cards, packsLeft: left, valueBits: val,
        topBits: num(p.top), evPct: ev, targetPct: p.target == null ? null : p.target / 100, bandPct: p.band / 100,
        restockVersion: p.version, restockedAt: p.live_at?.toISOString() ?? null,
      };
    }),
    vault: {
      cards: num(v("VAULTED")?.n), valueBits: num(v("VAULTED")?.value), holders: num(v("VAULTED")?.holders),
      shipLocked: num(v("SHIP_LOCKED")?.n), forSale: num(v("FOR_SALE")?.n), forSaleBits: num(v("FOR_SALE")?.value), draft: num(v("DRAFT")?.n),
    },
    shipping: {
      requests: num(s.n), cards: num(s.cards), feeCents: num(s.fee_cents), feeBits: num(s.fee_bits), postageCents: num(s.postage),
      labeled: num(s.labeled), shipped: num(s.shipped), delivered: num(s.delivered), avgHoursToShip: s.avg_hours == null ? null : Math.round(Number(s.avg_hours) * 10) / 10,
      // Fees count Cardbits at 100 = $1 against postage actually bought.
      netCents: num(s.fee_cents) + num(s.fee_bits) - num(s.postage), late: num(late[0].n),
    },
    rewards: { bits: rewardRows.reduce((a, x) => a + x.bits, 0), rows: rewardRows },
  };
}

// ---------- Marketing (stage 4) ----------

/**
 * Which channels bring accounts and money (first-touch: the source of the customer's first recorded visit),
 * plus email and text consent rates. Revenue = paid top-up dollars in the range.
 */
export function marketing(db: PrismaClient, input: ReportInput, deps: AnalyticsDeps = {}) {
  return withCompare(input, deps, (d) => marketingFor(db, d));
}
async function marketingFor(db: PrismaClient, deps: AnalyticsDeps) {
  const tz = deps.tz ?? TZ;
  const r = deps.range!;
  const ids = await staffIds(db, deps.env ?? process.env);
  const firstTouch = Prisma.sql`
    SELECT DISTINCT ON ("customerId") "customerId", source, "sourceName",
           CASE WHEN "utmSource" IS NULL AND "utmCampaign" IS NULL THEN NULL
                ELSE concat_ws(' / ', coalesce("utmSource", '—'), coalesce("utmCampaign", '—')) END campaign
    FROM "SiteVisit" WHERE "customerId" IS NOT NULL ORDER BY "customerId", "startedAt"`;
  const byKey = (key: string) => db.$queryRaw<{ key: string | null; signups: bigint; buyers: bigint; cents: bigint }[]>`
    WITH f AS (${firstTouch}),
    c AS (SELECT id, "createdAt" FROM "SiteCustomer" WHERE ${notStaff(Prisma.sql`id`, ids)}),
    t AS (SELECT "customerId", sum(cents) cents FROM "SiteTopup" WHERE status = ANY(${PAID_TOPUP}::text[]) AND "createdAt" >= ${r.start} AND "createdAt" < ${r.end} GROUP BY 1)
    SELECT ${Prisma.raw(key)} key,
           count(*) FILTER (WHERE c."createdAt" >= ${r.start} AND c."createdAt" < ${r.end}) signups,
           count(t."customerId") buyers, coalesce(sum(t.cents), 0) cents
    FROM c LEFT JOIN f ON f."customerId" = c.id LEFT JOIN t ON t."customerId" = c.id
    GROUP BY 1 HAVING count(*) FILTER (WHERE c."createdAt" >= ${r.start} AND c."createdAt" < ${r.end}) > 0 OR count(t."customerId") > 0
    ORDER BY cents DESC, signups DESC LIMIT 25`;
  const [channels, campaigns, sessions, consent] = await Promise.all([
    byKey(`coalesce(f.source, 'unknown')`),
    byKey(`f.campaign`),
    db.$queryRaw<{ key: string; n: bigint }[]>`
      SELECT source key, count(*) n FROM "SiteVisit" v
      WHERE NOT ${botSql("v")} AND NOT staff AND "startedAt" >= ${r.start} AND "startedAt" < ${r.end} AND ${notStaff(Prisma.sql`"customerId"`, ids)} GROUP BY 1`,
    db.$queryRaw<{ accounts: bigint; email: bigint; sms_asked: bigint; sms: bigint; email_out: bigint; sms_out: bigint; email_all: bigint; sms_all: bigint; customers: bigint }[]>`
      SELECT count(*) FILTER (WHERE c."createdAt" >= ${r.start} AND c."createdAt" < ${r.end}) accounts,
             count(*) FILTER (WHERE c."createdAt" >= ${r.start} AND c."createdAt" < ${r.end} AND m."emailOptInAt" IS NOT NULL) email,
             count(*) FILTER (WHERE c."createdAt" >= ${r.start} AND c."createdAt" < ${r.end} AND m."smsRequestedAt" IS NOT NULL) sms_asked,
             count(*) FILTER (WHERE c."createdAt" >= ${r.start} AND c."createdAt" < ${r.end} AND m."smsConfirmedAt" IS NOT NULL) sms,
             count(*) FILTER (WHERE m."emailOptOutAt" >= ${r.start} AND m."emailOptOutAt" < ${r.end}) email_out,
             count(*) FILTER (WHERE m."smsOptOutAt" >= ${r.start} AND m."smsOptOutAt" < ${r.end}) sms_out,
             count(*) FILTER (WHERE m."emailOptInAt" IS NOT NULL AND (m."emailOptOutAt" IS NULL OR m."emailOptOutAt" < m."emailOptInAt")) email_all,
             count(*) FILTER (WHERE m."smsConfirmedAt" IS NOT NULL AND (m."smsOptOutAt" IS NULL OR m."smsOptOutAt" < m."smsConfirmedAt")) sms_all,
             count(*) customers
      FROM "SiteCustomer" c LEFT JOIN "SiteMarketing" m ON m."customerId" = c.id WHERE ${notStaff(Prisma.sql`c.id`, ids)}`,
  ]);
  // Dec 5 2026 (Trevor): one audience. Waitlist signups without an account count with the customers, and the
  // headline subscriber numbers are Klaviyo's own (it alone knows unsubscribes, bounces and complaints).
  const [wl, audience] = await Promise.all([waitlistOnly(db), klaviyoAudience({ db, env: deps.env }).catch(() => null)]);
  const sess = new Map(sessions.map((s) => [s.key, num(s.n)]));
  const row = (x: (typeof channels)[number]) => ({ key: x.key ?? "none", signups: num(x.signups), buyers: num(x.buyers), cents: num(x.cents) });
  const k = consent[0];
  const accounts = num(k.accounts);
  return {
    range: { from: r.from, to: r.to, days: r.days, hourly: false, tz },
    channels: channels.map((x) => {
      const v = row(x), s = sess.get(v.key) ?? 0;
      return { ...v, sessions: s, signupRate: s ? v.signups / s : 0 };
    }),
    campaigns: campaigns.filter((x) => x.key).map(row),
    consent: {
      accounts,
      email: num(k.email), emailRate: accounts ? num(k.email) / accounts : 0,
      smsAsked: num(k.sms_asked), sms: num(k.sms), smsRate: accounts ? num(k.sms) / accounts : 0,
      emailOptOuts: num(k.email_out), smsOptOuts: num(k.sms_out),
      emailList: num(k.email_all), smsList: num(k.sms_all), customers: num(k.customers),
      waitlistOnly: wl.length, waitlistTexts: wl.filter((w) => w.phone && w.smsConsentAt).length,
      activeEmail: audience?.email ?? null, activeSms: audience?.sms ?? null, audienceAt: audience?.at ?? null,
    },
  };
}
