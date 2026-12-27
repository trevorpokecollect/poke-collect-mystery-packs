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
// Dec 15 2026 (Trevor: a Gold + Collector + Japanese blend "capped at 40% Japanese", and an English-only pack):
// - "|en" after the sources: English only. Japanese cards in the sources are left out of this pack's draw.
// - "|jp40": at most 40% of the cards this pack draws from are Japanese. When the union holds more, a fixed random
//   share of its Japanese copies (ranked by a hash of the copy id, so the store, the draw and the odds agree) sits
//   out; as Japanese cards are pulled the next ones in that ranking come in.
// - A source written "collector*" is a retired pool: it keeps lending (and keeps taking restocks) after its own pack
//   ends or is switched off. Bit and Collector leave the shop on Dec 18 2026 but their pools feed the new packs.
//   e.g. SITE_BLEND_PACKS="pixel=bit*,amethyst,prism;summit=gold,collector*,ember|jp40;eng=bit*,amethyst,prism|en"
// Dec 17 2026 (Trevor: a Vintage pack "WOTC through Black & White era", English and Japanese, any condition):
// - "|classic": only cards from Wizards of the Coast through the Black & White era (1999-2013, English and Japanese).
//   This is wider than the site's "Vintage" tag (WOTC only, eraOf in restock.server.ts), which missions and pack
//   eligibility keep using. e.g. vintage=gold,grail,collector*,cobalt,ember|classic

import { createHash } from "node:crypto";
import { leftLineup } from "../core/lineup";

export type BlendPack = { id: string; priceBits: number; cardsPerPack: number; active?: boolean };
type SourcePack = { id: string; cardsPerPack: number; maxJapanese?: number | null; active?: boolean; limitedEnds?: boolean; limitedUntil?: Date | null };
type PoolCopy = { id: string; packId: string | null; printingKey: string; language?: string | null; setName?: string | null; era?: string | null };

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

/** What a blended pack draws: English only, and/or a cap on the Japanese share (%) of the cards it draws from. */
export type BlendRules = { englishOnly: boolean; maxJapanesePct: number | null; classicOnly?: boolean; minBits?: number | null; lendMaxBits?: number | null; ownId?: string | null; fillMaxBits?: number | null; fillAvgBits?: number | null };
type BlendEntry = { sources: string[]; retired: Set<string>; rules: BlendRules };

function parse(env: Env): Map<string, BlendEntry> {
  const out = new Map<string, BlendEntry>();
  for (const part of (env.SITE_BLEND_PACKS ?? "").split(";")) {
    const [head, ...ruleParts] = part.split("|");
    const [id, list] = (head ?? "").split("=").map((s) => s?.trim() ?? "");
    if (!id || !list) continue;
    const retired = new Set<string>();
    const names = list.split(",").map((s) => s.trim()).map((s) => {
      if (!s.endsWith("*")) return s;
      const name = s.slice(0, -1).trim();
      if (name) retired.add(name);
      return name;
    });
    // A pack the dated lineup took off sale (Wildcard, Dec 26 2026) keeps lending, the same as "amethyst*".
    for (const s of names) if (s && leftLineup(s, new Date(), env as NodeJS.ProcessEnv)) retired.add(s);
    const sources = [...new Set(names.filter((s) => s && s !== id))];
    if (!sources.length) continue;
    const rules: BlendRules = { englishOnly: false, maxJapanesePct: null };
    for (const r of ruleParts.map((x) => x.trim().toLowerCase())) {
      if (r === "en") rules.englishOnly = true;
      if (r === "classic") rules.classicOnly = true;
      const m = /^jp(\d{1,2})$/.exec(r);
      if (m) rules.maxJapanesePct = Number(m[1]);
      // Value floor (Trevor, Dec 18 2026: a $3 card came out of the 2,600 Crown Pack): "min1000" = only copies worth at
      // least 1,000 Cardbits are drawn, counted or ranked; cheaper copies stay in their own pools.
      const f = /^min(\d{1,6})$/.exec(r);
      if (f) rules.minBits = Number(f[1]);
      // Own top chases (Trevor, Dec 18 2026: Crown showed Gold's two Mythics): "lendmax30000" = a SOURCE pool's copies worth
      // 30,000+ Cardbits are not drawn, counted or ranked here (they stay the source's chases); the pack's own copies are.
      const lm = /^lendmax(\d{1,7})$/.exec(r);
      if (lm) rules.lendMaxBits = Number(lm[1]);
      // Value filler (Trevor, Dec 27 2026: Sapphire too small, its cheap cards can't carry more): "fill700avg340" = with a
      // lendmax, source copies from the lendmax up to 700 Cardbits may also be drawn, but only as many as keep the drawn
      // cards' average at or under 340 (here 97% of a 350 pack). They join in a fixed ranking (hash of the copy id), so the
      // store, the draw and the odds agree; as cheap cards are pulled fewer fillers count, as fillers are pulled the next come in.
      const fl = /^fill(\d{1,7})avg(\d{1,7})$/.exec(r);
      if (fl) { rules.fillMaxBits = Number(fl[1]); rules.fillAvgBits = Number(fl[2]); }
    }
    if (rules.lendMaxBits != null) rules.ownId = id;
    out.set(id, { sources, retired, rules });
  }
  return out;
}

