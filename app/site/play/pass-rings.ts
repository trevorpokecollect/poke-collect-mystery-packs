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
// Looks only: never touches odds, prices, Cardbits, XP, Sparks, spins or the Leaderboard.
import { PLAN } from "./plan-brand";
import { PASS_FRAME_SM_URLS, PASS_FRAME_URLS, isPassTier, type PassTierId } from "./pass-icons";

export type RingId = string;
type Ring = { id: string; name: string; animated: boolean; tier: PassTierId | null };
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
];
const BY_ID = new Map(RINGS.map((r) => [r.id, r]));
const RANK: Record<PassTierId, number> = { plus: 1, pro: 2, ultimate: 3 };
const TIER_NAME: Record<PassTierId, string> = { plus: "Plus", pro: "Pro", ultimate: "Ultimate" };

export const ringUrl = (id: string, small = false) => `/site/img/pass/rings/${id}${small ? "-sm" : ""}.svg`;
export const RING_URLS: Record<string, string> = Object.fromEntries(RINGS.map((r) => [r.id, ringUrl(r.id)]));
export const RING_SM_URLS: Record<string, string> = Object.fromEntries(RINGS.map((r) => [r.id, ringUrl(r.id, true)]));
export const RING_NAMES: Record<string, string> = Object.fromEntries(RINGS.map((r) => [r.id, r.name + " Ring"]));

/** Anything a collector may save: a ring id, a plan frame id, or "none". null means the default. */
export const isRingChoice = (v: unknown): v is string => v === "none" || isPassTier(v) || (typeof v === "string" && BY_ID.has(v));

/** Why this choice isn't allowed on this plan right now, or null when it is. */
export function ringLock(id: unknown, tier: string | null | undefined): { code: "unknown" | PassTierId; text: string } | null {
  if (!isRingChoice(id)) return { code: "unknown", text: "Pick a Ring." };
  if (id === "none") return null;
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
export function shownRing(saved: string | null | undefined, tier: string | null | undefined): string | null {
  if (!saved || !isRingChoice(saved)) return null;
  return ringLock(saved, tier) ? null : saved;
}

/** Ring picker data for the Rewards page Customize → Ring tab. */
export function ringPicker(saved: string | null | undefined, tier: string | null | undefined) {
  const t = isPassTier(tier) ? tier : null;
  return {
    saved: saved && isRingChoice(saved) ? saved : null,
    shown: shownRing(saved, tier),
    tier: t,
    rings: RINGS.map((r) => {
      const lock = ringLock(r.id, tier);
      return { id: r.id, name: r.name, animated: r.animated, tier: r.tier, url: ringUrl(r.id), unlocked: !lock, how: lock?.text ?? null };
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
