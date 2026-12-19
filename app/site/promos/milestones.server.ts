// Collector Milestones (Trevor, Dec 6 2026, card "Yes, build it as shown"): one-time rewards for real money paid on
// Cardbit, so they are out of reach of free play but come often enough to add about 2-3% over a collector's lifetime.
//
// "Paid" = the same lifetime total as the Free First Shipment (first-ship.server.ts spentCents): processor-confirmed
// Cardbits top-ups (pre-tax) plus credited Pack Pass payments. Refunded or charged-back payments drop out on their
// own. Gift card purchases don't count.
//
// Schedule (lifetime paid):
//   $25  Bronze Collector Ring (the Free First Shipment unlocks here too, on its own)
//   $50  100 Bonus Cardbits
//   $75  Top-Up Boost: +10% Bonus Cardbits on the next top-up, up to 150
//   $100 100 Bonus Cardbits + Silver Collector Ring
//   $150 Free Shipment (any size, never expires)
//   then every $50 the rotation repeats: Bonus Cardbits, Top-Up Boost, Bonus Cardbits, Free Shipment
//   Gold, Cobalt and Prism Collector Rings come with the $250, $500 and $1,000 steps.
//
// Rewards wait on a Claim button (Rewards page). Claims are serialized per customer. A reached Top-Up Boost or Free
// Shipment never claimed is claimed automatically when it's used (next top-up / next ship request that pays the fee).
// - Bonus Cardbits: ledger BONUS, key milestone:<customer>:<cents>:<n> (n = earlier claims of that step).
//   A refund or chargeback that drops lifetime paid below a claimed step takes those Bonus Cardbits back
//   (milestone_claw event + REFUND/CHARGEBACK ledger row); paying past the step again makes it claimable again.
// - Top-Up Boost: paid inside the transaction that credits the next Cardbits top-up (applyMilestoneBoost), ledger BONUS
//   key milestone-boost:<customer>:<cents>, ref = top-up id. Refunding that top-up takes the boost back.
// - Free Shipment: used like the Free First Shipment, on a shipment that would otherwise pay the fee
//   (claimMilestoneShip). Canceling that shipment gives it back.
// - Rings: looks only (app/site/play/pass-rings.ts COLLECTOR_RINGS). Kept for good once claimed.
// SITE_MILESTONES=off hides and stops them.
import type { Prisma, PrismaClient } from "@prisma/client";
import { applyLedger, balanceOf } from "../core/ledger.server";
import { spentCents } from "./first-ship.server";

type Db = PrismaClient | Prisma.TransactionClient;
type Env = Record<string, string | undefined>;

export const MILESTONE_EVENT = "milestone";
export const MILESTONE_CLAW_EVENT = "milestone_claw";
export const MILESTONE_SHIP_EVENT = "milestone_ship_used";
export const MILESTONE_BITS = 100;
export const BOOST_PCT = 10;
export const BOOST_MAX_BITS = 150;

export type MilestoneReward = "bits" | "boost" | "ship" | "ring";
export type CollectorRing = "collector-bronze" | "collector-silver" | "collector-gold" | "collector-cobalt" | "collector-prism";
export const RING_AT: Record<number, CollectorRing> = {
  2_500: "collector-bronze",
  10_000: "collector-silver",
  25_000: "collector-gold",
  50_000: "collector-cobalt",
  100_000: "collector-prism",
};
const RING_NAME: Record<CollectorRing, string> = {
  "collector-bronze": "Bronze Collector Ring",
  "collector-silver": "Silver Collector Ring",
  "collector-gold": "Gold Collector Ring",
  "collector-cobalt": "Cobalt Collector Ring",
  "collector-prism": "Prism Collector Ring",
};

export type Milestone = { cents: number; reward: MilestoneReward; bits: number; ring: CollectorRing | null; title: string };

export const milestonesOn = (env: Env = process.env) => (env.SITE_MILESTONES ?? "on").trim().toLowerCase() !== "off";

const ROTATION: MilestoneReward[] = ["bits", "boost", "bits", "ship"];

