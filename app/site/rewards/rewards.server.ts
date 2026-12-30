// Rewards on the standalone site: Levels/XP, daily check-in, Latch & the BitBots icons, Daily Spins,
// Sparks and the Weekly Leaderboard. The same engagement code as the Shopify store runs here, with
// the site's own shop key (SITE_REWARDS_SHOP) and site customer ids, so the two never mix.
import { xmasFor, type XmasResult } from "../promos/christmas-eve.server";
import { memo } from "../core/memo.server";
import { promoIneligibleEmail } from "../shipping/staff.server";
import { profileLinks } from "../engage/profiles.server";
import { mailInPoints } from "../promos/mail-in.server";
import { displayNames } from "../engage/social/usernames.server";
import { createHash } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { SITE_REWARDS_SHOP, featureOn } from "../../lib/cardbit-flags.server";
import { awardPackXp, awardXp, levelsEnabled, reverseXp } from "../../lib/cardbit-levels.server";
import { levelCapFor } from "./level-cap.server";
import { packXp } from "../../lib/cardbit-levels";
import { eventMultiplier } from "../engage/events.server";
import { defaultColor, levelProgress, withIdle } from "../../lib/cardbit-levels";
import { sparksForOpening } from "../../lib/cardbit-sparks";
import { WEEKLY_PRIZES, weekWindow } from "../../lib/cardbit-leaderboard.server";
import { activeTiers } from "../play/subscriptions.server";
import { shownIcon } from "../play/pass-icons";
import { shownRing } from "../play/pass-rings";
import { hatIcon, hatHolders, scarfField } from "../engage/santa-hat.server";
import { HOLIDAY_TREE, ORNAMENTS, ornamentUrl } from "../engage/ornaments.server";
import { poppersFor, type Popper } from "../promos/party-poppers.server";
import { surgesFor, type Surge } from "../promos/power-surge.server";
import { freePackWinsFor, stockingsFor, type FreePackWin, type Stocking } from "../promos/stocking.server";
import { presentsFor, type PresentView } from "../promos/presents.server";

type Tx = Prisma.TransactionClient;
export const SITE_SHOP = SITE_REWARDS_SHOP;

export const siteLevelsOn = () => levelsEnabled(SITE_SHOP, null);
export const siteSparksOn = (env: NodeJS.ProcessEnv = process.env) => featureOn("CARDBIT_SPARKS", SITE_SHOP, null, env);
export const siteLeaderboardOn = (env: NodeJS.ProcessEnv = process.env) => featureOn("CARDBIT_LEADERBOARD", SITE_SHOP, null, env);

/**
 * XP and Sparks for one paid, non-demo site opening. Call inside the opening's transaction.
 * Idempotent on the opening id: a retried transaction or replayed request never awards twice.
 * XP: 1 per 100 Cardbits paid (app/lib/cardbit-levels.ts). Sparks: 2% of the gap when the drawn
 * cards' buyback value is below the Cardbits paid.
 */
