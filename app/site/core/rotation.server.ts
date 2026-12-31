// Fresh Shuffle (Trevor, Dec 7 2026): "shuffle all of the cards every few days to make the chases look fresh ... keep the
// same amount of cards in the pools, but just swap them around ... maybe even add cards".
// Until the catalog is big enough, sell-backs keep the same chase cards sitting in the same packs for weeks. A Fresh
// Shuffle takes every unpulled card in the packs that take part, plus free market/Draft cards a pack could use, and
// deals them out again with the same tier-aware fill Auto-Pick uses (Pool Rules, tier mix, EV target, loop ceiling,
// at most MAX_COPIES_PER_POOL copies of a card per pool). Each pack first refills to its old size, preferring cards it
// did NOT hold before; then any pack may take more cards that still fit (adds). Cards no pack takes go to the Card Shop.
// - Provably fair: every pack that changes gets ONE new published pool version (full list + hash, note "Fresh Shuffle")
//   in a single transaction under the pack locks openings take. Openings before it keep the version they drew.
//   Pulled, vaulted and shipping cards are never touched.
// - A pack is left exactly as it is when the shuffle would shrink it by more than one pack, lose more than a quarter of
//   its top-tier cards, or move its EV out of band (and further from target); the others are re-dealt without it.
// - Swaps (Dec 23 2026, Trevor: "some packs are just staying really stale"): the big packs were left out almost every
//   morning, because a full re-deal needs more spare cards than there are. Now every pack that takes part, also one the
//   re-deal left out, then trades single cards with other packs (swapFresh): one for one, close in value, same tier both
//   ways, a card the pack didn't have. Pool sizes and tier counts can't change and EV moves by at most SWAP_EV_ROOM.
// - An off-shelf pool that lends to a shared-pool pack (Collector feeds Crown) takes part in the swaps only.
// - Shared-pool packs (Pixel, Sapphire, Crown) draw from the pools being shuffled, so their EV is watched too: while one is on
//   sale the shuffle is swaps only, and a swap must look the same to them (Sapphire only counts English cards, Crown only
//   cards worth 1,000 to 8,000) and may move their EV by at most SWAP_EV_ROOM.
// - Packs with cards staged by staff, prize pools, and other inactive or ended limited packs never take part.
// - Optional schedule: every N days at a set Central Time hour (AppValue cardbit-site:rotation), off by default.
import type { Prisma, PrismaClient, SiteCopy } from "@prisma/client";
import {
  notEscapeLocked,
  DRAFT_HOLD_MIN,
  MAX_COPIES_PER_POOL,
  copyCap,
  PoolGuardRefused,
  RestockError,
  UNPOOLED_STATUSES,
  addType,
  capBreak,
  ceilingFor,
  ensureBaseline,
  eraOf,
  evBand,
  evPct,
  isPrizePool,
  lockPack,
  packEnded,
  planPrizeFill,
  planTierFill,
  poolStates,
  recordVersion,
  removedTo,
  retailOf,
  routeFloors,
  savedCopies,
  autoBreak,
  copyKind,
  hasPermanentSlabs,
  topTierOf,
  typeCounts,
  unpooledFree,
  type PoolState,
  type RuleCard,
} from "./restock.server";
import { floorTier, tierFor, tierRules } from "../store/tiers";
import { applyBlendRules, blendConfig, blendRules, retiredSources } from "../store/blend";
import { returningPacks } from "./lineup";

type Pack = PoolState["pack"];
export type RotCard = RuleCard & { id: string; printingKey: string };
export type RotPooled<C extends RotCard = RotCard> = { c: C; v: number; packId: string };
export type RotFree<C extends RotCard = RotCard> = { c: C; v: number };

export const ROTATION_NOTE = "Fresh Shuffle";

type Shape = { cards: number; packs: number; ev: number | null; top: number; tiers: number[] };
export type RotationPackPlan<C extends RotCard = RotCard> = {
  packId: string;
  title: string;
  rotated: boolean;
  reason: string | null;
  before: Shape;
  after: Shape;
  /** The pool after the shuffle (all cards, unchanged ones included). */
  pool: C[];
  adds: C[];
  removes: C[];
  /** % of the new pool this pack didn't hold before. */
  freshPct: number;
  /** Cards in the pack's top two tiers that are new to it. */
  newHits: C[];
};

function shapeOf(pack: Pack, vals: number[]): Shape {
  const floors = routeFloors(pack);
  const tiers = floors ? floors.map(() => 0) : [];
  if (floors) for (const v of vals) tiers[floorTier(v, floors)]++;
  const retail = vals.reduce((a, v) => a + v, 0);
  return {
    cards: vals.length,
    packs: Math.floor(vals.length / Math.max(pack.cardsPerPack, 1)),
    ev: evPct(retail, vals.length, pack),
    top: tiers.length ? tiers[tiers.length - 1] : 0,
    tiers,
  };
}

/** Packs that may take part in a Fresh Shuffle. `lender` = an off-shelf pool a shared-pool pack still draws from. */
export function rotationEligible(p: Pack, now = new Date(), lender = false) {
  if (isPrizePool(p)) return "Prize pool";
  if (!p.active && !lender) return "Not on sale";
  if (p.targetEvPct == null || !evBand(p)) return "No Target EV set";
  if (packEnded(p, now) && !lender) return "This limited pack has ended";
  if (!routeFloors(p)) return "Tier floors not set for every tier";
  return null;
}

/** Permanent slabs (Dec 21 2026) stay in their own pack: the shuffle deals the singles around them and counts their value. */
const staysPut = (p: Pack, c: RuleCard) => copyKind(c) === "slab" && hasPermanentSlabs(p);

/** Why a planned pack would be left as it is (null = fine). */
function refusal(pack: Pack, before: Shape, after: Shape) {
  const lose = Math.max(pack.cardsPerPack, 1);
  if (after.cards < before.cards - lose) return `Would shrink from ${before.cards} to ${after.cards} cards`;
  const keepTop = Math.min(before.top, Math.max(1, Math.round(before.top * 0.75)));
  if (after.top < keepTop) return `Would drop from ${before.top} to ${after.top} top-tier cards`;
  const band = evBand(pack)!;
  if (after.ev == null) return "Would leave the pool empty";
  const inBand = after.ev >= band.lo && after.ev <= Math.max(band.hi, ceilingFor(pack));
  const closer = before.ev != null && Math.abs(after.ev - band.aim) <= Math.abs(before.ev - band.aim);
  if (!inBand && !closer) return `Would move EV out of band (${after.ev}%)`;
  return null;
}

