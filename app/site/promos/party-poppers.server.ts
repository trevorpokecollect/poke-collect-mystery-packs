// New Year's Eve Party Poppers (Trevor, Dec 29 2026: "thursday is new years eve, so let's do something better for the
// event. I like the party popper the most, but I think we should do something more extravagent"; picked "Full New Year's
// Eve party"; picked the six big prizes himself; "For midnight it needs to be accounts who have paid, not free accounts").
//
// One setting, SITE_NYE (JSON; unset or broken = off):
//   { "id": "nye-2026", "startsAt": "2026-12-31T22:00:00Z", "endsAt": "2027-01-01T06:00:00Z",
//     "big": { "bitsPer": 200000, "prizes": [{ "at": "2027-01-01T00:00:00Z", "copyId": "...", "name": "Mew ex 151 Gold, PSA 10" }, ...] },
//     "sealed": { "bitsPer": 100000, "copyIds": ["...", ...] } }
//
// - Every PAID pack opening in the window (Buy, multi-buy; not gifts, Free Packs, Welcome Packs or demos) gets exactly one
//   popper, rolled on the server inside the opening's transaction and stored once per opening
//   (AppValue "nye:<id>:o:<opening>"), so a retry, refresh or replay shows the same one and never rolls again.
// - A popper holds ONE thing. In order: a big prize that is in (chance = price / big.bitsPer), a sealed booster pack
//   (price / sealed.bitsPer), a Free Pack (price / FREE_BITS_PER), else Bonus Sparks or Bonus Cardbits (TABLE).
// - Big prizes go in one an hour. The oldest one still in is found first; one that isn't found stays in with the next.
//   The win is a conditional move of that one copy under the event's row lock, so it can never go out twice.
// - Prizes are locked from 6 hours before the window until it ends (status DRAFT with restockId "nye:<id>:big" or
//   "nye:<id>:sealed"), so no restock, pool, Auto-Fill, sale or Daily Giveaway takes them. A big prize set
//   aside in the giveaway desk's Up Next list is taken off that list when it is locked. What is left goes back to Drafts.
// - Midnight: every account that has bought Cardbits (or a paid Pack Pass month) at any time AND opened a paid pack in the
//   window gets one Free Pack. Granted when their page asks at midnight, or by the clock for everyone else; once per account.
// - Bonus Cardbits, Sparks and Free Packs are paid by payBonus (stocking.server.ts): same keys, same staff reversal.
// - Staff and test accounts never take a real big prize or sealed pack; their popper is marked preview.
import { randomInt } from "node:crypto";
import type { Prisma, PrismaClient, SiteCopy } from "@prisma/client";
import { SITE_REWARDS_SHOP, featureOn } from "../../lib/cardbit-flags.server";
import { onceAcrossCopies } from "../core/lease.server";
import { memo } from "../core/memo.server";
import { addNotice } from "../engage/notices.server";
import { displayNames } from "../engage/social/usernames.server";
import { promoIneligibleEmail } from "../shipping/staff.server";
import { prizePicture } from "./giveaway-prizes.server";
import { hasFirstPurchase } from "./promos.server";
import { amountFor, payBonus } from "./stocking.server";

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;
type Env = NodeJS.ProcessEnv;

export type PartyConfig = {
  id: string; startsAt: string; endsAt: string;
  /** Optional: staff accounts see the bar and get preview poppers from this time. */
  staffFrom: string | null;
  big: { bitsPer: number; prizes: { at: string; copyId: string; name?: string }[] };
  sealed: { bitsPer: number; copyIds: string[] };
};
export type PopperKind = "sparks" | "bits" | "bits_big" | "free_pack" | "sealed" | "big";
export type Popper = { kind: PopperKind; amount: number; title?: string; image?: string | null; preview?: true };
type Stored = Popper & { at: string; copyId?: string };

/** One Free Pack per this many Cardbits of packs (a 1,000 pack: 1 in 50). Average value of the pack inside: FREE_VALUE. */
export const FREE_BITS_PER = 50_000;
export const FREE_VALUE = 500;
/** When nothing bigger is inside, out of 100: Bonus Sparks, Bonus Cardbits (5% of the price), Big Bonus (20%). */
export const TABLE: readonly [PopperKind, number][] = [["sparks", 60], ["bits", 33], ["bits_big", 7]];
const LOCK_BEFORE_MS = 6 * 3600_000;
const STAFF_BEFORE_MS = 12 * 3600_000;
/** How long after midnight the clock keeps handing out the midnight Free Pack (pages ask for theirs right away). */
const MIDNIGHT_SWEEP_MS = 3 * 3600_000;
const FREE_DAYS = 7;

