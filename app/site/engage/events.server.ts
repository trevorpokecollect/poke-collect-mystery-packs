// F11 limited editions and events (Trevor picked Nov 30 2026).
//
// - Events: staff schedule Double XP or Double Sparks windows (SiteEvent). During one, paid pack openings earn
//   that multiple of their pack XP or opening Sparks. A site-wide Double Sparks also multiplies Sparks from Missions,
//   Pokédex achievements, Daily/Weekly Missions, Community Goals and the share reward (Dec 16 2026; sparkBoost). Nothing else changes: no effect on spins, giveaway entries,
//   the Weekly Leaderboard (Cardbits spent) or pack odds. Demo Openings still earn nothing.
// - Limited packs: staff can mark a pack Limited until a date (SitePack.limitedUntil + limitedLabel). It shows a
//   Limited badge and countdown; when the date passes the badge goes away. Staff still decide when to retire it.
// Staff manage both from Card Broker through /internal/site-admin (ops "events", "event-create", "event-end", "pack-limited").
//
// 12 Days of Cardbit (Trevor, Dec 4 2026): one deal a day Dec 14-25, stored as SiteEvent rows with series "12days-2026".
// Deal kinds beyond Double XP / Double Sparks (each checked on the server where it applies):
// - free_shipping: one free ship request per customer, only for accounts that bought Cardbits (Trevor, Dec 10 2026;
//   app/site/promos/holiday-ship.server.ts). No Pack Pass free shipment used.
// - spark_shop_off: multiplier = % off Spark Shop prices (app/site/rewards/spark-shop.server.ts), max 50.
// - bits_back: multiplier = % of a paid pack's price back as Bonus Cardbits (ledger BONUS, ref promo:12days), up to
//   capBits per customer per deal; packId limits it to one pack. Max 10%.
// - mega_entries: multiplier = Christmas Eve Mega Giveaway entries per paid pack opened (packId optional).
// - spin_sparks: multiplier = bonus Sparks for each Daily Spin (online or mail-in).
// None changes pack odds, prices, top-up bonuses (the 5% cap on $500 stays) or Sell Back offers.
//
// Sell Back Bonus (Trevor, Dec 6 2026: win back held cheap cards the Booster/Bit/Wildcard pools need):
// - sellback_bonus: multiplier = Sell Back % of the card's Cardbit price (91 to 120) while the event runs, for cards
//   priced at or under capBits (100 to 3,000 Cardbits). The normal offer is 90%. The extra Cardbits are a separate
//   ledger BONUS row (ref = the copy, key <sell key>:sbb), so promotional credit stays identifiable. packId may list
//   packs ("prism,amethyst,bit", Dec 10 2026): then only cards those pools take qualify. Above 100% only cards already
//   in the vault when it started qualify. Pack Pass Ultimate's +3% doesn't stack on top (the higher offer wins). The automatic Welcome
//   Pack expiry sell-back doesn't get it. It is a targeted offer: no public site bar; collectors holding a covered card
//   get a "You Have a Special Offer" bell notice into My Vault. app/site/store/sellback-bonus.ts
//
// Pack Sale (Trevor, Dec 13 2026: "5% off and double XP" on the Booster Mystery Box for 12 hours):
// - pack_sale: multiplier = % off one pack's price (1 to 50) while it runs; packId is required. The server charges the
//   sale price on every paid purchase of that pack (Buy, multi-buy, Gift Packs) and the price goes back by itself when
//   the event ends. Rounded half up once per pack. Pack odds, Target EV and Sell Back offers don't change.
// - A Double XP event with a packId only doubles XP on that pack (eventMultiplier(..., packId)).
//
// Top-Up Bonus (Trevor, Dec 15 2026: "10% unlimited top up bonus tonight"):
// - topup_bonus: multiplier = % bonus Cardbits (1 to 25) on every Cardbits top-up whose checkout starts while it runs;
//   capBits = most per top-up (null = no cap). Stacks with every other bonus. app/site/promos/topup-event.server.ts
//
// Free Pack Spin (Trevor, Dec 16 2026: "a free pack spin on your first $20 top up for the night", $5 average):
// - topup_spin: multiplier = smallest top-up in dollars, capBits = the spin's average card value in Cardbits. A Cardbits
//   top-up of at least that much, started while it runs and credited, earns one free pack spin per account per event
//   (claimable after it ends too). app/site/promos/topup-spin.server.ts
//
// Slab Invasion (Trevor, Dec 14 2026: "add slabs into the current packs ... a slab invasion event"):
// - slab_invasion: packId lists the packs ("grail,gold,collector"). While it runs, those packs show a Slab Invasion
//   panel (slab count, chance a pack holds a slab, countdown) and the site bar announces it. The pools take graded
//   slabs only while the pack's itemKinds lists "slab" (staff set it for the event); slabs draw, reveal (3D spin), go
//   to the vault, sell back and ship exactly like the Slab Pack. Pack price, Target EV and the draw don't change.
//
// Stocking Stuffers (Trevor, Dec 21 2026: "after every pack opening, you get a bonus of some sort"):
// - pack_bonus: every paid pack opening while it runs rolls one stocking (Bonus Sparks, Bonus XP, Bonus Cardbits or a
//   Free Pack). multiplier 1 = standard odds, 2 = richer; capBits = the Free Pack's average value (default 500).
//   app/site/promos/stocking.server.ts. Pack odds, prices and Target EV don't change.
// - pack_present (Pick a Present, Dec 22 2026): every paid pack opening while it runs gets three hidden presents filled
//   from the same table; the member taps one and gets that one. app/site/promos/presents.server.ts.
//
// Free Pack Chance (Trevor, Dec 25 2026: "a chance to pull a free random pack with every pack"):
// - free_pack_chance: every paid pack opening while it runs can come with a Free Pack; multiplier = one per this many
//   thousand Cardbits of packs opened, capBits = the Free Pack's average value. app/site/promos/free-pack-chance.server.ts.
//
// Grail Tickets (Jan 2 2027): grail_ticket: a fixed number (capBits) of free Grail Packs hidden in paid packs; multiplier = one per
//   this many thousand Cardbits of packs opened. app/site/promos/grail-tickets.server.ts.
//
// Power Surge (Dec 30 2026):
// - power_surge: every paid pack opening while it runs rolls 2x, 3x, 5x or 10x for its own XP and Sparks, in place of
//   Double XP / Double Sparks. multiplier 1 = standard odds, 2 = richer. app/site/promos/power-surge.server.ts.
//
// Pack Pass first month off (Trevor, Dec 21 2026: "20% off your first month"):
// - pass_discount: multiplier = percent off. A Pack Pass checkout started while it runs, by an account that has never
//   paid for a plan, gets a one-time Stripe coupon on its first invoice. That month still credits the full monthly
//   Cardbits + monthly bonus; the usual first-month bonus Cardbits are skipped for it. Renewals are full price.
//   app/site/payments/stripe-subscriptions.server.ts + app/site/play/subscriptions.server.ts.
//
// Massive Restock (Trevor, Dec 29 2026: "a banner on the website for massive restocks"):
// - big_restock: only a banner above the packs with the best newly listed cards still in packs. multiplier = hours before
//   the start that a listing still counts as new. It has its own state field, so eventsView leaves it out (the site bar
//   and older open pages would not know it). app/site/promos/big-restock.server.ts
//
// EV Boost (Trevor, Dec 17 2026: "a 2% EV boost on everything except the booster mystery box", tonight):
// - ev_boost: multiplier = EV points added to each listed pack's Target EV, band and loop ceiling while it runs; packId
//   lists the packs ("grail,gold,..."). The automatic Reshuffle (every 10 minutes) then moves each pool up into the
//   raised band, and once the event ends the same Reshuffle brings it back down. Internal only: never shown on the site
//   (pack EV is never public), so eventsView leaves it out. Prices, odds tables and Sell Back offers don't change.
/** Live EV Boost: points + pack ids (null when none runs). Highest points win if two overlap. */
export async function evBoost(db: Db, now = new Date()) {
  const rows = (await upcoming(db, now)).filter((r) => r.kind === "ev_boost" && r.startsAt <= now && r.endsAt > now);
  const best = rows.sort((a, b) => b.multiplier - a.multiplier)[0];
  if (!best) return null;
  const packIds = (best.packId || "").split(",").map((x) => x.trim()).filter(Boolean);
  const pts = Math.min(NUMBER_RULES.ev_boost.max, Math.max(0, best.multiplier));
  return { id: best.id, pts, packIds, endsAt: best.endsAt.toISOString() };
}
/** Pack ids a live Slab Invasion covers (empty when none runs). */
export async function slabInvasion(db: Db, now = new Date()) {
  const rows = (await upcoming(db, now)).filter((r) => r.kind === "slab_invasion" && r.startsAt <= now && r.endsAt > now);
  const best = rows.sort((a, b) => b.endsAt.getTime() - a.endsAt.getTime())[0];
  if (!best) return null;
  const packIds = (best.packId || "").split(",").map((x) => x.trim()).filter(Boolean);
  return { id: best.id, title: best.title, packIds, endsAt: best.endsAt.toISOString() };
}
import type { Prisma, PrismaClient } from "@prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;
export const EVENT_KINDS = {
  double_xp: "Double XP",
  double_sparks: "Double Sparks",
  free_shipping: "Free Shipping",
  spark_shop_off: "Spark Shop Sale",
  bits_back: "Bonus Cardbits Back",
  mega_entries: "Mega Giveaway Entries",
  spin_sparks: "Daily Spin Bonus Sparks",
  sellback_bonus: "Sell Back Bonus",
  pack_sale: "Pack Sale",
  slab_invasion: "Slab Invasion",
  topup_bonus: "Top-Up Bonus",
  topup_spin: "Free Pack",
  topup_mystery: "Mystery Bonus",
  giveaway_entries: "Double Giveaway Entries",
  ev_boost: "EV Boost",
  pack_bonus: "Stocking Stuffers",
  pack_present: "Pick a Prize",
  free_pack_chance: "Free Pack Chance",
  grail_ticket: "Grail Tickets",
  pass_discount: "Pack Pass First Month Off",
  power_surge: "Power Surge",
  big_restock: "Massive Restock",
} as const;
export type EventKind = keyof typeof EVENT_KINDS;
export const TWELVE_DAYS = "12days-2026";
const MAX_MULTIPLIER = 3;
const MAX_DAYS = 14;
/** Limits per kind for the event's number (multiplier column). */
const NUMBER_RULES: Record<EventKind, { min: number; max: number; label: string }> = {
  double_xp: { min: 1.01, max: MAX_MULTIPLIER, label: "Multiplier" },
  double_sparks: { min: 1.01, max: MAX_MULTIPLIER, label: "Multiplier" },
  free_shipping: { min: 0, max: 1000, label: "Value" },
  spark_shop_off: { min: 1, max: 50, label: "Percent off" },
  bits_back: { min: 1, max: 10, label: "Percent back" },
  mega_entries: { min: 1, max: 100, label: "Entries per pack" },
  spin_sparks: { min: 1, max: 500, label: "Sparks per spin" },
  sellback_bonus: { min: 91, max: 120, label: "Sell Back percent" },
  pack_sale: { min: 1, max: 50, label: "Percent off" },
  slab_invasion: { min: 0, max: 1, label: "Unused" },
  topup_bonus: { min: 1, max: 25, label: "Bonus percent" },
  topup_spin: { min: 5, max: 500, label: "Smallest top-up ($)" },
  // Mystery Bonus (Jan 3 2027): each top-up of this many dollars or more gets a random 10% to 50% (app/site/promos/mystery-bonus.server.ts).
  topup_mystery: { min: 5, max: 500, label: "Smallest top-up ($)" },
  // Double Giveaway Entries (Dec 17 2026): 2x or 3x paid Daily Giveaway entries + the same for Mail-In postcards.
  giveaway_entries: { min: 2, max: 3, label: "Entries multiplier (2 or 3)" },
  // EV Boost (Dec 17 2026): EV points added to the listed packs' band and loop ceiling (staff only, never public).
  ev_boost: { min: 0.5, max: 3, label: "EV points" },
  // Stocking Stuffers (Dec 21 2026): 1 = standard odds, 2 = richer odds (app/site/promos/stocking.server.ts).
  pack_bonus: { min: 1, max: 2, label: "Odds (1 standard, 2 richer)" },
  // Pick a Present (Dec 22 2026): same odds table as Stocking Stuffers (app/site/promos/presents.server.ts).
  pack_present: { min: 1, max: 2, label: "Odds (1 standard, 2 richer)" },
  // Free Pack Chance (Dec 26 2026): 12 = one Free Pack per 12,000 Cardbits of packs (app/site/promos/free-pack-chance.server.ts).
  free_pack_chance: { min: 5, max: 100, label: "Thousand Cardbits of packs per Free Pack" },
  // Grail Tickets (Jan 2 2027): 400 = one ticket per 400,000 Cardbits of packs; capBits = tickets (app/site/promos/grail-tickets.server.ts).
  grail_ticket: { min: 20, max: 5000, label: "Thousand Cardbits of packs per Grail Ticket" },
  // Pack Pass first month off (Dec 21 2026): percent off an account's first paid month at Stripe checkout.
  pass_discount: { min: 5, max: 50, label: "Percent off first month" },
  // Power Surge (Dec 30 2026): 1 = standard odds, 2 = richer odds (app/site/promos/power-surge.server.ts).
  power_surge: { min: 1, max: 2, label: "Odds (1 standard, 2 richer)" },
  // Massive Restock (Dec 29 2026): a banner only. How far back a listing still counts as new (app/site/promos/big-restock.server.ts).
  big_restock: { min: 1, max: 72, label: "Hours of new listings before it starts" },
};

