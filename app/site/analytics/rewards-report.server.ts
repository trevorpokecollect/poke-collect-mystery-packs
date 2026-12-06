// Card Broker Analytics → Rewards (Trevor, Dec 6 2026): are Rewards turning into sales? Read-only.
// - Rewards visitors: signed-in customers who opened /rewards in the range vs signed-in customers who didn't, and the
//   share of each who paid money in the range (top-ups, Pack Pass, dollar shipping; same rule as every buyer count).
// - Claims: mission, achievement and daily/weekly claims made in the range (top missions by claims).
// - Daily Spins by tier: spins, accounts and card prizes won. Check-ins: accounts that checked in.
// - Levels now: how many collectors sit at each level band (staff and test accounts left out everywhere).
// - Sparks: issued and spent in the range.
import { Prisma, type PrismaClient } from "@prisma/client";
import { testCustomerIds } from "../core/test-accounts.server";
import { xpForLevel } from "../../lib/cardbit-levels";
import { SITE_REWARDS_SHOP as SHOP } from "../../lib/cardbit-flags.server";
import { compareInfo, compareRange, parseRange, paymentsSql, TZ, type AnalyticsDeps, type ReportInput } from "./report.server";

const num = (v: unknown) => (v == null ? 0 : Number(v));
/** Level bands for "Levels Now": [label, first level, last level]. */
export const LEVEL_BANDS: [string, number, number][] = [["Level 1", 1, 1], ["Levels 2–4", 2, 4], ["Levels 5–9", 5, 9], ["Levels 10–19", 10, 19], ["Levels 20–29", 20, 29], ["Level 30+", 30, 50]];
/** Daily and weekly claims are stored as "<missionId>:<day or week>"; this strips the period. */
export const missionBase = (id: string) => id.replace(/:\d{4}-\d{2}-\d{2}$/, "");

export async function rewardsReport(db: PrismaClient, input: ReportInput, deps: AnalyticsDeps = {}) {
  const tz = deps.tz ?? TZ;
  const now = deps.now ?? new Date();
  const r = deps.range ?? parseRange(input.from, input.to, now, tz);
  const c = deps.range ? null : compareRange(r, input, now, tz);
  const ids = await testCustomerIds(db, deps.env ?? process.env, { fresh: true });
  const ns = (col: string) => Prisma.sql`(${Prisma.raw(col)} IS NULL OR NOT (${Prisma.raw(col)} = ANY(${ids}::text[])))`;
  const run = async (start: Date, end: Date) => {
    const [visitors, claims, topClaims, spins, checkins, sparks] = await Promise.all([
      db.$queryRaw<{ rewards: boolean; customers: bigint; paid: bigint }[]>`
        WITH seen AS (
          SELECT v."customerId", bool_or(pv.path = '/rewards') rewards
          FROM "SiteVisit" v LEFT JOIN "SitePageView" pv ON pv."visitId" = v.id
          WHERE v."startedAt" >= ${start} AND v."startedAt" < ${end} AND v."customerId" IS NOT NULL AND NOT v.staff AND ${ns('v."customerId"')}
          GROUP BY v."customerId"
        ), paid AS (SELECT DISTINCT "customerId" FROM (${paymentsSql()}) p WHERE p."createdAt" >= ${start} AND p."createdAt" < ${end})
        SELECT coalesce(seen.rewards, false) rewards, count(*) customers, count(paid."customerId") paid
        FROM seen LEFT JOIN paid ON paid."customerId" = seen."customerId" GROUP BY 1`,
      db.$queryRaw<{ n: bigint; claimers: bigint; xp: bigint; sparks: bigint }[]>`
        SELECT count(*) n, count(DISTINCT "customerId") claimers, coalesce(sum(xp), 0) xp, coalesce(sum(sparks), 0) sparks
        FROM "SiteMissionClaim" WHERE "claimedAt" >= ${start} AND "claimedAt" < ${end} AND ${ns('"customerId"')}`,
      db.$queryRaw<{ id: string; n: bigint }[]>`
        SELECT regexp_replace("missionId", ':[0-9]{4}-[0-9]{2}-[0-9]{2}$', '') id, count(*) n
        FROM "SiteMissionClaim" WHERE "claimedAt" >= ${start} AND "claimedAt" < ${end} AND ${ns('"customerId"')}
        GROUP BY 1 ORDER BY n DESC LIMIT 15`,
      db.$queryRaw<{ tier: string; n: bigint; accounts: bigint; cards: bigint; card_bits: bigint }[]>`
        SELECT tier, count(*) n, count(DISTINCT "customerId") accounts,
               count(*) FILTER (WHERE "copyId" IS NOT NULL) cards, coalesce(sum("valueBits") FILTER (WHERE "copyId" IS NOT NULL), 0) card_bits
        FROM "CardbitSpin" WHERE shop = ${SHOP} AND "createdAt" >= ${start} AND "createdAt" < ${end} AND ${ns('"customerId"')}
        GROUP BY tier`,
      db.$queryRaw<{ n: bigint; accounts: bigint }[]>`
        SELECT count(*) n, count(DISTINCT "customerId") accounts FROM "CardbitXpEvent"
        WHERE shop = ${SHOP} AND kind = 'checkin' AND "createdAt" >= ${start} AND "createdAt" < ${end} AND ${ns('"customerId"')}`,
      db.$queryRaw<{ issued: bigint; spent: bigint }[]>`
        SELECT coalesce(sum(delta) FILTER (WHERE delta > 0), 0) issued, coalesce(-sum(delta) FILTER (WHERE delta < 0), 0) spent
        FROM "CardbitSparkTxn" WHERE shop = ${SHOP} AND "createdAt" >= ${start} AND "createdAt" < ${end} AND ${ns('"customerId"')}`,
    ]);
    const group = (rewards: boolean) => {
      const row = visitors.find((x) => x.rewards === rewards);
      const customers = num(row?.customers), paid = num(row?.paid);
      return { customers, paid, paidRate: customers ? paid / customers : 0 };
    };
    return {
      visitors: { rewards: group(true), others: group(false) },
      claims: { n: num(claims[0]?.n), claimers: num(claims[0]?.claimers), xp: num(claims[0]?.xp), sparks: num(claims[0]?.sparks) },
      topClaims: topClaims.map((x) => ({ id: x.id, n: num(x.n) })),
      spins: spins.map((x) => ({ tier: x.tier, spins: num(x.n), accounts: num(x.accounts), cards: num(x.cards), cardBits: num(x.card_bits) })),
      checkins: { n: num(checkins[0]?.n), accounts: num(checkins[0]?.accounts) },
      sparks: { issued: num(sparks[0]?.issued), spent: num(sparks[0]?.spent) },
    };
  };
  const bandCase = Prisma.raw(
    "CASE " + [...LEVEL_BANDS].reverse().map(([label, lo]) => `WHEN xp >= ${xpForLevel(lo)} THEN '${label}'`).join(" ") + " END",
  );
  const [current, previous, levels] = await Promise.all([
    run(r.start, r.end),
    c ? run(c.start, c.end) : Promise.resolve(null),
    db.$queryRaw<{ band: string; n: bigint }[]>`
      SELECT ${bandCase} band, count(*) n FROM "CardbitProfile" WHERE shop = ${SHOP} AND ${ns('"customerId"')} GROUP BY 1`,
  ]);
  return {
    range: { from: r.from, to: r.to, days: r.days, tz },
    ...current,
    levels: LEVEL_BANDS.map(([label]) => ({ band: label, n: num(levels.find((x) => x.band === label)?.n) })),
    previousRange: compareInfo(c, tz),
    previous,
  };
}
