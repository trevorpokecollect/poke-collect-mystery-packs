// List packs (Trevor, Dec 23 2026: "one giant pool, packs only being a ruleset of which cards to display in their
// pools"; "Yes, Collector first").
//
// A list pack has no pool of its own. Its rules pick a list of copies from every single-card pool: the value range and
// tier mix, the EV aim, the Japanese cap, one copy per card, how many cards must be new each day, and how many packs may
// hold the same copy at once. An opening draws only from the published list. Copies never move: each one stays in its
// home pool (its packId) until somebody pulls it from any pack that can draw it, so a card can never be sold twice.
// pick-list.server.ts reads the cards, publishes each list as a numbered version and keeps it topped up.
//
// SITE_LIST_PACKS (Railway) = "collector:on,chase:staff": per pack, staff = staff accounts only, on = everyone; unset = no
// list packs.
// Pure data and helpers, no database.

import { leftLineup, returningPacks } from "../core/lineup";
import { MADNESS_ID, madnessMode } from "../core/madness";
import type { MixRule } from "./pick-mix";
import { MYTHIC } from "./tiers";

type Env = Record<string, string | undefined>;
export type ListMode = "off" | "staff" | "on";

export type ListTier = { name: string; pct: number; min: number };
export type ListRule = {
  /** Cards on the list. */
  size: number;
  /** EV the list is steered to (% of the list price), and the range it must stay inside. Internal only. */
  aimPct: number;
  loPct: number;
  hiPct: number;
  /** Card values (Cardbits) the list takes. */
  minBits: number;
  maxBits: number;
  /** Singles above this stay off the list (slabs in a Slab Invasion still go up to maxBits). */
  singleMaxBits?: number;
  /** The Mythic, a single or a Slab Invasion slab, is one no other pack on sale can draw (Trevor, Dec 27 2026: "Collector
   *  apparently is sharing its mythic"). */
  ownMythic?: boolean;
  /**
   * The list follows the stock instead of a set size (Trevor, Dec 26 2026: "Why is it capped at all?"): every different
   * eligible card but reservePct of them, so some can still change each morning, between min and max. `size` is the
   * fallback before the first count.
   */
  autoSize?: { min: number; max: number; reservePct: number };
  /** Tiers, lowest first: each one's share (%) of the list and its lowest card value. */
  tiers: ListTier[];
  /** At most this share (%) of the list is Japanese. */
  maxJapanesePct: number;
  /** Every morning this share (%) of the list should be cards that weren't on it the morning before, as far as stock allows. */
  newPerDayPct: number;
  /** At most this many packs on sale can hold the same copy at once, this one included. */
  maxPacks: number;
  /** Singles, booster packs and slabs together, several to a box (pick-mix.ts picks it instead). */
  mix?: MixRule;
};