const posInt = (v: unknown, min: number, max: number) => (Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : null);
const idOk = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9]{6,60}$/i.test(v);

/** Parse SITE_NYE. Null when unset or broken (logged), so a bad setting turns the event off, never on wrong. */
export function partyConfig(env: Env = process.env): PartyConfig | null {
  const raw = env.SITE_NYE?.trim();
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Record<string, any>;
    const id = typeof v.id === "string" && /^[a-z0-9-]{3,40}$/.test(v.id) ? v.id : null;
    const s = Date.parse(v.startsAt), e = Date.parse(v.endsAt);
    if (!id || !(s < e)) throw new Error("id/startsAt/endsAt");
    const bigPer = posInt(v.big?.bitsPer, 1000, 100_000_000), sealedPer = posInt(v.sealed?.bitsPer, 1000, 100_000_000);
    if (!bigPer || !sealedPer || !Array.isArray(v.big.prizes) || !Array.isArray(v.sealed.copyIds)) throw new Error("big/sealed");
    const prizes = (v.big.prizes as { at?: string; copyId?: unknown; name?: unknown }[]).map((p) => {
      const at = Date.parse(String(p.at));
      if (!idOk(p.copyId) || !(at >= s && at < e)) throw new Error("big prize");
      return { at: new Date(at).toISOString(), copyId: p.copyId, ...(typeof p.name === "string" && p.name.trim() ? { name: p.name.trim().slice(0, 80) } : {}) };
    }).sort((a, b) => a.at.localeCompare(b.at));
    const copyIds = [...new Set((v.sealed.copyIds as unknown[]).filter(idOk))];
    if (new Set([...prizes.map((p) => p.copyId), ...copyIds]).size !== prizes.length + copyIds.length) throw new Error("a copy is listed twice");
    const sf = v.staffFrom == null ? NaN : Date.parse(v.staffFrom);
    return { id, startsAt: new Date(s).toISOString(), endsAt: new Date(e).toISOString(), staffFrom: Number.isFinite(sf) && sf < s ? new Date(sf).toISOString() : null, big: { bitsPer: bigPer, prizes }, sealed: { bitsPer: sealedPer, copyIds } };
  } catch (err) {
    console.error("[nye] SITE_NYE ignored:", (err as Error).message);
    return null;
  }
}

const bigLock = (c: PartyConfig) => `nye:${c.id}:big`;
const sealedLock = (c: PartyConfig) => `nye:${c.id}:sealed`;
const stateKey = (c: PartyConfig) => `nye:${c.id}:state`;
const rollKey = (c: PartyConfig, openingId: string) => `nye:${c.id}:o:${openingId}`;
const midnightKey = (c: PartyConfig, customerId: string) => `nye:${c.id}:mid:${customerId}`;

/** Chance for one pack: 1 in N. */
export const oneIn = (bitsPer: number, priceBits: number) => Math.max(1, Math.round(bitsPer / priceBits));

type Found = { copyId: string; customerId: string; openingId: string; at: string };
type State = { locked: string[]; sealed: number; dropped: number; found: Found[]; released?: true };
const EMPTY: State = { locked: [], sealed: 0, dropped: 0, found: [] };
const parseState = (v?: string | null): State | null => { try { return v ? { ...EMPTY, ...(JSON.parse(v) as State) } : null; } catch { return null; } };
const readState = async (db: Db, c: PartyConfig) => parseState((await db.appValue.findUnique({ where: { key: stateKey(c) } }))?.value);
async function lockState(tx: Tx, c: PartyConfig) {
  const rows = await tx.$queryRaw<{ value: string }[]>`SELECT value FROM "AppValue" WHERE key = ${stateKey(c)} FOR UPDATE`;
  return parseState(rows[0]?.value);
}
const writeState = (tx: Tx, c: PartyConfig, s: State) => tx.appValue.update({ where: { key: stateKey(c) }, data: { value: JSON.stringify(s) } });

