/* Permanent slabs (Trevor, Dec 21 2026: "people really like having slabs, and honestly it's a good way to put high end
   cards in the packs since we're running low on like $100+ cards"). Each regular pack named in SITE_PERMANENT_SLABS
   always holds up to a set number of graded slabs worth its Epic tier or more. The Slab Invasion stays a separate event
   on top. Every 10 minutes each pack short of its number is topped up, the most expensive pack first:
     1. a Mythic-value slab takes the place of the pack's Mythic single (the Dec 20 rule, mythicSwap), unless staff put
        that single in by hand (Dec 24 2026, picked-cards.server.ts),
     2. a slab is added while the pack's EV stays under the top of its band,
     3. otherwise it swaps in for a single worth about the same, so EV barely moves.
   Singles that come out go to Drafts (reserve chases for the next restock), not the Card Shop. The pack's Pool Rules,
   language caps and the pool safety check still apply to every slab. Nothing automatic adds other slabs to these packs or
   takes these out (SLAB_ALWAYS marker in SitePack.itemKinds, autoBreak in restock.server.ts).
   Config: SITE_PERMANENT_SLABS="grail=13,gold=10,crown=5". "dry:grail=13,..." logs the plan and changes nothing. A pack
   with ":hand" ("pixel=11:hand", Dec 31 2026) may hold slabs, but only staff put them in; the nightly swap still trades them. A pack
   left out (or set to 0) sends its permanent slabs back to Drafts. Unset = nothing in any pack.
   Slabs left over from a Slab Invasion (more than the pack's number, under its Epic tier) go back to Drafts here too, in
   the largest batches that keep EV in band: the event's own clean-up is all or nothing, once (Dec 22 2026, 77 stuck in Grail).
   Once a night slab-swap.server.ts trades these slabs for different ones.
   State: AppValue "site:permanent-slabs". */
import type { PrismaClient } from "@prisma/client";
import { blendUnion, chaseEvPts, evBand, exactEvPct, hasPermanentSlabs, isEscapeLock, mythicOnlyByRefill, notEscapeLocked, packEnded, publishRestock, refreshEvBoost, retailOf, ruleBreak, SLAB_ALWAYS, stageRestock, unstageRestock } from "../core/restock.server";
import { blendRules, isBlend } from "../store/blend";
import { slabFillsMythic } from "../store/pick-list";
import { tierFor, tierRules } from "../store/tiers";
import { slabInvasion } from "./events.server";
import { centralDay, planEscape } from "./grail-escape.server";
import { capOf, mythicSwap, returnSlabs, waitingSlabs } from "./slab-invasion.server";
import { reservedCopyIds } from "./spotlight.server";

const KEY = "site:permanent-slabs";
const INVASION_KEY = "site:slab-invasion";
const ACTOR = "auto:permanent-slabs";
const HIT_TIERS = new Set(["Epic", "Legendary", "Mythic"]);
/** Room left under the top of the EV band, so the next automatic Reshuffle has nothing to undo. */
export const EV_ROOM = 0.3;
/** A pack whose restock was refused waits this long before the next try (each refusal emails an alert). */
export const RETRY_HOURS = 3;

/** `hand` = packs whose slabs staff put in: the clock marks the pack so it can hold slabs, but adds and swaps none itself. */
export type SlabConfig = { dry: boolean; counts: Map<string, number>; hand: Set<string> };
export function permanentSlabConfig(env: Record<string, string | undefined> = process.env): SlabConfig {
  const raw = (env.SITE_PERMANENT_SLABS ?? "").trim();
  const dry = /^dry:/i.test(raw);
  const counts = new Map<string, number>();
  const hand = new Set<string>();
  for (const part of raw.replace(/^dry:/i, "").split(",")) {
    const m = /^\s*([a-z0-9-]+)\s*=\s*(\d{1,3})(:hand)?\s*$/i.exec(part);
    if (!m || !(Number(m[2]) > 0)) continue;
    counts.set(m[1], Number(m[2]));
    if (m[3]) hand.add(m[1]);
  }
  return { dry, counts, hand };
}
const activeCount = (packId: string) => { const c = permanentSlabConfig(); return c.dry ? 0 : c.counts.get(packId) ?? 0; };

