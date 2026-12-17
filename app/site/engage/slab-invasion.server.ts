/* Slab Invasion start and end (Trevor, Dec 14 2026: "get as many slabs into the invasion as possible across all
   packs", first run Dec 14 6-8 PM CT).
   While a slab_invasion event is live, every 2 minutes:
     - the packs it names also take slabs (SitePack.itemKinds gets "slab"; the kinds before are saved to restore later),
     - the Slab Pack's pooled slabs go back to Drafts once (that pack is inactive; its slabs are needed here),
     - rendered draft slabs are added to those packs, biggest first, as long as each pack stays at or under its EV
       ceiling and inside its value range (the normal pool rules still check every one).
   Once the event has ended (or was ended early), the slabs still in those pools go back to Drafts and each pack's item
   kinds are restored. Auto-Fill refills the packs with singles as usual.
   State lives in AppValue "site:slab-invasion". SITE_SLAB_INVASION=off stops the clock. */
import type { PrismaClient } from "@prisma/client";
import { ceilingFor, evBand, exactEvPct, publishRestock, retailOf, stageRestock, unstageRestock } from "../core/restock.server";
import { slabInvasion } from "./events.server";

const KEY = "site:slab-invasion";
const ACTOR = "auto:slab-invasion";

type State = { eventId: string; packs: Record<string, string[]>; slabPackCleared?: boolean; ended?: boolean; added?: number; returned?: number };

async function readState(db: PrismaClient): Promise<State | null> {
  const row = await db.appValue.findUnique({ where: { key: KEY } });
  try { return row ? (JSON.parse(row.value) as State) : null; } catch { return null; }
}
async function writeState(db: PrismaClient, s: State) {
  const value = JSON.stringify(s);
  await db.appValue.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
}
const kindsOf = (v: unknown) => (Array.isArray(v) && v.length ? v.map(String) : ["card"]);

/** Draft slabs with a finished 360° video, free to pool. */
async function waitingSlabs(db: PrismaClient) {
  const slabs = await db.siteCopy.findMany({
    where: { kind: "slab", status: "DRAFT", ownerId: null, orderId: null, restockId: null, demo: false, videoReadyAt: { not: null } },
  });
  const vals = await retailOf(db, slabs);
  return slabs.map((c, i) => ({ c, v: vals[i] ?? 0 })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
}

async function fillPack(db: PrismaClient, packId: string, left: { c: { id: string; language?: string | null }; v: number }[], dry?: string[]) {
  const pack = await db.sitePack.findUnique({ where: { id: packId } });
  if (!pack || !pack.active || !pack.priceBits) return 0;
  const pool = await db.siteCopy.findMany({ where: { packId, status: "POOLED", ownerId: null }, select: { id: true, printingKey: true, condition: true, retailBits: true, language: true } });
  const vals = (await retailOf(db, pool)).map((v) => v ?? 0);
  // Dec 16 2026 (money-safety audit): the old check, sum ÷ (cards × price), left out cards per pack and the
  // different-printings draw, so a 5-card pack could have been filled to ~5× its ceiling. Now the exact EV of the pool
  // with the slab must stay at or under the top of the pack's band (or its loop ceiling when it has no band).
  const band = evBand(pack);
  const cap = band ? Math.min(band.hi, ceilingFor(pack)) : ceilingFor(pack);
  const cur = [...pool];
  const curVals = [...vals];
  const take: string[] = [];
  // Price-appropriate slabs (Trevor, Dec 17 2026: "slabs in every pack ... using price appropriate slabs"): a slab is
  // never worth more than the pack's current biggest card, and an all-Japanese pack (Japanese Pack) takes only
  // Japanese slabs.
  const top = curVals.length ? Math.max(...curVals) : 0;
  const allJp = pool.length > 0 && pool.every((c) => c.language === "Japanese");
  for (const x of [...left]) {
    if (x.v < (pack.minValueBits ?? 0) || x.v > (pack.maxValueBits ?? Infinity)) continue;
    if (top && x.v > top) continue;
    if (allJp && x.c.language !== "Japanese") continue;
    const slab = { id: x.c.id, printingKey: `slab:${x.c.id}`, language: "" };
    const ev = exactEvPct(pack, [...cur, slab], [...curVals, x.v]);
    if (ev == null || ev > cap) continue;
    cur.push({ ...slab, language: "", condition: "", retailBits: x.v });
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

async function returnSlabs(db: PrismaClient, packId: string) {
  const slabs = await db.siteCopy.findMany({ where: { packId, kind: "slab", status: "POOLED", ownerId: null, orderId: null, restockId: null }, select: { id: true } });
  if (!slabs.length) return 0;
  const st = await stageRestock(db, ACTOR, packId, slabs.map((c) => c.id), "remove");
  if (!st.staged) return 0;
  await publishRestock(db, ACTOR, packId, "Slab Invasion ended: slabs back to Drafts");
  return st.staged;
}

export async function syncSlabInvasion(db: PrismaClient, now = new Date()) {
  const ev = await slabInvasion(db, now);
  let state = await readState(db);
  // End: the event this state belongs to is over (or another one replaced it).
  if (state && !state.ended && (!ev || ev.id !== state.eventId)) {
    let returned = 0;
    for (const [packId, kinds] of Object.entries(state.packs)) {
      returned += await returnSlabs(db, packId).catch((e) => { console.error("[slab-invasion] return failed", packId, (e as Error).message); return 0; });
      await db.sitePack.update({ where: { id: packId }, data: { itemKinds: kinds } }).catch(() => {});
    }
    state = { ...state, ended: true, returned };
    await writeState(db, state);
    console.log(`[slab-invasion] ended ${state.eventId}: ${returned} slabs back to Drafts`);
  }
  if (!ev) return { live: false };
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
  const left = await waitingSlabs(db);
  const prices = new Map((await db.sitePack.findMany({ where: { id: { in: ev.packIds } }, select: { id: true, priceBits: true } })).map((p) => [p.id, p.priceBits ?? 0]));
  const order = [...ev.packIds].sort((a, b) => (prices.get(b) ?? 0) - (prices.get(a) ?? 0));
  let added = 0;
  for (const packId of order) {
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
  const left = [...waiting, ...fromSlabPack.map((c, i) => ({ c, v: spVals[i] ?? 0 })).filter((x) => x.v > 0)].sort((a, b) => b.v - a.v);
  const all = new Map(left.map((x) => [x.c.id, x]));
  const total = left.length;
  const packs = await db.sitePack.findMany({ where: { id: { in: packIds } }, select: { id: true, title: true, priceBits: true } });
  const order = [...packs].sort((a, b) => (b.priceBits ?? 0) - (a.priceBits ?? 0));
  const out = [];
  for (const p of order) {
    const ids: string[] = [];
    if (left.length) await fillPack(db, p.id, left, ids);
    out.push({
      packId: p.id, name: p.title, priceBits: p.priceBits,
      slabs: ids.map((id) => { const x = all.get(id)!; const c = x.c as typeof fromSlabPack[number]; return { id, valueBits: x.v, name: c.name, setName: c.setName, number: c.number, grader: c.grader, grade: c.grade, image: c.renderFront || c.image }; }),
    });
  }
  return { event: { id: ev.id, startsAt: ev.startsAt.toISOString(), endsAt: ev.endsAt.toISOString() }, available: total, unplaced: left.length, packs: out };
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
