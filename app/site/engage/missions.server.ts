// F1 Missions and Achievements (Trevor picked Nov 30 2026). One-time goals that pay XP, a few Sparks and a badge.
//
// - Progress is read from what already happened (paid openings, best streak, shipments, sell-backs, pulls,
//   Pokédex). Demo Openings and staff-reversed openings never count.
// - Claiming is once per mission (SiteMissionClaim primary key) and pays in the same transaction, so a double
//   click, retry or second tab pays once.
// - Rewards never touch spins, giveaway entries, the Weekly Leaderboard (ranked by Cardbits spent) or pack odds.
import type { PrismaClient } from "@prisma/client";
import { awardXp } from "../../lib/cardbit-levels.server";
import { SITE_SHOP, siteLevelsOn, siteSparksOn } from "../rewards/rewards.server";
import { addNotice } from "./notices.server";
import { COLLECTIONS, dexView, syncDex } from "./dex.server";
import { badgeArt } from "./badge-art";
import { EMOTES } from "../play/emotes";

type Metric = "packs" | "streak" | "shipped" | "sellbacks" | "legendary" | "dex" | "wants" | `collection:${string}`;
export type Mission = { id: string; title: string; detail: string; metric: Metric; goal: number; xp: number; sparks: number; badge: string; group: "Packs" | "Daily" | "Vault" | "Pokédex" | "Collections" };

// Sparks ≈ 500 per US$1 of Spark Shop card value; these stay small on purpose (badges are the main prize).
export const MISSIONS: Mission[] = [
  { id: "first-pack", group: "Packs", title: "First Rip", detail: "Open your first paid pack.", metric: "packs", goal: 1, xp: 10, sparks: 100, badge: "First Rip" },
  { id: "packs-10", group: "Packs", title: "Pack Ripper", detail: "Open 10 paid packs.", metric: "packs", goal: 10, xp: 50, sparks: 250, badge: "Pack Ripper" },
  { id: "packs-50", group: "Packs", title: "Pack Veteran", detail: "Open 50 paid packs.", metric: "packs", goal: 50, xp: 150, sparks: 750, badge: "Pack Veteran" },
  { id: "legendary-1", group: "Packs", title: "Legend Hunter", detail: "Pull a Legendary tier card.", metric: "legendary", goal: 1, xp: 50, sparks: 250, badge: "Legend Hunter" },
  { id: "legendary-5", group: "Packs", title: "Legend Collector", detail: "Pull 5 Legendary tier cards.", metric: "legendary", goal: 5, xp: 150, sparks: 750, badge: "Legend Collector" },
  { id: "streak-7", group: "Daily", title: "On a Roll", detail: "Reach a 7-day Daily Rewards streak.", metric: "streak", goal: 7, xp: 50, sparks: 250, badge: "On a Roll" },
  { id: "streak-30", group: "Daily", title: "Dedicated", detail: "Reach a 30-day Daily Rewards streak.", metric: "streak", goal: 30, xp: 150, sparks: 750, badge: "Dedicated" },
  { id: "first-ship", group: "Vault", title: "Mail Day", detail: "Get your first shipment of cards sent to you.", metric: "shipped", goal: 1, xp: 25, sparks: 100, badge: "Mail Day" },
  { id: "sellback-10", group: "Vault", title: "Trader", detail: "Sell back 10 cards for Cardbits.", metric: "sellbacks", goal: 10, xp: 50, sparks: 250, badge: "Trader" },
  { id: "want-1", group: "Vault", title: "Wishful", detail: "Save a card to your Want List.", metric: "wants", goal: 1, xp: 10, sparks: 50, badge: "Wishful" },
  { id: "dex-25", group: "Pokédex", title: "Researcher", detail: "Register 25 Pokémon in your Pokédex.", metric: "dex", goal: 25, xp: 50, sparks: 250, badge: "Researcher" },
  { id: "dex-100", group: "Pokédex", title: "Field Expert", detail: "Register 100 Pokémon in your Pokédex.", metric: "dex", goal: 100, xp: 150, sparks: 750, badge: "Field Expert" },
  { id: "dex-250", group: "Pokédex", title: "Professor", detail: "Register 250 Pokémon in your Pokédex.", metric: "dex", goal: 250, xp: 300, sparks: 1500, badge: "Professor" },
  ...COLLECTIONS.map((c): Mission => ({
    id: "collection-" + c.id, group: "Collections", title: c.title, detail: `Collect every Pokémon in ${c.title}: any card of each counts.`,
    metric: `collection:${c.id}`, goal: c.dex.length, xp: 75, sparks: 300, badge: c.badge,
  })),
];

const SHIPPED = ["IN_TRANSIT", "DELIVERED", "LABEL_PURCHASED"];

async function metrics(db: PrismaClient, customerId: string) {
  await syncDex(db, customerId);
  const openings = await db.siteOpening.findMany({ where: { customerId, demo: false, reversedAt: null, priceBits: { gt: 0 } }, select: { id: true } });
  const ids = openings.map((o) => o.id);
  const [profile, shipped, sellbacks, legendary, wants, dex] = await Promise.all([
    db.cardbitProfile.findUnique({ where: { shop_customerId: { shop: SITE_SHOP, customerId } }, select: { bestStreak: true, streak: true } }),
    db.siteShipment.count({ where: { customerId, status: { in: SHIPPED } } }),
    db.siteLedger.count({ where: { customerId, kind: "BUYBACK", delta: { gt: 0 } } }),
    ids.length ? db.siteCopy.count({ where: { openingId: { in: ids }, pulledTier: "Legendary" } }) : 0,
    db.siteWant.count({ where: { customerId } }),
    dexView(db, customerId),
  ]);
  const value = (m: Metric): number => {
    if (m === "packs") return ids.length;
    if (m === "streak") return Math.max(profile?.bestStreak ?? 0, profile?.streak ?? 0);
    if (m === "shipped") return shipped;
    if (m === "sellbacks") return sellbacks;
    if (m === "legendary") return legendary;
    if (m === "wants") return wants;
    if (m === "dex") return dex.count;
    const c = dex.collections.find((x) => "collection:" + x.id === m);
    return c ? c.have : 0;
  };
  return { value, dex };
}

