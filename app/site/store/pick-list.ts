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
import { FRIDAY_ID, fridayMode } from "../core/friday";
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
  /** The graded slabs that always sit in the pools (Trevor, Dec 21 2026) can be on this list at any time, not only during a Slab Invasion. */
  slabsAlways?: boolean;
  /** Only the graded slabs in this pack's own pool can be on its list at any time (Sapphire, Dec 31 2026): the other packs'
   *  slabs would fill every Legendary place of a small, cheap list. */
  slabsOwn?: boolean;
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
  /** Copies of the same card the list may hold (1 when left out: every card on it is different). */
  copies?: number;
  /** On the shared ladder below: cutoffs follow the pack price, one Mythic per LADDER_MYTHIC_EVERY cards. */
  ladder?: { fromX: number };
};

// One tier ladder for every one-card pack (Trevor, Dec 26 2026: "Each pack should have a consistent slope of tier values
// and percentages"; tapped "Yes, one ladder for every pack"). Each tier starts at the same multiple of the pack price and
// has the same share, so a price change moves the cutoffs with it.
export const LADDER = [
  { name: "Common", x: 0, pct: 40 },
  { name: "Uncommon", x: 0.65, pct: 29 },
  { name: "Rare", x: 1, pct: 18 },
  { name: "Epic", x: 1.5, pct: 9 },
  { name: "Legendary", x: 2.5, pct: 3.7 },
  { name: MYTHIC, x: 10, pct: 0.3 },
];
/** No card on a ladder list is worth more than this many times the pack price. */
export const LADDER_TOP_X = 20;
/** One Mythic for this many cards on the list, at least one. */
export const LADDER_MYTHIC_EVERY = 300;
/** The Mythics together stay under this share (%) of the list's value. The first one may always be up to 1.5x the Mythic cutoff (Trevor, Dec 17 2026). */
export const LADDER_MYTHIC_VALUE_PCT = 5;
const FIRST_MYTHIC_X = 1.5;
/** A Mythic already on the list stays until this share (%) of its value, so one or two pulls don't take it off: on Jan 1 2027
 *  Crown's Detective Pikachu came and went 16 times as the list moved around the limit, with nobody pulling it. */
export const LADDER_MYTHIC_KEEP_PCT = 7.5;

