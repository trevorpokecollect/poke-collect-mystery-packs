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
// The database does the counting (Trevor 2026-12-24: Profit loaded slower every day). Card Broker asks for every pull since
// launch, and reading all of those copies' events into the app took 10-20 seconds and held up the site while it ran.
// `opened` and `worth` are not MATERIALIZED on purpose: late in a day the planner still expects almost no rows for "today",
// and then scanned each whole list once per pull (13 s at 10,000 pulls, Dec 31 2026; 0.2 s when it can use their keys).
// fast-feeds.integration.test.ts checks the query against a step-by-step walk of the same history.
import { Prisma, type PrismaClient } from "@prisma/client";
import { testCustomerIds } from "../core/test-accounts.server";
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

const empty = (): FateCounts => ({ pulls: 0, valueBits: 0, soldBack: 0, shipped: 0, shipping: 0, held: 0, soldBackBits: 0 });

/** View "pull-fates": pulls whose opening falls in the range, followed to now. */
export async function pullFates(db: PrismaClient, input: ReportInput, deps: AnalyticsDeps = {}) {
  const tz = deps.tz ?? "America/Chicago";
  const now = deps.now ?? new Date();
  const r = deps.range ?? parseRange(input.from, input.to, now, tz);
  const ids = await testCustomerIds(db, deps.env ?? process.env, { fresh: true });
  const held = (col: string) => Prisma.sql`coalesce(${Prisma.raw(col)}, '') = ANY(${HELD}::text[])`;
  const found = await db.$queryRaw<{ band: number; free: boolean; fate: Fate; n: bigint; value: bigint; bits: bigint }[]>`
    WITH steps AS (
      -- Each copy's deliveries, and what ended them: the next delivery, a way back to stock, or leaving in a shipment.
      SELECT "copyId", "createdAt" at, reason, "toStatus" "to",
             lead("toStatus") OVER w "nextTo", lead(reason) OVER w "nextReason", lead("createdAt") OVER w "nextAt", lead(ctid) OVER w "nextId"
      FROM "SiteCopyEvent"
      WHERE "createdAt" >= ${r.start}
        AND ("toStatus" = 'SHIPPED' OR ("toStatus" = 'VAULTED' AND NOT ${held('"fromStatus"')}) OR (${held('"fromStatus"')} AND NOT ${held('"toStatus"')}))
      WINDOW w AS (PARTITION BY "copyId" ORDER BY "createdAt", ctid)
    ), opened AS (
      SELECT o.id, (o."priceBits" = 0) free FROM "SiteOpening" o
      WHERE NOT o.demo AND o."reversedAt" IS NULL AND o."createdAt" >= ${r.start} AND o."createdAt" < ${r.end}
        AND NOT (o."packId" = ANY(${NOT_PACKS}::text[])) AND o."packId" NOT LIKE 'spin-%'
        AND NOT (o."customerId" = ANY(${ids}::text[]))
    ), worth AS (
      SELECT c.id, greatest(coalesce(c."retailBits", sp."retailBits", 0), 0) value FROM "SiteCopy" c
      LEFT JOIN "SitePrice" sp ON sp."printingKey" = c."printingKey" || '|' || lower(regexp_replace(btrim(c.condition), '[[:space:]]+', ' ', 'g'))
      WHERE NOT c.demo
    ), pulls AS (
      SELECT s.*, o.free, c.value, coalesce(s."nextTo" NOT IN ('VAULTED', 'SHIPPED'), false) back,
             CASE WHEN s."nextTo" NOT IN ('VAULTED', 'SHIPPED') THEN substring(s."nextReason" from '^buyback ([0-9]+) Cardbits')::bigint END sold
      FROM steps s JOIN opened o ON o.id = substr(s.reason, length('pack opening ') + 1) JOIN worth c ON c.id = s."copyId"
      WHERE s."to" = 'VAULTED' AND starts_with(s.reason, 'pack opening ')
    ), fates AS (
      SELECT free, value, coalesce(sold, 0) bits, CASE WHEN sold IS NULL THEN 'shipped' ELSE 'soldBack' END fate
      FROM pulls WHERE "nextTo" = 'SHIPPED' OR sold IS NOT NULL
      UNION ALL
      -- Still out, delivered again, or back in stock without a sell-back: was the copy on a shipment by then?
      SELECT p.free, p.value, 0, CASE WHEN l.locked AND p.back THEN 'shipped' WHEN l.locked THEN 'shipping' WHEN NOT p.back THEN 'held' END
      FROM pulls p LEFT JOIN LATERAL (
        SELECT e."toStatus" = 'SHIP_LOCKED' locked FROM "SiteCopyEvent" e
        WHERE e."copyId" = p."copyId" AND e."createdAt" > p.at AND e."createdAt" <= coalesce(p."nextAt", 'infinity')
          AND (p."nextAt" IS NULL OR (e."createdAt", e.ctid) < (p."nextAt", p."nextId"))
          AND (e."toStatus" = 'SHIP_LOCKED' OR (e."toStatus" = 'VAULTED' AND e."fromStatus" = 'SHIP_LOCKED'))
        ORDER BY e."createdAt" DESC, e.ctid DESC LIMIT 1
      ) l ON true
      WHERE p."nextTo" IS DISTINCT FROM 'SHIPPED' AND p.sold IS NULL
    )
    SELECT width_bucket(value, ${FATE_BANDS.map((b) => b.min)}::int[]) band, free, fate, count(*) n, sum(value) value, sum(bits) bits
    FROM fates WHERE fate IS NOT NULL GROUP BY 1, 2, 3`;
  const rows: FateRow[] = FATE_BANDS.map((b) => ({ band: b.id, label: b.label, paid: empty(), free: empty() }));
  for (const f of found) {
    const c = rows[f.band - 1][f.free ? "free" : "paid"];
    c.pulls += Number(f.n);
    c.valueBits += Number(f.value);
    c[f.fate] += Number(f.n);
    c.soldBackBits += Number(f.bits);
  }
  return {
    range: { from: r.from, to: r.to, days: r.days, tz },
    bands: FATE_BANDS.map((b) => ({ id: b.id, label: b.label, minBits: b.min })),
    rows,
  };
}
export type PullFates = Awaited<ReturnType<typeof pullFates>>;
