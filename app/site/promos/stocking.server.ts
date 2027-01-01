// Stocking Stuffers (Trevor, Dec 21 2026 9:53 AM CT: "an event where after every pack opening, you get a bonus of some
// sort. Ranging from bonus cardbits, sparks, XP, or even a free pack for tonight").
//
// SiteEvent kind pack_bonus: while it runs, every PAID pack opening (Buy, multi-buy; not gifts, free packs, Welcome
// Packs or demos) rolls one stocking on the server, inside the opening's transaction:
//   multiplier 1 (standard): 45% Bonus Sparks, 25% Bonus XP, 20% Bonus Cardbits (5% of the price), 8% Bonus Cardbits
//                            (20% of the price), 2% Free Pack.
//   multiplier 2 (richer):   40% / 23% / 20% / 12% / 5%.
//   capBits = the Free Pack's average card value in Cardbits (100 to 3,000; 500 = $5), like the top-up Free Pack.
// The roll is stored once per opening (AppValue "stocking:<customer>:<opening>"), so a retry, refresh or replay shows
// the same stocking and never rolls again. Bonus Cardbits are a ledger BONUS row (ref promo:stocking:<event id>, key
// stocking:<opening id>), XP and Sparks use their own event keys (stocking-xp: / stocking-spark:), so promotional
// credit stays identifiable and staff reversals take it back. A Free Pack is the top-up Free Pack (same spinner, draw
// and rules: random pack from the packs on sale, price 0, cards to the vault, no XP/Sparks/stocking), marked promo
// "topup-spin:stk_<opening id>", claimable for SPIN_CLAIM_DAYS. Pack odds, prices and Target EV don't change.
import { randomInt } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { applyLedger } from "../core/ledger.server";
import { awardXp, levelsEnabled, reverseXp } from "../../lib/cardbit-levels.server";
import { packXp } from "../../lib/cardbit-levels";
import { SITE_REWARDS_SHOP, featureOn } from "../../lib/cardbit-flags.server";
import { liveEvent } from "../engage/events.server";

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

export type StockingKind = "sparks" | "xp" | "bits" | "bits_big" | "free_pack";
export type Stocking = { eventId: string; kind: StockingKind; amount: number; title: string };

/** Chances in basis points (out of 10,000), in roll order. */
export const STOCKING_ODDS: Record<"standard" | "richer", [StockingKind, number][]> = {
  standard: [["sparks", 4500], ["xp", 2500], ["bits", 2000], ["bits_big", 800], ["free_pack", 200]],
  richer: [["sparks", 4000], ["xp", 2300], ["bits", 2000], ["bits_big", 1200], ["free_pack", 500]],
};
const CLAIM_DAYS = 7;
const SHOP = SITE_REWARDS_SHOP;
const rollKey = (customerId: string, openingId: string) => `stocking:${customerId}:${openingId}`;
const freeKey = (customerId: string) => `stocking-free:${customerId}`;
export const stockingSpinId = (openingId: string) => `stk_${openingId}`;
const xpKey = (openingId: string) => "stocking-xp:site-open:" + openingId;
const sparkKey = (openingId: string) => "stocking-spark:site-open:" + openingId;

export const oddsFor = (multiplier: number) => (multiplier >= 2 ? STOCKING_ODDS.richer : STOCKING_ODDS.standard);

/** One roll: a number 0..9999 against the table (exported for tests). */
export function pickKind(multiplier: number, r: number): StockingKind {
  let acc = 0;
  for (const [k, w] of oddsFor(multiplier)) {
    acc += w;
    if (r < acc) return k;
  }
  return "sparks";
}

/** How much a stocking pays for a pack price (Cardbits). Sparks: 50 to 150 per 1,000 Cardbits (5 Sparks = 1 Cardbit). */
export function amountFor(kind: StockingKind, priceBits: number, r = randomInt(50, 151)) {
  switch (kind) {
    case "sparks": return Math.max(10, Math.round((priceBits * r) / 1000));
    case "xp": return packXp(priceBits);
    case "bits": return Math.max(10, Math.floor(priceBits * 0.05 + 0.5));
    case "bits_big": return Math.max(50, Math.floor(priceBits * 0.2 + 0.5));
    case "free_pack": return 1;
  }
}

