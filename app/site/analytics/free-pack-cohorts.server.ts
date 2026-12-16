// Free Pack Cohorts (Trevor, Dec 6 2026: "Sure we can build that card. Let's test after 7 days."). For each day members
// claimed their free Welcome Pack (Central time) and where they came from: how many claimed, how many then paid real money
// for the FIRST time within 7 and 30 days, what those new payers paid, what the free pack gave away, and whether that day
// paid for itself against a break-even line. Read-only.
//
// Money = the same "paying customer" rule as Ad Cohorts (top-ups incl. gift cards, Pack Pass payments, dollar shipping),
// counted only from claimers who had never paid before their claim, so it measures people the free pack turned into payers.
// Given away = shelf value of the Welcome Pack cards + the email/SMS sign-up Cardbits those members got. Almost all of it goes
// round the Sell Back loop, so its real cost is estimated at FREE_COST_RATE of its value (the Profit tab's realistic cost per
// free Cardbit, about 16¢ per $1, Dec 6 2026). Profit on money paid is estimated at PAYER_MARGIN. Both are estimates and are
// shown on the card. Meta ad spend comes from the week's Ad Cohorts entry, split over that week's Meta sign-ups.
import { Prisma, type PrismaClient } from "@prisma/client";
import { TZ, localDay, zonedMidnight } from "./report.server";
import { weekOf } from "./ad-cohorts.server";
import { testCustomerIds } from "../core/test-accounts.server";

export const FREE_COST_RATE = 0.16;
export const PAYER_MARGIN = 0.6;
export const FREE_PACK_SOURCES = ["meta", "poke_collect", "google", "tiktok", "free", "existing"] as const;

