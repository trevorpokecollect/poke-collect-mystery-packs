// Icon Rings (Trevor, Dec 5 2026: "customizable icon rings like the subscriptions. Free ones and then animated ones
// for subscribers"). A ring sits around a collector's icon everywhere the Pack Pass frame does (chat, online list,
// friends, Live Pulls, leaderboard, header, Rewards, collector profile). Art: scripts/site/emotes/make-rings.mjs.
//
// - Free rings: still, for everyone.
// - Pack Pass rings: animated. Plus gets 3, Pro adds 3, Ultimate adds 2 (each plan adds something, like emotes).
// - Member frames (the Plus / Pro / Ultimate frames with the name plate) stay a choice for that plan's members.
// - "none": no ring at all. Trevor (Dec 5 2026): never force a cosmetic on anyone.
// - No pick (null): the default, which is the plan's frame for members (and whatever the season shows otherwise).
// The pick is kept when a plan ends; while it isn't allowed the default shows, and it comes back on renewal.
// - Level rings (Dec 30 2026): Levels 60, 70, 80, 90 and 100 each unlock one. Shown once those levels are open.
// Looks only: never touches odds, prices, Cardbits, XP, Sparks, spins or the Leaderboard.
import { levelCap } from "../../lib/cardbit-levels";
import { PLAN } from "./plan-brand";
import { PASS_FRAME_SM_URLS, PASS_FRAME_URLS, isPassTier, type PassTierId } from "./pass-icons";

export type RingId = string;
type Ring = { id: string; name: string; animated: boolean; tier: PassTierId | null; collector?: string; won?: string; level?: number };
export const RINGS: Ring[] = [
  { id: "cobalt", name: "Cobalt", animated: false, tier: null },
  { id: "apricot", name: "Apricot", animated: false, tier: null },
  { id: "latch", name: "Latch Cyan", animated: false, tier: null },
  { id: "mint", name: "Mint", animated: false, tier: null },
  { id: "rose", name: "Rose", animated: false, tier: null },
  { id: "violet", name: "Violet", animated: false, tier: null },
  { id: "duo", name: "Duo", animated: false, tier: null },
  { id: "pixel", name: "Pixel", animated: false, tier: null },
  { id: "pulse", name: "Pulse", animated: true, tier: "plus" },
  { id: "orbit", name: "Orbit", animated: true, tier: "plus" },
  { id: "aurora", name: "Aurora", animated: true, tier: "plus" },
  { id: "prism", name: "Prism", animated: true, tier: "pro" },
  { id: "circuit", name: "Circuit", animated: true, tier: "pro" },
  { id: "ember", name: "Ember", animated: true, tier: "pro" },
  { id: "nova", name: "Nova", animated: true, tier: "ultimate" },
  { id: "galaxy", name: "Galaxy", animated: true, tier: "ultimate" },
  // Collector Rings (Dec 6 2026): claimed from Collector Milestones (app/site/promos/milestones.server.ts) at $25, $100,
  // $250, $500 and $1,000 of lifetime paid. Kept for good once claimed, with or without a plan.
  { id: "collector-bronze", name: "Bronze Collector", animated: false, tier: null, collector: "$25" },
  { id: "collector-silver", name: "Silver Collector", animated: false, tier: null, collector: "$100" },
  { id: "collector-gold", name: "Gold Collector", animated: true, tier: null, collector: "$250" },
  { id: "collector-cobalt", name: "Cobalt Collector", animated: true, tier: null, collector: "$500" },
  { id: "collector-prism", name: "Prism Collector", animated: true, tier: null, collector: "$1,000" },
  // Won rings (Dec 6 2026): worn for one week after winning. Leaderboard: #1, #2-3, #4-10 of last week's Weekly
  // Leaderboard (app/site/engage/leaderboard-rings.server.ts). Pull of the Week: the winning hit's owner. Saved as
  // "<id>@<ISO end>", so the ring stops showing everywhere on its own when the week ends.
  { id: "lb-champion", name: "Champion", animated: true, tier: null, won: "Finish #1 on the Weekly Leaderboard to Wear It Next Week." },
  { id: "lb-podium", name: "Podium", animated: true, tier: null, won: "Finish #2 or #3 on the Weekly Leaderboard to Wear It Next Week." },
  { id: "lb-top10", name: "Top 10", animated: false, tier: null, won: "Finish in the Weekly Leaderboard's Top 10 to Wear It Next Week." },
  { id: "potw", name: "Pull of the Week", animated: true, tier: null, won: "Win Pull of the Week to Wear It for a Week." },
  // Level Rings (Trevor, Dec 30 2026): Levels 51 to 100.
  { id: "level-titan", name: "Titan", animated: true, tier: null, level: 60 },
  { id: "level-celestial", name: "Celestial", animated: true, tier: null, level: 70 },
  { id: "level-immortal", name: "Immortal", animated: true, tier: null, level: 80 },
  { id: "level-eternal", name: "Eternal", animated: true, tier: null, level: 90 },
  { id: "level-infinite", name: "Infinite", animated: true, tier: null, level: 100 },
];
/** Level Rings this level has unlocked. */
export const levelRings = (level: number) => RINGS.filter((r) => r.level && level >= r.level).map((r) => r.id);
const BY_ID = new Map(RINGS.map((r) => [r.id, r]));
const RANK: Record<PassTierId, number> = { plus: 1, pro: 2, ultimate: 3 };
const TIER_NAME: Record<PassTierId, string> = { plus: "Plus", pro: "Pro", ultimate: "Ultimate" };

