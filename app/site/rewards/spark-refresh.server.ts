/* Spark Shop refresh (Trevor, Dec 31 2026: "Can we have the spark shop refresh every 3 days", "Just swap them out with
   cards in packs"). Auto-Fill only replaces a Spark Shop card once somebody redeems it, so cards nobody wants never left.
   Every few days each unredeemed shop card trades places with a single from a pack:
     - One for one: the shop and every pack keep their number of cards.
     - The two cards are close in value and the shop card lands in the same tier of that pack, so tier odds stay as they
       were. A pack's EV (and that of the shared-pool packs drawing from it) moves by at most SWAP_EV_ROOM points.
     - The card coming in fits the same Fill Rule range, so the shop keeps its spread of prices. One copy per printing,
       and nothing that left the shop in the last AWAY_DAYS days. Popular Pokemon are slightly preferred.
     - Never taken from a pack: its top 3 cards, Mythics, slabs, sealed, staged, event-locked or saved copies.
     - A shop card no pack can take (e.g. every pack already holds 5 copies) stays where it is.
   Every pool that changes gets one published version (NOTE), all in one transaction under the locks openings and
   redemptions take, marked automatic so it sends no Pack Restocked messages.
   Config: SITE_SPARK_REFRESH="3@3" = every 3 days at 3 AM Central. "dry:3@3" logs a plan once after a start and changes
   nothing. Unset or "off" = no refresh. State: AppValue "site:spark-refresh". */
import type { PrismaClient, SiteCopy } from "@prisma/client";
import { chaseAppeal } from "../core/chase-appeal";
import { copyKind, ensureBaseline, exactEvPct, fillTargets, inRange, lockPack, MAX_COPIES_PER_POOL, mythicOnlyByRefill, packEnded, PoolGuardRefused, recordVersion, refreshEvBoost, RestockError, retailOf, routeFloors, ruleBreak, savedCopies, UNPOOLED_STATUSES, evBand, type FillTarget, type PoolState } from "../core/restock.server";
import { canReplace, centralHour, poolInfo, replaceIn, rotationEligible, sharedPools, SWAP_EV_ROOM, type PoolItem, type RotCard, type SharedPool } from "../core/rotation.server";
import { isBlend } from "../store/blend";
import { centralDay } from "../engage/grail-escape.server";
import { SPARK_SHOP_POOL } from "./spark-shop.server";

const KEY = "site:spark-refresh";
const ACTOR = "auto:spark-refresh";
export const SPARK_REFRESH_NOTE = "Spark Shop Refresh";
/** The refresh done by hand before this existed: the first automatic one is counted from it. */
const FIRST_DAY = "2026-12-29";
const RUN_WINDOW_HOURS = 3;
const MAX_TRIES = 3;
/** Cards that left the shop in this many days (a refresh, or by hand) don't come back yet. */
const AWAY_DAYS = 10;
/** How close in value the two cards must be; the second pass places what the first could not. */
const CLOSE = [0.08, 0.2];
const TOP_KEPT = 3;

type Pack = PoolState["pack"];

export function sparkRefreshConfig(env: Record<string, string | undefined> = process.env): { days: number; hour: number; dry: boolean } | null {
  const m = /^(dry:)?\s*(\d{1,2})@(\d{1,2})$/i.exec((env.SITE_SPARK_REFRESH ?? "").trim());
  return m && Number(m[2]) >= 1 && Number(m[2]) <= 30 && Number(m[3]) <= 23 ? { days: Number(m[2]), hour: Number(m[3]), dry: !!m[1] } : null;
}

export type SparkSwap<C> = { packId: string; /** Leaves the shop, joins the pack. */ out: C; /** Leaves the pack, joins the shop. */ in: C };
/**
 * Which pack card each shop card trades places with (pure). Priciest shop cards pick first: they have the fewest matches.
 * `pools` = every pack's cards (they count toward totals); `mayLeave(card, packId)` = may this pack card go to the shop.
 */
