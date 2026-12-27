// Verified Shuffle: per-customer commit-reveal seeds for every paid pack opening on the site.
//
// How a draw works (Boxed.gg calls theirs "Provably Fair"; ours is a physical-card version):
// - Each customer has one active server seed. We show its SHA-256 hash before any opening, so the
//   seed can't be changed afterwards. The customer can set their own client seed at any time.
// - Opening n with that seed uses nonce n. The pack's remaining cards are listed in a fixed order
//   (copy id ascending) and drawn without replacement. Pick i (0-based) takes index
//     HMAC_SHA256(key = serverSeed, msg = `${clientSeed}:${nonce}:${i}`) → first 13 hex digits → integer
//     mod (cards left)
//   from the list, removing each pick before the next.
// - Rule 2, "Different Cards" (Trevor, Nov 27 2026): a pack never holds two copies of the same printing
//   (same TCGplayer product, finish and language, any condition). Every possible pack made of different
//   printings is numbered and one number is picked:
//     R = HMAC_SHA256(key = serverSeed, msg = `${clientSeed}:${nonce}`) → all 64 hex digits → integer
//         mod (number of possible packs)
//   See distinctDraw() for the numbering. Each possible pack is equally likely, so every copy's chance is
//   exact and the pack page odds come from the same count. Openings made before Nov 27 2026 used rule 1
//   (the pick-by-pick formula above) and still verify with it; every seed active at the switch was revealed.
// - Rule 3, "Language Cap" (Trevor, Dec 9 2026, Booster Mystery Box): rule 2 plus a most-per-pack limit on one
//   kind of item (the box: at most 3 Japanese packs). Only possible packs within the limit are numbered, the
//   same way as rule 2 (a printing over the limit is skipped). With no capped printings it numbers exactly like
//   rule 2. The opening records the limit and which printings count toward it (drawCap).
// - Rule 4, "Box Minimum" (Trevor, Dec 27 2026, Madness Box): rule 3, and the items must add up to at least a set number
//   of Cardbits. The pack is picked exactly as in rule 3; if it is worth less, it is picked again with
//     HMAC_SHA256(key = serverSeed, msg = `${clientSeed}:${nonce}:r1`), then r2, r3 …
//   and the first one at or over the minimum is the result. So every possible pack at or over the minimum is equally
//   likely, and none under it can come out. The opening records the minimum, each copy's value at the draw (up to the
//   minimum) and how many times it was picked again (drawFloor). The odds count only packs at or over the minimum.
// - When the customer rotates the seed, we reveal the old one. Anyone can then recompute every
//   opening made with it (the Verified Shuffle page does it in the browser).
import { createHash, createHmac, randomBytes } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { advisoryLock } from "../core/lock-wait.server";
import { listMode, listVersionId } from "../store/pick-list";
import { belowCount, belowTable, belowWith, bestPack, type FloorGroup } from "./draw-floor";

type Db = PrismaClient | Prisma.TransactionClient;

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const newServerSeed = () => randomBytes(32).toString("hex");
const newClientSeed = () => randomBytes(8).toString("hex");

export class FairInputError extends Error {
  readonly code = "invalid";
}

/** Index for pick i out of `left` remaining cards. Shared by server, tests and the browser verifier. */
export function fairIndex(serverSeed: string, clientSeed: string, nonce: number, i: number, left: number) {
  const h = createHmac("sha256", serverSeed).update(`${clientSeed}:${nonce}:${i}`).digest("hex");
  return parseInt(h.slice(0, 13), 16) % left;
}

/** Draw `count` items from `pool` (already in fixed order) without replacement. */
export function fairDraw<T>(pool: readonly T[], count: number, serverSeed: string, clientSeed: string, nonce: number): T[] {
  const left = pool.slice();
  const out: T[] = [];
  for (let i = 0; i < count; i++) out.push(left.splice(fairIndex(serverSeed, clientSeed, nonce, i, left.length), 1)[0]);
  return out;
}

