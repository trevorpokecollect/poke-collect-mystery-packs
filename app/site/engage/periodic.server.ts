// Daily and Weekly missions (Trevor, Dec 4 2026: "let's add those daily and weekly achievements").
//
// - Daily resets at midnight Central (the Cardbit day); Weekly runs Monday to Sunday Central.
// - Each is claimed once per period: SiteMissionClaim row "<id>:<period>" (e.g. "daily-pack:2026-12-04"), paid in the
//   same transaction as the claim, so double clicks, retries and a second tab pay once.
// - Free steps (check in, spin, check-in days) pay XP only. Sparks only for steps that need a paid pack opening or a
//   sell-back of a pulled card, so a second account can't farm Sparks. No badges: these repeat.
// - Demo Openings and staff-reversed openings never count.
import type { PrismaClient } from "@prisma/client";
import { awardXp } from "../../lib/cardbit-levels.server";
import { cardbitDay, previousDay } from "../../lib/cardbit-levels";
import { SITE_SHOP, siteLevelsOn, siteSparksOn } from "../rewards/rewards.server";

type PMetric = "checkin" | "spin" | "packs" | "dex" | "sellbacks" | "checkinDays" | "dailyAll";
export type PeriodMission = { id: string; period: "daily" | "weekly"; title: string; detail: string; metric: PMetric; goal: number; xp: number; sparks: number };

export const PERIOD_MISSIONS: PeriodMission[] = [
  { id: "daily-checkin", period: "daily", title: "Check In", detail: "Check in on the Rewards page.", metric: "checkin", goal: 1, xp: 5, sparks: 0 },
  { id: "daily-spin", period: "daily", title: "Spin Once", detail: "Spin any Daily Spin.", metric: "spin", goal: 1, xp: 5, sparks: 0 },
  { id: "daily-pack", period: "daily", title: "Open a Pack", detail: "Open a paid pack.", metric: "packs", goal: 1, xp: 10, sparks: 25 },
  { id: "daily-all", period: "daily", title: "Daily Sweep", detail: "Finish all three daily missions above.", metric: "dailyAll", goal: 3, xp: 0, sparks: 25 },
  { id: "weekly-packs", period: "weekly", title: "Weekly Ripper", detail: "Open 10 paid packs this week.", metric: "packs", goal: 10, xp: 50, sparks: 150 },
  { id: "weekly-checkins", period: "weekly", title: "Regular", detail: "Check in on 5 days this week.", metric: "checkinDays", goal: 5, xp: 25, sparks: 0 },
  { id: "weekly-dex", period: "weekly", title: "New Discoveries", detail: "Register 3 new Pokémon in your Pokédex this week.", metric: "dex", goal: 3, xp: 25, sparks: 100 },
  { id: "weekly-sellbacks", period: "weekly", title: "Weekly Trader", detail: "Sell back 5 cards this week.", metric: "sellbacks", goal: 5, xp: 20, sparks: 50 },
];

/** Monday (Central date) of the week that holds this Cardbit day. */
export function weekOf(day: string) {
  let d = day;
  for (let i = 0; i < 7; i++) {
    if (new Date(d + "T12:00:00Z").getUTCDay() === 1) return d;
    d = previousDay(d);
  }
  return d;
}
const periodKey = (m: PeriodMission, day: string) => (m.period === "daily" ? day : weekOf(day));

async function periodValues(db: PrismaClient, customerId: string, at: Date) {
  const day = cardbitDay(at);
  const week = weekOf(day);
  const since = new Date(at.getTime() - 9 * 86_400_000);
  const inDay = (d: Date) => cardbitDay(d) === day;
  const inWeek = (d: Date) => weekOf(cardbitDay(d)) === week && d <= at;
  const [openings, checkins, spinsToday, dex, sellbacks] = await Promise.all([
    db.siteOpening.findMany({ where: { customerId, demo: false, reversedAt: null, priceBits: { gt: 0 }, createdAt: { gte: since } }, select: { createdAt: true } }),
    db.cardbitXpEvent.findMany({ where: { shop: SITE_SHOP, customerId, kind: "checkin", createdAt: { gte: since } }, select: { eventKey: true, createdAt: true } }),
    db.cardbitSpin.count({ where: { shop: SITE_SHOP, customerId, day } }),
    db.siteDexEntry.findMany({ where: { customerId, createdAt: { gte: since } }, select: { createdAt: true } }),
    db.siteLedger.findMany({ where: { customerId, kind: "BUYBACK", delta: { gt: 0 }, createdAt: { gte: since } }, select: { createdAt: true } }),
  ]);
  // Check-in event keys end with their Cardbit day ("checkin:<id>:<YYYY-MM-DD>").
  const checkinDays = new Set(checkins.map((c) => c.eventKey.split(":").pop() ?? cardbitDay(c.createdAt)));
  const daily = {
    checkin: checkinDays.has(day) ? 1 : 0,
    spin: spinsToday > 0 ? 1 : 0,
    packs: openings.filter((o) => inDay(o.createdAt)).length,
  };
  const weekly = {
    packs: openings.filter((o) => inWeek(o.createdAt)).length,
    checkinDays: [...checkinDays].filter((d) => weekOf(d) === week && d <= day).length,
    dex: dex.filter((d) => inWeek(d.createdAt)).length,
    sellbacks: sellbacks.filter((s) => inWeek(s.createdAt)).length,
  };
  const value = (m: PeriodMission): number => {
    if (m.metric === "dailyAll") return (daily.checkin ? 1 : 0) + (daily.spin ? 1 : 0) + (daily.packs ? 1 : 0);
    if (m.period === "daily") return daily[m.metric as keyof typeof daily] ?? 0;
    return weekly[m.metric as keyof typeof weekly] ?? 0;
  };
  return { day, week, value };
}

