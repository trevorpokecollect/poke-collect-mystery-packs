// Mixed list packs: the Madness Box (Trevor, Dec 27 2026: "one pack that shares every card, slab, and booster pack on the
// website and draws 5 cards at a time"; "We can have the lowest item be $1 but we would need a failsafe to where it would
// have to pull a minimum $11 value overall"; later that day "the best combination to have better break even or better odds,
// EV at 102%, and having the most variety possible in the box, and having no less than a 35% floor").
//
// Like every list pack (pick-list.ts) it holds no cards of its own rules' making: the rules pick a list of copies from the
// packs on sale, and an opening draws only from that list. What is different: five items per box, singles and booster packs
// and slabs together, and many copies of one product may be on the list at once (a box still never holds two of the same).
//
// Every item is worth at least minBits, and a box at least minBox: the draw never gives one under it (fair.server.ts rule 4).
// The bulk is singles and booster packs, a few copies of as many different ones as there are. On top come the wins: items big
// enough to make a box worth its price, as many as it takes for a set share of the boxes. What both leave of the box's value
// goes to a few big hits, as big as it allows, and one dial fills up the rest with in-between items, so the box's exact value
// (its five items at the odds the draw really uses) sits at the aim. As cheap items run out the next cheapest take their place.
// Pure data and helpers, no database.
import { belowCount, belowTable, belowWorth } from "../play/draw-floor";
import type { ListRule } from "./pick-list";

export type MixKind = "card" | "sealed" | "slab";
export type MixBand = {
  kind: "card" | "sealed";
  /** Item values: lo and up, below hi. */
  lo: number;
  hi: number;
  /** Copies of one product or printing at most. */
  each: number;
  /** Items in this band at dial 1; missing = every product, up to `each` copies. */
  count?: number;
};
export type MixRule = {
  /** Items in one box, all different. */
  items: number;
  /** Japanese items in one box at most (SitePack.maxJapanese says the same to the draw). */
  maxJapanese: number;
  /** A box's five items add up to at least this many Cardbits (SitePack.minBoxBits says the same to the draw: rule 4). */
  minBox: number;
  /**
   * The bulk: everything below `below`, and past it the next cheapest until there are at least this many English and this
   * many Japanese items. At most maxJapanese items of a box are Japanese, so the English ones run out first.
   */
  bulk: { below: number; english: number; japanese: number; sealedEach: number; cardEach: number };
  /**
   * Sealed products that aren't a single booster pack (MixCard.product): tins, blisters, bundles, Elite Trainer Boxes. The box
   * keeps up to `each` of every one worth `lo` up to `hi` in its own pool, `stock` in all. The small ones (over the bulk's
   * limit, up to `small.hi`) join the bulk, up to `small.count` and `small.each` of one product; bigger ones are wins and hits.
   */
  products?: { lo: number; hi: number; each: number; stock: number; small: { hi: number; count: number; each: number } };
  /**
   * The wins (Trevor, Dec 27 2026, on a box worth its price 1 time in 10: "that's too low for a break even odds. How should
   * we fix that?"): as many items from `lo` up to `hi` as it takes for at least `boxes` of the boxes to be worth the price
   * or more, up to `count` graded slabs (worth up to their own `hi`) and `singles` first. They come before the big hits, which get
   * what is left.
   */
  wins: {
    lo: number;
    hi: number;
    boxes: number;
    sealedEach: number;
    cardEach: number;
    /** `stock` = slabs of this range kept in the box's own pool to choose from. */
    slabs: { hi: number; count: number; stock: number };
    /** Singles from `lo` up to `hi` that come in turn with the slabs, up to `count`, one of each printing. */
    singles?: { lo: number; hi: number; count: number };
    /**
     * Sealed products from `lo` up to `hi` that come in turn with them too, up to `count`: tins, bundles, Elite Trainer Boxes
     * (MixCard.product) first, then up to `packs` bigger booster packs, one of each. At most `each` of one product.
     */
    sealed?: { lo: number; hi: number; count: number; each: number; packs: number };
  };
  /** The better items the dial adds on top. */
  bands: MixBand[];
  /**
   * The big hits, biggest first. What the bulk leaves of the box's value (the room) goes to them: each range spends its
   * `share` of the room on the biggest items it can carry at the odds the draw gives them, and what it can't spend goes to
   * the next one. So the hits are as big as the cheap items on the list allow, and get smaller by themselves as those run
   * out. Graded slabs, and singles where `singles` says so.
   */
  hits: { lo: number; hi: number; share: number; singles?: boolean; /** Sealed products too (never a single booster pack); this many of them take their place before the slabs, 0 = after them. */ products?: number; /** Slabs of this range kept in the box's own pool to choose from. */ stock: number }[];
  /**
   * Cheap singles are what Booster, Pixel and Sapphire are made of: of the singles below `below` a home pack lends at most
   * this share, so at most that many are on the list at once. A small pack (MixCard.small) lends that share of all its singles.
   */
  spare: { below: number; share: number };
  /** Openings pause when the box's value is this many points over the top of its range. */
  stopOver: number;
};

