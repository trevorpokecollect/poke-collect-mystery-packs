// Priority sets (Trevor, Dec 10 2026: "I'm listing a lot of Aura Seeker cards, I want these to get into pools ASAP even
// if it means replacing current cards if there isn't room").
// Cards whose set name matches a priority set:
// - skip the 2-hour new-listing hold, so the next automatic restock (every ~10 minutes) may pool them;
// - are dealt before every other listed card in that restock;
// - and when no pack has room for one (its tier is full or the pack sits at its EV ceiling), it SWAPS in for a pooled
//   card of the same tier and close value in a pack whose Pool Rules take it. The card it replaces goes back to the
//   Card Shop (slabs and sealed back to Draft), where a later restock may pool it again.
// A swap never moves a pack's EV out of band (or further from target), never changes its tier counts, keeps mix caps
// and the per-pool copy cap, and never replaces another priority card. Each pack that changes gets one published pool
// version (note "Priority Swap") under the same pack lock openings take, so it stays provably fair.
// Settings: AppValue cardbit-site:priority-sets {sets: string[]} (staff intent "priority-sets"); env SITE_PRIORITY_SETS
// ("Aura Seeker|Other Set") is used when nothing is saved.
// New listings (Trevor, Dec 10 2026: "newly listed cards get priority in general ... fill gaps as priority, then swap
// stale cards out until the fresh stuff gets hit"): a staff-listed single (not a sell-back) is a priority card for its
// first `newHours` hours (default 48; 0 = off; AppValue {newHours} or env SITE_PRIORITY_NEW_HOURS). Unlike priority
// sets it still waits the 2-hour new-listing hold. Restocks fill open room first (priority cards first in line); only
// then do swaps run, and a swap replaces the STALEST same-tier card (listed longest ago) among those close in value.
// A priority card is never swapped out, so fresh cards stay until they're pulled.
import type { Prisma, PrismaClient, SiteCopy } from "@prisma/client";
import {
  RestockError,
  addType,
  applyRestock,
  capBreak,
  ceilingFor,
  copyCap,
  ensureBaseline,
  evBand,
  evPct,
  isPrizePool,
  lockPack,
  packEnded,
  poolStates,
  retailOf,
  routeFloors,
  ruleBreak,
  unpooledFree,
  type PoolState,
  type RuleCard,
} from "./restock.server";
import { floorTier } from "../store/tiers";

export const PRIORITY_KEY = "cardbit-site:priority-sets";
export const PRIORITY_NOTE = "Priority Swap";
const MAX_SETS = 10;
/** Same as restock's DRAFT_HOLD_MIN (kept here to avoid an import cycle on a value). */
const NEW_LISTING_HOLD_MIN = 120;

const cleanSets = (raw: unknown): string[] =>
  [...new Set((Array.isArray(raw) ? raw : []).map((s) => (typeof s === "string" ? s.trim() : "")).filter((s) => s.length >= 3 && s.length <= 80))].slice(0, MAX_SETS);

/** The priority set names (matched case-insensitively anywhere in a copy's set name). */
export async function prioritySets(db: Pick<PrismaClient, "appValue">): Promise<string[]> {
  const row = await db.appValue.findUnique({ where: { key: PRIORITY_KEY } });
  if (row) {
    try {
      return cleanSets((JSON.parse(row.value) as { sets?: unknown }).sets);
    } catch {
      return [];
    }
  }
  return cleanSets((process.env.SITE_PRIORITY_SETS ?? "").split(/[|,]/));
}

export async function savePrioritySets(db: Pick<PrismaClient, "appValue">, b: Record<string, unknown>, actor: string) {
  if (b.sets !== undefined && !Array.isArray(b.sets)) throw new RestockError("Send the priority sets as a list of set names.");
  const sets = b.sets === undefined ? await prioritySets(db) : cleanSets(b.sets);
  const newHours = b.newHours === undefined ? await priorityNewHours(db) : cleanHours(b.newHours);
  if (newHours == null) throw new RestockError("New-listing priority hours must be a number from 0 to 336.");
  const value = JSON.stringify({ sets, newHours, by: actor, at: new Date().toISOString() });
  await db.appValue.upsert({ where: { key: PRIORITY_KEY }, create: { key: PRIORITY_KEY, value }, update: { value } });
  console.info(`[priority-sets] ${value}`);
  return { sets, newHours };
}