/**
 * Value-matched swap (pure). Each pooled card is a slot in its pack; slots are dealt highest value first across all
 * packs. A slot takes the free candidate closest to its target value that the pack's Pool Rules, mix caps and copy cap
 * allow, staying in the slot's tier by the pack's floors when it can. A card the pack held before counts as a little
 * further away (so fresh cards win unless they are a much worse fit); a small random jitter varies the deal each time.
 * The pack's running value difference is carried into its next slot's target so EV stays where it was.
 * Updates the states in place; returns the cards dealt per pack.
 */
export function matchSlots<C extends RotCard>(
  states: PoolState[],
  slots: RotPooled<C>[],
  cands: { c: C; v: number }[],
  opts: { stale: (c: C, packId: string) => boolean; copies: Map<string, Map<string, number>>; keyOf: (c: C) => string; rng: () => number },
) {
  const stOf = new Map(states.map((st) => [st.pack.id, st]));
  const size = new Map<string, number>();
  for (const x of slots) size.set(x.packId, (size.get(x.packId) ?? 0) + 1);
  const drift = new Map<string, number>();
  const used = new Uint8Array(cands.length);
  const byValue = cands.map((x, i) => ({ ...x, i })).sort((a, b) => a.v - b.v);
  const values = byValue.map((x) => x.v);
  const plan = new Map<string, C[]>();
  const order = [...slots].sort((a, b) => b.v - a.v || opts.rng() - 0.5);
  for (const slot of order) {
    const st = stOf.get(slot.packId);
    if (!st) continue;
    const p = st.pack;
    const floors = routeFloors(p)!;
    const tier = floorTier(slot.v, floors);
    const lo = floors[tier];
    const hi = tier + 1 < floors.length ? floors[tier + 1] - 1 : Infinity;
    const per = p.priceBits / Math.max(p.cardsPerPack, 1);
    // Carry the pack's whole running difference, but keep the target inside the slot's tier.
    const target = Math.min(Math.max(lo, 1, slot.v + (drift.get(p.id) ?? 0)), hi === Infinity ? Infinity : hi);
    const penalty = target * 0.25 + per * 0.25;
    const jitter = Math.max(target * 0.05, 25);
    const keys = opts.copies.get(p.id) ?? opts.copies.set(p.id, new Map()).get(p.id)!;
    const n = size.get(p.id)!;
    let best = -1;
    let bestScore = Infinity;
    let bestIn = false;
    // Scan outward from the target value; stop once even a perfect fresh card can't beat the best found.
    let hiIdx = lowerBound(values, target);
    let loIdx = hiIdx - 1;
    while (loIdx >= 0 || hiIdx < byValue.length) {
      const dHi = hiIdx < byValue.length ? byValue[hiIdx].v - target : Infinity;
      const dLo = loIdx >= 0 ? target - byValue[loIdx].v : Infinity;
      const k = dHi <= dLo ? hiIdx++ : loIdx--;
      const d = Math.min(dHi, dLo);
      if (best >= 0 && bestIn && d > bestScore) break;
      const x = byValue[k];
      if (used[x.i]) continue;
      const inTier = x.v >= lo && x.v <= hi;
      if (bestIn && !inTier) continue;
      if (autoBreak(p, x.c, x.v)) continue;
      if ((keys.get(opts.keyOf(x.c)) ?? 0) >= copyCap(p, x.v)) continue;
      if (st.mix && capBreak(p, addType(st.mix, x.c), n, x.c)) continue;
      const score = d + (opts.stale(x.c, p.id) ? penalty : 0) + opts.rng() * jitter;
      if ((inTier && !bestIn) || score < bestScore) {
        best = k;
        bestScore = score;
        bestIn = inTier;
      }
    }
    if (best < 0) continue; // nothing fits: the pack ends a card short (the shrink check decides)
    const x = byValue[best];
    used[x.i] = 1;
    keys.set(opts.keyOf(x.c), (keys.get(opts.keyOf(x.c)) ?? 0) + 1);
    drift.set(p.id, (drift.get(p.id) ?? 0) + slot.v - x.v);
    st.cards++;
    st.retail += x.v;
    st.tiers ??= floors.map(() => 0);
    st.tiers[floorTier(x.v, floors)]++;
    if (st.mix) st.mix = addType(st.mix, x.c);
    if (tierFor(x.v, tierRules(p.tierRules)) === st.topTier) st.top++;
    const mine = plan.get(p.id) ?? [];
    if (!mine.length) plan.set(p.id, mine);
    mine.push(x.c);
  }
  return plan;
}

function lowerBound(xs: number[], v: number) {
  let a = 0;
  let b = xs.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (xs[m] < v) a = m + 1;
    else b = m;
  }
  return a;
}

const typesOfCard = (c: RuleCard) => [c.language.toLowerCase() === "japanese" ? "Japanese" : "English", eraOf(c)];
const dropType = (m: Record<string, number>, c: RuleCard) => {
  const out = { ...m };
  for (const t of typesOfCard(c)) out[t] = Math.max(0, (out[t] ?? 0) - 1);
  return out;
};

/** A pack's running totals while single cards are swapped in and out of it. */
export type PoolInfo = { pack: Pack; floors: number[]; retail: number; n: number; mix: Record<string, number>; keys: Map<string, number>; unit: number };
export type PoolItem<C> = { c: C; v: number; owner: string | null };

export function poolInfo<C extends RotCard>(p: Pack, cards: C[] | undefined, valueOf: Map<string, number>): PoolInfo | null {
  const floors = routeFloors(p);
  if (!cards?.length || !floors) return null;
  const keys = new Map<string, number>();
  for (const c of cards) keys.set(c.printingKey, (keys.get(c.printingKey) ?? 0) + 1);
  const retail = cards.reduce((a, c) => a + (valueOf.get(c.id) ?? 0), 0);
  const unit = (p.priceBits * cards.length) / Math.max(p.cardsPerPack, 1) / 100; // Cardbits per EV point
  return { pack: p, floors, retail, n: cards.length, mix: typeCounts(cards), keys, unit };
}

/** Can card `x` replace card `y` in pack `i`? Same tier, Pool Rules, copy cap and mix caps. */
export function canReplace<C extends RotCard>(i: PoolInfo, x: PoolItem<C>, y: PoolItem<C>) {
  if (floorTier(x.v, i.floors) !== floorTier(y.v, i.floors)) return false;
  if (autoBreak(i.pack, x.c, x.v)) return false;
  const k = x.c.printingKey;
  if ((i.keys.get(k) ?? 0) - (y.c.printingKey === k ? 1 : 0) >= copyCap(i.pack, x.v)) return false;
  return !capBreak(i.pack, addType(dropType(i.mix, y.c), x.c), i.n, x.c);
}