type State = { ids: Record<string, string[]>; retryAt?: Record<string, string> };
async function readState(db: PrismaClient): Promise<State> {
  const row = await db.appValue.findUnique({ where: { key: KEY } });
  try { const s = row ? (JSON.parse(row.value) as State) : null; return s?.ids ? s : { ids: {} }; } catch { return { ids: {} }; }
}
async function writeState(db: PrismaClient, s: State) {
  const value = JSON.stringify(s);
  await db.appValue.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
}

type PackLike = { id: string; tierRules?: unknown };
const isHit = (p: PackLike, v: number) => HIT_TIERS.has(tierFor(v, tierRules(p.tierRules)) ?? "");
const kindsOf = (v: unknown) => (Array.isArray(v) && v.length ? v.map(String) : ["card"]);

/** Item kinds a pack goes back to when a Slab Invasion ends: a pack with permanent slabs keeps its marker. */
export function withPermanentMarker(packId: string, kinds: string[]) {
  return activeCount(packId) && !kinds.includes("slab") && !kinds.includes(SLAB_ALWAYS) ? [...kinds, SLAB_ALWAYS] : kinds;
}

/** Slabs that stay in a pack when a Slab Invasion ends: its own permanent ones, then the event's biggest Epic-or-better
 *  slabs up to its number (never a Mythic the event swapped in: the pack's own Mythic is waiting to come back). */
export async function invasionKeeps(db: PrismaClient, packId: string): Promise<Set<string>> {
  const want = activeCount(packId);
  if (!want) return new Set();
  const pack = await db.sitePack.findUnique({ where: { id: packId } });
  if (!pack) return new Set();
  const slabs = await db.siteCopy.findMany({ where: { packId, kind: "slab", status: "POOLED", ownerId: null, ...notEscapeLocked() } });
  const vals = await retailOf(db, slabs);
  const state = await readState(db);
  const mine = new Set(state.ids[packId] ?? []);
  const keep = slabs.filter((c) => mine.has(c.id)).map((c) => c.id);
  const more = slabs
    .map((c, i) => ({ id: c.id, v: vals[i] ?? 0 }))
    .filter((x) => !mine.has(x.id) && isHit(pack, x.v) && !mythicOnlyByRefill(pack, x.v))
    .sort((a, b) => b.v - a.v)
    .slice(0, Math.max(0, want - keep.length));
  const out = new Set([...keep, ...more.map((x) => x.id)]);
  state.ids[packId] = [...out];
  await writeState(db, state);
  return out;
}

export type PlanCard = { id: string; v: number; printingKey: string; language: string; kind: string; fixed?: boolean };
/**
 * Which slabs go in and which singles come out (pure). `slabs` must already fit the pack's rules, biggest first. `evOf`
 * is the pack's EV for a list of cards. A slab is added while EV stays at or under `cap`, else swapped for the single
 * closest in value (85-130% of the slab; same language first). `overOk`: a pool already over its cap may still swap when
 * that lowers its EV (shared-pool packs, whose EV moves with their source packs).
 */