/** Current draw rule for new openings. 1 = pick by pick (before Nov 27 2026), 2 = different printings per pack.
 *  3 = rule 2 with a per-pack limit on capped printings (packs with a cap, Dec 9 2026). */
export const DRAW_RULE = 2;
export const DRAW_RULE_CAPPED = 3;
/** Rule 3 (or 2, without a cap) plus a least total value per pack (Madness Box, Dec 27 2026). */
export const DRAW_RULE_FLOOR = 4;

/** Per-pack limit for rule 3: `flags[i]` = pool copy i counts toward the limit; at most `max` such cards per pack. */
export type DrawCap = { flags: readonly boolean[]; max: number };

/** Rule 4: a pack's items add up to at least `min` Cardbits; `values[i]` = pool copy i's value now. */
export type DrawFloor = { values: readonly number[]; min: number };
/** Times a pack may be picked again before the pool counts as sold out. The list keeps most of its packs over the minimum
 *  (store/pick-mix.ts), so this many in a row only happens when next to none of them reach it. */
export const MAX_REDRAWS = 20_000;

/** A cap that can bind: some copy counts toward it and the limit is below the pack size. */
const capBinds = (cap: DrawCap | null | undefined, k: number): cap is DrawCap => !!cap && cap.max < k && cap.flags.some(Boolean);

/** Ways to choose k different groups (one copy each) with at most `max` capped groups. */
function capCount(weights: readonly number[], capped: readonly boolean[], k: number, max: number) {
  // dp[r][s] = ways with r groups chosen, s of them capped.
  let dp = Array.from({ length: k + 1 }, () => new Array<bigint>(max + 1).fill(0n));
  dp[0][0] = 1n;
  weights.forEach((w0, j) => {
    if (!w0) return;
    const w = BigInt(w0), f = capped[j] ? 1 : 0;
    const nx = dp.map((row) => row.slice());
    for (let r = 1; r <= k; r++) for (let s = f; s <= max; s++) nx[r][s] += w * dp[r - 1][s - f];
    dp = nx;
  });
  return dp[k].reduce((a, v) => a + v, 0n);
}

/**
 * Group label for each copy of an id-ordered pool: the position of the first copy with the same printing.
 * Copies with the same label are the same card; the labels reveal nothing else.
 */
export function printingGroups(ordered: readonly { printingKey: string }[]) {
  const first = new Map<string, number>();
  return ordered.map((c, i) => {
    if (!first.has(c.printingKey)) first.set(c.printingKey, i);
    return first.get(c.printingKey)!;
  });
}

/** Copy indexes per printing, printings in order of first appearance. */
function groupLists(groups: readonly number[]) {
  const members = new Map<number, number[]>();
  groups.forEach((g, i) => {
    const l = members.get(g);
    if (l) l.push(i);
    else members.set(g, [i]);
  });
  return [...members.values()];
}

/** Elementary symmetric sums e_0..e_k of the weights, as BigInt (e_r = ways to choose r different groups, one copy each). */
function esym(weights: readonly number[], k: number) {
  const e = [1n, ...new Array<bigint>(k).fill(0n)];
  for (const w of weights) for (let r = k; r >= 1; r--) e[r] += BigInt(w) * e[r - 1];
  return e;
}

/** Number of different packs of `k` cards with no printing twice, given copies per printing. */
export function distinctPacks(weights: readonly number[], k: number, capped?: readonly boolean[] | null, max?: number | null) {
  if (capped && max != null && max < k && capped.some(Boolean)) return capCount(weights, capped, k, max);
  return esym(weights, k)[k];
}

/**
 * Most packs the pool can still fill with `k` different printings each: largest p ≤ cards/k with
 * Σ min(copies, p) ≥ k·p. Copies past that wait for a restock that adds other cards.
 */
