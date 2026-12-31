/**
 * Cardbit levels, XP and Latch & the BitBots icons. Pure rules shared by the server and tests.
 * XP never has cash value and can't be traded in. Levels 51 and up come with one-time Bonus Cardbits
 * (Trevor, Dec 30 2026; app/site/rewards/level-rewards.server.ts).
 */

/**
 * XP earned per action. 1 XP per US$1 of Cardbits spent on a paid pack (100 Cardbits = $1), no flat
 * amount per pack. Halved Nov 30 2026 (Trevor) once instant Sell Back made it easy to re-spend the same
 * Cardbits; sell-backs still count as spend, since they are how Cardbit earns. Check-ins stay small.
 */
export const XP_RULES = {
  perCardbitsSpent: 1 / 100,
  perPackOpened: 0,
  dailyCheckIn: 5,
} as const;

/**
 * Levels 51 to 100 (Trevor, Dec 30 2026: "people have already maxed out to level 50 ... more levels and rewards").
 * SITE_LEVELS_100: "on" = everyone, "staff" = staff accounts only (everyone else still stops at 50), anything else = off.
 * Every function below takes the level cap; left out, it is what customers see right now. Pages that know who is looking
 * ask app/site/rewards/level-cap.server.ts, so staff can preview the new levels.
 */
export const MAX_LEVEL = 100;
export const OLD_MAX_LEVEL = 50;
export const levels100Mode = (env: Record<string, string | undefined> = process.env): "on" | "staff" | "off" => {
  const v = (env.SITE_LEVELS_100 ?? "").trim().toLowerCase();
  return v === "on" || v === "staff" ? v : "off";
};
export const levelCap = (env: Record<string, string | undefined> = process.env) => (levels100Mode(env) === "on" ? MAX_LEVEL : OLD_MAX_LEVEL);

/**
 * Total XP needed to reach a level (Trevor, Dec 6 2026: "scale back all of the levels", card "About 5x lighter").
 * Sell Back returns 90%, so each real dollar buys several dollars of pack openings: the old curve (Level 20 at 20,596 XP,
 * Level 50 at 193,396) needed thousands of real dollars past Level 10. This table keeps the same shape about 5x lighter:
 * Level 5 is 80 (Ember Spin), Level 10 is 420 (Frost Spin), Level 20 is 2,540, Level 30 is 8,480, Level 40 is 20,400 and
 * Level 50 is 42,400. Every level needs less XP than before (nobody drops a level) and each step is at least as big as
 * the one before it.
 */
const XP_TO_50 = [0, 10, 25, 50, 80, 120, 180, 250, 330, 420, 540, 670, 830, 1010, 1200, 1420, 1670, 1930, 2220, 2540, 2940, 3370, 3850, 4370, 4930, 5540, 6200, 6910, 7670, 8480, 9370, 10330, 11340, 12420, 13570, 14790, 16080, 17440, 18880, 20400, 22120, 23940, 25860, 27880, 30020, 32260, 34610, 37090, 39680, 42400] as const;
/** Level 51 is 3,000 XP past Level 50 and each step after that is 250 XP bigger: 60 is 83,650, 75 is 192,400, 100 is 498,650. */
export const LEVEL_XP: readonly number[] = (() => {
  const out: number[] = [...XP_TO_50];
  for (let step = 3_000; out.length < MAX_LEVEL; step += 250) out.push(out[out.length - 1] + step);
  return out;
})();
/** After Level 100: a star for every further 25,000 XP, with no end. */
export const STAR_XP = 25_000;
export const starsForXp = (xp: number, cap = levelCap()) => (cap < MAX_LEVEL ? 0 : Math.max(0, Math.floor((xp - LEVEL_XP[MAX_LEVEL - 1]) / STAR_XP)));
export function xpForLevel(level: number) {
  const l = Math.min(Math.max(Math.floor(level), 1), MAX_LEVEL);
  return LEVEL_XP[l - 1];
}

export function levelForXp(xp: number, cap = levelCap()) {
  let level = 1;
  while (level < cap && xp >= xpForLevel(level + 1)) level++;
  return level;
}