/**
 * Lock the prizes (idempotent; the clock runs it from 6 hours before the window until the end, so a prize that reaches
 * Drafts late still counts). Big prizes may sit in Drafts or be set aside as a giveaway prize; either way they end up
 * in Drafts with the event's lock (which every restock, pool and sale skips) and off the giveaway desk's list.
 */
export async function lockParty(db: PrismaClient, c: PartyConfig) {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`INSERT INTO "AppValue" (key, value, "updatedAt") VALUES (${stateKey(c)}, ${JSON.stringify(EMPTY)}, now()) ON CONFLICT (key) DO NOTHING`;
    const s = (await lockState(tx, c))!;
    if (s.released) return s;
    const want = c.big.prizes.map((p) => p.copyId);
    // Off the list since the last run: back to Drafts.
    await tx.siteCopy.updateMany({ where: { id: { notIn: want }, restockId: bigLock(c), status: "DRAFT", ownerId: null }, data: { restockId: null } });
    await tx.siteCopy.updateMany({ where: { id: { notIn: c.sealed.copyIds }, restockId: sealedLock(c), status: "DRAFT", ownerId: null }, data: { restockId: null } });
    const free = { ownerId: null, packId: null, orderId: null, restockId: null, demo: false };
    for (const id of want) {
      const n = await tx.siteCopy.updateMany({ where: { id, status: { in: ["DRAFT", "PRIZE"] }, ...free }, data: { status: "DRAFT", restockId: bigLock(c), autoRestock: false } });
      if (!n.count) continue;
      // It was only waiting on the giveaway desk's list. One already used by a drawing stays that drawing's.
      const row = await tx.siteGiveawayPrize.findFirst({ where: { copyId: id, removedAt: null } });
      if (row?.usedDay) { await tx.siteCopy.update({ where: { id }, data: { restockId: null, status: "PRIZE" } }); continue; }
      if (row) await tx.siteGiveawayPrize.update({ where: { id: row.id }, data: { removedAt: new Date(), copyId: null, pinnedDay: null } });
      await tx.siteCopyEvent.create({ data: { copyId: id, fromStatus: row ? "PRIZE" : "DRAFT", toStatus: "DRAFT", actor: "system:nye", reason: `held for ${c.id}` } });
    }
    await tx.siteCopy.updateMany({ where: { id: { in: c.sealed.copyIds }, kind: "sealed", status: "DRAFT", ...free }, data: { restockId: sealedLock(c), autoRestock: false } });
    const locked = (await tx.siteCopy.findMany({ where: { id: { in: want }, restockId: bigLock(c), status: "DRAFT", ownerId: null }, select: { id: true } })).map((x) => x.id);
    const sealed = await tx.siteCopy.count({ where: { restockId: sealedLock(c), status: "DRAFT", ownerId: null } });
    const next: State = { ...s, locked: [...new Set([...locked, ...s.found.map((f) => f.copyId)])].sort(), sealed: sealed + s.dropped };
    if (JSON.stringify(next) !== JSON.stringify(s)) {
      await writeState(tx, c, next);
      const line = `[nye] ${c.id} holds ${next.locked.length}/${want.length} big prizes, ${sealed}/${c.sealed.copyIds.length} sealed packs`;
      if (next.locked.length < want.length) console.error(line); else console.log(line);
    }
    return next;
  }, { timeout: 30_000 });
}

/** The big prizes in play at `now`: held, their hour has come, not found. Oldest first. */
const inNow = (c: PartyConfig, s: State, now: number) => c.big.prizes.filter((p) => Date.parse(p.at) <= now && s.locked.includes(p.copyId) && !s.found.some((f) => f.copyId === p.copyId));

const wins = (bitsPer: number, priceBits: number, r = randomInt(0, bitsPer)) => r < priceBits;
function pickTable(r = randomInt(0, 100)): PopperKind {
  let acc = 0;
  for (const [k, w] of TABLE) if (r < (acc += w)) return k;
  return "sparks";
}

export type Rand = { big?: number; sealed?: number; free?: number; table?: number };
/**
 * Roll and pay this paid opening's popper. Call inside the opening's transaction (customer lock held). Null outside the
 * window. `now` = staff preview time for staff accounts.
 */
