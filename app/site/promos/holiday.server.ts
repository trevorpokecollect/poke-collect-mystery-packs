// Holiday events on cardbit.com (Trevor, Dec 4 2026: "Let's do 1, 2, 3, 4, 5, 6"). This file holds two of them:
//
// 1. Holiday Advent Calendar (Dec 7-25). One door a day for signed-in collectors. Every door pays a FIXED reward, the
//    same for everyone (no chance), so the doors themselves aren't a sweepstakes. Doors 1-6 come back once as the
//    Catch-Up Door (Dec 7-13). A door you don't open on its day locks. The Dec 25 door holds one card from the
//    "holiday-advent" prize pool for collectors who opened at least ADVENT_CARD_MIN_DOORS doors (or sent a mail-in
//    postcard); which card is random, so Official Rules section E covers it, with a total prize cap.
//    Trevor, Dec 10 2026: "the free cards need to only go to people who have purchased cardbits". Online, the card
//    also needs a Cardbits purchase (hasFirstPurchase: credited top-up, not a gift card, or a paid Pack Pass month) by
//    the time Door 25 is opened; otherwise the door pays the fallback Bonus Cardbits. The free mail-in postcard still
//    qualifies on its own (Official Rules E3), so the card never requires a purchase.
// 6. Christmas Eve Mega Giveaway (entries Dec 7 - Dec 24 8 PM CT, drawing Dec 24 8 PM CT). One drawing on the same
//    engine as the Daily Giveaway (committed seed, snapshot hash, staff never win) under its own shop key, with
//    several winners. Entries: Advent doors, paid top-ups (1 per 100 paid Cardbits, never bonus), 12 Days deals and
//    mail-in postcards (Official Rules section F).
//
// 12 Days of Cardbit (4) runs on SiteEvent rows (series "12days-2026"); see app/site/engage/events.server.ts.
//
// Money rules: Advent Cardbits are promotional (ledger BONUS, ref promo:advent); Mega Giveaway prizes are REWARD rows
// (ref promo:mega-giveaway), like the Daily Giveaway prize. Neither can be cashed out. Self-exclusion pauses
// the doors like Daily Spins; a cool-off doesn't (free rewards, Trevor Dec 14 2026). Online doors allow ADVENT_ACCOUNTS_PER_IP accounts per connection per door, like
// Daily Spins.
import { randomInt } from "node:crypto";
import type { Prisma, PrismaClient, SiteCustomer } from "@prisma/client";
import { applyLedger } from "../core/ledger.server";
import { assertNotExcluded } from "../play/limits.server";
import { promoIneligibleEmail } from "../shipping/staff.server";
import { awardXp } from "../../lib/cardbit-levels.server";
import { cardbitDay } from "../../lib/cardbit-levels";
import { spinIpKey } from "../../lib/cardbit-spinner.server";
import { SITE_REWARDS_SHOP } from "../../lib/cardbit-flags.server";
import { siteLevelsOn, siteSparksOn } from "../rewards/rewards.server";
import { copyValues } from "../rewards/spin-pools.server";
import { ensureBaseline } from "../core/restock.server";
import { tierFor, tierRules } from "../store/tiers";
import { cardImage } from "../core/card-image";
import { lockDesk, post, sha } from "../../giveaway/entries.server";
import { drawWinners, newSeed, snapshotHash } from "../../giveaway/draw";
import { giveawayRegionOk, paidEntries } from "../../giveaway/rules";
import { liveEvent } from "../engage/events.server";
import { addNotice } from "../engage/notices.server";
import { hasFirstPurchase } from "./promos.server";
import { advisoryLock } from "../core/lock-wait.server";

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

// ---------- Switches ----------

export const HOLIDAY_KEY = "cardbit-site:holiday";
export type HolidayLevel = "standard" | "lean" | "bigmega";
export type HolidaySettings = { advent: boolean; mega: boolean; level: HolidayLevel };
const DEFAULTS: HolidaySettings = { advent: false, mega: false, level: "standard" };
let settingsCache: { at: number; v: HolidaySettings } | null = null;

/** Staff switches (Card Broker → Holiday). Both events start OFF; nothing pays until staff turn them on. */
export async function holidaySettings(db: Db, fresh = false): Promise<HolidaySettings> {
  if (!fresh && settingsCache && Date.now() - settingsCache.at < 15_000) return settingsCache.v;
  const row = await db.appValue.findUnique({ where: { key: HOLIDAY_KEY } });
  let v = DEFAULTS;
  try {
    const p = row ? JSON.parse(row.value) : {};
    v = { advent: p.advent === true, mega: p.mega === true, level: (["standard", "lean", "bigmega"] as const).includes(p.level) ? p.level : "standard" };
  } catch { /* defaults */ }
  settingsCache = { at: Date.now(), v };
  return v;
}

export async function setHolidaySettings(db: PrismaClient, actor: string, input: Record<string, unknown>) {
  const cur = await holidaySettings(db, true);
  const level = (["standard", "lean", "bigmega"] as const).includes(input.level as HolidayLevel) ? (input.level as HolidayLevel) : cur.level;
  const next: HolidaySettings = {
    advent: typeof input.advent === "boolean" ? input.advent : cur.advent,
    mega: typeof input.mega === "boolean" ? input.mega : cur.mega,
    level,
  };
  // The reward level can't change once anyone has opened a door or earned a Mega entry: the Official Rules and every
  // stored door reward are fixed from the first claim.
  if (level !== cur.level && ((await db.siteAdventClaim.count({ where: { event: ADVENT_EVENT } })) || (await db.cardbitGiveawayEvent.count({ where: { shop: MEGA_SHOP } }))))
    throw new HolidayError("The reward level is locked once collectors have opened doors or earned entries.", 409);
  await db.appValue.upsert({ where: { key: HOLIDAY_KEY }, create: { key: HOLIDAY_KEY, value: JSON.stringify(next) }, update: { value: JSON.stringify(next) } });
  await db.cardbitGiveawayAudit.create({ data: { shop: MEGA_SHOP, actor: actor.slice(0, 120), action: "holiday-settings", detail: JSON.stringify(next) } });
  settingsCache = null;
  return next;
}

