// Pull of the Week (Trevor, Dec 6 2026). Every Monday (Central), last week's biggest hits go up for a vote: the
// pulls from paid openings worth at least 5,000 Cardbits (Trevor, Dec 7 2026; any tier), one per collector (their
// most valuable), up to 8, most valuable first (values are only used to pick and order the list and are never
// shown). The list is frozen the first time it is read after the pull week ends ("potw_slate"), so a price change
// later in the week can't add or drop a nominee and lose its votes; a reversed opening still drops out.
// Collectors who have topped up get one vote each for the week (they can change it until Sunday night), and can't
// vote for their own pull. The winner is the most votes when voting closes (ties go to the higher nominee on the
// list); they wear the Pull of the Week Ring for the next week, earn the Pull of the Week badge (Missions), and the
// hit is shown on Rewards and in chat. While a vote is open, chat and the home page invite everyone to vote.
//
// Storage: SitePlayEvent "potw_vote" {week, copyId} (one live vote per voter per week, serialized per voter),
// "potw_slate" {week, ids, openings} (customerId "system", written once; openings = copy id -> the opening that pulled
// it, since a card sold back and pulled again points at its newest opening) and "potw_win" {week, copyId} (written once when a
// week's vote is first read after it closes). week = Monday of the week the pulls were made (YYYY-MM-DD, Central).
// Looks only: no Cardbits, Sparks or prize value.
import type { PrismaClient } from "@prisma/client";
import { cardbitDay } from "../../lib/cardbit-levels";
import { weekWindow } from "../../lib/cardbit-leaderboard.server";
import { copyValues } from "../rewards/spin-pools.server";
import { promoIneligibleEmail } from "../shipping/staff.server";
import { displayNames } from "./social/usernames.server";
import { copyPicture } from "../core/box-cutout.server";

export const POTW_VOTE = "potw_vote";
export const POTW_WIN = "potw_win";
export const POTW_SLATE = "potw_slate";
const MAX_NOMINEES = 8;
/** Smallest Cardbit retail a pull needs to be nominated (5,000 Cardbits = US$50). */
export const POTW_MIN_BITS = 5_000;
const WEEK = 7 * 86_400_000;

export class PotwError extends Error {
  constructor(readonly code: "closed" | "not_nominee" | "own_pull", message: string) {
    super(message);
    this.name = "PotwError";
  }
}

/** The pull week whose hits are being voted on during the week that holds `at` (last week), as bounds + key. */
function pullWeek(at: Date, back = 1) {
  const { start } = weekWindow(at);
  const s = new Date(start.getTime() - back * WEEK);
  const e = new Date(s.getTime() + WEEK);
  return { start: s, end: e, key: cardbitDay(new Date(s.getTime() + 12 * 3_600_000)) };
}

export type Nominee = { copyId: string; ownerId: string; owner: string; name: string; setName: string; tier: string; image: string | null; packId: string | null };

