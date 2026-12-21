// Grail Escape (Trevor, Dec 11 2026; first called "The Drop"): a nightly one-hour chase card event.
//
// "A limited time window where a crazy chase card is added to a pool for like an hour that is just added to the EV" and
// "an event that happens and wouldn't be able to be missed ... a card appears on screen and then hides into one of the
// packs ... that card will have a timer by it". Trevor's picks (Dec 11 2026, 9:45-10:13 PM CT):
// - card: a Card Shop (For Sale) single worth 7,500-15,000 Cardbits ($75-150), picked automatically; staff can override;
// - pack: rotates nightly through the everyday packs (Bit, Wildcard, Mystery, Japanese, Collector);
// Trevor, Dec 20 2026 9:20 PM CT: "You keep picking really low cards for the grail escape, completely ruining the point"
// (the night's card was a 4,000 Lugia V in Mystery, whose top chase was a 14,325 Jolteon ex). New rule (his card pick,
// 9:56 PM CT): only Gold and Crown (the only live packs where +3% EV can hold a card above their top chase), the card is
// worth at least 15,000 Cardbits ($150) AND 25% more than the pack's current top chase, lifts the pack's EV by at most
// 3 points (Trevor 9:29 PM CT, was 5), and comes from Card Shop singles or Draft slabs whose 360° video is ready. When no
// card fits either pack the night is skipped (never a weak card) and staff get an email at 5 PM CT to list one.
// - "Grail Escape": the intro shows the card bursting out of the Grail Pack wrapper and jumping into tonight's pack.
//   That is STORY ONLY (Trevor chose "Story only"): the card comes from Card Shop stock and the Grail pool is untouched.
//
// How it runs (all times Central): at 9 PM (SITE_GRAIL_ESCAPE_HOUR) one card is added ON TOP of the pack's pool as a
// published pool version (note "Grail Escape"), so the pack's EV rises for the hour. The copy is locked in the pool with
// restockId "grail-escape:<day>": every automatic and staff path that takes cards out of a pool only moves copies with
// no restockId (hourly restock, Reshuffle, priority swaps, Fresh Shuffle, prize borrowing, Move, Stage remove), and the
// planners don't count it (poolStates / Fresh Shuffle / auto tiers skip it), so the pool is balanced as if it weren't
// there. Pack openings draw from every POOLED copy, so paid openings can pull it; the free Welcome Pack can't.
// - Pulled in a paid opening -> FOUND (who pulled it is shown site-wide, #drops and chat).
// - Still in the pool at the end of the hour -> removed back to the Card Shop as a published pool version
//   ("Grail Escape Ended") -> ESCAPED. A removal that loses the race to an opening counts as found.
// - Moved out some other way (staff) -> CANCELED (nothing shown).
// The chance per pack shown on the site is exact: 1 card in a 1-card pack of N pooled copies = 1 in N.
// Off unless SITE_GRAIL_ESCAPE=on (Trevor: "build it out but don't push it live yet").
// Client: public/site/js/cardbit-site-drop.js (+ css, prefix cbdr-), fed by GET /api/drop (grailEscapeView).
import { chaseAppeal } from "../core/chase-appeal";
import type { Prisma, PrismaClient, SiteCopy } from "@prisma/client";
import { onceAcrossCopies } from "../core/lease.server";
import {
  ESCAPE_LOCK, drawnPool, escapeMythicRoom, notEscapeLocked, PoolGuardRefused, waitingForVideo, conditionOk, ensureBaseline, eligible, kindOk, lockPack, packEnded, recordVersion, removedTo, retailOf,
} from "../core/restock.server";
import { cardImage } from "../core/card-image";
import { PACK_SLUGS } from "../share.server";
import { displayName } from "./social/usernames.server";
import { postGrailEscape } from "../community/drops-discord.server";
import { endAnnouncement, postAnnouncement } from "../play/chat-announce.server";
import { blendRules, blendSources, isBlend, minSourcePacks } from "../store/blend";

type Db = PrismaClient;
type Env = NodeJS.ProcessEnv;
const KEY = "cardbit-site:grail-escape:";
export const ESCAPE_NOTE = "Grail Escape";
export const ESCAPE_END_NOTE = "Grail Escape Ended";
/** Nightly rotation (everyday 1-card packs), starting point moves one pack per Central day. */
export const ESCAPE_ROTATION = ["gold", "crown"] as const;
/** Smallest Grail Escape card, and how far above the host pack's top chase it must be (Trevor, Dec 20 2026). */
export const ESCAPE_MIN_BITS = 15_000;
export const ESCAPE_TOP_BEAT = 1.25;
export const ESCAPE_MINUTES = 60;
/** How far one night's card may lift the pack's EV (percentage points), and the smallest card worth running (in pack prices). */
export const ESCAPE_EV_LIFT_PCT = 3;

/** The most a Grail Escape card can be worth in this pack: (S + V) / ((N + 1) * P) <= S / (N * P) + 3 points.
 *  S and N are what one opening really draws from (a shared-pool pack like Crown: its chases + every lending source). */