/** Put `inn` in pack `i` where `out` was (totals and the card list). */
export function replaceIn<C extends RotCard>(i: PoolInfo, list: C[], inn: PoolItem<C>, out: PoolItem<C>) {
  i.retail += inn.v - out.v;
  i.mix = addType(dropType(i.mix, out.c), inn.c);
  i.keys.set(out.c.printingKey, (i.keys.get(out.c.printingKey) ?? 1) - 1);
  i.keys.set(inn.c.printingKey, (i.keys.get(inn.c.printingKey) ?? 0) + 1);
  list[list.indexOf(out.c)] = inn.c;
}

/**
 * EV repair after the deal (pure). Value matching leaves each pack a few points off its old EV (the last slots get
 * whatever is left). This swaps single cards between two packs (or with a spare card) while it brings both closer to
 * their target EV, never changing a card's tier in either pack and keeping Pool Rules, mix caps and the copy cap.
 * `assign` is changed in place (pack id → cards); `spare` holds cards no pack has. Stops when every pack is within
 * 0.25 EV points of target or no swap helps.
 */
export function repairEv<C extends RotCard>(
  packs: Pack[],
  assign: Map<string, C[]>,
  spare: C[],
  valueOf: Map<string, number>,
  targetEv: Map<string, number>,
  stale: (c: C, packId: string) => boolean = () => false,
  maxSteps = 3000,
) {
  type Info = PoolInfo & { target: number };
  const info = new Map<string, Info>();
  for (const p of packs) {
    const i = poolInfo(p, assign.get(p.id), valueOf);
    if (i) info.set(p.id, { ...i, target: (targetEv.get(p.id) ?? 0) * i.unit });
  }
  type Item = PoolItem<C>;
  const items: Item[] = [];
  for (const [pid, cards] of assign) if (info.has(pid)) for (const c of cards) if (!staysPut(info.get(pid)!.pack, c)) items.push({ c, v: valueOf.get(c.id) ?? 0, owner: pid });
  for (const c of spare) items.push({ c, v: valueOf.get(c.id) ?? 0, owner: null });
  items.sort((a, b) => a.v - b.v);
  const values = items.map((x) => x.v);
  const gap = (i: Info, retail = i.retail) => (retail - i.target) / i.unit;
  const members = new Map<string, Item[]>();
  for (const x of items) if (x.owner) members.set(x.owner, [...(members.get(x.owner) ?? []), x]);
  const stuck = new Set<string>();
  for (let step = 0; step < maxSteps; step++) {
    let a: Info | null = null;
    for (const i of info.values()) if (!stuck.has(i.pack.id) && Math.abs(gap(i)) > 0.25 && (!a || Math.abs(gap(i)) > Math.abs(gap(a)))) a = i;
    if (!a) break;
    const ga = gap(a);
    let best: { x: Item; y: Item; gain: number } | null = null;
    for (const y of members.get(a.pack.id) ?? []) {
      // The value that would zero the gap, kept inside y's tier (a replacement must stay in that tier).
      const t = floorTier(y.v, a.floors);
      const tierHi = t + 1 < a.floors.length ? a.floors[t + 1] - 1 : Infinity;
      const want = Math.min(Math.max(y.v - ga * a.unit, a.floors[t]), tierHi);
      let hiIdx = lowerBound(values, want);
      let loIdx = hiIdx - 1;
      for (let seen = 0; seen < 200 && (loIdx >= 0 || hiIdx < items.length); seen++) {
        const dHi = hiIdx < items.length ? items[hiIdx].v - want : Infinity;
        const dLo = loIdx >= 0 ? want - items[loIdx].v : Infinity;
        const x = items[dHi <= dLo ? hiIdx++ : loIdx--];
        if (x.owner === a.pack.id || x.v === y.v || stale(x.c, a.pack.id) || (x.owner && stale(y.c, x.owner))) continue;
        const b = x.owner ? info.get(x.owner)! : null;
        const d = x.v - y.v;
        const before = ga * ga + (b ? gap(b) ** 2 : 0);
        const after = gap(a, a.retail + d) ** 2 + (b ? gap(b, b.retail - d) ** 2 : 0);
        const gain = before - after;
        if (gain <= 1e-6 || (best && gain <= best.gain)) continue;
        if (!canReplace(a, x, y) || (b && !canReplace(b, y, x))) continue;
        best = { x, y, gain };
      }
    }
    if (!best) {
      stuck.add(a.pack.id);
      continue;
    }
    const { x, y } = best;
    const b = x.owner ? info.get(x.owner)! : null;
    replaceIn(a, assign.get(a.pack.id)!, x, y);
    if (b) replaceIn(b, assign.get(b.pack.id)!, y, x);
    else spare[spare.indexOf(x.c)] = y.c;
    const am = members.get(a.pack.id)!;
    am[am.indexOf(y)] = x;
    if (b) {
      const bm = members.get(b.pack.id)!;
      bm[bm.indexOf(x)] = y;
    }
    y.owner = x.owner;
    x.owner = a.pack.id;
    stuck.clear(); // a swap can unblock others
  }
  return assign;
}

/** A shared-pool pack as the shuffle sees it: which packs it draws from, and which of their cards count for it. */
export type SharedPool = {
  id: string;
  /** Pack price per card, in Cardbits. */
  perCard: number;
  draws: (packId: string) => boolean;
  counts: (c: RotCard, v: number, packId: string) => boolean;
  /** Its Japanese share is capped or shut out, so a swap has to keep the card's language. */
  byLanguage: boolean;
};

const isJp = (c: RuleCard) => c.language.toLowerCase() === "japanese";

/** Value and number of the cards a shared-pool pack draws from (its Japanese cap is not applied: only changes matter). */
function sharedSum<C extends RotCard>(s: SharedPool, pools: Map<string, C[]>, valueOf: Map<string, number>) {
  let sum = 0;
  let n = 0;
  for (const [id, cards] of pools) {
    if (!s.draws(id)) continue;
    for (const c of cards) {
      const v = valueOf.get(c.id) ?? 0;
      if (!(v > 0) || !s.counts(c, v, id)) continue;
      sum += v;
      n++;
    }
  }
  return { sum, n };
}

/** Swaps: how close in value the two cards must be, and how far a pack's EV may move from where it was (points). */
export const SWAP_CLOSE = 0.08;
export const SWAP_EV_ROOM = 0.5;
/** Rounds of swaps: a second and third one place a few cards the first had no partner for. */
const SWAP_ROUNDS = 3;

