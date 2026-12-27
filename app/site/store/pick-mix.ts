// Mixed list packs: the Madness Box (Trevor, Dec 27 2026: "one pack that shares every card, slab, and booster pack on the
// website and draws 5 cards at a time"; $3 minimum per item, "Okay we can try that").
//
// Like every list pack (pick-list.ts) it holds no cards of its own rules' making: the rules pick a list of copies from the
// packs on sale, and an opening draws only from that list. What is different: five items per box, singles and booster packs
// and slabs together, and many copies of one product may be on the list at once (a box still never holds two of the same).
//
// Every item is worth at least minBits. The bulk is singles and booster packs just above that floor; how many better ones
// join is one dial, set so the box's exact value (its five items at the odds the draw really uses) sits at the aim. As the
// cheapest items run out the next cheapest take their place and the dial goes down by itself; at zero the biggest slabs
// step off, so the value stays in range.
// Pure data and helpers, no database.
import type { ListRule } from "./pick-list";

export type MixKind = "card" | "sealed" | "slab";
export type MixBand = {
  kind: "card" | "sealed";
  /** Item values: lo and up, below hi. */
  lo: number;
  hi: number;
  /** Copies of one product or printing at most. */
  each: number;
  /** Items in this band at most at dial 1; missing = every product, up to `each` copies, both times the dial. */
  count?: number;
};
export type MixRule = {
  /** Items in one box, all different. */
  items: number;
  /** Japanese items in one box at most (SitePack.maxJapanese says the same to the draw). */
  maxJapanese: number;
  /**
   * The bulk: everything below `below`, and past it the next cheapest until there are at least this many English and this
   * many Japanese items. At most maxJapanese items of a box are Japanese, so the English ones run out first.
   */
  bulk: { below: number; english: number; japanese: number; sealedEach: number; cardEach: number };
  /** The better items the dial adds on top. */
  bands: MixBand[];
  /** A slab in about one of this many boxes. */
  slabEvery: number;
  /** Slabs by value, biggest first; the last band takes the rest. */
  slabs: { lo: number; hi: number; count: number }[];
  /** Openings pause when the box's value is this many points over the top of its range. */
  stopOver: number;
};

export type MixCard = { id: string; key: string; v: number; jp: boolean; kind: MixKind };
export type MixInput = {
  rule: ListRule & { mix: MixRule };
  priceBits: number;
  cards: readonly MixCard[];
  current: readonly string[];
  /** The dial last time: kept while it still lands near the aim, so the list doesn't churn. */
  dial?: number | null;
  rand?: () => number;
};
export type MixResult = { ids: string[]; added: string[]; removed: string[]; evPct: number | null; dial: number; jpPct: number; kinds: Record<MixKind, number>; tiers: Record<string, number> };

/**
 * A box's value (% of its price) at the draw's own odds: every set of `k` different printings with at most `maxJp` Japanese
 * ones is equally likely. Same answer as restock.server.ts exactEvPct, in plain numbers so the dial can try many lists.
 * `one` = the chance a box holds one given item that isn't Japanese and has a single copy on the list (a slab).
 */
export function mixOdds(cards: readonly { key: string; v: number; jp: boolean }[], priceBits: number, k: number, maxJp: number) {
  const groups = new Map<string, { w: number; sum: number; jp: boolean }>();
  for (const c of cards) {
    const g = groups.get(c.key);
    if (g) { g.w++; g.sum += c.v; } else groups.set(c.key, { w: 1, sum: c.v, jp: c.jp });
  }
  const m = Math.min(maxJp, k);
  // ways[r][s] = ways to pick r different printings, s of them Japanese.
  const ways = Array.from({ length: k + 1 }, () => new Array<number>(m + 1).fill(0));
  ways[0][0] = 1;
  for (const g of groups.values()) for (let r = k; r >= 1; r--) for (let s = m; s >= (g.jp ? 1 : 0); s--) ways[r][s] += g.w * ways[r - 1][s - (g.jp ? 1 : 0)];
  const total = ways[k].reduce((a, x) => a + x, 0);
  if (!(total > 0) || !(priceBits > 0)) return null;
  let value = 0;
  for (const g of groups.values()) {
    // The same count without this printing: divide it back out.
    const f = g.jp ? 1 : 0;
    const out = Array.from({ length: k }, () => new Array<number>(m + 1).fill(0));
    out[0][0] = 1;
    for (let r = 1; r < k; r++) for (let s = 0; s <= m; s++) out[r][s] = ways[r][s] - (s >= f ? g.w * out[r - 1][s - f] : 0);
    let rest = 0;
    for (let s = 0; s + f <= m; s++) rest += out[k - 1][s];
    value += g.sum * (rest / total);
  }
  return { evPct: (100 * value) / priceBits, one: ways[k - 1].reduce((a, x) => a + x, 0) / total };
}
export const mixEvPct = (cards: readonly { key: string; v: number; jp: boolean }[], priceBits: number, k: number, maxJp: number) => mixOdds(cards, priceBits, k, maxJp)?.evPct ?? null;

const DIAL_MAX = 3;
/** Keep the dial while the value is this close to the aim (points). */
const DIAL_DRIFT = 1;