/** A Free Pack waiting on an account. label = which event it came from (none = Stocking Stuffers). */
type FreeRow = { openingId: string; eventId: string; target: number; at: string; label?: "present" | "chance" | "popper" | "midnight" | "grail" };
/** The Free Pack's own id. One opening can win more than one (Free Pack Chance and a stocking; a popper and midnight), so they never share one. */
const SPIN_PREFIX: Partial<Record<NonNullable<FreeRow["label"]>, string>> = { chance: "fpk_", popper: "pop_", midnight: "mid_", grail: "grl_" };
const spinIdOf = (f: Pick<FreeRow, "openingId" | "label">) => (f.label && SPIN_PREFIX[f.label] ? SPIN_PREFIX[f.label] + f.openingId : stockingSpinId(f.openingId));
async function freeList(db: Db, customerId: string): Promise<FreeRow[]> {
  const row = await db.appValue.findUnique({ where: { key: freeKey(customerId) } });
  try { return row ? (JSON.parse(row.value) as FreeRow[]) : []; } catch { return []; }
}

/**
 * Roll and pay this paid opening's stocking. Call inside the opening's transaction (customer lock held). Returns the
 * stocking or null when no Stocking Stuffers event runs. `now` = staff preview time for staff accounts.
 */
export async function stockingForOpening(tx: Tx, customerId: string, openingId: string, pack: { id: string; priceBits: number }, now = new Date()): Promise<Stocking | null> {
  if (!Number.isSafeInteger(pack.priceBits) || pack.priceBits <= 0) return null;
  const key = rollKey(customerId, openingId);
  const done = await tx.appValue.findUnique({ where: { key } });
  if (done) { try { return JSON.parse(done.value) as Stocking; } catch { return null; } }
  const ev = await liveEvent(tx, "pack_bonus", now, { fresh: true });
  if (!ev) return null;
  let kind = pickKind(ev.multiplier, randomInt(0, 10_000));
  // A switched-off reward becomes Bonus Cardbits (5%), so every stocking still holds something.
  if (kind === "xp" && !levelsEnabled(SHOP, customerId)) kind = "bits";
  if (kind === "sparks" && !featureOn("CARDBIT_SPARKS", SHOP, null, process.env)) kind = "bits";
  const amount = amountFor(kind, pack.priceBits);
  const out: Stocking = { eventId: ev.id, kind, amount, title: ev.title };
  out.amount = await payBonus(tx, customerId, openingId, ev, kind, amount, now);
  await tx.appValue.create({ data: { key, value: JSON.stringify(out) } });
  return out;
}

/**
 * Pay one bonus for a paid opening (Stocking Stuffers and Pick a Present share it). Keys are per opening, so a retry
 * never pays twice and reverseStockingForOpening takes any of them back. Returns the amount paid (XP after its rules).
 */