/**
 * One-for-one swaps (pure): replaces cards a pack already had before this shuffle with cards it didn't have. Both cards
 * are close in value and stay in the same tier in both packs, so pool sizes and tier counts never change. A card never
 * goes to a pack that already held that printing (so never back to its own), and moves at most once per round. Each pack's EV stays within SWAP_EV_ROOM of where it was
 * and never leaves its range. Highest value first, so the chases change before the commons.
 * `assign` (pack id -> cards) and `spare` (cards no pack has) are changed in place.
 */
export function swapFresh<C extends RotCard>(
  packs: Pack[],
  assign: Map<string, C[]>,
  spare: C[],
  valueOf: Map<string, number>,
  opts: { prevPack: Map<string, string>; had: Map<string, Set<string>>; rng: () => number; shared?: SharedPool[] },
) {
  const shared = (opts.shared ?? []).map((s) => {
    const { sum, n } = sharedSum(s, assign, valueOf);
    const give = (SWAP_EV_ROOM * s.perCard * n) / 100;
    return { ...s, sum, lo: sum - give, hi: sum + give };
  });
  /** How a card in this pack looks to the shared-pool packs drawing from it: does it count for each, and as what. */
  const looks = new Map<string, { counts: boolean[]; key: string }>();
  const lookOf = (x: PoolItem<C>, packId: string) => {
    const id = `${packId}:${x.c.id}`;
    let l = looks.get(id);
    if (!l) {
      const counts = shared.map((s) => s.draws(packId) && s.counts(x.c, x.v, packId));
      looks.set(id, (l = { counts, key: shared.map((s, i) => `${counts[i] ? 1 : 0}${s.byLanguage && s.draws(packId) && isJp(x.c) ? "j" : ""}`).join() }));
    }
    return l;
  };
  /** What a swap adds to shared-pool pack `i`'s total: `x` goes into pack `p` for `y`, `y` into pack `q` (null = no pack). */
  const sharedGain = (i: number, x: PoolItem<C>, y: PoolItem<C>, p: string, q: string | null) =>
    (lookOf(y, p).counts[i] ? x.v - y.v : 0) + (q && lookOf(x, q).counts[i] ? y.v - x.v : 0);
  const info = new Map<string, PoolInfo & { lo: number; hi: number }>();
  const items: PoolItem<C>[] = [];
  for (const p of packs) {
    const cards = assign.get(p.id);
    const i = poolInfo(p, cards, valueOf);
    if (!i || !cards) continue;
    const ev = i.retail / i.unit;
    const band = evBand(p);
    const lo = Math.min(ev, Math.max(ev - SWAP_EV_ROOM, band?.lo ?? 0));
    const hi = Math.max(ev, Math.min(ev + SWAP_EV_ROOM, band?.hi ?? Infinity));
    info.set(p.id, { ...i, lo: lo * i.unit, hi: hi * i.unit });
    for (const c of cards) if (!staysPut(p, c) && (valueOf.get(c.id) ?? 0) > 0) items.push({ c, v: valueOf.get(c.id)!, owner: p.id });
  }
  for (const c of spare) if ((valueOf.get(c.id) ?? 0) > 0) items.push({ c, v: valueOf.get(c.id)!, owner: null });
  items.sort((a, b) => a.v - b.v);
  const values = items.map((x) => x.v);
  const moved = new Set<PoolItem<C>>();
  const room = (i: { retail: number; lo: number; hi: number }, d: number) => i.retail + d <= i.hi && i.retail + d >= i.lo;
  const off = (i: { retail: number; lo: number; hi: number; unit: number }, d: number) => Math.abs(i.retail + d - (i.lo + i.hi) / 2) / i.unit;
  const isNew = (x: PoolItem<C>, packId: string) => !opts.had.get(packId)?.has(x.c.printingKey);
  const highFirst = [...items].sort((a, b) => b.v - a.v);
  for (let round = 0; round < SWAP_ROUNDS; round++) {
    moved.clear();
    for (const y of highFirst) {
      if (!y.owner || moved.has(y) || opts.prevPack.get(y.c.id) !== y.owner) continue;
      const a = info.get(y.owner)!;
      const near = Math.max(25, y.v * SWAP_CLOSE);
      let best: PoolItem<C> | null = null;
      let bestScore = Infinity;
      for (let k = lowerBound(values, y.v - near); k < items.length && values[k] <= y.v + near; k++) {
        const x = items[k];
        if (x.owner === y.owner || moved.has(x) || !isNew(x, y.owner)) continue;
        const b = x.owner ? info.get(x.owner)! : null;
        if (b && !isNew(y, x.owner!)) continue;
        const d = x.v - y.v;
        if (!room(a, d) || (b && !room(b, -d))) continue;
        // Best = EV stays put, few copies of the card in the pack, and the other pack also gets rid of a card it had.
        const score =
          off(a, d) + (b ? off(b, -d) : 0) + 0.1 * (a.keys.get(x.c.printingKey) ?? 0) + (b && opts.prevPack.get(x.c.id) !== x.owner ? 0.2 : 0) + opts.rng() * 0.05;
        if (score >= bestScore) continue;
        if (shared.length) {
          if (lookOf(x, y.owner).key !== lookOf(y, y.owner).key || (x.owner && lookOf(y, x.owner).key !== lookOf(x, x.owner).key)) continue;
          if (shared.some((s, i) => { const t = s.sum + sharedGain(i, x, y, y.owner!, x.owner); return t < s.lo || t > s.hi; })) continue;
        }
        if (!canReplace(a, x, y) || (b && !canReplace(b, y, x))) continue;
        best = x;
        bestScore = score;
      }
      if (!best) continue;
      const x = best;
      const [from, to] = [y.owner, x.owner];
      shared.forEach((s, i) => (s.sum += sharedGain(i, x, y, from, to)));
      replaceIn(a, assign.get(a.pack.id)!, x, y);
      if (x.owner) replaceIn(info.get(x.owner)!, assign.get(x.owner)!, y, x);
      else spare[spare.indexOf(x.c)] = y.c;
      [x.owner, y.owner] = [y.owner, x.owner];
      moved.add(x).add(y);
    }
    if (!moved.size) break;
  }
  return assign;
}