export class HolidayError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message);
    this.name = "HolidayError";
  }
}

// ---------- Holiday Advent Calendar ----------

export const ADVENT_EVENT = "advent-2026";
export const ADVENT_YEAR_MONTH = "2026-12";
export const ADVENT_FIRST = 7;
export const ADVENT_LAST = 25;
export const CATCH_UP_DOOR = 0;
/** The Bonus Door (shown as "Bonus Door", was "Catch-Up"; Trevor Dec 5) can be opened once on any day Dec 7-13. */
export const CATCH_UP_LAST_DAY = 13;
export const ADVENT_ACCOUNTS_PER_IP = 3;
/** Doors needed (Dec 7-24, the Catch-Up Door counts as one) for the Dec 25 card. A mail-in postcard also qualifies. */
export const ADVENT_CARD_MIN_DOORS = 10;
export const ADVENT_CARD_POOL = "holiday-advent";

export type DoorReward = { bits?: number; sparks?: number; xp?: number; entries?: number; card?: boolean };
type Level = {
  weekdayBits: number; // Mon / Wed / Fri
  tueThu: { sparks: number; xp: number };
  weekend: { bits: number; sparks: number };
  eve: { bits: number; entries: number }; // Dec 24 (on top of the per-door entries)
  catchUp: { sparks: number; xp: number };
  doorEntries: number; // Mega Giveaway entries for every door Dec 7-24 and the Catch-Up Door
  card: { minBits: number; maxBits: number; fallbackBits: number; totalCapBits: number };
  mega: number[]; // Mega Giveaway prizes in Cardbits, first place first
};

/** Proposed to Trevor Dec 4 2026 (decision card). Amounts in Cardbits (100 = $1). */
export const LEVELS: Record<HolidayLevel, Level> = {
  standard: {
    weekdayBits: 25,
    tueThu: { sparks: 75, xp: 20 },
    weekend: { bits: 75, sparks: 100 },
    eve: { bits: 150, entries: 10 },
    catchUp: { sparks: 100, xp: 50 },
    doorEntries: 10,
    card: { minBits: 300, maxBits: 1000, fallbackBits: 50, totalCapBits: 250_000 },
    mega: [25_000, ...Array(10).fill(2_500)],
  },
  lean: {
    weekdayBits: 10,
    tueThu: { sparks: 50, xp: 15 },
    weekend: { bits: 50, sparks: 75 },
    eve: { bits: 100, entries: 10 },
    catchUp: { sparks: 75, xp: 30 },
    doorEntries: 10,
    card: { minBits: 200, maxBits: 500, fallbackBits: 50, totalCapBits: 125_000 },
    mega: [25_000, ...Array(10).fill(2_500)],
  },
  bigmega: {
    weekdayBits: 25,
    tueThu: { sparks: 75, xp: 20 },
    weekend: { bits: 75, sparks: 100 },
    eve: { bits: 150, entries: 10 },
    catchUp: { sparks: 100, xp: 50 },
    doorEntries: 10,
    card: { minBits: 300, maxBits: 1000, fallbackBits: 50, totalCapBits: 250_000 },
    mega: [100_000, ...Array(10).fill(10_000)],
  },
};

const pad = (n: number) => String(n).padStart(2, "0");
export const doorDay = (door: number) => `${ADVENT_YEAR_MONTH}-${pad(door)}`;
const weekday = (door: number) => new Date(doorDay(door) + "T12:00:00Z").getUTCDay(); // 0 Sun .. 6 Sat

/** The fixed reward behind a door (the Dec 25 card door shows `card`). */
export function doorReward(level: HolidayLevel, door: number): DoorReward {
  const L = LEVELS[level];
  if (door === CATCH_UP_DOOR) return { ...L.catchUp, entries: L.doorEntries };
  if (door === 25) return { card: true };
  if (door === 24) return { bits: L.eve.bits, entries: L.doorEntries + L.eve.entries };
  const wd = weekday(door);
  if (wd === 0 || wd === 6) return { ...L.weekend, entries: L.doorEntries };
  if (wd === 2 || wd === 4) return { ...L.tueThu, entries: L.doorEntries };
  return { bits: L.weekdayBits, entries: L.doorEntries };
}

/** What a door pays right now: from the Mega drawing (Dec 24 8 PM CT) on, doors stop adding entries, so none are shown. */
export function doorRewardAt(level: HolidayLevel, door: number, now = new Date()): DoorReward {
  const { entries, ...rest } = doorReward(level, door);
  return entries && now < MEGA_CLOSES ? { ...rest, entries } : rest;
}

/** The most one collector can earn (Official Rules + How It Works). */
export function adventMax(level: HolidayLevel) {
  const out = { bits: 0, sparks: 0, xp: 0, entries: 0 };
  for (const d of [CATCH_UP_DOOR, ...range(ADVENT_FIRST, 24)]) {
    const r = doorReward(level, d);
    out.bits += r.bits ?? 0; out.sparks += r.sparks ?? 0; out.xp += r.xp ?? 0; out.entries += r.entries ?? 0;
  }
  return out;
}
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

