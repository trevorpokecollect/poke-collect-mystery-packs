// Top-Up Bonus event (Trevor, Dec 15 2026: "a 10% unlimited top up bonus tonight would really drive cash flow").
//
// SiteEvent kind topup_bonus: multiplier = % bonus (1-25) on the paid Cardbits of every Cardbits top-up whose
// checkout is STARTED while the event runs (SiteTopup.createdAt, so a checkout begun at 11:59 PM still earns it).
// capBits = most bonus per top-up (null = no cap). Gift card purchases (kind GIFT) and Pack Pass payments don't get it.
// It stacks with the $500 5% bonus, promo codes (ROUND2NOW etc.), the First Top-Up Bonus and Pack Pass bonuses.
//
// The bonus rides inside SiteTopup.bonusBits (so Stripe's line item, the receipt and refund/chargeback claw-back all
// include it) and SiteTopup.eventBits/eventId record the part that came from the event. At credit it gets its own
// ledger BONUS row (idempotency topup:<id>:event, note "Top-Up Bonus Event (+N%)"), separate from the package/promo
// bonus row, so promotional credit stays identifiable.
import type { Prisma, PrismaClient } from "@prisma/client";
import { liveEvent, longEvent } from "../engage/events.server";

type Db = PrismaClient | Prisma.TransactionClient;

export const TOPUP_EVENT_MAX_PCT = 25;
const pctOf = (m: number) => Math.min(TOPUP_EVENT_MAX_PCT, Math.max(1, Math.round(m)));
/**
 * Smallest top-up in dollars that gets the bonus (Trevor, Dec 19 2026: "Free Pack & 5% Bonus on $50+"): written in the
 * event title as "$50+" (no schema change before that night's launch). No "$N+" in the title = every top-up.
 */
export const minDollarsOf = (title: string | null | undefined) => {
  const m = /\$(\d{1,4})\+/.exec(String(title ?? ""));
  return m ? Number(m[1]) : 0;
};

/** Bonus for a checkout started at `at` (fresh database read: money path). Null when no event or nothing to add. */
export async function topupEventBonus(db: Db, baseBits: number, at = new Date()) {
  if (!Number.isSafeInteger(baseBits) || baseBits <= 0) return null;
  const ev = await liveEvent(db, "topup_bonus", at, { fresh: true });
  if (!ev) return null;
  // Paid Cardbits = 100 per dollar, so a $50 minimum = 5,000 paid Cardbits.
  if (baseBits < minDollarsOf(ev.title) * 100) return null;
  const pct = pctOf(ev.multiplier);
  let bits = Math.floor((baseBits * pct) / 100);
  if (ev.capBits != null && ev.capBits > 0) bits = Math.min(bits, ev.capBits);
  return bits > 0 ? { id: ev.id, pct, bits } : null;
}

/**
 * Double XP / Double Sparks running on every paid pack at least as long as the bonus, for one line in its bar (Trevor,
 * Dec 26 2026: "We could do a double sparks & do day too"): at most two event bars show, so they never get their own.
 * Sale, series (12 Days) and one-pack multipliers are said elsewhere.
 */
async function alongside(db: Db, endsAt: Date, now: Date) {
  const rows = await Promise.all((["double_xp", "double_sparks"] as const).map((k) => liveEvent(db, k, now, { packId: "-" }))); // "-" = site-wide rows only
  return rows.flatMap((r, i) => (r && !r.series && r.multiplier === 2 && r.endsAt >= endsAt ? [i ? "Double Sparks" : "Double XP"] : []));
}

/**
 * Double XP / Double Sparks on every paid pack, for their own bar when no Top-Up Bonus runs (Dec 30 2026: the bar only
 * came with a Top-Up Bonus before, so a plain Double day had none). Null when neither runs.
 */
export async function doubleDayView(db: Db, now = new Date()) {
  const rows = await Promise.all((["double_xp", "double_sparks"] as const).map((k) => liveEvent(db, k, now, { packId: "-" })));
  const on = rows.flatMap((r, i) => (r && !r.packId && !r.series && r.multiplier === 2 ? [{ name: i ? "Double Sparks" : "Double XP", endsAt: r.endsAt }] : []));
  if (!on.length) return null;
  return { also: on.map((x) => x.name), endsAt: new Date(Math.min(...on.map((x) => x.endsAt.getTime()))).toISOString() };
}

/** What the Buy Cardbits window and site bar show (30 s cache), or null. */
export async function topupEventView(db: Db, now = new Date()) {
  const ev = await liveEvent(db, "topup_bonus", now);
  if (!ev) return null;
  return { id: ev.id, title: ev.title, pct: pctOf(ev.multiplier), capBits: ev.capBits && ev.capBits > 0 ? ev.capBits : null, minDollars: minDollarsOf(ev.title) || null, endsAt: ev.endsAt.toISOString(), also: await alongside(db, ev.endsAt, now) };
}

/**
 * Free Pack (topup_spin) + Bonus Cardbits Back (bits_back, site-wide, not a 12 Days deal) live now, for one banner above
 * the packs (Trevor, Dec 19 2026: "We should make sure there's one for the top up bonuses"). Null when neither runs.
 */
export async function nightDealsView(db: Db, now = new Date()) {
  const [spin, back] = await Promise.all([liveEvent(db, "topup_spin", now), liveEvent(db, "bits_back", now)]);
  const b = back && !back.packId && !back.series ? back : null;
  if (!spin && !b) return null;
  const ends = [spin?.endsAt, b?.endsAt].filter(Boolean).map((d) => (d as Date).getTime());
  return {
    freePackMin: spin ? Math.max(5, Math.round(spin.multiplier)) : null,
    freePackEvery: spin ? /\bevery\b/i.test(spin.title) : false, // unlimited Free Packs (Dec 21 2026)
    backPct: b ? Math.round(b.multiplier) : null,
    backCap: b?.capBits ?? null,
    allDay: [spin, b].every((e) => !e || longEvent(e)), // "Today" instead of "Tonight" (Trevor, Dec 27 2026: the $35 one runs all day)
    endsAt: new Date(Math.min(...ends)).toISOString(),
  };
}