/**
 * Plan a Fresh Shuffle (pure, no writes). `pooled` = every unpulled card in the packs (any pack; cards of packs that
 * don't take part stay put), `free` = market/Draft cards packs may take, `lenders` = off-shelf pools that feed a
 * shared-pool pack (they only join the swaps), `shared` = the shared-pool packs whose EV must hold. Returns per-pack plans
 * and the pooled cards that would go back to the Card Shop.
 */
export function planRotation<C extends RotCard>(
  packs: Pack[],
  pooled: RotPooled<C>[],
  free: RotFree<C>[],
  now = new Date(),
  rng: () => number = Math.random,
  { lenders = new Set(), shared = [] }: { lenders?: ReadonlySet<string>; shared?: SharedPool[] } = {},
) {
  const skip = new Map<string, string>();
  for (const p of packs) {
    const why = rotationEligible(p, now);
    if (why) skip.set(p.id, why);
  }
  const prevPack = new Map(pooled.map((x) => [x.c.id, x.packId]));
  const oldOf = new Map<string, RotPooled<C>[]>();
  for (const x of pooled) oldOf.set(x.packId, [...(oldOf.get(x.packId) ?? []), x]);
  const valueOf = new Map<string, number>([...pooled.map((x) => [x.c.id, x.v] as const), ...free.map((x) => [x.c.id, x.v] as const)]);
  const cardsOf = (id: string) => (oldOf.get(id) ?? []).map((x) => x.c);
  const shape = (p: Pack, cards: C[]) => shapeOf(p, cards.map((c) => valueOf.get(c.id) ?? 0));
  let dealtOf = new Map<string, C[]>(); // the re-deal: pack id -> its new pool (packs it left out are not in here)
  // A re-deal hands packs each other's cards without looking at the shared-pool packs that draw from them (it moved
  // Sapphire 4-6 EV points on Dec 23's pools), and planning one keeps the server busy for seconds. So while any
  // shared-pool pack is on sale the shuffle is swaps only.
  for (let round = 0; round < 8 && !shared.length; round++) {
    const rotating = packs.filter((p) => !skip.has(p.id));
    const ids = new Set(rotating.map((p) => p.id));
    // Permanent slabs per pack: never dealt, but their value, tier and language count.
    const slabs = new Map<string, RotPooled<C>[]>(rotating.map((p) => [p.id, (oldOf.get(p.id) ?? []).filter((x) => x.v > 0 && staysPut(p, x.c))]));
    const slabIds = new Set([...slabs.values()].flat().map((x) => x.c.id));
    const dealt = pooled.filter((x) => ids.has(x.packId) && x.v > 0 && !slabIds.has(x.c.id));
    const cands = [
      ...dealt.map((x) => ({ c: x.c, v: x.v })),
      ...free.filter((x) => x.v > 0),
    ];
    // Unpriced cards can't be dealt (no value, no tier): they stay where they are.
    const unpriced = new Map<string, C[]>();
    for (const x of pooled) if (ids.has(x.packId) && !(x.v > 0)) unpriced.set(x.packId, [...(unpriced.get(x.packId) ?? []), x.c]);
    const states: PoolState[] = rotating.map((p) => {
      const keep = [...(unpriced.get(p.id) ?? []), ...slabs.get(p.id)!.map((x) => x.c)];
      const topTier = topTierOf(tierRules(p.tierRules));
      const held = slabs.get(p.id)!.map((x) => x.v);
      const floors = routeFloors(p)!;
      const tiers = floors.map((_, t) => held.filter((v) => floorTier(v, floors) === t).length);
      return { pack: p, cards: keep.length, retail: held.reduce((a, v) => a + v, 0), top: held.filter((v) => tierFor(v, tierRules(p.tierRules)) === topTier).length, topTier, tiers, mix: typeCounts(keep) };
    });
    const copies = new Map<string, Map<string, number>>();
    for (const [pid, cs] of unpriced) {
      const m = new Map<string, number>();
      for (const c of cs) m.set(c.printingKey, (m.get(c.printingKey) ?? 0) + 1);
      copies.set(pid, m);
    }
    const stale = (c: C, pid: string) => prevPack.get(c.id) === pid;
    // 1) Swap: every card slot in every pack (by value, highest first, so scarce hits are dealt first) takes the closest
    //    card in value that fits the pack and lands in the same tier, preferring one the pack didn't hold. Sizes and
    //    tier counts stay; EV drift is carried to the pack's next slot.
    const first = matchSlots(
      states,
      dealt,
      cands,
      { stale, copies, keyOf: (c: C) => c.printingKey, rng },
    );
    const taken = new Set([...first.values()].flat().map((c) => c.id));
    // 2) Adds: leftover free cards (and any card no slot took) may join a pack that still has room under its EV ceiling.
    const extra = planTierFill(
      states,
      cands.filter((x) => !taken.has(x.c.id)),
      { stale, copies, keyOf: (c: C) => c.printingKey },
    );
    const newOf = new Map<string, C[]>();
    for (const p of rotating) newOf.set(p.id, [...(first.get(p.id) ?? []), ...(extra.get(p.id) ?? []), ...slabs.get(p.id)!.map((x) => x.c)]);
    // 3) EV repair: swap cards between packs (same tier both ways) until each pack is back at its EV (kept in band),
    //    first never handing a pack back a card it had.
    const placedNow = new Set([...newOf.values()].flat().map((c) => c.id));
    const spare = cands.filter((x) => !placedNow.has(x.c.id)).map((x) => x.c);
    const targetEv = new Map<string, number>();
    for (const p of rotating) {
      const old = (oldOf.get(p.id) ?? []).filter((x) => x.v > 0);
      const band = evBand(p)!;
      const ev = evPct(old.reduce((a, x) => a + x.v, 0), old.length, p) ?? band.aim;
      targetEv.set(p.id, Math.min(Math.max(ev, band.lo), Math.min(band.hi, band.aim + 0.5)));
    }
    repairEv(rotating, newOf, spare, valueOf, targetEv, stale);
    // Then without that limit for any pack still off target (it may take back a card it had).
    repairEv(rotating, newOf, spare, valueOf, targetEv);
    for (const p of rotating) newOf.set(p.id, [...(unpriced.get(p.id) ?? []), ...newOf.get(p.id)!]);
    const fails = new Map<string, string>();
    for (const p of rotating) {
      const why = refusal(p, shape(p, cardsOf(p.id)), shape(p, newOf.get(p.id)!));
      if (why) fails.set(p.id, why);
    }
    if (!fails.size) {
      dealtOf = newOf;
      break;
    }
    // The deal has some randomness: try a couple of fresh deals before leaving a pack out. Still refusing after the last
    // round: no re-deal at all rather than a half-checked one (the swaps below still run).
    if (round >= 2) for (const [id, why] of fails) skip.set(id, why);
  }
  // Swaps: every pack that takes part, the ones the re-deal left out, and the off-shelf lenders.
  const pools = new Map<string, C[]>(packs.map((p) => [p.id, dealtOf.get(p.id) ?? cardsOf(p.id)]));
  const inPack = () => new Set([...pools.values()].flat().map((c) => c.id));
  const held = inPack();
  swapFresh(
    packs.filter((p) => !rotationEligible(p, now, lenders.has(p.id))),
    pools,
    [...pooled, ...free].filter((x) => !held.has(x.c.id)).map((x) => x.c),
    valueOf,
    { prevPack, had: new Map([...oldOf].map(([id, xs]) => [id, new Set(xs.map((x) => x.c.printingKey))])), rng, shared },
  );
  const plans = packs.map((p): RotationPackPlan<C> => {
    const old = cardsOf(p.id);
    const pool = pools.get(p.id)!;
    const oldIds = new Set(old.map((c) => c.id));
    const newIds = new Set(pool.map((c) => c.id));
    const adds = pool.filter((c) => !oldIds.has(c.id));
    const removes = old.filter((c) => !newIds.has(c.id));
    const rotated = adds.length > 0 || removes.length > 0;
    const floors = routeFloors(p);
    const hitFloor = floors ? floors[Math.max(0, floors.length - 2)] : Infinity;
    return {
      packId: p.id,
      title: p.title,
      rotated,
      reason: rotated ? null : (skip.get(p.id) ?? null),
      before: shape(p, old),
      after: shape(p, pool),
      pool,
      adds,
      removes,
      freshPct: pool.length ? Math.round((adds.length / pool.length) * 1000) / 10 : 0,
      newHits: adds.filter((c) => (valueOf.get(c.id) ?? 0) >= hitFloor).sort((a, b) => (valueOf.get(b.id) ?? 0) - (valueOf.get(a.id) ?? 0)),
    };
  });
  const placed = inPack();
  return {
    plans,
    toMarket: pooled.filter((x) => !placed.has(x.c.id)).map((x) => x.c),
    pooledFree: free.filter((x) => placed.has(x.c.id)).map((x) => x.c),
  };
}

