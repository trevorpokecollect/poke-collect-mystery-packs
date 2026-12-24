/* Daily slab swap (Trevor, Dec 21 2026: "We should probably swap out all of the slabs daily as well, around 2am when
   it's slow"). Once a night every permanent slab (permanent-slabs.server.ts) that can be replaced by a different one is:
   slabs waiting in Drafts come in, slabs move between packs, and the ones that come out wait in Drafts.
     - One for one: a pack keeps its number of slabs, and each new slab is in the same tier of that pack as the one it
       replaces, so the slab count and the tier odds on the pack page stay as they were.
     - The pack's EV stays at or under the top of its band and within EV_DOWN points under where it was. Pool Rules,
       language rules and the pool safety check still apply.
     - A slab with no same-tier replacement stays; the ones that have been in a pack the longest go out first, and a slab
       that left a pack in the last few nights comes back to it last.
     - Never touched: pulled, staged or event-locked slabs, and slabs a scheduled Limited Chase is going to use.
   Every pack that changes gets one new published pool version ("Fresh Slabs"), all in one transaction under the pack
   locks openings take (same as Fresh Shuffle), marked automatic so it sends no Pack Restocked messages.
   Config: SITE_SLAB_SWAP="2" = the hour, Central Time. "dry:2" logs tonight's plan once after a start and changes
   nothing. Unset or "off" = no swap. State: AppValue "site:slab-swap". */
import type { PrismaClient, SiteCopy } from "@prisma/client";
import { chaseEvPts, ensureBaseline, exactEvPct, hasPermanentSlabs, lockPack, mythicOnlyByRefill, notEscapeLocked, packEnded, PoolGuardRefused, recordVersion, refreshEvBoost, RestockError, retailOf, ruleBreak } from "../core/restock.server";
import { centralHour } from "../core/rotation.server";
import { blendRules, isBlend } from "../store/blend";
import { tierFor, tierRules } from "../store/tiers";
import { centralDay } from "./grail-escape.server";
import { EV_ROOM, invasionOn, permanentSlabConfig } from "./permanent-slabs.server";
import { capOf, waitingSlabs } from "./slab-invasion.server";
import { staffPicked } from "./picked-cards.server";
import { reservedCopyIds } from "./spotlight.server";

const KEY = "site:slab-swap";
const ACTOR = "auto:slab-swap";
export const SWAP_NOTE = "Fresh Slabs";
/** Most EV points one night may add (never over the cap) or take off a pack. */
export const EV_UP = 0.5;
export const EV_DOWN = 1;
/** Hours after the set hour the swap may still run (a restart, a busy pool or the spring clock change at 2 AM). */
export const RUN_WINDOW_HOURS = 3;
const NIGHTS_KEPT = 4;
const MAX_TRIES = 3;

export function slabSwapConfig(env: Record<string, string | undefined> = process.env): { hour: number; dry: boolean } | null {
  const m = /^(dry:)?\s*(\d{1,2})$/i.exec((env.SITE_SLAB_SWAP ?? "").trim());
  return m && Number(m[2]) <= 23 ? { hour: Number(m[2]), dry: !!m[1] } : null;
}

export type SwapSlab = { id: string; v: number; packId: string | null };
export type SwapPack = { id: string; /** Most the pack's slab value may rise / fall, in Cardbits. */ up: number; down: number };
/**
 * Which slab each slab spot holds next (pure). Every pooled slab is a spot. Starts from "nothing moves" and improves by
 * small random changes (simulated annealing), never leaving a pack's value window. `fits(slab, spot)` = may this slab
 * take that spot. `nights` = per pack, the slabs it held on earlier nights, latest first.
 * Returns spot (the slab there now) → the slab that goes in; spots that keep their slab map to it.
 */