export const DEFAULT_NEW_HOURS = 48;
const cleanHours = (raw: unknown): number | null => {
  const n = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 24 * 14 ? n : null;
};

/** How many hours a new staff listing stays a priority card (0 = off). */
export async function priorityNewHours(db: Pick<PrismaClient, "appValue">): Promise<number> {
  const row = await db.appValue.findUnique({ where: { key: PRIORITY_KEY } });
  if (row) {
    try {
      const h = cleanHours((JSON.parse(row.value) as { newHours?: unknown }).newHours);
      if (h != null) return h;
    } catch {
      /* fall through */
    }
  }
  return cleanHours(process.env.SITE_PRIORITY_NEW_HOURS) ?? DEFAULT_NEW_HOURS;
}

/** Everything that makes a card a priority card: set names, plus listings newer than `newSince`. */
export type PriorityRule = { sets: readonly string[]; newSince: Date | null };
export async function priorityRule(db: Pick<PrismaClient, "appValue">, now = new Date()): Promise<PriorityRule> {
  const hours = await priorityNewHours(db);
  return { sets: await prioritySets(db), newSince: hours > 0 ? new Date(now.getTime() - hours * 3_600_000) : null };
}
const asRule = (r: readonly string[] | PriorityRule): PriorityRule => ("sets" in r && !Array.isArray(r) ? (r as PriorityRule) : { sets: r as readonly string[], newSince: null });
export const ruleOn = (r: PriorityRule) => r.sets.length > 0 || r.newSince != null;

type PriCard = { setName?: string | null; createdAt?: Date | null; autoRestock?: boolean | null; demo?: boolean | null; kind?: string | null };
/** A new staff listing (not a sell-back, not demo, singles only) inside the priority window. */
export const isNewListing = (c: PriCard, newSince: Date | null) =>
  !!newSince && !!c.createdAt && !c.autoRestock && !c.demo && (c.kind ?? "card") === "card" && c.createdAt.getTime() >= newSince.getTime();

export const isPriority = (c: PriCard, rule: readonly string[] | PriorityRule) => {
  const r = asRule(rule);
  const s = (c.setName ?? "").toLowerCase();
  return (!!s && r.sets.some((x) => s.includes(x.toLowerCase()))) || isNewListing(c, r.newSince);
};

/** Prisma filter for copies in a priority set (null when there are none). */
export const priorityWhere = (sets: readonly string[]): Prisma.SiteCopyWhereInput | null =>
  sets.length ? { OR: sets.map((s) => ({ setName: { contains: s, mode: "insensitive" as const } })) } : null;

type Mix = NonNullable<PoolState["mix"]>;
const removeType = (m: Mix, c: RuleCard): Mix => {
  const back = addType({}, c);
  const out = { ...m };
  for (const [t, n] of Object.entries(back)) out[t] = Math.max(0, (out[t] ?? 0) - (n ?? 0));
  return out;
};

export type SwapCard = RuleCard & { id: string; printingKey: string; kind?: string | null; createdAt?: Date | null; autoRestock?: boolean | null; demo?: boolean | null };
export type SwapPlan<C extends SwapCard = SwapCard> = Map<string, { adds: C[]; removes: C[] }>;

/** A pack priority cards may swap into (null = may). */
export function swapEligible(p: PoolState["pack"], now = new Date()) {
  if (isPrizePool(p)) return "Prize pool";
  if (!p.active) return "Not on sale";
  if (!p.autoDrafts) return "Auto-Fill is off";
  if (p.targetEvPct == null || !evBand(p)) return "No Target EV set";
  if (packEnded(p, now)) return "This limited pack has ended";
  if (!routeFloors(p)) return "Tier floors not set for every tier";
  return null;
}