export async function missionsView(db: PrismaClient, customerId: string) {
  const [{ value, dex }, claims] = await Promise.all([metrics(db, customerId), db.siteMissionClaim.findMany({ where: { customerId } })]);
  const claimed = new Map(claims.map((c) => [c.missionId, c]));
  const missions = MISSIONS.map((m) => {
    const progress = Math.min(value(m.metric), m.goal);
    const c = claimed.get(m.id);
    return {
      id: m.id, group: m.group, title: m.title, detail: m.detail, goal: m.goal, progress,
      xp: siteLevelsOn() ? m.xp : 0, sparks: siteSparksOn() ? m.sparks : 0, badge: m.badge, art: badgeArt(m.id),
      emote: EMOTES.find((e) => e.source.kind === "mission" && e.source.mission === m.id)?.name ?? null, // Dec 1 2026: emote unlocks
      state: c ? "claimed" : progress >= m.goal ? "ready" : "open",
      claimedAt: c ? c.claimedAt.toISOString() : null,
    };
  });
  return {
    missions,
    ready: missions.filter((m) => m.state === "ready").length,
    badges: missions.filter((m) => m.state === "claimed").map((m) => ({ id: m.id, badge: m.badge, art: m.art, at: m.claimedAt })),
    dex,
  };
}

export class MissionError extends Error {
  constructor(public code: string, message: string, public status = 409) { super(message); }
}

/** Claim a finished mission once. Pays XP and Sparks in one transaction; a repeat claim returns the first result. */
export async function claimMission(db: PrismaClient, customerId: string, missionId: string) {
  const m = MISSIONS.find((x) => x.id === missionId);
  if (!m) throw new MissionError("unknown", "That mission doesn't exist.", 404);
  const done = await db.siteMissionClaim.findUnique({ where: { customerId_missionId: { customerId, missionId } } });
  if (done) return { already: true, xp: done.xp, sparks: done.sparks, badge: m.badge };
  const { value } = await metrics(db, customerId);
  if (value(m.metric) < m.goal) throw new MissionError("not_done", "Finish this mission first.");
  const xp = siteLevelsOn() ? m.xp : 0;
  const sparks = siteSparksOn() ? m.sparks : 0;
  try {
    await db.$transaction(async (tx) => {
      await tx.siteMissionClaim.create({ data: { customerId, missionId, xp, sparks } });
      if (xp) await awardXp(tx, { shop: SITE_SHOP, customerId, eventKey: `mission:${customerId}:${missionId}`, kind: "mission", xp, source: missionId });
      if (sparks) {
        await tx.$executeRaw`INSERT INTO "CardbitSparkWallet" (shop, "customerId") VALUES (${SITE_SHOP}, ${customerId}) ON CONFLICT (shop, "customerId") DO NOTHING`;
        await tx.$queryRaw`SELECT "customerId" FROM "CardbitSparkWallet" WHERE shop=${SITE_SHOP} AND "customerId"=${customerId} FOR UPDATE`;
        await tx.cardbitSparkTxn.create({ data: { shop: SITE_SHOP, customerId, eventKey: `spark:mission:${customerId}:${missionId}`, kind: "mission", delta: sparks, source: missionId, note: m.title } });
        await tx.cardbitSparkWallet.update({ where: { shop_customerId: { shop: SITE_SHOP, customerId } }, data: { balance: { increment: sparks } } });
      }
      await addNotice(tx, customerId, { kind: "mission", title: `Badge Earned: ${m.badge}`, body: [xp && `+${xp} XP`, sparks && `+${sparks.toLocaleString("en-US")} Sparks`].filter(Boolean).join(" · ") || null, href: "/rewards#missions", dedupeKey: `mission:${missionId}` });
    });
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") {
      const first = await db.siteMissionClaim.findUniqueOrThrow({ where: { customerId_missionId: { customerId, missionId } } });
      return { already: true, xp: first.xp, sparks: first.sparks, badge: m.badge };
    }
    throw err;
  }
  return { already: false, xp, sparks, badge: m.badge };
}

/** Badges a customer has earned (for the public collector profile). */
export async function badgesOf(db: PrismaClient, customerId: string) {
  const claims = await db.siteMissionClaim.findMany({ where: { customerId }, orderBy: { claimedAt: "asc" } });
  return claims.flatMap((c) => {
    const m = MISSIONS.find((x) => x.id === c.missionId);
    return m ? [{ id: m.id, badge: m.badge, group: m.group, art: badgeArt(m.id), at: c.claimedAt.toISOString() }] : [];
  });
}

/** Every badge in display order, for the collector profile's Badge Case (earned ones are filled in from badgesOf). */
export const BADGE_CASE = MISSIONS.map((m) => ({ id: m.id, badge: m.badge, group: m.group, art: badgeArt(m.id) }));