export function planSlabSwap(packs: SwapPack[], slabs: SwapSlab[], fits: (s: SwapSlab, spot: SwapSlab) => boolean, nights: Record<string, string[][]> = {}, rng: () => number = Math.random, steps = 150_000) {
  const pack = new Map(packs.map((p) => [p.id, p]));
  const spots = slabs.filter((s) => s.packId != null && pack.has(s.packId));
  const seen = new Map(packs.map((p) => [p.id, (nights[p.id] ?? []).map((n) => new Set(n))]));
  const cost = (s: SwapSlab, spot: SwapSlab) => {
    const past = seen.get(spot.packId!)!;
    const worth = Math.abs(s.v - spot.v) / Math.max(spot.v, 1);
    // Still in the same pack: the worst result, and worse for each night it has already been there.
    if (s.packId === spot.packId) { let n = 0; while (n < past.length && past[n].has(s.id)) n++; return 10 + 2 * n + worth; }
    const ago = past.findIndex((n) => n.has(s.id));
    return (ago < 0 ? 0 : 3 / (ago + 1)) + (s.packId ? 0.3 : 0) + worth;
  };
  // Choices per spot; a spot's own pack mates are left out (trading places inside a pack changes nothing).
  const options = spots.map((spot) => slabs.map((s, i) => ({ s, i })).filter((x) => x.s.id !== spot.id && x.s.packId !== spot.packId && fits(x.s, spot)).map((x) => x.i));
  const costs = spots.map((spot, k) => new Map([...options[k], slabs.indexOf(spot)].map((i) => [i, cost(slabs[i], spot)])));
  const at = spots.map((s) => slabs.indexOf(s));
  const holder = new Map(at.map((i, k) => [i, k]));
  const delta = new Map(packs.map((p) => [p.id, 0]));
  const inWindow = (id: string, d: number) => d <= pack.get(id)!.up && d >= -pack.get(id)!.down;
  const open = spots.map((_, k) => k).filter((k) => options[k].length);
  let score = at.reduce((a, i, k) => a + costs[k].get(i)!, 0);
  let best = { score, at: [...at] };
  for (let step = 0; open.length && step < steps; step++) {
    const temp = 4 * Math.pow(0.005, step / steps);
    const k = open[Math.floor(rng() * open.length)];
    const own = slabs.indexOf(spots[k]);
    // Mostly a new slab; now and then the spot's own one, so a full value window can be worked loose.
    const next = rng() < 0.1 ? own : options[k][Math.floor(rng() * options[k].length)];
    const now = at[k];
    if (next === now) continue;
    const j = holder.get(next);
    const pk = spots[k].packId!;
    const dk = delta.get(pk)! + slabs[next].v - slabs[now].v;
    let change = costs[k].get(next)! - costs[k].get(now)!;
    if (j == null) {
      if (!inWindow(pk, dk)) continue;
    } else {
      // The slab is in another spot: trade places if this one's slab may go there.
      const pj = spots[j].packId!;
      const back = costs[j].get(now);
      if (back == null) continue;
      if (pj !== pk && (!inWindow(pk, dk) || !inWindow(pj, delta.get(pj)! + slabs[now].v - slabs[next].v))) continue;
      change += back - costs[j].get(next)!;
    }
    if (change > 0 && rng() >= Math.exp(-change / temp)) continue;
    at[k] = next;
    holder.set(next, k);
    if (j == null) { holder.delete(now); delta.set(pk, dk); } else {
      at[j] = now;
      holder.set(now, j);
      const pj = spots[j].packId!;
      if (pj !== pk) { delta.set(pk, dk); delta.set(pj, delta.get(pj)! + slabs[now].v - slabs[next].v); }
    }
    score += change;
    if (score < best.score - 1e-9) best = { score, at: [...at] };
  }
  return new Map(spots.map((s, k) => [s.id, slabs[best.at[k]].id]));
}

type State = { day?: string; tryDay?: string; tries?: number; nights: Record<string, string[][]> };
async function readState(db: PrismaClient): Promise<State> {
  const row = await db.appValue.findUnique({ where: { key: KEY } });
  try { const s = row ? (JSON.parse(row.value) as State) : null; return s?.nights ? s : { nights: {} }; } catch { return { nights: {} }; }
}
async function writeState(db: PrismaClient, s: State) {
  const value = JSON.stringify(s);
  await db.appValue.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
}

type PackMove = { packId: string; /** Its slabs before the swap. */ held: string[]; outs: SiteCopy[]; ins: SiteCopy[]; kept: number; evBefore: number | null; evAfter: number | null };

