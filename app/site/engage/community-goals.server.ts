// Community Goals (Trevor, Dec 6 2026). Each week (Monday to Sunday, Central) the whole site works toward three goals
// for paid pack openings. The targets come from last week: 100%, 125% and 150% of last week's paid openings (rounded
// up to 50, never below 500, 625 and 750). Every collector who opened at least one paid pack that week can claim
// 25, 50 and then 100 Sparks for each goal reached, on the Rewards page, during that week or the week after.
// Demo Openings, reversed openings and staff accounts never count. Daily Spins and free entries are untouched.
// Claims: SiteMissionClaim "cgoal-<n>:<week Monday>", paid in the same transaction (one per collector per goal).
import type { PrismaClient } from "@prisma/client";
import { cardbitDay } from "../../lib/cardbit-levels";
import { weekWindow } from "../../lib/cardbit-leaderboard.server";
import { promoIneligibleEmail } from "../shipping/staff.server";
import { memo } from "../core/memo.server";
import { SITE_SHOP, siteSparksOn } from "../rewards/rewards.server";
import { boostSparks, sparkBoost } from "./events.server";

export const GOAL_SPARKS = [25, 50, 100] as const;
const GOAL_PCT = [100, 125, 150] as const;
const MIN_BASE = 500;
const WEEK = 7 * 86_400_000;

export class GoalError extends Error {
  constructor(readonly code: "not_reached" | "not_eligible" | "unknown", message: string) {
    super(message);
    this.name = "GoalError";
  }
}

const weekKey = (start: Date) => cardbitDay(new Date(start.getTime() + 12 * 3_600_000));

/** Paid openings in [start, end), staff excluded. Counted over the whole site, so views share one count: 15 seconds for a
 *  running week, 5 minutes for a finished one. A claim counts again (fresh). */
function openingsIn(db: PrismaClient, start: Date, end: Date, fresh = false) {
  const ttlMs = end.getTime() > Date.now() ? 15_000 : 300_000;
  // Keyed by day: weekWindow keeps the current milliseconds, so its timestamps differ on every call.
  return memo(`community-goals:${weekKey(start)}`, { ttlMs, fresh }, () => countOpenings(db, start, end));
}

async function countOpenings(db: PrismaClient, start: Date, end: Date) {
  const rows = await db.siteOpening.groupBy({ by: ["customerId"], where: { demo: false, reversedAt: null, priceBits: { gt: 0 }, createdAt: { gte: start, lt: end } }, _count: { _all: true } });
  if (!rows.length) return { total: 0, by: new Map<string, number>() };
  const staff = new Set((await db.siteCustomer.findMany({ where: { id: { in: rows.map((r) => r.customerId) } }, select: { id: true, email: true } })).filter((c) => promoIneligibleEmail(c.email)).map((c) => c.id));
  const by = new Map(rows.filter((r) => !staff.has(r.customerId)).map((r) => [r.customerId, r._count._all]));
  return { total: [...by.values()].reduce((a, b) => a + b, 0), by };
}

export function goalTargets(lastWeek: number) {
  const base = Math.max(MIN_BASE, lastWeek);
  return GOAL_PCT.map((p) => Math.ceil((base * p) / 100 / 50) * 50);
}

async function weekState(db: PrismaClient, start: Date, viewerId: string | null, fresh = false) {
  const end = new Date(start.getTime() + WEEK);
  const [now, last] = await Promise.all([openingsIn(db, start, end, fresh), openingsIn(db, new Date(start.getTime() - WEEK), start, fresh)]);
  const targets = goalTargets(last.total);
  const key = weekKey(start);
  const claims = viewerId ? await db.siteMissionClaim.findMany({ where: { customerId: viewerId, missionId: { in: targets.map((_, i) => `cgoal-${i + 1}:${key}`) } }, select: { missionId: true } }) : [];
  const claimed = new Set(claims.map((c) => c.missionId));
  const boost = await sparkBoost(db);
  const mine = viewerId ? now.by.get(viewerId) ?? 0 : 0;
  return {
    week: key,
    endsAt: end.toISOString(),
    opened: now.total,
    yours: mine,
    eligible: mine > 0,
    goals: targets.map((target, i) => ({
      n: i + 1, target, sparks: siteSparksOn() ? boostSparks(GOAL_SPARKS[i], boost) : 0, sparksBoost: boost > 1 && siteSparksOn() ? boost : undefined, reached: now.total >= target,
      claimed: claimed.has(`cgoal-${i + 1}:${key}`),
    })),
  };
}

/** Rewards page data: this week's goals, plus last week's when something there is still claimable. */
export async function communityGoalsView(db: PrismaClient, viewerId: string | null, at = new Date()) {
  const { start } = weekWindow(at);
  const [current, previous] = await Promise.all([weekState(db, start, viewerId), weekState(db, new Date(start.getTime() - WEEK), viewerId)]);
  const lastOpen = previous.eligible && previous.goals.some((g) => g.reached && !g.claimed);
  return { current, previous: lastOpen ? previous : null };
}

/** Claim one reached goal (this week's or last week's). Idempotent. */
export async function claimCommunityGoal(db: PrismaClient, customerId: string, week: string, n: number, at = new Date()) {
  const { start } = weekWindow(at);
  const starts = [start, new Date(start.getTime() - WEEK)];
  const s = starts.find((x) => weekKey(x) === week);
  if (!s || !Number.isSafeInteger(n) || n < 1 || n > GOAL_SPARKS.length) throw new GoalError("unknown", "Pick a Goal.");
  const st = await weekState(db, s, customerId, true);
  const g = st.goals[n - 1];
  if (!st.eligible) throw new GoalError("not_eligible", "Open a Paid Pack This Week to Share in Community Goals.");
  if (!g.reached) throw new GoalError("not_reached", "The Community Hasn't Reached This Goal Yet.");
  const key = `cgoal-${n}:${week}`;
  const sparks = g.sparks;
  try {
    await db.$transaction(async (tx) => {
      await tx.siteMissionClaim.create({ data: { customerId, missionId: key, xp: 0, sparks } });
      if (sparks) {
        await tx.$executeRaw`INSERT INTO "CardbitSparkWallet" (shop, "customerId") VALUES (${SITE_SHOP}, ${customerId}) ON CONFLICT (shop, "customerId") DO NOTHING`;
        await tx.$queryRaw`SELECT "customerId" FROM "CardbitSparkWallet" WHERE shop=${SITE_SHOP} AND "customerId"=${customerId} FOR UPDATE`;
        await tx.cardbitSparkTxn.create({ data: { shop: SITE_SHOP, customerId, eventKey: `spark:cgoal:${customerId}:${key}`, kind: "mission", delta: sparks, source: key, note: `Community Goal ${n}` } });
        await tx.cardbitSparkWallet.update({ where: { shop_customerId: { shop: SITE_SHOP, customerId } }, data: { balance: { increment: sparks } } });
      }
    });
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") return { already: true, sparks: 0 };
    throw err;
  }
  return { already: false, sparks };
}