export async function siteRewardsForOpening(
  tx: Tx,
  customerId: string,
  openingId: string,
  paidBits: number,
  pulledBuybackBits: number,
  packId?: string | null,
  /** Power Surge (Dec 30 2026): this pack's own multiplier. The higher of it and a Double event counts, never both. */
  surge = 1,
) {
  if (!Number.isSafeInteger(paidBits) || paidBits <= 0) return { xp: 0, sparks: 0 };
  const key = "site-open:" + openingId;
  // F11 events: a live Double XP / Double Sparks event multiplies this paid opening's pack XP / Sparks (same event keys,
  // so a replay never awards twice and staff reversals still find them).
  const xpMult = Math.max(surge, await eventMultiplier(tx, "double_xp", new Date(), packId)); // a pack-only Double XP counts for that pack
  const xp =
    xpMult > 1 && levelsEnabled(SITE_SHOP, customerId)
      ? (await awardXp(tx, { shop: SITE_SHOP, customerId, eventKey: "pack:" + key, kind: "pack", xp: Math.round(packXp(paidBits) * xpMult), source: key }))?.xp ?? 0
      : (await awardPackXp(tx, SITE_SHOP, customerId, key, paidBits))?.xp ?? 0;
  let sparks = 0;
  if (siteSparksOn()) {
    const eventKey = "spark:" + key;
    const existing = await tx.cardbitSparkTxn.findUnique({ where: { shop_eventKey: { shop: SITE_SHOP, eventKey } } });
    if (existing) sparks = existing.delta;
    else {
      const sparkMult = Math.max(surge, await eventMultiplier(tx, "double_sparks", new Date(), packId));
      const amount = Math.round(sparksForOpening(paidBits, Math.max(0, Math.floor(pulledBuybackBits || 0))) * sparkMult);
      if (amount > 0) {
        await tx.$executeRaw`INSERT INTO "CardbitSparkWallet" (shop, "customerId") VALUES (${SITE_SHOP}, ${customerId}) ON CONFLICT (shop, "customerId") DO NOTHING`;
        await tx.$queryRaw`SELECT "customerId" FROM "CardbitSparkWallet" WHERE shop=${SITE_SHOP} AND "customerId"=${customerId} FOR UPDATE`;
        await tx.cardbitSparkTxn.create({
          data: { shop: SITE_SHOP, customerId, eventKey, kind: "award", delta: amount, source: openingId, note: `paid ${paidBits}, pulled value ${pulledBuybackBits}${sparkMult > 1 ? `, event x${sparkMult}` : ""}` },
        });
        await tx.cardbitSparkWallet.update({
          where: { shop_customerId: { shop: SITE_SHOP, customerId } },
          data: { balance: { increment: amount } },
        });
        sparks = amount;
      }
    }
  }
  return { xp, sparks };
}

export type OpeningRewards = { xp: number; sparks: number; ornament?: { n: number; goal: number; name: string; url: string }; stocking?: Stocking; present?: PresentView; xmas?: XmasResult; freePack?: FreePackWin; surge?: Surge; popper?: Popper };
const xpKey = (openingId: string) => "pack:site-open:" + openingId;
const sparkKey = (openingId: string) => "spark:site-open:" + openingId;
// Cardbit Club bonus on top of the base award (see subscriberBonusForOpening).
const subXpKey = (openingId: string) => "sub-xp:site-open:" + openingId;
const subSparkKey = (openingId: string) => "sub-spark:site-open:" + openingId;