export function maxDistinctPacks(weights: readonly number[], k: number, capped?: readonly boolean[] | null, max?: number | null) {
  const n = weights.reduce((a, w) => a + w, 0);
  // With a cap (rule 3), each pack also needs k − max different uncapped printings.
  const free = capped && max != null && max < k ? weights.filter((_, j) => !capped[j]) : null;
  for (let p = Math.floor(n / k); p > 0; p--) {
    if (weights.reduce((a, w) => a + Math.min(w, p), 0) < k * p) continue;
    if (free && free.reduce((a, w) => a + Math.min(w, p), 0) < (k - max!) * p) continue;
    return p;
  }
  return 0;
}

/**
 * Exact chances for a rule 2 pack. `tierOf(i)` names copy i's tier. Returns each copy's chance of being in the
 * pack (every copy of a printing is equally likely) and each tier's chance of at least one card in the pack.
 */
export function distinctOdds(groups: readonly number[], k: number, tierOf: (i: number) => string, hitTiers: ReadonlySet<string> = new Set(), cap?: DrawCap | null, floor?: DrawFloor | null) {
  if (floor && floor.min > 0) return flooredOdds(groups, k, tierOf, hitTiers, cap, floor);
  if (capBinds(cap, k)) return cappedOdds(groups, k, tierOf, hitTiers, cap);
  const lists = groupLists(groups);
  const weights = lists.map((l) => l.length);
  const e = esym(weights, k);
  const total = e[k];
  const ratio = (num: bigint) => (total > 0n ? Number((num * 1_000_000_000_000n) / total) / 1e12 : 0);
  const copy = new Array<number>(groups.length).fill(0);
  for (const l of lists) {
    // e_{k-1} without this group: f_r = e_r − w·f_{r-1}.
    const w = BigInt(l.length);
    let f = 1n;
    for (let r = 1; r <= k - 1; r++) f = e[r] - w * f;
    const each = ratio(f);
    for (const i of l) copy[i] = each;
  }
  const tiers = new Map<string, number>();
  for (const name of new Set(groups.map((_, i) => tierOf(i)))) {
    const without = lists.map((l) => l.filter((i) => tierOf(i) !== name).length);
    tiers.set(name, total > 0n ? 1 - ratio(esym(without, k)[k]) : 0);
  }
  // Per card (Dec 5 2026, Booster odds per card): every card of a pack is drawn the same way, so a tier's odds for
  // each card = expected cards of that tier in the pack ÷ k (sums to 100%).
  const perCard = new Map<string, number>();
  copy.forEach((x, i) => perCard.set(tierOf(i), (perCard.get(tierOf(i)) ?? 0) + x / Math.max(k, 1)));
  // Chance of at least one card from any of hitTiers (the pack page's "Rare or Better in X% of Packs" line).
  const hitWithout = lists.map((l) => l.filter((i) => !hitTiers.has(tierOf(i))).length);
  const hit = hitTiers.size && total > 0n ? 1 - ratio(esym(hitWithout, k)[k]) : 0;
  return { copy, tiers, perCard, hit };
}