/** blended pack id -> its source pack ids, from SITE_BLEND_PACKS. */
export function blendConfig(env: Env = process.env): Map<string, string[]> {
  return new Map([...parse(env)].map(([id, e]) => [id, e.sources]));
}
/** A blended pack's draw rules (English only, Japanese cap). */
export const blendRules = (packId: string, env: Env = process.env): BlendRules => parse(env).get(packId)?.rules ?? { englishOnly: false, maxJapanesePct: null };
/** Retired pools: sources that keep lending and taking restocks after their own pack ends or is switched off. */
export function retiredSources(env: Env = process.env): Set<string> {
  const out = new Set<string>();
  for (const e of parse(env).values()) for (const id of e.retired) out.add(id);
  return out;
}
export const isRetiredSource = (packId: string, env: Env = process.env) => retiredSources(env).has(packId);
const retiredIn = (blendId: string, sourceId: string, env: Env) => parse(env).get(blendId)?.retired.has(sourceId) ?? false;

const isJapanese = (c: { language?: string | null }) => c.language === "Japanese";

// WOTC through Black & White (Dec 17 2026). English sets by name (TCGplayer names, 1999 Base Set through 2013
// Legendary Treasures); Japanese sets by their old names and the pre-XY set codes (ADV, PCG, DP, DPt/Pt, L, BW).
const CLASSIC_EN = new RegExp(
  "^(" +
    [
      "base set", "jungle", "fossil", "team rocket", "gym heroes", "gym challenge", "neo ", "legendary collection", "expedition",
      "aquapolis", "skyridge", "southern islands", "wotc", "wizards", "best of promos", "deck exclusives",
      "ex ", "pop series", "nintendo promos", "diamond and pearl", "mysterious treasures", "secret wonders", "great encounters",
      "majestic dawn", "legends awakened", "stormfront", "platinum", "rising rivals", "supreme victors", "arceus",
      "heartgold", "hgss", "unleashed", "undaunted", "triumphant", "call of legends",
      "black and white", "emerging powers", "noble victories", "next destinies", "dark explorers", "dragons exalted",
      "dragon vault", "boundaries crossed", "plasma storm", "plasma freeze", "plasma blast", "legendary treasures",
      "mcdonald's promos 20(0\\d|1[0-3])\\b", "pokemon rumble",
    ].join("|") +
    ")",
  "i",
);
const CLASSIC_JP = new RegExp(
  "^(" +
    [
      "base expansion pack", "pokemon jungle", "jungle", "mystery of the fossils", "rocket gang", "leaders' stadium",
      "challenge from the darkness", "gold, silver", "gold silver", "crossing the ruins", "awakening legends",
      "darkness, and to light", "darkness and to light", "expansion sheet", "vending", "the town on no map",
      "wind from the sea", "split earth", "mysterious mountains", "pokemon vs", "pokemon web", "p promotional cards",
      "(adv|pcg|dpt?|pt|l|ll|bw|ebb|hgss)[0-9a-z-]*\\s*:",
    ].join("|") +
    ")",
  "i",
);
/** True for a card from the WOTC through Black & White era. Card Broker's "Vintage" (WOTC) always counts. */
export function classicEra(c: { setName?: string | null; era?: string | null; language?: string | null }) {
  if (c.era === "Vintage") return true;
  const set = (c.setName ?? "").trim();
  if (!set) return false;
  return (isJapanese(c) ? CLASSIC_JP : CLASSIC_EN).test(set);
}
/** Stable rank for the Japanese cap: a hash of the copy id (same order on every server, unrelated to age or value). */
const capRank = (id: string) => createHash("sha256").update(`blend-jp:${id}`).digest("hex");
/** Stable rank for value fillers ("fill700avg340"), same idea as capRank. */
const fillRank = (id: string) => createHash("sha256").update(`blend-fill:${id}`).digest("hex");

/**
 * Apply a blended pack's draw rules to its union (sorted by copy id; the result keeps that order).
 * English only drops Japanese copies; a Japanese cap keeps every non-Japanese copy plus the Japanese copies ranked
 * first by capRank, up to max% of the result.
 */
