// Poke-Collect report (Trevor, Dec 21 2026): how Cardbit and Poke-Collect send each other customers, Whatnot included.
// This is Cardbit's half. Card Broker asks Poke-Collect for its half and joins the two.
//   out      taps on cardbit.com links to Poke-Collect's buylist and store and to Whatnot (SiteOutboundClick; counting
//            starts the day this went live)
//   unlocks  Daily Giveaway "Join Poke-Collect on Whatnot" steps done (kept since launch)
//   visits   visits that came from Poke-Collect's site, emails or texts, and how many paid during the visit
//   members  every account as a one-way code, when it joined, and what it paid
//   whatnot  Whatnot usernames collectors gave us (giveaway unlock, Whatnot Welcome Bonus), as one-way codes
// Codes are HMAC-SHA256 with a key Card Broker sends, so no email or username leaves this server.
import { createHmac } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { bucketSql, compareInfo, notStaff, paymentsSql, rangesFor, staffIds, visitsSql, type AnalyticsDeps, type Range, type ReportInput } from "./report.server";

export class CrossStoreError extends Error {}

const num = (v: unknown) => (v == null ? 0 : Number(v));
/** Same recipe as Poke-Collect's app/lib/cross-store/orders.server.ts; change both together. */
export const personCode = (key: string, value: string) => createHmac("sha256", key).update(value.trim().toLowerCase()).digest("hex").slice(0, 20);

/** Visits Poke-Collect sent: tagged links ("poke-collect", "pokecollect" in texts) or its site as the referrer. */
const FROM_PC = Prisma.sql`(lower(coalesce("utmSource", '')) IN ('poke-collect', 'pokecollect', 'poke_collect')
  OR ("utmSource" IS NULL AND ("referrerHost" = 'poke-collect.com' OR "referrerHost" LIKE '%.poke-collect.com')))`;

async function side(db: PrismaClient, r: Range, ids: string[], tz: string) {
  const window = Prisma.sql`"createdAt" >= ${r.start} AND "createdAt" < ${r.end}`;
  const clicks = Prisma.sql`"SiteOutboundClick" WHERE ${window} AND NOT staff AND ${notStaff(Prisma.sql`"customerId"`, ids)}`;
  const [out, outTotals, outDays, unlocks, visits, visitTotals] = await Promise.all([
    db.$queryRaw<{ dest: string; place: string; taps: bigint; people: bigint }[]>`
      SELECT dest, place, count(*) taps, count(DISTINCT "visitorId") people FROM ${clicks} GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 60`,
    db.$queryRaw<{ dest: string; taps: bigint; people: bigint }[]>`
      SELECT dest, count(*) taps, count(DISTINCT "visitorId") people FROM ${clicks} GROUP BY 1`,
    db.$queryRaw<{ k: string; store: bigint; whatnot: bigint }[]>`
      SELECT ${bucketSql(Prisma.sql`"createdAt"`, r, tz)} k, count(*) FILTER (WHERE dest IN ('buylist', 'store')) store,
             count(*) FILTER (WHERE dest LIKE 'whatnot%') whatnot
      FROM ${clicks} GROUP BY 1 ORDER BY 1`,
    db.$queryRaw<{ n: bigint; people: bigint }[]>`
      SELECT count(*) n, count(DISTINCT "customerId") people FROM "CardbitGiveawayEvent"
      WHERE kind = 'whatnot' AND NOT voided AND "postedAt" >= ${r.start} AND "postedAt" < ${r.end} AND ${notStaff(Prisma.sql`"customerId"`, ids)}`,
    db.$queryRaw<{ key: string; sessions: bigint; people: bigint; converted: bigint }[]>`
      WITH v AS (${visitsSql(r.start, r.end, ids)})
      SELECT coalesce("utmCampaign", CASE WHEN "utmSource" IS NULL THEN 'untagged link' ELSE 'other' END) key,
             count(*) sessions, count(DISTINCT "visitorId") people, count(*) FILTER (WHERE converted) converted
      FROM v WHERE ${FROM_PC} GROUP BY 1 ORDER BY 2 DESC LIMIT 40`,
    db.$queryRaw<{ sessions: bigint; people: bigint; converted: bigint }[]>`
      WITH v AS (${visitsSql(r.start, r.end, ids)})
      SELECT count(*) sessions, count(DISTINCT "visitorId") people, count(*) FILTER (WHERE converted) converted FROM v WHERE ${FROM_PC}`,
  ]);
  return {
    from: r.start.toISOString(),
    to: r.end.toISOString(),
    out: out.map((x) => ({ dest: x.dest, place: x.place, taps: num(x.taps), people: num(x.people) })),
    outTotals: outTotals.map((x) => ({ dest: x.dest, taps: num(x.taps), people: num(x.people) })),
    outDays: outDays.map((x) => ({ k: x.k, store: num(x.store), whatnot: num(x.whatnot) })),
    unlocks: { n: num(unlocks[0]?.n), people: num(unlocks[0]?.people) },
    visits: visits.map((x) => ({ key: x.key, sessions: num(x.sessions), people: num(x.people), converted: num(x.converted) })),
    visitTotals: { sessions: num(visitTotals[0]?.sessions), people: num(visitTotals[0]?.people), converted: num(visitTotals[0]?.converted) },
  };
}