/** Milliseconds until the next Central midnight / next Monday Central midnight (for the reset labels). */
function resetsIn(at: Date) {
  const day = cardbitDay(at);
  let t = at.getTime();
  let n = 0;
  while (cardbitDay(new Date(t)) === day && n++ < 25 * 4) t += 15 * 60_000;
  // t is within 15 minutes after midnight; walk back minute by minute to the boundary.
  while (cardbitDay(new Date(t - 60_000)) !== day) t -= 60_000;
  const toDay = t - at.getTime();
  const dow = new Date(cardbitDay(new Date(t)) + "T12:00:00Z").getUTCDay(); // day of week of tomorrow
  const daysToMonday = (8 - dow) % 7;
  return { daily: toDay, weekly: toDay + daysToMonday * 86_400_000 };
}

export async function periodView(db: PrismaClient, customerId: string, at = new Date()) {
  const { day, value } = await periodValues(db, customerId, at);
  const keys = PERIOD_MISSIONS.map((m) => `${m.id}:${periodKey(m, day)}`);
  const claims = await db.siteMissionClaim.findMany({ where: { customerId, missionId: { in: keys } }, select: { missionId: true } });
  const done = new Set(claims.map((c) => c.missionId));
  const list = PERIOD_MISSIONS.map((m) => {
    const progress = Math.min(value(m), m.goal);
    const claimed = done.has(`${m.id}:${periodKey(m, day)}`);
    return {
      id: m.id, period: m.period, title: m.title, detail: m.detail, goal: m.goal, progress,
      xp: siteLevelsOn() ? m.xp : 0, sparks: siteSparksOn() ? m.sparks : 0,
      state: claimed ? "claimed" : progress >= m.goal ? "ready" : "open",
    };
  });
  return { day, week: weekOf(day), resetsIn: resetsIn(at), missions: list };
}

export const isPeriodMission = (id: string) => PERIOD_MISSIONS.some((m) => m.id === id);

/** Claim this period's Daily or Weekly mission once. */
export async function claimPeriodMission(db: PrismaClient, customerId: string, id: string, at = new Date()) {
  const m = PERIOD_MISSIONS.find((x) => x.id === id);
  if (!m) throw Object.assign(new Error("That mission doesn't exist."), { code: "unknown", status: 404 });
  const { day, value } = await periodValues(db, customerId, at);
  const key = `${m.id}:${periodKey(m, day)}`;
  const done = await db.siteMissionClaim.findUnique({ where: { customerId_missionId: { customerId, missionId: key } } });
  if (done) return { already: true, xp: done.xp, sparks: done.sparks, badge: null, title: m.title };
  if (value(m) < m.goal) throw Object.assign(new Error("Finish this mission first."), { code: "not_done", status: 409 });
  const xp = siteLevelsOn() ? m.xp : 0;
  const sparks = siteSparksOn() ? m.sparks : 0;
  try {
    await db.$transaction(async (tx) => {
      await tx.siteMissionClaim.create({ data: { customerId, missionId: key, xp, sparks } });
      if (xp) await awardXp(tx, { shop: SITE_SHOP, customerId, eventKey: `mission:${customerId}:${key}`, kind: "mission", xp, source: key });
      if (sparks) {
        await tx.$executeRaw`INSERT INTO "CardbitSparkWallet" (shop, "customerId") VALUES (${SITE_SHOP}, ${customerId}) ON CONFLICT (shop, "customerId") DO NOTHING`;
        await tx.$queryRaw`SELECT "customerId" FROM "CardbitSparkWallet" WHERE shop=${SITE_SHOP} AND "customerId"=${customerId} FOR UPDATE`;
        await tx.cardbitSparkTxn.create({ data: { shop: SITE_SHOP, customerId, eventKey: `spark:mission:${customerId}:${key}`, kind: "mission", delta: sparks, source: key, note: m.title } });
        await tx.cardbitSparkWallet.update({ where: { shop_customerId: { shop: SITE_SHOP, customerId } }, data: { balance: { increment: sparks } } });
      }
    });
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") {
      const first = await db.siteMissionClaim.findUniqueOrThrow({ where: { customerId_missionId: { customerId, missionId: key } } });
      return { already: true, xp: first.xp, sparks: first.sparks, badge: null, title: m.title };
    }
    throw err;
  }
  return { already: false, xp, sparks, badge: null, title: m.title };
}
