// Double Cardbits (Trevor, Dec 23 2026): "a campaign that targets people who opened one pack, and give them a 24 hour special
// offer for something crazy like 100% bonus up to 5000 cardbits".
//
// A bigger First Top-Up Bonus for a stated time, for accounts that opened a pack before it started and never bought Cardbits:
// +100% on the first purchase, up to 5,000 (or the normal +20% when that is more). It is paid through the First Top-Up Bonus
// (first-topup.server.ts: once per person, same ledger key, taken back on a refund) and takes its place. A Top-Up Bonus event
// running at the same time counts toward it, so the two never add up, and the New Collector Bonus isn't paid with it.
//
// Switch: the promo code row FIRST100 (Card Broker > Marketing), so it starts, ends or stops without a site restart. PERCENT,
// value = %, max bonus = cap, first top-up only, start and end required. The code itself can't be typed at checkout: the bonus is automatic. No row,
// row off, or outside its dates = the normal +20%. From its start on, every account also has the $25 button.
import type { Prisma, PrismaClient } from "@prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;
export const FIRST_DOUBLE_CODE = "FIRST100";
const REFRESH_MS = 30_000;

export type DoubleOffer = { pct: number; capBits: number; startsAt: Date; endsAt: Date };
let cached: { at: number; offer: DoubleOffer | null } = { at: 0, offer: null };

/** The offer's row when it is switched on and complete, whatever the time. `fresh` = read it now (money path). */
export async function doubleOffer(db: Db, opts: { fresh?: boolean; now?: number } = {}): Promise<DoubleOffer | null> {
  const now = opts.now ?? Date.now();
  if (!opts.fresh && now - cached.at < REFRESH_MS && now >= cached.at) return cached.offer;
  const r = await db.sitePromoCode.findUnique({ where: { code: FIRST_DOUBLE_CODE } });
  const offer = r && r.active && r.kind === "PERCENT" && r.firstTopupOnly && r.maxBonusBits && r.startsAt && r.endsAt ? { pct: r.value, capBits: r.maxBonusBits, startsAt: r.startsAt, endsAt: r.endsAt } : null;
  cached = { at: now, offer };
  return offer;
}

export const doubleRunning = (o: DoubleOffer | null, at = new Date()): o is DoubleOffer => !!o && at >= o.startsAt && at < o.endsAt;

/** Last known offer while it runs, for page copy (How It Works, Policies, Ask Latch). */
export const doubleLive = (at = new Date()) => (doubleRunning(cached.offer, at) ? cached.offer : null);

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
    ? [`- Double Cardbits (limited time, ends ${endsText(o.endsAt)}): accounts that opened a pack before the offer started and have never bought Cardbits get +${o.pct}% bonus Cardbits on their first Cardbits purchase, up to ${o.capBits.toLocaleString("en-US")} ($10 = 2,000, $50 = 10,000), instead of the +20% First Top-Up Bonus. A Top-Up Bonus event at the same time counts toward it, it doesn't add to it. Applied automatically, no code. Once per person. Accounts that see it have a countdown at the top of the site and in the Buy Cardbits window.`]
    : [];

/** For tests only. */
export const _resetDouble = () => { cached = { at: 0, offer: null }; };