type Row = { kind: string; multiplier: number; startsAt: Date; endsAt: Date; title: string; id: string; capBits: number | null; packId: string | null; series: string | null };
let cache: { at: number; rows: Row[] } | null = null;
const CACHE_MS = 30_000;
const SELECT = { id: true, kind: true, title: true, multiplier: true, startsAt: true, endsAt: true, capBits: true, packId: true, series: true } as const;

async function upcoming(db: Db, now: Date) {
  // Only real-time reads use the cache (Dec 17 2026 fix): a staff preview reads at a future time, and caching that read
  // under its future timestamp hid live events (the +15% Top-Up Bonus bar) from everyone until that time arrived.
  const real = Math.abs(now.getTime() - Date.now()) < 5_000;
  if (real && cache && Date.now() - cache.at >= 0 && Date.now() - cache.at < CACHE_MS) return cache.rows;
  const rows = await db.siteEvent.findMany({
    where: { endsAt: { gt: now }, startsAt: { lt: new Date(now.getTime() + 7 * 86_400_000) } },
    orderBy: { startsAt: "asc" },
    select: SELECT,
  });
  if (real) cache = { at: Date.now(), rows };
  return rows;
}
export const clearEventCache = () => { cache = null; };

/**
 * The multiplier for a kind right now (1 when no event). Overlapping events of one kind don't stack: the highest wins.
 * An event with a packId counts only for that pack's openings (Dec 13 2026); without `packId` only site-wide events count.
 */