export async function popperForOpening(tx: Tx, customerId: string, openingId: string, pack: { priceBits: number }, now = new Date(), env: Env = process.env, rand?: Rand): Promise<Popper | null> {
  const c = partyConfig(env);
  if (!c || !Number.isSafeInteger(pack.priceBits) || pack.priceBits <= 0) return null;
  const t = now.getTime(), live = t >= Date.parse(c.startsAt) && t < Date.parse(c.endsAt);
  const early = !live && t < Date.parse(c.startsAt) && !!c.staffFrom && t >= Date.parse(c.staffFrom);
  if (!live && !early) return null;
  const who = await tx.siteCustomer.findUnique({ where: { id: customerId }, select: { email: true } });
  const staff = promoIneligibleEmail(who?.email ?? null, env);
  if (early && !staff) return null;
  const key = rollKey(c, openingId);
  const done = await tx.appValue.findUnique({ where: { key } });
  if (done) { try { return shown(JSON.parse(done.value) as Stored); } catch { return null; } }
  const price = pack.priceBits, at = now.toISOString();
  let out: Stored | null = null;
  if (wins(c.big.bitsPer, price, rand?.big)) out = await takeBig(tx, c, customerId, openingId, now, staff);
  if (!out && c.sealed.copyIds.length && wins(c.sealed.bitsPer, price, rand?.sealed)) out = await takeSealed(tx, c, customerId, openingId, at, staff);
  if (!out) {
    let kind: PopperKind = wins(FREE_BITS_PER, price, rand?.free) ? "free_pack" : pickTable(rand?.table);
    if (kind === "sparks" && !featureOn("CARDBIT_SPARKS", SITE_REWARDS_SHOP, null, process.env)) kind = "bits";
    const k = kind as "sparks" | "bits" | "bits_big" | "free_pack";
    const amount = await payBonus(tx, customerId, openingId, { id: c.id, title: "Party Popper", capBits: FREE_VALUE }, k, amountFor(k, price), now, "popper");
    out = { kind, amount, at };
  }
  await tx.appValue.create({ data: { key, value: JSON.stringify(out) } });
  return shown(out);
}

const shown = ({ kind, amount, title, image, preview }: Stored): Popper => ({ kind, amount, ...(title ? { title, image: image ?? null } : {}), ...(preview ? { preview } : {}) });
/** What customers see: the setting's short name, else the title. A slab's grade is part of it ("PSA 10"). */
const named = (c: SiteCopy, short?: string) => short ?? (c.kind === "slab" && c.condition && !c.title.includes(c.condition) ? `${c.title}, ${c.condition}` : c.title);
const SAMPLE = { at: "", amount: 1, preview: true as const };

async function giveCopy(tx: Tx, copy: SiteCopy, lock: string, customerId: string, openingId: string, what: string) {
  const n = await tx.siteCopy.updateMany({ where: { id: copy.id, restockId: lock, status: copy.status, ownerId: null }, data: { status: "VAULTED", ownerId: customerId, restockId: null, orderId: openingId, autoRestock: false } });
  if (n.count !== 1) return false;
  await tx.siteCopyEvent.create({ data: { copyId: copy.id, fromStatus: copy.status, toStatus: "VAULTED", actor: `customer:${customerId}`, reason: `Party Popper ${what}, opening ${openingId}` } });
  return true;
}

async function takeBig(tx: Tx, c: PartyConfig, customerId: string, openingId: string, now: Date, staff: boolean): Promise<Stored | null> {
  if (staff) { // a preview of the prize that is in, or of the first one before the event
    const s = (await readState(tx, c)) ?? EMPTY, p = inNow(c, s, now.getTime())[0] ?? c.big.prizes[0];
    const copy = p && (await tx.siteCopy.findUnique({ where: { id: p.copyId } }));
    return copy ? { ...SAMPLE, at: now.toISOString(), kind: "big", title: named(copy, p.name), image: prizePicture(copy) } : null;
  }
  const s = await lockState(tx, c);
  if (!s) return null;
  for (const p of inNow(c, s, now.getTime())) {
    const copy = await tx.siteCopy.findUnique({ where: { id: p.copyId } });
    if (!copy || !(await giveCopy(tx, copy, bigLock(c), customerId, openingId, "big prize"))) continue;
    await writeState(tx, c, { ...s, found: [...s.found, { copyId: copy.id, customerId, openingId, at: now.toISOString() }] });
    return { kind: "big", amount: 1, title: named(copy, p.name), image: prizePicture(copy), at: now.toISOString(), copyId: copy.id };
  }
  return null;
}