/** Which door is openable on `day` (YYYY-MM-DD, Central), as [today's door, catch-up open?]. */
export function openDoorsOn(day: string) {
  if (!day.startsWith(ADVENT_YEAR_MONTH + "-")) return { today: null as number | null, catchUp: false };
  const d = Number(day.slice(8));
  return { today: d >= ADVENT_FIRST && d <= ADVENT_LAST ? d : null, catchUp: d >= ADVENT_FIRST && d <= CATCH_UP_LAST_DAY };
}

export type DoorState = "locked" | "open" | "opened" | "missed";
export type DoorView = { door: number; day: string; state: DoorState; reward: DoorReward; got?: { bits: number; sparks: number; xp: number; entries: number; card: { title: string; imageUrl: string | null; tier: string | null } | null } };

/** The calendar for one collector (or a visitor when customerId is null). */
export async function adventView(db: PrismaClient, customerId: string | null, now = new Date()) {
  const s = await holidaySettings(db);
  const today = cardbitDay(now);
  const { today: openDoor, catchUp } = openDoorsOn(today);
  const claims = customerId ? await db.siteAdventClaim.findMany({ where: { event: ADVENT_EVENT, customerId } }) : [];
  const byDoor = new Map(claims.map((c) => [c.door, c]));
  const cards = new Map<string, { title: string; imageUrl: string | null; tier: string | null }>();
  const copyIds = claims.map((c) => c.copyId).filter((x): x is string => !!x);
  if (copyIds.length)
    for (const c of await db.siteCopy.findMany({ where: { id: { in: copyIds } } })) cards.set(c.id, { title: c.title, imageUrl: cardImage(c), tier: c.pulledTier });
  const view = (door: number, state: DoorState): DoorView => {
    const c = byDoor.get(door);
    return {
      door, day: door === CATCH_UP_DOOR ? `${doorDay(ADVENT_FIRST)}..${doorDay(CATCH_UP_LAST_DAY)}` : doorDay(door), state,
      reward: doorRewardAt(s.level, door, now),
      ...(c ? { got: { bits: c.bits, sparks: c.sparks, xp: c.xp, entries: c.entries, card: c.copyId ? cards.get(c.copyId) ?? null : null } } : {}),
    };
  };
  const doors: DoorView[] = [];
  const dNum = today.startsWith(ADVENT_YEAR_MONTH) ? Number(today.slice(8)) : today < ADVENT_YEAR_MONTH ? 0 : 99;
  for (const door of range(ADVENT_FIRST, ADVENT_LAST)) {
    const state: DoorState = byDoor.has(door) ? "opened" : door === openDoor && s.advent ? "open" : door < dNum ? "missed" : "locked";
    doors.push(view(door, state));
  }
  const catchState: DoorState = byDoor.has(CATCH_UP_DOOR) ? "opened" : catchUp && s.advent ? "open" : dNum > CATCH_UP_LAST_DAY ? "missed" : "locked";
  const counted = claims.filter((c) => c.door !== 25).length;
  const mailIn = customerId ? await db.cardbitMailIn.count({ where: { shop: SITE_REWARDS_SHOP, promo: "advent", customerId, status: "accepted" } }) : 0;
  const bought = customerId ? await hasFirstPurchase(db, customerId) : false;
  return {
    on: s.advent,
    level: s.level,
    today,
    catchUp: view(CATCH_UP_DOOR, catchState),
    doors,
    opened: counted,
    cardMinDoors: ADVENT_CARD_MIN_DOORS,
    cardQualified: (counted >= ADVENT_CARD_MIN_DOORS && bought) || mailIn > 0,
    // 10+ doors but no Cardbits purchase yet (and no mail-in postcard): the card waits for a purchase.
    cardNeedsPurchase: counted >= ADVENT_CARD_MIN_DOORS && !bought && mailIn === 0,
    max: adventMax(s.level),
    card: { minBits: LEVELS[s.level].card.minBits, maxBits: LEVELS[s.level].card.maxBits },
  };
}

/** Plain words for a door's reward, for the bell ("75 Bonus Cardbits + 100 Sparks + 10 Mega Giveaway entries"). */
export function doorRewardText(r: DoorReward) {
  const n = (x: number) => x.toLocaleString("en-US");
  if (r.card) return "A Pokémon card if you opened 10+ doors and have bought Cardbits (otherwise 50 Bonus Cardbits)";
  return [r.bits && `${n(r.bits)} Bonus Cardbits`, r.sparks && `${n(r.sparks)} Sparks`, r.xp && `${n(r.xp)} XP`, r.entries && `${n(r.entries)} Mega Giveaway entries`].filter(Boolean).join(" + ");
}

/**
 * Daily "Door N Is Open" bell notice (Trevor, Dec 7 2026: "a site bell ... every day"). Called when a signed-in
 * collector's bell loads. Adds one notice per door per collector (dedupeKey advent-door-N) only while the calendar is
 * on and they haven't opened today's door yet; once they open it, the notice is marked read so the bell clears.
 */