/** distinctOdds for rule 3: same answers, counted only over packs within the cap. */
function cappedOdds(groups: readonly number[], k: number, tierOf: (i: number) => string, hitTiers: ReadonlySet<string>, cap: DrawCap) {
  const lists = groupLists(groups);
  const weights = lists.map((l) => l.length);
  const capped = lists.map((l) => !!cap.flags[l[0]]);
  const count = (w: readonly number[]) => capCount(w, capped, k, cap.max);
  const total = count(weights);
  const ratio = (num: bigint) => (total > 0n ? Number((num * 1_000_000_000_000n) / total) / 1e12 : 0);
  const copy = new Array<number>(groups.length).fill(0);
  // Printings with the same number of copies (and the same side of the cap) have the same chance: count each kind once.
  // The Madness Box lists about 600 printings (Dec 27 2026).
  const known = new Map<string, number>();
  lists.forEach((l, j) => {
    const kind = `${weights[j]}:${capped[j]}`;
    let each = known.get(kind);
    if (each == null) known.set(kind, (each = l.length ? ratio(total - count(weights.map((w, x) => (x === j ? 0 : w)))) / l.length : 0));
    for (const i of l) copy[i] = each;
  });
  const tiers = new Map<string, number>();
  for (const name of new Set(groups.map((_, i) => tierOf(i)))) {
    const without = lists.map((l) => l.filter((i) => tierOf(i) !== name).length);
    tiers.set(name, total > 0n ? 1 - ratio(count(without)) : 0);
  }
  const perCard = new Map<string, number>();
  copy.forEach((x, i) => perCard.set(tierOf(i), (perCard.get(tierOf(i)) ?? 0) + x / Math.max(k, 1)));
  const hitWithout = lists.map((l) => l.filter((i) => !hitTiers.has(tierOf(i))).length);
  const hit = hitTiers.size && total > 0n ? 1 - ratio(count(hitWithout)) : 0;
  return { copy, tiers, perCard, hit };
}

/** Pool copies as the box minimum counts them: one entry per printing, in groupLists order. */
const floorGroups = (lists: readonly (readonly number[])[], cap: DrawCap | null, floor: DrawFloor, keep: (i: number) => boolean = () => true): FloorGroup[] =>
  lists.map((l) => ({ capped: !!cap?.flags[l[0]], copies: l.filter(keep).map((i) => floor.values[i] ?? 0) }));

/** Rule 4 odds take about 50 ms for a list of 1,500 items, and every catalog read asks for the same pool again. */
const flooredKnown = new Map<string, ReturnType<typeof countFloored>>();
function flooredOdds(groups: readonly number[], k: number, tierOf: (i: number) => string, hitTiers: ReadonlySet<string>, cap: DrawCap | null | undefined, floor: DrawFloor) {
  const names = groups.map((_, i) => tierOf(i));
  const key = [k, floor.min, cap ? cap.max : "", [...hitTiers].join(), groups.join(), floor.values.join(), cap ? cap.flags.map(Number).join("") : "", names.join()].join("|");
  let odds = flooredKnown.get(key);
  if (odds) flooredKnown.delete(key); // back in as the newest
  else odds = countFloored(groups, k, (i) => names[i], hitTiers, cap, floor);
  flooredKnown.set(key, odds);
  if (flooredKnown.size > 12) flooredKnown.delete(flooredKnown.keys().next().value!);
  return odds;
}

