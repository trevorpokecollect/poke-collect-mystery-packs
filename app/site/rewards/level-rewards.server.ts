// Level Rewards (Trevor, Dec 30 2026, card "Build it as shown"): Levels 51 to 100 each come with one-time Bonus Cardbits
// for collectors who had already finished Level 50.
//
//   every level 51 to 99        500 Bonus Cardbits, or instead:
//   55, 65, 85, 95            1,500 + a new BitBot
//   60, 70, 80, 90            2,500 + a new BitBot, rank and animated ring
//   75                        5,000 + a new BitBot
//   100                      10,000 + a new BitBot, the top rank and its ring      (51,000 in all)
//   after 100                 a star for every 25,000 XP, 2,500 Bonus Cardbits each, no end
//   from Level 60             one Free Shipment a month, two from Level 75 (any size, Central calendar month, no carry-over)
//
// A step is the level number, or 100 + n for star n. Bonus Cardbits wait on a Claim button (Rewards > Level Rewards);
// BitBots, ranks and rings unlock by the level itself (app/lib/cardbit-levels.ts, app/site/play/pass-rings.ts).
// - Claims: ledger BONUS, key level-reward:<customer>:<step>:<n> + a SitePlayEvent. The customer's wallet row is the lock,
//   the same row a staff reversal already holds, so a claim and a reversal can never cross or wait on each other in a loop.
// - A reversed pack that drops the account below a claimed step takes those Bonus Cardbits back (clawLevelRewards), up to
//   the balance. Reaching the step again pays only what was taken back, so a step never pays more than once in total.
// - Free Shipments: used on a shipment that would otherwise pay the fee; canceling that shipment gives it back.
// SITE_LEVELS_100 (level-cap.server.ts) switches all of this: on, staff or off.
import type { Prisma, PrismaClient } from "@prisma/client";
import { ICONS, LEVEL_XP, MAX_LEVEL, OLD_MAX_LEVEL, RANKS, SPINNER_TIERS, STAR_XP, STREAK_SAVER, cardbitDay, iconFile, levelForXp, rankFor, starsForXp, xpForLevel } from "../../lib/cardbit-levels";
import { applyLedger, balanceOf } from "../core/ledger.server";
import { advisoryLock, boundLockWaits } from "../core/lock-wait.server";
import { EMOTES } from "../play/emotes";
import { RINGS, ringUrl } from "../play/pass-rings";
import { levelCapFor } from "./level-cap.server";
import { SITE_REWARDS_SHOP as SITE_SHOP } from "../../lib/cardbit-flags.server";
import { levelsEnabled } from "../../lib/cardbit-levels.server";

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;
type Env = NodeJS.ProcessEnv;

export const LEVEL_REWARD_EVENT = "level_reward";
export const LEVEL_CLAW_EVENT = "level_reward_claw";
export const LEVEL_SHIP_EVENT = "level_ship_used";
export const STAR_BITS = 2_500;

export const levelBits = (level: number) =>
  level <= OLD_MAX_LEVEL || level > MAX_LEVEL ? 0
    : level === 100 ? 10_000
    : level === 75 ? 5_000
    : level % 10 === 0 ? 2_500
    : level % 5 === 0 ? 1_500
    : 500;

/** Free Shipments a month at this level. */
export const levelShipsPerMonth = (level: number) => (level >= 75 ? 2 : level >= 60 ? 1 : 0);

export type LevelStep = {
  step: number; level: number; star: number; label: string; xpAt: number; bits: number;
  icon: { id: string; name: string } | null; rank: string | null; ring: { id: string; name: string; url: string } | null; ship: number | null;
};

/** Everything one step gives. Step 51 to 100 is that level; 101 is Star 1, 102 is Star 2 and so on. */
export function levelStep(step: number): LevelStep {
  if (!Number.isSafeInteger(step) || step <= OLD_MAX_LEVEL) throw Error("bad level step");
  const star = Math.max(0, step - MAX_LEVEL), level = Math.min(step, MAX_LEVEL);
  if (star) return { step, level, star, label: `Star ${star}`, xpAt: LEVEL_XP[MAX_LEVEL - 1] + star * STAR_XP, bits: STAR_BITS, icon: null, rank: null, ring: null, ship: null };
  const icon = ICONS.find((i) => i.minLevel === level && !i.mission && !i.pass);
  const ring = RINGS.find((r) => r.level === level);
  const ships = levelShipsPerMonth(level);
  return {
    step, level, star: 0, label: `Level ${level}`, xpAt: xpForLevel(level), bits: levelBits(level),
    icon: icon ? { id: icon.id, name: icon.name } : null,
    rank: RANKS.find((r) => r.minLevel === level)?.name ?? null,
    ring: ring ? { id: ring.id, name: ring.name, url: ringUrl(ring.id) } : null,
    ship: ships > levelShipsPerMonth(level - 1) ? ships : null,
  };
}