/** `home` = the pack whose pool lends it; `small` = that pool is small and needs its better singles too (Pixel, Sapphire, Crown);
 *  `product` = a sealed item that isn't a single booster pack. */
export type MixCard = { id: string; key: string; v: number; jp: boolean; kind: MixKind; home?: string; small?: boolean; product?: boolean };
export type MixInput = {
  rule: ListRule & { mix: MixRule };
  priceBits: number;
  cards: readonly MixCard[];
  current: readonly string[];
  /** The dial last time: kept while it still lands near the aim, so the list doesn't churn. */
  dial?: number | null;
  rand?: () => number;
};
export type MixResult = { ids: string[]; added: string[]; removed: string[]; evPct: number | null; dial: number; jpPct: number; kinds: Record<MixKind, number>; tiers: Record<string, number>; /** Share of boxes worth the price or more. */ evenPct: number | null };

/**
 * A box's value (% of its price) at the draw's own odds: every set of `k` different printings with at most `maxJp` Japanese
 * ones, worth at least `minBox` together, is equally likely. Same answer as restock.server.ts exactEvPct, in plain numbers so
 * the dial can try many lists.
 * `one` / `oneJp` = the chance a box holds one more item with a single copy on the list that is worth the minimum by itself
 * (a slab), English or Japanese. `pass` = the share of picks at or over the minimum the first time (the others are picked again).
 */
export function mixOdds(cards: readonly { key: string; v: number; jp: boolean }[], priceBits: number, k: number, maxJp: number, minBox = 0) {
  const groups = new Map<string, { copies: number[]; sum: number; capped: boolean }>();
  for (const c of cards) {
    const g = groups.get(c.key);
    if (g) { g.copies.push(c.v); g.sum += c.v; } else groups.set(c.key, { copies: [c.v], sum: c.v, capped: c.jp });
  }
  const m = Math.min(maxJp, k);
  // ways[r][s] = ways to pick r different printings, s of them Japanese.
  const ways = Array.from({ length: k + 1 }, () => new Array<number>(m + 1).fill(0));
  ways[0][0] = 1;
  for (const g of groups.values()) for (let r = k; r >= 1; r--) for (let s = m; s >= (g.capped ? 1 : 0); s--) ways[r][s] += g.copies.length * ways[r - 1][s - (g.capped ? 1 : 0)];
  const every = ways[k].reduce((a, x) => a + x, 0);
  if (!(every > 0) || !(priceBits > 0)) return null;
  // Boxes under the minimum never come out: count them and take them off.
  const under = minBox > 0 ? belowTable([...groups.values()], k, maxJp, minBox) : null;
  const total = every - (under ? belowCount(under) : 0);
  if (!(total > 0)) return null;
  let value = 0;
  for (const g of groups.values()) {
    // The same count without this printing: divide it back out.
    const f = g.capped ? 1 : 0;
    const out = Array.from({ length: k }, () => new Array<number>(m + 1).fill(0));
    out[0][0] = 1;
    for (let r = 1; r < k; r++) for (let s = 0; s <= m; s++) out[r][s] = ways[r][s] - (s >= f ? g.copies.length * out[r - 1][s - f] : 0);
    let rest = 0;
    for (let s = 0; s + f <= m; s++) rest += out[k - 1][s];
    value += g.sum * (rest / total);
  }
  if (under) value -= belowWorth(under) / total;
  return { evPct: (100 * value) / priceBits, one: ways[k - 1].reduce((a, x) => a + x, 0) / total, oneJp: ways[k - 1].reduce((a, x, i) => a + (i < m ? x : 0), 0) / total, pass: total / every, every };
}
export const mixEvPct = (cards: readonly { key: string; v: number; jp: boolean }[], priceBits: number, k: number, maxJp: number, minBox = 0) => mixOdds(cards, priceBits, k, maxJp, minBox)?.evPct ?? null;