/** distinctOdds for rule 4: the counts of rules 2 and 3 less the packs under the minimum. */
function countFloored(groups: readonly number[], k: number, tierOf: (i: number) => string, hitTiers: ReadonlySet<string>, cap: DrawCap | null | undefined, floor: DrawFloor) {
  const lists = groupLists(groups);
  const binds = capBinds(cap, k) ? cap : null;
  const max = binds ? binds.max : k;
  const capped = lists.map((l) => !!binds?.flags[l[0]]);
  // Whole numbers held in doubles: exact below 2^53, which is a pool of about 4,000 different items at five per pack.
  const ways = (w: readonly number[]) => {
    const dp = Array.from({ length: k + 1 }, () => new Array<number>(max + 1).fill(0));
    dp[0][0] = 1;
    w.forEach((n, j) => { const f = capped[j] ? 1 : 0; if (n) for (let r = k; r >= 1; r--) for (let s = max; s >= f; s--) dp[r][s] += n * dp[r - 1][s - f]; });
    return dp;
  };
  const sum = (row: readonly number[], upTo = max) => { let t = 0; for (let s = 0; s <= upTo; s++) t += row[s]; return t; };
  const weights = lists.map((l) => l.length), all = ways(weights);
  const mine = floorGroups(lists, binds, floor), table = belowTable(mine, k, max, floor.min);
  const total = sum(all[k]) - belowCount(table);
  const ratio = (n: number) => (total > 0 ? Math.max(0, n) / total : 0);
  const copy = new Array<number>(groups.length).fill(0);
  // Packs holding one given copy: the same for every printing with this many copies on this side of the cap ...
  const known = new Map<string, number>();
  const holding = (j: number) => {
    const kind = `${weights[j]}:${capped[j]}`;
    let n = known.get(kind);
    if (n == null) {
      const f = capped[j] ? 1 : 0, w = weights[j], out = Array.from({ length: k }, () => new Array<number>(max + 1).fill(0));
      out[0][0] = 1;
      for (let r = 1; r < k; r++) for (let s = 0; s <= max; s++) out[r][s] = all[r][s] - (s >= f ? w * out[r - 1][s - f] : 0);
      known.set(kind, (n = sum(out[k - 1], max - f)));
    }
    return n;
  };
  // ... less the ones under the minimum, which depend on its value.
  lists.forEach((l, j) => {
    const under = belowWith(table, mine[j]);
    for (const i of l) copy[i] = ratio(holding(j) - (under.get(floor.values[i] ?? 0) ?? 0));
  });
  // At least one item from a set of copies = 1 − the packs with none of them.
  const without = (out: (i: number) => boolean) => {
    const rest = lists.map((l) => l.filter((i) => !out(i)).length), clear = sum(ways(rest)[k]);
    // Copies that can't be in a pack under the minimum don't change that count.
    const cheap = groups.some((_, i) => out(i) && (floor.values[i] ?? 0) < floor.min);
    return clear - belowCount(cheap ? belowTable(floorGroups(lists, binds, floor, (i) => !out(i)), k, max, floor.min) : table);
  };
  const tiers = new Map<string, number>(), perCard = new Map<string, number>();
  for (const name of new Set(groups.map((_, i) => tierOf(i)))) tiers.set(name, total > 0 ? 1 - ratio(without((i) => tierOf(i) === name)) : 0);
  copy.forEach((x, i) => perCard.set(tierOf(i), (perCard.get(tierOf(i)) ?? 0) + x / Math.max(k, 1)));
  const hit = hitTiers.size && total > 0 ? 1 - ratio(without((i) => hitTiers.has(tierOf(i)))) : 0;
  return { copy, tiers, perCard, hit };
}

/**
 * Rule 2 draw: indexes (into the id-ordered pool) of a pack with `count` different printings.
 * Printings are taken in order of first appearance; copies of a printing in id order. Possible packs are
 * numbered by walking the printings: for printing j with w copies, the numbers that include it come first,
 * w·e_{r-1}(later printings) of them (copy = number ÷ e_{r-1}(later), rest = number mod e_{r-1}(later)),
 * then the ones that skip it. R picks one number. Returns null when no such pack exists.
 */
export function distinctDraw(groups: readonly number[], count: number, serverSeed: string, clientSeed: string, nonce: number, cap?: DrawCap | null): number[] | null {
  const packs = numberPacks(groups, count, cap);
  return packs.total === 0n ? null : packs.at(seedNumber(serverSeed, `${clientSeed}:${nonce}`) % packs.total);
}
const seedNumber = (serverSeed: string, msg: string) => BigInt(`0x${createHmac("sha256", serverSeed).update(msg).digest("hex")}`);