export function planSparkSwaps<C extends RotCard>(
  shop: Parameters<typeof ruleBreak>[0],
  targets: FillTarget[],
  shopCards: C[],
  packs: Pack[],
  pools: Map<string, C[]>,
  valueOf: Map<string, number>,
  mayLeave: (c: C, packId: string) => boolean,
  opts: { recent?: ReadonlySet<string>; shared?: SharedPool[]; rng?: () => number } = {},
): SparkSwap<C>[] {
  const rng = opts.rng ?? Math.random;
  const val = (c: C) => valueOf.get(c.id) ?? 0;
  const assign = new Map([...pools].map(([id, cards]) => [id, [...cards]]));
  const info = new Map<string, NonNullable<ReturnType<typeof poolInfo>> & { lo: number; hi: number; taken: number }>();
  for (const p of packs) {
    const i = poolInfo(p, assign.get(p.id), valueOf);
    if (!i) continue;
    const ev = i.retail / i.unit;
    const band = evBand(p);
    info.set(p.id, { ...i, taken: 0, lo: Math.min(ev, Math.max(ev - SWAP_EV_ROOM, band?.lo ?? 0)) * i.unit, hi: Math.max(ev, Math.min(ev + SWAP_EV_ROOM, band?.hi ?? Infinity)) * i.unit });
  }
  // Shared-pool packs draw from these pools: the two cards must count the same for them, and their total holds too.
  const shared = (opts.shared ?? []).map((s) => {
    let n = 0;
    for (const [id, cards] of assign) if (s.draws(id)) for (const c of cards) if (val(c) > 0 && s.counts(c, val(c), id)) n++;
    return { ...s, moved: 0, room: (SWAP_EV_ROOM * s.perCard * n) / 100 };
  });
  const jp = (c: C) => c.language.toLowerCase() === "japanese";
  const cands: PoolItem<C>[] = [];
  for (const id of info.keys()) for (const c of pools.get(id)!) if (val(c) > 0 && copyKind(c) === "card" && mayLeave(c, id)) cands.push({ c, v: val(c), owner: id });
  const rangeOf = (v: number) => targets.findIndex((t) => inRange(v, t));
  // One copy per printing, and nothing the shop holds now or held lately.
  const seen = new Set([...shopCards.map((c) => c.printingKey), ...(opts.recent ?? [])]);
  const used = new Set<string>();
  const swaps: SparkSwap<C>[] = [];
  const left = new Set(shopCards.filter((c) => val(c) > 0));
  for (const close of CLOSE) {
    for (const y of [...left].sort((a, b) => val(b) - val(a))) {
      const v = val(y);
      const near = Math.max(25, v * close);
      const range = rangeOf(v);
      const old: PoolItem<C> = { c: y, v, owner: null };
      let best: PoolItem<C> | null = null;
      let bestScore = Infinity;
      for (const x of cands) {
        if (Math.abs(x.v - v) > near || used.has(x.c.id) || seen.has(x.c.printingKey)) continue;
        const to = rangeOf(x.v);
        if (targets.length && (range < 0 ? to < 0 : to !== range)) continue;
        const i = info.get(x.owner!)!;
        const score = Math.abs(x.v - v) / near - 0.4 * chaseAppeal(x.c) + (10 * i.taken) / i.n + rng() * 0.5;
        if (score >= bestScore) continue;
        const d = v - x.v;
        if (i.retail + d > i.hi || i.retail + d < i.lo) continue;
        if (shared.some((s) => {
          if (!s.draws(x.owner!)) return false;
          const counts = s.counts(x.c, x.v, x.owner!);
          return counts !== s.counts(y, v, x.owner!) || (s.byLanguage && jp(x.c) !== jp(y)) || (counts && Math.abs(s.moved + d) > s.room);
        })) continue;
        if (ruleBreak(shop, x.c, x.v) || !canReplace(i, old, x)) continue;
        best = x;
        bestScore = score;
      }
      if (!best) continue;
      const i = info.get(best.owner!)!;
      for (const s of shared) if (s.draws(best.owner!) && s.counts(best.c, best.v, best.owner!)) s.moved += v - best.v;
      replaceIn(i, assign.get(best.owner!)!, old, best);
      i.taken++;
      used.add(best.c.id);
      seen.add(best.c.printingKey);
      left.delete(y);
      swaps.push({ packId: best.owner!, out: y, in: best.c });
    }
  }
  return swaps;
}

type State = { day?: string; tryDay?: string; tries?: number };
async function readState(db: PrismaClient): Promise<State> {
  const row = await db.appValue.findUnique({ where: { key: KEY } });
  try { return row ? (JSON.parse(row.value) as State) ?? {} : {}; } catch { return {}; }
}
async function writeState(db: PrismaClient, s: State) {
  const value = JSON.stringify(s);
  await db.appValue.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
}

/** Printings taken out of the shop lately, read from its published versions. */
async function recentlyLeft(db: PrismaClient, now: Date) {
  const versions = await db.siteRestock.findMany({ where: { packId: SPARK_SHOP_POOL, status: "LIVE", liveAt: { gte: new Date(now.getTime() - AWAY_DAYS * 86_400_000) } }, select: { removeIds: true } });
  const ids = [...new Set(versions.flatMap((v) => (Array.isArray(v.removeIds) ? (v.removeIds as string[]) : [])))];
  const rows = ids.length ? await db.siteCopy.findMany({ where: { id: { in: ids } }, select: { printingKey: true } }) : [];
  return new Set(rows.map((r) => r.printingKey));
}

