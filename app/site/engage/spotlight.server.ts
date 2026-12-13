// Spotlight Mythic (Trevor, Dec 13 2026): "Let's swap to umbreon vmax, and keep EV for 100% for just today. Let's make
// this a 12 hour event starting at 6pm. We can put a timer by the umbreon while it's there."
//
// One timed swap in one pack's pool:
// - At startsAt the spotlight card (a free Card Shop single) joins the pack's pool as a published pool version, and the
//   pack's usual Mythic (`swapOut`) plus a few `hold` cards leave it, so the pack's EV sits near `aimEvPct` (100% for
//   Umbreon VMAX night) instead of the usual 98%. Held cards wait in Draft, locked, so no other pack or sale takes them.
// - The spotlight card is locked in the pool like the Grail Escape card (restockId "grail-escape:spotlight:<id>"): the
//   free Welcome Pack can't draw it, and no restock, Reshuffle, swap or shuffle moves it. Paid openings draw it normally.
// - While it runs, the pack's Target EV is paused (no hourly restock adds, swaps or Mythic refill in this pack), and the
//   value is restored at the end.
// - It ends at endsAt, or as soon as the card is pulled: the card (if still there) goes back to the Card Shop, the held
//   cards go back into the pool, and the Target EV comes back. Every step is a published pool version.
// - GET /api/drop carries a small `spotlight` view so the site shows a countdown next to the card wherever it is listed
//   (public/site/js/cardbit-site-drop.js). SITE_SPOTLIGHT=off turns it off; SITE_SPOTLIGHT=<json> replaces the event.
import type { PrismaClient, SiteCopy } from "@prisma/client";
import { onceAcrossCopies } from "../core/lease.server";
import { ESCAPE_LOCK, ensureBaseline, lockPack, recordVersion, removedTo, retailOf } from "../core/restock.server";
import { displayName } from "./social/usernames.server";

type Db = PrismaClient;
type Env = NodeJS.ProcessEnv;

export type SpotlightEvent = {
  id: string;
  packId: string;
  copyId: string; // the spotlight card (FOR_SALE when it starts)
  swapOut: string[]; // the pack's usual Mythic, held out for the event
  hold: string[]; // more pool cards held out so the EV sits near aimEvPct
  startsAt: string;
  endsAt: string;
  label: string;
};

/** Umbreon VMAX night: Sun Dec 13 2026 6 PM CT to Mon Dec 14 6 AM CT in the Grail Pack. */
export const DEFAULT_EVENT: SpotlightEvent = {
  id: "umbreon-vmax-2026-12-13",
  packId: "grail",
  copyId: "cmxigp4mz000am83rxkd70oie", // Umbreon VMAX (Alternate Art Secret) 215/203, 221,125 Cardbits
  swapOut: ["cmxih2c5p001rne3qvjneunhu"], // Umbreon ex 161/131 (Grail's Mythic)
  // Two of Grail's three Mega Rayquaza ex 138/103 and the played Gengar Prime: Grail ~100.6% EV with Umbreon VMAX.
  hold: ["cmxdn4z4gn7e0sy3sit0hhz15", "cmx2m7m4900qxnv01c6xtvx6v", "cmxl9w96g01btp63r70jsz60g"],
  startsAt: "2026-12-14T00:00:00.000Z",
  endsAt: "2026-12-14T12:00:00.000Z",
  label: "12-Hour Mythic",
};

const KEY = "cardbit-site:spotlight:";
const lockOf = (e: SpotlightEvent) => ESCAPE_LOCK + "spotlight:" + e.id;
const holdLockOf = (e: SpotlightEvent) => ESCAPE_LOCK + "spotlight-hold:" + e.id;
const ACTOR = "system:spotlight";
const SHOW_ENDED_MS = 2 * 60 * 60_000;

export function spotlightEvent(env: Env = process.env): SpotlightEvent | null {
  const raw = env.SITE_SPOTLIGHT?.trim();
  if (raw === "off") return null;
  if (raw && raw.startsWith("{")) {
    try {
      const e = JSON.parse(raw) as SpotlightEvent;
      if (e.id && e.packId && e.copyId && Array.isArray(e.swapOut) && Array.isArray(e.hold) && Date.parse(e.startsAt) < Date.parse(e.endsAt)) return { ...e, label: e.label || "Limited Time" };
    } catch { /* fall through */ }
    return null;
  }
  return DEFAULT_EVENT;
}

export type SpotlightStatus = "LIVE" | "FOUND" | "ENDED" | "CANCELED" | "SKIPPED";
export type SpotlightState = {
  id: string;
  status: SpotlightStatus;
  packId: string;
  copyId: string;
  heldIds: string[];
  prevTargetEvPct: number | null;
  startsAt: string;
  endsAt: string;
  endedAt?: string;
  foundBy?: string | null;
  note?: string;
  card: { name: string; set: string; number: string; printingKey: string; valueBits: number };
};