/** Every possible pack of a pool, numbered: how many there are, and pack number R (indexes into the pool). */
function numberPacks(groups: readonly number[], count: number, cap?: DrawCap | null) {
  const lists = groupLists(groups);
  // Rule 3: printings that count toward the cap, and how many may be in one pack. Without one, max = count and
  // nothing is capped, which numbers exactly like rule 2.
  const binds = capBinds(cap, count);
  const max = binds ? cap!.max : count;
  const capped = lists.map((l) => binds && !!cap!.flags[l[0]]);
  // suffix[j][r][a] = packs of r different printings from j.. (end) with at most a capped ones
  const suffix: bigint[][][] = new Array(lists.length + 1);
  suffix[lists.length] = Array.from({ length: count + 1 }, (_, r) => new Array<bigint>(max + 1).fill(r === 0 ? 1n : 0n));
  for (let j = lists.length - 1; j >= 0; j--) {
    const w = BigInt(lists[j].length), f = capped[j] ? 1 : 0;
    const next = suffix[j + 1];
    suffix[j] = next.map((row, r) => row.map((v, a) => (r === 0 || a < f ? v : v + w * next[r - 1][a - f])));
  }
  const at = (number: bigint) => {
    let R = number;
    const out: number[] = [];
    let r = count, a = max;
    for (let j = 0; j < lists.length && r > 0; j++) {
      const f = capped[j] ? 1 : 0;
      if (a < f) continue; // over the cap: no possible pack takes this printing now
      const w = BigInt(lists[j].length);
      const rest = suffix[j + 1][r - 1][a - f];
      if (R < w * rest) {
        out.push(lists[j][Number(R / rest)]);
        R %= rest;
        r--;
        a -= f;
      } else R -= w * rest;
    }
    return out;
  };
  return { total: suffix[0][count][max], at };
}

/**
 * Rule 4 draw: the rule 2 or 3 pack, picked again until its copies add up to at least floor.min. `redraws` = how many
 * times it was picked again. null = no possible pack reaches the minimum (or next to none do): the pack is sold out.
 */
export function floorDraw(groups: readonly number[], count: number, serverSeed: string, clientSeed: string, nonce: number, cap: DrawCap | null | undefined, floor: DrawFloor) {
  const binds = capBinds(cap, count) ? cap : null;
  if ((bestPack(floorGroups(groupLists(groups), binds, floor), count, binds ? binds.max : count) ?? -1) < floor.min) return null;
  const packs = numberPacks(groups, count, cap);
  for (let n = 0; n <= MAX_REDRAWS; n++) {
    const idx = packs.at(seedNumber(serverSeed, `${clientSeed}:${nonce}${n ? `:r${n}` : ""}`) % packs.total);
    if (idx.reduce((t, i) => t + (floor.values[i] ?? 0), 0) >= floor.min) return { idx, redraws: n };
  }
  return null;
}

export class NoDistinctPack extends Error {}

/**
 * One pack drawn by the live rules (rule 2, or rule 3 with a cap) from a fresh random seed, recording nothing. For
 * staff demo stock, so test packs follow the same draw as paid ones (Trevor, Dec 9 2026). null = no possible pack.
 */
export function randomPackDraw<T extends { id: string; printingKey: string }>(pool: readonly T[], count: number, capRule: { counts: (c: T) => boolean; max: number } | null = null, floorRule: { value: (c: T) => number; min: number } | null = null): T[] | null {
  const ordered = [...pool].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const cap: DrawCap | null = capRule ? { flags: ordered.map(capRule.counts), max: capRule.max } : null;
  const groups = printingGroups(ordered);
  const idx = floorRule
    ? floorDraw(groups, count, newServerSeed(), newClientSeed(), 0, cap, { values: ordered.map(floorRule.value), min: floorRule.min })?.idx
    : distinctDraw(groups, count, newServerSeed(), newClientSeed(), 0, capBinds(cap, count) ? cap : null);
  return idx ? idx.map((i) => ordered[i]) : null;
}

/** The customer's active seed, created on first use. */
export async function activeSeed(db: Db, customerId: string) {
  const cur = await db.siteFairSeed.findFirst({ where: { customerId, revealedAt: null }, orderBy: { createdAt: "desc" } });
  if (cur) return cur;
  const serverSeed = newServerSeed();
  // ON CONFLICT DO NOTHING: a concurrent first use (unique partial index) keeps the other row.
  await db.siteFairSeed.createMany({ data: [{ customerId, serverSeed, serverSeedHash: sha256(serverSeed), clientSeed: newClientSeed() }], skipDuplicates: true });
  return db.siteFairSeed.findFirstOrThrow({ where: { customerId, revealedAt: null }, orderBy: { createdAt: "desc" } });
}