export async function ensureAdventNotice(db: PrismaClient, customerId: string, now = new Date()) {
  const s = await holidaySettings(db);
  if (!s.advent) return null;
  const { today: door } = openDoorsOn(cardbitDay(now));
  if (door == null) return null;
  const dedupeKey = `advent-door-${door}`;
  const claimed = await db.siteAdventClaim.findUnique({ where: { event_customerId_door: { event: ADVENT_EVENT, customerId, door } }, select: { id: true } });
  if (claimed) {
    await db.siteNotice.updateMany({ where: { customerId, dedupeKey: `${customerId}:${dedupeKey}`, readAt: null }, data: { readAt: now } });
    return null;
  }
  return addNotice(db, customerId, {
    kind: "advent",
    title: door === 25 ? "Door 25 Is Open: Merry Christmas!" : `Door ${door} Is Open`,
    body: `Today's Holiday Advent Calendar gift: ${doorRewardText(doorRewardAt(s.level, door, now))}. Open it before midnight CT.`,
    href: "/holiday",
    dedupeKey,
  });
}

/** Advent card prize value already awarded (Official Rules E: total cap). */
export async function adventCardTotal(db: Db) {
  const r = await db.siteAdventClaim.aggregate({ where: { event: ADVENT_EVENT, copyId: { not: null } }, _sum: { valueBits: true } });
  return r._sum.valueBits ?? 0;
}

async function drawAdventCard(tx: Tx, level: HolidayLevel, customerId: string, claimId: string) {
  const pool = await tx.sitePack.findUnique({ where: { id: ADVENT_CARD_POOL } });
  if (!pool) return null;
  await advisoryLock(tx, `site-pack:${ADVENT_CARD_POOL}`);
  await ensureBaseline(tx, ADVENT_CARD_POOL, "holiday");
  const cands = await tx.siteCopy.findMany({ where: { packId: ADVENT_CARD_POOL, status: "POOLED", ownerId: null }, orderBy: { id: "asc" } });
  if (!cands.length) return null;
  const values = await copyValues(tx, cands);
  const { minBits, maxBits, totalCapBits } = LEVELS[level].card;
  const cap = Math.min(maxBits, totalCapBits - (await adventCardTotal(tx)));
  const all = cands.map((c, i) => ({ c, v: values[i] })).filter((x) => x.v != null && x.v > 0 && x.v <= cap);
  // Prefer cards in the advertised range; if the range is empty, any priced card under the cap still beats Cardbits.
  const inRange = all.filter((x) => x.v! >= minBits);
  const ok = inRange.length ? inRange : all;
  if (!ok.length) return null;
  const pick = ok[randomInt(ok.length)];
  const n = await tx.siteCopy.updateMany({
    where: { id: pick.c.id, status: "POOLED", packId: ADVENT_CARD_POOL, ownerId: null },
    data: { status: "VAULTED", ownerId: customerId, packId: null, restockId: null, orderId: "advent:" + claimId, pulledTier: tierFor(pick.v, tierRules(pool.tierRules)) ?? "Unpriced", acquiredVia: "advent" },
  });
  if (!n.count) return null;
  await tx.siteCopyEvent.create({ data: { copyId: pick.c.id, fromStatus: "POOLED", toStatus: "VAULTED", actor: `customer:${customerId}`, reason: `advent calendar ${claimId}` } });
  return { copyId: pick.c.id, valueBits: pick.v! };
}

async function addSparks(tx: Tx, customerId: string, eventKey: string, amount: number, source: string, note: string) {
  const shop = SITE_REWARDS_SHOP;
  await tx.$executeRaw`INSERT INTO "CardbitSparkWallet" (shop, "customerId") VALUES (${shop}, ${customerId}) ON CONFLICT (shop, "customerId") DO NOTHING`;
  await tx.cardbitSparkTxn.create({ data: { shop, customerId, eventKey, kind: "holiday", delta: amount, source, note } });
  await tx.cardbitSparkWallet.update({ where: { shop_customerId: { shop, customerId } }, data: { balance: { increment: amount } } });
}

/**
 * Open one door. Idempotent: a second open (refresh, double tap, another tab) returns the stored claim and pays nothing.
 * `door` is 7-25 for today's door or 0 for the Catch-Up Door.
 */