export async function payBonus(tx: Tx, customerId: string, openingId: string, ev: { id: string; title: string; capBits: number | null }, kind: StockingKind, amount: number, now = new Date(), label?: FreeRow["label"]): Promise<number> {
  if (kind === "bits" || kind === "bits_big") {
    await applyLedger(tx, { customerId, delta: amount, kind: "BONUS", idempotencyKey: `stocking:${openingId}`, ref: `promo:${label ?? "stocking"}:${ev.id}`, note: `${ev.title}: Bonus Cardbits` });
  } else if (kind === "xp") {
    const r = await awardXp(tx, { shop: SHOP, customerId, eventKey: xpKey(openingId), kind: "event", xp: amount, source: "stocking:" + openingId });
    return r?.xp ?? amount;
  } else if (kind === "sparks") {
    const eventKey = sparkKey(openingId);
    if (!(await tx.cardbitSparkTxn.findUnique({ where: { shop_eventKey: { shop: SHOP, eventKey } } }))) {
      await tx.$executeRaw`INSERT INTO "CardbitSparkWallet" (shop, "customerId") VALUES (${SHOP}, ${customerId}) ON CONFLICT (shop, "customerId") DO NOTHING`;
      await tx.$queryRaw`SELECT "customerId" FROM "CardbitSparkWallet" WHERE shop=${SHOP} AND "customerId"=${customerId} FOR UPDATE`;
      await tx.cardbitSparkTxn.create({ data: { shop: SHOP, customerId, eventKey, kind: "award", delta: amount, source: openingId, note: ev.title } });
      await tx.cardbitSparkWallet.update({ where: { shop_customerId: { shop: SHOP, customerId } }, data: { balance: { increment: amount } } });
    }
  } else {
    const list = await freeList(tx, customerId);
    const target = ev.capBits && ev.capBits >= 100 ? ev.capBits : 500;
    const keep = list.filter((f) => Date.parse(f.at) > Date.now() - (CLAIM_DAYS + 1) * 86_400_000);
    keep.push({ openingId, eventId: ev.id, target, at: now.toISOString(), ...(label ? { label } : {}) });
    await tx.appValue.upsert({ where: { key: freeKey(customerId) }, create: { key: freeKey(customerId), value: JSON.stringify(keep) }, update: { value: JSON.stringify(keep) } });
  }
  return amount;
}

/** Stockings already rolled for these openings (read-only, for results and replays). */
export async function stockingsFor(db: Db, customerId: string, openingIds: string[]) {
  const out = new Map<string, Stocking>();
  if (!openingIds.length) return out;
  const rows = await db.appValue.findMany({ where: { key: { in: openingIds.map((id) => rollKey(customerId, id)) } } });
  for (const r of rows) {
    try { out.set(r.key.slice(r.key.lastIndexOf(":") + 1), JSON.parse(r.value) as Stocking); } catch { /* skip */ }
  }
  return out;
}

const FREE_TITLE = { stocking: "Stocking Stuffers Free Pack", present: "Pick a Present Free Pack", chance: "Free Pack", popper: "Party Popper Free Pack", midnight: "New Year Free Pack", grail: "Grail Ticket" } as const;

/** Every Free Pack won with a pack that can still be opened, oldest first: not used, not expired, its pack not reversed. */
async function freeWaiting(db: Db, customerId: string, now: Date) {
  const list = (await freeList(db, customerId)).filter((f) => Date.parse(f.at) > now.getTime() - CLAIM_DAYS * 86_400_000);
  if (!list.length) return [];
  const [opened, sources] = await Promise.all([
    db.siteOpening.findMany({ where: { customerId, promo: { in: list.map((f) => "topup-spin:" + spinIdOf(f)) } }, select: { promo: true } }),
    // A reversed opening's Free Pack is gone too; the others still wait.
    db.siteOpening.findMany({ where: { id: { in: list.map((f) => f.openingId) }, customerId, reversedAt: null }, select: { id: true } }),
  ]);
  const used = new Set(opened.map((o) => o.promo)), valid = new Set(sources.map((o) => o.id));
  // A Grail Ticket (always a Grail Pack) opens before the random ones.
  return list.filter((f) => !used.has("topup-spin:" + spinIdOf(f)) && valid.has(f.openingId)).sort((a, b) => Number(b.label === "grail") - Number(a.label === "grail"));
}

/** The oldest unused Free Pack won with a pack (shape of a top-up Free Pack "ready"), or null. */
export async function stockingFreeReady(db: Db, customerId: string, now = new Date()) {
  const waiting = await freeWaiting(db, customerId, now);
  const f = waiting[0];
  if (!f) return null;
  const source = f.label ?? "stocking";
  return { eventId: spinIdOf(f), title: FREE_TITLE[source], target: f.target, minDollars: 0, endsAt: new Date(Date.parse(f.at) + CLAIM_DAYS * 86_400_000).toISOString(), source, left: waiting.length, ...(source === "grail" ? { packId: GRAIL_PACK } : {}) };
}

/** The pack a Grail Ticket opens. */
const GRAIL_PACK = "grail";