/**
 * Pure planner. For each free priority card (highest value first) it looks through the packs (the one that runs out
 * soonest first) for a pooled non-priority card of the same kind and tier whose swap keeps the pack's EV in band
 * (or brings it closer to target), its mix caps and its copy cap. Among swaps close in value (within 15% or 50
 * Cardbits) the stalest card (listed longest ago) goes; otherwise the closest value wins. States are updated in place.
 */
export function planPrioritySwaps<C extends SwapCard>(
  states: PoolState[],
  pooled: Map<string, { c: C; v: number }[]>,
  cands: { c: C; v: number }[],
  rule: readonly string[] | PriorityRule,
): SwapPlan<C> {
  const sets = asRule(rule);
  const plan: SwapPlan<C> = new Map();
  const gone = new Set<string>();
  const copies = new Map<string, Map<string, number>>();
  for (const [packId, cs] of pooled) {
    const m = new Map<string, number>();
    for (const x of cs) m.set(x.c.printingKey, (m.get(x.c.printingKey) ?? 0) + 1);
    copies.set(packId, m);
  }
  const hours = (st: PoolState) => {
    const packs = st.cards / Math.max(st.pack.cardsPerPack, 1);
    return st.opensPerHour && st.opensPerHour > 0 ? packs / st.opensPerHour : 1e6 + packs;
  };
  const order = [...states].sort((a, b) => hours(a) - hours(b));
  for (const x of [...cands].filter((y) => y.v > 0).sort((a, b) => b.v - a.v)) {
    let best: { st: PoolState; out: { c: C; v: number }; d: number } | null = null;
    const tol = Math.max(x.v * 0.15, 50);
    const age = (c: C) => (c.createdAt ? c.createdAt.getTime() : Number.POSITIVE_INFINITY);
    // Close swaps beat far ones; among close ones the stalest card goes (Trevor, Dec 10 2026).
    const beats = (out: { c: C }, d: number) => {
      if (!best) return true;
      const near = d <= tol, bestNear = best.d <= tol;
      if (near !== bestNear) return near;
      if (near && age(out.c) !== age(best.out.c)) return age(out.c) < age(best.out.c);
      return d < best.d;
    };
    for (const st of order) {
      const p = st.pack;
      if (!st.cards || ruleBreak(p, x.c, x.v)) continue;
      const keys = copies.get(p.id) ?? new Map<string, number>();
      if ((keys.get(x.c.printingKey) ?? 0) >= copyCap(p, x.v)) continue;
      const floors = routeFloors(p)!;
      const tier = floorTier(x.v, floors);
      const band = evBand(p)!;
      // Stay inside the band itself (not just under the loop ceiling) so the automatic Reshuffle right after has nothing to undo.
      const hi = Math.min(band.hi, ceilingFor(p));
      const before = evPct(st.retail, st.cards, p);
      for (const out of pooled.get(p.id) ?? []) {
        if (gone.has(out.c.id) || isPriority(out.c, sets)) continue;
        if ((out.c.kind ?? "card") !== (x.c.kind ?? "card")) continue;
        if (floorTier(out.v, floors) !== tier) continue;
        if (out.c.printingKey === x.c.printingKey) continue;
        const d = Math.abs(out.v - x.v);
        if (!beats(out, d)) continue;
        const after = evPct(st.retail - out.v + x.v, st.cards, p);
        if (after == null) continue;
        const inBand = after >= band.lo && after <= hi;
        const closer = before != null && Math.abs(after - band.aim) <= Math.abs(before - band.aim);
        if (!inBand && !closer) continue;
        if (st.mix && capBreak(p, addType(removeType(st.mix, out.c), x.c), st.cards, x.c)) continue;
        best = { st, out, d };
      }
      // The pack that runs out soonest takes the card when it has any same-tier swap close in value.
      if (best && best.st === st && best.d <= tol) break;
    }
    if (!best) continue;
    const { st, out } = best;
    gone.add(out.c.id);
    st.retail += x.v - out.v;
    if (st.mix) st.mix = addType(removeType(st.mix, out.c), x.c);
    const keys = copies.get(st.pack.id) ?? copies.set(st.pack.id, new Map()).get(st.pack.id)!;
    keys.set(out.c.printingKey, Math.max(0, (keys.get(out.c.printingKey) ?? 0) - 1));
    keys.set(x.c.printingKey, (keys.get(x.c.printingKey) ?? 0) + 1);
    const mine = plan.get(st.pack.id) ?? plan.set(st.pack.id, { adds: [], removes: [] }).get(st.pack.id)!;
    mine.adds.push(x.c);
    mine.removes.push(out.c);
  }
  return plan;
}

