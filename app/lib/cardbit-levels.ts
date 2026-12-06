/**
 * Cardbit levels, XP and Latch & the BitBots icons. Pure rules shared by the server and tests.
 * XP never has cash value and never converts to Cardbits.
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

export const MAX_LEVEL = 50;

/**
 * Total XP needed to reach a level.
 * - Levels 1–20 come from EARLY_LEVEL_XP (Trevor, Dec 6 2026: "make things more achievable"): Level 2 is 10, Level 5 is
 *   105 (Ember Spin), Level 10 is 760 (Frost Spin), so a first top-up shows real progress. Level 20 stays 20,596, and every
 *   level needs the same or less XP than before, so nobody ever drops a level. Each step is at least as big as the one
 *   before it, up to the 3,004 XP step from Level 20 to 21.
 * - Levels 21–30: 2 × (n³ + 9n² + 10n) with n = level - 1 (Level 30 is 64,496), unchanged since Nov 30 2026.
 * - Levels 31–50 are eased (Trevor, Nov 30 2026): each one takes 5,920 XP (the Level 30 step) plus 50 more than the one
 *   before, so Level 40 is 126,446 and Level 50 is 193,396.
 */
export const EARLY_LEVEL_XP = [0, 10, 30, 60, 105, 170, 260, 380, 540, 760, 1180, 1900, 3020, 4580, 6580, 8980, 11700, 14620, 17608, 20596] as const;
export const LEVEL_30_XP = 64_496;
export function xpForLevel(level: number) {
  const l = Math.min(Math.max(Math.floor(level), 1), MAX_LEVEL);
  if (l <= EARLY_LEVEL_XP.length) return EARLY_LEVEL_XP[l - 1];
  if (l > 30) {
    const k = l - 30;
    return LEVEL_30_XP + 5920 * k + 25 * k * (k + 1);
  }
  const n = l - 1;
  return 2 * (n * n * n + 9 * n * n + 10 * n);
}

export function levelForXp(xp: number) {
  let level = 1;
  while (level < MAX_LEVEL && xp >= xpForLevel(level + 1)) level++;
  return level;
}

export function levelProgress(xp: number) {
  const safe = Math.max(0, Math.floor(xp));
  const level = levelForXp(safe);
  const floor = xpForLevel(level);
  const next = level < MAX_LEVEL ? xpForLevel(level + 1) : null;
  return {
    xp: safe,
    level,
    levelXp: safe - floor,
    nextLevelXp: next === null ? null : next - floor,
    toNext: next === null ? 0 : next - safe,
    /** The next level that unlocks something, and what (Next Unlock bar, Dec 6 2026). Null at the top. */
    unlock: withXpAway(nextUnlock(level), safe),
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
] as const;
export const rankFor = (level: number) => [...RANKS].reverse().find((r) => level >= r.minLevel)!.name;

export type Icon = { id: string; name: string; minLevel: number; animated?: boolean; subscription?: boolean; mission?: string };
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
  // Holiday Tree (Dec 2026): exclusive, unlocked only by claiming the Full Tree mission (app/site/engage/ornaments.server.ts).
  { id: "baublebit", name: "Baublebit", minLevel: 1, mission: "winter-full-tree-2026" },
];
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
/** missions = mission ids the member claimed (needed for a mission icon such as Baublebit). */
export const iconUnlocked = (icon: Icon, level: number, missions?: ReadonlySet<string>) =>
  !icon.subscription && level >= icon.minLevel && (!icon.mission || Boolean(missions?.has(icon.mission)));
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
export function nextUnlock(level: number): { level: number; name: string; kind: "spin" | "icon" | "rank" | "saver" } | null {
  for (let l = Math.max(1, Math.floor(level)) + 1; l <= MAX_LEVEL; l++) {
    const spin = SPINNER_TIERS.find((t) => t.minLevel === l);
    if (spin) return { level: l, name: spin.name, kind: "spin" };
    const icon = ICONS.find((i) => i.minLevel === l && !i.subscription && !i.mission);
    if (icon) return { level: l, name: `${icon.name} Icon`, kind: "icon" };
    const rank = RANKS.find((r) => r.minLevel === l);
    if (rank) return { level: l, name: `${rank.name} Rank`, kind: "rank" };
    if (STREAK_SAVER.level === l) return { level: l, name: "Streak Saver", kind: "saver" };
  }
  return null;
}