export function planPermanentSlabs(pool: PlanCard[], slabs: PlanCard[], want: number, cap: number, evOf: (cards: PlanCard[]) => number | null, opts: { overOk?: boolean; canRemove?: (c: PlanCard) => boolean } = {}) {
  let cur = [...pool];
  let ev = evOf(cur);
  const evBefore = ev;
  const adds: string[] = [];
  const swaps: { add: string; remove: string }[] = [];
  const jp = (c: PlanCard) => c.language.toLowerCase() === "japanese";
  for (const s of slabs) {
    if (adds.length + swaps.length >= want) break;
    const added = [...cur, s];
    const up = evOf(added);
    if (up != null && up <= cap) { cur = added; ev = up; adds.push(s.id); continue; }
    const outs = cur
      .filter((c) => c.kind === "card" && !c.fixed && c.v >= s.v * 0.85 && c.v <= s.v * 1.3 && (opts.canRemove?.(c) ?? true))
      .sort((a, b) => Number(jp(a) !== jp(s)) - Number(jp(b) !== jp(s)) || Math.abs(a.v - s.v) - Math.abs(b.v - s.v));
    for (const o of outs.slice(0, 12)) {
      const next = cur.map((c) => (c === o ? s : c));
      const e = evOf(next);
      if (e == null || !(e <= cap || (opts.overOk && ev != null && e <= ev))) continue;
      cur = next; ev = e; swaps.push({ add: s.id, remove: o.id });
      break;
    }
  }
  return { adds, swaps, evBefore, evAfter: ev };
}

/** Fewest left-over slabs worth a new pool version, unless they are the last ones. */
export const TRIM_MIN = 3;
/**
 * Which left-over slabs can leave now (pure): biggest first, since each one worth less than the pack's average card lifts
 * EV when it goes. As many as leave EV at or under `cap`; the rest wait for cheaper cards to come in.
 */
export function planTrim(pool: PlanCard[], extras: PlanCard[], most: number, cap: number, evOf: (cards: PlanCard[]) => number | null) {
  let cur = [...pool];
  let ok = 0;
  const list = [...extras].sort((a, b) => b.v - a.v).slice(0, Math.max(0, most));
  for (const [i, x] of list.entries()) {
    cur = cur.filter((c) => c.id !== x.id);
    const e = evOf(cur);
    if (e != null && e <= cap) ok = i + 1;
  }
  return ok >= Math.min(TRIM_MIN, list.length) ? list.slice(0, ok).map((x) => x.id) : [];
}

/** Slabs a refused Slab Invasion clean-up left staged to leave: released, so the trim can move them. A restock with
 *  anything else in it (staff work) is left alone. */
async function freeRefused(db: PrismaClient, packId: string) {
  const open = await db.siteRestock.findFirst({ where: { packId, status: "STAGED" }, select: { id: true } });
  if (!open) return;
  const staged = await db.siteCopy.findMany({ where: { restockId: open.id }, select: { id: true, kind: true, status: true } });
  if (!staged.length || staged.some((c) => c.kind !== "slab" || c.status !== "POOLED")) return;
  const ids = staged.map((c) => c.id);
  const last = await db.siteCopyEvent.findMany({ where: { copyId: { in: ids } }, orderBy: [{ createdAt: "desc" }], distinct: ["copyId"], select: { actor: true } });
  if (last.length !== ids.length || last.some((e) => e.actor !== "auto:slab-invasion")) return;
  await unstageRestock(db, ACTOR, ids);
  console.info(`[permanent-slabs] ${packId}: ${ids.length} slabs released from a refused Slab Invasion clean-up`);
}

async function trimExtras(db: PrismaClient, pack: PackRow, want: number) {
  const all = await db.siteCopy.findMany({ where: { packId: pack.id, status: "POOLED", ownerId: null, ...notEscapeLocked() } });
  const vals = await retailOf(db, all);
  const pool = all.map((c, i): PlanCard => ({ id: c.id, v: vals[i] ?? 0, printingKey: c.printingKey, language: c.language, kind: c.kind, fixed: c.restockId != null }));
  const slabs = pool.filter((c) => c.kind === "slab");
  const chases = reservedCopyIds();
  const extras = slabs.filter((c) => !c.fixed && c.v > 0 && !isHit(pack, c.v) && !chases.has(c.id));
  const evOf = (cards: PlanCard[]) => exactEvPct(pack, cards, cards.map((c) => c.v));
  const ids = planTrim(pool, extras, slabs.length - want, ownCap(pack) - 0.05, evOf);
  if (!ids.length) return [];
  try {
    const st = await stageRestock(db, ACTOR, pack.id, ids, "remove");
    if (!st.staged) return [];
    await publishRestock(db, ACTOR, pack.id, "Slab Invasion ended: slabs back to Drafts");
    console.info(`[permanent-slabs] ${pack.id}: ${st.staged} left-over slabs back to Drafts, ${extras.length - st.staged} still in`);
    return ids;
  } catch (e) {
    console.error("[permanent-slabs] left-over slabs stay", pack.id, (e as Error).message);
    await unstageRestock(db, ACTOR, ids).catch(() => null);
    return null; // refused: retry later
  }
}

