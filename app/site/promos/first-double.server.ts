// Double Cardbits (Trevor, Dec 23 2026): "a campaign that targets people who opened one pack, and give them a 24 hour special
// offer for something crazy like 100% bonus up to 5000 cardbits".
//
// A bigger First Top-Up Bonus for a stated time, for accounts that opened a pack before it started and never bought Cardbits:
// +100% on the first purchase, up to 5,000 (or the normal +20% when that is more). It is paid through the First Top-Up Bonus
// (first-topup.server.ts: once per person, same ledger key, taken back on a refund) and takes its place. A Top-Up Bonus event
// running at the same time counts toward it, so the two never add up, and the New Collector Bonus isn't paid with it.
//
// Every week since Dec 29 2026 (Trevor, Dec 24: "Yes, once a week", for "people who opened a pack, never bought and haven't had the
// offer"). Each run has its own row, and an account that opened a pack before the run before it started has had its turn.
//
// Switch: one promo code row per run (Card Broker > Marketing): FIRST100 was the first, later ones are FIRST100-1229 and so on. It
// starts, ends or stops without a site restart. PERCENT, value = %, max bonus = cap, first top-up only, start and end required. The
// codes can't be typed at checkout: the bonus is automatic. No row, row off, or outside its dates = the normal +20%. A row with both
// dates counts as a past run even when it is off, so give a run that never happened new dates instead of leaving it behind.
// From the first start on, every account also has the $25 button (while a row that has started is active).
import type { Prisma, PrismaClient } from "@prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;
export const FIRST_DOUBLE_CODE = "FIRST100";
export const isDoubleCode = (code: string) => code === FIRST_DOUBLE_CODE || code.startsWith(`${FIRST_DOUBLE_CODE}-`);
const REFRESH_MS = 30_000;

/** `since` = when the run before this one started: accounts that opened a pack before then have had the offer. */
export type DoubleOffer = { code: string; pct: number; capBits: number; startsAt: Date; endsAt: Date; since: Date | null };
let cached: { at: number; runs: DoubleOffer[] } = { at: 0, runs: [] };

async function readRuns(db: Db): Promise<DoubleOffer[]> {
  const rows = await db.sitePromoCode.findMany({ where: { code: { startsWith: FIRST_DOUBLE_CODE } }, orderBy: { startsAt: "asc" } });
  const runs: DoubleOffer[] = [];
  let since: Date | null = null;
  for (const r of rows) {
    if (!isDoubleCode(r.code) || r.kind !== "PERCENT" || !r.firstTopupOnly || !r.maxBonusBits || !r.startsAt || !r.endsAt) continue;
    if (r.active) runs.push({ code: r.code, pct: r.value, capBits: r.maxBonusBits, startsAt: r.startsAt, endsAt: r.endsAt, since });
    since = r.startsAt;
  }
  return runs;
}

/** The run at `at`: the one that is on, else the last one that started, else the next one. */
const runAt = (runs: DoubleOffer[], at: Date) => {
  const started = runs.filter((r) => r.startsAt <= at);
  return started.filter((r) => at < r.endsAt).pop() ?? started.pop() ?? runs[0] ?? null;
};

/** The run at `at` (now), switched on and complete, whether it has started, ended or not. `fresh` = read the rows now (money path). */
export async function doubleOffer(db: Db, opts: { fresh?: boolean; at?: Date } = {}): Promise<DoubleOffer | null> {
  const now = Date.now(), at = opts.at ?? new Date(now);
  if (opts.fresh || now - cached.at >= REFRESH_MS || now < cached.at) cached = { at: now, runs: await readRuns(db) };
  return runAt(cached.runs, at);
}

export const doubleRunning = (o: DoubleOffer | null, at = new Date()): o is DoubleOffer => !!o && at >= o.startsAt && at < o.endsAt;

/** Whether this run is for the account: it opened a pack before the run started, and hadn't yet when the run before it did. */
export async function doubleFor(db: Db, customerId: string, o: Pick<DoubleOffer, "startsAt" | "since">) {
  const first = await db.siteOpening.findFirst({ where: { customerId, demo: false }, orderBy: { createdAt: "asc" }, select: { createdAt: true } });
  return !!first && first.createdAt < o.startsAt && (!o.since || first.createdAt >= o.since);
}

/** Last known offer while it runs, for page copy (How It Works, Policies, Ask Latch). */
export const doubleLive = (at = new Date()) => {
  const o = runAt(cached.runs, at);
  return doubleRunning(o, at) ? o : null;
};

/** The better of the offer and the normal first top-up bonus. */
export const doubleBits = (baseBits: number, o: Pick<DoubleOffer, "pct" | "capBits">, normal: number) => Math.max(normal, Math.min(o.capBits, Math.floor((baseBits * o.pct) / 100)));

const endsText = (d: Date) => `${d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "America/Chicago" })} at ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" })} Central`;

/** Copy between <!--first-double:start--> and <!--first-double:end--> shows only while the offer runs. */
export function withDoubleCopy(html: string, o = doubleLive()) {
  if (!o) return html.replace(/<!--first-double:start-->[\s\S]*?<!--first-double:end-->/g, "");
  return html.replace(/<!--first-double:(?:start|end)-->/g, "").replaceAll("[DOUBLE_PCT]", String(o.pct)).replaceAll("[DOUBLE_CAP]", o.capBits.toLocaleString("en-US")).replaceAll("[DOUBLE_ENDS]", endsText(o.endsAt));
}

export const doubleFact = (o = doubleLive()) =>
  o
    ? [`- Double Cardbits (limited time, ends ${endsText(o.endsAt)}): accounts that opened a pack before the offer started, have never bought Cardbits and weren't offered it at an earlier time get +${o.pct}% bonus Cardbits on their first Cardbits purchase, up to ${o.capBits.toLocaleString("en-US")} ($10 = 2,000, $50 = 10,000), instead of the +20% First Top-Up Bonus. A Top-Up Bonus event at the same time counts toward it, it doesn't add to it; if the +20% plus the event would give more (large top-ups), the member gets that instead. Applied automatically, no code. Once per person. Accounts that see it have a countdown at the top of the site and in the Buy Cardbits window.`]
    : [];

/** For tests only. */
export const _resetDouble = () => { cached = { at: 0, runs: [] }; };