/**
 * Packs that may trade cards with the shop: those of a Fresh Shuffle, plus shared-pool packs on sale. They have no Target
 * EV, so a Fresh Shuffle skips them, but Pixel and Sapphire own most of the cheap singles: without them only 29 of 82
 * cards changed on Jan 1 2027. Their own pool and what they draw each keep their EV within SWAP_EV_ROOM.
 */
export const mayTrade = (p: Pack, now = new Date()) =>
  !rotationEligible(p, now) || (isBlend(p.id) && p.active && p.kind === "pack" && !packEnded(p, now) && !!routeFloors(p));

/** The plan from the live pools (writes nothing). `skip` = packs left out. */
async function loadPlan(db: PrismaClient, skip: ReadonlySet<string>, now: Date) {
  await refreshEvBoost(db);
  const shop = await db.sitePack.findUnique({ where: { id: SPARK_SHOP_POOL } });
  if (!shop || shop.kind !== "sparks") return null;
  const all = await db.sitePack.findMany({ where: { kind: "pack" } });
  const saved = new Set(savedCopies());
  const shopRows = await db.siteCopy.findMany({ where: { packId: SPARK_SHOP_POOL, status: "POOLED", ownerId: null, demo: false } });
  const rows = await db.siteCopy.findMany({ where: { packId: { in: all.map((p) => p.id) }, status: "POOLED", ownerId: null } });
  // A pack with cards staged for a restock is about to change: leave it alone.
  const open = await db.siteRestock.findMany({ where: { status: "STAGED", packId: { in: all.map((p) => p.id) } }, select: { id: true, packId: true } });
  const waiting = open.length ? await db.siteCopy.groupBy({ by: ["restockId"], where: { restockId: { in: open.map((r) => r.id) }, status: { in: [...UNPOOLED_STATUSES, "POOLED"] } }, _count: { _all: true } }) : [];
  const busy = new Set(open.filter((r) => waiting.some((w) => w.restockId === r.id)).map((r) => r.packId));
  const packs = all.filter((p) => !skip.has(p.id) && !busy.has(p.id) && mayTrade(p, now));
  const [shopVals, vals] = await Promise.all([retailOf(db, shopRows), retailOf(db, rows)]);
  const valueOf = new Map<string, number>([...shopRows.map((c, i) => [c.id, shopVals[i] ?? 0] as const), ...rows.map((c, i) => [c.id, vals[i] ?? 0] as const)]);
  const pools = new Map<string, SiteCopy[]>();
  for (const c of rows) {
    // Event-locked cards sit on top of their pool: plan as if they weren't there.
    if (c.restockId) continue;
    const list = pools.get(c.packId!);
    if (list) list.push(c);
    else pools.set(c.packId!, [c]);
  }
  const stay = new Set<string>();
  for (const p of packs) {
    const cards = pools.get(p.id) ?? [];
    for (const c of [...cards].sort((a, b) => valueOf.get(b.id)! - valueOf.get(a.id)!).slice(0, TOP_KEPT)) stay.add(c.id);
    for (const c of cards) if (c.demo || saved.has(c.id) || mythicOnlyByRefill(p, valueOf.get(c.id)!)) stay.add(c.id);
  }
  const free = shopRows.filter((c) => !c.restockId && !saved.has(c.id));
  const swaps = planSparkSwaps(shop, fillTargets(shop.fillTargets), free, packs, pools, valueOf, (c) => !stay.has(c.id), { recent: await recentlyLeft(db, now), shared: sharedPools(all) });
  const summary = packs.map((p) => {
    const mine = swaps.filter((s) => s.packId === p.id);
    const gone = new Set(mine.map((s) => s.in.id));
    const before = pools.get(p.id) ?? [];
    const after = [...before.filter((c) => !gone.has(c.id)), ...mine.map((s) => s.out)];
    const ev = (cards: SiteCopy[]) => exactEvPct(p, cards, cards.map((c) => valueOf.get(c.id) ?? 0));
    return { packId: p.id, swapped: mine.length, evBefore: ev(before), evAfter: ev(after) };
  }).filter((x) => x.swapped);
  return { shop, packs, swaps, summary, kept: shopRows.length - swaps.length, valueOf };
}