/** The nominees for a pull week (frozen once the week has ended). */
export async function nominees(db: PrismaClient, start: Date, end: Date, at = new Date()): Promise<Nominee[]> {
  const key = cardbitDay(new Date(start.getTime() + 12 * 3_600_000));
  const slate = await db.sitePlayEvent.findFirst({ where: { kind: POTW_SLATE, detail: { path: ["week"], equals: key } }, select: { detail: true } });
  const frozen = slateOf(slate?.detail);
  if (frozen) return build(db, await withOpenings(db, frozen, start, end));
  const picked = await pick(db, start, end);
  if (end.getTime() > at.getTime()) return build(db, picked); // week still running: never freeze early
  const saved = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"potw-slate:" + key}, 0))`;
    const again = await tx.sitePlayEvent.findFirst({ where: { kind: POTW_SLATE, detail: { path: ["week"], equals: key } }, select: { detail: true } });
    const had = slateOf(again?.detail);
    if (had) return had;
    await tx.sitePlayEvent.create({ data: { customerId: "system", kind: POTW_SLATE, detail: { week: key, ids: picked.map((x) => x.copyId), openings: Object.fromEntries(picked.map((x) => [x.copyId, x.openingId])), min: POTW_MIN_BITS } } });
    return picked;
  });
  return build(db, await withOpenings(db, saved, start, end));
}

/** A nominated pull: the card, and the opening that pulled it that week. */
type Pick = { copyId: string; openingId: string | null };

const slateOf = (detail: unknown): Pick[] | null => {
  const d = (detail ?? {}) as { ids?: unknown; openings?: unknown };
  if (!Array.isArray(d.ids)) return null;
  const openings = (d.openings ?? {}) as Record<string, unknown>;
  return d.ids.filter((x): x is string => typeof x === "string").map((copyId) => ({ copyId, openingId: typeof openings[copyId] === "string" ? (openings[copyId] as string) : null }));
};

/** Lists saved before `openings` was kept: look each card's opening up in the permanent pull record (its first that week). */
async function withOpenings(db: PrismaClient, picks: Pick[], start: Date, end: Date): Promise<Pick[]> {
  const need = picks.filter((p) => !p.openingId).map((p) => p.copyId);
  if (!need.length) return picks;
  const pulls = await db.sitePull.findMany({ where: { copyId: { in: need } }, select: { copyId: true, openingId: true } });
  const inWeek = await db.siteOpening.findMany({ where: { id: { in: pulls.map((p) => p.openingId) }, demo: false, priceBits: { gt: 0 }, createdAt: { gte: start, lt: end } }, select: { id: true }, orderBy: { createdAt: "asc" } });
  const first = new Map<string, string>();
  for (const o of inWeek) for (const p of pulls) if (p.openingId === o.id && !first.has(p.copyId)) first.set(p.copyId, o.id);
  return picks.map((p) => ({ ...p, openingId: p.openingId ?? first.get(p.copyId) ?? null }));
}

/** Most ids one query sends (Postgres stops at 32,767 values; the week of Dec 21 2026 had 36,605 paid openings). */
const BATCH = 10_000;
async function inBatches<R>(ids: string[], read: (part: string[]) => Promise<R[]>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < ids.length; i += BATCH) for (const r of await read(ids.slice(i, i + BATCH))) out.push(r);
  return out;
}

/** A pull week's nominees, best first: paid, not reversed, not staff, worth POTW_MIN_BITS+, one per collector. */
async function pick(db: PrismaClient, start: Date, end: Date): Promise<Pick[]> {
  const openings = await db.siteOpening.findMany({
    where: { demo: false, reversedAt: null, priceBits: { gt: 0 }, createdAt: { gte: start, lt: end } },
    select: { id: true, customerId: true, createdAt: true },
  });
  if (!openings.length) return [];
  const byId = new Map(openings.map((o) => [o.id, o]));
  // The permanent pull record, so a hit sold back and pulled again by someone else still counts for the first collector.
  const pulls: { copyId: string; openingId: string }[] = await inBatches(openings.map((o) => o.id), (part) => db.sitePull.findMany({ where: { openingId: { in: part } }, select: { copyId: true, openingId: true } }));
  const recorded = new Set(pulls.map((p) => p.openingId));
  // Openings with no pull record (from before Dec 17 2026): the cards that still point at them.
  const rest = await inBatches(openings.filter((o) => !recorded.has(o.id)).map((o) => o.id), (part) => db.siteCopy.findMany({ where: { openingId: { in: part }, demo: false }, select: { id: true, openingId: true } }));
  for (const c of rest) pulls.push({ copyId: c.id, openingId: c.openingId! });
  const copies = new Map((await inBatches([...new Set(pulls.map((p) => p.copyId))], async (part) => {
    const rows = await db.siteCopy.findMany({ where: { id: { in: part }, demo: false }, select: { id: true, printingKey: true, condition: true, retailBits: true } });
    const values = await copyValues(db, rows);
    return rows.map((c, i) => ({ id: c.id, v: values[i] ?? 0 }));
  })).map((c) => [c.id, c.v]));
  const big = pulls.map((p) => ({ ...p, v: copies.get(p.copyId) ?? 0, o: byId.get(p.openingId)! })).filter((x) => x.v >= POTW_MIN_BITS);
  const owners = [...new Set(big.map((x) => x.o.customerId))];
  const staff = new Set(
    (await inBatches(owners, (part) => db.siteCustomer.findMany({ where: { id: { in: part } }, select: { id: true, email: true } }))).filter((c) => promoIneligibleEmail(c.email)).map((c) => c.id),
  );
  const ranked = big.filter((x) => !staff.has(x.o.customerId)).sort((a, b) => b.v - a.v || a.o.createdAt.getTime() - b.o.createdAt.getTime());
  const out: Pick[] = [];
  const seen = new Set<string>();
  for (const r of ranked) {
    // One per collector, and a card pulled twice that week is on the list once (votes are kept per card).
    if (seen.has(r.o.customerId) || seen.has(r.copyId)) continue;
    seen.add(r.o.customerId).add(r.copyId);
    out.push({ copyId: r.copyId, openingId: r.openingId });
    if (out.length >= MAX_NOMINEES) break;
  }
  return out;
}

/** Nominee cards, in that order; a pull whose opening was reversed since drops out. */
async function build(db: PrismaClient, picks: Pick[]): Promise<Nominee[]> {
  if (!picks.length) return [];
  const copies = await db.siteCopy.findMany({ where: { id: { in: picks.map((p) => p.copyId) } }, select: { id: true, openingId: true, pulledTier: true, name: true, setName: true, image: true, photos: true, kind: true, sealedType: true } });
  const cById = new Map(copies.map((c) => [c.id, c]));
  const openingOf = (p: Pick) => p.openingId ?? cById.get(p.copyId)?.openingId ?? "";
  const openings = await db.siteOpening.findMany({ where: { id: { in: picks.map(openingOf).filter(Boolean) }, reversedAt: null }, select: { id: true, customerId: true, packId: true } });
  const pulls = await db.sitePull.findMany({ where: { openingId: { in: openings.map((o) => o.id) }, copyId: { in: picks.map((p) => p.copyId) } }, select: { openingId: true, copyId: true, tier: true } });
  const tierOf = new Map(pulls.map((p) => [p.openingId + p.copyId, p.tier]));
  const oById = new Map(openings.map((o) => [o.id, o]));
  const rows = picks.flatMap((p) => { const c = cById.get(p.copyId), o = oById.get(openingOf(p)); return c && o ? [{ c, o }] : []; });
  const names = await displayNames(db, rows.map((r) => r.o.customerId));
  return rows.map(({ c, o }) => ({ copyId: c.id, ownerId: o.customerId, owner: names.get(o.customerId) ?? "Collector", name: c.name, setName: c.setName, tier: tierOf.get(o.id + c.id) ?? c.pulledTier ?? "Rare", image: copyPicture(c), packId: o.packId }));
}

const weekOfDetail = (d: unknown) => (d && typeof d === "object" ? (d as { week?: unknown; copyId?: unknown }) : {});

async function tally(db: PrismaClient, key: string) {
  const votes = await db.sitePlayEvent.findMany({ where: { kind: POTW_VOTE, detail: { path: ["week"], equals: key } }, select: { customerId: true, detail: true, createdAt: true }, orderBy: { createdAt: "asc" } });
  const latest = new Map<string, string>(); // voter -> copyId (last vote wins)
  for (const v of votes) {
    const copyId = weekOfDetail(v.detail).copyId;
    if (typeof copyId === "string") latest.set(v.customerId, copyId);
  }
  const counts = new Map<string, number>();
  for (const id of latest.values()) counts.set(id, (counts.get(id) ?? 0) + 1);
  return { counts, latest };
}

/** The winner of a pull week whose vote has closed (recorded once). Null when nobody voted. */
async function winnerOf(db: PrismaClient, week: { start: Date; end: Date; key: string }, at = new Date()) {
  const saved = await db.sitePlayEvent.findFirst({ where: { kind: POTW_WIN, detail: { path: ["week"], equals: week.key } } });
  const list = await nominees(db, week.start, week.end, at);
  if (saved) {
    const copyId = weekOfDetail(saved.detail).copyId;
    const n = list.find((x) => x.copyId === copyId);
    return n ? { ...n, votes: Number((saved.detail as { votes?: unknown }).votes) || 0, week: week.key } : null;
  }
  const { counts } = await tally(db, week.key);
  let best: (Nominee & { votes: number }) | null = null;
  for (const n of list) {
    const v = counts.get(n.copyId) ?? 0;
    if (v > 0 && (!best || v > best.votes)) best = { ...n, votes: v };
  }
  if (!best) return null;
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"potw-win:" + week.key}, 0))`;
    if (await tx.sitePlayEvent.findFirst({ where: { kind: POTW_WIN, detail: { path: ["week"], equals: week.key } } })) return;
    await tx.sitePlayEvent.create({ data: { customerId: best!.ownerId, kind: POTW_WIN, detail: { week: week.key, copyId: best!.copyId, votes: best!.votes } } });
  });
  return { ...best, week: week.key };
}