export async function escapeCap(db: Db, pack: PackRow) {
  return (await escapeRange(db, pack)).max;
}
/** Tonight's value range for this pack: at least 15,000 and 25% above its top chase, at most the +3% EV cap. */
export async function escapeRange(db: Db, pack: PackRow) {
  const pooled = await drawnPool(db, pack);
  const vals = await retailOf(db, pooled);
  const top = vals.reduce<number>((a, v) => Math.max(a, v ?? 0), 0);
  const min = Math.max(ESCAPE_MIN_BITS, Math.ceil(top * ESCAPE_TOP_BEAT));
  // The pool safety check's Mythic rules (count per packs left, share of the pack's value) cap it too, so the range and
  // the 5 PM email say what can really go in (Dec 20 2026: Gold's 5% Mythic share left ~53,000 of its ~56,000 EV room).
  const live = await db.siteCopy.findMany({ where: { packId: pack.id, status: "POOLED" } });
  const room = escapeMythicRoom(pack, live, await retailOf(db, live));
  const max = Math.min(liftCap(pack, pooled.length, vals.reduce<number>((a, v) => a + (v ?? 0), 0)), room);
  return { min, max, top, cards: pooled.length };
}
function liftCap(pack: PackRow, cards: number, S: number) {
  if (!cards) return 0;
  const per = pack.priceBits * Math.max(1, pack.cardsPerPack);
  const n = cards / Math.max(1, pack.cardsPerPack);
  const ev = S / (n * per);
  return Math.floor((ev + ESCAPE_EV_LIFT_PCT / 100) * (n + 1 / Math.max(1, pack.cardsPerPack)) * per - S);
}
/** A pack this low on packs is skipped for the night. */
const MIN_PACKS_LEFT = 100;
/** How long FOUND / ESCAPED stays in the public view, so people on the site see how it ended. */
const SHOW_ENDED_MS = 2 * 60 * 60_000;

export type EscapeStatus = "LIVE" | "FOUND" | "ESCAPED" | "CANCELED";
export type EscapeState = {
  id: string; // Central day, YYYY-MM-DD
  status: EscapeStatus;
  packId: string;
  copyId: string;
  startsAt: string;
  endsAt: string;
  addVersion: number | null;
  endedAt?: string;
  removeVersion?: number | null;
  foundBy?: string | null; // customer id
  openingId?: string | null;
  actor: string;
  card: { name: string; set: string; number: string; condition: string; language: string; image: string | null; valueBits: number; printingKey: string };
};

export { ESCAPE_LOCK, isEscapeLock, notEscapeLocked } from "../core/restock.server";

export const grailEscapeOn = (env: Env = process.env) => env.SITE_GRAIL_ESCAPE === "on";
const startHour = (env: Env = process.env) => {
  const h = Number(env.SITE_GRAIL_ESCAPE_HOUR ?? 21);
  return Number.isInteger(h) && h >= 0 && h <= 22 ? h : 21;
};

