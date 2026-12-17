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
import { boostSparks, sparkBoost } from "./events.server";

type PMetric = "checkin" | "spin" | "packs" | "dex" | "sellbacks" | "checkinDays" | "dailyAll" | "cheers" | "chatDays";
export type PeriodMission = { id: string; period: "daily" | "weekly"; title: string; detail: string; metric: PMetric; goal: number; xp: number; sparks: number };

export const PERIOD_MISSIONS: PeriodMission[] = [
  { id: "daily-checkin", period: "daily", title: "Check In", detail: "Check in on the Rewards page.", metric: "checkin", goal: 1, xp: 5, sparks: 0 },
  { id: "daily-spin", period: "daily", title: "Spin Once", detail: "Spin any Daily Spin.", metric: "spin", goal: 1, xp: 5, sparks: 0 },
  { id: "daily-pack", period: "daily", title: "Open a Pack", detail: "Open a paid pack.", metric: "packs", goal: 1, xp: 10, sparks: 25 },
  { id: "daily-all", period: "daily", title: "Daily Sweep", detail: "Finish all three daily missions above.", metric: "dailyAll", goal: 3, xp: 0, sparks: 25 },
  { id: "weekly-packs", period: "weekly", title: "Weekly Ripper", detail: "Open 10 paid packs this week.", metric: "packs", goal: 10, xp: 50, sparks: 150 },
  { id: "weekly-checkins", period: "weekly", title: "Regular", detail: "Check in on 5 days this week.", metric: "checkinDays", goal: 5, xp: 25, sparks: 0 },
  { id: "weekly-dex", period: "weekly", title: "New Discoveries", detail: "Register 3 new Pokémon in your Pokédex this week.", metric: "dex", goal: 3, xp: 25, sparks: 100 },
  // Chat missions (Trevor, Dec 6 2026: "I don't love the idea of everyone spamming the same thing"). Chat and reactions
  // unlock with the first top-up, so these Sparks can't be farmed by free accounts. See chatValues below for what counts.
  { id: "daily-cheer", period: "daily", title: "Cheer a Hit", detail: "React with an emote to Epic or Legendary hits from 3 different collectors in chat.", metric: "cheers", goal: 3, xp: 10, sparks: 10 },
  { id: "weekly-chat", period: "weekly", title: "Talk Shop", detail: "Chat on 4 different days this week. Real messages only: 3+ words, not a repeat.", metric: "chatDays", goal: 4, xp: 15, sparks: 50 },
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
  const [openings, checkins, spinsToday, dex, sellbacks, chat] = await Promise.all([
    db.siteOpening.findMany({ where: { customerId, demo: false, reversedAt: null, priceBits: { gt: 0 }, createdAt: { gte: since } }, select: { createdAt: true } }),
    db.cardbitXpEvent.findMany({ where: { shop: SITE_SHOP, customerId, kind: "checkin", createdAt: { gte: since } }, select: { eventKey: true, createdAt: true } }),
    db.cardbitSpin.count({ where: { shop: SITE_SHOP, customerId, day } }),
    db.siteDexEntry.findMany({ where: { customerId, createdAt: { gte: since } }, select: { createdAt: true } }),
    db.siteLedger.findMany({ where: { customerId, kind: "BUYBACK", delta: { gt: 0 }, createdAt: { gte: since } }, select: { createdAt: true } }),
    chatValues(db, customerId, at, day, week),
  ]);
  // Check-in event keys end with their Cardbit day ("checkin:<id>:<YYYY-MM-DD>").
  const checkinDays = new Set(checkins.map((c) => c.eventKey.split(":").pop() ?? cardbitDay(c.createdAt)));
  const daily = {
    checkin: checkinDays.has(day) ? 1 : 0,
    spin: spinsToday > 0 ? 1 : 0,
    packs: openings.filter((o) => inDay(o.createdAt)).length,
    cheers: chat.cheers,
  };
  const weekly = {
    packs: openings.filter((o) => inWeek(o.createdAt)).length,
    checkinDays: [...checkinDays].filter((d) => weekOf(d) === week && d <= day).length,
    dex: dex.filter((d) => inWeek(d.createdAt)).length,
    sellbacks: sellbacks.filter((s) => inWeek(s.createdAt)).length,
    chatDays: chat.chatDays,
  };
  const value = (m: PeriodMission): number => {
    if (m.metric === "dailyAll") return (daily.checkin ? 1 : 0) + (daily.spin ? 1 : 0) + (daily.packs ? 1 : 0);
    if (m.period === "daily") return daily[m.metric as keyof typeof daily] ?? 0;
    return weekly[m.metric as keyof typeof weekly] ?? 0;
  };
  return { day, week, value };
}