// ---------- Database ----------

/** The shared-pool packs on sale (SITE_BLEND_PACKS) as the planner needs them. */
export function sharedPools(packs: Pack[]): SharedPool[] {
  return packs.flatMap((p) => {
    const from = blendConfig().get(p.id);
    if (!from?.length || !p.active) return [];
    const rules = blendRules(p.id);
    const draws = new Set([p.id, ...from]);
    return [{
      id: p.id,
      perCard: p.priceBits, // one card per pack, like blendState
      draws: (id) => draws.has(id),
      counts: (c, v, packId) => applyBlendRules([{ ...c, packId }], { ...rules, maxJapanesePct: null }, () => v).pool.length > 0,
      byLanguage: rules.englishOnly || rules.maxJapanesePct != null,
    }];
  });
}

/** `refused` = packs the pool safety check turned down on an earlier try this run (pack id → why): left out of the deal. */
async function loadRotation(db: PrismaClient | Prisma.TransactionClient, now: Date, refused: ReadonlyMap<string, string> = new Map()) {
  const packs = await db.sitePack.findMany({ where: { kind: "pack" }, orderBy: { sortOrder: "asc" } });
  // A pack with cards staged by staff is mid-restock: leave it alone.
  const open = await db.siteRestock.findMany({ where: { status: "STAGED", packId: { in: packs.map((p) => p.id) } }, select: { id: true, packId: true } });
  const busy = new Set<string>();
  for (const r of open) if (await db.siteCopy.count({ where: { restockId: r.id, status: { in: [...UNPOOLED_STATUSES, "POOLED"] } } })) busy.add(r.packId);
  // A Grail Escape card is on top of its pool for the hour: plan as if it weren't there. Same for a copy saved for a
  // scheduled chase that already sits in a pool: it stays where it is.
  const pooledRows = await db.siteCopy.findMany({
    where: { status: "POOLED", packId: { in: packs.map((p) => p.id) }, ownerId: null, id: { notIn: savedCopies() }, ...notEscapeLocked() },
  });
  const listedBefore = new Date(now.getTime() - DRAFT_HOLD_MIN * 60_000);
  const freeRows = await db.siteCopy.findMany({
    where: { ...unpooledFree(), demo: false, OR: [{ autoRestock: true }, { createdAt: { lte: listedBefore } }] },
    orderBy: { createdAt: "asc" },
    take: 3000,
  });
  const [pooledVals, freeVals] = await Promise.all([retailOf(db, pooledRows), retailOf(db, freeRows)]);
  // Cards a Daily Spin or Spark Shop pool still needs stay out of packs (same as Auto-Pick).
  const valueOf = new Map<string, number>(freeRows.map((c, i) => [c.id, freeVals[i] ?? 0]));
  const forPrizes = new Set([...(await planPrizeFill(db, await poolStates(db), freeRows, valueOf)).values()].flat().map((c) => c.id));
  const out = (id: string) => busy.has(id) || refused.has(id);
  const plan = planRotation(
    packs.map((p) => (out(p.id) ? { ...p, active: false } : p)),
    pooledRows.map((c, i) => ({ c, v: pooledVals[i] ?? 0, packId: c.packId! })),
    freeRows.map((c, i) => ({ c, v: freeVals[i] ?? 0 })).filter((x) => !forPrizes.has(x.c.id)),
    now,
    Math.random,
    // Off-shelf pools that still trade cards: retired lenders, and a pack that comes back soon (Grail, Dec 26-28 2026).
    { lenders: new Set([...retiredSources(), ...returningPacks(now)].filter((id) => !out(id))), shared: sharedPools(packs) },
  );
  for (const pl of plan.plans) {
    if (busy.has(pl.packId)) pl.reason = "Has cards staged for a restock";
    else if (refused.has(pl.packId)) pl.reason = `Left out: ${refused.get(pl.packId)}`;
  }
  const vals = new Map<string, number>([...pooledRows.map((c, i) => [c.id, pooledVals[i] ?? 0] as const), ...freeRows.map((c, i) => [c.id, freeVals[i] ?? 0] as const)]);
  return { packs, plan, vals };
}

const cardView = (c: SiteCopy, vals: Map<string, number>) => ({ id: c.id, title: c.title, condition: c.condition, retailBits: vals.get(c.id) ?? 0, slot: c.slot, pocket: c.pocket });