/** Cutoff in Cardbits: the multiple of the price, to the nearest 5 (230 for 0.65 x 350). */
const cutoff = (priceBits: number, x: number) => Math.round((priceBits * x) / 5) * 5;
export const ladderTiers = (priceBits: number): ListTier[] => LADDER.map(({ name, x, pct }) => ({ name, pct, min: cutoff(priceBits, x) }));
/** `fromX` = the cheapest card on the list, as a multiple of the price. */
function ladderRule(priceBits: number, r: { size: number; fromX: number; maxJapanesePct: number; slabsAlways?: boolean; slabsOwn?: boolean }): ListRule {
  return {
    size: r.size, aimPct: 97, loPct: 95, hiPct: 98.89, minBits: cutoff(priceBits, r.fromX), maxBits: cutoff(priceBits, LADDER_TOP_X),
    tiers: ladderTiers(priceBits), maxJapanesePct: r.maxJapanesePct, newPerDayPct: 90, maxPacks: 3, copies: 3, ladder: { fromX: r.fromX }, ...(r.slabsAlways ? { slabsAlways: true } : {}), ...(r.slabsOwn ? { slabsOwn: true } : {}),
    // As big as the stock allows (Trevor, Dec 26 2026: "I want all pools to be as big as possible") while every tier keeps its share.
    autoSize: { min: 100, max: 900, reservePct: 10 },
  };
}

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
    // Dec 29 2026: 2 -> 3 packs, the same as every other list. When Crown began to draw from a list of about 750 cards, most
    // cards between 1,000 and 2,300 were then in their own pack and Crown, and Collector filled up with Commons (39% -> 53%).
    maxJapanesePct: 40, newPerDayPct: 90, maxPacks: 3,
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
    // Jan 1 2027: 250 -> 150 at least. Held at 250 with too few cheap cards in stock, the list filled up with Epics (14%) and
    // then gave up every Legendary and the Mythic to hold its value.
    autoSize: { min: 150, max: 600, reservePct: 10 },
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
      // Dec 28 2026, for the next Monday ("other sealed products etc", "we can set it up for next week"): tins, blisters, bundles and
      // Elite Trainer Boxes from Drafts, up to 5 of each. The small ones join the bulk, the bigger ones the wins and the hits.
      products: { lo: 300, hi: 15_001, each: 5, stock: 150, small: { hi: 1500, count: 18, each: 3 } },
      wins: { lo: 1500, hi: 2310, boxes: 0.3, sealedEach: 20, cardEach: 2, slabs: { hi: 4000, count: 60, stock: 90 }, singles: { lo: 1750, hi: 5000, count: 40 }, sealed: { lo: 1500, hi: 7000, count: 16, each: 5, packs: 6 } },
      bands: [
        { kind: "card", lo: 770, hi: 1500, each: 1 },
        { kind: "sealed", lo: 770, hi: 1500, each: 15 },
      ],
      hits: [
        // Trevor, Dec 28 2026, on a 40,500 Umbreon taking most of it: "it might make sense to have more mythics at lower price
        // points". So 7 or 8 of them, none over 15,000: about 1 box in 32 has one (it was 1 in 65).
        // One or two of them are sealed products when there are some: an Elite Trainer Box, a bigger collection.
        { lo: 13_000, hi: 15_001, share: 0.25, stock: 4, singles: true, products: 0 },
        { lo: 11_000, hi: 13_000, share: 0.25, stock: 4, singles: true, products: 1 },
        { lo: 7000, hi: 11_000, share: 0.5, stock: 20, singles: true, products: 1 },
      ],
      spare: { below: 300, share: 0.15 },
    },
  },
  // Friday Five (Trevor, Dec 30 2026: "a pack that worked like madness where it draws from every pack and is 2500 cardbits
  // instead, with a 1100 floor"; he picked "102% value, 1,100 floor"). Five singles, so a card's share is 500 and the tiers
  // are the ladder at that. Which days it runs: core/friday.ts, not SITE_LIST_PACKS.
  [FRIDAY_ID]: {
    size: 400, aimPct: 102, loPct: 100, hiPct: 104, minBits: 100, maxBits: 15_000, singleMaxBits: 15_000,
    // Cutoffs that give this list the shares of the ladder (about 41 / 26 / 20 / 8 / 4.6 / 0.6 on Dec 30's cards).
    tiers: [
      { name: "Common", pct: 40, min: 0 },
      { name: "Uncommon", pct: 29, min: 300 },
      { name: "Rare", pct: 18, min: 450 },
      { name: "Epic", pct: 9, min: 750 },
      { name: "Legendary", pct: 3.7, min: 1250 },
      { name: MYTHIC, pct: 0.3, min: 5000 },
    ],
    maxJapanesePct: 60, newPerDayPct: 0, maxPacks: 99,
    mix: {
      items: 5, maxJapanese: 3, minBox: 1100, stopOver: 3,
      bulk: { below: 500, english: 150, japanese: 80, sealedEach: 0, cardEach: 1 },
      wins: { lo: 1250, hi: 2500, boxes: 0.28, sealedEach: 0, cardEach: 1, slabs: { hi: 0, count: 0, stock: 0 } },
      bands: [{ kind: "card", lo: 500, hi: 1250, each: 1 }],
      hits: [
        { lo: 10_000, hi: 15_001, share: 0.3, stock: 0, singles: true },
        { lo: 5000, hi: 10_000, share: 0.4, stock: 0, singles: true },
        { lo: 2500, hi: 5000, share: 0.3, stock: 0, singles: true },
      ],
      spare: { below: 325, share: 0.3 },
    },
  },
  // On the ladder (Trevor, Dec 26 2026). Each one is switched on by itself in SITE_LIST_PACKS, staff first, with his OK.
  // Sizes are what each pack held that night; the cheapest card and the Japanese limits are the packs' own from before.
  crown: ladderRule(2500, { size: 660, fromX: 0.36, maxJapanesePct: 40, slabsAlways: true }),
  // Emerald (Trevor, Jan 1 2027, in Collector's place; "favorites is too niche ... it would sell out way too fast", then he
  // tapped "1,500, every kind of card"): any single of any era, English and Japanese, as many as the ladder allows. Singles only, like Collector.
  emerald: ladderRule(1500, { size: 600, fromX: 0.4, maxJapanesePct: 40 }),
  ember: ladderRule(1000, { size: 450, fromX: 0.3, maxJapanesePct: 100, slabsAlways: true }),
  pixel: ladderRule(400, { size: 540, fromX: 0.25, maxJapanesePct: 60 }),
  sapphire: ladderRule(350, { size: 310, fromX: 100 / 350, maxJapanesePct: 0, slabsOwn: true }),
  gold: ladderRule(3500, { size: 540, fromX: 1500 / 3500, maxJapanesePct: 50, slabsAlways: true }),
  cobalt: ladderRule(1000, { size: 880, fromX: 0.3, maxJapanesePct: 0, slabsAlways: true }),
};