export async function openAdventDoor(db: PrismaClient, customer: Pick<SiteCustomer, "id" | "email" | "frozenAt" | "closedAt">, door: unknown, opts: { ip?: string | null; now?: Date } = {}) {
  const now = opts.now ?? new Date();
  const s = await holidaySettings(db, true);
  if (!s.advent) throw new HolidayError("The Holiday Advent Calendar isn't open right now.");
  if (customer.frozenAt || customer.closedAt) throw new HolidayError("This account can't open doors right now. Email Support@cardbit.com.", 403);
  const n = Number(door);
  if (!Number.isInteger(n)) throw new HolidayError("Choose a door.", 400);
  const day = cardbitDay(now);
  const { today, catchUp } = openDoorsOn(day);
  const ipKey = spinIpKey(opts.ip);
  const customerId = customer.id;
  const existing = await db.siteAdventClaim.findUnique({ where: { event_customerId_door: { event: ADVENT_EVENT, customerId, door: n } } });
  if (existing) return { claim: existing, replay: true };
  if (n === CATCH_UP_DOOR ? !catchUp : n !== today)
    throw new HolidayError(n === CATCH_UP_DOOR ? "The Bonus Door was open Dec 7-13." : n < (today ?? 99) ? "This door is locked. Doors open only on their own day." : "This door opens on its day. Come back then.");
  await assertNotExcluded(db, customerId, now); // a cool-off keeps free doors; self-exclusion pauses them
  const result = await db.$transaction(
    async (tx) => {
      await advisoryLock(tx, "site-advent:" + customerId);
      const again = await tx.siteAdventClaim.findUnique({ where: { event_customerId_door: { event: ADVENT_EVENT, customerId, door: n } } });
      if (again) return { claim: again, replay: true };
      if (ipKey) {
        await advisoryLock(tx, "site-advent-ip:" + n + ":" + ipKey);
        const others = await tx.siteAdventClaim.findMany({ where: { event: ADVENT_EVENT, door: n, ipKey, customerId: { not: customerId } }, distinct: ["customerId"], select: { customerId: true } });
        if (others.length >= ADVENT_ACCOUNTS_PER_IP)
          throw new HolidayError(`This Door Is Used Up on This Internet Connection (${ADVENT_ACCOUNTS_PER_IP} Accounts per Connection). Try From Another Connection Today.`, 429);
      }
      const reward = doorReward(s.level, n);
      const claim = await tx.siteAdventClaim.create({ data: { event: ADVENT_EVENT, customerId, door: n, day, ipKey } });
      const key = `advent:${ADVENT_EVENT}:${customerId}:${n}`;
      const label = n === CATCH_UP_DOOR ? "Advent Bonus Door" : `Advent Door ${n}`;
      let bits = reward.bits ?? 0, copyId: string | null = null, valueBits: number | null = null;
      if (reward.card) {
        const doors = await tx.siteAdventClaim.count({ where: { event: ADVENT_EVENT, customerId, door: { not: 25 } } });
        const mailIn = await tx.cardbitMailIn.count({ where: { shop: SITE_REWARDS_SHOP, promo: "advent", customerId, status: "accepted" } });
        // Staff can test the door but never win a prize card (Official Rules A3).
        const bought = doors >= ADVENT_CARD_MIN_DOORS && mailIn === 0 ? await hasFirstPurchase(tx, customerId) : false;
        if (((doors >= ADVENT_CARD_MIN_DOORS && bought) || mailIn > 0) && !promoIneligibleEmail(customer.email)) {
          const won = await drawAdventCard(tx, s.level, customerId, claim.id);
          if (won) ({ copyId, valueBits } = won);
        }
        if (!copyId) bits = LEVELS[s.level].card.fallbackBits;
      }
      if (bits) await applyLedger(tx, { customerId, delta: bits, kind: "BONUS", idempotencyKey: key + ":bits", ref: "promo:advent", note: `${label}: Bonus Cardbits` });
      const sparks = reward.sparks && siteSparksOn() ? reward.sparks : 0;
      if (sparks) await addSparks(tx, customerId, `spark-${key}`, sparks, claim.id, label);
      const xp = reward.xp && siteLevelsOn() ? reward.xp : 0;
      if (xp) await awardXp(tx, { shop: SITE_REWARDS_SHOP, customerId, eventKey: key + ":xp", kind: "advent", xp, source: claim.id });
      let entries = 0;
      if (reward.entries && s.mega && megaOpen(now)) {
        await megaPost(tx, { customerId, key: "advent:" + n + ":" + customerId, kind: "advent", entries: reward.entries, note: label });
        entries = reward.entries;
      }
      const saved = await tx.siteAdventClaim.update({ where: { id: claim.id }, data: { bits, sparks, xp, entries, copyId, valueBits } });
      if (copyId)
        await tx.siteNotice.createMany({
          data: [{ customerId, kind: "advent", title: "Your Advent Card Is in Your Vault", body: "Latch left a card behind Door 25. Happy Holidays!", href: "/vault", dedupeKey: `${customerId}:advent-card-2026` }],
          skipDuplicates: true,
        });
      return { claim: saved, replay: false };
    },
    { timeout: 20_000 },
  );
  return result;
}

/** Staff overview (Card Broker → Holiday). */
export async function adventStats(db: PrismaClient) {
  const [byDoor, totals, pool] = await Promise.all([
    db.siteAdventClaim.groupBy({ by: ["door"], where: { event: ADVENT_EVENT }, _count: { _all: true }, _sum: { bits: true, sparks: true, xp: true, entries: true } }),
    db.siteAdventClaim.aggregate({ where: { event: ADVENT_EVENT }, _sum: { bits: true, sparks: true, valueBits: true }, _count: { _all: true } }),
    db.siteCopy.count({ where: { packId: ADVENT_CARD_POOL, status: "POOLED", ownerId: null } }),
  ]);
  const people = await db.siteAdventClaim.findMany({ where: { event: ADVENT_EVENT }, distinct: ["customerId"], select: { customerId: true } });
  return {
    doors: byDoor.sort((a, b) => a.door - b.door).map((d) => ({ door: d.door, opened: d._count._all, bits: d._sum.bits ?? 0, sparks: d._sum.sparks ?? 0 })),
    collectors: people.length,
    claims: totals._count._all,
    bits: totals._sum.bits ?? 0,
    sparks: totals._sum.sparks ?? 0,
    cardValueBits: totals._sum.valueBits ?? 0,
    cardPoolLeft: pool,
  };
}

// ---------- Christmas Eve Mega Giveaway ----------

export const MEGA_SHOP = "cardbit-site-mega";
export const MEGA_DAY = "2026-12-24";
/** Entries count from Mon Dec 7 12:00 AM CT to Thu Dec 24 8:00 PM CT (the drawing). */
export const MEGA_OPENS = new Date("2026-12-07T06:00:00Z");
export const MEGA_CLOSES = new Date("2026-12-25T02:00:00Z");
/** Official Rules F: a mail-in postcard = MEGA_MAIL_IN_ENTRIES entries, one per person per day received, received by Dec 22. */
export const MEGA_MAIL_IN_ENTRIES = 1; // Trevor Dec 4 2026: 1 entry per postcard (was 100)
export const MEGA_MAIL_IN_LAST_RECEIVED = "2026-12-22";
export const megaOpen = (now = new Date()) => now >= MEGA_OPENS && now < MEGA_CLOSES;

