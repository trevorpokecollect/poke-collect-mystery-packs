/* Slab Invasion start and end (Trevor, Dec 14 2026: "get as many slabs into the invasion as possible across all
   packs", first run Dec 14 6-8 PM CT).
   While a slab_invasion event is live, every 2 minutes:
     - the packs it names also take slabs (SitePack.itemKinds gets "slab"; the kinds before are saved to restore later),
     - the Slab Pack's pooled slabs go back to Drafts once (that pack is inactive; its slabs are needed here),
     - rendered draft slabs are added to those packs, biggest first, as long as each pack stays at or under its EV
       ceiling and inside its value range (the normal pool rules still check every one). Each pack gets its share first,
       then what's left goes wherever it fits (slabShare). The Collector and Chase lists pick them up from the pools
       (core/pick-list.server.ts).
     - with SITE_SLAB_WAVES the bigger slabs wait for their time (slabWaves).
   Once the event has ended (or was ended early), the slabs still in those pools go back to Drafts and each pack's item
   kinds are restored; a pack's permanent slabs (permanent-slabs.server.ts) stay in. Auto-Fill refills the packs with singles as usual.
   State lives in AppValue "site:slab-invasion". SITE_SLAB_INVASION=off stops the clock. */
import type { PrismaClient } from "@prisma/client";
import { allowedKinds, ceilingFor, evBand, evBoostPts, exactEvPct, listOnlyPool, mythicOnlyByRefill, publishRestock, refreshEvBoost, retailOf, ruleBreak, SLAB_ALWAYS, stageRestock, unstageRestock } from "../core/restock.server";
import { isBlend } from "../store/blend";
import { listRule, mythicMin, slabFillsMythic } from "../store/pick-list";
import { MYTHIC } from "../store/tiers";
import { slabInvasion } from "./events.server";
import { invasionKeeps, withPermanentMarker } from "./permanent-slabs.server";
import { staffPicked } from "./picked-cards.server";
import { reservedCopyIds } from "./spotlight.server";

const KEY = "site:slab-invasion";
const ACTOR = "auto:slab-invasion";

/* heldMythics: per pack, the Mythic singles a Mythic-value slab replaced (Trevor, Dec 20 2026 10:06 PM CT: "We should
   have the slabs replace the mythics if possible"). They wait in Draft and go back into their pack when the event ends. */
type State = { eventId: string; packs: Record<string, string[]>; slabPackCleared?: boolean; ended?: boolean; added?: number; returned?: number; heldMythics?: Record<string, string[]> };

async function readState(db: PrismaClient): Promise<State | null> {
  const row = await db.appValue.findUnique({ where: { key: KEY } });
  try { return row ? (JSON.parse(row.value) as State) : null; } catch { return null; }
}
async function writeState(db: PrismaClient, s: State) {
  const value = JSON.stringify(s);
  await db.appValue.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
}
const kindsOf = (v: unknown) => (Array.isArray(v) && v.length ? v.map(String) : ["card"]);

/* Slabs as regular singles (Trevor, Dec 17 2026: "those slabs need to act as regular singles that can fit into those
   pools ... work like a regular restock for the duration of the event"): every slab placed here passes the same checks
   a single gets from the regular restock: the pack's Pool Rules (language, era, value range), never a Mythic-value copy
   outside the Mythic refill, the exact EV at or under the top of the pack's band with the live EV Boost, and the pool
   safety check on publish. Shared-pool packs (Pixel) take no slabs of their own: they draw from the source pools.
   `extraPts` = EV Boost points the dry run adds for a boost that starts with the event (0 when it is already live). */
type Fit = { id: string; priceBits: number; minValueBits: number | null; maxValueBits: number | null; itemKinds: unknown; targetEvPct: number | null; evBandPct: number; tierMix?: unknown; topTierMin?: number | null };
export function capOf(pack: Fit, extraPts = 0) {
  // A pool that only stocks its pack's list (Chase, over 100% on purpose since Grail's cards moved in): customers draw the
  // list, which keeps its own EV range with the slabs on it, so the pool itself has no limit (Dec 27 2026).
  if (listOnlyPool(pack.id)) return Infinity;
  const band = evBand(pack);
  return (band ? Math.min(band.hi, ceilingFor(pack)) : ceilingFor(pack)) + extraPts;
}
/** Mythic value in this pack: by its Pool Rules, or by its list's own Mythic tier when the pool only stocks the list. */
const mythicValue = (pack: Fit, v: number) =>
  listOnlyPool(pack.id) ? v >= mythicMin(listRule(pack.id, pack.priceBits)) : mythicOnlyByRefill(pack, v);