const changed = (id: string) => new RestockError(`A pool changed during the Spark Shop refresh (${id}).`);
async function applyPlan(db: PrismaClient, plan: NonNullable<Awaited<ReturnType<typeof loadPlan>>>) {
  const ids = [...new Set(plan.swaps.map((s) => s.packId))];
  await db.$transaction(async (tx) => {
    for (const id of [...ids, SPARK_SHOP_POOL].sort()) await lockPack(tx, id);
    const version = new Map<string, number>();
    for (const id of [...ids, SPARK_SHOP_POOL]) version.set(id, (await ensureBaseline(tx, id, ACTOR)).version! + 1);
    // A card pulled, redeemed or staged since the plan was made undoes everything; it is planned again.
    const move = async (copies: SiteCopy[], from: string, to: string) => {
      const n = await tx.siteCopy.updateMany({ where: { id: { in: copies.map((c) => c.id) }, status: "POOLED", packId: from, ownerId: null, restockId: null }, data: { packId: to, autoRestock: false } });
      if (n.count !== copies.length) throw changed(from);
      await tx.siteCopyEvent.createMany({ data: copies.map((c) => ({ copyId: c.id, fromStatus: "POOLED", toStatus: "POOLED", actor: ACTOR, reason: `${SPARK_REFRESH_NOTE} v${version.get(to)}: ${from} pool → ${to} pool` })) });
    };
    for (const id of ids) {
      const mine = plan.swaps.filter((s) => s.packId === id);
      await move(mine.map((s) => s.in), id, SPARK_SHOP_POOL);
      await move(mine.map((s) => s.out), SPARK_SHOP_POOL, id);
    }
    const meta = { actor: ACTOR, note: SPARK_REFRESH_NOTE, auto: true };
    for (const id of ids) {
      const mine = plan.swaps.filter((s) => s.packId === id);
      // A restock may have added copies of a card since the plan.
      const copies = await tx.siteCopy.groupBy({ by: ["printingKey"], where: { status: "POOLED", packId: id, printingKey: { in: mine.map((s) => s.out.printingKey) } }, _count: { _all: true } });
      if (copies.some((c) => c._count._all > MAX_COPIES_PER_POOL)) throw changed(id);
      await recordVersion(tx, plan.packs.find((p) => p.id === id)!, version.get(id)!, mine.map((s) => s.out), mine.map((s) => s.in.id), null, meta);
    }
    await recordVersion(tx, plan.shop, version.get(SPARK_SHOP_POOL)!, plan.swaps.map((s) => s.in), plan.swaps.map((s) => s.out.id), null, meta);
  }, { timeout: 30_000, maxWait: 10_000 });
}

/** One refresh. A pack the pool safety check refuses is left out and the rest is planned again. */
export async function refreshSparkShop(db: PrismaClient, now = new Date(), dry = false) {
  const skip = new Set<string>();
  for (let attempt = 1; ; attempt++) {
    const plan = await loadPlan(db, skip, now);
    if (!plan) return null;
    const out = { swapped: plan.swaps.length, kept: plan.kept, packs: plan.summary, refused: [...skip] };
    if (dry) {
      const show = (c: SiteCopy) => `${c.name} ${plan.valueOf.get(c.id)}`;
      console.info(`[spark-refresh] DRY RUN ${JSON.stringify({ ...out, swaps: plan.swaps.map((s) => `${show(s.out)} -> ${show(s.in)} (${s.packId})`) })}`);
      return out;
    }
    if (!plan.swaps.length) throw new RestockError("No Spark Shop card could be swapped.");
    try {
      await applyPlan(db, plan);
    } catch (e) {
      if (attempt >= 8) throw e;
      if (e instanceof PoolGuardRefused) skip.add(e.packId);
      else if (!(e instanceof RestockError) || attempt >= 4) throw e;
      continue;
    }
    console.info(`[spark-refresh] ${JSON.stringify(out)}`);
    return out;
  }
}

const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;
let dryDone = false;
/** Called every 10 minutes by the permanent-slabs clock: refreshes the shop once every `days` days from the set hour. */
export async function maybeRefreshSparkShop(db: PrismaClient, now = new Date()) {
  const cfg = sparkRefreshConfig();
  if (!cfg) return null;
  if (cfg.dry) {
    if (dryDone) return null;
    dryDone = true;
    return refreshSparkShop(db, now, true);
  }
  if ((centralHour(now) - cfg.hour + 24) % 24 >= RUN_WINDOW_HOURS) return null;
  const day = centralDay(now);
  const state = await readState(db);
  if (dayNumber(day) - dayNumber(state.day ?? FIRST_DAY) < cfg.days) return null;
  const tries = state.tryDay === day ? state.tries ?? 0 : 0;
  if (tries >= MAX_TRIES) return null;
  await writeState(db, { ...state, tryDay: day, tries: tries + 1 });
  try {
    const out = await refreshSparkShop(db, now);
    await writeState(db, { day });
    return out;
  } catch (e) {
    console.error(`[spark-refresh] failed (try ${tries + 1} of ${MAX_TRIES}): ${(e as Error).message}`);
    return null;
  }
}