async function readState(db: Pick<Db, "appValue">, id: string): Promise<SpotlightState | null> {
  const row = await db.appValue.findUnique({ where: { key: KEY + id } });
  if (!row) return null;
  try { return JSON.parse(row.value) as SpotlightState; } catch { return null; }
}

/** Start the event: card in, Mythic + holds out (to Draft, locked), Target EV paused. Once (AppValue row is the guard). */
export async function startSpotlight(db: Db, e: SpotlightEvent, now = new Date()): Promise<SpotlightState | null> {
  const pack = await db.sitePack.findUnique({ where: { id: e.packId } });
  if (!pack) return null;
  return db.$transaction(async (tx) => {
    await lockPack(tx, pack.id);
    const created = await tx.appValue.create({ data: { key: KEY + e.id, value: JSON.stringify({ id: e.id, status: "STARTING" }) } }).then(() => true, () => false);
    if (!created) return null;
    const c = await tx.siteCopy.findFirst({ where: { id: e.copyId, status: "FOR_SALE", ownerId: null, packId: null, orderId: null, restockId: null } });
    const skip = async (note: string) => {
      const s = { id: e.id, status: "SKIPPED", note } as unknown as SpotlightState;
      await tx.appValue.update({ where: { key: KEY + e.id }, data: { value: JSON.stringify(s) } });
      console.warn(`[spotlight] ${e.id} skipped: ${note}`);
      return s;
    };
    if (!c) return skip("card is not a free Card Shop single");
    const prev = await ensureBaseline(tx, pack.id, ACTOR);
    const version = prev.version! + 1;
    await tx.siteCopy.update({ where: { id: c.id }, data: { status: "POOLED", packId: pack.id, restockId: lockOf(e), autoRestock: false } });
    await tx.siteCopyEvent.create({ data: { copyId: c.id, fromStatus: "FOR_SALE", toStatus: "POOLED", actor: ACTOR, reason: `restock v${version}: ${e.label} added to ${pack.id} pool until ${e.endsAt}` } });
    const outIds = [...e.swapOut, ...e.hold];
    const out = await tx.siteCopy.findMany({ where: { id: { in: outIds }, status: "POOLED", packId: pack.id, ownerId: null } });
    const held: string[] = [];
    for (const h of out) {
      const n = await tx.siteCopy.updateMany({ where: { id: h.id, status: "POOLED", packId: pack.id, ownerId: null }, data: { status: "DRAFT", packId: null, restockId: holdLockOf(e) } });
      if (n.count !== 1) continue;
      held.push(h.id);
      await tx.siteCopyEvent.create({ data: { copyId: h.id, fromStatus: "POOLED", toStatus: "DRAFT", actor: ACTOR, reason: `restock v${version}: held out of ${pack.id} for ${e.label} (back at ${e.endsAt})` } });
    }
    await recordVersion(tx, pack, version, [c], held, null, { actor: ACTOR, note: e.label, auto: true });
    await tx.sitePack.update({ where: { id: pack.id }, data: { targetEvPct: null } });
    const s: SpotlightState = {
      id: e.id, status: "LIVE", packId: pack.id, copyId: c.id, heldIds: held, prevTargetEvPct: pack.targetEvPct,
      startsAt: now.toISOString(), endsAt: e.endsAt,
      card: { name: c.name, set: c.setName, number: c.number, printingKey: c.printingKey, valueBits: (await retailOf(tx as unknown as Db, [c]))[0] ?? 0 },
    };
    await tx.appValue.update({ where: { key: KEY + e.id }, data: { value: JSON.stringify(s) } });
    console.log(`[spotlight] ${e.id} live in ${pack.id}: ${c.name} (held ${held.length})`);
    return s;
  }, { timeout: 20_000 });
}