/** Step i of the schedule (0 = $25). */
export function milestoneAt(i: number): Milestone {
  if (!Number.isSafeInteger(i) || i < 0) throw Error("bad milestone index");
  const cents = i === 0 ? 2_500 : i <= 2 ? 2_500 * (i + 1) : 10_000 + (i - 3) * 5_000;
  const reward: MilestoneReward = i === 0 ? "ring" : ROTATION[(i - 1) % 4];
  const ring = RING_AT[cents] ?? null;
  const bits = reward === "bits" ? MILESTONE_BITS : 0;
  const parts = [
    reward === "bits" ? `${MILESTONE_BITS} Bonus Cardbits` : reward === "boost" ? `Top-Up Boost (+${BOOST_PCT}%)` : reward === "ship" ? "Free Shipment" : null,
    ring ? RING_NAME[ring] : null,
  ].filter(Boolean);
  return { cents, reward, bits, ring, title: parts.join(" + ") };
}

/** Schedule index of a dollar step, or -1 when it isn't one. */
export function milestoneIndex(cents: number) {
  if (cents === 2_500) return 0;
  if (cents === 5_000) return 1;
  if (cents === 7_500) return 2;
  if (cents >= 10_000 && cents % 5_000 === 0) return 3 + (cents - 10_000) / 5_000;
  return -1;
}

/** Every step reached at this lifetime paid amount, plus the next `ahead` steps. */
export function milestonesThrough(paidCents: number, ahead = 0) {
  const out: Milestone[] = [];
  for (let i = 0, extra = 0; ; i++) {
    const m = milestoneAt(i);
    if (m.cents > paidCents && extra++ >= ahead) break;
    out.push(m);
  }
  return out;
}

type ClaimRow = { cents: number; reward: MilestoneReward; at: Date; id: string };

async function claimRows(db: Db, customerId: string) {
  const rows = await db.sitePlayEvent.findMany({
    where: { customerId, kind: { in: [MILESTONE_EVENT, MILESTONE_CLAW_EVENT, MILESTONE_SHIP_EVENT] } },
    orderBy: { createdAt: "asc" },
    select: { id: true, kind: true, detail: true, createdAt: true },
  });
  const claims: ClaimRow[] = [];
  const claws: number[] = [];
  const shipUses: { cents: number; shipmentId: string }[] = [];
  for (const r of rows) {
    const d = (r.detail && typeof r.detail === "object" ? r.detail : {}) as Record<string, unknown>;
    const cents = Number(d.cents);
    if (!Number.isSafeInteger(cents)) continue;
    if (r.kind === MILESTONE_EVENT) claims.push({ cents, reward: d.reward as MilestoneReward, at: r.createdAt, id: r.id });
    else if (r.kind === MILESTONE_CLAW_EVENT) claws.push(cents);
    else if (typeof d.shipmentId === "string") shipUses.push({ cents, shipmentId: d.shipmentId });
  }
  return { claims, claws, shipUses };
}

const countOf = (list: number[], cents: number) => list.reduce((n, c) => n + (c === cents ? 1 : 0), 0);

/** Steps whose claim is still standing (claims minus Bonus Cardbits taken back). */
function standing(claims: ClaimRow[], claws: number[]) {
  const have = new Set<number>();
  for (const cents of new Set(claims.map((c) => c.cents)))
    if (countOf(claims.map((c) => c.cents), cents) > countOf(claws, cents)) have.add(cents);
  return have;
}

async function shipCreditsLeft(db: Db, customerId: string, claims: ClaimRow[], uses: { cents: number; shipmentId: string }[], exceptShipmentId?: string) {
  const ship = claims.filter((c) => c.reward === "ship").map((c) => c.cents);
  if (!ship.length) return [] as number[];
  const ids = uses.map((u) => u.shipmentId).filter((id) => id !== exceptShipmentId);
  const live = ids.length
    ? new Set((await db.siteShipment.findMany({ where: { id: { in: ids }, customerId, status: { not: "CANCELED" } }, select: { id: true } })).map((s) => s.id))
    : new Set<string>();
  const used = new Set(uses.filter((u) => live.has(u.shipmentId)).map((u) => u.cents));
  return ship.filter((c) => !used.has(c));
}

async function boostsLeft(db: Db, customerId: string, claims: ClaimRow[]) {
  const boosts = claims.filter((c) => c.reward === "boost").map((c) => c.cents);
  if (!boosts.length) return [] as number[];
  const paid = await db.siteLedger.findMany({ where: { idempotencyKey: { in: boosts.map((c) => boostKey(customerId, c)) } }, select: { idempotencyKey: true } });
  const done = new Set(paid.map((p) => p.idempotencyKey));
  return boosts.filter((c) => !done.has(boostKey(customerId, c)));
}