export function levelProgress(xp: number, cap = levelCap()) {
  const safe = Math.max(0, Math.floor(xp));
  const level = levelForXp(safe, cap);
  const stars = starsForXp(safe, cap);
  const floor = xpForLevel(level) + stars * STAR_XP;
  const next = level < cap ? xpForLevel(level + 1) : cap >= MAX_LEVEL ? floor + STAR_XP : null;
  return {
    xp: safe,
    level,
    /** Stars earned past Level 100, and what the XP bar is filling toward ("Level 51", "Star 1"). */
    stars,
    nextLabel: next === null ? null : level < cap ? `Level ${level + 1}` : `Star ${stars + 1}`,
    levelXp: safe - floor,
    nextLevelXp: next === null ? null : next - floor,
    toNext: next === null ? 0 : next - safe,
    /** The next level that unlocks something, and what (Next Unlock bar, Dec 6 2026). Null at the top. */
    unlock: withXpAway(nextUnlock(level, cap), safe),
  };
}
const withXpAway = (u: ReturnType<typeof nextUnlock>, xp: number) => (u ? { ...u, xpAway: Math.max(0, xpForLevel(u.level) - xp) } : null);

/** XP for one paid pack opening, from the Cardbits actually spent. */
export function packXp(cardbitsSpent: number, packs = 1) {
  if (!Number.isSafeInteger(cardbitsSpent) || cardbitsSpent < 0) return 0;
  return Math.round(cardbitsSpent * XP_RULES.perCardbitsSpent) + XP_RULES.perPackOpened * packs;
}

export type SpinnerTier = { id: string; name: string; minLevel: number };
/** Daily Spinner tiers by level. Prize tables live in the Daily Spin pool, not here. */
/** Every unlocked tier spins once per Cardbit day, so leveling up adds more free spins. */
export const SPINNER_TIERS: SpinnerTier[] = [
  { id: "basic", name: "Sprout Spin", minLevel: 1 },
  { id: "bronze", name: "Ember Spin", minLevel: 5 },
  { id: "silver", name: "Frost Spin", minLevel: 10 },
  { id: "gold", name: "Gold Rush Spin", minLevel: 20 },
  { id: "cobalt", name: "Dragon Spin", minLevel: 30 },
  { id: "holo", name: "Prism Spin", minLevel: 40 },
];
export const spinnerFor = (level: number) =>
  [...SPINNER_TIERS].reverse().find((t) => level >= t.minLevel)!;
export const unlockedSpinners = (level: number) => SPINNER_TIERS.filter((t) => level >= t.minLevel);

/** Collector ranks shown beside the level number. */
export const RANKS = [
  { minLevel: 1, name: "Rookie" },
  { minLevel: 5, name: "Collector" },
  { minLevel: 10, name: "Curator" },
  { minLevel: 20, name: "Archivist" },
  { minLevel: 30, name: "Vaultkeeper" },
  { minLevel: 40, name: "Legend" },
  { minLevel: 50, name: "Mythic" },
  { minLevel: 60, name: "Titan" },
  { minLevel: 70, name: "Celestial" },
  { minLevel: 80, name: "Immortal" },
  { minLevel: 90, name: "Eternal" },
  { minLevel: 100, name: "Infinite" },
] as const;
export const rankFor = (level: number) => [...RANKS].reverse().find((r) => level >= r.minLevel)!.name;