/** End it: card (if still in the pool) back to the Card Shop, held cards back in, Target EV restored. Runs once. */
async function finish(db: Db, e: SpotlightEvent, s: SpotlightState, now: Date, why: "time" | "gone" | "staff") {
  const pack = await db.sitePack.findUnique({ where: { id: s.packId } });
  if (!pack) return s;
  return db.$transaction(async (tx) => {
    await lockPack(tx, pack.id);
    const cur = await readState(tx as unknown as Db, s.id);
    if (!cur || cur.status !== "LIVE") return cur ?? s;
    const prev = await ensureBaseline(tx, pack.id, ACTOR);
    const version = prev.version! + 1;
    const removed: string[] = [];
    const c = await tx.siteCopy.findUnique({ where: { id: s.copyId } });
    if (c && c.status === "POOLED" && c.packId === pack.id && c.restockId === lockOf(e)) {
      const to = removedTo(c);
      await tx.siteCopy.update({ where: { id: c.id }, data: { status: to, packId: null, restockId: null } });
      await tx.siteCopyEvent.create({ data: { copyId: c.id, fromStatus: "POOLED", toStatus: to, actor: ACTOR, reason: `restock v${version}: ${e.label} ended, removed from ${pack.id} pool` } });
      removed.push(c.id);
    }
    const back: SiteCopy[] = [];
    for (const id of s.heldIds) {
      const n = await tx.siteCopy.updateMany({ where: { id, status: "DRAFT", packId: null, ownerId: null, restockId: holdLockOf(e) }, data: { status: "POOLED", packId: pack.id, restockId: null } });
      if (n.count !== 1) continue;
      const h = await tx.siteCopy.findUnique({ where: { id } });
      if (h) back.push(h);
      await tx.siteCopyEvent.create({ data: { copyId: id, fromStatus: "DRAFT", toStatus: "POOLED", actor: ACTOR, reason: `restock v${version}: back in ${pack.id} after ${e.label}` } });
    }
    if (removed.length || back.length) await recordVersion(tx, pack, version, back, removed, null, { actor: ACTOR, note: e.label + " Ended", auto: true });
    // Restore the Target EV only if nobody changed it during the event.
    const p = await tx.sitePack.findUnique({ where: { id: pack.id }, select: { targetEvPct: true } });
    if (p?.targetEvPct == null && s.prevTargetEvPct != null) await tx.sitePack.update({ where: { id: pack.id }, data: { targetEvPct: s.prevTargetEvPct } });
    let next: SpotlightState;
    if (removed.length || why === "time" || why === "staff") next = { ...s, status: removed.length ? "ENDED" : "CANCELED", endedAt: now.toISOString() };
    else next = { ...s, status: "CANCELED", endedAt: now.toISOString() };
    if (!removed.length && c?.openingId) {
      const o = await tx.siteOpening.findUnique({ where: { id: c.openingId }, select: { customerId: true, demo: true, packId: true } });
      if (o && !o.demo && o.packId === pack.id) next = { ...next, status: "FOUND", foundBy: o.customerId };
    }
    await tx.appValue.update({ where: { key: KEY + s.id }, data: { value: JSON.stringify(next) } });
    console.log(`[spotlight] ${s.id} ${next.status.toLowerCase()} (${why}); ${back.length} held cards back`);
    return next;
  }, { timeout: 20_000 });
}

export async function spotlightTick(db: Db, now = new Date(), env: Env = process.env) {
  const e = spotlightEvent(env);
  if (!e) return null;
  let s = await readState(db, e.id);
  const start = Date.parse(e.startsAt), end = Date.parse(e.endsAt);
  if (!s && now.getTime() >= start && now.getTime() < end - 60_000) s = await startSpotlight(db, e, now);
  if (!s || s.status !== "LIVE") return s;
  const c = await db.siteCopy.findUnique({ where: { id: s.copyId }, select: { status: true, packId: true, restockId: true } });
  const stillIn = c && c.status === "POOLED" && c.packId === s.packId && c.restockId === lockOf(e);
  if (!stillIn) return finish(db, e, s, now, "gone");
  if (now.getTime() >= end) return finish(db, e, s, now, "time");
  return s;
}

/** Staff: end the running spotlight now. */
export async function endSpotlightNow(db: Db, now = new Date(), env: Env = process.env) {
  const e = spotlightEvent(env);
  if (!e) return null;
  const s = await readState(db, e.id);
  if (!s || s.status !== "LIVE") return s;
  return finish(db, e, s, now, "staff");
}

export async function spotlightStaffView(db: Db, env: Env = process.env) {
  const e = spotlightEvent(env);
  return { event: e, state: e ? await readState(db, e.id) : null };
}

export type SpotlightView = {
  id: string; state: "live" | "found" | "ended";
  packSlug: string; label: string;
  card: { name: string; number: string; set: string; valueBits: number };
  endsAt: string; foundBy: string | null;
};

export async function spotlightView(db: Db, now = new Date(), env: Env = process.env): Promise<SpotlightView | null> {
  const e = spotlightEvent(env);
  if (!e) return null;
  const s = await readState(db, e.id);
  if (!s || !s.card) return null;
  if (s.status !== "LIVE" && s.status !== "FOUND") return null;
  if (s.status === "FOUND" && (!s.endedAt || now.getTime() - Date.parse(s.endedAt) > SHOW_ENDED_MS)) return null;
  return {
    id: s.id,
    state: s.status === "LIVE" ? "live" : "found",
    packSlug: s.packId,
    label: e.label,
    card: { name: s.card.name, number: s.card.number, set: s.card.set, valueBits: s.card.valueBits },
    endsAt: s.endsAt,
    foundBy: s.status === "FOUND" && s.foundBy ? await displayName(db, s.foundBy) : null,
  };
}

let timer: ReturnType<typeof setInterval> | null = null;
let running = false;
export function startSpotlightClock(db: Db) {
  if (timer || process.env.CARDBIT_SITE !== "on" || process.env.NODE_ENV !== "production" || !spotlightEvent()) return;
  const tick = () => {
    if (running) return;
    running = true;
    void onceAcrossCopies(db, "spotlight", 20_000, () => spotlightTick(db))
      .catch((err) => console.error("[spotlight] tick failed", (err as Error).message))
      .finally(() => (running = false));
  };
  setTimeout(tick, 30_000).unref?.();
  timer = setInterval(tick, 20_000);
  timer.unref?.();
}