export async function eventMultiplier(db: Db, kind: "double_xp" | "double_sparks", now = new Date(), packId?: string | null) {
  const rows = await upcoming(db, now);
  const live = rows.filter((r) => r.kind === kind && r.startsAt <= now && r.endsAt > now && (!r.packId || r.packId === packId));
  return live.length ? Math.min(MAX_MULTIPLIER, Math.max(1, ...live.map((r) => r.multiplier))) : 1;
}

/**
 * Site-wide Double Sparks for Sparks earned outside pack openings (Trevor, Dec 16 2026: "2x sparks for all purchases,
 * missions, pokedex etc"): Missions and Pokédex achievements, Daily and Weekly Missions, Community Goals and the daily
 * share reward. Only site-wide events (no packId) count. Daily Spin prizes are not multiplied.
 */
export const sparkBoost = (db: Db, now = new Date()) => eventMultiplier(db, "double_sparks", now);
/** Sparks after a boost, rounded half up. */
export const boostSparks = (sparks: number, mult: number) => (sparks > 0 && mult > 1 ? Math.round(sparks * mult) : sparks);

/**
 * The live event of a kind (12 Days deals), the one with the biggest number when several overlap. With `packId`, only
 * events for every pack or for that pack count. Reads the database directly (no cache) when `fresh`, for money paths.
 */