export async function crossStore(db: PrismaClient, input: ReportInput & { key?: unknown }, deps: AnalyticsDeps = {}) {
  const key = typeof input.key === "string" ? input.key : "";
  if (!/^[0-9a-f]{64}$/.test(key)) throw new CrossStoreError("A matching key is needed.");
  const { tz, r, c } = rangesFor(input, deps);
  const ids = await staffIds(db, deps.env ?? process.env);
  const prev = c ?? { start: r.start, end: r.start };
  const [current, previous, members, names, first] = await Promise.all([
    side(db, r, ids, tz),
    c ? side(db, c, ids, tz) : Promise.resolve(null),
    db.$queryRaw<{ email: string; joined: Date; cents: bigint; before: bigint; ever: bigint }[]>`
      SELECT c.email, c."createdAt" joined,
             coalesce(sum(p.cents) FILTER (WHERE p."createdAt" >= ${r.start} AND p."createdAt" < ${r.end}), 0) cents,
             coalesce(sum(p.cents) FILTER (WHERE p."createdAt" >= ${prev.start} AND p."createdAt" < ${prev.end}), 0) before,
             coalesce(sum(p.cents), 0) ever
      FROM "SiteCustomer" c LEFT JOIN (${paymentsSql()}) p ON p."customerId" = c.id
      WHERE NOT (c.id = ANY(${ids}::text[])) GROUP BY c.id`,
    db.$queryRaw<{ name: string }[]>`
      SELECT "whatnotUsernameKey" name FROM "CardbitGiveawayPerson"
        WHERE "whatnotUsernameKey" IS NOT NULL AND NOT ("customerId" = ANY(${ids}::text[]))
      UNION SELECT "usernameKey" FROM "SiteWhatnotClaim" WHERE NOT ("customerId" = ANY(${ids}::text[]))`,
    db.$queryRaw<{ at: Date | null }[]>`SELECT min("createdAt") at FROM "SiteOutboundClick"`,
  ]);
  return {
    range: { from: r.from, to: r.to, days: r.days, hourly: r.hourly, tz },
    previousRange: compareInfo(c, tz),
    current,
    previous,
    /** When taps started being counted; null before the first one. */
    tapsSince: first[0]?.at?.toISOString() ?? null,
    // [code, joined (epoch seconds), paid in range, paid in the comparison range, paid ever] in cents
    members: members.map((m) => [personCode(key, m.email), Math.floor(m.joined.getTime() / 1000), num(m.cents), num(m.before), num(m.ever)] as const),
    whatnot: names.map((x) => personCode(key, x.name)),
  };
}
export type CrossStoreFeed = Awaited<ReturnType<typeof crossStore>>;
