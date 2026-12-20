// Tier ladder for pack pools (pack pages, odds, pool contents, reveals). Never used for Shop Singles.
export type TierRule = { name: string; min: number };
/** Default ladder (Cardbits of card value; 100 = $1) until staff set per-pack rules. */
export const DEFAULT_TIERS: TierRule[] = [
  { name: "Common", min: 0 },
  { name: "Uncommon", min: 500 },
  { name: "Rare", min: 1500 },
  { name: "Epic", min: 5000 },
  { name: "Legendary", min: 15000 },
];
export function tierRules(raw: unknown): TierRule[] {
  if (!Array.isArray(raw)) return DEFAULT_TIERS;
  const rules = raw.filter((r): r is TierRule => typeof r?.name === "string" && Number.isFinite(r?.min)).sort((a, b) => a.min - b.min);
  return rules.length ? rules : DEFAULT_TIERS;
}
export function tierFor(valueBits: number | null, rules: TierRule[] = DEFAULT_TIERS): string | null {
  if (valueBits == null) return null;
  let tier: string | null = null;
  for (const r of rules) if (valueBits >= r.min) tier = r.name;
  return tier;
}


// ---------- Auto-scaling tiers (Trevor, Nov 25 2026) ----------
// Tiers come from each card's rank by value within its own pool, using a fixed mix (default pyramid
// 50/25/15/8/2). Cutoffs are recomputed at every published restock and once a day after price refreshes,
// and saved on the pack (tierRules) and the pool version, so odds and value ranges always match the pool.
// Optional per-tier minimum value (Trevor, Nov 28 2026): `min` (Cardbits) on a mix entry is a floor for that tier's
// cutoff, so a cheap card can't rank into a high tier just because the pool is cheap. The top tier's floor is the
// pack's topTierMin. Since Dec 12 2026 a floor IS the cutoff (cards under it fall to the next tier down, cards at or
// over it are at least that tier); the share only places tiers without a floor.
export type TierMix = { name: string; pct: number; min?: number | null }[]; // lowest tier first
export const DEFAULT_MIX: TierMix = [
  { name: "Common", pct: 50 },
  { name: "Uncommon", pct: 25 },
  { name: "Rare", pct: 15 },
  { name: "Epic", pct: 8 },
  { name: "Legendary", pct: 2 },
];
/** Mythic (Trevor, Dec 9 2026): optional 6th tier above Legendary for the rarest products ($200+). A pack turns it on
 *  by saving a 6-entry mix; its share is tiny (e.g. 0.04% = about 1 in 500 Booster Mystery Boxes). */
export const MYTHIC = "Mythic";
export const MYTHIC_MIX_LEN = 6;
export function tierMix(raw: unknown): TierMix {
  if (!Array.isArray(raw)) return DEFAULT_MIX;
  const mix = raw
    .filter((r): r is { name: string; pct: number; min?: unknown } => typeof r?.name === "string" && Number.isFinite(r?.pct) && r.pct >= 0)
    .map((r) => ({ name: r.name, pct: r.pct, ...(Number.isFinite(r.min) && (r.min as number) > 0 ? { min: Math.round(r.min as number) } : {}) }));
  const total = mix.reduce((a, r) => a + r.pct, 0);
  return mix.length >= 2 && Math.abs(total - 100) < 0.01 ? mix : DEFAULT_MIX;
}

/**
 * Cutoffs (as a TierRule ladder) from the pool's card values. Walks down from the top tier taking its share
 * of the ranked cards; the cutoff is the value of the last card in that share, so cards with the same value
 * always land in the same (higher) tier. The top tier always gets at least one card unless `topMin` (a
 * minimum value for the top tier) rules it out. Tiers squeezed out by ties are left out.
 */