const boostKey = (customerId: string, cents: number) => `milestone-boost:${customerId}:${cents}`;
const bitsKey = (customerId: string, cents: number, n: number) => `milestone:${customerId}:${cents}:${n}`;

export type MilestoneView = {
  paidCents: number;
  ready: Milestone[];
  next: (Milestone & { needCents: number }) | null;
  upcoming: Milestone[];
  claimed: number;
  boostReady: { pct: number; maxBits: number } | null;
  shipCredits: number;
  rings: CollectorRing[];
};

/** Rewards page / account data. Null when switched off. */
export async function milestoneView(db: Db, customerId: string, env: Env = process.env): Promise<MilestoneView | null> {
  if (!milestonesOn(env)) return null;
  const [paid, rows] = await Promise.all([spentCents(db, customerId), claimRows(db, customerId)]);
  const have = standing(rows.claims, rows.claws);
  const list = milestonesThrough(paid, 3);
  const reached = list.filter((m) => m.cents <= paid);
  const ahead = list.filter((m) => m.cents > paid);
  const [ships, boosts] = await Promise.all([shipCreditsLeft(db, customerId, rows.claims, rows.shipUses), boostsLeft(db, customerId, rows.claims)]);
  const rings = rows.claims.map((c) => RING_AT[c.cents]).filter((r): r is CollectorRing => Boolean(r));
  return {
    paidCents: paid,
    ready: reached.filter((m) => !have.has(m.cents)),
    next: ahead[0] ? { ...ahead[0], needCents: ahead[0].cents - paid } : null,
    upcoming: ahead.slice(1),
    claimed: have.size,
    boostReady: boosts.length ? { pct: BOOST_PCT, maxBits: BOOST_MAX_BITS } : null,
    shipCredits: ships.length,
    rings: [...new Set(rings)],
  };
}

/** Collector Rings this customer has claimed (for the ring picker and ring saves). */
export async function collectorRings(db: Db, customerId: string): Promise<Set<string>> {
  const rows = await db.sitePlayEvent.findMany({ where: { customerId, kind: MILESTONE_EVENT }, select: { detail: true } });
  const out = new Set<string>();
  for (const r of rows) {
    const ring = RING_AT[Number((r.detail as { cents?: unknown } | null)?.cents)];
    if (ring) out.add(ring);
  }
  return out;
}

export class MilestoneError extends Error {
  constructor(readonly code: "off" | "not_reached" | "claimed" | "unknown", message: string) {
    super(message);
    this.name = "MilestoneError";
  }
}

/**
 * Claim one reached step (cents) or, with cents null, every reached step not yet claimed. Returns what was paid.
 */