type Waiting = Awaited<ReturnType<typeof waitingSlabs>>;
type PackRow = NonNullable<Awaited<ReturnType<PrismaClient["sitePack"]["findUnique"]>>>;

/** The top of the pack's own band. A live Limited Chase lifts the band by what the chase adds, but the plans below leave
 *  the chase card out of the pool, so its points come off here (Dec 23 2026: top-ups refused in Grail and Gold). */
const ownCap = (pack: PackRow) => capOf(pack) - chaseEvPts(pack);
/** That cap less EV_ROOM. A shared-pool pack has no Target EV of its own: its union sits in the standard band. */
function capFor(pack: PackRow) {
  return (isBlend(pack.id) ? evBand({ ...pack, targetEvPct: 96.95 })?.hi ?? 98.89 : ownCap(pack)) - EV_ROOM;
}

async function planPack(db: PrismaClient, pack: PackRow, left: Waiting, want: number) {
  const blend = isBlend(pack.id);
  const u = blend ? await blendUnion(db, pack) : null;
  const own = (await db.siteCopy.findMany({ where: { packId: pack.id, status: "POOLED", ownerId: null, ...notEscapeLocked() } })).filter((c) => !u || u.ownIn.has(c.id));
  const all = [...own, ...(u?.lent ?? []).filter((c) => !isEscapeLock(c.restockId))];
  const vals = await retailOf(db, all);
  const card = (c: (typeof all)[number], v: number, fixed: boolean): PlanCard => ({ id: c.id, v, printingKey: c.printingKey, language: c.language, kind: c.kind, fixed });
  const pool = all.map((c, i) => card(c, vals[i] ?? 0, i >= own.length || c.restockId != null));
  const marked = { ...pack, itemKinds: withMarker(pack.itemKinds) };
  // A shared-pool pack with a language rule takes English slabs only, so its own draw can't leave them out.
  const r = blend ? blendRules(pack.id) : null;
  const englishOnly = !!r && (r.englishOnly || r.maxJapanesePct != null);
  const slabs = left
    .filter((x) => isHit(pack, x.v) && !mythicOnlyByRefill(pack, x.v) && !ruleBreak(marked, x.c, x.v) && !(englishOnly && x.c.language.toLowerCase() !== "english"))
    // Each slab is its own item to the draw.
    .map((x) => ({ ...card(x.c, x.v, true), printingKey: `slab:${x.c.id}` }));
  const evOf = (cards: PlanCard[]) => exactEvPct(pack, cards.map((c) => ({ id: c.id, printingKey: c.printingKey, language: c.language })), cards.map((c) => c.v));
  return planPermanentSlabs(pool, slabs, want, capFor(pack), evOf, {
    overOk: blend,
    canRemove: (c) => !mythicOnlyByRefill(pack, c.v) && (!englishOnly || c.language.toLowerCase() === "english"),
  });
}
const withMarker = (raw: unknown) => { const k = kindsOf(raw); return k.includes(SLAB_ALWAYS) || k.includes("slab") ? k : [...k, SLAB_ALWAYS]; };