/** Values this coarse are plenty to count wins with, and many times as fast. */
const WIN_STEP = 25;
/** The share of boxes worth at least `goal`, at the draw's own odds. */
export function shareOver(cards: readonly { key: string; v: number; jp: boolean }[], k: number, maxJp: number, minBox: number, goal: number) {
  const o = mixOdds(cards, 100, k, maxJp, minBox);
  if (!o) return null;
  const groups = new Map<string, { copies: number[]; capped: boolean }>();
  for (const c of cards) {
    const v = Math.round(c.v / WIN_STEP), g = groups.get(c.key);
    if (g) g.copies.push(v); else groups.set(c.key, { copies: [v], capped: c.jp });
  }
  const g = [...groups.values()], under = (x: number) => (x > 0 ? belowCount(belowTable(g, k, maxJp, Math.round(x / WIN_STEP))) : 0);
  const out = under(minBox);
  return 1 - (under(goal) - out) / (o.every - out);
}

const DIAL_MAX = 3;
/** Keep the dial while the value is this close to the aim (points). */
const DIAL_DRIFT = 1;
/** A hit already on the list stays until it costs this much of what its range can spend. */
const KEEP_OVER = 1.15;

export function pickMix(input: MixInput): MixResult {
  const { rule, priceBits } = input;
  const { mix } = rule;
  const rand = input.rand ?? Math.random;
  const on = new Set(input.current);
  const cards = input.cards.filter((c) => c.v >= rule.minBits && c.v <= (c.kind === "slab" ? rule.maxBits : Math.min(rule.maxBits, rule.singleMaxBits ?? Infinity)));
  // Copies already on the list keep their place; the others come in random order.
  const shuffled = cards.map((c) => ({ c, o: (on.has(c.id) ? 0 : 1) + rand() * 0.999 })).sort((a, b) => a.o - b.o).map((x) => x.c);
  // Each home pack lends only its share of cheap singles, a small one of all its singles.
  const cheap = (c: MixCard) => c.kind === "card" && (c.v < mix.spare.below || !!c.small), lends = new Map<string, number>();
  for (const c of cards) if (cheap(c)) lends.set(c.home ?? "", (lends.get(c.home ?? "") ?? 0) + mix.spare.share);
  const order = shuffled.filter((c) => {
    if (!cheap(c)) return true;
    const left = lends.get(c.home ?? "")!;
    if (left < 1) return false;
    lends.set(c.home ?? "", left - 1);
    return true;
  });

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
  /** One of each product first, then second copies, up to `count`. */
  const inTurn = (fits: readonly MixCard[], each: number, count: number) => {
    const out: MixCard[] = [], lists = new Map<string, MixCard[]>();
    for (const c of fits) { const l = lists.get(c.key); if (l) l.push(c); else lists.set(c.key, [c]); }
    for (let i = 0; i < each; i++) for (const l of lists.values()) if (l[i] && out.length < count) out.push(l[i]);
    return out;
  };
  const small = mix.products?.small;
  if (small) bulk.push(...inTurn(order.filter((c) => c.product && c.v >= mix.bulk.below && c.v < small.hi && !bulk.includes(c)), small.each, small.count));
  const inBulk = new Set(bulk.map((c) => c.id));
  const bands = mix.bands.map((b) => {
    const byKey = new Map<string, MixCard[]>();
    for (const c of order) {
      // A small tin or blister past its count in the bulk isn't added again here.
      if (c.kind !== b.kind || c.v < b.lo || c.v >= b.hi || inBulk.has(c.id) || (small && c.product && c.v < small.hi)) continue;
      const l = byKey.get(c.key);
      if (l) l.push(c); else byKey.set(c.key, [c]);
    }
    return { b, lists: [...byKey.values()] };
  });
  const ev = (list: readonly MixCard[]) => mixOdds(list, priceBits, mix.items, mix.maxJapanese, mix.minBox);

  // The wins, on top of the bulk: the fewest that reach their share of boxes.
  const winSlabs: MixCard[] = [], slabKeys = new Set<string>();
  for (const c of order) if (c.kind === "slab" && c.v >= mix.wins.lo && c.v < mix.wins.slabs.hi && winSlabs.length < mix.wins.slabs.count && !slabKeys.has(c.key)) { slabKeys.add(c.key); winSlabs.push(c); }
  // Higher singles join right along with them (Trevor, Dec 28 2026: "there are a lot of slabs but not a lot of higher end singles").
  const winSingles: MixCard[] = [], winCopies = new Map<string, number>(), big = mix.wins.singles;
  if (big) for (const c of order) if (c.kind === "card" && c.v >= big.lo && c.v < big.hi && winSingles.length < big.count && !winCopies.has(c.key) && !inBulk.has(c.id)) { winCopies.set(c.key, 1); winSingles.push(c); }
  // And sealed products (Trevor, Dec 28 2026: "other sealed products etc", "we can set it up for next week"): one of each first.
  const ws = mix.wins.sealed, winSealed: MixCard[] = [];
  if (ws) {
    const fits = order.filter((c) => c.kind === "sealed" && c.v >= ws.lo && c.v < ws.hi && !inBulk.has(c.id));
    winSealed.push(...inTurn(fits.filter((c) => c.product), ws.each, ws.count));
    winSealed.push(...inTurn(fits.filter((c) => !c.product), 1, Math.min(ws.packs, ws.count - winSealed.length)));
    for (const c of winSealed) winCopies.set(c.key, (winCopies.get(c.key) ?? 0) + 1);
  }
  // Evenly mixed, so when fewer wins are enough every kind keeps its part.
  const spread = (l: MixCard[]) => l.map((c, i) => ({ c, at: (i + 0.5) / l.length }));
  const winPool = [...spread(winSlabs), ...spread(winSingles), ...spread(winSealed)].sort((x, y) => x.at - y.at).map((x) => x.c), early = new Set(winPool.map((c) => c.id));
  for (const c of order) {
    if (early.has(c.id)) continue;
    const had = winCopies.get(c.key) ?? 0;
    if (c.kind === "slab" || c.v < mix.wins.lo || c.v >= mix.wins.hi || inBulk.has(c.id) || had >= (c.kind === "sealed" ? mix.wins.sealedEach : mix.wins.cardEach)) continue;
    winCopies.set(c.key, had + 1);
    winPool.push(c);
  }
  const fewestWins = (hits: readonly MixCard[], most: number) => {
    let lo = 0, hi = most;
    while (lo < hi) {
      const n = (lo + hi) >> 1;
      if ((shareOver([...bulk, ...winPool.slice(0, n), ...hits], mix.items, mix.maxJapanese, mix.minBox, priceBits) ?? 0) >= mix.wins.boxes) hi = n; else lo = n + 1;
    }
    return lo;
  };
  let wins = winPool.slice(0, fewestWins([], winPool.length));

  // The hits, with what bulk and wins leave. One more copy with value v costs a box about (v - what it stands in for) x its chance.
  const base = ev([...bulk, ...wins]), top: MixCard[] = [];
  if (base) {
    const usual = (jp: boolean) => { const l = bulk.filter((c) => c.jp === jp); return l.length ? l.reduce((t, c) => t + c.v, 0) / l.length : 0; };
    const stands = { en: usual(false), jp: usual(true) };
    const cost = (c: MixCard) => (c.v - (c.jp ? stands.jp : stands.en)) * (c.jp ? base.oneJp : base.one);
    const room = Math.max(0, ((rule.aimPct - base.evPct) / 100) * priceBits), used = new Set<string>([...slabKeys, ...winSingles.map((c) => c.key)]);
    let left = 0;
    // Hits on the list stay (below), except the first time there are slabs: those get their pick first.
    const stays = cards.some((c) => c.kind === "slab" && on.has(c.id)) || !cards.some((c) => c.kind === "slab") ? on : new Set<string>();
    for (const h of mix.hits) {
      left += h.share * room;
      const fits = order.filter((c) => c.v >= h.lo && c.v < h.hi && (c.kind === "slab" || (h.singles && c.kind === "card") || (h.products != null && c.product)));
      // The ones on the list stay while they (nearly) fit; then the biggest that do, slabs before singles.
      fits.sort((x, y) => Number(stays.has(y.id)) - Number(stays.has(x.id)) || Number(y.kind === "slab") - Number(x.kind === "slab") || y.v - x.v);
      const take = (c: MixCard) => {
        const price = cost(c);
        if (used.has(c.key) || price > left * (stays.has(c.id) ? KEEP_OVER : 1)) return false;
        used.add(c.key);
        top.push(c);
        left -= price;
        return true;
      };
      // A few Elite Trainer Boxes and the like come first: there are always enough slabs to take every place.
      let first = h.products ?? 0;
      for (const c of fits) if (first && c.product && take(c)) first--;
      for (const c of fits) take(c);
    }
  }
  // A box with a hit in it is a win too.
  if (top.length) wins = wins.slice(0, fewestWins(top, wins.length));

  // Each band in the order it joins: one copy of every printing first, then second copies. The dial counts items, not whole
  // rounds of them, so the value moves in small steps and lands on the aim even when a band is most of what is left.
  const turns = bands.map(({ b, lists }) => {
    const most = b.count == null ? Math.ceil(b.each * DIAL_MAX) : b.each, inOrder: MixCard[] = [];
    for (let i = 0; i < most; i++) for (const l of lists) if (l[i]) inOrder.push(l[i]);
    return { inOrder, full: b.count ?? lists.reduce((t, l) => t + Math.min(l.length, b.each), 0) };
  });
  const build = (dial: number) => {
    const out: MixCard[] = [...bulk, ...wins, ...top], has = new Set(out.map((c) => c.id));
    for (const { inOrder, full } of turns) out.push(...inOrder.slice(0, Math.round(full * dial)).filter((c) => !has.has(c.id)));
    return out;
  };

  let dial = 0, list = build(0);
  // Rounding or a value that moved: over the aim, the smallest hits step off first, then the wins.
  for (let e = ev(list)?.evPct; e != null && e > rule.aimPct + DIAL_DRIFT && (top.length || wins.length); e = ev(list)?.evPct) {
    if (top.length) top.pop(); else wins = wins.slice(0, Math.max(0, wins.length - 5));
    list = build(0);
  }
  const keep = input.dial == null ? null : build(input.dial);
  const keepEv = keep && ev(keep)?.evPct;
  if (keep && keepEv != null && Math.abs(keepEv - rule.aimPct) <= DIAL_DRIFT) { dial = input.dial!; list = keep; }
  else {
    let lo = 0, hi = DIAL_MAX, best = Math.abs((ev(list)?.evPct ?? 0) - rule.aimPct);
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2, l = build(mid), e = ev(l)?.evPct ?? 0;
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
    evPct: ev(list)?.evPct ?? null,
    dial,
    jpPct: list.length ? (100 * list.filter((c) => c.jp).length) / list.length : 0,
    kinds,
    tiers: counts,
    evenPct: shareOver(list, mix.items, mix.maxJapanese, mix.minBox, priceBits),
  };
}