async function takeSealed(tx: Tx, c: PartyConfig, customerId: string, openingId: string, at: string, staff: boolean): Promise<Stored | null> {
  if (staff) return { ...SAMPLE, at, kind: "sealed", title: "Sealed Booster Pack", image: null };
  const s = await lockState(tx, c);
  if (!s) return null;
  // Any of them at random, so one kind doesn't run out first.
  const free = await tx.siteCopy.findMany({ where: { restockId: sealedLock(c), status: "DRAFT", ownerId: null }, select: { id: true } });
  const copy = free.length ? await tx.siteCopy.findUnique({ where: { id: free[randomInt(0, free.length)].id } }) : null;
  if (!copy || !(await giveCopy(tx, copy, sealedLock(c), customerId, openingId, "sealed pack"))) return null;
  await writeState(tx, c, { ...s, dropped: s.dropped + 1 });
  return { kind: "sealed", amount: 1, title: named(copy), image: prizePicture(copy), at, copyId: copy.id };
}

/** The poppers of these openings (read-only, for results and replays). */
export async function poppersFor(db: Db, openingIds: string[], env: Env = process.env) {
  const out = new Map<string, Popper>(), c = partyConfig(env);
  if (!c || !openingIds.length) return out;
  for (const r of await db.appValue.findMany({ where: { key: { in: openingIds.map((id) => rollKey(c, id)) } } })) {
    try { out.set(r.key.slice(r.key.lastIndexOf(":") + 1), shown(JSON.parse(r.value) as Stored)); } catch { /* skip */ }
  }
  return out;
}

/**
 * Staff pack reversal: take a big prize or sealed pack back if it is still in the member's vault (Bonus Cardbits, Sparks
 * and Free Packs are taken back by reverseStockingForOpening). A big prize goes back in while the event runs.
 */
export async function reversePopperForOpening(tx: Tx, openingId: string, customerId: string, reason: string, now = new Date(), env: Env = process.env) {
  const c = partyConfig(env);
  if (!c) return;
  const row = await tx.appValue.findUnique({ where: { key: rollKey(c, openingId) } });
  let r: Stored | null = null;
  try { r = row ? (JSON.parse(row.value) as Stored) : null; } catch { return; }
  if (!r?.copyId) return;
  const s = await lockState(tx, c), back = r.kind === "big" && !!s && !s.released && now.getTime() < Date.parse(c.endsAt);
  const n = await tx.siteCopy.updateMany({ where: { id: r.copyId, ownerId: customerId, status: "VAULTED" }, data: { ownerId: null, orderId: null, status: "DRAFT", restockId: back ? bigLock(c) : null } });
  if (!n.count) return;
  await tx.siteCopyEvent.create({ data: { copyId: r.copyId, fromStatus: "VAULTED", toStatus: "DRAFT", actor: "staff", reason: `Party Popper prize reversed: ${reason}`.slice(0, 300) } });
  if (back) await writeState(tx, c, { ...s!, found: s!.found.filter((f) => f.copyId !== r!.copyId) });
}

// ---------- The bar, the "found" news and midnight ----------