/** The lowest value of a list's Mythic tier. */
export const mythicMin = (rule: ListRule) => rule.tiers.find((t) => t.name === MYTHIC)?.min ?? Infinity;

/** Cards a list may take at all: in its value range, a single under singleMaxBits, in fewer than maxPacks other packs, and
 *  never another pack's Mythic. */
export const listFits = (rule: ListRule, c: ListCard) =>
  c.v >= rule.minBits && c.v <= (c.slab ? rule.maxBits : Math.min(rule.maxBits, rule.singleMaxBits ?? Infinity)) && c.others < rule.maxPacks &&
  !c.chaseOf && !(rule.ownMythic && c.others > 0 && c.v >= mythicMin(rule));

/** The list's size from the stock (autoSize), kept at `prev` unless it moved by AUTO_SIZE_STEP or more, so it doesn't churn. */
export const AUTO_SIZE_STEP = 5;
export function autoListSize(rule: ListRule, cards: readonly ListCard[], prev?: number | null, current: readonly string[] = []) {
  const a = rule.autoSize;
  if (!a) return rule.size;
  const fits = cards.filter((c) => !c.slab && listFits(rule, c));
  const n = ladderRoom(rule, fits);
  // Cards already on the list aren't taken off because the stock dipped (`current`, left out at the morning change): with
  // nothing to refill from, the list gets shorter as cards are pulled. Jan 2 2027, 1:47 and 2:23 AM: Gold cards on their way
  // to Grail left about half of Crown's Legendaries out of the count, and its list went 548 -> 283 and back, Pikachu included.
  const on = current.length ? new Set(current) : null;
  const listed = on ? cards.filter((c) => on.has(c.id) && listFits(rule, c)).length : 0;
  const size = Math.max(a.min, Math.min(a.max, Math.max(listed, Math.floor((n * (100 - a.reservePct)) / 100))));
  return prev != null && Math.abs(size - prev) < AUTO_SIZE_STEP ? prev : size;
}
/** The longest list on which every tier up to Legendary can hold its share, so no tier runs short and the odds stay
 *  the same in every pack. Copies of one card count up to `copies`, Japanese cards up to their share. */
function ladderRoom(rule: ListRule, fits: readonly ListCard[]) {
  const { tiers } = rule;
  const seen = new Map<string, number>();
  const en = tiers.map(() => 0), jp = tiers.map(() => 0);
  for (const c of fits) {
    const n = (seen.get(c.key) ?? 0) + 1;
    seen.set(c.key, n);
    if (n > (rule.copies ?? 1)) continue;
    let t = 0;
    for (let i = 1; i < tiers.length; i++) if (c.v >= tiers[i].min) t = i;
    (c.jp ? jp : en)[t]++;
  }
  const share = rule.maxJapanesePct / 100;
  const room = tiers.map((_, i) => en[i] + (share >= 1 ? jp[i] : Math.min(jp[i], (en[i] * share) / (1 - share))));
  return Math.min(...tiers.flatMap((t, i) => (t.name === MYTHIC ? [] : [(100 * room[i]) / t.pct])));
}