function rotationView(plan: ReturnType<typeof planRotation<SiteCopy>>, vals: Map<string, number>) {
  return {
    packs: plan.plans.map((pl) => ({
      packId: pl.packId,
      title: pl.title,
      rotated: pl.rotated,
      reason: pl.reason,
      before: pl.before,
      after: pl.after,
      added: pl.adds.length,
      removed: pl.removes.length,
      freshPct: pl.freshPct,
      newHits: pl.newHits.slice(0, 8).map((c) => cardView(c, vals)),
    })),
    toMarket: plan.toMarket.length,
    fromMarket: plan.pooledFree.length,
  };
}

/**
 * Staff / scheduled Fresh Shuffle. apply=false previews it. apply=true plans, then locks only the packs that change and
 * publishes one "Fresh Shuffle" version per pack in one short transaction (refused if a pool changed after planning).
 */
export async function rotatePools(db: PrismaClient, actor: string, apply: boolean, now = new Date()) {
  if (!apply) {
    const { plan, vals } = await loadRotation(db, now);
    return { applied: false, ...rotationView(plan, vals) };
  }
  // Plan OUTSIDE the transaction (Dec 10 2026 nightly check): planning reads every pool + free card and prices them,
  // which grew past the 90 s transaction limit. It ran while every pack was locked, so pack openings queued behind it
  // timed out (16 opening 500s, 5-6 AM CT). Now the locks are held only for the writes; the conditional updates below
  // (and the staged-restock re-check) refuse the shuffle if a pool changed after planning.
  // Dec 23 2026 nightly check: two mornings running the safety check refused the Booster Mystery Box's part of the deal
  // (104-105% EV, the planner's estimate differs from its exact check), which rolled back the whole shuffle, so no pack
  // got fresh cards. Now a refused pack is left out and the rest are dealt again, up to GUARD_SKIP_MAX packs.
  return skipRefusedPacks((refused) => applyRotation(db, actor, now, refused));
}
export const GUARD_SKIP_MAX = 3;

/** Runs `attempt` with the packs refused so far; on a pool safety check refusal, leaves that pack out and tries again
 *  (each pack at most once, at most GUARD_SKIP_MAX packs). Any other error, or a repeat, is thrown as before. */
export async function skipRefusedPacks<T>(attempt: (refused: ReadonlyMap<string, string>) => Promise<T>): Promise<T> {
  const refused = new Map<string, string>();
  for (;;) {
    try {
      return await attempt(refused);
    } catch (e) {
      if (!(e instanceof PoolGuardRefused) || refused.has(e.packId) || refused.size >= GUARD_SKIP_MAX) throw e;
      refused.set(e.packId, e.message);
      console.warn(`[fresh-shuffle] ${e.packId} left out of this shuffle (pool safety check): ${e.message}`);
    }
  }
}

async function applyRotation(db: PrismaClient, actor: string, now: Date, refused: ReadonlyMap<string, string>) {
  const { packs, plan, vals } = await loadRotation(db, now, refused);
  const moving = plan.plans.filter((pl) => pl.rotated);
  if (!moving.length) throw new RestockError("No pack would change. Pools may be too small to swap yet, or every pack is busy.");
  const out = await db.$transaction(
    async (tx) => {
      for (const id of moving.map((pl) => pl.packId).sort()) await lockPack(tx, id);
      const staged = await tx.siteRestock.findMany({ where: { status: "STAGED", packId: { in: moving.map((pl) => pl.packId) } }, select: { id: true } });
      for (const r of staged)
        if (await tx.siteCopy.count({ where: { restockId: r.id, status: { in: [...UNPOOLED_STATUSES, "POOLED"] } } }))
          throw new RestockError("A pool changed while shuffling. Try again.");
      const prev = new Map<string, number>();
      for (const pl of moving) prev.set(pl.packId, (await ensureBaseline(tx, pl.packId, actor)).version!);
      const events: { copyId: string; fromStatus: string; toStatus: string; actor: string; reason: string }[] = [];
      // 1) Everything leaving a pool goes to the Card Shop first (another pack may take it in step 2).
      const goingTo = new Map<string, string>();
      for (const pl of moving) for (const c of pl.adds) goingTo.set(c.id, pl.packId);
      for (const pl of moving) {
        if (!pl.removes.length) continue;
        // Slabs and sealed never go to the Card Shop: they wait in Draft (Trevor, Dec 8 2026).
        let n = 0;
        for (const to of ["FOR_SALE", "DRAFT"] as const) {
          const ids = pl.removes.filter((c) => removedTo(c) === to).map((c) => c.id);
          if (ids.length) n += (await tx.siteCopy.updateMany({ where: { id: { in: ids }, status: "POOLED", packId: pl.packId, ownerId: null, restockId: null }, data: { status: to, packId: null } })).count;
        }
        if (n !== pl.removes.length) throw new RestockError("A pool changed while shuffling. Try again.");
        const v = prev.get(pl.packId)! + 1;
        for (const c of pl.removes)
          if (!goingTo.has(c.id)) {
            const to = removedTo(c);
            events.push({ copyId: c.id, fromStatus: "POOLED", toStatus: to, actor, reason: `${ROTATION_NOTE} v${v}: ${pl.packId} pool → ${to === "FOR_SALE" ? "Card Shop" : "Drafts"}` });
          }
      }
      // 2) Deal the new cards in. Conditional: a market card someone bought meanwhile is skipped.
      const result: { packId: string; version: number; added: number; removed: number; poolSize: number; freshPct: number }[] = [];
      for (const pl of moving) {
        const v = prev.get(pl.packId)! + 1;
        const addIds = pl.adds.map((c) => c.id);
        if (addIds.length)
          await tx.siteCopy.updateMany({
            where: { id: { in: addIds }, status: { in: UNPOOLED_STATUSES }, ownerId: null, restockId: null },
            data: { status: "POOLED", packId: pl.packId, autoRestock: false },
          });
        const added = addIds.length ? await tx.siteCopy.findMany({ where: { id: { in: addIds }, status: "POOLED", packId: pl.packId } }) : [];
        for (const c of added) {
          const from = pl.adds.find((x) => x.id === c.id)!;
          const was = from.status === "POOLED" ? `${from.packId} pool` : from.status === "DRAFT" ? "Drafts" : "Card Shop";
          events.push({ copyId: c.id, fromStatus: from.status, toStatus: "POOLED", actor, reason: `${ROTATION_NOTE} v${v}: ${was} → ${pl.packId} pool` });
        }
        const pack = packs.find((p) => p.id === pl.packId)!;
        const rec = await recordVersion(tx, pack, v, added, pl.removes.map((c) => c.id), null, { actor, note: ROTATION_NOTE, auto: actor === AUTO_ACTOR });
        result.push({ packId: pl.packId, version: rec.version!, added: added.length, removed: pl.removes.length, poolSize: rec.poolSize ?? 0, freshPct: pl.freshPct });
      }
      if (events.length) await tx.siteCopyEvent.createMany({ data: events });
      return { versions: result, view: rotationView(plan, vals) };
    },
    { timeout: 30_000, maxWait: 10_000 },
  );
  await db.appValue.upsert({
    where: { key: LAST_KEY },
    create: { key: LAST_KEY, value: JSON.stringify({ at: now.toISOString(), actor, versions: out.versions }) },
    update: { value: JSON.stringify({ at: now.toISOString(), actor, versions: out.versions }) },
  });
  console.info(`[fresh-shuffle] ${actor} ${JSON.stringify(out.versions)}${refused.size ? ` (left out: ${[...refused.keys()].join(", ")})` : ""}`);
  return { applied: true, versions: out.versions, leftOut: [...refused.keys()], ...out.view };
}