/** Pack Pass plan ids, lowest first (a higher plan gets the lower plans' BitBots too). */
export const PASS_TIER_ORDER = ["plus", "pro", "ultimate"] as const;
export type PassTier = (typeof PASS_TIER_ORDER)[number];
const passRank = (t: string | null | undefined) => PASS_TIER_ORDER.indexOf(t as PassTier);
export type Icon = {
  id: string; name: string; minLevel: number; animated?: boolean; subscription?: boolean;
  /** Unlocked for good by claiming this mission (app/site/engage/missions.server.ts). */
  mission?: string;
  /** Usable only while this Pack Pass plan (or a higher one) is active. */
  pass?: PassTier;
  /** How to unlock a mission or Pack Pass BitBot, shown in the Rewards picker (Title Case). */
  how?: string;
};
/** Latch & the BitBots. Basic static icons are open at level 1; the rest unlock by level. */
export const ICONS: Icon[] = [
  { id: "latch", name: "Latch", minLevel: 1 },
  { id: "blazebit", name: "Blazebit", minLevel: 1 },
  { id: "driplink", name: "Driplink", minLevel: 1 },
  { id: "mossbit", name: "Mossbit", minLevel: 1 },
  // Wave 2 (Dec 4 2026): a new BitBot every 5 levels up to 50.
  { id: "bouldrive", name: "Bouldrive", minLevel: 1 },
  { id: "chirpix", name: "Chirpix", minLevel: 1 },
  { id: "zappix", name: "Zappix", minLevel: 5 },
  { id: "cryobyte", name: "Cryobyte", minLevel: 5 },
  { id: "gloopix", name: "Gloopix", minLevel: 5 },
  { id: "glitchog", name: "Glitchog", minLevel: 10 },
  { id: "phantab", name: "Phantab", minLevel: 10 },
  { id: "clickbug", name: "Clickbug", minLevel: 10 },
  { id: "nimbyte", name: "Nimbyte", minLevel: 15 },
  { id: "wyrmware", name: "Wyrmware", minLevel: 15 },
  { id: "punchkard", name: "Punchkard", minLevel: 15 },
  { id: "latch-gold", name: "Latch Gold", minLevel: 20 },
  { id: "gearbit", name: "Gearbit", minLevel: 25 },
  { id: "latch-holo", name: "Latch Holo", minLevel: 30 },
  { id: "noctix", name: "Noctix", minLevel: 35 },
  { id: "mindloop", name: "Mindloop", minLevel: 40 },
  { id: "latch-shadow", name: "Latch Shadow", minLevel: 45 },
  { id: "latch-mythic", name: "Latch Mythic", minLevel: 50 },
  // Wave 4 (Trevor, Dec 30 2026): Levels 51 to 100, a new BitBot every 5 levels.
  { id: "orbitick", name: "Orbitick", minLevel: 55 },
  { id: "vaultitan", name: "Vaultitan", minLevel: 60 },
  { id: "abyssonar", name: "Abyssonar", minLevel: 65 },
  { id: "astrolynx", name: "Astrolynx", minLevel: 70 },
  { id: "meteorix", name: "Meteorix", minLevel: 75 },
  { id: "tempestor", name: "Tempestor", minLevel: 80 },
  { id: "solaraph", name: "Solaraph", minLevel: 85 },
  { id: "eclipsar", name: "Eclipsar", minLevel: 90 },
  { id: "quasarix", name: "Quasarix", minLevel: 95 },
  { id: "cosmonarch", name: "Cosmonarch", minLevel: 100 },
  // Holiday Tree (Dec 2026): exclusive, unlocked only by claiming the Full Tree mission (app/site/engage/ornaments.server.ts).
  { id: "baublebit", name: "Baublebit", minLevel: 1, mission: "winter-full-tree-2026" },
  // Round 3 (Trevor, Dec 11 2026: "another round of bitbots", 12 missions + 3 Pack Pass; harder missions per Trevor 11:27 PM CT).
  // Drawn in code (scripts/site/emotes/make-bitbots.mjs) like waves 1-2. Mission BitBots are kept for good
  // once the mission is claimed; Pack Pass BitBots only while that plan (or higher) is active.
  { id: "ripsnap", name: "Ripsnap", minLevel: 1, mission: "packs-50", how: "Open 50 Paid Packs" },
  { id: "hoardrix", name: "Hoardrix", minLevel: 1, mission: "packs-250", how: "Open 250 Paid Packs" },
  { id: "blitzrip", name: "Blitzrip", minLevel: 1, mission: "packs-1000", how: "Open 1,000 Paid Packs" },
  { id: "prismote", name: "Prismote", minLevel: 1, mission: "epic-10", how: "Pull 10 Epic Cards" },
  { id: "regalith", name: "Regalith", minLevel: 1, mission: "legendary-5", how: "Pull 5 Legendary Cards" },
  { id: "rewindle", name: "Rewindle", minLevel: 1, mission: "vintage-10", how: "Pull 10 Vintage Cards" },
  { id: "boxtrot", name: "Boxtrot", minLevel: 1, mission: "ship-5", how: "Get 5 Shipments" },
  { id: "coinjure", name: "Coinjure", minLevel: 1, mission: "sellback-250", how: "Sell Back 250 Cards" },
  { id: "chronobble", name: "Chronobble", minLevel: 1, mission: "streak-60", how: "Reach a 60-Day Streak" },
  { id: "dexplorer", name: "Dexplorer", minLevel: 1, mission: "dex-250", how: "Register 250 Pokémon" },
  { id: "haggleby", name: "Haggleby", minLevel: 1, mission: "singles-10", how: "Buy 10 Singles From Cardbit" },
  { id: "beckonaut", name: "Beckonaut", minLevel: 1, mission: "referral-5", how: "Invite 5 Friends" },
  // Gold Rush night (Trevor, Dec 16 2026): limited mission, 5 paid Gold Packs 6 PM-midnight CT. Can't be earned any other way.
  { id: "prospix", name: "Prospix", minLevel: 1, mission: "gold-rush-2026-12-16", how: "Gold Rush: Open 5 Paid Gold Packs (Dec 16, 6 PM to Midnight CT)" },
  // Crown Rush night (Trevor, Dec 18 2026): limited mission, 5 paid Crown Packs from the 5:05 PM CT launch to midnight CT.
  { id: "majestro", name: "Majestro", minLevel: 1, mission: "crown-rush-2026-12-18", how: "Crown Rush: Open 5 Paid Crown Packs (Dec 18, 5:05 PM to Midnight CT)" },
  { id: "pulsaroo", name: "Pulsaroo", minLevel: 1, pass: "plus", how: "Pack Pass Plus and Up" },
  { id: "voltara", name: "Voltara", minLevel: 1, pass: "pro", how: "Pack Pass Pro and Up" },
  { id: "supernoxx", name: "Supernoxx", minLevel: 1, pass: "ultimate", how: "Pack Pass Ultimate" },
];
/** BitBots to list anywhere: the Level 55 to 100 ones stay hidden until those levels are open to whoever is looking. */
export const visibleIcons = (cap = levelCap()) => ICONS.filter((i) => i.minLevel <= cap);
/** Still icon file per BitBot: the Latches are WebP renders, the rest are SVG. */
export const iconFile = (id: string) => `cardbit-icon-${id}${id.startsWith("latch") ? ".webp" : ".svg"}`;
/** BitBot idle animations (Dec 4 2026): every BitBot has three; "still" turns motion off. null = the default (Aura). */
export const IDLE_STYLES = [
  { id: "aura", name: "Aura" },
  { id: "play", name: "Playful" },
  { id: "hype", name: "Hyped" },
  { id: "still", name: "Still" },
] as const;
export type IdleStyle = (typeof IDLE_STYLES)[number]["id"];
export const DEFAULT_IDLE: IdleStyle = "aura";
export const isIdleStyle = (v: unknown): v is IdleStyle => IDLE_STYLES.some((s) => s.id === v);
export const idleOf = (v: string | null | undefined): IdleStyle => (isIdleStyle(v) ? v : DEFAULT_IDLE);
/** The animated file for a BitBot icon and idle style, or null (Still, initials, unknown icon). */
export const idleIconPath = (iconId: string | null | undefined, idle: string | null | undefined): string | null => {
  const s = idleOf(idle);
  if (!iconId || s === "still" || !ICONS.some((i) => i.id === iconId)) return null;
  return `/site/img/idles/${iconId}-${s}.svg`;
};
/** Icon id as shown everywhere (Trevor Dec 4 2026: "anywhere you can see the icon it should animate"):
 *  "<bitbot>~<style>" for an animated idle, the plain id for Still / initials / anything else. */