export type FreePackWin = { grail?: true; endsAt?: string; state: "waiting" | "opened" | "expired" };
/** The Free Pack Chance and Grail Ticket wins of these openings: when each expires, and whether it waits, was opened, or ran out (results and replays). */
export async function freePackWinsFor(db: Db, customerId: string, openingIds: string[], now = new Date()) {
  const out = new Map<string, FreePackWin>();
  const won = openingIds.length ? (await freeList(db, customerId)).filter((f) => (f.label === "chance" || f.label === "grail") && openingIds.includes(f.openingId)) : [];
  if (!won.length) return out;
  const opened = new Set((await db.siteOpening.findMany({ where: { customerId, promo: { in: won.map((f) => "topup-spin:" + spinIdOf(f)) } }, select: { promo: true } })).map((o) => o.promo));
  for (const f of won) {
    const ends = Date.parse(f.at) + CLAIM_DAYS * 86_400_000;
    if (out.get(f.openingId)?.grail) continue; // one line per pack: the Grail Ticket is the bigger win
    out.set(f.openingId, { ...(f.label === "grail" ? { grail: true as const } : {}), endsAt: new Date(ends).toISOString(), state: opened.has("topup-spin:" + spinIdOf(f)) ? "opened" : ends > now.getTime() ? "waiting" : "expired" });
  }
  return out;
}

/** Staff pack reversal / demo wipe: take back the stocking's Bonus Cardbits (as far as the balance allows), XP and Sparks. */
export async function reverseStockingForOpening(tx: Tx, openingId: string, reason: string) {
  const rows = await tx.siteLedger.findMany({ where: { kind: "BONUS", idempotencyKey: `stocking:${openingId}` } });
  for (const r of rows) {
    const bal = (await tx.siteWallet.findUnique({ where: { customerId: r.customerId } }))?.balance ?? 0;
    const take = Math.min(r.delta, Math.max(0, bal));
    if (take > 0) await applyLedger(tx, { customerId: r.customerId, delta: -take, kind: "ADJUST", idempotencyKey: `${r.idempotencyKey}:reverse`, ref: r.ref, note: `Stocking Stuffers bonus reversed: ${reason}`.slice(0, 190) });
  }
  await reverseXp(tx, SHOP, xpKey(openingId), reason);
  const award = await tx.cardbitSparkTxn.findUnique({ where: { shop_eventKey: { shop: SHOP, eventKey: sparkKey(openingId) } } });
  if (award && award.delta > 0) {
    const eventKey = "reverse:" + sparkKey(openingId);
    if (!(await tx.cardbitSparkTxn.findUnique({ where: { shop_eventKey: { shop: SHOP, eventKey } } }))) {
      await tx.$queryRaw`SELECT "customerId" FROM "CardbitSparkWallet" WHERE shop=${SHOP} AND "customerId"=${award.customerId} FOR UPDATE`;
      const wallet = await tx.cardbitSparkWallet.findUnique({ where: { shop_customerId: { shop: SHOP, customerId: award.customerId } } });
      const take = Math.min(award.delta, Math.max(0, wallet?.balance ?? 0));
      await tx.cardbitSparkTxn.create({ data: { shop: SHOP, customerId: award.customerId, eventKey, kind: "reversal", delta: -take, source: openingId, note: reason.slice(0, 190) } });
      if (take) await tx.cardbitSparkWallet.update({ where: { shop_customerId: { shop: SHOP, customerId: award.customerId } }, data: { balance: { decrement: take } } });
    }
  }
}

/** The live Stocking Stuffers event for the bar above the packs (30 s cache), or null. */
export async function stockingView(db: Db, now = new Date()) {
  const ev = await liveEvent(db, "pack_bonus", now);
  if (!ev) return null;
  const odds = oddsFor(ev.multiplier).map(([k, w]) => ({ kind: k, pct: w / 100 }));
  return { id: ev.id, title: ev.title, richer: ev.multiplier >= 2, odds, endsAt: ev.endsAt.toISOString() };
}