export async function claimMilestones(db: PrismaClient, customerId: string, cents: number | null, env: Env = process.env, now = new Date()) {
  if (!milestonesOn(env)) throw new MilestoneError("off", "Collector Milestones Aren't Open Right Now.");
  if (cents !== null && milestoneIndex(cents) < 0) throw new MilestoneError("unknown", "Pick a Milestone.");
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"milestones:" + customerId}, 0))`;
    const [paid, rows] = await Promise.all([spentCents(tx, customerId), claimRows(tx, customerId)]);
    const have = standing(rows.claims, rows.claws);
    const want = cents === null ? milestonesThrough(paid).filter((m) => !have.has(m.cents)) : [milestoneAt(milestoneIndex(cents))];
    if (cents !== null && cents > paid) throw new MilestoneError("not_reached", "Keep Going: This Milestone Isn't Unlocked Yet.");
    if (cents !== null && have.has(cents)) throw new MilestoneError("claimed", "Already Claimed.");
    const claimed: Milestone[] = [];
    let bits = 0;
    for (const m of want) {
      if (m.bits > 0) {
        const n = countOf(rows.claims.map((c) => c.cents), m.cents);
        const { replay } = await applyLedger(tx, { customerId, delta: m.bits, kind: "BONUS", idempotencyKey: bitsKey(customerId, m.cents, n), ref: `milestone:${m.cents}`, note: `Collector Milestone $${m.cents / 100}` });
        if (replay) continue;
        bits += m.bits;
      }
      await tx.sitePlayEvent.create({ data: { customerId, kind: MILESTONE_EVENT, detail: { cents: m.cents, reward: m.reward, bits: m.bits, ring: m.ring, paidCents: paid }, createdAt: now } });
      claimed.push(m);
    }
    return { claimed, bits, balance: await balanceOf(tx, customerId) };
  });
}

/** Boost steps reached at `paidCents` that were never claimed (and aren't standing claims). */
function unclaimedBoosts(paidCents: number, claims: ClaimRow[], claws: number[]) {
  const have = standing(claims, claws);
  return milestonesThrough(paidCents).filter((m) => m.reward === "boost" && !have.has(m.cents)).map((m) => m.cents);
}

/**
 * Buy Cardbits window: the Top-Up Boost the next top-up will get, or null. Counts a claimed, unused boost and also a
 * reached one still waiting on its Claim button, because applyMilestoneBoost claims that one at credit (Dec 18 2026:
 * a collector saw "Top-Up Boost" on Rewards but nothing about it while buying, and thought it wasn't applying).
 */
export async function milestoneBoostOffer(db: Db, customerId: string, env: Env = process.env) {
  if (!milestonesOn(env)) return null;
  const rows = await claimRows(db, customerId);
  if ((await boostsLeft(db, customerId, rows.claims)).length) return { pct: BOOST_PCT, maxBits: BOOST_MAX_BITS, claimed: true };
  return unclaimedBoosts(await spentCents(db, customerId), rows.claims, rows.claws).length ? { pct: BOOST_PCT, maxBits: BOOST_MAX_BITS, claimed: false } : null;
}

/**
 * Call inside the transaction that credits a Cardbits top-up, after its TOPUP row. Pays the oldest unused Top-Up
 * Boost (10% of the top-up's paid Cardbits, up to 150). Idempotent per boost. Returns bits paid.
 * A boost step reached before this top-up but never claimed is claimed here first (Dec 18 2026), so "+10% on your
 * next top-up" holds even if the collector didn't press Claim. A step that this top-up itself reaches waits for the
 * next one, as the schedule says.
 */
export async function applyMilestoneBoost(tx: Prisma.TransactionClient, t: { id: string; customerId: string; baseBits: number; cents?: number }, env: Env = process.env, now = new Date()) {
  if (!milestonesOn(env)) return 0;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"milestones:" + t.customerId}, 0))`;
  let rows = await claimRows(tx, t.customerId);
  let left = await boostsLeft(tx, t.customerId, rows.claims);
  if (!left.length) {
    // Lifetime paid before this top-up (spentCents already counts it: its status was set to CREDITED first).
    const before = Math.max(0, (await spentCents(tx, t.customerId)) - Math.max(0, t.cents ?? 0));
    const waiting = unclaimedBoosts(before, rows.claims, rows.claws);
    if (!waiting.length) return 0;
    await tx.sitePlayEvent.create({ data: { customerId: t.customerId, kind: MILESTONE_EVENT, detail: { cents: waiting[0], reward: "boost", bits: 0, ring: RING_AT[waiting[0]] ?? null, paidCents: before, auto: t.id }, createdAt: now } });
    rows = await claimRows(tx, t.customerId);
    left = await boostsLeft(tx, t.customerId, rows.claims);
    if (!left.length) return 0;
  }
  const amount = Math.min(BOOST_MAX_BITS, Math.floor((t.baseBits * BOOST_PCT) / 100));
  if (amount <= 0) return 0;
  const { replay } = await applyLedger(tx, { customerId: t.customerId, delta: amount, kind: "BONUS", idempotencyKey: boostKey(t.customerId, left[0]), ref: t.id, note: `Top-Up Boost (+${BOOST_PCT}%)` });
  return replay ? 0 : amount;
}

/**
 * After a refund or chargeback has been recorded (status already REFUNDED/CHARGEBACK): take back the Top-Up Boost
 * paid on that top-up, and the Bonus Cardbits of any claimed step lifetime paid has dropped below.
 * Takes only what the balance allows. Returns bits taken.
 */