export type PartyPrize = { at: string; title: string; image: string | null; state: "next" | "in" | "found"; by?: string; foundAt?: string };
/** The odds as the bar states them. Chances grow with the price, so they are given for a 1,000 Cardbit pack. */
const oddsLines = (c: PartyConfig, sealed: boolean, big: boolean) => [
  ...(big ? [{ name: "Big Prize", text: `1 in ${oneIn(c.big.bitsPer, 1000)} for a 1,000 Cardbit pack while one is in` }] : []),
  ...(sealed ? [{ name: "Sealed Booster Pack", text: `1 in ${oneIn(c.sealed.bitsPer, 1000)} for a 1,000 Cardbit pack, while they last` }] : []),
  { name: "Free Pack", text: `1 in ${oneIn(FREE_BITS_PER, 1000)} for a 1,000 Cardbit pack` },
  { name: "All Others", text: "Bonus Sparks 60%, Bonus Cardbits 33%, Big Bonus Cardbits 7%" },
  { name: "Bigger Packs", text: "chances grow with the price, so a 6,000 Cardbit pack has 6 times the chance" },
];
/** Everything a page shows about tonight, the same for everyone. Prizes still to come are named, so people can plan. */
async function publicView(db: Db, c: PartyConfig, now: Date) {
  const s = (await readState(db, c)) ?? EMPTY, t = now.getTime();
  const copies = new Map((await db.siteCopy.findMany({ where: { id: { in: c.big.prizes.map((p) => p.copyId) } } })).map((x) => [x.id, x]));
  const names = await displayNames(db, s.found.map((f) => f.customerId));
  const prizes: PartyPrize[] = [];
  for (const p of c.big.prizes) {
    const copy = copies.get(p.copyId), f = s.found.find((x) => x.copyId === p.copyId);
    // A prize that isn't held (sold, damaged) is never shown once the lock has run.
    if (!copy || (s.locked.length && !s.locked.includes(p.copyId))) continue;
    prizes.push({ at: p.at, title: named(copy, p.name), image: prizePicture(copy), state: f ? "found" : Date.parse(p.at) <= t ? "in" : "next", ...(f ? { by: names.get(f.customerId) ?? "A Collector", foundAt: f.at } : {}) });
  }
  return { id: c.id, startsAt: c.startsAt, endsAt: c.endsAt, prizes, odds: oddsLines(c, s.locked.length || s.sealed ? s.sealed > s.dropped : c.sealed.copyIds.length > 0, prizes.some((p) => p.state !== "found")) };
}
export type PartyView = Awaited<ReturnType<typeof publicView>> & { live: boolean; preview?: true };

/** For the bar above the packs. Null when off or over. Staff see it from staffFrom, or 12 hours before. */
export async function partyView(db: Db, now = new Date(), staff = false, env: Env = process.env): Promise<PartyView | null> {
  const c = partyConfig(env);
  if (!c) return null;
  const t = now.getTime(), start = Date.parse(c.startsAt), live = t >= start && t < Date.parse(c.endsAt);
  const early = staff && t < start && t >= Math.min(start - STAFF_BEFORE_MS, c.staffFrom ? Date.parse(c.staffFrom) : Infinity);
  if (!live && !early) return null;
  return { ...(await publicView(db, c, now)), live, ...(early ? { preview: true as const } : {}) };
}

/** GET /api/party: what every open page polls tonight (cached 5 s per process). */
export async function partyNews(db: PrismaClient, now = new Date(), env: Env = process.env) {
  const c = partyConfig(env);
  if (!c || now.getTime() < Date.parse(c.startsAt) || now.getTime() > Date.parse(c.endsAt) + 3600_000) return null;
  return memo(`nye:${c.id}`, { ttlMs: 5_000, maxStaleMs: 20_000 }, () => publicView(db, c, new Date()));
}

/** Whether pages load the party script: from 12 hours before (or the staff time) until the results stop mattering. */
export function partyPage(now = Date.now(), env: Env = process.env) {
  const c = partyConfig(env);
  if (!c) return null;
  const from = Math.min(Date.parse(c.startsAt) - STAFF_BEFORE_MS, c.staffFrom ? Date.parse(c.staffFrom) : Infinity);
  return now >= from && now < Date.parse(c.endsAt) + 14 * 86_400_000 ? { startsAt: c.startsAt, endsAt: c.endsAt, now: new Date(now).toISOString() } : null;
}

export type Midnight = "given" | "not_paid" | "no_pack" | "closed";
/**
 * The midnight Free Pack for one account. Needs a real purchase at any time and a paid pack opened in the window. Once per
 * account (row lock on the customer + a stored marker). It hangs on that account's last paid pack of the night.
 */