/** Publishes one pack's plan as one pool version. Returns the slabs that went in (null = refused or nothing staged). */
async function applyPlan(db: PrismaClient, packId: string, plan: { adds: string[]; swaps: { add: string; remove: string }[] }) {
  const outs = plan.swaps.map((s) => s.remove);
  const undo = () => unstageRestock(db, ACTOR, [...plan.adds, ...plan.swaps.map((s) => s.add), ...outs]).catch(() => null);
  try {
    // Singles out first, so a language cap sees the pool without them.
    if (outs.length) await stageRestock(db, ACTOR, packId, outs, "remove");
    await stageRestock(db, ACTOR, packId, [...plan.adds, ...plan.swaps.map((s) => s.add)], "add");
    const open = await db.siteRestock.findFirst({ where: { packId, status: "STAGED" }, select: { id: true } });
    const staged = new Set((await db.siteCopy.findMany({ where: { restockId: open?.id ?? "-" }, select: { id: true } })).map((c) => c.id));
    // A swap goes through whole or not at all.
    const broken = plan.swaps.filter((s) => staged.has(s.add) !== staged.has(s.remove)).flatMap((s) => [s.add, s.remove]).filter((id) => staged.has(id));
    if (broken.length) await unstageRestock(db, ACTOR, broken);
    const going = new Set([...staged].filter((id) => !broken.includes(id)));
    const slabs = [...plan.adds, ...plan.swaps.map((s) => s.add)].filter((id) => going.has(id));
    if (!slabs.length) return null;
    await publishRestock(db, ACTOR, packId, `${slabs.length} Graded Slab${slabs.length === 1 ? "" : "s"} In`);
    // Held as Drafts, not listed in the Card Shop: they are the reserve chases for the next restocks.
    const held = outs.filter((id) => going.has(id));
    if (held.length) await db.siteCopy.updateMany({ where: { id: { in: held }, status: "FOR_SALE", ownerId: null, orderId: null, restockId: null }, data: { status: "DRAFT" } });
    return slabs;
  } catch (e) {
    console.error("[permanent-slabs] publish failed", packId, (e as Error).message);
    await undo();
    return null;
  }
}

export const invasionOn = async (db: PrismaClient, now: Date) => {
  if (await slabInvasion(db, now)) return true;
  // The event is over but its own clock hasn't cleaned up yet.
  const row = await db.appValue.findUnique({ where: { key: INVASION_KEY } });
  try { return !!row && (JSON.parse(row.value) as { ended?: boolean }).ended !== true; } catch { return false; }
};

/** The slab tonight's (after 10 PM CT, tomorrow's) Grail Escape would use: left in Drafts so the event has its card. */
async function escapeReserve(db: PrismaClient, now: Date) {
  try {
    const day = centralDay(new Date(now.getTime() + 2 * 3_600_000));
    const { list } = await planEscape(db, day, now);
    return list[0]?.copy.kind === "slab" ? list[0].copy.id : null;
  } catch { return null; }
}