/**
 * What the levels up to 50 unlock (Trevor, Dec 30 2026: "can we add the other level rewards? It starts at 50 currently"):
 * every 5th level, since nothing unlocks between them. These open by themselves, so there is no Claim and no Cardbits.
 */
export type EarlyStep = {
  level: number; xpAt: number; icons: { id: string; name: string; url: string }[];
  spin: { id: string; name: string } | null; rank: string | null; extras: string[];
};
export const EARLY_STEPS: EarlyStep[] = Array.from({ length: OLD_MAX_LEVEL / 5 }, (_, i) => (i + 1) * 5).map((level) => {
  const spin = SPINNER_TIERS.find((t) => t.minLevel === level);
  return {
    level, xpAt: xpForLevel(level),
    icons: ICONS.filter((i) => i.minLevel === level && !i.mission && !i.pass).map((i) => ({ id: i.id, name: i.name, url: `/site/assets/${iconFile(i.id)}` })),
    spin: spin ? { id: spin.id, name: spin.name } : null,
    rank: RANKS.find((r) => r.minLevel === level)?.name ?? null,
    extras: [
      ...(STREAK_SAVER.level === level ? ["Streak Saver"] : []),
      ...EMOTES.flatMap((e) => (e.source.kind === "level" && e.source.level === level ? [`${e.name} Emote`] : [])),
    ],
  };
});

/** The highest step this XP has reached (50 or lower = nothing yet). */
export const topStep = (xp: number) => levelForXp(xp, MAX_LEVEL) + starsForXp(xp, MAX_LEVEL);

type Rows = { claims: { step: number; bits: number }[]; claws: { step: number; bits: number }[]; ships: { shipmentId: string; month: string }[] };
async function eventRows(db: Db, customerId: string): Promise<Rows> {
  const rows = await db.sitePlayEvent.findMany({
    where: { customerId, kind: { in: [LEVEL_REWARD_EVENT, LEVEL_CLAW_EVENT, LEVEL_SHIP_EVENT] } },
    orderBy: { createdAt: "asc" }, select: { kind: true, detail: true },
  });
  const out: Rows = { claims: [], claws: [], ships: [] };
  for (const r of rows) {
    const d = (r.detail && typeof r.detail === "object" ? r.detail : {}) as Record<string, unknown>;
    if (r.kind === LEVEL_SHIP_EVENT) { if (typeof d.shipmentId === "string") out.ships.push({ shipmentId: d.shipmentId, month: String(d.month) }); continue; }
    const row = { step: Number(d.step), bits: Number(d.bits) || 0 };
    if (Number.isSafeInteger(row.step)) (r.kind === LEVEL_REWARD_EVENT ? out.claims : out.claws).push(row);
  }
  return out;
}
/** Per step: is a claim standing, how many times it was claimed and clawed, and how many of its Cardbits are still out. */
function tally(rows: Rows) {
  const m = new Map<number, { claims: number; claws: number; out: number }>();
  const at = (s: number) => m.get(s) ?? m.set(s, { claims: 0, claws: 0, out: 0 }).get(s)!;
  for (const c of rows.claims) { const t = at(c.step); t.claims++; t.out += c.bits; }
  for (const c of rows.claws) { const t = at(c.step); t.claws++; t.out -= c.bits; }
  return m;
}
const standing = (t: { claims: number; claws: number } | undefined) => !!t && t.claims > t.claws;

const xpOf = async (db: Db, customerId: string) =>
  (await db.cardbitProfile.findUnique({ where: { shop_customerId: { shop: SITE_SHOP, customerId } }, select: { xp: true } }))?.xp ?? 0;