/**
 * Swap free priority cards into packs that had no room for them (runs after each automatic restock). Packs with cards
 * staged by staff are left alone. Returns one entry per pack version published.
 */
export async function runPrioritySwaps(db: PrismaClient, rule?: readonly string[] | PriorityRule, now = new Date()) {
  const names = rule ? asRule(rule) : await priorityRule(db, now);
  const ors: Prisma.SiteCopyWhereInput[] = [...(priorityWhere(names.sets)?.OR ?? [])];
  // New listings still wait the 2-hour hold before they may swap in.
  if (names.newSince) ors.push({ autoRestock: false, createdAt: { gte: names.newSince, lte: new Date(now.getTime() - NEW_LISTING_HOLD_MIN * 60_000) } });
  if (!ors.length) return [];
  const free = await db.siteCopy.findMany({ where: { ...unpooledFree(), demo: false, kind: "card", OR: ors }, take: 1000 });
  if (!free.length) return [];
  const states = [...(await poolStates(db)).values()].filter((st) => !swapEligible(st.pack));
  const lanes: PoolState[] = [];
  for (const st of states) {
    const open = await db.siteRestock.findFirst({ where: { packId: st.pack.id, status: "STAGED" }, select: { id: true } });
    if (open && (await db.siteCopy.count({ where: { restockId: open.id } }))) continue;
    lanes.push(st);
  }
  if (!lanes.length) return [];
  const pooledRows = await db.siteCopy.findMany({ where: { status: "POOLED", packId: { in: lanes.map((st) => st.pack.id) }, ownerId: null, restockId: null } });
  const pooledVals = await retailOf(db, pooledRows);
  const pooled = new Map<string, { c: SiteCopy; v: number }[]>();
  pooledRows.forEach((c, i) => {
    const list = pooled.get(c.packId!) ?? pooled.set(c.packId!, []).get(c.packId!)!;
    list.push({ c, v: pooledVals[i] ?? 0 });
  });
  const freeVals = await retailOf(db, free);
  const plan = planPrioritySwaps(lanes, pooled, free.map((c, i) => ({ c, v: freeVals[i] ?? 0 })), names);
  const out: { packId: string; version: number; swapped: number }[] = [];
  for (const [packId, { adds, removes }] of plan) {
    const st = lanes.find((s) => s.pack.id === packId)!;
    try {
      const v = await db.$transaction(
        async (tx) => {
          await lockPack(tx, packId);
          const prev = await ensureBaseline(tx, packId, "priority-swap");
          // Pair each add with its removal and keep only pairs whose cards are both still where they were.
          const addNow = new Map((await tx.siteCopy.findMany({ where: { id: { in: adds.map((c) => c.id) }, ...unpooledFree() } })).map((c) => [c.id, c]));
          const remNow = new Map((await tx.siteCopy.findMany({ where: { id: { in: removes.map((c) => c.id) }, status: "POOLED", packId, ownerId: null, restockId: null } })).map((c) => [c.id, c]));
          const staged: SiteCopy[] = [];
          adds.forEach((a, i) => {
            const r = removes[i];
            if (addNow.has(a.id) && remNow.has(r.id)) staged.push(addNow.get(a.id)!, remNow.get(r.id)!);
          });
          if (!staged.length) return null;
          return applyRestock(tx, st.pack, prev, staged, null, { actor: "priority-swap", note: PRIORITY_NOTE, auto: true });
        },
        { timeout: 20_000 },
      );
      if (v) out.push({ packId, version: v.version!, swapped: (v.addIds as string[]).length });
    } catch (e) {
      console.error(`[priority-swap] ${packId} failed`, e);
    }
  }
  if (out.length) console.info(`[priority-swap] ${JSON.stringify(out)}`);
  return out;
}