export const ringUrl = (id: string, small = false) => `/site/img/pass/rings/${id}${small ? "-sm" : ""}.svg`;
export const RING_URLS: Record<string, string> = Object.fromEntries(RINGS.map((r) => [r.id, ringUrl(r.id)]));
export const RING_SM_URLS: Record<string, string> = Object.fromEntries(RINGS.map((r) => [r.id, ringUrl(r.id, true)]));
export const RING_NAMES: Record<string, string> = Object.fromEntries(RINGS.map((r) => [r.id, r.name + " Ring"]));

/** A won ring's saved value: "<id>@<ISO end>". */
const WON_SAVED = /^([a-z0-9-]+)@(\d{4}-\d{2}-\d{2}T[0-9:.]+Z)$/;
export const wonRingValue = (id: string, until: Date) => `${id}@${until.toISOString()}`;
/** The ring id of a saved value, and when a won ring ends (null for rings that never end). */
export function savedRing(v: string): { id: string; until: Date | null } {
  const m = WON_SAVED.exec(v);
  return m ? { id: m[1], until: new Date(m[2]) } : { id: v, until: null };
}
const isWon = (id: string) => Boolean(BY_ID.get(id)?.won);

/** Anything a collector may save: a ring id, a plan frame id, or "none". null means the default. */
export const isRingChoice = (v: unknown): v is string => {
  if (v === "none" || isPassTier(v)) return true;
  if (typeof v !== "string") return false;
  const { id, until } = savedRing(v);
  return BY_ID.has(id) && (until === null || isWon(id));
};

/**
 * Why this choice isn't allowed on this plan right now, or null when it is. `owned` = the Collector Rings this
 * collector has claimed; left out (showing someone's saved ring), a Collector Ring counts as allowed, since it could
 * only be saved after it was claimed and it is kept for good.
 */
export function ringLock(raw: unknown, tier: string | null | undefined, owned?: ReadonlySet<string>, now = new Date()): { code: "unknown" | "collector" | "won" | "level" | PassTierId; text: string } | null {
  if (!isRingChoice(raw)) return { code: "unknown", text: "Pick a Ring." };
  if (raw === "none") return null;
  const { id, until } = savedRing(raw);
  const c = BY_ID.get(id);
  // Won rings: picking one needs a current win (owned); showing a saved one needs its week to still be running.
  if (c?.won) return (owned ? owned.has(id) : until !== null && until > now) ? null : { code: "won", text: c.won };
  if (c?.collector) return !owned || owned.has(id) ? null : { code: "collector", text: `Unlocks at the ${c.collector} Collector Milestone.` };
  if (c?.level) return !owned || owned.has(id) ? null : { code: "level", text: `Unlocks at Level ${c.level}.` };
  const have = isPassTier(tier) ? RANK[tier] : 0;
  if (isPassTier(id)) return tier === id ? null : { code: id, text: `The ${TIER_NAME[id]} Frame Is for ${PLAN.name} ${TIER_NAME[id]} Members.` };
  const r = BY_ID.get(id)!;
  if (!r.tier || have >= RANK[r.tier]) return null;
  return { code: r.tier, text: `${r.name} Is for ${PLAN.name} ${TIER_NAME[r.tier]}${r.tier === "ultimate" ? "" : " and Up"}.` };
}

/**
 * The ring key to show for someone right now, or null for the default (callers then show the plan frame the way
 * they always have). A saved pick that the plan no longer covers falls back to the default without being erased.
 */
export function shownRing(saved: string | null | undefined, tier: string | null | undefined, now = new Date()): string | null {
  if (!saved || !isRingChoice(saved)) return null;
  return ringLock(saved, tier, undefined, now) ? null : savedRing(saved).id;
}

/** Ring picker data for the Rewards page Customize → Ring tab. */
export function ringPicker(saved: string | null | undefined, tier: string | null | undefined, owned: ReadonlySet<string> = new Set(), cap = levelCap()) {
  const t = isPassTier(tier) ? tier : null;
  return {
    saved: saved && isRingChoice(saved) && !(savedRing(saved).until && savedRing(saved).until! <= new Date()) ? savedRing(saved).id : null,
    shown: shownRing(saved, tier),
    tier: t,
    rings: RINGS.filter((r) => !r.level || r.level <= cap).map((r) => {
      const lock = ringLock(r.id, tier, owned);
      return { id: r.id, name: r.name, animated: r.animated, tier: r.tier, collector: r.collector ?? null, won: r.won ? true : null, level: r.level ?? null, url: ringUrl(r.id), unlocked: !lock, how: lock?.text ?? null };
    }),
    frames: (["plus", "pro", "ultimate"] as const).map((id) => ({
      id,
      name: `${TIER_NAME[id]} Frame`,
      url: PASS_FRAME_URLS[id],
      urlSm: PASS_FRAME_SM_URLS[id],
      unlocked: t === id,
      how: t === id ? null : `For ${PLAN.name} ${TIER_NAME[id]} Members.`,
    })),
  };
}
