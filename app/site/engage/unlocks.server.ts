// Reward unlock notifications (Trevor, Dec 4 2026): "notification animations at the end of a pack rip or whenever a
// mission, badge, pokedex mission, or something along those lines is completed".
// GET /api/missions?unlocks=1 -> what the browser compares with what it showed last (public/site/js/cardbit-site-unlocks.js):
// finished-but-unclaimed missions (badge art, rewards), the collector's level, and the newest Pokédex entries.
// Read-only: nothing here awards or claims anything; the toast's Claim button uses the normal POST /api/missions claim.
import { createHash } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { ICONS, RANKS, SPINNER_TIERS, STREAK_SAVER, levelForXp, rankFor } from "../../lib/cardbit-levels";
import { EMOTES } from "../play/emotes";
import { SITE_SHOP, siteLevelsOn } from "../rewards/rewards.server";
import { missionsView } from "./missions.server";

/** What each level unlocks, for the Level Up toast. Only levels that unlock something are listed. */
export function levelUnlocks(): Record<number, string[]> {
  const out: Record<number, string[]> = {};
  const add = (lv: number, s: string) => { if (lv > 1) (out[lv] ||= []).push(s); };
  for (const t of SPINNER_TIERS) add(t.minLevel, `${t.name} (Daily Spin)`);
  for (const r of RANKS) add(r.minLevel, `${r.name} Rank`);
  for (const i of ICONS) if (!i.subscription) add(i.minLevel, `${i.name} Icon`);
  for (const e of EMOTES) if (e.source.kind === "level") add(e.source.level, `${e.name} Emote`);
  add(STREAK_SAVER.level, "Streak Saver");
  return out;
}

export async function unlocksView(db: PrismaClient, customerId: string) {
  const [view, profile] = await Promise.all([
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
  const level = siteLevelsOn() ? levelForXp(profile?.xp ?? 0) : null;
  const recent = [...view.dex.entries].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 12)
    .map((e) => ({ dex: e.dex, name: e.name, at: e.at, image: e.image }));
  return {
    // Opaque per-collector key so two accounts on one browser keep separate "already shown" lists.
    key: createHash("sha256").update("cbu:" + customerId).digest("hex").slice(0, 16),
    ready,
    level,
    rank: level ? rankFor(level) : null,
    levelUnlocks: level ? levelUnlocks() : {},
    dex: { count: view.dex.count, size: view.dex.size, recent },
  };
}