/** Names as the shop shows them. */
export const LIST_PACK_NAMES: Record<string, string> = {
  collector: "Collector Pack", chase: "Chase Pack", crown: "Crown Pack", emerald: "Emerald Pack", ember: "Japanese Pack", pixel: "Pixel Pack", sapphire: "Sapphire Pack", gold: "Gold Pack", cobalt: "Mystery Pack",
};
/** What the pack page says about languages: English only, a limit on Japanese cards, or nothing (all Japanese). */
export const listLanguage = (packId: string) => {
  const max = LIST_RULES[packId].maxJapanesePct;
  return { englishOnly: max === 0, maxJapanesePct: max > 0 && max < 100 && !LIST_RULES[packId].mix ? max : null };
};

/** A pack's rules at today's price: a ladder pack's cutoffs and value range follow it. */
export function listRule(packId: string, priceBits: number): ListRule {
  const r = LIST_RULES[packId];
  if (!r?.ladder || !(priceBits > 0)) return r;
  return { ...r, tiers: ladderTiers(priceBits), minBits: cutoff(priceBits, r.ladder.fromX), maxBits: cutoff(priceBits, LADDER_TOP_X) };
}

/** "on" counts from the pack's own return (until then its list stays staff only) to the day the lineup ends it. */
export function listMode(packId: string | null | undefined, env: Env = process.env, now = new Date()): ListMode {
  if (!packId || !LIST_RULES[packId]) return "off";
  if (packId === MADNESS_ID) return madnessMode(now, env);
  if (packId === FRIDAY_ID) return fridayMode(now, env);
  for (const part of (env.SITE_LIST_PACKS ?? "").split(/[;,]/)) {
    const [id, mode] = part.split(":").map((s) => s.trim().toLowerCase());
    if (id !== packId) continue;
    if (mode === "on") return returningPacks(now, env as NodeJS.ProcessEnv).has(packId) ? "staff" : leftLineup(packId, now, env as NodeJS.ProcessEnv) ? "off" : "on";
    return mode === "staff" ? "staff" : "off";
  }
  return "off";
}
/** Does the pack sell from a list, or will it when it is back? A ladder pack does only once it is on: until then (rules
 *  written, staff preview) customers draw its own pool, and a timed Mythic or chase goes in there the usual way. */
export const isListPack = (packId: string, env: Env = process.env, now = new Date()) =>
  !!LIST_RULES[packId] && (!LIST_RULES[packId].ladder || listMode(packId, env, now) === "on");
/** Does this buyer draw the pack from its list? Staff-only packs stay on their own pool for everybody else. */
export const drawsFromList = (packId: string | null | undefined, staff: boolean, env: Env = process.env) => {
  const m = listMode(packId, env);
  return m === "on" || (m === "staff" && staff);
};
/** Pack ids with a list to keep (staff preview or live). */
export const listPackIds = (env: Env = process.env) => Object.keys(LIST_RULES).filter((id) => listMode(id, env) !== "off");
/** Is any pack drawing from a list for everyone? Switches the wording between <!--list:start--> and <!--list:end-->. */
export const listsLive = (env: Env = process.env) => Object.keys(LIST_RULES).some((id) => listMode(id, env) === "on");
/** <!--list:packs--> names the packs on a list right now; <!--list:copies--> says how many copies of one card a list holds;
 *  <!--list:slabs--> which of them can hold graded slabs outside a Slab Invasion. */