const isOpen = async (db: Db, customerId: string, env: Env) => levelsEnabled(SITE_SHOP, null, env) && (await levelCapFor(db, customerId, env)) >= MAX_LEVEL;

const lockWallet = async (tx: Tx, customerId: string) => {
  await boundLockWaits(tx);
  await tx.siteWallet.upsert({ where: { customerId }, create: { customerId }, update: {} });
  await tx.$queryRaw`SELECT "customerId" FROM "SiteWallet" WHERE "customerId" = ${customerId} FOR UPDATE`;
};

const month = (now: Date) => cardbitDay(now).slice(0, 7);
async function shipsLeft(db: Db, customerId: string, xp: number, rows: Rows, now: Date, exceptShipmentId?: string) {
  const per = levelShipsPerMonth(levelForXp(xp, MAX_LEVEL));
  const ids = rows.ships.filter((s) => s.month === month(now) && s.shipmentId !== exceptShipmentId).map((s) => s.shipmentId);
  if (!per || !ids.length) return per;
  return Math.max(0, per - (await db.siteShipment.count({ where: { id: { in: ids }, customerId, status: { not: "CANCELED" } } })));
}

function earlyNext(xp: number, level: number) {
  const s = EARLY_STEPS.find((e) => e.level > level);
  if (!s) return null;
  const from = xpForLevel(s.level - 5 || 1);
  return { ...s, label: `Level ${s.level}`, xpAway: s.xpAt - xp, pct: Math.max(0, Math.min(100, Math.round(((xp - from) / (s.xpAt - from)) * 100))) };
}

/** Rewards page data. Null while the new levels aren't open to this customer. */
export async function levelRewardsView(db: Db, customerId: string, env: Env = process.env, now = new Date()) {
  if (!(await isOpen(db, customerId, env))) return null;
  const [xp, rows] = await Promise.all([xpOf(db, customerId), eventRows(db, customerId)]);
  const have = tally(rows), top = topStep(xp), level = Math.min(top, MAX_LEVEL);
  const ready: LevelStep[] = [];
  let claimed = 0, claimedBits = 0;
  for (let s = OLD_MAX_LEVEL + 1; s <= top; s++) {
    if (standing(have.get(s))) { claimed++; claimedBits += levelStep(s).bits; } else ready.push(levelStep(s));
  }
  const next = levelStep(Math.max(top, OLD_MAX_LEVEL) + 1);
  const from = next.star ? next.xpAt - STAR_XP : xpForLevel(next.level - 1);
  const per = levelShipsPerMonth(level);
  return {
    level, stars: Math.max(0, top - MAX_LEVEL), xp, rank: rankFor(level),
    ready, readyBits: ready.reduce((n, s) => n + s.bits, 0), claimed, claimedBits,
    next: { ...next, xpAway: next.xpAt - xp, pct: Math.max(0, Math.min(100, Math.round(((xp - from) / (next.xpAt - from)) * 100))) },
    // The road: the big steps (every 5th level), each marked reached or not. The levels between them all pay the same.
    road: Array.from({ length: 10 }, (_, i) => levelStep(55 + i * 5)).map((s) => ({ ...s, reached: top >= s.step, claimed: standing(have.get(s.step)) })),
    early: EARLY_STEPS.map((s) => ({ ...s, reached: level >= s.level })),
    // Below Level 50 the bar fills toward the next of those instead of Level 51.
    nextEarly: earlyNext(xp, level),
    small: { bits: levelBits(51) }, star: { xp: STAR_XP, bits: STAR_BITS },
    ship: { perMonth: per, left: await shipsLeft(db, customerId, xp, rows, now) },
  };
}
export type LevelRewardsView = NonNullable<Awaited<ReturnType<typeof levelRewardsView>>>;

export class LevelRewardError extends Error {
  constructor(readonly code: "off" | "not_reached" | "claimed" | "unknown", message: string) {
    super(message);
    this.name = "LevelRewardError";
  }
}