export async function liveEvent(db: Db, kind: EventKind, now = new Date(), opts: { packId?: string; fresh?: boolean } = {}) {
  const rows = opts.fresh
    ? await db.siteEvent.findMany({ where: { kind, startsAt: { lte: now }, endsAt: { gt: now } }, select: SELECT })
    : (await upcoming(db, now)).filter((r) => r.kind === kind && r.startsAt <= now && r.endsAt > now);
  const ok = rows.filter((r) => !r.packId || !opts.packId || r.packId === opts.packId);
  return ok.sort((a, b) => b.multiplier - a.multiplier)[0] ?? null;
}

const viewOf = (r: Row, now: Date) => ({ id: r.id, kind: r.kind, title: r.title, multiplier: r.multiplier, capBits: r.capBits, packId: r.packId, series: r.series, live: r.startsAt <= now, startsAt: r.startsAt.toISOString(), endsAt: r.endsAt.toISOString() });

/** Live and upcoming (next 7 days) events for the site banner. */
export async function eventsView(db: Db, now = new Date()) {
  const rows = await upcoming(db, now);
  // EV Boost is internal (pack EV is never public): not sent to the site.
  return rows.filter((r) => r.kind !== "ev_boost" && r.kind !== "big_restock").map((r) => viewOf(r, now));
}

/** Every deal in a series (12 Days of Cardbit), in order, for the holiday page. */
export async function seriesView(db: Db, series = TWELVE_DAYS, now = new Date()) {
  const rows = await db.siteEvent.findMany({ where: { series }, orderBy: { startsAt: "asc" }, select: SELECT });
  return rows.map((r) => ({ ...viewOf(r, now), ended: r.endsAt <= now }));
}