async function megaRound(tx: Tx) {
  const seed = newSeed();
  return tx.cardbitGiveawayRound.upsert({
    where: { shop_day: { shop: MEGA_SHOP, day: MEGA_DAY } },
    update: {},
    create: { shop: MEGA_SHOP, day: MEGA_DAY, opensAt: MEGA_OPENS, closesAt: MEGA_CLOSES, seed, commitment: sha(seed) },
  });
}

/** Post Mega entries inside the caller's transaction. Idempotent on `key`. */
export async function megaPost(tx: Tx, e: { customerId: string; key: string; kind: string; entries: number; note?: string; actor?: string }) {
  if (!Number.isSafeInteger(e.entries) || e.entries <= 0) return null;
  await lockDesk(tx, MEGA_SHOP);
  await megaRound(tx);
  return post(tx, { day: MEGA_DAY, customerId: e.customerId, key: e.key, kind: e.kind, entries: e.entries, note: e.note, actor: e.actor }, MEGA_SHOP);
}

/** Official Rules F: 1 Mega entry per 100 paid Cardbits topped up while entries are open (base top-up only, never bonus). */
export async function megaFundEntries(tx: Tx, customerId: string, topupId: string, paidBits: number, now = new Date()) {
  const entries = paidEntries(paidBits);
  if (!entries || !megaOpen(now) || !(await holidaySettings(tx)).mega) return;
  await megaPost(tx, { customerId, key: "fund:" + topupId, kind: "purchase", entries });
}

/** A refunded or charged-back top-up loses its Mega entries (an already-drawn snapshot stays as drawn). */
export async function voidMegaFundEntries(tx: Tx, topupId: string) {
  const event = await tx.cardbitGiveawayEvent.findUnique({ where: { shop_key: { shop: MEGA_SHOP, key: "fund:" + topupId } } });
  if (!event || event.voided) return;
  await lockDesk(tx, MEGA_SHOP);
  await tx.cardbitGiveawayEvent.update({ where: { id: event.id }, data: { voided: true } });
}

/** Join once (18+, US state) so entries count at the drawing. Entries earned before joining still count. */
export async function joinMega(db: PrismaClient, customer: Pick<SiteCustomer, "id" | "frozenAt" | "closedAt">, input: { region?: unknown; adult?: unknown }, now = new Date()) {
  if (!(await holidaySettings(db)).mega) throw new HolidayError("The Mega Giveaway isn't open right now.");
  if (now >= MEGA_CLOSES) throw new HolidayError("The Mega Giveaway has closed.");
  if (customer.frozenAt || customer.closedAt) throw new HolidayError("This account can't enter right now.", 403);
  const region = String(input.region ?? "").trim().toUpperCase().slice(0, 2);
  if (!giveawayRegionOk(region)) throw new HolidayError("Choose the US state where you live.", 400);
  if (input.adult !== true && input.adult !== "on" && input.adult !== "true") throw new HolidayError("Confirm you're 18 or older.", 400);
  return db.$transaction(async (tx) => {
    await lockDesk(tx, MEGA_SHOP);
    await megaRound(tx);
    return tx.cardbitGiveawayPerson.upsert({
      where: { shop_customerId: { shop: MEGA_SHOP, customerId: customer.id } },
      create: { shop: MEGA_SHOP, customerId: customer.id, region, ageConfirmedAt: now },
      update: {},
    });
  });
}

/** Public + personal Mega view. */
export async function megaView(db: PrismaClient, customerId: string | null, now = new Date()) {
  const s = await holidaySettings(db);
  const [round, mine, person] = await Promise.all([
    db.cardbitGiveawayRound.findUnique({ where: { shop_day: { shop: MEGA_SHOP, day: MEGA_DAY } } }),
    customerId ? db.cardbitGiveawayEvent.groupBy({ by: ["kind"], where: { shop: MEGA_SHOP, customerId, voided: false }, _sum: { entries: true } }) : [],
    customerId ? db.cardbitGiveawayPerson.findUnique({ where: { shop_customerId: { shop: MEGA_SHOP, customerId } } }) : null,
  ]);
  const byKind = Object.fromEntries(mine.map((m) => [m.kind, m._sum.entries ?? 0]));
  const winners = Array.isArray(round?.winnerIds) ? (round!.winnerIds as { customerId: string; place: number; prize: number }[]) : [];
  return {
    on: s.mega,
    open: s.mega && megaOpen(now),
    opensAt: MEGA_OPENS.toISOString(),
    closesAt: MEGA_CLOSES.toISOString(),
    prizes: LEVELS[s.level].mega,
    commitment: round?.commitment ?? null,
    joined: !!person,
    held: !!person?.held,
    entries: Object.values(byKind).reduce((a, b) => a + b, 0),
    byKind,
    drawn: !!round?.closedAt,
    youWon: customerId ? winners.find((w) => w.customerId === customerId)?.prize ?? null : null,
    winnerCount: winners.length,
  };
}

/**
 * Draw the Mega Giveaway once the entry period has closed: snapshot the eligible entrants (joined, 18+, US state, not
 * held, account open, not staff), draw every place with the committed seed (one prize per person), and credit each
 * prize in the same transaction. Safe to call often; it does nothing before the close or after the draw.
 */