export function autoTierRules(values: readonly (number | null)[], mix: TierMix = DEFAULT_MIX, topMin: number | null = null) {
  const v = values.filter((x): x is number => x != null && x > 0).sort((a, b) => b - a);
  const n = v.length;
  const top = mix.length - 1;
  const rules: TierRule[] = [];
  let cum = 0;
  let prevMin = Infinity;
  let topShort = false;
  // Effective floor per tier: its own minimum, and always above any lower tier's floor (so tiers stay in order).
  const floors: (number | null)[] = mix.map(() => null);
  let below = 0;
  for (let i = 1; i <= top; i++) {
    const own = i === top ? topMin : (mix[i].min ?? null);
    const f = own != null || below > 0 ? Math.max(own ?? 0, below > 0 ? below + 1 : 0) : null;
    floors[i] = f;
    if (f != null) below = f;
  }
  for (let i = top; i >= 1; i--) {
    let count = Math.round((n * mix[i].pct) / 100);
    if (i === top && n > 0) count = Math.max(1, count);
    cum += count;
    if (!n || cum === 0) continue;
    let min = v[Math.min(cum, n) - 1];
    const floor = floors[i];
    // A tier with a floor starts exactly at its floor (Trevor, Dec 12 2026: "Something messed up the 3 legendaries again
    // for collector"). Before, a share smaller than the real count pushed the cutoff ABOVE the floor (five copies of one
    // 9,025 card filled Collector's 2% Legendary share, so a 4,925 card showed as Epic). Every card at or over a floor is
    // now at least that tier; the share only places tiers that have no floor.
    if (floor != null) {
      if (min < floor && i === top) topShort = !v.some((x) => x >= floor);
      min = floor;
    }
    if (min >= prevMin || min <= 0) continue;
    rules.push({ name: mix[i].name, min });
    prevMin = min;
  }
  rules.push({ name: mix[0].name, min: 0 });
  return { rules: rules.reverse(), topShort, cards: n };
}

// ---------- Tier-aware pool filling (Trevor, Dec 3 2026: "the tiers have an even distribution for each tier") ----------
// Auto-Fill / Auto-Pick used to route on EV and evenness only, so a full rebuild handed each pack one narrow value
// slice and the tier floors squeezed out whole tiers. Routing now sorts a card into a tier by the pack's tier floors
// (each mix entry's `min`, the top tier's topTierMin) and won't put it where that tier is already over its share.
/** Floor per mix tier (lowest first, Common 0), strictly rising; null when a tier above the bottom has no floor. */
export function floorLadder(mix: TierMix, topMin: number | null): number[] | null {
  const top = mix.length - 1;
  const out = [0];
  for (let i = 1; i <= top; i++) {
    const own = i === top ? topMin : (mix[i].min ?? null);
    if (own == null || !(own > 0)) return null;
    out.push(Math.max(own, out[i - 1] + 1));
  }
  return out;
}
/** Index into the mix of the tier a value falls in by the floors. */
export function floorTier(value: number, floors: readonly number[]): number {
  let t = 0;
  for (let i = 1; i < floors.length; i++) if (value >= floors[i]) t = i;
  return t;
}
/** A tier may run this many cards over its share before it counts as full (lets an empty pool get started). */
export const TIER_SLACK = 1;
/**
 * Low packs first (Trevor, Dec 8 2026): a pack with fewer than this many packs left is "low". A low pack's bottom
 * tier (Common) may run LOW_COMMON_SLACK_PCT of the pool over its share, so sold-back and new commons refill it
 * instead of being turned away to another pack (one rip-and-sell-back drained Booster into Bit).
 */
export const LOW_PACKS = 40;
export const LOW_COMMON_SLACK_PCT = 6;
/**
 * Busiest packs first (Trevor, Dec 8 2026: "cards are just not going into Bit ... prioritize that one since it's being
 * opened the most"). Packs left alone ignores demand: Bit sat at ~51 packs while ~43 were opened an hour, so it never
 * counted as low. A pack whose stock covers fewer than LOW_HOURS hours of recent openings is also low.
 */
export const LOW_HOURS = 4;
/** Openings are counted over this window to get each pack's opens per hour. */
export const DEMAND_WINDOW_HOURS = 6;
/** How many cards tier `t` may run over its share before it counts as full. */
/**
 * Fill slack (Trevor, Dec 20 2026: 111 singles, ~719k Cardbits, sat 2-22 days because every tier was within one card of
 * its share). A tier may run FILL_SLACK_PCT of the pool over its share before it counts as full; the EV band and every
 * Pool Rule still decide what goes in, so this only lets more fresh cards through, never past EV.
 */
export const FILL_SLACK_PCT = 2;
export function tierSlack(t: number, cards: number, low = false) {
  const base = Math.max(TIER_SLACK, ((cards + 1) * FILL_SLACK_PCT) / 100);
  return low && t === 0 ? Math.max(base, ((cards + 1) * LOW_COMMON_SLACK_PCT) / 100) : base;
}
/** The tier's share of the pool once this card joins, minus the cards it already has (negative = over), and whether it's full. */
export function tierNeed(value: number, mix: TierMix, floors: readonly number[], counts: readonly number[], cards: number, low = false) {
  const t = floorTier(value, floors);
  const need = (mix[t].pct / 100) * (cards + 1) - (counts[t] ?? 0);
  return { tier: t, name: mix[t].name, need, full: need < -tierSlack(t, cards, low) };
}