/** Sale price for a pack: percent off, rounded half up once (3,750 at 5% off = 3,563). */
export const salePrice = (priceBits: number, pctOff: number) => Math.max(0, Math.round((priceBits * (100 - pctOff)) / 100));

/**
 * The live Pack Sale for one pack, or null. `fresh` reads the database (money paths); otherwise the 30 s cache, whose
 * rows carry their own start/end times so a sale still starts and ends on the second.
 */
export async function packSale(db: Db | Pick<PrismaClient, "siteEvent">, packId: string, now = new Date(), fresh = false) {
  const rows = fresh
    ? await db.siteEvent.findMany({ where: { kind: "pack_sale", packId, startsAt: { lte: now }, endsAt: { gt: now } }, select: SELECT })
    : (await upcoming(db as Db, now)).filter((r) => r.kind === "pack_sale" && r.packId === packId && r.startsAt <= now && r.endsAt > now);
  const best = rows.sort((a, b) => b.multiplier - a.multiplier)[0];
  if (!best) return null;
  const pct = Math.min(NUMBER_RULES.pack_sale.max, Math.max(NUMBER_RULES.pack_sale.min, Math.round(best.multiplier)));
  return { id: best.id, pct, endsAt: best.endsAt };
}

/** The pack with its price for a buyer right now (sale price while a Pack Sale runs). listPriceBits = the normal price. */
export async function withSalePrice<P extends { id: string; priceBits: number }>(db: Db | Pick<PrismaClient, "siteEvent">, pack: P, now = new Date(), fresh = true) {
  const sale = pack.priceBits > 0 ? await packSale(db, pack.id, now, fresh) : null;
  return sale
    ? { ...pack, priceBits: salePrice(pack.priceBits, sale.pct), listPriceBits: pack.priceBits, salePct: sale.pct, saleEndsAt: sale.endsAt.toISOString() as string | null }
    : { ...pack, listPriceBits: pack.priceBits, salePct: 0, saleEndsAt: null as string | null };
}

export class EventError extends Error {}