export async function settleMega(db: PrismaClient, clock = () => new Date()) {
  const s = await holidaySettings(db, true);
  if (!s.mega || clock() < MEGA_CLOSES) return false;
  const drawn = await db.cardbitGiveawayRound.findUnique({ where: { shop_day: { shop: MEGA_SHOP, day: MEGA_DAY } }, select: { closedAt: true } });
  if (!drawn || drawn.closedAt) return false; // nothing to draw: skip the desk lock
  return db.$transaction(
    async (tx) => {
      await lockDesk(tx, MEGA_SHOP);
      const row = await tx.cardbitGiveawayRound.findUnique({ where: { shop_day: { shop: MEGA_SHOP, day: MEGA_DAY } } });
      if (!row || row.closedAt) return false;
      const events = await tx.cardbitGiveawayEvent.findMany({ where: { shop: MEGA_SHOP, day: MEGA_DAY, voided: false } });
      const ids = [...new Set(events.map((e) => e.customerId))];
      const [people, customers] = await Promise.all([
        tx.cardbitGiveawayPerson.findMany({ where: { shop: MEGA_SHOP, customerId: { in: ids }, held: false } }),
        tx.siteCustomer.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, frozenAt: true, closedAt: true } }),
      ]);
      const active = new Set(customers.filter((c) => !c.frozenAt && !c.closedAt && !promoIneligibleEmail(c.email)).map((c) => c.id));
      const allowed = people.filter((p) => active.has(p.customerId) && giveawayRegionOk(p.region));
      const codeOf = new Map(allowed.map((p) => [p.customerId, p.code]));
      const totals = new Map<string, number>();
      for (const e of events) if (codeOf.has(e.customerId)) totals.set(e.customerId, (totals.get(e.customerId) ?? 0) + e.entries);
      const tickets = [...totals].map(([id, entries]) => ({ entrantId: codeOf.get(id)!, entries })).sort((a, b) => a.entrantId.localeCompare(b.entrantId));
      const total = tickets.reduce((n, t) => n + t.entries, 0);
      if (!Number.isSafeInteger(total) || total > 2147483647) throw Error("Entry count requires review.");
      const prizes = LEVELS[s.level].mega;
      const codes = drawWinners(tickets, prizes.length, row.seed);
      const byCode = new Map(allowed.map((p) => [p.code, p.customerId]));
      const winners = codes.map((code, i) => ({ customerId: byCode.get(code)!, code, place: i + 1, prize: prizes[i] }));
      for (const w of winners) {
        await applyLedger(tx, {
          customerId: w.customerId, delta: w.prize, kind: "REWARD",
          idempotencyKey: `giveaway:mega-2026:${w.place}`, ref: "promo:mega-giveaway",
          note: `Christmas Eve Mega Giveaway, Place ${w.place} (${sha(MEGA_DAY + "|" + w.code).slice(0, 12)})`,
        });
        // ON CONFLICT DO NOTHING: a caught unique error would abort this transaction (addNotice catches P2002).
        await tx.siteNotice.createMany({
          data: [{ customerId: w.customerId, kind: "giveaway", title: `You Won the Mega Giveaway: ${w.prize.toLocaleString("en-US")} Cardbits`, body: "Happy Holidays from Latch and the Cardbit team. Your Cardbits are in your balance.", href: "/holiday", dedupeKey: `${w.customerId}:mega-2026-win` }],
          skipDuplicates: true,
        });
      }
      await tx.cardbitGiveawayRound.update({
        where: { shop_day: { shop: MEGA_SHOP, day: MEGA_DAY } },
        data: { closedAt: clock(), winnerId: winners[0]?.customerId ?? null, winnerIds: winners, totalEntries: total, participantCount: tickets.length, snapshot: tickets, snapshotHash: snapshotHash(tickets) },
      });
      await tx.cardbitGiveawayAudit.create({ data: { shop: MEGA_SHOP, actor: "system", action: "draw", detail: `${winners.length} winners of ${tickets.length} entrants, ${total} entries` } });
      return true;
    },
    { timeout: 60_000 },
  );
}

/**
 * Email every Mega winner once (Official Rules A7: winners are notified by email). Runs after the draw, outside its
 * transaction. The outbox dedupes per place, so a retry never sends twice; notifiedAt stops later passes.
 */
export async function notifyMegaWinners(db: PrismaClient, send: (to: string, data: { day: string; kind: "bits"; title: string; bits: number; mega: true }, key: string) => Promise<unknown>) {
  const where = { shop_day: { shop: MEGA_SHOP, day: MEGA_DAY } };
  const round = await db.cardbitGiveawayRound.findUnique({ where, select: { closedAt: true, notifiedAt: true, winnerIds: true } });
  if (!round?.closedAt || round.notifiedAt) return 0;
  const winners = Array.isArray(round.winnerIds) ? (round.winnerIds as { customerId: string; place: number; prize: number }[]) : [];
  const emails = new Map((await db.siteCustomer.findMany({ where: { id: { in: winners.map((w) => w.customerId) } }, select: { id: true, email: true } })).map((c) => [c.id, c.email]));
  let n = 0;
  for (const w of winners) {
    const to = emails.get(w.customerId);
    if (!to) continue;
    await send(to, { day: MEGA_DAY, kind: "bits", title: `${w.prize.toLocaleString("en-US")} Cardbits`, bits: w.prize, mega: true }, "mega-won:2026:" + w.place);
    n++;
  }
  await db.cardbitGiveawayRound.update({ where, data: { notifiedAt: new Date() } });
  return n;
}