export async function giveMidnight(db: PrismaClient, customerId: string, now = new Date(), env: Env = process.env): Promise<Midnight> {
  const c = partyConfig(env);
  if (!c || now.getTime() < Date.parse(c.endsAt) || now.getTime() > Date.parse(c.endsAt) + FREE_DAYS * 86_400_000) return "closed";
  const key = midnightKey(c, customerId);
  if (await db.appValue.findUnique({ where: { key } })) return "given";
  const res = await db.$transaction(async (tx): Promise<Midnight> => {
    const [who] = await tx.$queryRaw<{ frozenAt: Date | null; closedAt: Date | null }[]>`SELECT "frozenAt", "closedAt" FROM "SiteCustomer" WHERE id = ${customerId} FOR UPDATE`;
    if (!who || who.frozenAt || who.closedAt) return "closed";
    if (await tx.appValue.findUnique({ where: { key } })) return "given";
    const mine = await tx.siteOpening.findMany({ where: { customerId, ...paidTonight(c) }, orderBy: { createdAt: "desc" }, select: { id: true } });
    // Only a pack this account paid for has a popper (a Gift Pack from a friend doesn't).
    const popped = new Set((await tx.appValue.findMany({ where: { key: { in: mine.map((x) => rollKey(c, x.id)) } }, select: { key: true } })).map((r) => r.key));
    const o = mine.find((x) => popped.has(rollKey(c, x.id)));
    if (!o) return "no_pack";
    if (!(await hasFirstPurchase(tx, customerId))) return "not_paid";
    await payBonus(tx, customerId, o.id, { id: c.id, title: "Happy New Year", capBits: FREE_VALUE }, "free_pack", 1, now, "midnight");
    await tx.appValue.create({ data: { key, value: JSON.stringify({ openingId: o.id, at: now.toISOString() }) } });
    return "given";
  });
  if (res === "given") await addNotice(db, customerId, { kind: "newyear", title: "Happy New Year!", body: `Your free pack from the party is ready. Open it within ${FREE_DAYS} days.`, href: "/packs", dedupeKey: `nye-midnight-${c.id}` }).catch(() => null);
  return res;
}
const paidTonight = (c: PartyConfig) => ({ demo: false, reversedAt: null, priceBits: { gt: 0 }, promo: null, createdAt: { gte: new Date(c.startsAt), lt: new Date(c.endsAt) } });

/** The clock (every minute): lock the prizes, then after midnight hand out the Free Packs and release what wasn't found. */
export async function partyTick(db: PrismaClient, now = new Date(), env: Env = process.env) {
  const c = partyConfig(env);
  if (!c) return null;
  const t = now.getTime(), start = Date.parse(c.startsAt), end = Date.parse(c.endsAt);
  if (t < start - LOCK_BEFORE_MS) return null;
  if (t < end) return lockParty(db, c);
  const s = await readState(db, c);
  if (s && !s.released) {
    await db.$transaction(async (tx) => {
      const x = (await lockState(tx, c))!;
      const big = await tx.siteCopy.updateMany({ where: { restockId: bigLock(c), status: "DRAFT", ownerId: null }, data: { restockId: null } });
      const sealed = await tx.siteCopy.updateMany({ where: { restockId: sealedLock(c), status: "DRAFT", ownerId: null }, data: { restockId: null } });
      await writeState(tx, c, { ...x, released: true });
      console.log(`[nye] ${c.id} over: ${x.found.length} big prizes found, ${x.dropped} sealed packs, ${big.count} + ${sealed.count} back to Drafts`);
    });
  }
  if (t < end + MIDNIGHT_SWEEP_MS) {
    const players = await db.siteOpening.findMany({ where: paidTonight(c), distinct: ["customerId"], select: { customerId: true } });
    const done = new Set((await db.appValue.findMany({ where: { key: { startsWith: `nye:${c.id}:mid:` } }, select: { key: true } })).map((r) => r.key.slice(r.key.lastIndexOf(":") + 1)));
    let given = 0;
    for (const { customerId } of players) {
      if (done.has(customerId)) continue;
      const r = await giveMidnight(db, customerId, now, env).catch((e) => (console.error("[nye] midnight pack failed", customerId, (e as Error).message), null));
      if (r === "given") given++;
    }
    if (given) console.log(`[nye] ${c.id} midnight Free Packs given by the clock: ${given}`);
  }
  return readState(db, c);
}

let clock: ReturnType<typeof setInterval> | null = null;
let busy = false;
export function startPartyClock(db: PrismaClient) {
  if (clock || process.env.CARDBIT_SITE !== "on" || process.env.NODE_ENV !== "production" || !partyConfig()) return;
  const tick = () => {
    if (busy) return;
    busy = true;
    void onceAcrossCopies(db, "nye-party", 50_000, () => partyTick(db))
      .catch((err) => console.error("[nye] tick failed", (err as Error).message))
      .finally(() => (busy = false));
  };
  setTimeout(tick, 20_000).unref?.();
  clock = setInterval(tick, 60_000);
  clock.unref?.();
}
