// Shared-pool ("blended") packs (Trevor, Dec 14 2026: "a cheap pack with a massive pool").
//
// A blended pack owns only a few chase cards of its own. Every opening draws one card from the union of its own pool
// and the live pools of its source packs (Bit, Wildcard and Booster by default), so every remaining card across them
// is equally likely. Nothing is copied or shared: each copy still sits in exactly one pool (its packId never
// changes until it's pulled), the opening holds every one of those packs' locks, and the claim is the same
// conditional POOLED -> VAULTED update every opening uses. A card can never be sold twice.
//
// Guards:
// - A source with fewer than BLEND_MIN_SOURCE_PACKS packs left lends nothing (Booster runs thin most evenings).
// - The union's live EV must stay inside the band (internal only). The mix shifts as sources sell, so outside the band
//   the blended pack pauses (shows sold out) instead of selling at a loss or at a bad deal.
//
// Config: SITE_BLEND_PACKS="mega=bit,amethyst,prism" (several separated by ";"). Unset = no blended packs.

export type BlendPack = { id: string; priceBits: number; cardsPerPack: number; active?: boolean };
type SourcePack = { id: string; cardsPerPack: number; maxJapanese?: number | null; active?: boolean; limitedEnds?: boolean; limitedUntil?: Date | null };
type PoolCopy = { id: string; packId: string | null; printingKey: string; language?: string | null };

/** A source lends cards only while it has at least this many packs left. */
export const BLEND_MIN_SOURCE_PACKS = 20; // Trevor, Dec 15 2026 9:09 AM CT (was 40)
/** SITE_BLEND_MIN_PACKS overrides the floor (the draft site's smaller pools); 20 otherwise. */
export const minSourcePacks = (env: Env = process.env) => {
  const n = Number(env.SITE_BLEND_MIN_PACKS);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : BLEND_MIN_SOURCE_PACKS;
};
/** Live EV band (%, internal). Outside it the blended pack pauses. Same band as every other pack's buyback loop. */
export const BLEND_EV_MIN = 95;
export const BLEND_EV_MAX = 98.89;

type Env = Record<string, string | undefined>;

/** blended pack id -> its source pack ids, from SITE_BLEND_PACKS. */
export function blendConfig(env: Env = process.env): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const part of (env.SITE_BLEND_PACKS ?? "").split(";")) {
    const [id, list] = part.split("=").map((s) => s?.trim() ?? "");
    if (!id || !list) continue;
    const sources = [...new Set(list.split(",").map((s) => s.trim()).filter((s) => s && s !== id))];
    if (sources.length) out.set(id, sources);
  }
  return out;
}

export const isBlend = (packId: string | null | undefined, env: Env = process.env) => !!packId && blendConfig(env).has(packId);
export const blendSources = (packId: string, env: Env = process.env) => blendConfig(env).get(packId) ?? [];
/** Every pack id whose lock a blended opening must hold, in lock order. */
export const blendLockIds = (packId: string, env: Env = process.env) => [packId, ...blendSources(packId, env)].sort();

/** The live EV band a blended pack sells inside (%, internal; SITE_BLEND_EV_MIN / _MAX override). */
export const blendBand = (env: Env = process.env) => bandFrom(env);

function bandFrom(env: Env) {
  const lo = Number(env.SITE_BLEND_EV_MIN);
  const hi = Number(env.SITE_BLEND_EV_MAX);
  return { min: Number.isFinite(lo) && lo > 0 ? lo : BLEND_EV_MIN, max: Number.isFinite(hi) && hi > 0 ? hi : BLEND_EV_MAX };
}

export type BlendState<T> = {
  /** The cards one opening draws from: the blended pack's own pool + every source still lending. */
  pool: T[];
  /** Sources lending right now, and the ones held back (too few packs left, inactive or ended). */
  lending: string[];
  resting: string[];
  /** Live EV (%) of the union at the list price; null when the union has no priced card. */
  evPct: number | null;
  /** True when the live EV is outside the band. The automatic Reshuffle then moves the pack's own chase cards. */
  outOfBand: boolean;
  /**
   * Sold out until restocks bring the EV back. Off by default (Trevor, Dec 15 2026: "let's not have it pause either,
   * let's just have the EV swing trigger a reshuffle"); SITE_BLEND_PAUSE=on brings the pause back as a safety switch.
   */
  paused: boolean;
};

/**
 * The live union for one blended pack. `pooled` = POOLED copies of the blended pack and its sources (any order; the
 * result keeps copy id order so odds and the draw count the same cards). `packsLeft` is the store's own count.
 */
export function blendState<T extends PoolCopy>(
  blend: BlendPack,
  sources: readonly SourcePack[],
  pooled: readonly T[],
  value: (c: T) => number,
  packsLeft: (pool: readonly T[], pack: SourcePack) => number,
  env: Env = process.env,
  now = new Date(),
): BlendState<T> {
  const ids = blendSources(blend.id, env);
  const lending: string[] = [];
  const resting: string[] = [];
  for (const id of ids) {
    const p = sources.find((s) => s.id === id);
    const ended = !!p && p.limitedEnds && !!p.limitedUntil && p.limitedUntil <= now;
    if (!p || p.active === false || ended) { resting.push(id); continue; }
    const own = pooled.filter((c) => c.packId === id);
    if (packsLeft(own, p) < minSourcePacks(env)) resting.push(id);
    else lending.push(id);
  }
  const take = new Set([blend.id, ...lending]);
  const pool = pooled.filter((c) => c.packId != null && take.has(c.packId)).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const sum = pool.reduce((s, c) => s + Math.max(0, value(c) || 0), 0);
  const cards = pool.length;
  const evPct = cards && blend.priceBits > 0 && sum > 0 ? (100 * sum) / ((cards / Math.max(1, blend.cardsPerPack)) * blend.cardsPerPack * blend.priceBits) : null;
  const band = bandFrom(env);
  const outOfBand = evPct == null || evPct < band.min || evPct > band.max;
  const paused = outOfBand && (env.SITE_BLEND_PAUSE ?? "").trim().toLowerCase() === "on";
  return { pool, lending, resting, evPct, outOfBand, paused };
}