function slabFits(pack: Fit, c: unknown, v: number, asMythic = false) {
  if (!asMythic && mythicValue(pack, v)) return false;
  if (listOnlyPool(pack.id)) {
    const r = listRule(pack.id, pack.priceBits);
    if (v < r.minBits || v > r.maxBits) return false;
  }
  const kinds = kindsOf(pack.itemKinds);
  const asSlabPack = { ...pack, itemKinds: kinds.includes("slab") ? kinds : [...kinds, "slab"] };
  return !ruleBreak(asSlabPack as never, c as never, v);
}

/** Draft slabs with a finished 360° video, free to pool. A slab saved for a scheduled chase is not free (Dec 22 2026). */
export async function waitingSlabs(db: PrismaClient) {
  const saved = reservedCopyIds();
  const slabs = (await db.siteCopy.findMany({
    where: { kind: "slab", status: "DRAFT", ownerId: null, orderId: null, restockId: null, demo: false, videoReadyAt: { not: null } },
  })).filter((c) => !saved.has(c.id));
  const vals = await retailOf(db, slabs);
  return slabs.map((c, i) => ({ c, v: vals[i] ?? 0 })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
}

/** A Slab Invasion has the free slabs: from its start until every pack has sent its own back (a minute or two after it
 *  ends), so nothing else takes slabs from Drafts in between (Madness Box, Dec 27 2026). */
export async function invasionHasSlabs(db: PrismaClient, now = new Date()) {
  if (await slabInvasion(db, now)) return true;
  const state = process.env.SITE_SLAB_INVASION === "off" ? null : await readState(db);
  return !!state && !state.ended;
}

/** The slabs in the later waves: SITE_SLAB_WAVES="2026-12-27T22:00:00Z=5000,2026-12-28T02:00:00Z=20000" keeps slabs worth
 *  5,000 Cardbits or more out until the first time and 20,000 or more until the second. Unset = no waiting. */
export function slabWaves(env: Record<string, string | undefined> = process.env) {
  return (env.SITE_SLAB_WAVES ?? "").split(",").flatMap((part) => {
    const [at, min] = part.split("=").map((x) => x.trim());
    const t = Date.parse(at), v = Number(min);
    return Number.isFinite(t) && min && Number.isInteger(v) && v > 0 ? [{ at: t, minBits: v }] : [];
  });
}
export const waitsForWave = (v: number, now: Date, waves = slabWaves()) => waves.some((w) => now.getTime() < w.at && v >= w.minBits);

/** Slabs one pack gets before the rest are shared out: an equal part of what's there, at least SWAP_MAX and at most
 *  SLAB_POOL_PCT of its pool (Dec 27 2026: 8 of Mystery's 668 cards was hard to notice in a big invasion). */
export const SLAB_POOL_PCT = 6;
export const slabShare = (poolSize: number, slabs: number, packs: number) => Math.max(SWAP_MAX, Math.min(Math.round((poolSize * SLAB_POOL_PCT) / 100), Math.ceil(slabs / Math.max(1, packs))));

async function fillPack(db: PrismaClient, packId: string, left: { c: { id: string; language?: string | null }; v: number }[], dry?: string[], extraPts = 0, share: Share | null = null) {
  const pack = await db.sitePack.findUnique({ where: { id: packId } });
  if (!pack || !pack.active || !pack.priceBits || isBlend(packId)) return 0;
  const pool = await db.siteCopy.findMany({ where: { packId, status: "POOLED", ownerId: null }, select: { id: true, printingKey: true, condition: true, retailBits: true, language: true, kind: true } });
  const room = share ? slabShare(pool.length, share.slabs, share.packs) - pool.filter((c) => c.kind === "slab").length : Infinity;
  if (room <= 0) return 0;
  const vals = (await retailOf(db, pool)).map((v) => v ?? 0);
  // Dec 16 2026 (money-safety audit): the old check, sum ÷ (cards × price), left out cards per pack and the
  // different-printings draw, so a 5-card pack could have been filled to ~5× its ceiling. Now the exact EV of the pool
  // with the slab must stay at or under the top of the pack's band (or its loop ceiling when it has no band).
  await refreshEvBoost(db);
  const cap = capOf(pack, extraPts);
  const cur = [...pool];
  const curVals = [...vals];
  const take: string[] = [];
  // Any slab may go in while the exact EV stays in band (Trevor, Dec 20 2026 10:06 PM CT: "any slab can add to a pool as
  // long as the EV is okay, otherwise swap slabs for singles"); the Dec 17 "never above the pack's biggest card" limit is
  // gone. Mythic-value slabs only come in by replacing the pack's Mythic (mythicSwap). An all-Japanese pack (Japanese
  // Pack) takes only Japanese slabs.
  const allJp = pool.length > 0 && pool.every((c) => c.language === "Japanese");
  for (const x of [...left]) {
    if (take.length >= room) break;
    if (x.v < (pack.minValueBits ?? 0) || x.v > (pack.maxValueBits ?? Infinity)) continue;
    if (allJp && x.c.language !== "Japanese") continue;
    if (!slabFits(pack, x.c, x.v)) continue;
    const slab = { id: x.c.id, printingKey: `slab:${x.c.id}`, language: "" };
    const ev = exactEvPct(pack, [...cur, slab], [...curVals, x.v]);
    if (ev == null || ev > cap) continue;
    cur.push({ ...slab, language: "", condition: "", retailBits: x.v, kind: "slab" });
    curVals.push(x.v);
    take.push(x.c.id);
    left.splice(left.indexOf(x), 1);
  }
  if (dry) { dry.push(...take); return take.length; }
  if (!take.length) return 0;
  const st = await stageRestock(db, ACTOR, packId, take, "add");
  if (!st.staged) return 0;
  const ok = await publishRestock(db, ACTOR, packId, `Slab Invasion: ${st.staged} slab${st.staged === 1 ? "" : "s"} in`).then(
    () => true,
    async (e) => {
      // Refused (pool safety check) or failed: take the slabs back out of the staged restock so they don't sit locked.
      console.error("[slab-invasion] publish failed", packId, (e as Error).message);
      await unstageRestock(db, ACTOR, take).catch(() => null);
      return false;
    },
  );
  return ok ? st.staged : 0;
}

/* Swaps (Trevor, Dec 17 2026: slabs in every pack, EV in range). The cheaper pools sit at the top of their EV band, so
   no slab can be ADDED there. Instead a slab goes in and a single of about the same value comes out (to the Card Shop),
   so the pool's EV stays at or under the cap. Same price-fit rules as fillPack. At most slabShare slabs per pack, the
   cheapest packs first so each takes the biggest slab that fits it. */
export const SWAP_MAX = 8;
/** The slabs and packs of one run, for slabShare. */
type Share = { slabs: number; packs: number };
/** Only packs at or under this price swap (the premium packs have room for slabs on top). */
export const SWAP_PRICE_MAX = 1200;
async function swapPack(db: PrismaClient, packId: string, left: { c: { id: string; language?: string | null }; v: number }[], dry: { add: string[]; remove: string[] } | undefined, extraPts: number, share: Share | null) {
  const pack = await db.sitePack.findUnique({ where: { id: packId } });
  // A list-only pool takes every slab that fits it on top (fillPack), so no single ever has to make room there.
  if (!pack || !pack.active || !pack.priceBits || isBlend(packId) || listOnlyPool(packId)) return 0;
  const pool = await db.siteCopy.findMany({ where: { packId, status: "POOLED", ownerId: null }, select: { id: true, printingKey: true, condition: true, retailBits: true, language: true, kind: true, restockId: true } });
  const have = pool.filter((c) => c.kind === "slab").length;
  // Without a share (the last step), up to twice SLAB_POOL_PCT.
  const max = share ? slabShare(pool.length, share.slabs, share.packs) : Math.max(SWAP_MAX, Math.round((pool.length * 2 * SLAB_POOL_PCT) / 100));
  if (have >= max) return 0;
  const vals = (await retailOf(db, pool)).map((v) => v ?? 0);
  await refreshEvBoost(db);
  const cap = capOf(pack, extraPts);
  const cur = [...pool];
  const curVals = [...vals];
  const allJp = pool.length > 0 && pool.every((c) => c.language === "Japanese");
  const add: string[] = [];
  const remove: string[] = [];
  // A pool already a little over its cap still takes slabs, for singles worth at least as much: its EV never goes up
  // (the pool safety check allows the same).
  let evNow = exactEvPct(pack, cur, curVals) ?? 0;
  for (const x of [...left]) {
    if (have + add.length >= max) break;
    if (x.v < (pack.minValueBits ?? 0) || x.v > (pack.maxValueBits ?? Infinity)) continue;
    if (allJp && x.c.language !== "Japanese") continue;
    if (!slabFits(pack, x.c, x.v)) continue;
    // Singles worth 85-130% of the slab, closest first; the swap must keep the exact EV at or under the cap.
    const lo = evNow > cap ? x.v : x.v * 0.85;
    const opts = cur
      .map((c, i) => ({ c, i, v: curVals[i] }))
      .filter((o) => o.c.kind === "card" && !o.c.restockId && !remove.includes(o.c.id) && !mythicOnlyByRefill(pack, o.v) && o.v >= lo && o.v <= x.v * 1.3)
      .sort((a, b) => Math.abs(a.v - x.v) - Math.abs(b.v - x.v));
    for (const o of opts.slice(0, 12)) {
      const slab = { id: x.c.id, printingKey: `slab:${x.c.id}`, language: "", condition: "", retailBits: x.v, kind: "slab", restockId: null };
      const nextPool = cur.map((c, i) => (i === o.i ? slab : c));
      const nextVals = curVals.map((v, i) => (i === o.i ? x.v : v));
      const ev = exactEvPct(pack, nextPool, nextVals);
      if (ev == null || (ev > cap && ev > evNow)) continue;
      evNow = ev;
      cur.splice(o.i, 1, slab);
      curVals.splice(o.i, 1, x.v);
      add.push(x.c.id);
      remove.push(o.c.id);
      left.splice(left.indexOf(x), 1);
      break;
    }
  }
  if (dry) { dry.add.push(...add); dry.remove.push(...remove); return add.length; }
  if (!add.length) return 0;
  const st = await stageRestock(db, ACTOR, packId, add, "add");
  const blocked = new Set((st.blocked ?? []).map((b) => b.id));
  const okRemove = remove.filter((_, i) => !blocked.has(add[i]));
  const okAdd = add.filter((id) => !blocked.has(id));
  if (!st.staged || !okRemove.length) { if (st.staged) await unstageRestock(db, ACTOR, okAdd).catch(() => null); return 0; }
  const rm = await stageRestock(db, ACTOR, packId, okRemove, "remove").catch(() => null);
  if (!rm || rm.staged !== okRemove.length) {
    await unstageRestock(db, ACTOR, [...okAdd, ...okRemove]).catch(() => null);
    return 0;
  }
  const ok = await publishRestock(db, ACTOR, packId, `Slab Invasion: ${okAdd.length} slab${okAdd.length === 1 ? "" : "s"} swapped in`).then(
    () => true,
    async (e) => {
      console.error("[slab-invasion] swap publish failed", packId, (e as Error).message);
      await unstageRestock(db, ACTOR, [...okAdd, ...okRemove]).catch(() => null);
      return false;
    },
  );
  return ok ? okAdd.length : 0;
}

/* Mythic slabs (Trevor, Dec 20 2026 10:06 PM CT: "We should have the slabs replace the mythics if possible"): in a pack
   with a Mythic tier, the biggest waiting Mythic-value slab that passes the pack's Pool Rules takes the place of one
   Mythic single (the one closest in value), if the exact EV stays at or under the cap. The single goes to Draft (not the
   Card Shop) and is listed in heldMythics; when the event ends it goes back into the pack. The pool safety check on
   publish (EV band, Mythic share, loop margin) still has the last word. One Mythic slab per pack. */
export async function mythicSwap(db: PrismaClient, packId: string, left: { c: { id: string; language?: string | null }; v: number }[], dry?: { add: string[]; remove: string[] }, extraPts = 0, as = { actor: ACTOR, note: "Slab Invasion: a Mythic slab takes the Mythic spot" }, keepPicked = false) {
  const pack = await db.sitePack.findUnique({ where: { id: packId } });
  if (!pack || !pack.active || !pack.priceBits || isBlend(packId)) return null;
  const pool = await db.siteCopy.findMany({ where: { packId, status: "POOLED", ownerId: null }, select: { id: true, printingKey: true, condition: true, retailBits: true, language: true, kind: true, restockId: true } });
  const vals = (await retailOf(db, pool)).map((v) => v ?? 0);
  const isMythic = (v: number) => mythicValue(pack, v);
  if (pool.some((c, i) => c.kind === "slab" && isMythic(vals[i]))) return null;
  let mythics = pool.map((c, i) => ({ c, i, v: vals[i] })).filter((o) => o.c.kind === "card" && !o.c.restockId && isMythic(o.v));
  if (keepPicked) {
    const picked = await staffPicked(db, mythics.map((o) => o.c.id));
    mythics = mythics.filter((o) => !picked.has(o.c.id));
  }
  if (!mythics.length) return null;
  await refreshEvBoost(db);
  const cap = capOf(pack, extraPts);
  const allJp = pool.length > 0 && pool.every((c) => c.language === "Japanese");
  for (const x of [...left]) {
    if (!isMythic(x.v)) continue;
    if (x.v < (pack.minValueBits ?? 0) || x.v > (pack.maxValueBits ?? Infinity)) continue;
    if (allJp && x.c.language !== "Japanese") continue;
    if (!slabFits(pack, x.c, x.v, true)) continue;
    for (const o of [...mythics].sort((a, b) => Math.abs(a.v - x.v) - Math.abs(b.v - x.v))) {
      const slab = { id: x.c.id, printingKey: `slab:${x.c.id}`, language: "", condition: "", retailBits: x.v, kind: "slab", restockId: null };
      const ev = exactEvPct(pack, pool.map((c, i) => (i === o.i ? slab : c)), vals.map((v, i) => (i === o.i ? x.v : v)));
      if (ev == null || ev > cap) continue;
      left.splice(left.indexOf(x), 1);
      if (dry) { dry.add.push(x.c.id); dry.remove.push(o.c.id); return { add: x.c.id, remove: o.c.id }; }
      const st = await stageRestock(db, as.actor, packId, [x.c.id], "add");
      if (!st.staged) return null;
      const rm = await stageRestock(db, as.actor, packId, [o.c.id], "remove").catch(() => null);
      if (!rm || rm.staged !== 1) { await unstageRestock(db, as.actor, [x.c.id, o.c.id]).catch(() => null); return null; }
      const ok = await publishRestock(db, as.actor, packId, as.note).then(
        () => true,
        async (e) => {
          console.error(`[${as.actor}] mythic swap publish failed`, packId, (e as Error).message);
          await unstageRestock(db, as.actor, [x.c.id, o.c.id]).catch(() => null);
          return false;
        },
      );
      if (!ok) return null;
      // Held in Draft, not listed in the Card Shop, so it can go back when the event ends.
      await db.siteCopy.updateMany({ where: { id: o.c.id, status: "FOR_SALE", ownerId: null, orderId: null }, data: { status: "DRAFT" } });
      return { add: x.c.id, remove: o.c.id };
    }
  }
  return null;
}

/* An empty Mythic spot (Dec 27 2026: a customer pulled Chase's Shining Celebi and no free single was worth 50,000): a pool
   that only stocks its list has nothing for mythicSwap to trade, so the biggest free Mythic-value slab goes in on top.
   The list has one Mythic spot and its own EV range, so the slab only ever fills that spot. When somebody pulls it, the
   next run puts the next one in. */
export async function emptyMythicIn(db: PrismaClient, packId: string, free: { c: { id: string }; v: number }[], dry?: { add: string[] }, note = "Slab Invasion: a Mythic slab takes the empty Mythic spot") {
  if (!listOnlyPool(packId)) return null;
  const pack = await db.sitePack.findUnique({ where: { id: packId } });
  if (!pack || !pack.active || !pack.priceBits) return null;
  const pool = await db.siteCopy.findMany({ where: { packId, status: "POOLED", ownerId: null }, select: { printingKey: true, condition: true, retailBits: true } });
  if ((await retailOf(db, pool)).some((v) => mythicValue(pack, v ?? 0))) return null;
  const x = free.find((s) => mythicValue(pack, s.v) && slabFits(pack, s.c, s.v, true));
  if (!x) return null;
  if (dry) { dry.add.push(x.c.id); return x.c.id; }
  const st = await stageRestock(db, ACTOR, packId, [x.c.id], "add");
  if (!st.staged) return null;
  return publishRestock(db, ACTOR, packId, note).then(
    () => x.c.id,
    async (e) => {
      console.error("[slab-invasion] empty Mythic spot publish failed", packId, (e as Error).message);
      await unstageRestock(db, ACTOR, [x.c.id]).catch(() => null);
      return null;
    },
  );
}

/** The packs named in SITE_SLAB_EMPTY_MYTHIC, while no Slab Invasion runs. They carry the permanent-slabs marker, so nothing
 *  else automatic adds slabs to them, and that clock sends the slab back once the pack is no longer named. */
async function fillEmptyMythics(db: PrismaClient) {
  const packs = (await db.sitePack.findMany({ where: { active: true } })).filter((p) => slabFillsMythic(p.id) && listOnlyPool(p.id));
  if (!packs.length) return 0;
  const free = await waitingSlabs(db);
  let added = 0;
  for (const p of packs) {
    if (!allowedKinds(p).includes("slab")) await db.sitePack.update({ where: { id: p.id }, data: { itemKinds: [...kindsOf(p.itemKinds), SLAB_ALWAYS] } });
    const id = await emptyMythicIn(db, p.id, free, undefined, "Graded Slab In: Mythic").catch((e) => { console.error("[slab-invasion] empty Mythic spot failed", p.id, (e as Error).message); return null; });
    if (!id) continue;
    added += 1;
    free.splice(free.findIndex((x) => x.c.id === id), 1);
    console.log(`[slab-invasion] ${p.id}: a slab took the empty Mythic spot`);
  }
  return added;
}

/** End of the event: the Mythic singles a slab replaced go back into their pack (if they're still free). */
async function returnMythics(db: PrismaClient, packId: string, ids: string[]) {
  const free = await db.siteCopy.findMany({ where: { id: { in: ids }, status: { in: ["DRAFT", "FOR_SALE"] }, ownerId: null, orderId: null, restockId: null }, select: { id: true } });
  if (!free.length) return 0;
  const st = await stageRestock(db, ACTOR, packId, free.map((c) => c.id), "add");
  if (!st.staged) return 0;
  return publishRestock(db, ACTOR, packId, "Slab Invasion ended: Mythic back in").then(
    () => st.staged,
    async (e) => {
      console.error("[slab-invasion] mythic return failed", packId, (e as Error).message);
      await unstageRestock(db, ACTOR, free.map((c) => c.id)).catch(() => null);
      return 0;
    },
  );
}

/** `keep` = the pack's permanent slabs (Dec 21 2026): they stay in the pool when the event ends. */
export async function returnSlabs(db: PrismaClient, packId: string, keep: ReadonlySet<string> = new Set(), as: { actor: string; note: string; kinds?: string[] } = { actor: ACTOR, note: "Slab Invasion ended: slabs back to Drafts" }) {
  const slabs = (await db.siteCopy.findMany({ where: { packId, kind: { in: as.kinds ?? ["slab"] }, status: "POOLED", ownerId: null, orderId: null, restockId: null }, select: { id: true } })).filter((c) => !keep.has(c.id));
  if (!slabs.length) return 0;
  const st = await stageRestock(db, as.actor, packId, slabs.map((c) => c.id), "remove");
  if (!st.staged) return 0;
  try {
    await publishRestock(db, as.actor, packId, as.note);
  } catch (e) {
    // Refused (pool safety check): don't leave the slabs staged, or nothing can move them (Dec 22 2026, Grail). A pack
    // with permanent slabs then sends its extras back in smaller batches (permanent-slabs.server.ts).
    await unstageRestock(db, as.actor, slabs.map((c) => c.id)).catch(() => null);
    throw e;
  }
  return st.staged;
}

/** What slabShare divides: the slabs free now plus those already in these packs, over the packs that hold their own. */
async function shareOf(db: PrismaClient, packIds: string[], free: number): Promise<Share> {
  const own = (await db.sitePack.findMany({ where: { id: { in: packIds }, active: true, priceBits: { gt: 0 } }, select: { id: true } })).map((p) => p.id).filter((id) => !isBlend(id));
  const inside = await db.siteCopy.count({ where: { packId: { in: own }, kind: "slab", status: "POOLED", ownerId: null } });
  return { slabs: free + inside, packs: own.length };
}

export async function syncSlabInvasion(db: PrismaClient, now = new Date()) {
  const ev = await slabInvasion(db, now);
  let state = await readState(db);
  // End: the event this state belongs to is over (or another one replaced it).
  if (state && !state.ended && (!ev || ev.id !== state.eventId)) {
    let returned = 0;
    for (const [packId, kinds] of Object.entries(state.packs)) {
      returned += await returnSlabs(db, packId, await invasionKeeps(db, packId)).catch((e) => { console.error("[slab-invasion] return failed", packId, (e as Error).message); return 0; });
      await db.sitePack.update({ where: { id: packId }, data: { itemKinds: withPermanentMarker(packId, kinds) } }).catch(() => {});
      const held = state.heldMythics?.[packId] ?? [];
      if (held.length) await returnMythics(db, packId, held).catch((e) => { console.error("[slab-invasion] mythic return failed", packId, (e as Error).message); return 0; });
    }
    state = { ...state, ended: true, returned };
    await writeState(db, state);
    console.log(`[slab-invasion] ended ${state.eventId}: ${returned} slabs back to Drafts`);
  }
  if (!ev) return { live: false, added: await fillEmptyMythics(db) };
  if (!state || state.eventId !== ev.id) state = { eventId: ev.id, packs: {} };
  if (state.ended) return { live: true, ended: true };
  // Start: each named pack also takes slabs (kinds before are saved once).
  for (const packId of ev.packIds) {
    const pack = await db.sitePack.findUnique({ where: { id: packId }, select: { itemKinds: true } });
    if (!pack) continue;
    const kinds = kindsOf(pack.itemKinds);
    if (!(packId in state.packs)) state.packs[packId] = kinds;
    if (!kinds.includes("slab")) await db.sitePack.update({ where: { id: packId }, data: { itemKinds: [...kinds, "slab"] } });
  }
  await writeState(db, state);
  if (!state.slabPackCleared) {
    await returnSlabs(db, "slab").catch((e) => console.error("[slab-invasion] slab pack clear failed", (e as Error).message));
    state.slabPackCleared = true;
    await writeState(db, state);
  }
  // Fill: biggest slabs first, most expensive pack first (Grail takes the biggest ones, cheaper packs the smaller ones).
  const free = await waitingSlabs(db);
  const left = free.filter((x) => !waitsForWave(x.v, now));
  const prices = new Map((await db.sitePack.findMany({ where: { id: { in: ev.packIds } }, select: { id: true, priceBits: true } })).map((p) => [p.id, p.priceBits ?? 0]));
  const order = [...ev.packIds].sort((a, b) => (prices.get(b) ?? 0) - (prices.get(a) ?? 0));
  const share = await shareOf(db, ev.packIds, left.length);
  let added = 0;
  // 1. Mythic slabs take the Mythic spot, biggest pack first (Dec 20 2026), and a list
  // pack's empty one (emptyMythicIn). 2. Swaps for the cheaper packs (cheapest first), so the slabs that fit them aren't all taken by the premium packs' plain fill. 3. The plain fill for every
  // pack, biggest first. 4. Swaps for the premium packs (Trevor, Dec 20 2026: "otherwise swap slabs for singles").
  // Steps 2 to 4 stop at each pack's share, so no pack takes them all (Dec 27 2026). 5. The plain fill, then swaps, with
  // what's left, so a later wave's bigger slabs get in when the pools are already at the top of their EV range.
  // 6. A list-only pool (Chase) takes the rest that fits its list, so no slab that fits it is left out.
  for (const packId of order) {
    const spot = await emptyMythicIn(db, packId, slabFillsMythic(packId) ? free : left).catch((e) => { console.error("[slab-invasion] empty Mythic spot failed", packId, (e as Error).message); return null; });
    if (spot) {
      added += 1;
      const i = left.findIndex((x) => x.c.id === spot);
      if (i >= 0) left.splice(i, 1);
      continue;
    }
    if (!left.length) continue;
    const m = await mythicSwap(db, packId, left).catch((e) => { console.error("[slab-invasion] mythic swap failed", packId, (e as Error).message); return null; });
    if (m) {
      added += 1;
      state.heldMythics = { ...(state.heldMythics ?? {}), [packId]: [...(state.heldMythics?.[packId] ?? []), m.remove] };
      await writeState(db, state);
    }
  }
  for (const packId of [...order].reverse().filter((id) => (prices.get(id) ?? 0) <= SWAP_PRICE_MAX)) {
    if (!left.length) break;
    added += await swapPack(db, packId, left, undefined, 0, share).catch((e) => { console.error("[slab-invasion] swap failed", packId, (e as Error).message); return 0; });
  }
  for (const packId of order) {
    if (!left.length) break;
    added += await fillPack(db, packId, left, undefined, 0, share).catch((e) => { console.error("[slab-invasion] fill failed", packId, (e as Error).message); return 0; });
  }
  for (const packId of order.filter((id) => (prices.get(id) ?? 0) > SWAP_PRICE_MAX)) {
    if (!left.length) break;
    added += await swapPack(db, packId, left, undefined, 0, share).catch((e) => { console.error("[slab-invasion] swap failed", packId, (e as Error).message); return 0; });
  }
  for (const packId of order.filter((id) => !listOnlyPool(id))) {
    if (!left.length) break;
    added += await fillPack(db, packId, left).catch((e) => { console.error("[slab-invasion] fill failed", packId, (e as Error).message); return 0; });
  }
  for (const packId of order) {
    if (!left.length) break;
    added += await swapPack(db, packId, left, undefined, 0, null).catch((e) => { console.error("[slab-invasion] swap failed", packId, (e as Error).message); return 0; });
  }
  for (const packId of order.filter((id) => listOnlyPool(id))) {
    if (!left.length) break;
    added += await fillPack(db, packId, left).catch((e) => { console.error("[slab-invasion] fill failed", packId, (e as Error).message); return 0; });
  }
  if (added) {
    state.added = (state.added ?? 0) + added;
    await writeState(db, state);
    console.log(`[slab-invasion] ${added} slabs in (${state.added} total)`);
  }
  return { live: true, added, waiting: left.length };
}

/** Read-only dry run of the first fill (Trevor, Dec 17 2026: "How can we test how the slabs will look in the pools for
 * tonight?"): which slabs each pack of the next (or live) Slab Invasion would take, with the same rules as fillPack.
 * Counts the Slab Pack's pooled slabs as free (the start sends them to Drafts first). Writes nothing. */
export async function previewSlabInvasion(db: PrismaClient, now = new Date()) {
  const ev = await db.siteEvent.findFirst({ where: { kind: "slab_invasion", endsAt: { gt: now } }, orderBy: { startsAt: "asc" } });
  if (!ev) return { event: null, packs: [] };
  const packIds = (ev.packId || "").split(",").map((x) => x.trim()).filter(Boolean);
  const waiting = await waitingSlabs(db);
  const fromSlabPack = await db.siteCopy.findMany({ where: { kind: "slab", status: "POOLED", packId: "slab", ownerId: null, orderId: null, restockId: null, demo: false, videoReadyAt: { not: null } } });
  const spVals = await retailOf(db, fromSlabPack);
  const at = ev.startsAt > now ? ev.startsAt : now;
  const everything = [...waiting, ...fromSlabPack.map((c, i) => ({ c, v: spVals[i] ?? 0 })).filter((x) => x.v > 0)].sort((a, b) => b.v - a.v);
  const left = everything.filter((x) => !waitsForWave(x.v, at));
  const laterWaves = everything.length - left.length;
  const all = new Map(everything.map((x) => [x.c.id, x]));
  const total = left.length;
  const packs = await db.sitePack.findMany({ where: { id: { in: packIds } }, select: { id: true, title: true, priceBits: true } });
  const order = [...packs].sort((a, b) => (b.priceBits ?? 0) - (a.priceBits ?? 0));
  // An EV Boost that will be live when the invasion starts (Dec 17 2026) counts in the dry run before it starts.
  await refreshEvBoost(db, true);
  const boostEv = await db.siteEvent.findFirst({ where: { kind: "ev_boost", startsAt: { lte: at }, endsAt: { gt: at } }, orderBy: { multiplier: "desc" } });
  const boostIds = new Set((boostEv?.packId || "").split(",").map((x) => x.trim()).filter(Boolean));
  const extra = (id: string) => (boostEv && boostIds.has(id) && !evBoostPts({ id }) ? Math.min(3, Math.max(0, boostEv.multiplier)) : 0);
  const share = await shareOf(db, packIds, left.length);
  const added = new Map<string, string[]>();
  const swapped = new Map<string, { add: string[]; remove: string[] }>();
  const mythic = new Map<string, { add: string[]; remove: string[] }>();
  // Same order as syncSlabInvasion, without step 5 (its last fill and swaps). Each step reads the pool as it is now (a dry run doesn't see its
  // own earlier steps), so slabs only those would place count as unplaced.
  for (const p of order) {
    const sw = { add: [] as string[], remove: [] as string[] };
    const spot = await emptyMythicIn(db, p.id, slabFillsMythic(p.id) ? everything : left, sw);
    if (spot) { const i = left.findIndex((x) => x.c.id === spot); if (i >= 0) left.splice(i, 1); }
    else if (left.length) await mythicSwap(db, p.id, left, sw, extra(p.id));
    mythic.set(p.id, sw);
  }
  for (const p of [...order].reverse().filter((x) => (x.priceBits ?? 0) <= SWAP_PRICE_MAX)) {
    const sw = { add: [] as string[], remove: [] as string[] };
    if (left.length) await swapPack(db, p.id, left, sw, extra(p.id), share);
    swapped.set(p.id, sw);
  }
  for (const p of order) {
    const ids: string[] = [];
    if (left.length) await fillPack(db, p.id, left, ids, extra(p.id), share);
    added.set(p.id, ids);
  }
  for (const p of order.filter((x) => (x.priceBits ?? 0) > SWAP_PRICE_MAX)) {
    const sw = { add: [] as string[], remove: [] as string[] };
    if (left.length) await swapPack(db, p.id, left, sw, extra(p.id), share);
    swapped.set(p.id, sw);
  }
  for (const p of order.filter((x) => listOnlyPool(x.id))) if (left.length) await fillPack(db, p.id, left, added.get(p.id)!, extra(p.id));
  const removedRows = await db.siteCopy.findMany({ where: { id: { in: [...swapped.values(), ...mythic.values()].flatMap((x) => x.remove) } }, select: { id: true, name: true, setName: true, number: true, condition: true, retailBits: true, image: true } });
  const removedById = new Map(removedRows.map((r) => [r.id, r]));
  const out = [];
  for (const p of order) {
    const ids = [...(mythic.get(p.id)?.add ?? []), ...(added.get(p.id) ?? []), ...(swapped.get(p.id)?.add ?? [])];
    out.push({
      mythicSlab: mythic.get(p.id)?.add[0] ?? null,
      mythicOut: (mythic.get(p.id)?.remove ?? []).map((id) => removedById.get(id)),
      swappedOut: (swapped.get(p.id)?.remove ?? []).map((id) => removedById.get(id)),
      packId: p.id, name: p.title, priceBits: p.priceBits,
      slabs: ids.map((id) => { const x = all.get(id)!; const c = x.c as typeof fromSlabPack[number]; return { id, valueBits: x.v, name: c.name, setName: c.setName, number: c.number, grader: c.grader, grade: c.grade, image: c.renderFront || c.image }; }),
    });
  }
  return { event: { id: ev.id, startsAt: ev.startsAt.toISOString(), endsAt: ev.endsAt.toISOString() }, evBoost: boostEv ? { pts: boostEv.multiplier, packs: [...boostIds], countedAhead: order.some((p) => extra(p.id) > 0) } : null, available: total, laterWaves, unplaced: left.length, unplacedValues: left.map((x) => x.v), packs: out };
}

let timer: ReturnType<typeof setInterval> | null = null;
let running = false;
/** Every 2 minutes on the site (SITE_SLAB_INVASION=off stops it). */
export function startSlabInvasionClock(db: PrismaClient) {
  if (timer || process.env.CARDBIT_SITE !== "on" || process.env.NODE_ENV !== "production" || process.env.SITE_SLAB_INVASION === "off") return;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const { onceAcrossCopies } = await import("../core/lease.server");
      await onceAcrossCopies(db, "slab-invasion", 110_000, () => syncSlabInvasion(db));
    } catch (e) {
      console.error("[slab-invasion] sync failed", (e as Error).message);
    } finally {
      running = false;
    }
  };
  timer = setInterval(() => void tick(), 120_000);
  timer.unref?.();
  setTimeout(() => void tick(), 20_000).unref?.();
}