export async function syncPermanentSlabs(db: PrismaClient, now = new Date()) {
  const cfg = permanentSlabConfig();
  const out: { packId: string; have: number; want: number; mythic?: string; adds: number; swaps: number; evBefore: number | null; evAfter: number | null; note?: string }[] = [];
  if (await invasionOn(db, now)) return { skipped: "slab invasion", packs: out };
  const packs = await db.sitePack.findMany();
  const state = await readState(db);
  if (!cfg.dry) {
    // Packs taken off the list: slabs back to Drafts, marker off. A slab in a list pack's Mythic spot has its own switch.
    for (const p of packs.filter((x) => hasPermanentSlabs(x) && !cfg.counts.get(x.id) && !slabFillsMythic(x.id))) {
      await returnSlabs(db, p.id, new Set(), { actor: ACTOR, note: "Graded Slabs Out" });
      const kinds = kindsOf(p.itemKinds).filter((k) => k !== SLAB_ALWAYS);
      await db.sitePack.update({ where: { id: p.id }, data: { itemKinds: kinds.length ? kinds : ["card"] } });
      delete state.ids[p.id];
      await writeState(db, state);
    }
  }
  if (!cfg.counts.size) return { packs: out };
  await refreshEvBoost(db);
  // The Slab Pack is off the shelf but its Auto-Fill keeps pooling every slab: turn that off and free its slabs.
  const slabPack = packs.find((p) => p.id === "slab" && !p.active);
  if (slabPack && !cfg.dry) {
    if (slabPack.autoDrafts) await db.sitePack.update({ where: { id: "slab" }, data: { autoDrafts: false } });
    // Slabs staged for it (Auto-Pick) are locked too: Dec 21 2026, 89 slabs no pack or Slab Invasion could use.
    const staged = await db.siteRestock.findFirst({ where: { packId: "slab", status: "STAGED" }, select: { id: true } });
    const stuck = staged ? await db.siteCopy.findMany({ where: { restockId: staged.id, kind: "slab", status: "DRAFT" }, select: { id: true } }) : [];
    if (stuck.length) await unstageRestock(db, ACTOR, stuck.map((c) => c.id)).catch((e) => console.error("[permanent-slabs] slab pack unstage failed", (e as Error).message));
    await returnSlabs(db, "slab", new Set(), { actor: ACTOR, note: "Slabs Back To Drafts" }).catch((e) => console.error("[permanent-slabs] slab pack clear failed", (e as Error).message));
  }
  let left = await waitingSlabs(db);
  if (slabPack && cfg.dry) {
    const rows = await db.siteCopy.findMany({ where: { kind: "slab", status: "POOLED", packId: "slab", ownerId: null, orderId: null, restockId: null, demo: false, videoReadyAt: { not: null } } });
    const vals = await retailOf(db, rows);
    left = [...left, ...rows.map((c, i) => ({ c, v: vals[i] ?? 0 })).filter((x) => x.v > 0)].sort((a, b) => b.v - a.v);
  }
  const reserve = await escapeReserve(db, now);
  const chases = reservedCopyIds(now);
  left = left.filter((x) => x.c.id !== reserve && !chases.has(x.c.id));
  const order = packs
    .filter((p) => cfg.counts.has(p.id) && p.active && p.priceBits > 0 && !packEnded(p, now) && p.kind === "pack")
    .sort((a, b) => b.priceBits - a.priceBits);
  for (const pack of order) {
    const want = cfg.counts.get(pack.id)!;
    // A Grail Escape slab riding in the pool for the hour isn't one of the pack's own.
    const pooledIds = new Set((await db.siteCopy.findMany({ where: { packId: pack.id, kind: "slab", status: "POOLED", ownerId: null, ...notEscapeLocked() }, select: { id: true } })).map((c) => c.id));
    const have = pooledIds.size;
    const row: (typeof out)[number] = { packId: pack.id, have, want, adds: 0, swaps: 0, evBefore: null, evAfter: null };
    if (!cfg.dry) {
      // Also while no slab is waiting: the marker is what keeps the pooled ones in.
      if (!hasPermanentSlabs(pack) && !kindsOf(pack.itemKinds).includes("slab")) await db.sitePack.update({ where: { id: pack.id }, data: { itemKinds: withMarker(pack.itemKinds) } });
      state.ids[pack.id] = [...pooledIds];
    }
    if (have > want && !cfg.dry && !isBlend(pack.id) && (state.retryAt?.[pack.id] ?? "") <= now.toISOString()) {
      await freeRefused(db, pack.id).catch((e) => console.error("[permanent-slabs] release failed", pack.id, (e as Error).message));
      const open = await db.siteRestock.findFirst({ where: { packId: pack.id, status: "STAGED" }, select: { id: true } });
      if (!open || !(await db.siteCopy.count({ where: { restockId: open.id } }))) {
        const gone = await trimExtras(db, pack, want);
        if (gone) state.ids[pack.id] = state.ids[pack.id].filter((id) => !gone.includes(id));
        else state.retryAt = { ...(state.retryAt ?? {}), [pack.id]: new Date(now.getTime() + RETRY_HOURS * 3_600_000).toISOString() };
        await writeState(db, state);
      }
    }
    if (have >= want || !left.length || cfg.hand.has(pack.id)) continue;
    if (!cfg.dry) {
      if ((state.retryAt?.[pack.id] ?? "") > now.toISOString()) continue;
      // A staff member's half-built restock is left alone.
      const open = await db.siteRestock.findFirst({ where: { packId: pack.id, status: "STAGED" }, select: { id: true } });
      if (open && (await db.siteCopy.count({ where: { restockId: open.id } }))) continue;
    }
    const refused = () => { state.retryAt = { ...(state.retryAt ?? {}), [pack.id]: new Date(now.getTime() + RETRY_HOURS * 3_600_000).toISOString() }; row.note = "refused, retry later"; };
    let need = want - have;
    const dry = cfg.dry ? { add: [] as string[], remove: [] as string[] } : undefined;
    const before = left.length;
    const m = await mythicSwap(db, pack.id, left, dry, 0, { actor: ACTOR, note: "Graded Slab In: Mythic" }, true).catch((e) => (console.error("[permanent-slabs] mythic swap failed", pack.id, (e as Error).message), null));
    if (m) { need--; row.mythic = m.add; pooledIds.add(m.add); }
    else if (left.length < before && !cfg.dry) refused(); // it chose one but the pool safety check said no
    if (need > 0 && row.note == null) {
      const plan = await planPack(db, pack, left, need);
      row.evBefore = plan.evBefore; row.evAfter = plan.evAfter;
      const chosen = [...plan.adds, ...plan.swaps.map((s) => s.add)];
      if (chosen.length) {
        const placed = cfg.dry ? chosen : await applyPlan(db, pack.id, plan);
        if (placed) {
          row.adds = plan.adds.filter((id) => placed.includes(id)).length;
          row.swaps = placed.length - row.adds;
          for (const id of placed) pooledIds.add(id);
          if (cfg.dry) row.note = chosen.map((id) => left.find((x) => x.c.id === id)!).map((x) => `${x.c.name} ${x.v}`).join("; ");
          left = left.filter((x) => !placed.includes(x.c.id));
        } else refused();
      }
    }
    if (!cfg.dry) { state.ids[pack.id] = [...pooledIds]; await writeState(db, state); }
    out.push(row);
  }
  if (!cfg.dry) await writeState(db, state);
  const moved = out.filter((r) => r.adds || r.swaps || r.mythic || r.note);
  if (moved.length) console.info(`[permanent-slabs]${cfg.dry ? " DRY RUN" : ""} ${JSON.stringify(moved)}`);
  return { packs: out, waiting: left.length };
}

let timer: ReturnType<typeof setInterval> | null = null;
let running = false;
/** Every 10 minutes on the site. Also runs with no config, so packs taken off the list are cleaned up. */
export function startPermanentSlabsClock(db: PrismaClient) {
  if (timer || process.env.CARDBIT_SITE !== "on" || process.env.NODE_ENV !== "production") return;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const { onceAcrossCopies } = await import("../core/lease.server");
      await onceAcrossCopies(db, "permanent-slabs", 590_000, async () => {
        // The nightly swap first, so the top-up after it sees the new slabs.
        const { maybeSwapSlabs } = await import("./slab-swap.server");
        await maybeSwapSlabs(db).catch((e) => console.error("[slab-swap] failed", (e as Error).message));
        const { maybeRefreshSparkShop } = await import("../rewards/spark-refresh.server");
        await maybeRefreshSparkShop(db).catch((e) => console.error("[spark-refresh] failed", (e as Error).message));
        return syncPermanentSlabs(db);
      });
    } catch (e) {
      console.error("[permanent-slabs] sync failed", (e as Error).message);
    } finally {
      running = false;
    }
  };
  timer = setInterval(() => void tick(), 600_000);
  timer.unref?.();
  setTimeout(() => void tick(), 60_000).unref?.();
}
