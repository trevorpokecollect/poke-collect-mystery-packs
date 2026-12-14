// Weekly Leaderboard prizes paid automatically (Trevor, Dec 14 2026: "make sure the leaderboard pays out instantly and
// sends a notification to each winner").
//
// - Right after a Week closes (Monday 12:00 AM CT) the top 10 are recorded once (SitePlayEvent "lb_win", the same
//   rows the rings and badges read), and each winner is credited WEEKLY_PRIZES[rank - 1] Cardbits (ledger kind REWARD,
//   like Daily Giveaway Cardbits prizes), gets a bell notice and an email (Official Rules A7).
// - Exactly once per Week and rank: the ledger key lb-prize:<week>:<rank> is unique, and the bell and email are deduped.
// - A frozen account (fraud review) is held, not skipped: its prize pays on a later run once staff lift the freeze. A
//   closed account is not paid (Official Rules A7: ineligible). Staff accounts never rank (weeklyBoard).
// - Weeks before LB_AUTOPAY_FROM were paid by hand (Week 1, Dec 4-6, paid Dec 7 via Card Broker Adjust Balance).
// - SITE_LEADERBOARD_AUTOPAY=off turns automatic payment off (winners are still recorded for rings and badges).
import type { PrismaClient } from "@prisma/client";
import { WEEKLY_PRIZES } from "../../lib/cardbit-leaderboard.server";
import { applyLedger, balanceOf } from "../core/ledger.server";
import { onceAcrossCopies } from "../core/lease.server";
import { sendEmail, type EmailDeps } from "../email/outbox.server";
import { addNotice } from "./notices.server";
import { LB_WIN, recordWeeklyWins } from "./leaderboard-rings.server";

/** First Week paid automatically (its Monday, Central). */
export const LB_AUTOPAY_FROM = "2026-12-07";
const LOOKBACK_MS = 35 * 86_400_000; // a held (frozen) prize stays payable for five weeks

export const autopayOn = (env: NodeJS.ProcessEnv = process.env) => env.SITE_LEADERBOARD_AUTOPAY !== "off";
export const prizeKey = (week: string, rank: number) => `lb-prize:${week}:${rank}`;

/** "Dec 7-13" for the Week that starts on `week` (a Monday, YYYY-MM-DD). */
export function weekLabel(week: string) {
  const start = new Date(week + "T12:00:00Z");
  const end = new Date(start.getTime() + 6 * 86_400_000);
  const m = (d: Date) => d.toLocaleDateString("en-US", { timeZone: "UTC", month: "short" });
  return m(start) === m(end) ? `${m(start)} ${start.getUTCDate()}-${end.getUTCDate()}` : `${m(start)} ${start.getUTCDate()} - ${m(end)} ${end.getUTCDate()}`;
}

type Win = { customerId: string; week: string; rank: number };

/**
 * Pay every recorded, unpaid Weekly Leaderboard prize. Safe to run repeatedly and in several processes at once.
 * Returns what happened, for logs and tests.
 */
export async function payWeeklyPrizes(deps: EmailDeps, now = new Date()) {
  const { db } = deps;
  const env = deps.env ?? process.env;
  const out = { paid: [] as (Win & { bits: number })[], held: [] as Win[], skipped: [] as (Win & { why: string })[] };
  if (!autopayOn(env)) return out;
  await recordWeeklyWins(db, now);

  const rows = await db.sitePlayEvent.findMany({
    where: { kind: LB_WIN, createdAt: { gte: new Date(now.getTime() - LOOKBACK_MS) } },
    select: { customerId: true, detail: true },
  });
  const wins: Win[] = rows
    .map((r) => {
      const d = (r.detail ?? {}) as { week?: unknown; rank?: unknown };
      return { customerId: r.customerId, week: String(d.week ?? ""), rank: Number(d.rank) };
    })
    .filter((w) => /^\d{4}-\d{2}-\d{2}$/.test(w.week) && w.week >= LB_AUTOPAY_FROM && Number.isInteger(w.rank) && w.rank >= 1 && w.rank <= WEEKLY_PRIZES.length)
    .sort((a, b) => a.week.localeCompare(b.week) || a.rank - b.rank);
  if (!wins.length) return out;

  const done = new Set(
    (await db.siteLedger.findMany({ where: { idempotencyKey: { in: wins.map((w) => prizeKey(w.week, w.rank)) } }, select: { idempotencyKey: true } })).map((r) => r.idempotencyKey),
  );
  const due = wins.filter((w) => !done.has(prizeKey(w.week, w.rank)));
  if (!due.length) return out;
  const people = new Map(
    (await db.siteCustomer.findMany({ where: { id: { in: due.map((w) => w.customerId) } }, select: { id: true, email: true, frozenAt: true, closedAt: true } })).map((c) => [c.id, c]),
  );

  for (const w of due) {
    const c = people.get(w.customerId);
    if (!c || c.closedAt) {
      out.skipped.push({ ...w, why: c ? "account closed" : "account not found" });
      continue;
    }
    if (c.frozenAt) {
      out.held.push(w); // pays on a later run once the review clears
      continue;
    }
    const bits = WEEKLY_PRIZES[w.rank - 1];
    const label = weekLabel(w.week);
    const fresh = await db.$transaction(async (tx) => {
      const { replay } = await applyLedger(tx, {
        customerId: w.customerId,
        delta: bits,
        kind: "REWARD",
        idempotencyKey: prizeKey(w.week, w.rank),
        ref: `leaderboard:${w.week}`,
        note: `Weekly Leaderboard prize: #${w.rank} for ${label}`,
      });
      if (replay) return false;
      // Same dedupe key the hand-paid Week 1 notices used, so a notice is never doubled.
      await addNotice(tx, w.customerId, {
        kind: "giveaway",
        title: `Weekly Leaderboard #${w.rank}: ${bits.toLocaleString("en-US")} Cardbits`,
        body: `You finished #${w.rank} on the Weekly Leaderboard for ${label}. Your prize was added to your balance.`,
        href: "/leaderboard",
        dedupeKey: `lb-win-${w.week}`,
      });
      return true;
    });
    if (!fresh) continue;
    out.paid.push({ ...w, bits });
    if (c.email) {
      await sendEmail(deps, "leaderboard_prize", c.email, { week: w.week, label, rank: w.rank, bits, balanceBits: await balanceOf(db, w.customerId) }, prizeKey(w.week, w.rank)).catch((e) =>
        console.error("[leaderboard] prize email not sent", w.week, w.rank, e instanceof Error ? e.message : e),
      ); // the bell notice still shows
    }
  }
  if (out.paid.length || out.held.length || out.skipped.length)
    console.log("[leaderboard] prizes", JSON.stringify({ paid: out.paid.map((p) => `${p.week}#${p.rank}`), held: out.held.map((p) => `${p.week}#${p.rank}`), skipped: out.skipped.map((p) => `${p.week}#${p.rank} ${p.why}`) }));
  return out;
}

let timer: ReturnType<typeof setInterval> | null = null;
/** Every 2 minutes in production, so prizes land within minutes of the Week closing at midnight Central. */
export function startLeaderboardPrizeClock(depsFn: () => EmailDeps) {
  if (timer || process.env.NODE_ENV !== "production" || !autopayOn()) return;
  const tick = () => {
    const d = depsFn();
    return onceAcrossCopies(d.db, "leaderboard-prizes", 2 * 60_000, () => payWeeklyPrizes(d)).catch((e) => console.error("[leaderboard] prize run failed", e));
  };
  setTimeout(tick, 45_000);
  timer = setInterval(tick, 2 * 60_000);
  timer.unref?.();
}
