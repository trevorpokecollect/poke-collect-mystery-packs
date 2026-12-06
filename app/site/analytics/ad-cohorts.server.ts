// Ad Cohorts (Trevor, Dec 6 2026): for each sign-up week and source, how many new accounts paid real money within 7
// days, what they paid within 7 and 30 days of signing up, and what was spent on ads that week. Break-even guide:
// 30-day money paid ≈ 1.2× ad spend. Money paid = paymentsSql in report.server.ts (top-ups incl. gift cards, Pack
// Pass payments, dollar shipping) — the same "paying customer" rule as every other Card Broker number.
//
// Source = the first recorded visit of the browser the account signed up on (visits before sign-in are joined
// through the visitor cookie, so an ad click that led to a sign-up later counts). Meta ads land on cardbit.com
// without UTM tags, so their clicks look like Facebook / Instagram visits; "Meta" therefore groups Meta Ads with
// Facebook and Instagram until the ads carry utm_medium=paid.
import { Prisma, type PrismaClient } from "@prisma/client";
import { TZ, localDay, zonedMidnight } from "./report.server";
import { testCustomerIds } from "../core/test-accounts.server";

export const AD_PLATFORMS = ["meta", "google", "tiktok", "other"] as const;
export type AdPlatform = (typeof AD_PLATFORMS)[number];
export const BREAK_EVEN = 1.2;

const PAID_TOPUP = ["CREDITED", "REFUNDED", "CHARGEBACK", "CHARGEBACK_WON", "CHARGEBACK_LOST"];
const SHIP_DONE = ["DRAFT", "CANCELED"];
const DAY = 864e5;
const num = (v: unknown) => (v == null ? 0 : Number(v));

export class AdSpendError extends Error {}