export function applyBlendRules<T extends { id: string; packId?: string | null; language?: string | null; setName?: string | null; era?: string | null; retailBits?: number | null }>(
  pool: readonly T[],
  rules: BlendRules,
  value: (c: T) => number = (c) => c.retailBits ?? 0,
): { pool: T[]; leftOut: number } {
  if (rules.lendMaxBits != null && rules.lendMaxBits > 0 && rules.ownId) {
    const cap = rules.lendMaxBits;
    const own = rules.ownId;
    const kept = pool.filter((c) => c.packId === own || (value(c) || 0) < cap);
    const rest = applyBlendRules(kept, { ...rules, lendMaxBits: null, fillMaxBits: null, fillAvgBits: null }, value);
    const fillMax = rules.fillMaxBits ?? 0;
    const avg = rules.fillAvgBits ?? 0;
    if (!(fillMax > cap && avg > 0)) return { pool: rest.pool, leftOut: pool.length - rest.pool.length };
    // Fillers pass the same language/era rules (no Japanese cap: they only add when English-only or classic allow them).
    const fillers = applyBlendRules(
      pool.filter((c) => c.packId !== own && (value(c) || 0) >= cap && (value(c) || 0) < fillMax),
      { ...rules, lendMaxBits: null, fillMaxBits: null, fillAvgBits: null, maxJapanesePct: rules.maxJapanesePct == null ? null : 0 },
      value,
    ).pool.sort((a, b) => { const ra = fillRank(a.id), rb = fillRank(b.id); return ra < rb ? -1 : ra > rb ? 1 : 0; });
    let sum = rest.pool.reduce((t, c) => t + Math.max(0, value(c) || 0), 0);
    let n = rest.pool.length;
    const add = new Set<string>();
    for (const c of fillers) {
      const v = Math.max(0, value(c) || 0);
      if (n > 0 && (sum + v) / (n + 1) <= avg) { sum += v; n += 1; add.add(c.id); }
    }
    if (!add.size) return { pool: rest.pool, leftOut: pool.length - rest.pool.length };
    const keep = new Set([...rest.pool.map((c) => c.id), ...add]);
    const out = pool.filter((c) => keep.has(c.id));
    return { pool: out, leftOut: pool.length - out.length };
  }
  if (rules.minBits != null && rules.minBits > 0) {
    // An unpriced copy counts as 0 and stays out.
    const min = rules.minBits;
    const kept = pool.filter((c) => (value(c) || 0) >= min);
    const rest = applyBlendRules(kept, { ...rules, minBits: null }, value);
    return { pool: rest.pool, leftOut: pool.length - rest.pool.length };
  }
  if (rules.classicOnly) {
    // WOTC through Black & White first, then any language rule on what's left.
    const kept = pool.filter(classicEra);
    const rest = applyBlendRules(kept, { ...rules, classicOnly: false }, value);
    return { pool: rest.pool, leftOut: pool.length - rest.pool.length };
  }
  if (rules.englishOnly) {
    const kept = pool.filter((c) => !isJapanese(c));
    return { pool: kept, leftOut: pool.length - kept.length };
  }
  const max = rules.maxJapanesePct;
  if (max == null || max >= 100) return { pool: [...pool], leftOut: 0 };
  const jp = pool.filter(isJapanese);
  const others = pool.length - jp.length;
  const allowed = max <= 0 ? 0 : Math.floor((others * max) / (100 - max));
  if (jp.length <= allowed) return { pool: [...pool], leftOut: 0 };
  const keep = new Set(jp.map((c) => ({ id: c.id, r: capRank(c.id) })).sort((a, b) => (a.r < b.r ? -1 : a.r > b.r ? 1 : 0)).slice(0, allowed).map((x) => x.id));
  const kept = pool.filter((c) => !isJapanese(c) || keep.has(c.id));
  return { pool: kept, leftOut: pool.length - kept.length };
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
  /** Copies in the lending pools this pack leaves out (English only, or over its Japanese cap). */
  leftOut: number;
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
    // A retired pool ("bit*", Dec 15 2026) keeps lending after its own pack ends or is switched off.
    if (!p || ((p.active === false || ended) && !retiredIn(blend.id, id, env))) { resting.push(id); continue; }
    const own = pooled.filter((c) => c.packId === id);
    if (packsLeft(own, p) < minSourcePacks(env)) resting.push(id);
    else lending.push(id);
  }
  const take = new Set([blend.id, ...lending]);
  const union = pooled.filter((c) => c.packId != null && take.has(c.packId)).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const { pool, leftOut } = applyBlendRules(union, blendRules(blend.id, env), value);
  const sum = pool.reduce((s, c) => s + Math.max(0, value(c) || 0), 0);
  const cards = pool.length;
  const evPct = cards && blend.priceBits > 0 && sum > 0 ? (100 * sum) / ((cards / Math.max(1, blend.cardsPerPack)) * blend.cardsPerPack * blend.priceBits) : null;
  const band = bandFrom(env);
  const outOfBand = evPct == null || evPct < band.min || evPct > band.max;
  const paused = outOfBand && (env.SITE_BLEND_PAUSE ?? "").trim().toLowerCase() === "on";
  return { pool, lending, resting, leftOut, evPct, outOfBand, paused };
}