export const withIdle = (iconId: string | null | undefined, idle: string | null | undefined): string | null => {
  if (!iconId) return null;
  const s = idleOf(idle);
  return s !== "still" && ICONS.some((i) => i.id === iconId) ? `${iconId}~${s}` : iconId;
};
/** URL map for every "<bitbot>~<style>" id (merged into the client icon maps). */
export const IDLE_ICON_URLS: Record<string, string> = Object.fromEntries(
  ICONS.flatMap((i) => IDLE_STYLES.filter((s) => s.id !== "still").map((s) => [`${i.id}~${s.id}`, `/site/img/idles/${i.id}-${s.id}.svg`])),
);
/** Santa Hat (Dec 2026 holiday event; app/site/engage/santa-hat.server.ts): the BitBot wearing the hat, drawn into
 *  the art (scripts/site/emotes/make-emotes.mjs --hats -> /site/img/idles/hat/<bitbot>-<style|still>.svg).
 *  Ids: "<bitbot>^hat" (Still) and "<bitbot>~<style>^hat" (animated idle). Initials and unknown ids stay as they are. */
export const HAT_SUFFIX = "^hat";
export const withHat = (iconId: string | null | undefined, hat: boolean): string | null => {
  if (!iconId) return null;
  return hat && !iconId.endsWith(HAT_SUFFIX) && ICONS.some((i) => i.id === iconId.split("~")[0]) ? iconId + HAT_SUFFIX : iconId;
};
/** URL map for every hat id (merged into IDLE_ICON_URLS, so every client icon map has them). */
export const HAT_ICON_URLS: Record<string, string> = Object.fromEntries(
  ICONS.flatMap((i) => [
    [`${i.id}${HAT_SUFFIX}`, `/site/img/idles/hat/${i.id}-still.svg`],
    ...IDLE_STYLES.filter((s) => s.id !== "still").map((s) => [`${i.id}~${s.id}${HAT_SUFFIX}`, `/site/img/idles/hat/${i.id}-${s.id}.svg`]),
  ]),
);
Object.assign(IDLE_ICON_URLS, HAT_ICON_URLS);
/** missions = mission ids the member claimed (needed for a mission icon such as Baublebit); tier = the Pack Pass plan
 *  whose perks apply now (needed for a Pack Pass BitBot). */