/** Rewards page data: this week's vote (last week's hits) and the latest winner (shown all this week). */
export async function potwView(db: PrismaClient, viewerId: string | null, at = new Date()) {
  const voting = pullWeek(at, 1);
  const [list, { counts, latest }, winner] = await Promise.all([nominees(db, voting.start, voting.end, at), tally(db, voting.key), winnerOf(db, pullWeek(at, 2), at).catch(() => null)]);
  return {
    week: voting.key,
    closesAt: weekWindow(at).end.toISOString(),
    nominees: list.map((n) => ({ ...n, ownerId: undefined, votes: counts.get(n.copyId) ?? 0, mine: n.ownerId === viewerId })),
    myVote: viewerId ? latest.get(viewerId) ?? null : null,
    winner: winner ? { copyId: winner.copyId, owner: winner.owner, name: winner.name, setName: winner.setName, tier: winner.tier, image: winner.image, votes: winner.votes, week: winner.week, you: winner.ownerId === viewerId } : null,
  };
}

/** Cast or change this week's vote. The caller checks sign-in, frozen and the first-top-up lock. */
export async function votePotw(db: PrismaClient, voterId: string, copyId: string, at = new Date()) {
  const voting = pullWeek(at, 1);
  const list = await nominees(db, voting.start, voting.end, at);
  const n = list.find((x) => x.copyId === copyId);
  if (!n) throw new PotwError("not_nominee", "That Pull Isn't Up for a Vote This Week.");
  if (n.ownerId === voterId) throw new PotwError("own_pull", "You Can't Vote for Your Own Pull.");
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"potw-vote:" + voterId}, 0))`;
    await tx.sitePlayEvent.deleteMany({ where: { customerId: voterId, kind: POTW_VOTE, detail: { path: ["week"], equals: voting.key } } });
    await tx.sitePlayEvent.create({ data: { customerId: voterId, kind: POTW_VOTE, detail: { week: voting.key, copyId }, createdAt: at } });
  });
  return potwView(db, voterId, at);
}

/** The key of the vote running at `at`: the same all week (Monday to Sunday, Central), new when the next vote opens. */
export const votingWeekKey = (at = new Date()) => pullWeek(at, 1).key;

/** The open vote's week key if this collector has already voted in it (chat hides its pinned card), else null. */
export async function votedThisWeek(db: PrismaClient, customerId: string, at = new Date()): Promise<string | null> {
  const key = pullWeek(at, 1).key;
  const v = await db.sitePlayEvent.findFirst({ where: { customerId, kind: POTW_VOTE, detail: { path: ["week"], equals: key } }, select: { id: true } });
  return v ? key : null;
}

/** When the Pull of the Week Ring ends for this collector, if they won the vote that closed most recently. */
/** The latest closed vote's winner (owner id) and when their ring ends; the same for everyone, so callers can share it. */
export async function potwWinnerOwner(db: PrismaClient, at = new Date()): Promise<{ ownerId: string; until: Date } | null> {
  const w = await winnerOf(db, pullWeek(at, 2), at);
  return w ? { ownerId: w.ownerId, until: weekWindow(at).end } : null;
}

export async function potwRingFor(db: PrismaClient, customerId: string, at = new Date()): Promise<Date | null> {
  const w = await winnerOf(db, pullWeek(at, 2), at);
  return w && w.ownerId === customerId ? weekWindow(at).end : null;
}

/**
 * The public Pull of the Week shoutout (home page strip + pinned chat card): the winner of the vote that closed most
 * recently, shown all week (the same week the winner wears the ring), plus `open` while this week's vote has
 * nominees (count, closing time and up to three card pictures). Display names, card and vote count only. Winner
 * fields stay at the top level (older pages read them there); with no winner yet, only `open` is set. `vote` is this
 * week's vote key, always set, so chat's Hide holds all week even on a read that comes back without `open`.
 */
export async function potwShoutout(db: PrismaClient, at = new Date()) {
  const voting = pullWeek(at, 1);
  const [w, list] = await Promise.all([winnerOf(db, pullWeek(at, 2), at).catch(() => null), nominees(db, voting.start, voting.end, at).catch((e) => { console.error("[pull-of-week] shoutout", (e as Error).message); return [] as Nominee[]; })]);
  const open = list.length ? { week: voting.key, closesAt: weekWindow(at).end.toISOString(), count: list.length, images: list.map((n) => n.image).filter((x): x is string => !!x).slice(0, 3) } : null;
  if (!w) return open ? { vote: voting.key, open } : null;
  return { id: `potw-${w.week}`, vote: voting.key, week: w.week, at: weekWindow(at).start.toISOString(), owner: w.owner, name: w.name, setName: w.setName, tier: w.tier, image: w.image, votes: w.votes, open };
}