// ---------- Central time ----------
export const centralDay = (at = new Date()) => at.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
const centralHour = (at: Date) => Number(at.toLocaleString("en-US", { timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23" }));
/** The instant `hour`:00 Central on `day` (YYYY-MM-DD), daylight saving included. */
export function centralAt(day: string, hour: number) {
  const [y, m, d] = day.split("-").map(Number);
  let t = Date.UTC(y, m - 1, d, hour + 6); // CST guess
  for (let i = 0; i < 2; i++) {
    const at = new Date(t);
    const diff = (centralDay(at) === day ? 0 : centralDay(at) < day ? 24 : -24) + hour - centralHour(at);
    if (!diff) break;
    t += diff * 3_600_000;
  }
  return new Date(t);
}
const dayNumber = (day: string) => Math.floor(Date.parse(day + "T12:00:00Z") / 86_400_000);
const prevDay = (day: string) => new Date(Date.parse(day + "T12:00:00Z") - 86_400_000).toISOString().slice(0, 10);

// ---------- state ----------
async function readState(db: Pick<Db, "appValue">, day: string): Promise<EscapeState | null> {
  const row = await db.appValue.findUnique({ where: { key: KEY + day } });
  if (!row) return null;
  try { return JSON.parse(row.value) as EscapeState; } catch { return null; }
}
const writeState = (db: Pick<Db, "appValue">, s: EscapeState) =>
  db.appValue.upsert({ where: { key: KEY + s.id }, create: { key: KEY + s.id, value: JSON.stringify(s) }, update: { value: JSON.stringify(s) } });
/** Moves a LIVE night on to its ending, only if it is still LIVE (true = this call ended it). Two runners racing at
 *  the end (the end timer and the 30 s clock) can't both end it, and the ending is announced once. */
const settleState = async (db: Pick<Db, "appValue">, s: EscapeState) =>
  (await db.appValue.updateMany({ where: { key: KEY + s.id, value: { contains: '"status":"LIVE"' } }, data: { value: JSON.stringify(s) } })).count === 1;

/** Staff override for a night: { packId?, copyId?, skip? }. Stored per Central day; used when that night starts. */
export type EscapeOverride = { packId?: string | null; copyId?: string | null; skip?: boolean; by?: string; at?: string };
const overrideKey = (day: string) => KEY + "override:" + day;
export async function readOverride(db: Pick<Db, "appValue">, day: string): Promise<EscapeOverride | null> {
  const row = await db.appValue.findUnique({ where: { key: overrideKey(day) } });
  if (!row) return null;
  try { return JSON.parse(row.value) as EscapeOverride; } catch { return null; }
}

export class EscapeError extends Error {
  constructor(message: string, public status = 422) { super(message); }
}

// ---------- picking ----------
type PackRow = Awaited<ReturnType<Db["sitePack"]["findMany"]>>[number];

async function packOk(db: Db, pack: PackRow | null, now: Date) {
  if (!pack || !pack.active || pack.kind !== "pack" || pack.cardsPerPack !== 1 || packEnded(pack, now)) return false;
  return (await drawCount(db, pack.id)) >= MIN_PACKS_LEFT;
}

/** Cards one opening of this 1-card pack draws from. A shared-pool pack (Pixel, Trevor Dec 15 2026: Mega Rayquaza escape
 *  into Pixel) draws from its own chases + every source still lending (a source lends with >= the blend floor left). */
async function drawCount(db: Db, packId: string) {
  if (!isBlend(packId)) return db.siteCopy.count({ where: { packId, status: "POOLED" } });
  const ids = [packId, ...blendSources(packId)];
  const rows = await db.siteCopy.groupBy({ by: ["packId"], where: { packId: { in: ids }, status: "POOLED" }, _count: { _all: true } });
  const floor = minSourcePacks();
  return rows.reduce((a, r) => a + (r.packId === packId || r._count._all >= floor ? r._count._all : 0), 0);
}

/** Tonight's pack: the rotation's pack for this day, else the next one in the rotation that can run. */
export async function pickPack(db: Db, day: string, now: Date, want?: string | null) {
  const packs = new Map((await db.sitePack.findMany({ where: { id: { in: [...ESCAPE_ROTATION, ...(want ? [want] : [])] } } })).map((p) => [p.id, p]));
  if (want) {
    const p = packs.get(want) ?? null;
    if (!(await packOk(db, p, now))) throw new EscapeError("That pack can't run Grail Escape right now (inactive, ended, more than one card per pack, or under 100 packs left).");
    return p!;
  }
  return (await rotationPacks(db, day, now, packs))[0] ?? null;
}
/** Every rotation pack that can run tonight, tonight's own first (the next ones are tried when it has no card that fits). */
async function rotationPacks(db: Db, day: string, now: Date, known?: Map<string, PackRow>) {
  const packs = known ?? new Map((await db.sitePack.findMany({ where: { id: { in: [...ESCAPE_ROTATION] } } })).map((p) => [p.id, p]));
  const start = dayNumber(day) % ESCAPE_ROTATION.length;
  const out: PackRow[] = [];
  for (let i = 0; i < ESCAPE_ROTATION.length; i++) {
    const p = packs.get(ESCAPE_ROTATION[(start + i) % ESCAPE_ROTATION.length]) ?? null;
    if (await packOk(db, p, now)) out.push(p!);
  }
  return out;
}

/** Tonight's automatic pick: biggest fitting card (fresh printings first) in tonight's pack, else the next rotation pack. */
export async function planEscape(db: Db, day: string, now: Date) {
  const recent = await recentPrintings(db, day);
  const tried: { pack: PackRow; min: number; max: number; top: number }[] = [];
  for (const pack of await rotationPacks(db, day, now)) {
    const r = await escapeRange(db, pack);
    tried.push({ pack, min: r.min, max: r.max, top: r.top });
    if (r.max < r.min) continue;
    // Never a LEGEND half, BREAK or Energy card as the night's top chase (chaseAppeal, Dec 14 2026).
    const cands = (await escapeCandidates(db, pack, { min: r.min, max: r.max })).filter((x) => chaseAppeal(x.copy) > 0).sort((a, b) => b.value - a.value);
    const list = [...cands.filter((x) => !recent.has(x.copy.printingKey)), ...cands.filter((x) => recent.has(x.copy.printingKey))];
    if (list.length) return { pack, list, tried };
  }
  return { pack: null, list: [] as { copy: SiteCopy; value: number }[], tried };
}

const freeForSale = (): Prisma.SiteCopyWhereInput => ({ status: "FOR_SALE", ownerId: null, restockId: null, packId: null, orderId: null, demo: false, kind: "card" });
/** Where the card may come from (Dec 20 2026): a free Card Shop single, or a free Draft slab whose 360° video is ready. */
const escapeSource = (): Prisma.SiteCopyWhereInput => ({
  ownerId: null, restockId: null, packId: null, orderId: null, demo: false,
  OR: [{ status: "FOR_SALE", kind: "card" }, { status: "DRAFT", kind: "slab", videoReadyAt: { not: null } }],
});
const KINDS = ["card", "slab"];
// Trevor, Dec 14 2026: "Hide pikachu until the event". A named override card is held out of the Card Shop all day (an escape
// lock in restockId, so the shop, Buy, Want alerts and restocks skip it) and only the escape itself may take it.
export const holdLockOf = (day: string) => ESCAPE_LOCK + "hold:" + day;
const heldOrFree = (day: string): Prisma.SiteCopyWhereInput => ({ ...freeForSale(), kind: { in: KINDS }, status: { in: ["FOR_SALE", "DRAFT"] }, restockId: undefined, OR: [{ restockId: null }, { restockId: holdLockOf(day) }] });
/** A named override card may also wait in Drafts (pulled out of another pool for the night, Dec 15 2026). */
const freeShopOrDraft = (): Prisma.SiteCopyWhereInput => ({ ...freeForSale(), kind: { in: KINDS }, status: { in: ["FOR_SALE", "DRAFT"] } });
/** A Grail Escape card fits the pack: its rules (language, era, condition), a slab only with its 360° video ready, and a
 *  shared-pool pack with an English-only or Japanese-capped draw takes English only (so the draw can't leave it out). */
export function escapeFits(pack: PackRow, c: SiteCopy) {
  if (!eligible(pack, c) || !conditionOk(pack, c)) return false;
  if (c.kind === "slab" ? waitingForVideo(pack, c) || c.videoReadyAt == null : !kindOk(pack, c)) return false;
  if (isBlend(pack.id)) {
    const r = blendRules(pack.id);
    if ((r.englishOnly || r.maxJapanesePct != null) && c.language.toLowerCase() !== "english") return false;
  }
  return true;
}

/** Card Shop singles and ready Draft slabs that fit tonight's pack and value range, not a printing already in its draw. */
export async function escapeCandidates(db: Db, pack: PackRow, opts: { min?: number; max?: number } = {}) {
  const range = opts.min != null && opts.max != null ? null : await escapeRange(db, pack);
  const min = opts.min ?? range!.min, max = opts.max ?? range!.max;
  const [copies, pooled] = await Promise.all([
    db.siteCopy.findMany({ where: escapeSource(), orderBy: { createdAt: "asc" }, take: 5000 }),
    drawnPool(db, pack),
  ]);
  const inPool = new Set(pooled.map((c) => c.printingKey));
  const values = await retailOf(db, copies);
  const out: { copy: SiteCopy; value: number }[] = [];
  copies.forEach((c, i) => {
    const v = values[i] ?? 0;
    if (v < min || v > max || inPool.has(c.printingKey) || !cardImage(c)) return;
    if (!escapeFits(pack, c)) return;
    out.push({ copy: c, value: v });
  });
  return out;
}

async function recentPrintings(db: Pick<Db, "appValue">, day: string, nights = 14) {
  const keys: string[] = [];
  let d = day;
  for (let i = 0; i < nights; i++) { d = prevDay(d); keys.push(KEY + d); }
  const rows = await db.appValue.findMany({ where: { key: { in: keys } } });
  const out = new Set<string>();
  for (const r of rows) { try { out.add((JSON.parse(r.value) as EscapeState).card.printingKey); } catch { /* bad row */ } }
  return out;
}

// ---------- start / check / end ----------

/** Start tonight's Grail Escape (clock at the start hour, or staff "start now"). One per Central day. */
export async function startEscape(db: Db, opts: { now?: Date; actor?: string; packId?: string | null; copyId?: string | null; minutes?: number } = {}) {
  const now = opts.now ?? new Date();
  const day = centralDay(now);
  const actor = opts.actor ?? "system:grail-escape";
  if (await readState(db, day)) throw new EscapeError("Tonight's Grail Escape already ran.", 409);
  let pack = opts.packId || opts.copyId ? await pickPack(db, day, now, opts.packId) : null;
  let pick: { copy: SiteCopy; value: number } | undefined;
  let tryList: { copy: SiteCopy; value: number }[] = [];
  if (!pack && (opts.packId || opts.copyId)) throw new EscapeError("No rotation pack can run Grail Escape tonight.");
  if (pack && opts.copyId) {
    const c = await db.siteCopy.findFirst({ where: { id: opts.copyId, ...heldOrFree(day) } });
    if (!c) throw new EscapeError("That copy isn't a free Card Shop or Draft single or slab.");
    if (!escapeFits(pack, c)) throw new EscapeError(`That card doesn't fit the ${pack.title} rules (language, era or condition, or a slab without its 360° video).`);
    pick = { copy: c, value: (await retailOf(db, [c]))[0] ?? 0 };
  } else {
    // Trevor, Dec 12 2026: "make it more exciting"; Dec 20 2026: a real chase or nothing. The biggest fitting card (a fresh
    // printing first); when the pool safety check refuses one (Dec 17 2026: a 43,400 Togepi put 6.7% of Collector's value
    // in Mythics, limit 5%, and the night never started), the next one is tried.
    if (pack) {
      const r = await escapeRange(db, pack);
      const recent = await recentPrintings(db, day);
      const cands = (await escapeCandidates(db, pack, { min: r.min, max: r.max })).filter((x) => chaseAppeal(x.copy) > 0).sort((a, b) => b.value - a.value);
      tryList = [...cands.filter((x) => !recent.has(x.copy.printingKey)), ...cands.filter((x) => recent.has(x.copy.printingKey))];
    } else {
      const plan = await planEscape(db, day, now);
      if (!plan.pack) throw new EscapeError(plan.tried.length ? `No card fits Grail Escape tonight (${plan.tried.map((t) => `${t.pack.title} needs ${t.min.toLocaleString("en-US")}-${Math.max(0, t.max).toLocaleString("en-US")}`).join("; ")}).` : "No rotation pack can run Grail Escape tonight.");
      pack = plan.pack;
      tryList = plan.list;
    }
    pick = tryList[0];
  }
  if (!pick) throw new EscapeError(`No card fits the ${pack!.title} (worth at least 15,000 and 25% above its top chase, at most ${ESCAPE_EV_LIFT_PCT}% more EV).`);
  const host = pack!;
  for (let i = 0; ; i++) {
    try {
      return await placeEscape(db, { day, now, actor, pack: host, pick: pick!, minutes: opts.minutes });
    } catch (e) {
      const next = tryList[i + 1];
      if (!(e instanceof PoolGuardRefused) || !next) throw e;
      console.warn(`[grail-escape] ${host.id}: ${pick!.copy.name} (${pick!.value}) refused by the pool safety check, trying ${next.copy.name} (${next.value})`);
      pick = next;
    }
  }
}

async function placeEscape(db: Db, o: { day: string; now: Date; actor: string; pack: PackRow; pick: { copy: SiteCopy; value: number }; minutes?: number }) {
  const { day, now, actor, pack } = o;
  const pick = o.pick;
  const c = pick.copy;
  const endsAt = new Date(now.getTime() + (o.minutes ?? ESCAPE_MINUTES) * 60_000);
  const state = await db.$transaction(async (tx) => {
    await lockPack(tx, pack.id);
    // The day's row is the "once" guard: a second start (another copy, a double click) fails here.
    await tx.appValue.create({ data: { key: KEY + day, value: JSON.stringify({ id: day, status: "STARTING" }) } }).catch(() => {
      throw new EscapeError("Tonight's Grail Escape already ran.", 409);
    });
    const prev = await ensureBaseline(tx, pack.id, actor);
    const n = await tx.siteCopy.updateMany({ where: { id: c.id, ...heldOrFree(day) }, data: { status: "POOLED", packId: pack.id, restockId: ESCAPE_LOCK + day, autoRestock: false } });
    if (n.count !== 1) throw new EscapeError("That card was just bought or moved. Try again.", 409);
    const version = prev.version! + 1;
    await tx.siteCopyEvent.create({ data: { copyId: c.id, fromStatus: c.status, toStatus: "POOLED", actor, reason: `restock v${version}: Grail Escape added to ${pack.id} pool until ${endsAt.toISOString()}` } });
    const out = await recordVersion(tx, pack, version, [c], [], null, { actor, note: ESCAPE_NOTE, auto: actor.startsWith("system:") });
    const s: EscapeState = {
      id: day, status: "LIVE", packId: pack.id, copyId: c.id, startsAt: now.toISOString(), endsAt: endsAt.toISOString(), addVersion: out.version, actor,
      card: { name: c.name, set: c.setName, number: c.number, condition: c.condition, language: c.language, image: cardImage(c), valueBits: pick!.value, printingKey: c.printingKey },
    };
    await tx.appValue.update({ where: { key: KEY + day }, data: { value: JSON.stringify(s) } });
    return s;
  }, { timeout: 20_000 });
  return state;
}

/** The night that may still be running or just ended (today's, else last night's for an after-midnight end). */
async function currentState(db: Pick<Db, "appValue">, now: Date) {
  const day = centralDay(now);
  return (await readState(db, day)) ?? (await readState(db, prevDay(day)));
}

/** Moves a live Grail Escape on: found (pulled), escaped (timer ran out, card back to the Card Shop) or canceled. */
export async function checkEscape(db: Db, now = new Date()): Promise<EscapeState | null> {
  return (await stepEscape(db, now)).state;
}

/** checkEscape, plus whether this call is the one that ended the night (so only that runner announces it). */
async function stepEscape(db: Db, now: Date): Promise<{ state: EscapeState | null; ended: boolean }> {
  const s = await currentState(db, now);
  if (!s || s.status !== "LIVE") return { state: s, ended: false };
  const copy = await db.siteCopy.findUnique({ where: { id: s.copyId } });
  const stillIn = copy && copy.status === "POOLED" && copy.packId === s.packId && copy.restockId === ESCAPE_LOCK + s.id;
  if (stillIn) return Date.parse(s.endsAt) <= now.getTime() ? endEscape(db, s, now) : { state: s, ended: false };
  return settleGone(db, s, copy, now);
}

async function settleGone(db: Db, s: EscapeState, copy: SiteCopy | null, now: Date) {
  const opening = copy?.openingId ? await db.siteOpening.findUnique({ where: { id: copy.openingId }, select: { id: true, customerId: true, demo: true, packId: true } }) : null;
  const next: EscapeState = opening && !opening.demo && opening.packId === s.packId
    ? { ...s, status: "FOUND", foundBy: opening.customerId, openingId: opening.id, endedAt: now.toISOString() }
    : { ...s, status: "CANCELED", endedAt: now.toISOString() };
  if (await settleState(db, next)) return { state: next, ended: true };
  return { state: await readState(db, s.id), ended: false };
}

async function endEscape(db: Db, s: EscapeState, now: Date) {
  const pack = await db.sitePack.findUnique({ where: { id: s.packId } });
  if (!pack) return settleGone(db, s, null, now);
  const actor = "system:grail-escape";
  const removed = await db.$transaction(async (tx) => {
    await lockPack(tx, pack.id);
    const prev = await ensureBaseline(tx, pack.id, actor);
    const c = await tx.siteCopy.findUnique({ where: { id: s.copyId } });
    if (!c) return null;
    const to = removedTo(c);
    // Conditional: an opening that drew it a moment ago wins, and this does nothing.
    const n = await tx.siteCopy.updateMany({ where: { id: c.id, status: "POOLED", packId: pack.id, restockId: ESCAPE_LOCK + s.id }, data: { status: to, packId: null, restockId: null } });
    if (n.count !== 1) return null;
    const version = prev.version! + 1;
    await tx.siteCopyEvent.create({ data: { copyId: c.id, fromStatus: "POOLED", toStatus: to, actor, reason: `restock v${version}: Grail Escape ended, removed from ${pack.id} pool` } });
    const out = await recordVersion(tx, pack, version, [], [c.id], null, { actor, note: ESCAPE_END_NOTE, auto: true });
    // Same transaction as the removal, so a runner that loses the race never reads "card gone" while the night is LIVE.
    const next: EscapeState = { ...s, status: "ESCAPED", endedAt: now.toISOString(), removeVersion: out.version };
    await settleState(tx, next);
    return next;
  }, { timeout: 20_000 });
  if (!removed) return settleGone(db, s, await db.siteCopy.findUnique({ where: { id: s.copyId } }), now);
  return { state: removed, ended: true };
}

/** Staff: end the live Grail Escape now (card back to the Card Shop). */
export async function endEscapeNow(db: Db, now = new Date()) {
  const s = await currentState(db, now);
  if (!s || s.status !== "LIVE") throw new EscapeError("No Grail Escape is running.");
  return (await endEscape(db, { ...s, endsAt: now.toISOString() }, now)).state;
}

/** Copy ids of recent Grail Escape cards (so the Mythic alert doesn't announce a FOUND a second time). */
export async function recentEscapeCopyIds(db: Pick<Db, "appValue">, now = new Date()) {
  const day = centralDay(now);
  const rows = await db.appValue.findMany({ where: { key: { in: [KEY + day, KEY + prevDay(day)] } } });
  const out: string[] = [];
  for (const r of rows) { try { const s = JSON.parse(r.value) as EscapeState; if (s.copyId) out.push(s.copyId); } catch { /* bad row */ } }
  return out;
}

// ---------- public view (GET /api/drop) ----------
export type EscapeView = {
  id: string; state: "live" | "found" | "escaped";
  pack: { id: string; slug: string; title: string; art: string };
  card: { name: string; set: string; condition: string; language: string; image: string | null; valueBits: number };
  endsAt: string; endedAt: string | null; odds: { oneIn: number } | null; foundBy: string | null; next: string;
};

export async function grailEscapeView(db: Db, now = new Date(), env: Env = process.env): Promise<EscapeView | null> {
  if (!grailEscapeOn(env)) return null;
  const s = await currentState(db, now);
  if (!s || !s.packId || !s.card) return null;
  if (s.status === "CANCELED") return null;
  if (s.status !== "LIVE" && (!s.endedAt || now.getTime() - Date.parse(s.endedAt) > SHOW_ENDED_MS)) return null;
  const pack = await db.sitePack.findUnique({ where: { id: s.packId }, select: { id: true, title: true, cardsPerPack: true } });
  if (!pack) return null;
  const slug = Object.entries(PACK_SLUGS).find(([, id]) => id === pack.id)?.[0] ?? pack.id;
  let odds: EscapeView["odds"] = null;
  if (s.status === "LIVE") {
    const pool = await drawCount(db, pack.id);
    if (pool > 0) odds = { oneIn: Math.max(1, Math.round(pool / Math.max(1, pack.cardsPerPack))) };
  }
  return {
    id: s.id,
    state: s.status === "LIVE" ? "live" : s.status === "FOUND" ? "found" : "escaped",
    pack: { id: pack.id, slug, title: pack.title.replace(/ (Edition|Pack)$/, "") + " Pack", art: `/site/fast/pack-${slug}.webp` },
    card: { name: s.card.name, set: [s.card.set, s.card.number].filter(Boolean).join(" · "), condition: s.card.condition, language: s.card.language, image: s.card.image, valueBits: s.card.valueBits },
    endsAt: s.endsAt,
    endedAt: s.status === "LIVE" ? null : s.endedAt ?? null, // when it was found / got away (the client's banner expires from this)
    odds,
    foundBy: s.status === "FOUND" && s.foundBy ? await displayName(db, s.foundBy) : null,
    next: `tomorrow at ${((startHour(env) + 11) % 12) + 1} ${startHour(env) < 12 ? "AM" : "PM"} CT`,
  };
}

// ---------- staff (internal.site-admin) ----------
export async function escapeStaffView(db: Db, now = new Date(), env: Env = process.env) {
  const day = centralDay(now);
  const [tonight, last, override] = await Promise.all([readState(db, day), readState(db, prevDay(day)), readOverride(db, day)]);
  const plan = override?.packId ? null : await planEscape(db, day, now).catch(() => null);
  const pack = plan?.pack ?? (await pickPack(db, day, now, override?.packId ?? null).catch(() => null));
  const range = pack ? await escapeRange(db, pack) : null;
  const cands = pack && range ? await escapeCandidates(db, pack, { min: range.min, max: range.max }) : [];
  return {
    capBits: range?.max ?? 0,
    minBits: range?.min ?? null,
    topChaseBits: range?.top ?? null,
    tried: plan?.tried.map((t) => ({ packId: t.pack.id, minBits: t.min, capBits: t.max, topChaseBits: t.top })) ?? [],
    on: grailEscapeOn(env),
    startsAt: centralAt(day, startHour(env)).toISOString(),
    tonight, last, override,
    plannedPack: pack ? { id: pack.id, title: pack.title } : null,
    candidates: cands.sort((a, b) => b.value - a.value).slice(0, 60).map((x) => ({ id: x.copy.id, title: x.copy.title, condition: x.copy.condition, valueBits: x.value })),
  };
}

export async function setEscapeOverride(db: Db, actor: string, b: { day?: unknown; packId?: unknown; copyId?: unknown; skip?: unknown }, now = new Date()) {
  const day = typeof b.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.day) ? b.day : centralDay(now);
  const packId = typeof b.packId === "string" && b.packId ? b.packId : null;
  const copyId = typeof b.copyId === "string" && b.copyId ? b.copyId : null;
  // Staff may name any one-card pack (not the Grail Pack itself: the card "escapes" from it); startEscape checks it can run.
  if (packId === "grail") throw new EscapeError("Pick a pack other than the Grail Pack.");
  const o: EscapeOverride = { packId, copyId, skip: b.skip === true, by: actor, at: now.toISOString() };
  if (!packId && !copyId && !o.skip) { await db.appValue.deleteMany({ where: { key: overrideKey(day) } }); return { day, override: null }; }
  await db.appValue.upsert({ where: { key: overrideKey(day) }, create: { key: overrideKey(day), value: JSON.stringify(o) }, update: { value: JSON.stringify(o) } });
  return { day, override: o };
}

// ---------- clock ----------
/** Railway switch for one night, used when staff have no override saved: SITE_GRAIL_ESCAPE_OVERRIDE="YYYY-MM-DD packId [copyId]"
 *  (Trevor, Dec 13 2026: Collector + Vaporeon ex instead of the Bit rotation). Ignored on any other day. */
export function envOverride(env: Env, day: string): EscapeOverride | null {
  const [d, packId, copyId] = String(env.SITE_GRAIL_ESCAPE_OVERRIDE ?? "").trim().split(/\s+/);
  if (d !== day || !packId) return null;
  return { packId, copyId: copyId || null, by: "env" };
}

/** One tick: start tonight's at the start hour (unless staff skipped it), then move a live one on. */
export async function escapeTick(db: Db, now = new Date(), env: Env = process.env, fetcher: typeof fetch = fetch) {
  if (!grailEscapeOn(env)) return null;
  const day = centralDay(now);
  const startAt = centralAt(day, startHour(env));
  let started: EscapeState | null = null;
  await holdTick(db, day, now, startAt, env).catch((e) => console.error("[grail-escape] hold", (e as Error).message));
  if (now >= startAt && now.getTime() < startAt.getTime() + 30 * 60_000 && !(await readState(db, day))) {
    const o = (await readOverride(db, day)) ?? envOverride(env, day);
    if (!o?.skip) {
      try {
        started = await startEscape(db, { now, packId: o?.packId ?? null, copyId: o?.copyId ?? null, minutes: Math.max(10, ESCAPE_MINUTES - Math.floor((now.getTime() - startAt.getTime()) / 60_000)) });
      } catch (e) {
        // An override that no longer fits (card sold, pack ended) falls back to the automatic pick.
        if (e instanceof EscapeError && (o?.packId || o?.copyId)) started = await startEscape(db, { now }).catch(() => null);
        else if (!(e instanceof EscapeError)) throw e;
        else console.warn("[grail-escape] not started:", e.message);
      }
      if (started) console.log(`[grail-escape] ${day} live in ${started.packId}: ${started.card.name} (${started.copyId})`);
    }
  }
  await needCardAlert(db, day, now, startAt, env).catch((e) => console.error("[grail-escape] alert", (e as Error).message));
  const { state: after, ended } = await stepEscape(db, now);
  if (ended && after) console.log(`[grail-escape] ${after.id} ${after.status.toLowerCase()} at ${now.toISOString()} (ends ${after.endsAt})`);
  if (after && (started || ended)) await announce(db, after, env, fetcher, now);
  return after;
}

/** Hours before the start when staff hear that no card fits tonight (Trevor, Dec 20 2026: 5 PM CT for a 9 PM start). */
const ALERT_HOURS_BEFORE = 4;
/** Once a day at 5 PM CT: when no card fits tonight's Grail Escape (and staff haven't named one or skipped it), email staff. */
export async function needCardAlert(db: Db, day: string, now: Date, startAt: Date, env: Env = process.env, mailer?: import("../email/mailer.server").Mailer) {
  const alertAt = new Date(startAt.getTime() - ALERT_HOURS_BEFORE * 3_600_000);
  if (now < alertAt || now >= startAt) return null;
  const key = KEY + "alert:" + day;
  if (await db.appValue.findUnique({ where: { key } })) return null;
  await db.appValue.create({ data: { key, value: now.toISOString() } }).catch(() => null);
  if (await readState(db, day)) return null;
  const o = (await readOverride(db, day)) ?? envOverride(env, day);
  if (o) return null;
  const plan = await planEscape(db, day, now);
  if (plan.pack) return null;
  const { alertTo } = await import("../core/money-watch.server");
  const { sendEmail } = await import("../email/outbox.server");
  const { mailerFromEnv } = await import("../email/mailer.server");
  const startsAt = startAt.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" }) + " CT";
  const data = { day, startsAt, packs: plan.tried.map((t) => ({ title: t.pack.title, minBits: t.min, capBits: t.max, topChaseBits: t.top })) };
  const deps = { db, mailer: mailer ?? mailerFromEnv(env), env };
  for (const to of alertTo(env)) await sendEmail(deps, "grail_escape_alert", to, data, `${day}:${to}`).catch((e) => console.error("[grail-escape] alert email failed", (e as Error).message));
  console.warn(`[grail-escape] ${day}: no card fits tonight, staff alerted (${data.packs.map((p) => `${p.title} ${p.minBits}-${p.capBits}`).join("; ")})`);
  return data;
}

/** Keep tonight's named override card out of the Card Shop until the escape takes it; put any other held card back. */
export async function holdTick(db: Db, day: string, now: Date, startAt: Date, env: Env = process.env) {
  const hold = holdLockOf(day);
  const o = (await readOverride(db, day)) ?? envOverride(env, day);
  const waiting = !!o?.copyId && !o.skip && now.getTime() < startAt.getTime() + 30 * 60_000 && !(await readState(db, day));
  if (waiting) {
    const n = await db.siteCopy.updateMany({ where: { id: o!.copyId!, ...freeShopOrDraft() }, data: { restockId: hold } });
    if (n.count) console.log(`[grail-escape] ${day} holding ${o!.copyId} out of the Card Shop until the escape`);
  }
  // Anything still held that isn't tonight's waiting card (an old day, a changed override, a start that fell back) goes back on sale.
  const keep = waiting ? { NOT: { id: o!.copyId!, restockId: hold } } : {};
  const back = await db.siteCopy.updateMany({ where: { restockId: { startsWith: ESCAPE_LOCK + "hold:" }, status: { in: ["FOR_SALE", "DRAFT"] }, packId: null, ...keep }, data: { restockId: null } });
  if (back.count) console.log(`[grail-escape] released ${back.count} held card(s) back to the Card Shop`);
}

async function announce(db: Db, s: EscapeState, env: Env, fetcher: typeof fetch, now: Date) {
  const view = await grailEscapeView(db, now, env).catch(() => null);
  if (!view) return;
  await postGrailEscape(db, view, fetcher, env, now).catch((e) => console.error("[grail-escape] discord", (e as Error).message));
  // Chat: one pinned line in the main room (start and catch), only when staff have nothing pinned there right now.
  if (env.SITE_GRAIL_ESCAPE_CHAT === "off") return;
  const pinned = await db.siteChatAnnouncement.findFirst({ where: { endedAt: null, startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }], rooms: { has: "main" } } });
  if (view.state === "escaped") {
    // Take tonight's "hiding in the ... pack" pin down once the card is gone.
    if (pinned?.createdBy === "system:grail-escape") await endAnnouncement(db, pinned.id, "system:grail-escape", now).catch(() => undefined);
    return;
  }
  if (pinned && !pinned.createdBy?.startsWith("system:grail-escape")) return;
  const body = view.state === "found"
    ? `🏆 ${view.foundBy ?? "A collector"} caught tonight's Grail Escape: ${view.card.name}!`
    : `🚨 Grail Escape! ${view.card.name} broke loose and is hiding in the ${view.pack.title} for one hour.`;
  await postAnnouncement(db, { body, rooms: "main", hours: 1, linkLabel: view.state === "found" ? "" : `Open ${view.pack.title}`.slice(0, 24), link: view.state === "found" ? "" : `/packs/${view.pack.slug}` }, "system:grail-escape", now)
    .catch((e) => console.error("[grail-escape] chat", (e as Error).message));
}