const PAID_TOPUP = ["CREDITED", "REFUNDED", "CHARGEBACK", "CHARGEBACK_WON", "CHARGEBACK_LOST"];
const SHIP_DONE = ["DRAFT", "CANCELED"];
const NOT_WELCOME = ["sparks-shop", "holiday-advent"];
const DAY = 864e5;
const num = (v: unknown) => (v == null ? 0 : Number(v));
const addDays = (day: string, n: number) => new Date(new Date(`${day}T12:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10);

export type FreePackRow = {
  day: string;
  source: string;
  claimers: number;
  /** Claimers who had already paid before their claim (not counted as converted). */
  paidBefore: number;
  paid7: number;
  paid30: number;
  cents7: number;
  cents30: number;
  /** Shelf value of the Welcome cards + sign-up Cardbits (Cardbits = cents). */
  givenBits: number;
  freeCostCents: number;
  adCents: number;
  /** Estimated profit on 30-day money − free pack cost − ad spend. */
  netCents: number;
  /** Share of claimers that must pay within the window to break even, at this row's money per payer (or the overall one). */
  breakEvenPct: number;
  /** 30-day money per claimer needed to break even. */
  breakEvenCentsPerClaimer: number;
};
export type FreePackDay = { day: string; final7: boolean; final30: boolean; total: FreePackRow; rows: FreePackRow[] };

/** Last `days` claim days (default 14, newest first). Staff and test accounts are left out. */
export async function freePackCohorts(db: PrismaClient, input: { days?: unknown } = {}, deps: { now?: Date; env?: NodeJS.ProcessEnv } = {}) {
  const now = deps.now ?? new Date();
  const days = Math.min(60, Math.max(1, Math.floor(Number(input.days) || 14)));
  const today = localDay(now, TZ);
  const firstDay = addDays(today, -(days - 1));
  const start = zonedMidnight(firstDay, TZ);
  const ids = await testCustomerIds(db, deps.env ?? process.env, { fresh: true });

  const rows = await db.$queryRaw<
    { day: string; source: string; claimers: bigint; before: bigint; p7: bigint; p30: bigint; c7: bigint; c30: bigint; given: bigint }[]
  >`
    WITH w AS (
      SELECT o.id, o."customerId", o."createdAt" FROM "SiteOpening" o
      WHERE o."priceBits" = 0 AND NOT o.demo AND o."promo" IS NULL AND o."reversedAt" IS NULL AND o."packId" NOT LIKE 'spin-%' AND NOT (o."packId" = ANY(${NOT_WELCOME}::text[]))
        AND NOT (o."customerId" = ANY(${ids}::text[]))
    ),
    fc AS (SELECT "customerId" cid, min("createdAt") claimed FROM w GROUP BY 1),
    cl AS (
      SELECT fc.cid, fc.claimed, (c."createdAt" > fc.claimed - interval '2 days') newacct,
             to_char((fc.claimed AT TIME ZONE 'UTC') AT TIME ZONE ${TZ}, 'YYYY-MM-DD') AS day
      FROM fc JOIN "SiteCustomer" c ON c.id = fc.cid
      WHERE fc.claimed >= ${start} AND fc.claimed < ${now}
    ),
    cv AS (SELECT DISTINCT v."customerId", v."visitorId" FROM "SiteVisit" v JOIN cl ON cl.cid = v."customerId" AND cl.newacct),
    f AS (
      SELECT DISTINCT ON (cv."customerId") cv."customerId", v.source, v."sourceName", v."utmSource"
      FROM cv JOIN "SiteVisit" v ON v."visitorId" = cv."visitorId"
      ORDER BY cv."customerId", v."startedAt"
    ),
    p AS (
      SELECT "customerId", "createdAt", cents FROM "SiteTopup" WHERE status = ANY(${PAID_TOPUP}::text[]) AND cents > 0 AND "customerId" IN (SELECT cid FROM cl)
      UNION ALL SELECT "customerId", "createdAt", cents FROM "SiteSubscriptionPayment" WHERE cents > 0 AND "customerId" IN (SELECT cid FROM cl)
      UNION ALL SELECT "customerId", "createdAt", "feeCents" FROM "SiteShipment"
        WHERE "feeKind" = 'USD' AND "feeCents" > 0 AND NOT (status = ANY(${SHIP_DONE}::text[])) AND "customerId" IN (SELECT cid FROM cl)
    ),
    pm AS (
      SELECT cl.cid,
        bool_or(p."createdAt" < cl.claimed) AS before,
        min(p."createdAt") FILTER (WHERE p."createdAt" >= cl.claimed) first_after,
        coalesce(sum(p.cents) FILTER (WHERE p."createdAt" >= cl.claimed AND p."createdAt" < cl.claimed + interval '7 days'), 0) c7,
        coalesce(sum(p.cents) FILTER (WHERE p."createdAt" >= cl.claimed AND p."createdAt" < cl.claimed + interval '30 days'), 0) c30
      FROM cl JOIN p ON p."customerId" = cl.cid GROUP BY 1
    ),
    cards AS (
      SELECT o."customerId" cid, sum(coalesce(sc."retailBits", sp."retailBits", 0)) bits
      FROM w o JOIN cl ON cl.cid = o."customerId"
      JOIN "SiteCopyEvent" e ON e.reason = 'pack opening ' || o.id
      JOIN "SiteCopy" sc ON sc.id = e."copyId"
      LEFT JOIN "SitePrice" sp ON sp."printingKey" = sc."printingKey" || '|' || lower(trim(sc.condition))
      GROUP BY 1
    ),
    bonus AS (
      SELECT "customerId" cid, sum(delta) bits FROM "SiteLedger"
      WHERE kind = 'BONUS' AND delta > 0 AND "idempotencyKey" LIKE 'welcome:%' AND "customerId" IN (SELECT cid FROM cl) GROUP BY 1
    ),
    m AS (
      SELECT cl.day,
        CASE WHEN NOT cl.newacct THEN 'existing'
          WHEN f."sourceName" IN ('Meta Ads', 'Facebook', 'Instagram', 'Threads', 'Messenger')
            OR lower(coalesce(f."utmSource", '')) IN ('meta', 'facebook', 'fb', 'instagram', 'ig') THEN 'meta'
          WHEN lower(coalesce(f."utmSource", '')) LIKE '%poke%' OR coalesce(f."sourceName", '') ILIKE '%poke%' THEN 'poke_collect'
          WHEN f."sourceName" = 'Google Ads' OR (f.source = 'paid' AND lower(coalesce(f."utmSource", '')) IN ('google', 'youtube')) THEN 'google'
          WHEN f."sourceName" IN ('TikTok Ads', 'TikTok') OR lower(coalesce(f."utmSource", '')) IN ('tiktok', 'tt') THEN 'tiktok'
          ELSE 'free' END source,
        coalesce(pm.before, false) AS before,
        NOT coalesce(pm.before, false) AND pm.first_after < cl.claimed + interval '7 days' p7,
        NOT coalesce(pm.before, false) AND pm.first_after < cl.claimed + interval '30 days' p30,
        CASE WHEN coalesce(pm.before, false) THEN 0 ELSE coalesce(pm.c7, 0) END c7,
        CASE WHEN coalesce(pm.before, false) THEN 0 ELSE coalesce(pm.c30, 0) END c30,
        coalesce(cards.bits, 0) + coalesce(bonus.bits, 0) given
      FROM cl LEFT JOIN f ON f."customerId" = cl.cid LEFT JOIN pm ON pm.cid = cl.cid
      LEFT JOIN cards ON cards.cid = cl.cid LEFT JOIN bonus ON bonus.cid = cl.cid
    )
    SELECT day, source, count(*) claimers, count(*) FILTER (WHERE before) AS before, count(*) FILTER (WHERE p7) p7, count(*) FILTER (WHERE p30) p30,
      sum(c7) c7, sum(c30) c30, sum(given) given
    FROM m GROUP BY 1, 2`;

  // Meta spend per sign-up for each week: the week's Ad Cohorts entry ÷ that week's Meta-sourced new accounts (any page).
  const weeks = [...new Set(rows.map((r) => weekOf(r.day)))];
  const spend = weeks.length ? await db.siteAdSpend.findMany({ where: { weekStart: { in: weeks }, platform: { in: ["meta", "google", "tiktok"] } } }) : [];
  const perSignup = new Map<string, number>();
  for (const s of spend) {
    if (!s.cents) continue;
    const wStart = zonedMidnight(s.weekStart, TZ);
    const wEnd = zonedMidnight(addDays(s.weekStart, 7), TZ);
    const n = await platformSignups(db, s.platform, wStart, wEnd < now ? wEnd : now, ids);
    if (n) perSignup.set(`${s.weekStart}:${s.platform}`, s.cents / n);
  }

  const shaped = rows.map((r) => {
    const claimers = num(r.claimers);
    const givenBits = num(r.given);
    const ad = Math.round(claimers * (perSignup.get(`${weekOf(r.day)}:${r.source}`) ?? 0));
    return { day: r.day, source: r.source, claimers, paidBefore: num(r.before), paid7: num(r.p7), paid30: num(r.p30), cents7: num(r.c7), cents30: num(r.c30), givenBits, freeCostCents: Math.round(givenBits * FREE_COST_RATE), adCents: ad };
  });
  const allPayers = shaped.reduce((s, r) => s + r.paid30, 0);
  const allCents = shaped.reduce((s, r) => s + r.cents30, 0);
  const avgPerPayer = allPayers ? allCents / allPayers : 0;
  const finish = (r: (typeof shaped)[number]): FreePackRow => {
    const cost = r.freeCostCents + r.adCents;
    const perPayer = r.paid30 >= 5 ? r.cents30 / r.paid30 : avgPerPayer;
    const converted = r.claimers - r.paidBefore;
    return {
      ...r,
      netCents: Math.round(r.cents30 * PAYER_MARGIN - cost),
      breakEvenPct: perPayer && converted ? cost / (perPayer * PAYER_MARGIN) / converted : 0,
      breakEvenCentsPerClaimer: r.claimers ? Math.round(cost / PAYER_MARGIN / r.claimers) : 0,
    };
  };

  const out: FreePackDay[] = [];
  for (let i = 0; i < days; i++) {
    const day = addDays(today, -i);
    const list = shaped.filter((r) => r.day === day).sort((a, b) => FREE_PACK_SOURCES.indexOf(a.source as never) - FREE_PACK_SOURCES.indexOf(b.source as never));
    if (!list.length) continue;
    const t = list.reduce(
      (a, r) => ({ ...a, claimers: a.claimers + r.claimers, paidBefore: a.paidBefore + r.paidBefore, paid7: a.paid7 + r.paid7, paid30: a.paid30 + r.paid30, cents7: a.cents7 + r.cents7, cents30: a.cents30 + r.cents30, givenBits: a.givenBits + r.givenBits, freeCostCents: a.freeCostCents + r.freeCostCents, adCents: a.adCents + r.adCents }),
      { day, source: "all", claimers: 0, paidBefore: 0, paid7: 0, paid30: 0, cents7: 0, cents30: 0, givenBits: 0, freeCostCents: 0, adCents: 0 },
    );
    const dayEnd = zonedMidnight(addDays(day, 1), TZ).getTime();
    out.push({ day, final7: dayEnd + 7 * DAY <= now.getTime(), final30: dayEnd + 30 * DAY <= now.getTime(), total: finish(t), rows: list.map(finish) });
  }
  return { tz: TZ, freeCostRate: FREE_COST_RATE, payerMargin: PAYER_MARGIN, avgCentsPerPayer: Math.round(avgPerPayer), days: out };
}
export type FreePackReport = Awaited<ReturnType<typeof freePackCohorts>>;

/** New accounts in [from, to) whose first visit came from this ad platform (same rule as Ad Cohorts). */
async function platformSignups(db: PrismaClient, platform: string, from: Date, to: Date, ids: string[]) {
  const match =
    platform === "meta"
      ? Prisma.sql`(f."sourceName" IN ('Meta Ads', 'Facebook', 'Instagram', 'Threads', 'Messenger') OR lower(coalesce(f."utmSource", '')) IN ('meta', 'facebook', 'fb', 'instagram', 'ig'))`
      : platform === "google"
        ? Prisma.sql`(f."sourceName" = 'Google Ads' OR (f.source = 'paid' AND lower(coalesce(f."utmSource", '')) IN ('google', 'youtube')))`
        : Prisma.sql`(f."sourceName" IN ('TikTok Ads', 'TikTok') OR lower(coalesce(f."utmSource", '')) IN ('tiktok', 'tt'))`;
  const [r] = await db.$queryRaw<{ n: bigint }[]>`
    WITH c AS (SELECT id FROM "SiteCustomer" WHERE "createdAt" >= ${from} AND "createdAt" < ${to} AND NOT (id = ANY(${ids}::text[]))),
    cv AS (SELECT DISTINCT v."customerId", v."visitorId" FROM "SiteVisit" v JOIN c ON c.id = v."customerId"),
    f AS (
      SELECT DISTINCT ON (cv."customerId") cv."customerId", v.source, v."sourceName", v."utmSource"
      FROM cv JOIN "SiteVisit" v ON v."visitorId" = cv."visitorId" ORDER BY cv."customerId", v."startedAt"
    )
    SELECT count(*) n FROM f WHERE ${match}`;
  return num(r?.n);
}