export async function createEvent(db: PrismaClient, actor: string, b: Record<string, unknown>) {
  const kind = String(b.kind ?? "") as EventKind;
  if (!(kind in EVENT_KINDS)) throw new EventError("Pick an event type from the list.");
  const rule = NUMBER_RULES[kind];
  const multiplier = Number(b.multiplier ?? (kind === "free_shipping" ? 1 : 2));
  if (!Number.isFinite(multiplier) || multiplier < rule.min || multiplier > rule.max) throw new EventError(`${rule.label} must be from ${rule.min} to ${rule.max}.`);
  const capBits = b.capBits == null || b.capBits === "" ? null : Number(b.capBits);
  if (kind === "bits_back" && (!Number.isInteger(capBits) || capBits! < 1 || capBits! > 5000)) throw new EventError("Set the most Bonus Cardbits one collector can get (1 to 5,000).");
  if (kind === "topup_bonus" && capBits != null && (!Number.isInteger(capBits) || capBits < 100)) throw new EventError("Leave the cap empty for no cap, or set at least 100 Bonus Cardbits per top-up.");
  if (kind === "topup_spin" && (!Number.isInteger(capBits) || capBits! < 100 || capBits! > 3000)) throw new EventError("Set the spin's average card value (100 to 3,000 Cardbits).");
  if (kind === "sellback_bonus" && (!Number.isInteger(capBits) || capBits! < 100 || capBits! > 3000)) throw new EventError("Set the highest card price that gets the Sell Back Bonus (100 to 3,000 Cardbits).");
  if ((kind === "pack_bonus" || kind === "pack_present") && (!Number.isInteger(multiplier) || (capBits != null && (!Number.isInteger(capBits) || capBits < 100 || capBits > 3000)))) throw new EventError("Stocking Stuffers / Pick a Prize odds are 1 or 2, and the Free Pack average is 100 to 3,000 Cardbits.");
  if (kind === "power_surge" && (!Number.isInteger(multiplier) || b.packId)) throw new EventError("Power Surge covers every pack, and its odds are 1 or 2.");
  if (kind === "pass_discount" && !Number.isInteger(multiplier)) throw new EventError("Percent off must be a whole number (5 to 50).");
  // Sell Back Bonus: packId may list the packs whose pools the cards must fit, comma-separated (Dec 10 2026).
  const packIds = b.packId ? [...new Set(String(b.packId).split(",").map((x) => x.trim()).filter(Boolean))] : [];
  if (kind !== "sellback_bonus" && kind !== "slab_invasion" && kind !== "ev_boost" && packIds.length > 1) throw new EventError("Pick one pack.");
  if (kind === "free_pack_chance" && (packIds.length || !Number.isInteger(multiplier) || (capBits != null && (!Number.isInteger(capBits) || capBits < 100 || capBits > 3000)))) throw new EventError("Free Pack Chance covers every pack, needs a whole number (5 to 100), and its Free Pack average is 100 to 3,000 Cardbits.");
  if (kind === "grail_ticket" && (packIds.length || !Number.isInteger(multiplier) || !Number.isInteger(capBits) || capBits! < 1 || capBits! > 100)) throw new EventError("Grail Tickets cover every pack, need a whole number (20 to 5,000), and 1 to 100 tickets.");
  if (kind === "topup_mystery" && (packIds.length || !Number.isInteger(multiplier))) throw new EventError("Mystery Bonus is for top-ups (no pack) and needs a whole number of dollars.");
  if (kind === "big_restock" && packIds.length) throw new EventError("Massive Restock covers every pack.");
  if (kind === "slab_invasion" && !packIds.length) throw new EventError("Pick the packs the slabs go into.");
  if (kind === "ev_boost" && !packIds.length) throw new EventError("Pick the packs that get the EV Boost.");
  if (kind === "pack_sale" && packIds.length !== 1) throw new EventError("Pick the pack that goes on sale.");
  if (kind === "giveaway_entries" && (!Number.isInteger(multiplier) || packIds.length)) throw new EventError("Double Giveaway Entries is 2 or 3 times entries, site-wide (no pack).");
  const packId = packIds.length ? packIds.join(",").slice(0, 120) : null;
  if (packIds.length && (await db.sitePack.count({ where: { id: { in: packIds } } })) !== packIds.length) throw new EventError("Pack not found.");
  const series = b.series ? String(b.series).slice(0, 40) : null;
  const startsAt = new Date(String(b.startsAt ?? ""));
  const endsAt = new Date(String(b.endsAt ?? ""));
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || endsAt <= startsAt) throw new EventError("Set a start and an end after it.");
  if (endsAt.getTime() - startsAt.getTime() > MAX_DAYS * 86_400_000) throw new EventError(`Events last at most ${MAX_DAYS} days.`);
  if (endsAt <= new Date()) throw new EventError("That end time has already passed.");
  const title = String(b.title ?? "").trim().slice(0, 60) || (kind === "sellback_bonus" ? EVENT_KINDS[kind] : kind === "giveaway_entries" ? (multiplier === 3 ? "Triple Giveaway Entries" : EVENT_KINDS[kind]) : kind === "pack_bonus" || kind === "pack_present" || kind === "free_pack_chance" || kind === "grail_ticket" || kind === "power_surge" || kind === "big_restock" || kind === "topup_mystery" ? EVENT_KINDS[kind] : kind === "pass_discount" ? `${multiplier}% Off Your First Pack Pass Month` : `${EVENT_KINDS[kind]}${multiplier === 2 ? "" : ` ×${multiplier}`}`);
  const row = await db.siteEvent.create({ data: { kind, title, multiplier, capBits: kind === "bits_back" || kind === "sellback_bonus" || kind === "topup_bonus" || kind === "topup_spin" || kind === "pack_bonus" || kind === "pack_present" || kind === "free_pack_chance" || kind === "grail_ticket" ? capBits : null, packId, series, startsAt, endsAt, createdBy: actor.slice(0, 120) } });
  clearEventCache();
  return row;
}

export async function endEvent(db: PrismaClient, id: unknown) {
  const now = new Date();
  const ev = typeof id === "string" ? await db.siteEvent.findUnique({ where: { id } }) : null;
  if (!ev) throw new EventError("Event not found.");
  // Ending a scheduled event before it starts removes it; ending a live one stops it now.
  if (ev.startsAt > now) await db.siteEvent.delete({ where: { id: ev.id } });
  else if (ev.endsAt > now) await db.siteEvent.update({ where: { id: ev.id }, data: { endsAt: now } });
  clearEventCache();
  return { ok: true };
}

export async function listEvents(db: PrismaClient) {
  return db.siteEvent.findMany({ orderBy: { startsAt: "desc" }, take: 50 });
}