let timer: ReturnType<typeof setInterval> | null = null;
let running = false;
export function startGrailEscapeClock(db: Db) {
  if (timer || process.env.CARDBIT_SITE !== "on" || process.env.NODE_ENV !== "production" || !grailEscapeOn()) return;
  const tick = () => {
    if (running) return;
    running = true;
    void onceAcrossCopies(db, "grail-escape", 30_000, () => escapeTick(db))
      .then((s) => { if (s) aimEnd(s); })
      .catch((e) => console.error("[grail-escape] tick failed", (e as Error).message))
      .finally(() => (running = false));
  };
  // The 30 s clock alone ended the card up to 30 s late (Dec 12 2026: Trevor saw it "stay" in the pack at 0:00). The
  // runner that sees the last half minute also sets a timer for the exact end; the ending is still written only once.
  let endTimer: ReturnType<typeof setTimeout> | null = null;
  const aimEnd = (s: EscapeState) => {
    const ms = Date.parse(s.endsAt) - Date.now();
    if (s.status !== "LIVE" || endTimer || ms > 35_000 || ms < -5_000) return;
    endTimer = setTimeout(() => {
      endTimer = null;
      void escapeTick(db).catch((e) => console.error("[grail-escape] end failed", (e as Error).message));
    }, Math.max(0, ms) + 250);
    endTimer.unref?.();
  };
  setTimeout(tick, 45_000).unref?.();
  timer = setInterval(tick, 30_000);
  timer.unref?.();
}