export const LIST_RULES: Record<string, ListRule> = {
  collector: {
    // Trevor Dec 26 2026: 300 -> 400 cards ("I want all pools to be as big as possible"; tapped "400 cards").
    size: 400, aimPct: 97, loPct: 95, hiPct: 98.89, minBits: 600, maxBits: 40_000,
    // Trevor's tier ladder (Dec 10 2026: Common about 40%, Uncommon 25-30%, Rare = the pack price or better, Mythic from
    // 10x) with his Collector cutoffs (Dec 11: Epic 2,325, Legendary 4,000). One Mythic at a time.
    // Trevor Dec 26 2026 ("collector has way too big of a gap between its mythic and the legendaries. It needs more
    // legendaries and a less expensive mythic"): Legendary 2% -> 3% (about 12), Mythic from 10,000 (was 15,000) and a
    // single Mythic at most 15,000 (was up to 40,000, a 31,975 Charizard); Common 40 -> 38.92, Epic 8.67 -> 8.75.
    tiers: [
      { name: "Common", pct: 38.92, min: 0 },
      { name: "Uncommon", pct: 30, min: 1075 },
      { name: "Rare", pct: 19, min: 1500 },
      { name: "Epic", pct: 8.75, min: 2325 },
      { name: "Legendary", pct: 3, min: 4000 },
      { name: MYTHIC, pct: 0.33, min: 10_000 },
    ],
    singleMaxBits: 15_000,
    // Trevor Dec 27 2026: "Collector apparently is sharing its mythic, so we need to change that".
    ownMythic: true,
    maxJapanesePct: 40, newPerDayPct: 90, maxPacks: 2,
  },
  // Chase (Dec 24 2026): 6,000 Cardbits, worst card 40% of the price as at its launch. Its Dec 11 ladder (Common 40%,
  // Uncommon 31% from 3,825, Rare 20% from the pack price) with one Mythic on top. 150 cards, so most can change every
  // morning: the pools hold about 315 different cards in its range that sit in at most one other pack on sale.
  // Dec 26 2026 (Trevor, "Chase list longer"): 200, the most that still leaves about 60% new each morning with about 370
  // different cards in its range (Grail's cards now in Chase's own pool, plus Gold).
  chase: {
    // Dec 26 2026: cap 60,000 -> 75,000 so the Unlimited Shining Celebi (69,825) can be Chase's Mythic; not higher, so a far bigger card can't slip in.
    // Dec 26 2026 (Trevor: "Is Chase pack too low? Grail had over 300 cards"): 200 -> 250, and a card may sit in 3 packs (Gold + Crown + Chase), since Crown already holds most Gold cards up to 8,000. Mythic 0.4% keeps it to one at a time.
    // Dec 28 2026: Mythic 50,000-75,000 -> 40,000-82,500, so two graded slabs waiting in Drafts can follow the last one in range.
    size: 250, aimPct: 97, loPct: 95, hiPct: 98.89, minBits: 2400, maxBits: 82_500,
    // Trevor Dec 26 2026 (tapped "Yes, grow with stock (about 315 now)"): no set size; every eligible card but 10%.
    autoSize: { min: 250, max: 600, reservePct: 10 },
    tiers: [
      { name: "Common", pct: 40.27, min: 0 },
      { name: "Uncommon", pct: 30.67, min: 3825 },
      { name: "Rare", pct: 20, min: 6000 },
      { name: "Epic", pct: 5.33, min: 10_200 },
      { name: "Legendary", pct: 3.33, min: 20_000 },
      { name: MYTHIC, pct: 0.4, min: 40_000 },
    ],
    maxJapanesePct: 40, newPerDayPct: 90, maxPacks: 3,
  },
  // Madness Box (Trevor, Dec 27 2026: "one pack that shares every card, slab, and booster pack on the website and draws 5
  // cards at a time", "only shows up on Monday"). Later that day, on 1 box in 10 being worth its price: "too low for a break
  // even odds", then "the best combination to have better break even or better odds, EV at 102%, and having the most variety
  // possible in the box, and having no less than a 35% floor. You can pick the best price point for the box"; he picked $35.
  // 3,500 Cardbits for five items, so an item's share is 700: the tiers are the one ladder every pack is moving to (0.65x,
  // 1x, 1.5x, 2.5x, Mythic from 10x). Its value range is for this box only: selling a whole box back at 90% returns about
  // 92% of its price (95% with Pack Pass Ultimate), and never 100%, even where openings pause (hiPct + stopOver).
  // Which days it runs: core/madness.ts, not SITE_LIST_PACKS.
  [MADNESS_ID]: {
    size: 1000, aimPct: 102, loPct: 100, hiPct: 104, minBits: 100, maxBits: 15_000, singleMaxBits: 15_000,
    tiers: [
      { name: "Common", pct: 40, min: 0 },
      { name: "Uncommon", pct: 29, min: 455 },
      { name: "Rare", pct: 18, min: 700 },
      { name: "Epic", pct: 9, min: 1050 },
      { name: "Legendary", pct: 3.7, min: 1750 },
      { name: MYTHIC, pct: 0.3, min: 7000 },
    ],
    // It borrows for one day and never counts toward the other lists' own limits.
    maxJapanesePct: 60, newPerDayPct: 0, maxPacks: 99,
    mix: {
      items: 5, maxJapanese: 3, minBox: 1225, stopOver: 3,
      // Trevor, Dec 27 2026, after his test: "I do want more slabs in the box overall, and more booster packs", with "break even
      // or better to be 1/4 or 1/5 at the most". Slabs come first among the wins, up to 4,000 now: about 1 box in 3 has one. More
      // copies of each booster pack and one of each single: two booster packs and more in the average box.
      // Dec 28 2026: "there are a lot of slabs but not a lot of higher end singles". The slabs and singles up to 5,000 now share
      // the wins, 3 slabs to 2 singles: about 1 box in 5 has a slab, 1 in 7 a single worth 1,750 or more.
      bulk: { below: 770, english: 220, japanese: 120, sealedEach: 40, cardEach: 1 },
      wins: { lo: 1500, hi: 2310, boxes: 0.3, sealedEach: 20, cardEach: 2, slabs: { hi: 4000, count: 60, stock: 90 }, singles: { lo: 1750, hi: 5000, count: 40 } },
      bands: [
        { kind: "card", lo: 770, hi: 1500, each: 1 },
        { kind: "sealed", lo: 770, hi: 1500, each: 15 },
      ],
      hits: [
        // Trevor, Dec 28 2026, on a 40,500 Umbreon taking most of it: "it might make sense to have more mythics at lower price
        // points". So 7 or 8 of them, none over 15,000: about 1 box in 32 has one (it was 1 in 65).
        { lo: 13_000, hi: 15_001, share: 0.25, stock: 4, singles: true },
        { lo: 11_000, hi: 13_000, share: 0.25, stock: 4, singles: true },
        { lo: 7000, hi: 11_000, share: 0.5, stock: 20, singles: true },
      ],
      spare: { below: 300, share: 0.15 },
    },
  },
};