export async function setPackLimited(db: PrismaClient, b: Record<string, unknown>) {
  const packId = String(b.packId ?? "");
  const pack = await db.sitePack.findUnique({ where: { id: packId }, select: { id: true } });
  if (!pack) throw new EventError("Pack not found.");
  if (b.until == null || b.until === "") {
    await db.sitePack.update({ where: { id: packId }, data: { limitedUntil: null, limitedLabel: null } });
    return { packId, limitedUntil: null };
  }
  const until = new Date(String(b.until));
  if (Number.isNaN(until.getTime()) || until <= new Date()) throw new EventError("Pick a future end date.");
  const label = String(b.label ?? "").trim().slice(0, 32) || "Limited";
  await db.sitePack.update({ where: { id: packId }, data: { limitedUntil: until, limitedLabel: label } });
  return { packId, limitedUntil: until.toISOString(), label };
}

// ---------- 12 Days of Cardbit (Dec 14-25, 2026) ----------

/** Central time is UTC-6 all December, so a Cardbit day D runs D 06:00Z to D+1 06:00Z. */
const ctDay = (d: number) => new Date(Date.UTC(2026, 11, d, 6));
type Plan = { day: number; kind: EventKind; multiplier: number; title: string; capBits?: number; packId?: string; endsAt?: Date };
/** Proposed to Trevor Dec 4 2026. "prism" is the Booster Pack. */
export const TWELVE_DAYS_PLAN: Plan[] = [
  { day: 14, kind: "free_shipping", multiplier: 1, title: "Day 1: Free Shipping Day" },
  { day: 15, kind: "double_xp", multiplier: 2, title: "Day 2: Double XP" },
  { day: 16, kind: "double_sparks", multiplier: 2, title: "Day 3: Double Sparks" },
  { day: 17, kind: "spark_shop_off", multiplier: 20, title: "Day 4: Spark Shop 20% Off" },
  { day: 18, kind: "bits_back", multiplier: 5, capBits: 500, title: "Day 5: 5% Bonus Cardbits Back" },
  { day: 19, kind: "double_xp", multiplier: 3, title: "Day 6: Triple XP" },
  { day: 20, kind: "spin_sparks", multiplier: 25, title: "Day 7: Spin Bonus Sparks" },
  { day: 21, kind: "bits_back", multiplier: 5, capBits: 500, packId: "prism", title: "Day 8: 5% Back on Booster Packs" },
  { day: 22, kind: "mega_entries", multiplier: 10, title: "Day 9: +10 Mega Entries per Pack" },
  { day: 23, kind: "double_xp", multiplier: 2, title: "Day 10: Double XP + Double Sparks" },
  // Last Call ends with the Mega Giveaway drawing (8 PM CT).
  { day: 24, kind: "mega_entries", multiplier: 25, title: "Day 11: Last Call, +25 Mega Entries", endsAt: new Date("2026-12-25T02:00:00Z") },
  { day: 25, kind: "bits_back", multiplier: 5, capBits: 1000, title: "Day 12: Christmas Day 5% Back" },
];
/** Day 7 also doubles pack Sparks and Day 10 pairs Double XP with Double Sparks. */
const PLAN_EXTRAS: Plan[] = [
  { day: 20, kind: "double_sparks", multiplier: 2, title: "Day 7: Double Sparks" },
  { day: 23, kind: "double_sparks", multiplier: 2, title: "Day 10: Double XP + Double Sparks" },
];

/** Staff "Load 12 Days Schedule" (Card Broker → Holiday): creates the plan once. Staff can then end or add deals. */
export async function loadTwelveDays(db: PrismaClient, actor: string) {
  if (await db.siteEvent.count({ where: { series: TWELVE_DAYS } })) throw new EventError("The 12 Days schedule is already loaded. End or add single deals instead.");
  const rows = [...TWELVE_DAYS_PLAN, ...PLAN_EXTRAS].map((p) => ({
    kind: p.kind, title: p.title, multiplier: p.multiplier, capBits: p.capBits ?? null, packId: p.packId ?? null, series: TWELVE_DAYS,
    startsAt: ctDay(p.day), endsAt: p.endsAt ?? ctDay(p.day + 1), createdBy: actor.slice(0, 120),
  }));
  await db.siteEvent.createMany({ data: rows });
  clearEventCache();
  return { created: rows.length };
}