export const withListCopy = (html: string, on = listsLive(), env: Env = process.env) => {
  if (!on) return html.replace(/<!--list:start-->[\s\S]*?<!--list:end-->/g, "");
  const live = Object.keys(LIST_PACK_NAMES).filter((id) => listMode(id, env) === "on");
  // Only the Madness Box is on a list (it has its own How It Works section): nothing to name here.
  if (!live.length && listsLive(env)) html = html.replace(/<!--list:start-->(?:(?!<!--list:end-->)[\s\S])*?<!--list:packs-->[\s\S]*?<!--list:end-->/g, "");
  const each = live.filter((id) => (LIST_RULES[id].copies ?? 1) === 1), more = live.filter((id) => !each.includes(id));
  const copies = !more.length ? "Every card on a list is different" : `${each.length ? `Every card on the list of ${packNames(each)} is different; the other lists hold` : "A list holds"} at most ${Math.max(...more.map((id) => LIST_RULES[id].copies!))} copies of the same card`;
  const holds = live.filter((id) => LIST_RULES[id].slabsAlways || LIST_RULES[id].slabsOwn || slabFillsMythic(id, env));
  const slabs = holds.length ? `${holds.length > 1 ? `The lists of ${packNames(holds)}` : `The ${LIST_PACK_NAMES[holds[0]]}'s list`} can hold a few graded slabs at any time, and more take places on the lists during a Slab Invasion.` : "During a Slab Invasion, graded slabs take some of the places.";
  return html.replace(/<!--list:packs-->/g, live.length > 1 ? `${packNames(live)} each draw` : `${live.length ? packNames(live) : "a list pack"} draws`).replace(/<!--list:copies-->/g, copies).replace(/<!--list:slabs-->/g, slabs).replace(/<!--list:(start|end)-->/g, "");
};
const packNames = (ids: readonly string[]) => new Intl.ListFormat("en-US").format(ids.map((id) => `the ${LIST_PACK_NAMES[id]}`));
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
  /** Another pack on sale shows this copy as its Mythic: no list takes it (Trevor, Dec 18 and Dec 27 2026). */
  chaseOf?: boolean;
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
  /** Cards over their tier's share give up their places to tiers that are short and have cards in stock. */
  rebalance?: boolean;
  /** A Slab Invasion covers this pack: its slabs take places from listed cards too. Without one they only fill empty places. */
  slabWave?: boolean;
  /** Steer only when the EV is further than this from the aim (points). */
  driftPct?: number;
  rand?: () => number;
};
export type PickResult = { ids: string[]; added: string[]; removed: string[]; evPct: number | null; newPct: number | null; jpPct: number; tiers: Record<string, number> };

const HOUR = 3600_000;
/** The tier cutoffs shown and frozen on pulls. */
export const listTierRules = (rule: ListRule) => rule.tiers.map(({ name, min }) => ({ name, min }));

/** How far a list is from its tier shares: the percent of its cards that sit in a tier that is over its share. */
export const tierGapPct = (rule: ListRule, r: { ids: readonly string[]; tiers: Record<string, number> }) =>
  r.ids.length ? rule.tiers.reduce((n, t) => n + Math.max(0, (100 * (r.tiers[t.name] ?? 0)) / r.ids.length - t.pct), 0) : 0;