/** Monday (America/Chicago) of the week holding `day` ("YYYY-MM-DD"). */
export function weekOf(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7;
  return new Date(d.getTime() - back * DAY).toISOString().slice(0, 10);
}
const addDays = (day: string, n: number) => new Date(new Date(`${day}T12:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10);

/** SQL CASE that turns a first visit into a cohort source. Ad platforms get their own key so spend can be matched. */
const sourceKey = Prisma.sql`CASE
  WHEN f.source IS NULL THEN 'unknown'
  WHEN f."sourceName" IN ('Meta Ads', 'Facebook', 'Instagram', 'Threads', 'Messenger')
    OR lower(coalesce(f."utmSource", '')) IN ('meta', 'facebook', 'fb', 'instagram', 'ig') THEN 'meta'
  WHEN f."sourceName" = 'Google Ads' OR (f.source = 'paid' AND lower(coalesce(f."utmSource", '')) IN ('google', 'youtube')) THEN 'google'
  WHEN f."sourceName" IN ('TikTok Ads', 'TikTok') OR lower(coalesce(f."utmSource", '')) IN ('tiktok', 'tt') THEN 'tiktok'
  WHEN f.source = 'paid' THEN 'other_paid'
  ELSE f.source END`;

export type CohortRow = {
  week: string;
  source: string;
  signups: number;
  paid7: number;
  cents7: number;
  cents30: number;
  /** Ad spend for the week on this platform (ad sources only; 0 for others). */
  spendCents: number;
};
export type CohortWeek = {
  week: string;
  /** The 7-day / 30-day windows of every account in the week have closed. */
  final7: boolean;
  final30: boolean;
  total: CohortRow;
  rows: CohortRow[];
  spend: { platform: string; cents: number; note: string | null; updatedBy: string | null; updatedAt: string }[];
};

/**
 * The last `weeks` sign-up weeks (default 8, newest first). Staff and test accounts are left out.
 */
export async function adCohorts(db: PrismaClient, input: { weeks?: unknown } = {}, deps: { now?: Date; env?: NodeJS.ProcessEnv } = {}) {
  const now = deps.now ?? new Date();
  const weeks = Math.min(26, Math.max(1, Math.floor(Number(input.weeks) || 8)));
  const thisWeek = weekOf(localDay(now, TZ));
  const firstWeek = addDays(thisWeek, -7 * (weeks - 1));
  const start = zonedMidnight(firstWeek, TZ);
  const ids = await testCustomerIds(db, deps.env ?? process.env, { fresh: true });

  const rows = await db.$queryRaw<{ week: string; source: string; signups: bigint; paid7: bigint; cents7: bigint; cents30: bigint }[]>`
    WITH c AS (
      SELECT id, "createdAt", to_char(date_trunc('week', ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${TZ}), 'YYYY-MM-DD') week
      FROM "SiteCustomer"
      WHERE "createdAt" >= ${start} AND "createdAt" < ${now} AND NOT (id = ANY(${ids}::text[]))
    ),
    cv AS (SELECT DISTINCT v."customerId", v."visitorId" FROM "SiteVisit" v JOIN c ON c.id = v."customerId"),
    f AS (
      SELECT DISTINCT ON (cv."customerId") cv."customerId", v.source, v."sourceName", v."utmSource"
      FROM cv JOIN "SiteVisit" v ON v."visitorId" = cv."visitorId"
      ORDER BY cv."customerId", v."startedAt"
    ),
    p AS (
      SELECT "customerId", "createdAt", cents FROM "SiteTopup" WHERE status = ANY(${PAID_TOPUP}::text[]) AND cents > 0 AND "customerId" IN (SELECT id FROM c)
      UNION ALL SELECT "customerId", "createdAt", cents FROM "SiteSubscriptionPayment" WHERE cents > 0 AND "customerId" IN (SELECT id FROM c)
      UNION ALL SELECT "customerId", "createdAt", "feeCents" FROM "SiteShipment"
        WHERE "feeKind" = 'USD' AND "feeCents" > 0 AND NOT (status = ANY(${SHIP_DONE}::text[])) AND "customerId" IN (SELECT id FROM c)
    ),
    m AS (
      SELECT c.id, c.week, ${sourceKey} source,
             coalesce(sum(p.cents) FILTER (WHERE p."createdAt" < c."createdAt" + interval '7 days'), 0) c7,
             coalesce(sum(p.cents) FILTER (WHERE p."createdAt" < c."createdAt" + interval '30 days'), 0) c30
      FROM c LEFT JOIN f ON f."customerId" = c.id LEFT JOIN p ON p."customerId" = c.id
      GROUP BY c.id, c.week, 3
    )
    SELECT week, source, count(*) signups, count(*) FILTER (WHERE c7 > 0) paid7, sum(c7) cents7, sum(c30) cents30
    FROM m GROUP BY 1, 2`;

  const spendRows = await db.siteAdSpend.findMany({ where: { weekStart: { gte: firstWeek } }, orderBy: [{ weekStart: "desc" }, { platform: "asc" }] });

  const out: CohortWeek[] = [];
  for (let i = 0; i < weeks; i++) {
    const week = addDays(thisWeek, -7 * i);
    const spend = spendRows.filter((s) => s.weekStart === week);
    const spendBy = new Map(spend.map((s) => [s.platform, s.cents]));
    const list: CohortRow[] = rows
      .filter((r) => r.week === week)
      .map((r) => ({ week, source: r.source, signups: num(r.signups), paid7: num(r.paid7), cents7: num(r.cents7), cents30: num(r.cents30), spendCents: spendBy.get(r.source) ?? 0 }));
    // A platform with spend but no sign-ups still shows (that's the worst case to miss).
    for (const s of spend) if (s.cents > 0 && !list.some((r) => r.source === s.platform)) list.push({ week, source: s.platform, signups: 0, paid7: 0, cents7: 0, cents30: 0, spendCents: s.cents });
    list.sort((a, b) => b.spendCents - a.spendCents || b.signups - a.signups);
    const total = list.reduce<CohortRow>(
      (t, r) => ({ ...t, signups: t.signups + r.signups, paid7: t.paid7 + r.paid7, cents7: t.cents7 + r.cents7, cents30: t.cents30 + r.cents30 }),
      { week, source: "all", signups: 0, paid7: 0, cents7: 0, cents30: 0, spendCents: spend.reduce((a, s) => a + s.cents, 0) },
    );
    const weekEnd = zonedMidnight(addDays(week, 7), TZ).getTime();
    out.push({
      week,
      final7: weekEnd + 7 * DAY <= now.getTime(),
      final30: weekEnd + 30 * DAY <= now.getTime(),
      total,
      rows: list,
      spend: spend.map((s) => ({ platform: s.platform, cents: s.cents, note: s.note, updatedBy: s.updatedBy, updatedAt: s.updatedAt.toISOString() })),
    });
  }
  return { tz: TZ, breakEven: BREAK_EVEN, thisWeek, weeks: out };
}
export type AdCohortReport = Awaited<ReturnType<typeof adCohorts>>;

/** Set (or clear with 0) one week's spend on one platform. Dollars come in as cents. */
export async function saveAdSpend(db: PrismaClient, input: { week?: unknown; platform?: unknown; cents?: unknown; note?: unknown }, actor: string | null) {
  const day = typeof input.week === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.week) ? input.week : "";
  if (!day || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) throw new AdSpendError("Pick a week.");
  const week = weekOf(day);
  const platform = AD_PLATFORMS.find((p) => p === input.platform);
  if (!platform) throw new AdSpendError("Pick Meta, Google, TikTok or Other.");
  const cents = Number(input.cents);
  if (!Number.isSafeInteger(cents) || cents < 0 || cents > 100_000_000) throw new AdSpendError("Enter a dollar amount from $0 to $1,000,000.");
  const note = typeof input.note === "string" && input.note.trim() ? input.note.trim().slice(0, 200) : null;
  const by = actor ? actor.slice(0, 200) : null;
  const saved = await db.siteAdSpend.upsert({
    where: { weekStart_platform: { weekStart: week, platform } },
    create: { weekStart: week, platform, cents, note, updatedBy: by },
    update: { cents, note, updatedBy: by },
  });
  return { week: saved.weekStart, platform: saved.platform, cents: saved.cents };
}