/** Short customer wording for a deal ("2× XP on Every Paid Pack"). Same text as the site banner. */
export function dealText(e: { kind: string; multiplier: number; capBits?: number | null; packId?: string | null; title?: string }, packTitle?: string | null) {
  const n = e.multiplier;
  const on = packTitle ? ` on ${packTitle}s` : " on Every Paid Pack";
  switch (e.kind) {
    case "double_xp": return `${n === 2 ? "2×" : n + "×"} XP${on}`;
    case "double_sparks": return `${n === 2 ? "2×" : n + "×"} Sparks${packTitle ? on : " on Packs, Missions & Pokédex"}`; // site-wide also doubles missions (Dec 16 2026)
    case "free_shipping": return "One Free Ship Request for Collectors Who've Bought Cardbits";
    case "spark_shop_off": return `${n}% Off Everything in the Spark Shop`;
    case "bits_back": return `${n}% Back in Bonus Cardbits${on} (Up to ${(e.capBits ?? 0).toLocaleString("en-US")})`;
    case "mega_entries": return `+${n} Mega Giveaway Entries for Each Paid Pack`;
    case "spin_sparks": return `+${n} Bonus Sparks With Every Daily Spin`;
    case "sellback_bonus": return `${n}% Sell Back on Cards Worth Up to ${(e.capBits ?? 0).toLocaleString("en-US")} Cardbits${e.packId ? " That Our Packs Need" : ""}`;
    case "pack_sale": return `${n}% Off${packTitle ? " the " + packTitle : ""}`;
    case "topup_spin": return /\bevery\b/i.test(e.title ?? "") ? `A Free Pack for Every $${n} You Top Up` : `Free Pack With Your First $${n}+ Top-Up`;
    case "pack_bonus": return "A Surprise Bonus After Every Paid Pack";
    case "topup_mystery": return "A Mystery Bonus on Bigger Top-Ups";
    case "pack_present": return "Pick a Prize After Every Paid Pack";
    case "pass_discount": return `${n}% Off Your First Pack Pass Month`;
    case "topup_bonus": return `+${n}% Bonus Cardbits on Every Top-Up${e.capBits ? ` (Up to ${e.capBits.toLocaleString("en-US")})` : ""}`;
    default: return "";
  }
}

/** Runs 12 hours or more, so its copy says "Today" and not "Tonight" (Pack Pass first month off, all day Dec 27 2026). */
export const longEvent = (e: { startsAt: Date; endsAt: Date }) => e.endsAt.getTime() - e.startsAt.getTime() >= 12 * 3600_000;

/**
 * Today's 12 Days of Cardbit deal for its slim bar above the packs (Trevor, Dec 21 2026: "change the holiday event banner
 * that currently says 2x XP to a slim banner like the event banners that explains today's bonus"). The live series deal
 * (the main half when a day pairs with Double Sparks), with a plain-English line on how it works. Null when none is live.
 */
export async function holidayDealView(db: Db, now = new Date(), series = TWELVE_DAYS) {
  const rows = (await upcoming(db, now)).filter((r) => r.series === series && r.startsAt <= now && r.endsAt > now);
  const main = rows.find((r) => r.kind !== "double_sparks") ?? rows[0];
  if (!main) return null;
  const extra = rows.find((r) => r !== main);
  const day = /^Day\s+(\d+)/i.exec(main.title)?.[1] ?? null;
  const name = main.title.replace(/^Day\s+\d+\s*:\s*/i, "") || dealText(main);
  return { id: main.id, kind: main.kind, day: day ? Number(day) : null, title: name, deal: dealText(main) + (extra ? ` + ${dealText(extra)}` : ""), how: dealHow(main), endsAt: main.endsAt.toISOString() };
}

/** One sentence on how a deal works, for the 12 Days slim bar (customer-facing; never values or odds). */
function dealHow(e: { kind: string; multiplier: number; capBits: number | null }) {
  const n = e.multiplier;
  switch (e.kind) {
    case "double_xp": return `Every paid pack you open today earns ${n === 2 ? "double" : n + "×"} XP, so you level up and unlock rewards faster.`;
    case "double_sparks": return `Sparks from paid packs, missions and the Pokédex are ${n === 2 ? "doubled" : "multiplied " + n + "×"} today. Spend them in the Spark Shop.`;
    case "mega_entries": return `Every paid pack adds +${n} entries to the Mega Giveaway, drawn Thursday, December 24 at 8 PM CT.`;
    case "bits_back": return `Get ${n}% of each paid pack's price back as Bonus Cardbits${e.capBits ? `, up to ${e.capBits.toLocaleString("en-US")} today` : ""}.`;
    case "free_shipping": return "If you've ever bought Cardbits, your next ship request today ships free.";
    case "spark_shop_off": return `Everything in the Spark Shop is ${n}% off today.`;
    case "spin_sparks": return `Every Daily Spin today adds +${n} bonus Sparks.`;
    default: return "Today's deal is added automatically. No code needed.";
  }
}
