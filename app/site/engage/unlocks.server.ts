// Reward unlock notifications (Trevor, Dec 4 2026): "notification animations at the end of a pack rip or whenever a
// mission, badge, pokedex mission, or something along those lines is completed".
// GET /api/missions?unlocks=1 -> what the browser compares with what it showed last (public/site/js/cardbit-site-unlocks.js):
// finished-but-unclaimed missions (badge art, rewards), the collector's level, and the newest Pokédex entries.
// Read-only: nothing here awards or claims anything; the toast's Claim button uses the normal POST /api/missions claim.
import { createHash } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { ICONS, RANKS, OLD_MAX_LEVEL, SPINNER_TIERS, STREAK_SAVER, levelCap, levelForXp, rankFor, starsForXp } from "../../lib/cardbit-levels";
import { EMOTES } from "../play/emotes";
import { SITE_SHOP, siteLevelsOn } from "../rewards/rewards.server";
import { RINGS } from "../play/pass-rings";
import { levelCapFor } from "../rewards/level-cap.server";
import { levelBits } from "../rewards/level-rewards.server";
import { missionsView } from "./missions.server";

/** What each level unlocks, for the Level Up toast. Only levels that unlock something are listed. */
export function levelUnlocks(cap = levelCap()): Record<number, string[]> {
  const out: Record<number, string[]> = {};
  const add = (lv: number, s: string) => { if (lv > 1 && lv <= cap) (out[lv] ||= []).push(s); };
  for (const t of SPINNER_TIERS) add(t.minLevel, `${t.name} (Daily Spin)`);
  for (const r of RANKS) add(r.minLevel, `${r.name} Rank`);
  for (const i of ICONS) if (!i.subscription) add(i.minLevel, `${i.name} Icon`);
  for (const e of EMOTES) if (e.source.kind === "level") add(e.source.level, `${e.name} Emote`);
  add(STREAK_SAVER.level, "Streak Saver");
  // Levels 51 to 100 (Dec 30 2026): Bonus Cardbits first, since the toast shows the first few unlocks.
  for (let lv = OLD_MAX_LEVEL + 1; lv <= cap; lv++) (out[lv] ||= []).unshift(`${levelBits(lv).toLocaleString("en-US")} Bonus Cardbits`);
  for (const r of RINGS) if (r.level) add(r.level, `${r.name} Ring`);
  return out;
}

/** Packs bought in the last 15 minutes, for the toasts to wait on (Dec 24 2026). A pull is saved when its pack is bought, before
 *  the customer has seen it, so a check in between would announce the card first. Read this AFTER unlocksView: anything that
 *  view already knows is then in this list. Only ids and how long to hold; never which card. */
export const UNOPENED_HOLD_MS = 15 * 60_000;
export async function recentlyBought(db: PrismaClient, customerId: string, now = Date.now()) {
  const rows = await db.siteOpening.findMany({
    where: { customerId, revealedAt: { gte: new Date(now - UNOPENED_HOLD_MS) }, sealed: false, demo: false, reversedAt: null },
    orderBy: { revealedAt: "desc" }, take: 60, select: { id: true, revealedAt: true },
  });
  return rows.map((o) => ({ id: o.id, holdMs: Math.min(UNOPENED_HOLD_MS, Math.max(1000, o.revealedAt!.getTime() + UNOPENED_HOLD_MS - now)) }));
}

export async function unlocksView(db: PrismaClient, customerId: string) {
  const [cap, view, profile] = await Promise.all([
    levelCapFor(db, customerId),
    missionsView(db, customerId),
    db.cardbitProfile.findUnique({ where: { shop_customerId: { shop: SITE_SHOP, customerId } }, select: { xp: true } }),
  ]);
  const p = view.period;
  const ready = [
    ...view.missions.filter((m) => m.state === "ready").map((m) => ({
      key: m.id, id: m.id, kind: m.cat === "Achievements" ? "achievement" : "mission", title: m.title, badge: m.badge, art: m.art,
      xp: m.xp, sparks: m.sparks, emote: m.emote, click: !!m.href,
    })),
    ...p.missions.filter((m) => m.state === "ready").map((m) => ({
      key: `${m.id}:${m.period === "weekly" ? p.week : p.day}`, id: m.id, kind: m.period, title: m.title, badge: null, art: null,
      xp: m.xp, sparks: m.sparks, emote: null, click: false,
    })),
  ].filter((m) => !m.click); // click-only Follow missions finish on the tap itself, so they never need a toast
  const level = siteLevelsOn() ? levelForXp(profile?.xp ?? 0, cap) : null;
  const recent = [...view.dex.entries].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 12)
    .map((e) => ({ dex: e.dex, name: e.name, at: e.at, image: e.image }));
  return {
    // Opaque per-collector key so two accounts on one browser keep separate "already shown" lists.
    key: createHash("sha256").update("cbu:" + customerId).digest("hex").slice(0, 16),
    ready,
    level,
    stars: level ? starsForXp(profile?.xp ?? 0, cap) : 0,
    rank: level ? rankFor(level) : null,
    levelUnlocks: level ? levelUnlocks(cap) : {},
    dex: { count: view.dex.count, size: view.dex.size, recent },
  };
}