/** The lowest value of a list's Mythic tier. */
export const mythicMin = (rule: ListRule) => rule.tiers.find((t) => t.name === MYTHIC)?.min ?? Infinity;

/** Cards a list may take at all: in its value range, a single under singleMaxBits, in fewer than maxPacks other packs. */
export const listFits = (rule: ListRule, c: ListCard) =>
  c.v >= rule.minBits && c.v <= (c.slab ? rule.maxBits : Math.min(rule.maxBits, rule.singleMaxBits ?? Infinity)) && c.others < rule.maxPacks &&
  !(rule.ownMythic && c.others > 0 && c.v >= mythicMin(rule));

/** The list's size from the stock (autoSize), kept at `prev` unless it moved by AUTO_SIZE_STEP or more, so it doesn't churn. */
export const AUTO_SIZE_STEP = 5;
export function autoListSize(rule: ListRule, cards: readonly ListCard[], prev?: number | null) {
  const a = rule.autoSize;
  if (!a) return rule.size;
  const n = new Set(cards.filter((c) => !c.slab && listFits(rule, c)).map((c) => c.key)).size;
  const size = Math.max(a.min, Math.min(a.max, Math.floor((n * (100 - a.reservePct)) / 100)));
  return prev != null && Math.abs(size - prev) < AUTO_SIZE_STEP ? prev : size;
}

