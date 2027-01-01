import { liveEvent } from "../site/engage/events.server";
import { randomInt, randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { featureOn } from "./cardbit-flags.server";
import { SPINNER_TIERS, cardbitDay, levelProgress, previousDay } from "./cardbit-levels";
import { awardXp } from "./cardbit-levels.server";
import { sparksEnabled } from "./cardbit-sparks.server";
import { drawForOrderInTransaction } from "./pool.server";
import { SITE_REWARDS_SHOP } from "./cardbit-flags.server";
import { drawSiteSpinCard, siteSpinCard, siteSpinCards } from "../site/rewards/spin-pools.server";
import { forget, memo } from "../site/core/memo.server";
import {
  DEFAULT_SPIN_TABLE,
  displayOdds,
  fallbackSlice,
  rollAmount,
  pickSlice,
  totalWeight,
  validTable,
  weightedSlices,
  type Slice,
  type SpinTable,
} from "./cardbit-spinner";
import { boundLockWaits } from "../site/core/lock-wait.server";

type Tx = Prisma.TransactionClient;
export const SPIN_TABLE_KEY = "cardbit:spin-table";
/** The standalone site keeps its own prize table (staff edit it in Card Broker → Pools → Daily Spin Prizes). */
export const SITE_SPIN_TABLE_KEY = "cardbit-site:spin-table";
const isSite = (shop: string) => shop === SITE_REWARDS_SHOP;

/** Off until official rules, a free entry method and Trevor's approval exist (CARDBIT_SPINNER=on; "qa" = QA customers only). */
export const spinnerEnabled = (shop: string, customerId?: string | null, env: NodeJS.ProcessEnv = process.env) =>
  featureOn("CARDBIT_SPINNER", shop, customerId, env);

/** A Daily Spin pool is a series marked in its build rules; it is never sold as a pack. */
export const dailySpinRules = (tier: string) => ({ path: ["cardbitDailySpin"], equals: tier });

export class SpinError extends Error {}

/**
 * Accounts that may use online Daily Spins from one internet connection per Cardbit day (Trevor, Dec 3 2026),
 * so one person can't farm spins with extra accounts. Room for a household; Mail-In spins don't count.
 */
export const SPIN_ACCOUNTS_PER_IP = 3;

/** The connection key: an IPv4 address, or the /64 prefix of an IPv6 address (one home or phone line). */
export function spinIpKey(ip: string | null | undefined): string | null {
  const v = (ip ?? "").trim().toLowerCase().replace(/^::ffff:(?=\d+\.)/, "");
  if (!v) return null;
  if (!v.includes(":")) return v;
  const [head, tail = ""] = v.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const full = v.includes("::") ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right] : left;
  return full.slice(0, 4).map((h) => (h || "0").replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

export async function spinTable(db: PrismaClient | Tx, shop?: string): Promise<SpinTable> {
  const keys = shop && isSite(shop) ? [SITE_SPIN_TABLE_KEY, SPIN_TABLE_KEY] : [SPIN_TABLE_KEY];
  for (const key of keys) {
    const row = await db.appValue.findUnique({ where: { key } });
    try {
      const parsed = row ? JSON.parse(row.value) : null;
      if (validTable(parsed)) return { ...DEFAULT_SPIN_TABLE, ...parsed };
    } catch {
      /* try the next key, then the defaults */
    }
  }
  return DEFAULT_SPIN_TABLE;
}

/** When the site's prize table last changed (null = defaults), for the Official Rules. */
export async function siteSpinTableUpdatedAt(db: PrismaClient | Tx) {
  return (await db.appValue.findUnique({ where: { key: SITE_SPIN_TABLE_KEY }, select: { updatedAt: true } }))?.updatedAt ?? null;
}

async function drawSpinCard(tx: Tx, shop: string, customerId: string, tier: string, day: string) {
  const series = await tx.series.findFirst({
    where: { shop, status: "LIVE", staffTest: false, buildRules: dailySpinRules(tier) },
    orderBy: { createdAt: "asc" },
  });
  if (!series) return null;
  const orderId = "cardbit-spin:" + randomUUID();
  const draw = await drawForOrderInTransaction(
    tx,
    {
      shop,
      orderId,
      orderName: "Daily Spin " + day,
      customerId,
      lines: [{ lineItemId: orderId + "/1", quantity: 1, variantId: series.packVariantId }],
    },
    { id: series.id, staffTest: false },
  );
  if (draw.shortfall.length || draw.pulls.length < 1) return null;
  const now = new Date();
  // The spin result is the reveal. The card goes straight into My Vault.
  await tx.packOrder.update({
    where: { orderId },
    data: { held: true, finalized: true, packLinesFulfilledAt: now, pullsNotedAt: now },
  });
  await tx.pull.updateMany({ where: { orderId }, data: { status: "REVEALED", revealedAt: now } });
  return draw.pulls[0];
}

/**
 * Spin Streaks (Trevor, Dec 4 2026): spinning on back-to-back Cardbit days pays bonus Sparks on day 3 and day 7 of
 * the streak, then again each week (days 10 and 14, 17 and 21, ...). Any one spin counts for the day (Mail-In spins
 * too); the bonus never changes spin odds, and it pays Sparks only (nothing while Sparks are off).
 */
export const SPIN_STREAK = [{ day: 3, sparks: 25 }, { day: 7, sparks: 100 }] as const;
export function spinStreakBonus(days: number) {
  if (days <= 0) return 0;
  const inWeek = ((days - 1) % 7) + 1;
  return SPIN_STREAK.find((b) => b.day === inWeek)?.sparks ?? 0;
}
/** Back-to-back spin days ending today (or yesterday, if they haven't spun yet today: the streak is still alive). */
export async function spinStreakDays(db: PrismaClient | Tx, shop: string, customerId: string, day: string) {
  const rows = await db.cardbitSpin.findMany({ where: { shop, customerId }, distinct: ["day"], select: { day: true }, orderBy: { day: "desc" }, take: 400 });
  const have = new Set(rows.map((r) => r.day));
  const spunToday = have.has(day);
  let d = spunToday ? day : previousDay(day);
  let days = 0;
  while (have.has(d)) { days++; d = previousDay(d); }
  return { days, spunToday };
}
/** Spin Streak for the Rewards page: current run and the next bonus day. */
export async function spinStreakView(db: PrismaClient, shop: string, customerId: string, at = new Date()) {
  const { days, spunToday } = await spinStreakDays(db, shop, customerId, cardbitDay(at));
  let next = days + 1;
  while (!spinStreakBonus(next)) next++;
  return { days, spunToday, nextDay: next, nextSparks: spinStreakBonus(next), inDays: next - days - (spunToday ? 0 : 1), bonuses: SPIN_STREAK };
}

/**
 * One spin per unlocked tier per customer per Cardbit day. The server rolls, stores the result and
 * awards it in one transaction. Calling again that day (refresh, replay, retry) returns the stored
 * result only.
 */
export async function dailySpin(
  db: PrismaClient,
  shop: string,
  customerId: string,
  tierId: unknown,
  at = new Date(),
  opts: { ip?: string | null } = {},
) {
  const ipKey = spinIpKey(opts.ip);
  if (!spinnerEnabled(shop, customerId)) throw new SpinError("The Daily Spin is not available right now.");
  const spinner = SPINNER_TIERS.find((t) => t.id === tierId);
  if (!spinner) throw new SpinError("Choose a spin from the list.");
  const tier = spinner.id;
  const day = cardbitDay(at);
  const result = await db.$transaction(async (tx) => {
    await boundLockWaits(tx); // Dec 22 2026: bounded waits for the profile row and spin pool locks (see lock-wait.server.ts)
    await tx.$executeRaw`INSERT INTO "CardbitProfile" (shop, "customerId", "updatedAt") VALUES (${shop}, ${customerId}, NOW()) ON CONFLICT (shop, "customerId") DO NOTHING`;
    await tx.$queryRaw`SELECT "customerId" FROM "CardbitProfile" WHERE shop=${shop} AND "customerId"=${customerId} FOR UPDATE`;
    const stored = await tx.cardbitSpin.findUnique({
      where: { shop_customerId_day_tier: { shop, customerId, day, tier } },
    });
    if (stored) return { ...stored, replay: true, spinStreak: null, dealSparks: 0 };
    if (ipKey) {
      // One lock per connection, so simultaneous spins from several accounts can't slip past the limit.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"cardbit-spin-ip:" + shop + ":" + day + ":" + ipKey}))`;
      const others = await tx.cardbitSpin.findMany({
        where: { shop, day, ipKey, customerId: { not: customerId } },
        distinct: ["customerId"],
        select: { customerId: true },
      });
      if (others.length >= SPIN_ACCOUNTS_PER_IP)
        throw new SpinError(
          `Daily Spins on This Internet Connection Are Used Up for Today (${SPIN_ACCOUNTS_PER_IP} Accounts per Connection). Try Again Tomorrow or Use the Mail-In Method in the Official Rules.`,
        );
    }
    const profile = await tx.cardbitProfile.findUniqueOrThrow({ where: { shop_customerId: { shop, customerId } } });
    if (levelProgress(profile.xp).level < spinner.minLevel)
      throw new SpinError(`Reach Level ${spinner.minLevel} to unlock the ${spinner.name}.`);
    const streak =
      profile.lastCheckInDay === day || profile.lastCheckInDay === previousDay(day) ? profile.streak : 0;
    const table = await spinTable(tx, shop);
    const slices = weightedSlices(table[tier] ?? DEFAULT_SPIN_TABLE[tier], streak);
    let slice: Slice = pickSlice(slices, randomInt(totalWeight(slices)));
    let pullId: string | null = null;
    let copyId: string | null = null;
    let valueBits: number | null = null;
    const spinId = randomUUID();
    if (slice.kind === "card") {
      if (isSite(shop)) {
        const won = await drawSiteSpinCard(tx, shop, customerId, tier, spinId, day);
        if (won) ({ copyId, valueBits } = won);
      } else {
        const pull = await drawSpinCard(tx, shop, customerId, tier, day);
        if (pull) pullId = pull.id;
      }
      // An empty pool (or a card over the prize caps) pays the best Sparks result, so a spin always pays something.
      if (!pullId && !copyId) slice = fallbackSlice(slices);
    }
    // Sparks slices pay XP while Sparks are off.
    const kind = slice.kind === "sparks" && !sparksEnabled(shop, customerId) ? "xp" : slice.kind;
    const amount = kind === "card" ? null : rollAmount(slice, (n) => randomInt(n));
    const spin = await tx.cardbitSpin.create({
      data: { id: spinId, shop, customerId, day, tier, streak, prizeKind: kind, amount, pullId, copyId, valueBits, ipKey },
    });
    if (kind === "xp")
      await awardXp(tx, { shop, customerId, eventKey: "spin:" + spin.id, kind: "spin", xp: amount!, source: spin.id });
    if (kind === "sparks") {
      await tx.$executeRaw`INSERT INTO "CardbitSparkWallet" (shop, "customerId") VALUES (${shop}, ${customerId}) ON CONFLICT (shop, "customerId") DO NOTHING`;
      await tx.cardbitSparkTxn.create({
        data: { shop, customerId, eventKey: "spark-spin:" + spin.id, kind: "spin", delta: amount!, source: spin.id },
      });
      await tx.cardbitSparkWallet.update({
        where: { shop_customerId: { shop, customerId } },
        data: { balance: { increment: amount! } },
      });
    }
    // Spin Streaks (Trevor, Dec 4 2026): the day's first spin can pay a streak bonus. Once per customer per day
    // (unique eventKey, under the profile row lock), so refresh, replay and a second tier the same day never pay twice.
    let spinStreak: { days: number; sparks: number } | null = null;
    if (isSite(shop) && sparksEnabled(shop, customerId)) {
      const firstToday = (await tx.cardbitSpin.count({ where: { shop, customerId, day } })) === 1;
      const days = (await spinStreakDays(tx, shop, customerId, day)).days;
      const bonus = firstToday ? spinStreakBonus(days) : 0;
      if (bonus) {
        await tx.$executeRaw`INSERT INTO "CardbitSparkWallet" (shop, "customerId") VALUES (${shop}, ${customerId}) ON CONFLICT (shop, "customerId") DO NOTHING`;
        await tx.cardbitSparkTxn.create({
          data: { shop, customerId, eventKey: `spark-spinstreak:${customerId}:${day}`, kind: "spin-streak", delta: bonus, source: spin.id, note: `${days}-Day Spin Streak` },
        });
        await tx.cardbitSparkWallet.update({ where: { shop_customerId: { shop, customerId } }, data: { balance: { increment: bonus } } });
      }
      spinStreak = { days, sparks: bonus };
    }
    // 12 Days of Cardbit "Spin Bonus Sparks": each spin while the deal is live pays extra Sparks (never changes odds).
    let dealSparks = 0;
    if (isSite(shop) && sparksEnabled(shop, customerId)) {
      const deal = await liveEvent(tx, "spin_sparks", at, { fresh: true });
      if (deal) {
        dealSparks = Math.floor(deal.multiplier);
        await tx.$executeRaw`INSERT INTO "CardbitSparkWallet" (shop, "customerId") VALUES (${shop}, ${customerId}) ON CONFLICT (shop, "customerId") DO NOTHING`;
        await tx.cardbitSparkTxn.create({ data: { shop, customerId, eventKey: `spark-12days:${deal.id}:${spin.id}`, kind: "holiday", delta: dealSparks, source: spin.id, note: deal.title } });
        await tx.cardbitSparkWallet.update({ where: { shop_customerId: { shop, customerId } }, data: { balance: { increment: dealSparks } } });
      }
    }
    return { ...spin, replay: false, spinStreak, dealSparks };
  });
  if (result.copyId && !result.replay) forget(`rewards/spin-cards/${shop}/`); // the won card leaves this copy's list now
  return { ...result, card: isSite(shop) ? await siteSpinCard(db, result.copyId) : await spinCard(db, result.pullId) };
}

/** The won card's public details (no value): title, image and rarity. */
async function spinCard(db: PrismaClient, pullId: string | null) {
  if (!pullId) return null;
  const pull = await db.pull.findUnique({
    where: { id: pullId },
    select: { slot: { select: { card: { select: { title: true, imageUrl: true, tier: true } } } } },
  });
  return pull ? pull.slot.card : null;
}

/** Cards a tier can land on today: the remaining copies in its live Daily Spin pools. */
async function spinCards(db: PrismaClient, shop: string, tier: string) {
  const series = await db.series.findMany({
    where: { shop, status: "LIVE", staffTest: false, buildRules: dailySpinRules(tier) },
    select: {
      cards: {
        select: {
          title: true,
          imageUrl: true,
          tier: true,
          _count: { select: { slots: { where: { claimed: false, voided: false } } } },
        },
      },
    },
  });
  return series
    .flatMap((s) => s.cards)
    .filter((c) => c._count.slots > 0)
    .map((c) => ({ title: c.title, imageUrl: c.imageUrl, rarity: c.tier, left: c._count.slots }));
}

/**
 * Every Daily Spin tier for the rewards page: whether it is unlocked, today's stored result, and
 * what it can land on with the odds of the current table (card odds already include the streak).
 */
export async function spinsView(
  db: PrismaClient,
  shop: string,
  customerId: string,
  level: number,
  streak: number,
  at = new Date(),
) {
  const day = cardbitDay(at);
  // Home speed (Dec 13 2026): the prize table and each spin's card list are the same for every member, but were read
  // fresh on every /api/rewards call (6 spins x pool copies + prices + the awarded-total sum). Display only: the spin
  // itself still draws inside its own locked transaction. Shared per copy of the site for 30 s; a spin here forgets it.
  const [table, today] = await Promise.all([
    memo(`rewards/spin-table/${shop}`, { ttlMs: 30_000, maxStaleMs: 120_000 }, () => spinTable(db, shop)),
    db.cardbitSpin.findMany({ where: { shop, customerId, day } }),
  ]);
  const sparksOn = sparksEnabled(shop, customerId);
  return Promise.all(
    SPINNER_TIERS.map(async (t) => {
      const slices = weightedSlices(table[t.id] ?? DEFAULT_SPIN_TABLE[t.id], streak);
      const cards = isSite(shop)
        ? await memo(`rewards/spin-cards/${shop}/${t.id}`, { ttlMs: 30_000, maxStaleMs: 120_000 }, () => siteSpinCards(db, shop, t.id))
        : await spinCards(db, shop, t.id);
      const usable = cards.length ? slices : slices.filter((s) => s.kind !== "card");
      const odds = displayOdds(usable).map((o) => (o.kind === "sparks" && !sparksOn ? { ...o, kind: "xp" as const } : o));
      const done = today.find((s) => s.tier === t.id) ?? null;
      return {
        ...t,
        unlocked: level >= t.minLevel,
        result: done ? { prizeKind: done.prizeKind, amount: done.amount, card: isSite(shop) ? await siteSpinCard(db, done.copyId) : await spinCard(db, done.pullId) } : null,
        odds,
        cards: cards.slice(0, 40),
      };
    }),
  );
}