/**
 * Draw for an opening inside the caller's transaction (which already holds the customer lock),
 * advance the nonce and record everything needed to verify it later.
 */
export async function drawForOpening<T extends { id: string; printingKey: string }>(
  tx: Prisma.TransactionClient,
  customerId: string,
  openingId: string,
  pool: readonly T[],
  count: number,
  poolVersion: number | null = null,
  capRule: { counts: (c: T) => boolean; max: number } | null = null,
  /** Shared-pool pack: the published version of every pool the union came from. */
  poolVersions: { packId: string; version: number }[] | null = null,
  /** Rule 4: the least a pack's items may add up to, by each copy's value now. */
  floorRule: { value: (c: T) => number; min: number } | null = null,
) {
  const seed = await activeSeed(tx, customerId);
  const ordered = [...pool].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const groups = printingGroups(ordered);
  const cap: DrawCap | null = capRule ? { flags: ordered.map(capRule.counts), max: capRule.max } : null;
  const rule3 = capBinds(cap, count);
  const floor: DrawFloor | null = floorRule ? { values: ordered.map(floorRule.value), min: floorRule.min } : null;
  const over = floor ? floorDraw(groups, count, seed.serverSeed, seed.clientSeed, seed.nonce, rule3 ? cap : null, floor) : null;
  const idx = floor ? over?.idx : distinctDraw(groups, count, seed.serverSeed, seed.clientSeed, seed.nonce, rule3 ? cap : null);
  if (!idx) throw new NoDistinctPack("Not enough different cards left for a pack.");
  const picks = idx.map((i) => ordered[i]);
  await tx.siteFairSeed.update({ where: { id: seed.id }, data: { nonce: { increment: 1 } } });
  await tx.siteOpeningFair.create({
    data: {
      openingId,
      seedId: seed.id,
      serverSeedHash: seed.serverSeedHash,
      clientSeed: seed.clientSeed,
      nonce: seed.nonce,
      poolIds: ordered.map((c) => c.id),
      pickIds: picks.map((c) => c.id),
      poolVersion,
      ...(poolVersions ? { poolVersions } : {}),
      drawRule: floor ? DRAW_RULE_FLOOR : rule3 ? DRAW_RULE_CAPPED : DRAW_RULE,
      poolGroups: groups,
      // Rule 3: the limit and the group labels (see printingGroups) that count toward it.
      drawCap: rule3 ? { max: cap!.max, groups: [...new Set(groups.filter((_, i) => cap!.flags[i]))] } : undefined,
      // Rule 4: the minimum, each copy's value at this draw (up to the minimum: more changes nothing) and the redraws.
      drawFloor: floor ? { min: floor.min, values: floor.values.map((v) => Math.min(v, floor.min)), redraws: over!.redraws } : undefined,
    },
  });
  return picks;
}

/** Change the client seed for future openings (letters, numbers, - and _, 1–64 chars). */
export async function setClientSeed(db: Db, customerId: string, raw: string) {
  const clientSeed = raw.trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(clientSeed)) throw new FairInputError("Use 1–64 letters, numbers, dashes or underscores.");
  const seed = await activeSeed(db, customerId);
  await db.siteFairSeed.update({ where: { id: seed.id }, data: { clientSeed } });
}

/** Reveal the active server seed and start a new one (keeps the client seed). */
export async function rotateSeed(db: PrismaClient, customerId: string) {
  return db.$transaction(async (tx) => {
    await advisoryLock(tx, `site-customer:${customerId}`);
    const cur = await activeSeed(tx, customerId);
    await tx.siteFairSeed.update({ where: { id: cur.id }, data: { revealedAt: new Date() } });
    const serverSeed = newServerSeed();
    return tx.siteFairSeed.create({ data: { customerId, serverSeed, serverSeedHash: sha256(serverSeed), clientSeed: cur.clientSeed } });
  });
}