const BIG_TIERS = ["Epic", "Legendary", "Mythic"];
/** Lowercase letters and digits only, so "GG!!" and "gg" are the same message. */
export const chatNorm = (body: string) => body.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const words = (norm: string) => (norm ? norm.split(" ").length : 0);

/**
 * Chat mission progress.
 * - cheers (today): emote reactions on Live Pulls that are Epic or Legendary hits, counted once per hit owner, never
 *   your own pulls.
 * - chatDays (this week): days with at least one message that counts. A message counts when it is still up (not
 *   deleted by staff or automod), has 3+ words, isn't the same as any of your earlier messages this week, and isn't the
 *   same as anything someone else said in that room in the 10 minutes before it. Emote messages don't count.
 */
export async function chatValues(db: PrismaClient, customerId: string, at: Date, day = cardbitDay(at), week = weekOf(day)) {
  const dayStart = new Date(at.getTime() - 26 * 3_600_000);
  const reacts = await db.sitePullReaction.findMany({ where: { customerId, owner: false, createdAt: { gte: dayStart, lte: at } }, select: { copyId: true, createdAt: true } });
  const today = reacts.filter((r) => cardbitDay(r.createdAt) === day);
  let cheers = 0;
  if (today.length) {
    // Who pulled each hit comes from the permanent pull record (a sold-back copy pulled again has two pullers;
    // the latest pull is the one shown in Live Pulls). Copies pulled before that record existed use the copy's opening.
    const reacted = [...new Set(today.map((r) => r.copyId))];
    const pulls = await db.sitePull.findMany({ where: { copyId: { in: reacted } }, orderBy: { createdAt: "asc" }, select: { copyId: true, customerId: true, tier: true } });
    const latest = new Map(pulls.map((p) => [p.copyId, p]));
    const owners = new Set([...latest.values()].filter((p) => p.tier && BIG_TIERS.includes(p.tier) && p.customerId !== customerId).map((p) => p.customerId));
    const old = reacted.filter((id) => !latest.has(id));
    if (old.length) {
      const copies = await db.siteCopy.findMany({ where: { id: { in: old }, pulledTier: { in: BIG_TIERS } }, select: { openingId: true } });
      const openingIds = [...new Set(copies.map((c) => c.openingId).filter((x): x is string => !!x))];
      const rows = openingIds.length ? await db.siteOpening.findMany({ where: { id: { in: openingIds }, customerId: { not: customerId } }, select: { customerId: true } }) : [];
      for (const o of rows) owners.add(o.customerId);
    }
    cheers = owners.size;
  }
  const since = new Date(at.getTime() - 8 * 86_400_000);
  const mine = (await db.siteChatMessage.findMany({ where: { customerId, emote: null, createdAt: { gte: since, lte: at } }, orderBy: { createdAt: "asc" }, select: { body: true, room: true, createdAt: true, deletedAt: true } }))
    .filter((m) => weekOf(cardbitDay(m.createdAt)) === week);
  const seen = new Set<string>();
  const days = new Set<string>();
  for (const m of mine) {
    const norm = chatNorm(m.body);
    const repeat = seen.has(norm);
    seen.add(norm);
    if (m.deletedAt || repeat || words(norm) < 3) continue;
    const d = cardbitDay(m.createdAt);
    if (days.has(d)) continue;
    const before = await db.siteChatMessage.findMany({ where: { room: m.room, customerId: { not: customerId }, emote: null, createdAt: { gte: new Date(m.createdAt.getTime() - 10 * 60_000), lt: m.createdAt } }, select: { body: true }, take: 200 });
    if (before.some((b) => chatNorm(b.body) === norm)) continue;
    days.add(d);
  }
  return { cheers, chatDays: days.size };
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
  const [claims, boost] = await Promise.all([db.siteMissionClaim.findMany({ where: { customerId, missionId: { in: keys } }, select: { missionId: true } }), sparkBoost(db, at)]);
  const done = new Set(claims.map((c) => c.missionId));
  const list = PERIOD_MISSIONS.map((m) => {
    const progress = Math.min(value(m), m.goal);
    const claimed = done.has(`${m.id}:${periodKey(m, day)}`);
    return {
      id: m.id, period: m.period, title: m.title, detail: m.detail, goal: m.goal, progress,
      xp: siteLevelsOn() ? m.xp : 0, sparks: siteSparksOn() ? (claimed ? m.sparks : boostSparks(m.sparks, boost)) : 0,
      sparksBoost: !claimed && boost > 1 && m.sparks > 0 && siteSparksOn() ? boost : undefined,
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
  const sparks = siteSparksOn() ? boostSparks(m.sparks, await sparkBoost(db, at)) : 0;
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