export const iconUnlocked = (icon: Icon, level: number, missions?: ReadonlySet<string>, tier?: string | null) =>
  !icon.subscription && level >= icon.minLevel && (!icon.mission || Boolean(missions?.has(icon.mission))) &&
  (!icon.pass || passRank(tier) >= passRank(icon.pass));
/** Mission ids that unlock an icon. */
export const ICON_MISSIONS = ICONS.flatMap((i) => (i.mission ? [i.mission] : []));

/** Initials avatar colors. Text color keeps contrast on each background. */
export const AVATAR_COLORS = [
  { id: "cobalt", bg: "#4057F5", fg: "#FAF8F3" },
  { id: "apricot", bg: "#FFB65C", fg: "#17213B" },
  { id: "navy", bg: "#17213B", fg: "#FAF8F3" },
  { id: "mint", bg: "#3DD6A3", fg: "#17213B" },
  { id: "berry", bg: "#C2417A", fg: "#FAF8F3" },
  { id: "sky", bg: "#5FC3F2", fg: "#17213B" },
  { id: "violet", bg: "#7A52E0", fg: "#FAF8F3" },
  { id: "ember", bg: "#E8553B", fg: "#FAF8F3" },
] as const;
export type AvatarColor = (typeof AVATAR_COLORS)[number]["id"];

/** A stable "random" default color per customer, so it never flickers between visits. */
export function defaultColor(customerId: string): AvatarColor {
  let h = 0;
  for (const ch of customerId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length].id;
}

export function initials(first?: string | null, last?: string | null) {
  const pick = (s?: string | null) => (s || "").trim().charAt(0).toUpperCase();
  return pick(first) + pick(last) || "?";
}

/** The Cardbit day runs midnight to midnight Central time. */
export function cardbitDay(at = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}
/** Whole days from day a to day b (Central dates, YYYY-MM-DD). */
export function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);
}

/**
 * F10 streak saver (Trevor, Nov 30 2026): from this level, one missed day every 7 days doesn't break the
 * check-in streak. Earned by level only: never sold, never a Pack Pass perk (streaks raise Daily Spin odds).
 */
export const STREAK_SAVER = { level: 5, everyDays: 7 } as const;

/** Can a saver cover a miss of exactly one day (last check-in two days before `day`)? */
export function saverCovers(level: number, lastCheckInDay: string | null | undefined, saverUsedDay: string | null | undefined, day: string) {
  if (level < STREAK_SAVER.level || !lastCheckInDay || daysBetween(lastCheckInDay, day) !== 2) return false;
  const missed = previousDay(day);
  return !saverUsedDay || daysBetween(saverUsedDay, missed) >= STREAK_SAVER.everyDays;
}

/** When the next saver is ready (Central date), or today if it's ready now. */
export function saverReadyDay(saverUsedDay: string | null | undefined, day: string) {
  if (!saverUsedDay) return day;
  const d = new Date(saverUsedDay + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + STREAK_SAVER.everyDays);
  const ready = d.toISOString().slice(0, 10);
  return daysBetween(day, ready) <= 0 ? day : ready;
}

export function previousDay(day: string) {
  const d = new Date(day + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Next Unlock (Trevor, Dec 6 2026: make rewards feel achievable): the first level above `level` that unlocks something,
 * named by the best thing it unlocks (a Daily Spin first, then a BitBot icon, then a rank). Null once nothing is left.
 */
export function nextUnlock(level: number, cap = levelCap()): { level: number; name: string; kind: "spin" | "icon" | "rank" | "saver"; id?: string } | null {
  for (let l = Math.max(1, Math.floor(level)) + 1; l <= cap; l++) {
    const spin = SPINNER_TIERS.find((t) => t.minLevel === l);
    if (spin) return { level: l, name: spin.name, kind: "spin", id: spin.id };
    const icon = ICONS.find((i) => i.minLevel === l && !i.subscription && !i.mission && !i.pass);
    if (icon) return { level: l, name: `${icon.name} Icon`, kind: "icon", id: icon.id };
    const rank = RANKS.find((r) => r.minLevel === l);
    if (rank) return { level: l, name: `${rank.name} Rank`, kind: "rank" };
    if (STREAK_SAVER.level === l) return { level: l, name: "Streak Saver", kind: "saver" };
  }
  return null;
}