/** Tonight's plan from the live pools (writes nothing). `skip` = packs left out. */
async function loadPlan(db: PrismaClient, nights: Record<string, string[][]>, skip: ReadonlySet<string>, now: Date) {
  await refreshEvBoost(db);
  const cfg = permanentSlabConfig();
  const reserved = reservedCopyIds(now);
  const packs = (await db.sitePack.findMany()).filter((p) => cfg.counts.has(p.id) && hasPermanentSlabs(p) && p.active && p.priceBits > 0 && !packEnded(p, now) && !skip.has(p.id));
  const rows = new Map<string, { c: SiteCopy; v: number }>();
  const slabs: SwapSlab[] = [];
  const windows: SwapPack[] = [];
  const info = new Map<string, { pack: (typeof packs)[number]; pool: SiteCopy[]; vals: number[]; jpOnly: boolean }>();
  for (const pack of packs) {
    // Cards staff have staged for this pack stay staged: the swap saves its own version and never moves them.
    const pool = await db.siteCopy.findMany({ where: { packId: pack.id, status: "POOLED", ownerId: null, ...notEscapeLocked() } });
    if (!pool.length) continue;
    const vals = (await retailOf(db, pool)).map((v) => v ?? 0);
    const point = (pool.length * pack.priceBits) / Math.max(pack.cardsPerPack, 1) / 100; // Cardbits per EV point
    // A shared-pool pack's EV depends on its source packs too, so its own slabs may not add any value.
    const ev = exactEvPct(pack, pool, vals)!;
    const room = isBlend(pack.id) ? 0 : Math.min(EV_UP, Math.max(0, capOf(pack) - chaseEvPts(pack) - EV_ROOM - ev));
    windows.push({ id: pack.id, up: room * point, down: EV_DOWN * point });
    info.set(pack.id, { pack, pool, vals, jpOnly: pool.every((c) => c.language === "Japanese") });
    // A Mythic slab staff put in by hand stays.
    const picked = await staffPicked(db, pool.filter((c, i) => c.kind === "slab" && mythicOnlyByRefill(pack, vals[i])).map((c) => c.id));
    pool.forEach((c, i) => {
      if (c.kind !== "slab" || c.restockId || !(vals[i] > 0) || reserved.has(c.id) || picked.has(c.id)) return;
      rows.set(c.id, { c, v: vals[i] });
      slabs.push({ id: c.id, v: vals[i], packId: pack.id });
    });
  }
  for (const x of await waitingSlabs(db)) if (!reserved.has(x.c.id)) { rows.set(x.c.id, x); slabs.push({ id: x.c.id, v: x.v, packId: null }); }
  const jp = (id: string) => rows.get(id)!.c.language.toLowerCase() === "japanese";
  const fits = (s: SwapSlab, spot: SwapSlab) => {
    const { pack, jpOnly } = info.get(spot.packId!)!;
    const rules = tierRules(pack.tierRules);
    if (tierFor(s.v, rules) !== tierFor(spot.v, rules) || mythicOnlyByRefill(pack, s.v) !== mythicOnlyByRefill(pack, spot.v)) return false;
    if (s.v > spot.v * 2.5 || s.v < spot.v * 0.4) return false;
    if (jpOnly && !jp(s.id)) return false;
    // A pack with type caps (e.g. at most 50% Japanese) or a shared pool's language rule: like for like, or to English.
    const r = isBlend(pack.id) ? blendRules(pack.id) : null;
    if ((pack.typeCaps || (r && (r.englishOnly || r.maxJapanesePct != null))) && jp(s.id) && !jp(spot.id)) return false;
    return !ruleBreak(pack, rows.get(s.id)!.c, s.v);
  };
  const next = planSlabSwap(windows, slabs, fits, nights);
  const moves: PackMove[] = [];
  for (const [packId, { pack, pool, vals }] of info) {
    const spots = slabs.filter((s) => s.packId === packId).map((s) => s.id);
    const after = new Set(spots.map((id) => next.get(id)!));
    const outs = spots.filter((id) => !after.has(id)).map((id) => rows.get(id)!.c);
    const ins = [...after].filter((id) => !spots.includes(id)).map((id) => rows.get(id)!.c);
    const gone = new Set(outs.map((c) => c.id));
    const keep = pool.map((c, i) => ({ c, v: vals[i] })).filter((x) => !gone.has(x.c.id));
    const all = [...keep, ...ins.map((c) => ({ c, v: rows.get(c.id)!.v }))];
    moves.push({ packId, held: spots, outs, ins, kept: spots.length - outs.length, evBefore: exactEvPct(pack, pool, vals), evAfter: exactEvPct(pack, all.map((x) => x.c), all.map((x) => x.v)) });
  }
  return { moves, packs, valueOf: (id: string) => rows.get(id)?.v ?? 0 };
}