/** "on" counts from the pack's own return (until then its list stays staff only) to the day the lineup ends it. */
export function listMode(packId: string | null | undefined, env: Env = process.env, now = new Date()): ListMode {
  if (!packId || !LIST_RULES[packId]) return "off";
  if (packId === MADNESS_ID) return madnessMode(now, env);
  for (const part of (env.SITE_LIST_PACKS ?? "").split(/[;,]/)) {
    const [id, mode] = part.split(":").map((s) => s.trim().toLowerCase());
    if (id !== packId) continue;
    if (mode === "on") return returningPacks(now, env as NodeJS.ProcessEnv).has(packId) ? "staff" : leftLineup(packId, now, env as NodeJS.ProcessEnv) ? "off" : "on";
    return mode === "staff" ? "staff" : "off";
  }
  return "off";
}
/** Does this buyer draw the pack from its list? Staff-only packs stay on their own pool for everybody else. */
export const drawsFromList = (packId: string | null | undefined, staff: boolean, env: Env = process.env) => {
  const m = listMode(packId, env);
  return m === "on" || (m === "staff" && staff);
};
/** Pack ids with a list to keep (staff preview or live). */
export const listPackIds = (env: Env = process.env) => Object.keys(LIST_RULES).filter((id) => listMode(id, env) !== "off");
/** Is any pack drawing from a list for everyone? Switches the wording between <!--list:start--> and <!--list:end-->. */
export const listsLive = (env: Env = process.env) => Object.keys(LIST_RULES).some((id) => listMode(id, env) === "on");
export const withListCopy = (html: string, on = listsLive()) =>
  on ? html.replace(/<!--list:(start|end)-->/g, "") : html.replace(/<!--list:start-->[\s\S]*?<!--list:end-->/g, "");
/** List versions live beside the pool versions under their own name, so a home pool keeps its own numbering. */
export const listVersionId = (packId: string) => `list:${packId}`;

/** SITE_SLAB_EMPTY_MYTHIC="chase" (Trevor, Dec 27 2026: "Put that mythic in Chase now"): list packs whose empty Mythic spot
 *  takes the biggest free Mythic-value slab that fits, right away: outside a Slab Invasion too, and ahead of its wave. */
export const slabFillsMythic = (packId: string, env: Env = process.env) =>
  (env.SITE_SLAB_EMPTY_MYTHIC ?? "").split(",").some((x) => x.trim().toLowerCase() === packId);

export type ListCard = {
  id: string;
  /** Printing (same card = same key, any copy). */
  key: string;
  /** Card value in Cardbits. */
  v: number;
  jp: boolean;
  /** Other packs on sale that can draw this copy right now. */
  others: number;
  /** A graded slab, only while a Slab Invasion covers this pack (Dec 27 2026): it takes a single's place in its tier. */
  slab?: boolean;
  /** A slab named in a post or text for this wave: it gets its place before the bigger ones (SITE_SLAB_FIRST). */
  first?: boolean;
};

export type PickInput = {
  rule: ListRule;
  /** List price of the pack. */
  priceBits: number;
  /** Every pooled copy the list could take. */
  cards: readonly ListCard[];
  /** The list in force (ids; pulled copies simply aren't in `cards` any more). */
  current: readonly string[];
  /** When each printing was last on the list (ms). Missing = never. */
  seen: ReadonlyMap<string, number>;
  /** Printings on the list at the last morning change; null = not the morning change, only top up and steer. */
  yesterday: ReadonlySet<string> | null;
  now: number;
  /** The rules themselves changed: pick the whole list again instead of topping up the one in force. */
  repick?: boolean;
  /** Steer only when the EV is further than this from the aim (points). */
  driftPct?: number;
  rand?: () => number;
};
export type PickResult = { ids: string[]; added: string[]; removed: string[]; evPct: number | null; newPct: number | null; jpPct: number; tiers: Record<string, number> };

const HOUR = 3600_000;
/** The tier cutoffs shown and frozen on pulls. */
export const listTierRules = (rule: ListRule) => rule.tiers.map(({ name, min }) => ({ name, min }));

export function listEvPct(cards: readonly { v: number }[], priceBits: number) {
  return cards.length && priceBits > 0 ? (100 * cards.reduce((s, c) => s + c.v, 0)) / (cards.length * priceBits) : null;
}