export function pickMix(input: MixInput): MixResult {
  const { rule, priceBits } = input;
  const { mix } = rule;
  const rand = input.rand ?? Math.random;
  const on = new Set(input.current);
  const cards = input.cards.filter((c) => c.v >= rule.minBits && c.v <= (c.kind === "slab" ? rule.maxBits : Math.min(rule.maxBits, rule.singleMaxBits ?? Infinity)));
  // Copies already on the list keep their place; the others come in random order.
  const order = cards.map((c) => ({ c, o: (on.has(c.id) ? 0 : 1) + rand() * 0.999 })).sort((a, b) => a.o - b.o).map((x) => x.c);

  const bulk: MixCard[] = [];
  for (const jp of [false, true]) {
    const copies = new Map<string, number>(), want = jp ? mix.bulk.japanese : mix.bulk.english;
    let n = 0;
    for (const c of order.filter((x) => x.jp === jp && x.kind !== "slab").sort((a, b) => Number(a.v >= mix.bulk.below) - Number(b.v >= mix.bulk.below) || (a.v >= mix.bulk.below ? a.v - b.v : 0))) {
      if (c.v >= mix.bulk.below && n >= want) break;
      const had = copies.get(c.key) ?? 0;
      if (had >= (c.kind === "sealed" ? mix.bulk.sealedEach : mix.bulk.cardEach)) continue;
      copies.set(c.key, had + 1);
      bulk.push(c);
      n++;
    }
  }
  const inBulk = new Set(bulk.map((c) => c.id));
  const bands = mix.bands.map((b) => {
    const byKey = new Map<string, MixCard[]>();
    for (const c of order) {
      if (c.kind !== b.kind || c.v < b.lo || c.v >= b.hi || inBulk.has(c.id)) continue;
      const l = byKey.get(c.key);
      if (l) l.push(c); else byKey.set(c.key, [c]);
    }
    return { b, lists: [...byKey.values()] };
  });
  const slabs = order.filter((c) => c.kind === "slab").sort((a, b) => Number(on.has(b.id)) - Number(on.has(a.id)) || b.v - a.v);

  const build = (dial: number, noSlabOver: number) => {
    const out: MixCard[] = [...bulk];
    for (const { b, lists } of bands) {
      const each = b.count == null ? Math.round(b.each * dial) : b.each;
      let left = b.count == null ? Infinity : Math.round(b.count * dial);
      // One copy of every printing first, then second copies.
      for (let i = 0; i < each && left > 0; i++) {
        let any = false;
        for (const l of lists) {
          if (left <= 0) break;
          if (l[i]) { out.push(l[i]); left--; any = true; }
        }
        if (!any) break;
      }
    }
    // A slab in about one of slabEvery boxes, whatever the size of the list.
    const one = mixOdds(out, priceBits, mix.items, mix.maxJapanese)?.one;
    let left = one ? Math.max(1, Math.round(-Math.log(1 - 1 / mix.slabEvery) / one)) : 0;
    const used = new Set<string>();
    mix.slabs.forEach((sb, i) => {
      let n = i === mix.slabs.length - 1 ? left : Math.min(sb.count, left);
      for (const c of slabs) {
        if (n <= 0) break;
        if (c.v < sb.lo || c.v >= sb.hi || c.v > noSlabOver || used.has(c.key)) continue;
        used.add(c.key);
        out.push(c);
        n--;
        left--;
      }
    });
    return out;
  };
  const ev = (list: readonly MixCard[]) => mixEvPct(list, priceBits, mix.items, mix.maxJapanese);

  let noSlabOver = Infinity, dial = 0, list = build(0, noSlabOver);
  // Too few cheap items for the slabs on the list: the biggest one steps off, then the next.
  for (let e = ev(list); e != null && e > rule.aimPct + DIAL_DRIFT; e = ev(list)) {
    const top = Math.max(0, ...list.filter((c) => c.kind === "slab").map((c) => c.v));
    if (!top) break;
    noSlabOver = top - 1;
    list = build(0, noSlabOver);
  }
  const keep = input.dial == null ? null : build(input.dial, noSlabOver);
  const keepEv = keep && ev(keep);
  if (keep && keepEv != null && Math.abs(keepEv - rule.aimPct) <= DIAL_DRIFT) { dial = input.dial!; list = keep; }
  else {
    let lo = 0, hi = DIAL_MAX, best = Math.abs((ev(list) ?? 0) - rule.aimPct);
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2, l = build(mid, noSlabOver), e = ev(l) ?? 0;
      if (Math.abs(e - rule.aimPct) < best) { best = Math.abs(e - rule.aimPct); dial = mid; list = l; }
      if (e < rule.aimPct) lo = mid; else hi = mid;
    }
  }

  const { tiers } = rule;
  const tierOf = (v: number) => { let t = 0; for (let i = 1; i < tiers.length; i++) if (v >= tiers[i].min) t = i; return tiers[t].name; };
  const kinds: Record<MixKind, number> = { card: 0, sealed: 0, slab: 0 };
  const counts: Record<string, number> = {};
  for (const c of list) { kinds[c.kind]++; counts[tierOf(c.v)] = (counts[tierOf(c.v)] ?? 0) + 1; }
  const ids = list.map((c) => c.id).sort();
  const chosen = new Set(ids);
  return {
    ids,
    added: ids.filter((id) => !on.has(id)),
    removed: [...on].filter((id) => !chosen.has(id)),
    evPct: ev(list),
    dial,
    jpPct: list.length ? (100 * list.filter((c) => c.jp).length) / list.length : 0,
    kinds,
    tiers: counts,
  };
}
