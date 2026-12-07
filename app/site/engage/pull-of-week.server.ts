// Pull of the Week (Trevor, Dec 6 2026). Every Monday (Central), last week's biggest hits go up for a vote: the
// Legendary pulls from paid openings, topped up with Epics, one per collector, up to 8 (Legendary first, then by
// value; values are only used to order the list and are never shown). Collectors who have topped up get one vote each
// for the week (they can change it until Sunday night), and can't vote for their own pull. The winner is the most
// votes when voting closes (ties go to the higher nominee on the list); they wear the Pull of the Week Ring for the
// next week, earn the Pull of the Week badge (Missions), and the hit is shown on Rewards and in chat.
//
// Storage: SitePlayEvent "potw_vote" {week, copyId} (one live vote per voter per week, serialized per voter) and
// "potw_win" {week, copyId} (written once when a week's vote is first read after it closes). week = Monday of the
// week the pulls were made (YYYY-MM-DD, Central). Looks only: no Cardbits, Sparks or prize value.
import type { PrismaClient } from "@prisma/client";
import { cardbitDay } from "../../lib/cardbit-levels";
import { weekWindow } from "../../lib/cardbit-leaderboard.server";
import { promoIneligibleEmail } from "../shipping/staff.server";
import { displayNames } from "./social/usernames.server";

export const POTW_VOTE = "potw_vote";
export const POTW_WIN = "potw_win";
const MAX_NOMINEES = 8;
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

/** The nominees for a pull week. */
export async function nominees(db: PrismaClient, start: Date, end: Date): Promise<Nominee[]> {
  const openings = await db.siteOpening.findMany({
    where: { demo: false, reversedAt: null, priceBits: { gt: 0 }, createdAt: { gte: start, lt: end } },
    select: { id: true, customerId: true, packId: true },
  });
  if (!openings.length) return [];
  const byId = new Map(openings.map((o) => [o.id, o]));
  const copies = await db.siteCopy.findMany({
    where: { openingId: { in: openings.map((o) => o.id) }, pulledTier: { in: ["Legendary", "Epic"] }, demo: false },
    select: { id: true, openingId: true, pulledTier: true, name: true, setName: true, image: true, retailBits: true, createdAt: true },
  });
  const owners = [...new Set(copies.map((c) => byId.get(c.openingId!)!.customerId))];
  const staff = new Set(
    owners.length ? (await db.siteCustomer.findMany({ where: { id: { in: owners } }, select: { id: true, email: true } })).filter((c) => promoIneligibleEmail(c.email)).map((c) => c.id) : [],
  );
  const ranked = copies
    .map((c) => ({ c, o: byId.get(c.openingId!)! }))
    .filter(({ o }) => !staff.has(o.customerId))
    .sort((a, b) => (a.c.pulledTier === b.c.pulledTier ? 0 : a.c.pulledTier === "Legendary" ? -1 : 1) || (b.c.retailBits ?? 0) - (a.c.retailBits ?? 0) || a.c.createdAt.getTime() - b.c.createdAt.getTime());
  const picked: typeof ranked = [];
  const seen = new Set<string>();
  for (const r of ranked) {
    if (seen.has(r.o.customerId)) continue;
    seen.add(r.o.customerId);
    picked.push(r);
    if (picked.length >= MAX_NOMINEES) break;
  }
  const names = await displayNames(db, picked.map((p) => p.o.customerId));
  return picked.map(({ c, o }) => ({ copyId: c.id, ownerId: o.customerId, owner: names.get(o.customerId) ?? "Collector", name: c.name, setName: c.setName, tier: c.pulledTier!, image: c.image, packId: o.packId }));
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
async function winnerOf(db: PrismaClient, week: { start: Date; end: Date; key: string }) {
  const saved = await db.sitePlayEvent.findFirst({ where: { kind: POTW_WIN, detail: { path: ["week"], equals: week.key } } });
  const list = await nominees(db, week.start, week.end);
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
  const [list, { counts, latest }, winner] = await Promise.all([nominees(db, voting.start, voting.end), tally(db, voting.key), winnerOf(db, pullWeek(at, 2)).catch(() => null)]);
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
  const list = await nominees(db, voting.start, voting.end);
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

/** When the Pull of the Week Ring ends for this collector, if they won the vote that closed most recently. */
export async function potwRingFor(db: PrismaClient, customerId: string, at = new Date()): Promise<Date | null> {
  const w = await winnerOf(db, pullWeek(at, 2));
  return w && w.ownerId === customerId ? weekWindow(at).end : null;
}

/**
 * The public Pull of the Week shoutout (home page strip + chat card): the winner of the vote that closed most
 * recently, shown all week (the same week the winner wears the ring). Display name, card and vote count only.
 */
export async function potwShoutout(db: PrismaClient, at = new Date()) {
  const w = await winnerOf(db, pullWeek(at, 2));
  if (!w) return null;
  return { id: `potw-${w.week}`, week: w.week, at: weekWindow(at).start.toISOString(), owner: w.owner, name: w.name, setName: w.setName, tier: w.tier, image: w.image, votes: w.votes };
}