/** Pick the list: keep what still fits, make room for new cards in the morning, fill each tier, then steer the EV. */
export function pickList(input: PickInput): PickResult {
  const { rule, priceBits, seen, now } = input;
  const { tiers } = rule;
  const rand = input.rand ?? Math.random;
  const tierOf = (v: number) => { let t = 0; for (let i = 1; i < tiers.length; i++) if (v >= tiers[i].min) t = i; return t; };
  const fits = input.cards.filter((c) => listFits(rule, c));
  const byId = new Map(fits.map((c) => [c.id, c]));
  const jitter = new Map(fits.map((c) => [c.id, rand()]));
  const maxJp = Math.floor((rule.size * rule.maxJapanesePct) / 100);

  const list = new Map<string, ListCard>(); // printing -> copy
  let jp = 0;
  const put = (c: ListCard) => { list.set(c.key, c); if (c.jp) jp++; };
  const drop = (c: ListCard) => { list.delete(c.key); if (c.jp) jp--; };
  const free = (c: ListCard) => !list.has(c.key) && (!c.jp || jp < maxJp);
  const count = (i: number) => [...list.values()].filter((c) => tierOf(c.v) === i).length;
  // One Mythic at a time, whatever the size (a list that grows with stock would otherwise reach two at 375 cards).
  const want = tiers.map((t) => { const n = Math.round((rule.size * t.pct) / 100); return t.name === MYTHIC ? Math.min(1, n) : n; });
  // Slab Invasion: slabs go on first, biggest first, each in a single's place in its own tier, so every tier keeps its
  // share of the list and the single Mythic spot can be a slab (Trevor, Dec 20 2026: "slabs replace the mythics").
  const slabTiers = new Set<number>();
  for (const c of fits.filter((x) => x.slab).sort((a, b) => Number(!!b.first) - Number(!!a.first) || b.v - a.v || (a.id < b.id ? -1 : 1))) {
    const i = tierOf(c.v);
    if (count(i) >= want[i] || !free(c)) continue;
    put(c);
    slabTiers.add(i);
  }
  // What each tier holds now: holding the value can leave a tier over its share, and that must not be undone (and done
  // again) at every check during an invasion.
  const had = tiers.map(() => 0);
  for (const id of input.current) { const c = byId.get(id); if (c) had[tierOf(c.v)]++; }
  for (const id of input.repick ? [] : input.current) {
    const c = byId.get(id);
    if (!c || c.slab || !free(c) || list.size >= rule.size) continue;
    const i = tierOf(c.v);
    if (slabTiers.has(i) && count(i) >= Math.max(want[i], had[i])) continue; // a slab has this single's place
    put(c);
  }
  const before = new Set(input.current);

  // Hours since the printing was last on the list; a card that was never on it is the freshest.
  const rest = (c: ListCard) => { const s = seen.get(c.key); return s == null ? Infinity : (now - s) / HOUR; };
  const isNew = (c: ListCard) => !input.yesterday || !input.yesterday.has(c.key);

  // Morning: cards that were here yesterday leave until enough of the list can be new, as long as others can replace them.
  if (input.yesterday) {
    const quota = Math.ceil((rule.size * rule.newPerDayPct) / 100);
    const stay = rule.size - quota;
    tiers.forEach((t, i) => {
      const old = [...list.values()].filter((c) => !c.slab && tierOf(c.v) === i && !isNew(c));
      const keep = Math.round((stay * t.pct) / 100);
      const spare = fits.filter((c) => !c.slab && tierOf(c.v) === i && !list.has(c.key) && isNew(c)).length;
      old.sort((a, b) => jitter.get(a.id)! - jitter.get(b.id)!).slice(0, Math.max(0, Math.min(old.length - keep, spare))).forEach(drop);
    });
  }

  // Fill each tier with the cards that have been away longest. A tier that runs short is made up from its neighbours.
  const queues = tiers.map((_, i) =>
    fits.filter((c) => !c.slab && tierOf(c.v) === i).sort((a, b) => {
      const ra = rest(a), rb = rest(b);
      // Anything away for a week counts as new again; the order among those is random, so mornings don't repeat.
      const da = ra >= 168 ? 168 : Math.floor(ra / 6) * 6, db = rb >= 168 ? 168 : Math.floor(rb / 6) * 6;
      return db - da || jitter.get(a.id)! - jitter.get(b.id)!;
    }),
  );
  // The list never holds more Mythics than its share, however short another tier runs.
  const full = (i: number) => tiers[i].name === MYTHIC && count(i) >= want[i];
  const take = (i: number) => { const c = full(i) ? undefined : queues[i].find(free); if (c) put(c); return !!c; };
  for (let i = tiers.length - 1; i >= 0; i--) for (let n = count(i); n < want[i] && list.size < rule.size; n++) if (!take(i)) break;
  const mid = tiers.map((t, i) => (i + 1 < tiers.length ? (Math.max(t.min, rule.minBits) + tiers[i + 1].min) / 2 : t.min * 1.6));
  while (list.size < rule.size) {
    const sum = [...list.values()].reduce((s, c) => s + c.v, 0);
    const need = ((rule.aimPct / 100) * priceBits * rule.size - sum) / (rule.size - list.size);
    const order = tiers.map((_, i) => i).sort((a, b) => Math.abs(mid[a] - need) - Math.abs(mid[b] - need));
    if (!order.some(take)) break;
  }

  // Steer the EV to the aim with the fewest swaps, inside a tier first. Freshly added cards are swapped before older ones.
  const tol = 0.25;
  const ev = listEvPct([...list.values()], priceBits);
  const steer = ev != null && Math.abs(ev - rule.aimPct) > (input.driftPct ?? tol);
  for (let step = 0; steer && step < 300 && list.size; step++) {
    const on = [...list.values()];
    const delta = (rule.aimPct / 100) * priceBits * on.length - on.reduce((s, c) => s + c.v, 0);
    if (Math.abs(delta) <= (tol / 100) * priceBits * on.length) break;
    const scale = priceBits;
    let best: { x: ListCard; y: ListCard; score: number } | undefined;
    const pool = fits.filter((c) => !c.slab && !list.has(c.key));
    const noMore = tiers.map((_, i) => full(i));
    // Singles make room for the slabs; a slab only gives its place back when no single can bring the EV in.
    for (const [sameTier, slab] of [[true, false], [false, false], [true, true], [false, true]]) {
      for (const x of on) {
        if (!!x.slab !== slab || x.first) continue;
        const tx = tierOf(x.v);
        const cost = before.has(x.id) ? 0.35 : 0;
        for (const y of pool) {
          const dv = y.v - x.v;
          if (Math.sign(dv) !== Math.sign(delta)) continue;
          const ty = tierOf(y.v);
          if (sameTier ? ty !== tx : Math.abs(ty - tx) !== 1 || noMore[ty]) continue;
          if (y.jp && !x.jp && jp >= maxJp) continue;
          const left = Math.abs(delta - dv);
          if (left >= Math.abs(delta)) continue;
          const r = rest(y);
          const stale = r >= 72 ? 0 : r >= 24 ? 0.2 : 0.6;
          const score = left / scale + cost + stale + (input.yesterday && isNew(x) && !isNew(y) ? 3 : 0);
          if (!best || score < best.score) best = { x, y, score };
        }
      }
      if (best) break;
    }
    const swap = best as { x: ListCard; y: ListCard } | undefined; // TypeScript can't see the loops assign it
    if (!swap) break;
    drop(swap.x);
    put(swap.y);
  }

  const final = [...list.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const ids = final.map((c) => c.id);
  const chosen = new Set(ids);
  const counts: Record<string, number> = {};
  for (const c of final) { const n = tiers[tierOf(c.v)].name; counts[n] = (counts[n] ?? 0) + 1; }
  return {
    ids,
    added: ids.filter((id) => !before.has(id)),
    removed: [...before].filter((id) => !chosen.has(id)),
    evPct: listEvPct(final, priceBits),
    newPct: input.yesterday && final.length ? (100 * final.filter(isNew).length) / final.length : null,
    jpPct: final.length ? (100 * jp) / final.length : 0,
    tiers: counts,
  };
}
