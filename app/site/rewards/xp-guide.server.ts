// "How to Earn XP" guide on /rewards (Trevor, Dec 7 2026: "needs updated with all of the ways to get XP and it needs to
// look better"). Every number comes from the code that pays it, so the guide can't drift from what members get:
// pack XP (XP_RULES), daily check-in, Daily Share, Pack Pass bonus (TIERS), Daily Spin XP results (live prize table),
// live/upcoming Double XP events and the Advent Calendar's XP doors. Daily/Weekly missions and one-time missions come
// with /api/missions already (period + missions), so the page reads their XP from there.
import type { PrismaClient } from "@prisma/client";
import { XP_RULES } from "../../lib/cardbit-levels";
import { spinTable } from "../../lib/cardbit-spinner.server";
import { SITE_SHOP, siteLevelsOn } from "./rewards.server";
import { shareRewardAmounts, shareRewardOn } from "../engage/share-reward.server";
import { TIERS, subscriptionsOn } from "../play/subscriptions.server";
import { PLAN } from "../play/plan-brand";
import { eventsView } from "../engage/events.server";
import { ADVENT_FIRST, ADVENT_LAST, CATCH_UP_LAST_DAY, LEVELS, holidaySettings } from "../promos/holiday.server";

const ctDate = (at: Date) => at.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });

export async function xpGuide(db: PrismaClient, now = new Date()) {
  if (!siteLevelsOn()) return null;
  const [table, events, holiday] = await Promise.all([
    spinTable(db, SITE_SHOP).catch(() => null),
    eventsView(db, now).catch(() => []),
    holidaySettings(db).catch(() => null),
  ]);
  // Daily Spin XP results: the smallest and largest XP any spin can land (ranges count their ends).
  let spinMin = 0, spinMax = 0;
  for (const slices of Object.values(table ?? {})) {
    for (const s of slices as { kind: string; amount?: number; max?: number; weight: number }[]) {
      if (s.kind !== "xp" || !(s.weight > 0) || !s.amount) continue;
      spinMin = spinMin ? Math.min(spinMin, s.amount) : s.amount;
      spinMax = Math.max(spinMax, s.max ?? s.amount);
    }
  }
  const day = ctDate(now);
  const adventLive = !!holiday?.advent && day >= `2026-12-${String(ADVENT_FIRST).padStart(2, "0")}` && day <= `2026-12-${ADVENT_LAST}`;
  const L = LEVELS[holiday?.level ?? "standard"];
  const share = shareRewardOn() ? shareRewardAmounts().xp : 0;
  return {
    packPer100: Math.round(XP_RULES.perCardbitsSpent * 100),
    checkIn: XP_RULES.dailyCheckIn,
    share,
    spin: spinMax ? { min: spinMin, max: spinMax } : null,
    pass: subscriptionsOn() ? { name: PLAN.name, path: PLAN.path, tiers: TIERS.map((t) => ({ name: t.name, pct: t.xpBonusPct })) } : null,
    // Double/Triple XP multiplies pack XP only (rewards.server.ts openingRewards).
    events: events.filter((e) => e.kind === "double_xp").map((e) => ({ title: e.title, multiplier: e.multiplier, live: e.live, startsAt: e.startsAt, endsAt: e.endsAt })),
    advent: adventLive ? { tueThu: L.tueThu.xp, bonusDoor: day <= `2026-12-${CATCH_UP_LAST_DAY}` ? L.catchUp.xp : 0, bonusDoorUntil: CATCH_UP_LAST_DAY } : null,
  };
}