/** XP and Sparks already earned by each opening (read-only; replays never award again). */
export async function openingRewards(db: PrismaClient | Tx, customerId: string, openingIds: string[]) {
  const out = new Map<string, OpeningRewards>();
  if (!openingIds.length) return out;
  const [xp, sparks] = await Promise.all([
    db.cardbitXpEvent.findMany({ where: { shop: SITE_SHOP, customerId, eventKey: { in: openingIds.flatMap((id) => [xpKey(id), subXpKey(id)]) } }, select: { eventKey: true, xp: true } }),
    db.cardbitSparkTxn.findMany({ where: { shop: SITE_SHOP, customerId, eventKey: { in: openingIds.flatMap((id) => [sparkKey(id), subSparkKey(id)]) } }, select: { eventKey: true, delta: true } }),
  ]);
  for (const id of openingIds) {
    const x = xp.filter((e) => e.eventKey === xpKey(id) || e.eventKey === subXpKey(id)).reduce((n, e) => n + e.xp, 0);
    const s = sparks.filter((e) => e.eventKey === sparkKey(id) || e.eventKey === subSparkKey(id)).reduce((n, e) => n + e.delta, 0);
    if (x || s) out.set(id, { xp: x, sparks: s });
  }
  // Stocking Stuffers (Dec 21 2026): the stocking each paid opening rolled (stored once, so replays show the same one).
  const stockings = await stockingsFor(db, customerId, openingIds).catch(() => new Map<string, Stocking>());
  for (const [id, st] of stockings) out.set(id, { ...(out.get(id) ?? { xp: 0, sparks: 0 }), stocking: st });
  // Power Surge (Dec 30 2026): the multiplier this opening rolled (already in its XP and Sparks above).
  const surges = await surgesFor(db, customerId, openingIds).catch(() => new Map<string, Surge>());
  for (const [id, sg] of surges) out.set(id, { ...(out.get(id) ?? { xp: 0, sparks: 0 }), surge: sg });
  // Free Pack Chance (Dec 26 2026): this pack came with a Free Pack, and whether it still waits to be opened.
  const freePacks = await freePackWinsFor(db, customerId, openingIds).catch(() => new Map<string, FreePackWin>());
  for (const [id, f] of freePacks) out.set(id, { ...(out.get(id) ?? { xp: 0, sparks: 0 }), freePack: f });
  // Pick a Present (Dec 22 2026): hidden until picked (only the count goes out), then all three open.
  const presents = await presentsFor(db, customerId, openingIds).catch(() => new Map<string, PresentView>());
  for (const [id, pv] of presents) out.set(id, { ...(out.get(id) ?? { xp: 0, sparks: 0 }), present: pv });
  // Christmas Eve (Dec 24 2026): Golden Ticket / Sealed Pack Drop each paid opening won (stored once per opening).
  const xmas = await xmasFor(db, openingIds).catch(() => new Map<string, XmasResult>());
  for (const [id, xr] of xmas) out.set(id, { ...(out.get(id) ?? { xp: 0, sparks: 0 }), xmas: xr });
  // Party Poppers (Dec 31 2026): the popper each paid opening got (stored once per opening).
  const poppers = await poppersFor(db, openingIds).catch(() => new Map<string, Popper>());
  for (const [id, popper] of poppers) out.set(id, { ...(out.get(id) ?? { xp: 0, sparks: 0 }), popper });
  // Holiday Tree (Dec 2026): the ornament each paid opening hung (the member's 1st–12th counting opening), shown on
  // the pack results. Worked out from the openings themselves, so replays and refreshes show the same ornament.
  if (Date.now() < HOLIDAY_TREE.endUtc + 10 * 86_400_000) {
    const tree = await db.siteOpening.findMany({
      where: { customerId, demo: false, reversedAt: null, priceBits: { gt: 0 }, createdAt: { gte: new Date(HOLIDAY_TREE.startUtc), lt: new Date(HOLIDAY_TREE.endUtc) } },
      select: { id: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: HOLIDAY_TREE.goal,
    }).catch(() => []);
    tree.forEach((o, i) => {
      if (!openingIds.includes(o.id)) return;
      const orn = ORNAMENTS[i];
      out.set(o.id, { ...(out.get(o.id) ?? { xp: 0, sparks: 0 }), ornament: { n: i + 1, goal: HOLIDAY_TREE.goal, name: orn.name, url: ornamentUrl(orn.id) } });
    });
  }
  return out;
}

/** Level progress and Sparks balance for the header and the reveal. Null parts are switched off. */
export async function siteProgress(db: PrismaClient | Tx, customerId: string) {
  const levels = siteLevelsOn(), sparksOn = siteSparksOn();
  const [cap, profile, wallet] = await Promise.all([
    levels ? levelCapFor(db, customerId) : undefined,
    levels ? db.cardbitProfile.findUnique({ where: { shop_customerId: { shop: SITE_SHOP, customerId } }, select: { xp: true } }) : null,
    sparksOn ? db.cardbitSparkWallet.findUnique({ where: { shop_customerId: { shop: SITE_SHOP, customerId } }, select: { balance: true } }) : null,
  ]);
  return { level: levels ? levelProgress(profile?.xp ?? 0, cap) : null, sparks: sparksOn ? wallet?.balance ?? 0 : null };
}

/** Wipe Demo and staff reversals: take back the XP and Sparks an opening earned (base + Cardbit Club bonus), once each. */
export async function reverseOpeningRewards(tx: Tx, openingIds: string[], reason: string) {
  for (const id of openingIds) {
    for (const key of [xpKey(id), subXpKey(id)]) await reverseXp(tx, SITE_SHOP, key, reason);
    for (const key of [sparkKey(id), subSparkKey(id)]) {
      const award = await tx.cardbitSparkTxn.findUnique({ where: { shop_eventKey: { shop: SITE_SHOP, eventKey: key } } });
      if (!award || award.delta <= 0) continue;
      const eventKey = "reverse:" + key;
      if (await tx.cardbitSparkTxn.findUnique({ where: { shop_eventKey: { shop: SITE_SHOP, eventKey } } })) continue;
      await tx.$queryRaw`SELECT "customerId" FROM "CardbitSparkWallet" WHERE shop=${SITE_SHOP} AND "customerId"=${award.customerId} FOR UPDATE`;
      const wallet = await tx.cardbitSparkWallet.findUnique({ where: { shop_customerId: { shop: SITE_SHOP, customerId: award.customerId } } });
      const take = Math.min(award.delta, Math.max(0, wallet?.balance ?? 0));
      await tx.cardbitSparkTxn.create({ data: { shop: SITE_SHOP, customerId: award.customerId, eventKey, kind: "reversal", delta: -take, source: id, note: reason } });
      if (take) await tx.cardbitSparkWallet.update({ where: { shop_customerId: { shop: SITE_SHOP, customerId: award.customerId } }, data: { balance: { decrement: take } } });
    }
  }
}

export const alias = (customerId: string) =>
  "Collector " + createHash("sha256").update(customerId).digest("hex").slice(0, 4).toUpperCase();

/**
 * Weekly Leaderboard for the site: Cardbits spent on paid pack openings this week (Monday to Sunday,
 * Central), net of refunds of those openings, plus Mail-In postcard points. Demo openings never count.
 * Prizes are not paid here.
 */
/** Official Rules A2: the Program Period starts Fri Dec 4 2026, 5:00 PM CT (Trevor, Dec 3 2026). */
export const PROGRAM_START = new Date("2026-12-04T23:00:00Z");

export async function siteWeeklyStandings(db: PrismaClient, viewerId?: string | null, at?: Date) {
  // The ranking is the same for every visitor: shared for 15 s per copy of the site (launch load, Dec 4 2026).
  // Only "you" (the viewer's own rank) is worked out per request. An explicit `at` (tests, staff tools) reads fresh.
  const board = at ? await weeklyBoard(db, at) : await memo("rewards/weekly-board", { ttlMs: 15_000, maxStaleMs: 60_000 }, () => weeklyBoard(db, new Date()));
  const mine = viewerId ? board.ranked.findIndex((r) => r.customerId === viewerId) : -1;
  return {
    start: board.start,
    end: board.end,
    prizes: board.prizes,
    top: board.top.map(({ customerId, ...row }) => ({ ...row, you: customerId === viewerId })),
    you: mine >= 0 ? { rank: mine + 1, score: board.ranked[mine].score } : null,
  };
}

/** Most values one weekly-board query sends (well under Postgres's 32,767). */
export const BOARD_BATCH = 10_000;
const chunks = <T>(xs: readonly T[], n: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
};
/** One batch at a time, so a big week never holds more than one extra database connection per lookup. */
async function inBatches<T, R>(batches: T[][], read: (ids: T[]) => Promise<R[]>): Promise<R[]> {
  const out: R[] = [];
  for (const ids of batches) out.push(...(await read(ids)));
  return out;
}

export async function weeklyBoard(db: PrismaClient, at: Date) {
  const { start, end } = weekWindow(at);
  // Official Rules A2/D1: the first Week starts with the Program Period (launch), so spending before it
  // (staff tests) never counts. Mail-In points stay keyed by the Week's Monday start.
  const from = start < PROGRAM_START ? PROGRAM_START : start;
  const debits = await db.siteLedger.findMany({
    where: { kind: "PACK", createdAt: { gte: from, lt: end }, ref: { not: null } },
    select: { customerId: true, delta: true, ref: true },
  });
  const refs = [...new Set(debits.map((d) => d.ref!))];
  // Read in batches (Dec 27 2026): one value per opening in a single "in" list stopped every /api/rewards call once a week
  // passed 32,767 paid openings (Postgres's limit on values in one query, Prisma P2035).
  const batches = chunks(refs, BOARD_BATCH);
  const [demo, refunds] = await Promise.all([
    inBatches(batches, (ids) => db.siteOpening.findMany({ where: { id: { in: ids }, demo: true }, select: { id: true } })),
    inBatches(batches, (ids) => db.siteLedger.findMany({ where: { kind: "REFUND", ref: { in: ids } }, select: { customerId: true, delta: true } })),
  ]);
  const demoIds = new Set(demo.map((d) => d.id));
  const totals = new Map<string, number>();
  for (const d of debits) if (!demoIds.has(d.ref!)) totals.set(d.customerId, (totals.get(d.customerId) ?? 0) - d.delta);
  for (const r of refunds) if (totals.has(r.customerId)) totals.set(r.customerId, totals.get(r.customerId)! - r.delta);
  // Official Rules D2: 1,000 points per accepted Mail-In postcard logged this week.
  for (const [customerId, points] of await mailInPoints(db, start)) totals.set(customerId, (totals.get(customerId) ?? 0) + points);
  // Official Rules A3: staff accounts never rank (Trevor, Dec 4 2026), so they can't take a prize place.
  const scored = [...totals.keys()];
  const staff = new Set(
    scored.length
      ? (await inBatches(chunks(scored, BOARD_BATCH), (ids) => db.siteCustomer.findMany({ where: { id: { in: ids } }, select: { id: true, email: true } })))
          .filter((c) => promoIneligibleEmail(c.email))
          .map((c) => c.id)
      : [],
  );
  const ranked = [...totals]
    .map(([customerId, score]) => ({ customerId, score }))
    .filter((r) => r.score > 0 && !staff.has(r.customerId))
    .sort((a, b) => b.score - a.score || a.customerId.localeCompare(b.customerId));
  const top = ranked.slice(0, 25);
  const profiles = top.length
    ? await db.cardbitProfile.findMany({
        where: { shop: SITE_SHOP, customerId: { in: top.map((r) => r.customerId) } },
        select: { customerId: true, iconId: true, iconColor: true, iconIdle: true, ringId: true },
      })
    : [];
  // Pack Pass: frame for members, and an emote whose plan ended shows as the regular character right away.
  const tiers = await activeTiers(db, top.map((r) => r.customerId), at);
  const links = await profileLinks(db, top.map((r) => r.customerId)).catch(() => new Map<string, string>());
  const names = await displayNames(db, top.map((r) => r.customerId));
  const hats = await hatHolders(db, top.map((r) => r.customerId));
  return {
    start: start.toISOString(),
    end: end.toISOString(),
    prizes: WEEKLY_PRIZES,
    top: top.map((r, i) => {
      const p = profiles.find((x) => x.customerId === r.customerId);
      const tier = tiers.get(r.customerId)?.id ?? null;
      return { customerId: r.customerId, rank: i + 1, name: names.get(r.customerId) ?? alias(r.customerId), iconId: hatIcon(hats, r.customerId, withIdle(shownIcon(p?.iconId, tier), p?.iconIdle)), tier, ring: shownRing(p?.ringId, tier), color: p?.iconColor ?? defaultColor(r.customerId), score: r.score, profile: links.get(r.customerId) ?? null, ...scarfField(hats, r.customerId) };
    }),
    ranked,
  };
}