/** Staff overview: entrants, entries by source, joined count, winners after the draw. */
export async function megaStats(db: PrismaClient) {
  const [round, byKind, joined, entrants] = await Promise.all([
    db.cardbitGiveawayRound.findUnique({ where: { shop_day: { shop: MEGA_SHOP, day: MEGA_DAY } } }),
    db.cardbitGiveawayEvent.groupBy({ by: ["kind"], where: { shop: MEGA_SHOP, voided: false }, _sum: { entries: true } }),
    db.cardbitGiveawayPerson.count({ where: { shop: MEGA_SHOP } }),
    db.cardbitGiveawayEvent.findMany({ where: { shop: MEGA_SHOP, voided: false }, distinct: ["customerId"], select: { customerId: true } }),
  ]);
  return {
    commitment: round?.commitment ?? null,
    seed: round?.closedAt ? round.seed : null,
    drawn: !!round?.closedAt,
    snapshotHash: round?.snapshotHash ?? null,
    winners: round?.winnerIds ?? [],
    entrants: entrants.length,
    joined,
    entries: Object.fromEntries(byKind.map((k) => [k.kind, k._sum.entries ?? 0])),
  };
}

/** Staff hold / release one entrant (same as the Daily Giveaway's Entries tab). */
export async function holdMegaEntrant(db: PrismaClient, actor: string, who: string, held: boolean) {
  // Staff may type the collector's email or customer id.
  const byEmail = who.includes("@") ? await db.siteCustomer.findFirst({ where: { email: { equals: who.trim(), mode: "insensitive" } }, select: { id: true } }) : null;
  if (who.includes("@") && !byEmail) throw new HolidayError("No cardbit.com account has that email.", 404);
  const customerId = byEmail?.id ?? who.trim();
  return db.$transaction(async (tx) => {
    await lockDesk(tx, MEGA_SHOP);
    const p = await tx.cardbitGiveawayPerson.findUnique({ where: { shop_customerId: { shop: MEGA_SHOP, customerId } } });
    if (!p) throw new HolidayError("That collector hasn't joined the Mega Giveaway.", 404);
    await tx.cardbitGiveawayPerson.update({ where: { shop_customerId: { shop: MEGA_SHOP, customerId } }, data: { held } });
    await tx.cardbitGiveawayAudit.create({ data: { shop: MEGA_SHOP, actor: actor.slice(0, 120), action: held ? "hold" : "release", detail: customerId } });
    return { customerId, held };
  });
}

// ---------- 12 Days of Cardbit: per-opening deals ----------

/**
 * Deals that pay on a paid pack opening, inside the opening's transaction (the store already holds the customer lock):
 * bits_back (Bonus Cardbits, ref promo:12days:<event id>, capped per customer per deal) and mega_entries. Keyed by the
 * opening id, so a retried transaction or replay never pays twice. Demo openings never come through here.
 */
export async function holidayForOpening(tx: Tx, customerId: string, openingId: string, pack: { id: string; priceBits: number }, now = new Date()) {
  const out = { bitsBack: 0, megaEntries: 0 };
  if (!Number.isSafeInteger(pack.priceBits) || pack.priceBits <= 0) return out;
  const back = await liveEvent(tx, "bits_back", now, { packId: pack.id, fresh: true });
  if (back?.capBits) {
    const ref = "promo:12days:" + back.id;
    const used = (await tx.siteLedger.aggregate({ where: { customerId, kind: "BONUS", ref }, _sum: { delta: true } }))._sum.delta ?? 0;
    // Rounded half up once per opening, like Sell Back offers.
    const amount = Math.min(Math.max(0, back.capBits - used), Math.floor((pack.priceBits * back.multiplier) / 100 + 0.5));
    if (amount > 0) {
      await applyLedger(tx, { customerId, delta: amount, kind: "BONUS", idempotencyKey: `12days:${back.id}:${openingId}`, ref, note: `${back.title}: Bonus Cardbits Back` });
      out.bitsBack = amount;
    }
  }
  const mega = await liveEvent(tx, "mega_entries", now, { packId: pack.id, fresh: true });
  if (mega && megaOpen(now) && (await holidaySettings(tx)).mega) {
    const entries = Math.floor(mega.multiplier);
    await megaPost(tx, { customerId, key: `12days:${mega.id}:${openingId}`, kind: "12days", entries, note: mega.title });
    out.megaEntries = entries;
  }
  return out;
}

/** Staff pack reversal: take back the opening's 12 Days Bonus Cardbits (as far as the balance allows) and void its Mega entries. */
export async function reverseHolidayForOpening(tx: Tx, openingId: string, reason: string) {
  const rows = await tx.siteLedger.findMany({ where: { kind: "BONUS", idempotencyKey: { startsWith: "12days:", endsWith: ":" + openingId } } });
  for (const r of rows) {
    const bal = (await tx.siteWallet.findUnique({ where: { customerId: r.customerId } }))?.balance ?? 0;
    const take = Math.min(r.delta, Math.max(0, bal));
    if (take > 0) await applyLedger(tx, { customerId: r.customerId, delta: -take, kind: "ADJUST", idempotencyKey: `${r.idempotencyKey}:reverse`, ref: r.ref, note: `12 Days bonus reversed: ${reason}`.slice(0, 190) });
  }
  const events = await tx.cardbitGiveawayEvent.findMany({ where: { shop: MEGA_SHOP, key: { startsWith: "12days:", endsWith: ":" + openingId }, voided: false } });
  for (const e of events) await tx.cardbitGiveawayEvent.update({ where: { id: e.id }, data: { voided: true } });
}
