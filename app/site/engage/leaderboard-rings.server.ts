// Won rings (Trevor, Dec 6 2026: "cosmetic rings for leader boards" and "pull of the week"). A ring is worn for the
// week after the win: last week's Weekly Leaderboard #1 gets the Champion Ring, #2-3 the Podium Ring, #4-10 the
// Top 10 Ring; the Pull of the Week winner gets the Pull of the Week Ring (app/site/engage/pull-of-week.server.ts).
// Looks only. The weekly Leaderboard prizes in the Official Rules are unchanged. Picking a ring stays the collector's
// choice (Rewards → Customize → Ring); a win never replaces the ring they picked.
import type { PrismaClient } from "@prisma/client";
import { weekWindow } from "../../lib/cardbit-leaderboard.server";
import { weeklyBoard } from "../rewards/rewards.server";
import { memo } from "../core/memo.server";

export const LB_RING_BY_RANK = (rank: number) => (rank === 1 ? "lb-champion" : rank <= 3 ? "lb-podium" : rank <= 10 ? "lb-top10" : null);

/** Last week's top 10 with their rings, and when this week (the week they're worn) ends. */
export async function leaderboardRingWinners(db: PrismaClient, at = new Date()) {
  const { start, end } = weekWindow(at);
  // Home speed (Dec 13 2026): every /api/rewards call rebuilt LAST week's whole board (every pack debit of the week)
  // just to see whether this member won a ring. The closed week is the same for everyone, so it's shared per copy of
  // the site for 5 minutes (a late refund shows within that). SITE_CACHE=off reads fresh. Keyed by the week's date only:
  // weekWindow() carries the current milliseconds, so a full ISO time made a new key on every call (never a hit).
  const last = await memo(`rewards/lb-ring-winners/${start.toISOString().slice(0, 10)}`, { ttlMs: 300_000, maxStaleMs: 900_000 }, () =>
    weeklyBoard(db, new Date(start.getTime() - 3_600_000)),
  );
  const winners = last.ranked.slice(0, 10).map((r, i) => ({ customerId: r.customerId, rank: i + 1, ring: LB_RING_BY_RANK(i + 1)! }));
  return { winners, until: end };
}

/** The won rings this collector may wear right now, with when each ends. */
export async function wonRings(db: PrismaClient, customerId: string, at = new Date()): Promise<Map<string, Date>> {
  const out = new Map<string, Date>();
  const lb = await leaderboardRingWinners(db, at).catch(() => null);
  const mine = lb?.winners.find((w) => w.customerId === customerId);
  if (mine && lb) out.set(mine.ring, lb.until);
  const { potwWinnerOwner } = await import("./pull-of-week.server");
  const potw = await memo(`rewards/potw-ring/${weekWindow(at).start.toISOString().slice(0, 10)}`, { ttlMs: 60_000, maxStaleMs: 300_000 }, () => potwWinnerOwner(db, at))
    .then((w) => (w && w.ownerId === customerId ? w.until : null))
    .catch(() => null);
  if (potw) out.set("potw", potw);
  return out;
}

export const LB_WIN = "lb_win";
const recorded = new Set<string>(); // week keys this process already recorded

/**
 * Write last week's top 10 (SitePlayEvent "lb_win" {week, rank, ring}) once, for the Missions badges, and settle last
 * week's Pull of the Week winner. Cheap after the first call each week (in-process cache + a DB check).
 */
export async function recordWeeklyWins(db: PrismaClient, at = new Date()) {
  const { start } = weekWindow(at);
  const week = new Date(start.getTime() - 7 * 86_400_000).toISOString().slice(0, 10);
  if (recorded.has(week)) return;
  const done = await db.sitePlayEvent.findFirst({ where: { kind: LB_WIN, detail: { path: ["week"], equals: week } }, select: { id: true } });
  if (!done) {
    const { winners } = await leaderboardRingWinners(db, at);
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"lb-win:" + week}, 0))`;
      if (await tx.sitePlayEvent.findFirst({ where: { kind: LB_WIN, detail: { path: ["week"], equals: week } }, select: { id: true } })) return;
      if (winners.length) await tx.sitePlayEvent.createMany({ data: winners.map((w) => ({ customerId: w.customerId, kind: LB_WIN, detail: { week, rank: w.rank, ring: w.ring } })) });
    });
  }
  const { potwRingFor } = await import("./pull-of-week.server");
  await potwRingFor(db, "", at).catch(() => null); // settles the closed vote's winner row
  recorded.add(week);
}