/** A list further off than this is brought back to its shares at its next check. */
export const TIER_GAP_MAX = 3;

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

  const list = new Map<string, ListCard>(); // copy id -> copy
  const held = new Map<string, number>(); // printing -> its copies on the list
  const copies = rule.copies ?? 1;
  let jp = 0;
  const holds = (key: string) => held.get(key) ?? 0;
  const put = (c: ListCard) => { list.set(c.id, c); held.set(c.key, holds(c.key) + 1); if (c.jp) jp++; };
  const drop = (c: ListCard) => { list.delete(c.id); held.set(c.key, holds(c.key) - 1); if (c.jp) jp--; };
  const open = (c: ListCard) => !list.has(c.id) && holds(c.key) < copies;
  const free = (c: ListCard) => open(c) && (!c.jp || jp < maxJp) && mythicFits(c);
  const count = (i: number) => [...list.values()].filter((c) => tierOf(c.v) === i).length;
  // One Mythic at a time, whatever the size (a list that grows with stock would otherwise reach two at 375 cards). A ladder
  // pack keeps one for every 300 cards.
  const want = tiers.map((t) => { const n = Math.round((rule.size * t.pct) / 100); return t.name !== MYTHIC ? n : rule.ladder ? Math.max(1, Math.round(rule.size / LADDER_MYTHIC_EVERY)) : Math.min(1, n); });
  // Ladder: the Mythics' share of the list's value has a limit. `out` = the card this one would replace.
  const top = tiers.length - 1;
  const mythicFits = (c: ListCard, out?: ListCard, pct = LADDER_MYTHIC_VALUE_PCT) => {
    if (!rule.ladder || tierOf(c.v) !== top) return true;
    const others = [...list.values()].filter((x) => x !== out && tierOf(x.v) === top);
    if (!others.length && c.v <= tiers[top].min * FIRST_MYTHIC_X) return true;
    return others.reduce((s, x) => s + x.v, c.v) <= (pct / 100) * rule.size * priceBits;
  };
  // Trevor, Dec 27 2026 ("Collector apparently is sharing its mythic, so we need to change that"): a card no other pack can
  // draw is taken first. When only shared ones are left, the other lists give this one up at their next run (chaseOf).
  const shared = (c: ListCard) => !!rule.ladder && c.others > 0 && tierOf(c.v) === top;
  const unshared = !!rule.ladder && fits.some((c) => tierOf(c.v) === top && !c.others && mythicFits(c));
  // Slab Invasion: slabs go on first, biggest first, each in a single's place in its own tier, so every tier keeps its
  // share of the list and the single Mythic spot can be a slab (Trevor, Dec 20 2026: "slabs replace the mythics").
  const slabTiers = new Set<number>();
  // What a listed Legendary or Mythic, slab or single, keeps until the morning change or a Slab Invasion: its place. A bigger
  // slab that joins a pool waits for an empty one (Jan 2 2027: eight of the Japanese Pack's top slabs went out for bigger ones).
  const before = new Set(input.current);
  const hold = !input.yesterday && !input.repick && !input.slabWave;
  const topHeld = (c: ListCard) => hold && before.has(c.id) && tierOf(c.v) >= top - 1;
  const stays = (c: ListCard) => open(c) && (!c.jp || jp < maxJp) && mythicFits(c, undefined, LADDER_MYTHIC_KEEP_PCT);
  const waiting = (i: number) => fits.filter((c) => !c.slab && !list.has(c.id) && tierOf(c.v) === i && topHeld(c)).length;
  for (const c of fits.filter((x) => x.slab).sort((a, b) => Number(!!b.first) - Number(!!a.first) || Number(topHeld(b)) - Number(topHeld(a)) || b.v - a.v || (a.id < b.id ? -1 : 1))) {
    const i = tierOf(c.v);
    if (topHeld(c) ? !stays(c) : count(i) + (c.first ? 0 : waiting(i)) >= want[i] || !free(c) || (unshared && shared(c))) continue;
    put(c);
    slabTiers.add(i);
  }
  // What each tier holds now: holding the value can leave a tier over its share, and that must not be undone (and done
  // again) at every check during an invasion.
  const had = tiers.map(() => 0);
  for (const id of input.current) { const c = byId.get(id); if (c) had[tierOf(c.v)]++; }
  // The top two tiers keep their places first, so a list that gets smaller drops cheaper cards.
  const chaseFirst = [...input.current].sort((a, b) => Number(tierOf(byId.get(b)?.v ?? 0) >= top - 1) - Number(tierOf(byId.get(a)?.v ?? 0) >= top - 1));
  for (const id of input.repick ? [] : chaseFirst) {
    const c = byId.get(id);
    if (!c || c.slab || !open(c) || (c.jp && jp >= maxJp) || !mythicFits(c, undefined, LADDER_MYTHIC_KEEP_PCT) || list.size >= rule.size) continue;
    const i = tierOf(c.v);
    if (!topHeld(c) && slabTiers.has(i) && count(i) >= Math.max(want[i], had[i])) continue; // a slab has this single's place
    put(c);
  }
  // A full list that lost its Mythic makes room for the next one in stock, instead of waiting for somebody to pull a card.
  if (list.size >= rule.size && tiers[top].name === MYTHIC && count(top) < want[top] && fits.some((c) => !c.slab && tierOf(c.v) === top && free(c))) {
    const over = tiers.map((_, i) => count(i) - want[i]).map((n, i) => (i === top ? -Infinity : n));
    const from = over.indexOf(Math.max(...over));
    const out = [...list.values()].filter((c) => !c.slab && tierOf(c.v) === from).sort((x, y) => jitter.get(x.id)! - jitter.get(y.id)!)[0];
    if (out) drop(out);
  }

  // Tiers that drifted from their share, brought back as far as the stock allows (tierGapPct says when).
  if (input.rebalance) {
    const short = tiers.reduce((n, _, i) => n + Math.max(0, Math.min(want[i] - count(i), new Set(fits.filter((c) => !c.slab && tierOf(c.v) === i && open(c)).map((c) => c.key)).size)), 0);
    const extra = tiers.flatMap((_, i) => [...list.values()].filter((c) => !c.slab && tierOf(c.v) === i && !topHeld(c)).sort((x, y) => jitter.get(x.id)! - jitter.get(y.id)!).slice(0, Math.max(0, count(i) - want[i])));
    extra.sort((x, y) => jitter.get(x.id)! - jitter.get(y.id)!).slice(0, short).forEach(drop);
  }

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
      const spare = fits.filter((c) => !c.slab && tierOf(c.v) === i && open(c) && isNew(c)).length;
      old.sort((a, b) => jitter.get(a.id)! - jitter.get(b.id)!).slice(0, Math.max(0, Math.min(old.length - keep, spare))).forEach(drop);
    });
  }

  // Fill each tier with the cards that have been away longest. A tier that runs short is made up from its neighbours.
  const queues = tiers.map((_, i) =>
    fits.filter((c) => !c.slab && tierOf(c.v) === i).sort((a, b) => {
      const ra = rest(a), rb = rest(b);
      // Anything away for a week counts as new again; the order among those is random, so mornings don't repeat.
      const da = ra >= 168 ? 168 : Math.floor(ra / 6) * 6, db = rb >= 168 ? 168 : Math.floor(rb / 6) * 6;
      return Number(shared(a)) - Number(shared(b)) || db - da || jitter.get(a.id)! - jitter.get(b.id)!;
    }),
  );
  // The list never holds more Mythics than its share, however short another tier runs.
  const full = (i: number) => tiers[i].name === MYTHIC && count(i) >= want[i];
  // A card that isn't on the list yet comes before another copy of one that is.
  const next = (i: number) => (copies > 1 ? queues[i].find((c) => !holds(c.key) && free(c)) : undefined) ?? queues[i].find(free);
  const take = (i: number) => { const c = full(i) ? undefined : next(i); if (c) put(c); return !!c; };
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
    const pool = fits.filter((c) => !c.slab && open(c));
    const noMore = tiers.map((_, i) => full(i));
    // Singles make room for the slabs; a slab only gives its place back when no single can bring the EV in.
    // The chases stay until somebody pulls them or the morning changes the list: the last Mythic (Dec 30 2026: Chase's Espeon
    // was traded for a Legendary) and, since Jan 1 2027, every Legendary and Mythic up to its tier's share. That day Chase's
    // and Crown's top cards were swapped out 152 times with nobody pulling them. Cheaper cards hold the value instead; a chase
    // only goes when nothing else can bring the EV back into its range.
    const nLeg = count(top - 1);
    const chase = (x: ListCard, tx: number, sameTier: boolean) => topHeld(x) || (tx >= top - 1 && (sameTier ? before.has(x.id) : tx === top || nLeg <= want[tx]));
    const evNow = listEvPct(on, priceBits) ?? rule.aimPct;
    const outside = evNow < rule.loPct || evNow > rule.hiPct;
    for (const [sameTier, slab, giveTop] of [[true, false], [false, false], [true, true], [false, true], ...(outside ? [[true, false, true], [false, false, true], [true, true, true], [false, true, true]] : [])]) {
      for (const x of on) {
        if (!!x.slab !== slab || x.first) continue;
        const tx = tierOf(x.v);
        if (!giveTop && chase(x, tx, sameTier)) continue;
        const cost = before.has(x.id) ? 0.35 : 0;
        for (const y of pool) {
          const dv = y.v - x.v;
          if (Math.sign(dv) !== Math.sign(delta)) continue;
          const ty = tierOf(y.v);
          if (sameTier ? ty !== tx : Math.abs(ty - tx) !== 1 || noMore[ty]) continue;
          if (y.jp && !x.jp && jp >= maxJp) continue;
          if (!mythicFits(y, x)) continue;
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