// ---------- Schedule ----------

const SETTINGS_KEY = "cardbit-site:rotation";
const CLAIM_KEY = "cardbit-site:rotation-claim";
const LAST_KEY = "cardbit-site:rotation-last";
export const AUTO_ACTOR = "auto-shuffle";
export type RotationSettings = { on: boolean; days: number; hour: number };
export const ROTATION_DEFAULTS: RotationSettings = { on: false, days: 3, hour: 5 };

export async function rotationSettings(db: PrismaClient) {
  const [row, last] = await Promise.all([db.appValue.findUnique({ where: { key: SETTINGS_KEY } }), db.appValue.findUnique({ where: { key: LAST_KEY } })]);
  let s: RotationSettings = { ...ROTATION_DEFAULTS };
  try {
    if (row) s = { ...s, ...(JSON.parse(row.value) as Partial<RotationSettings>) };
  } catch {
    /* keep defaults */
  }
  let lastRun: { at: string; actor: string; versions: unknown[] } | null = null;
  try {
    lastRun = last ? JSON.parse(last.value) : null;
  } catch {
    lastRun = null;
  }
  return { ...s, lastRun, timeZone: "America/Chicago" };
}

export async function saveRotationSettings(db: PrismaClient, b: Record<string, unknown>, actor: string) {
  const cur = await rotationSettings(db);
  const int = (v: unknown, lo: number, hi: number, label: string, dflt: number) => {
    if (v === undefined) return dflt;
    const n = Number(v);
    if (!Number.isInteger(n) || n < lo || n > hi) throw new RestockError(`${label} must be a whole number from ${lo} to ${hi}.`);
    return n;
  };
  const s: RotationSettings = {
    on: b.on === undefined ? cur.on : b.on === true,
    days: int(b.days, 1, 14, "Days between shuffles", cur.days),
    hour: int(b.hour, 0, 23, "Hour", cur.hour),
  };
  const value = JSON.stringify(s);
  await db.appValue.upsert({ where: { key: SETTINGS_KEY }, create: { key: SETTINGS_KEY, value }, update: { value } });
  console.info(`[fresh-shuffle] settings ${value} by ${actor}`);
  return rotationSettings(db);
}

export function centralHour(now: Date) {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23" }).format(now));
}

/** Called every minute by the restock clock: runs the scheduled Fresh Shuffle once when it is due. */
export async function maybeRotate(db: PrismaClient, now = new Date()) {
  const s = await rotationSettings(db);
  if (!s.on || centralHour(now) !== s.hour) return null;
  // A staff Shuffle Now counts as this cycle's run: the next scheduled one is N days after it (on that day's hour).
  if (s.lastRun && now.getTime() - Date.parse(s.lastRun.at) < (s.days * 24 - 20) * 60 * 60_000) return null;
  // Atomic claim: one instance, once per cycle (a little under N days so the run hour doesn't drift).
  const since = new Date(now.getTime() - (s.days * 24 - 2) * 60 * 60_000);
  const claimed = await db.$queryRaw<{ key: string }[]>`
    INSERT INTO "AppValue" ("key", "value", "updatedAt") VALUES (${CLAIM_KEY}, ${now.toISOString()}, ${now})
    ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "updatedAt" = EXCLUDED."updatedAt"
    WHERE "AppValue"."updatedAt" <= ${since}
    RETURNING "key"`;
  if (!claimed.length) return null;
  try {
    return await rotatePools(db, AUTO_ACTOR, true, now);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // Retry a few times only, spaced out, and only when a pool changed under it (e.g. a restock was mid-publish).
    // Any other failure waits for the next cycle. Before Dec 10 2026 every failure retried each minute for the whole
    // hour, and each try held the pack locks, which blocked pack openings for an hour.
    const tries = await rotationTries(db, now, s.days);
    const retry = e instanceof RestockError && /pool changed/i.test(msg) && tries < ROTATION_MAX_TRIES;
    console.error(`[fresh-shuffle] scheduled run failed (try ${tries}${retry ? `, retrying in ${ROTATION_RETRY_MIN} min` : ", next cycle"}): ${msg}`);
    if (retry) {
      // Re-arm the claim so it becomes claimable again ROTATION_RETRY_MIN minutes from now (same hour only).
      const at = new Date(now.getTime() + ROTATION_RETRY_MIN * 60_000 - (s.days * 24 - 2) * 60 * 60_000);
      await db.appValue.update({ where: { key: CLAIM_KEY }, data: { updatedAt: at } }).catch(() => undefined);
    }
    return null;
  }
}

export const ROTATION_MAX_TRIES = 3;
export const ROTATION_RETRY_MIN = 10;
const TRIES_KEY = "cardbit-site:rotation-tries";
/** Counts this cycle's scheduled tries (a cycle = the same run day); returns the count including this one. */
async function rotationTries(db: PrismaClient, now: Date, days: number) {
  const row = await db.appValue.findUnique({ where: { key: TRIES_KEY } });
  let t = { since: now.toISOString(), n: 0 };
  try {
    const v = row ? JSON.parse(row.value) : null;
    if (v && now.getTime() - Date.parse(v.since) < (days * 24 - 20) * 60 * 60_000) t = v;
  } catch {
    /* fresh count */
  }
  t.n += 1;
  const value = JSON.stringify(t);
  await db.appValue.upsert({ where: { key: TRIES_KEY }, create: { key: TRIES_KEY, value }, update: { value } });
  return t.n;
}