/** Claim one reached step, or with step null every reached step not claimed yet. */
export async function claimLevelRewards(db: PrismaClient, customerId: string, step: number | null, env: Env = process.env, now = new Date()) {
  if (!(await isOpen(db, customerId, env))) throw new LevelRewardError("off", "Level Rewards Aren't Open Right Now.");
  if (step !== null && (!Number.isSafeInteger(step) || step <= OLD_MAX_LEVEL)) throw new LevelRewardError("unknown", "Pick a Level Reward.");
  return db.$transaction(async (tx) => {
    await lockWallet(tx, customerId);
    const xp = await xpOf(tx, customerId), top = topStep(xp);
    if (step !== null && step > top) throw new LevelRewardError("not_reached", "Keep Going: You Haven't Reached This Level Yet.");
    const have = tally(await eventRows(tx, customerId));
    if (step !== null && standing(have.get(step))) throw new LevelRewardError("claimed", "Already Claimed.");
    const steps = step !== null ? [step] : Array.from({ length: Math.max(0, top - OLD_MAX_LEVEL) }, (_, i) => OLD_MAX_LEVEL + 1 + i).filter((s) => !standing(have.get(s)));
    const claimed: LevelStep[] = [];
    let bits = 0;
    for (const s of steps) {
      const r = levelStep(s), t = have.get(s);
      const pay = Math.max(0, r.bits - Math.max(0, t?.out ?? 0));
      if (pay > 0) await applyLedger(tx, { customerId, delta: pay, kind: "BONUS", idempotencyKey: `level-reward:${customerId}:${s}:${t?.claims ?? 0}`, ref: `level:${s}`, note: `${r.label} Reward` });
      await tx.sitePlayEvent.create({ data: { customerId, kind: LEVEL_REWARD_EVENT, detail: { step: s, bits: pay, xp }, createdAt: now } });
      claimed.push(r);
      bits += pay;
    }
    return { claimed, bits, balance: await balanceOf(tx, customerId) };
  }, { timeout: 20_000 });
}

/**
 * Call after XP was taken back (reverseOpeningRewards), in the same transaction: Bonus Cardbits of every claimed step the
 * account is now below go back, up to its balance. Runs whatever the switch says, so turning the levels off never leaves a
 * reversed pack's reward behind. Returns the Cardbits taken.
 */
export async function clawLevelRewards(tx: Tx, customerId: string, ref: string, now = new Date()) {
  if (!(await tx.sitePlayEvent.findFirst({ where: { customerId, kind: LEVEL_REWARD_EVENT }, select: { id: true } }))) return 0;
  await lockWallet(tx, customerId);
  const top = topStep(await xpOf(tx, customerId));
  const have = tally(await eventRows(tx, customerId));
  let taken = 0;
  for (const [s, t] of [...have].filter(([s, t]) => s > top && standing(t)).sort((a, b) => b[0] - a[0])) {
    const take = Math.min(Math.max(0, t.out), await balanceOf(tx, customerId));
    if (take > 0) await applyLedger(tx, { customerId, delta: -take, kind: "REFUND", idempotencyKey: `level-reward-claw:${customerId}:${s}:${t.claws}`, ref, note: `${levelStep(s).label} Reward Removed (Pack Reversed)` });
    await tx.sitePlayEvent.create({ data: { customerId, kind: LEVEL_CLAW_EVENT, detail: { step: s, bits: take, ref }, createdAt: now } });
    taken += take;
  }
  return taken;
}

/** Free Shipments left this month from the customer's level (0 when switched off). */
export async function levelShipCount(db: Db, customerId: string, env: Env = process.env, now = new Date()) {
  if (!(await isOpen(db, customerId, env))) return 0;
  const [xp, rows] = await Promise.all([xpOf(db, customerId), eventRows(db, customerId)]);
  return shipsLeft(db, customerId, xp, rows, now);
}

/** Use one of this month's level Free Shipments for a shipment, inside its transaction. False when none is left. */
export async function claimLevelShip(tx: Tx, customerId: string, shipmentId: string, now = new Date(), env: Env = process.env) {
  if (!(await isOpen(tx, customerId, env))) return false;
  await advisoryLock(tx, "level-ship:" + customerId);
  const [xp, rows] = [await xpOf(tx, customerId), await eventRows(tx, customerId)];
  if ((await shipsLeft(tx, customerId, xp, rows, now, shipmentId)) <= 0) return false;
  await tx.sitePlayEvent.create({ data: { customerId, kind: LEVEL_SHIP_EVENT, detail: { shipmentId, month: month(now) }, createdAt: now } });
  return true;
}
