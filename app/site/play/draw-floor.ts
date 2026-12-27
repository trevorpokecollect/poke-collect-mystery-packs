// Box minimum (Trevor, Dec 27 2026, Madness Box: "We can have the lowest item be $1 but we would need a failsafe to where
// it would have to pull a minimum $11 value overall"). Counts for draw rule 4 (fair.server.ts): only packs whose items add
// up to at least `min` Cardbits can come out, and each of those is equally likely.
//
// The packs under the minimum are counted here and taken off the counts of rules 2 and 3. Only cheap copies can be in one,
// so the table stays small. Every count is a whole number; below 2^53 (any pool this site has) they are exact.
// Pure helpers, no database.

/** One printing: the Cardbits value of each of its copies, and whether it counts toward the language cap. */
export type FloorGroup = { capped: boolean; copies: readonly number[] };

/** t[r][s][v] = ways to pick r different printings, s of them capped, worth exactly v together (v below the minimum). */
type Table = { k: number; max: number; min: number; low: number; t: Float64Array[][]; spare?: Float64Array[][] };

/** Copies of one printing by value: [value, copies]. Copies at or over the minimum can't be in a pack under it. */
function byValue(g: FloorGroup, min: number) {
  const m = new Map<number, number>();
  for (const v of g.copies) if (v < min) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m];
}

/** Highest total worth keeping with r printings picked: the k − r still to come are worth at least `low` each. */
const reach = (t: Pick<Table, "k" | "min" | "low">, r: number) => t.min - 1 - (t.k - r) * t.low;

export function belowTable(groups: readonly FloorGroup[], k: number, max: number, min: number): Table {
  const m = Math.min(max, k);
  let low = min;
  for (const g of groups) for (const v of g.copies) if (v < low) low = v;
  const t = Array.from({ length: k + 1 }, () => Array.from({ length: m + 1 }, () => new Float64Array(min)));
  t[0][0][0] = 1;
  const out: Table = { k, max: m, min, low, t };
  for (const g of groups) {
    const f = g.capped ? 1 : 0;
    const vals = byValue(g, min).filter(([v]) => v <= reach(out, 1));
    if (!vals.length) continue;
    // From the most printings down, so each step still reads the counts without this printing.
    for (let r = k; r >= 1; r--) for (let s = f; s <= Math.min(m, r); s++) {
      const to = t[r][s], from = t[r - 1][s - f], end = reach(out, r);
      for (const [v, n] of vals) for (let x = Math.max(v, (r - 1) * low + v); x <= end; x++) to[x] += n * from[x - v];
    }
  }
  return out;
}

/** Packs under the minimum. */
export function belowCount(b: Table) {
  let n = 0;
  for (const row of b.t[b.k]) for (let x = 0; x < b.min; x++) n += row[x];
  return n;
}

/** Everything the packs under the minimum are worth together. */
export function belowWorth(b: Table) {
  let n = 0;
  for (const row of b.t[b.k]) for (let x = 0; x < b.min; x++) n += x * row[x];
  return n;
}

/** Packs under the minimum that hold one given copy, for each different value among a printing's copies. */
export function belowWith(b: Table, g: FloorGroup): Map<number, number> {
  const f = g.capped ? 1 : 0, out = new Map<number, number>();
  // Only copies cheap enough for a pack under the minimum: the other k − 1 are worth at least `low` each.
  const vals = byValue(g, b.min), cheap = vals.filter(([v]) => v <= reach(b, 1));
  for (const [v] of vals) out.set(v, 0);
  if (!cheap.length) return out;
  // The same table without this printing: divide it back out.
  const w = (b.spare ??= b.t.slice(0, b.k).map((rows) => rows.map((x) => new Float64Array(x.length))));
  for (let r = 0; r < b.k; r++) for (let s = 0; s <= Math.min(b.max, r); s++) {
    const to = w[r][s], end = reach(b, r);
    to.set(b.t[r][s]);
    if (r === 0 || s < f) continue;
    const from = w[r - 1][s - f];
    for (const [v, n] of cheap) for (let x = Math.max(v, (r - 1) * b.low + v); x <= end; x++) to[x] -= n * from[x - v];
  }
  for (const [v] of cheap) {
    let n = 0;
    for (let s = 0; s + f <= b.max && s < b.k; s++) { const row = w[b.k - 1][s]; for (let x = 0; x < b.min - v; x++) n += row[x]; }
    out.set(v, n);
  }
  return out;
}

/** The most a pack of k different printings (at most max capped) can be worth: null when there is no such pack. */
export function bestPack(groups: readonly FloorGroup[], k: number, max: number) {
  const tops = groups.filter((g) => g.copies.length).map((g) => ({ v: Math.max(...g.copies), capped: g.capped })).sort((a, b) => b.v - a.v);
  let left = k, cap = max, sum = 0;
  for (const g of tops) {
    if (!left) break;
    if (g.capped && !cap) continue;
    if (g.capped) cap--;
    sum += g.v;
    left--;
  }
  return left ? null : sum;
}

/** Most packs these values can fill to the minimum (each copy counts for the minimum at most). */
export const floorPacks = (values: Iterable<number>, min: number) => {
  let sum = 0;
  for (const v of values) sum += Math.min(v, min);
  return Math.floor(sum / min);
};