/** What the Verified Shuffle page shows the signed-in customer. Server seeds only once revealed. */
export async function fairView(db: Db, customerId: string, take = 50, packId?: string) {
  const seed = await activeSeed(db, customerId);
  const rows = await db.siteOpeningFair.findMany({
    where: { opening: packId ? { customerId, packId } : { customerId } },
    orderBy: { createdAt: "desc" },
    take,
    include: { seed: true, opening: { select: { packId: true, createdAt: true, sealed: true } } },
  });
  const pickIds = rows.flatMap((r) => r.pickIds as string[]);
  const copies = pickIds.length ? await db.siteCopy.findMany({ where: { id: { in: pickIds } }, select: { id: true, title: true } }) : [];
  const title = new Map(copies.map((c) => [c.id, c.title]));
  const packs = await db.sitePack.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.opening.packId))] } }, select: { id: true, title: true } });
  const packTitle = new Map(packs.map((p) => [p.id, p.title]));
  return {
    active: { serverSeedHash: seed.serverSeedHash, clientSeed: seed.clientSeed, nonce: seed.nonce },
    openings: rows.map((r) => ({
      openingId: r.openingId,
      packId: r.opening.packId,
      packTitle: packTitle.get(r.opening.packId) ?? r.opening.packId,
      at: r.opening.createdAt.toISOString(),
      serverSeedHash: r.serverSeedHash,
      serverSeed: r.seed.revealedAt ? r.seed.serverSeed : null,
      clientSeed: r.clientSeed,
      nonce: r.nonce,
      poolVersion: r.poolVersion,
      poolVersions: (r.poolVersions as { packId: string; version: number }[] | null) ?? null,
      drawRule: r.drawRule,
      poolGroups: r.opening.sealed || !Array.isArray(r.poolGroups) ? [] : (r.poolGroups as number[]),
      drawCap: r.opening.sealed ? null : ((r.drawCap as { max: number; groups: number[] } | null) ?? null),
      drawFloor: r.opening.sealed ? null : ((r.drawFloor as { min: number; values: number[]; redraws: number } | null) ?? null),
      poolIds: r.opening.sealed ? [] : (r.poolIds as string[]),
      pickIds: r.opening.sealed ? [] : (r.pickIds as string[]),
      picks: r.opening.sealed ? [] : (r.pickIds as string[]).map((id) => title.get(id) ?? "Card"),
      sealed: r.opening.sealed,
    })),
  };
}

/**
 * Public proof for one pack (Provably Fair badge on pack pages, Trevor Nov 30 2026): the draw rule, the
 * current published pool version with its SHA-256 hash, and how many paid openings carry a Verified Shuffle
 * record. No customer data, no card values. null when the pack doesn't exist or isn't a sold pack.
 */
export async function packProof(db: Db, packId: string) {
  const pack = await db.sitePack.findUnique({ where: { id: packId }, select: { id: true, title: true, cardsPerPack: true, kind: true } });
  if (!pack || pack.kind !== "pack") return null;
  // A list pack's published versions are its lists (Dec 23 2026).
  const from = listMode(packId) === "on" ? listVersionId(packId) : packId;
  const [latest, versions, openings] = await Promise.all([
    db.siteRestock.findFirst({
      where: { packId: from, status: "LIVE" },
      orderBy: { version: "desc" },
      select: { version: true, liveAt: true, poolHash: true, poolSize: true },
    }),
    db.siteRestock.count({ where: { packId: from, status: "LIVE" } }),
    db.siteOpeningFair.count({ where: { opening: { packId } } }),
  ]);
  return {
    packId: pack.id,
    title: pack.title,
    cardsPerPack: pack.cardsPerPack,
    versions,
    openings,
    latest: latest && latest.version && latest.poolHash
      ? { version: latest.version, at: latest.liveAt?.toISOString() ?? null, poolHash: latest.poolHash, poolSize: latest.poolSize ?? 0 }
      : null,
  };
}