export async function clawMilestones(tx: Prisma.TransactionClient, customerId: string, ref: string, kind: "REFUND" | "CHARGEBACK", now = new Date()) {
  let taken = 0;
  const boost = await tx.siteLedger.findFirst({ where: { customerId, ref, idempotencyKey: { startsWith: `milestone-boost:${customerId}:` } } });
  if (boost) {
    const key = `milestone-boost-claw:${boost.id}`;
    if (!(await tx.siteLedger.findUnique({ where: { idempotencyKey: key } }))) {
      const take = Math.min(boost.delta, await balanceOf(tx, customerId));
      if (take > 0) {
        await applyLedger(tx, { customerId, delta: -take, kind, idempotencyKey: key, ref, note: "Top-Up Boost Removed (Payment Reversed)" });
        taken += take;
      }
    }
  }
  const [paid, rows] = await Promise.all([spentCents(tx, customerId), claimRows(tx, customerId)]);
  const have = standing(rows.claims, rows.claws);
  for (const c of [...have].filter((c) => c > paid).sort((a, b) => b - a)) {
    const m = milestoneAt(milestoneIndex(c));
    if (m.bits <= 0) continue; // only Bonus Cardbits go back; boosts used, shipments and rings stay
    const n = countOf(rows.claws, c);
    const take = Math.min(m.bits, await balanceOf(tx, customerId));
    if (take > 0) await applyLedger(tx, { customerId, delta: -take, kind, idempotencyKey: `milestone-claw:${customerId}:${c}:${n}`, ref, note: `Collector Milestone $${c / 100} Removed (Payment Reversed)` });
    await tx.sitePlayEvent.create({ data: { customerId, kind: MILESTONE_CLAW_EVENT, detail: { cents: c, taken: take, ref }, createdAt: now } });
    taken += take;
  }
  return taken;
}

/** Free Shipment steps reached at `paidCents` that were never claimed (and aren't standing claims). */
function unclaimedShips(paidCents: number, claims: ClaimRow[], claws: number[]) {
  const have = standing(claims, claws);
  return milestonesThrough(paidCents).filter((m) => m.reward === "ship" && !have.has(m.cents)).map((m) => m.cents);
}

/**
 * How many Free Shipment milestone credits are waiting: claimed and unused, plus reached steps still waiting on their
 * Claim button (Dec 18 2026: a collector with 2 reached Free Shipments was asked to pay the 600 fee because neither
 * had been claimed on Rewards; claimMilestoneShip now claims one at ship time, like the Top-Up Boost).
 */
export async function milestoneShipCount(db: Db, customerId: string, env: Env = process.env) {
  if (!milestonesOn(env)) return 0;
  const [paid, rows] = await Promise.all([spentCents(db, customerId), claimRows(db, customerId)]);
  return (await shipCreditsLeft(db, customerId, rows.claims, rows.shipUses)).length + unclaimedShips(paid, rows.claims, rows.claws).length;
}

/** Whether a Free Shipment milestone credit is waiting (claimed or reached-but-unclaimed). */
export async function milestoneShipReady(db: Db, customerId: string, env: Env = process.env) {
  return (await milestoneShipCount(db, customerId, env)) > 0;
}

/**
 * Use one Free Shipment credit for a shipment inside its transaction. A reached step never claimed on Rewards is
 * claimed here first. False when none is left.
 */
export async function claimMilestoneShip(tx: Prisma.TransactionClient, customerId: string, shipmentId: string, now = new Date(), env: Env = process.env) {
  if (!milestonesOn(env)) return false;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"milestones:" + customerId}, 0))`;
  let rows = await claimRows(tx, customerId);
  let left = await shipCreditsLeft(tx, customerId, rows.claims, rows.shipUses, shipmentId);
  if (!left.length) {
    const paid = await spentCents(tx, customerId);
    const waiting = unclaimedShips(paid, rows.claims, rows.claws);
    if (!waiting.length) return false;
    await tx.sitePlayEvent.create({ data: { customerId, kind: MILESTONE_EVENT, detail: { cents: waiting[0], reward: "ship", bits: 0, ring: RING_AT[waiting[0]] ?? null, paidCents: paid, auto: shipmentId }, createdAt: now } });
    rows = await claimRows(tx, customerId);
    left = await shipCreditsLeft(tx, customerId, rows.claims, rows.shipUses, shipmentId);
    if (!left.length) return false;
  }
  await tx.sitePlayEvent.create({ data: { customerId, kind: MILESTONE_SHIP_EVENT, detail: { cents: left[0], shipmentId }, createdAt: now } });
  return true;
}