const changed = (e: string) => new RestockError(`A pool changed during the slab swap (${e}).`);
async function applySwap(db: PrismaClient, plan: Awaited<ReturnType<typeof loadPlan>>) {
  const moving = plan.moves.filter((m) => m.ins.length);
  await db.$transaction(async (tx) => {
    for (const id of moving.map((m) => m.packId).sort()) await lockPack(tx, id);
    const version = new Map<string, number>();
    for (const m of moving) version.set(m.packId, (await ensureBaseline(tx, m.packId, ACTOR)).version! + 1);
    const goingTo = new Set(moving.flatMap((m) => m.ins.map((c) => c.id)));
    const events: { copyId: string; fromStatus: string; toStatus: string; actor: string; reason: string }[] = [];
    // All slabs out to Drafts first, then into their new packs. Any slab pulled, sold or staged meanwhile undoes it all.
    for (const m of moving) {
      const out = await tx.siteCopy.updateMany({ where: { id: { in: m.outs.map((c) => c.id) }, status: "POOLED", packId: m.packId, ownerId: null, restockId: null }, data: { status: "DRAFT", packId: null } });
      if (out.count !== m.outs.length) throw changed(m.packId);
      for (const c of m.outs) if (!goingTo.has(c.id)) events.push({ copyId: c.id, fromStatus: "POOLED", toStatus: "DRAFT", actor: ACTOR, reason: `${SWAP_NOTE} v${version.get(m.packId)}: ${m.packId} pool → Drafts` });
    }
    for (const m of moving) {
      const ids = m.ins.map((c) => c.id);
      const put = await tx.siteCopy.updateMany({ where: { id: { in: ids }, status: "DRAFT", ownerId: null, orderId: null, restockId: null }, data: { status: "POOLED", packId: m.packId, autoRestock: false } });
      if (put.count !== ids.length) throw changed(m.packId);
      for (const c of m.ins) events.push({ copyId: c.id, fromStatus: c.status, toStatus: "POOLED", actor: ACTOR, reason: `${SWAP_NOTE} v${version.get(m.packId)}: ${c.packId ? `${c.packId} pool` : "Drafts"} → ${m.packId} pool` });
    }
    for (const m of moving) {
      const added = await tx.siteCopy.findMany({ where: { id: { in: m.ins.map((c) => c.id) } } });
      await recordVersion(tx, plan.packs.find((p) => p.id === m.packId)!, version.get(m.packId)!, added, m.outs.map((c) => c.id), null, { actor: ACTOR, note: SWAP_NOTE, auto: true });
    }
    await tx.siteCopyEvent.createMany({ data: events });
  }, { timeout: 30_000, maxWait: 10_000 });
}

/** One nightly swap. A pack the pool safety check refuses is left out and the others are planned again. */
export async function swapSlabs(db: PrismaClient, now = new Date(), dry = false) {
  const state = await readState(db);
  const skip = new Set<string>();
  for (let attempt = 1; ; attempt++) {
    const plan = await loadPlan(db, state.nights, skip, now);
    const summary = plan.moves.map((m) => ({ packId: m.packId, swapped: m.ins.length, kept: m.kept, fromPacks: m.ins.filter((c) => c.packId).length, evBefore: m.evBefore, evAfter: m.evAfter }));
    if (dry) {
      console.info(`[slab-swap] DRY RUN ${JSON.stringify(plan.moves.map((m, i) => ({ ...summary[i], out: m.outs.map((c) => `${c.name} ${plan.valueOf(c.id)}`), in: m.ins.map((c) => `${c.name} ${plan.valueOf(c.id)}`) })))}`);
      return { packs: summary, skipped: [] as string[] };
    }
    try {
      if (summary.some((s) => s.swapped)) await applySwap(db, plan);
    } catch (e) {
      if (e instanceof PoolGuardRefused) skip.add(e.packId);
      else if (!(e instanceof RestockError) || attempt >= 4) throw e;
      if (attempt >= 10) throw e;
      continue;
    }
    // What each pack held until tonight, latest first.
    for (const m of plan.moves) state.nights[m.packId] = [m.held, ...(state.nights[m.packId] ?? [])].slice(0, NIGHTS_KEPT);
    await writeState(db, state);
    console.info(`[slab-swap] ${JSON.stringify({ packs: summary, refused: [...skip] })}`);
    return { packs: summary, skipped: [...skip] };
  }
}

let dryDone = false;
/** Called by the permanent-slabs clock every 10 minutes: swaps once a day from the set hour (Central Time). */
export async function maybeSwapSlabs(db: PrismaClient, now = new Date()) {
  const cfg = slabSwapConfig();
  const perm = permanentSlabConfig();
  if (!cfg || perm.dry || !perm.counts.size) return null;
  if (cfg.dry) {
    if (dryDone) return null;
    dryDone = true;
    return swapSlabs(db, now, true);
  }
  const past = (centralHour(now) - cfg.hour + 24) % 24;
  if (past >= RUN_WINDOW_HOURS) return null;
  const day = centralDay(now);
  const state = await readState(db);
  const tries = state.tryDay === day ? state.tries ?? 0 : 0;
  if (state.day === day || tries >= MAX_TRIES) return null;
  if (await invasionOn(db, now)) return null;
  await writeState(db, { ...state, tryDay: day, tries: tries + 1 });
  try {
    const out = await swapSlabs(db, now);
    await writeState(db, { ...(await readState(db)), day });
    return out;
  } catch (e) {
    console.error(`[slab-swap] failed (try ${tries + 1} of ${MAX_TRIES}): ${(e as Error).message}`);
    return null;
  }
}
