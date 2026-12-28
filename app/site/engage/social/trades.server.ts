// Card-for-card trades between friends (Trevor, Dec 1 2026: "Trading will only be peer 2 peer, and cannot purchase
// from each other. The trades have to be cards only").
//
// Rules, all enforced here (the browser only asks):
// - Cards only: each side gives 1 to 10 cards from their vault. No Cardbits, Sparks, money or sales ever move.
// - Friends only, neither side blocked, both signed in with chat access (18+, not on a break, not on hold), and
//   neither account frozen or waiting on a fraud review. No trading from an excluded state (last billing state or
//   the request's IP; same list as purchases).
// - A card can be offered while it is in the vault (VAULTED), owned by that person, not demo stock, not from a
//   sealed (unopened) pack, and past the trade hold: TRADE_HOLD_HOURS (default 72) since it reached their vault, so
//   a chargeback on a fresh purchase can still claw the cards back.
// - The proposer confirms by sending; the other side confirms by accepting. Accept is one transaction that locks
//   every card row and moves each with a conditional update (id + owner + VAULTED): a sell-back or shipment request
//   that touched a card first wins, and the whole trade fails with nothing moved. Other open offers that used any of
//   the traded cards are cancelled in the same transaction.
// - Offers expire after 72 hours. Ten open offers per person, 30 new offers a day.
// - Counter-offers (Trevor, Dec 13 2026): the recipient of an open offer can answer with a counter. The original
//   becomes "countered" in the same transaction as the counter is created; the counter may ask for any card the
//   original offered (even outside an Open To Trades binder, since they put it on the table). Offers and counters form a
//   thread (threadId = first offer) and both sides can chat on it (trade chat below).
// - One-sided trade check (Dec 28 2026, trade-check.server.ts): an accepted trade can wait for staff as "review". No card
//   moves until staff approve it on the Community Desk; either side can still cancel it, and the cards are checked again then.
// - History: every trade row stays (completed, declined, cancelled, expired, failed, reversed), and each moved card
//   gets a SiteCopyEvent. Staff can undo a completed trade while every card is still in its new owner's vault.
import type { Prisma, PrismaClient, SiteCopy, SiteTrade } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { EXCLUDED_STATES, type GeoLookup } from "../../region.server";
import { addNotice } from "../notices.server";
import { registerCopies } from "../dex.server";
import { blockedBetween, otherOf, SocialError } from "./friends.server";
import { alias } from "./usernames.server";
import { openTradeCardIds, paidCollector } from "./binders.server";
import { assertTrader } from "./trade-eligibility.server";
import { alertTradeCheck, tradeCheck } from "./trade-check.server";
import { sellBackOffers } from "./sellback-ref.server";
import { ChatError, chatAccess, cleanBody } from "../../play/chat.server";
import { type Classifier, aiOn, claudeClassify, recordAiHide, recordAiReview, recordFilterBlock, REPORT_REASONS } from "../../play/chat-moderation.server";
import { copyPicture } from "../../core/box-cutout.server";

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;
export const MAX_CARDS_PER_SIDE = 10;
export const MAX_OPEN_OFFERS = 10;
export const OFFERS_PER_DAY = 30;
export const OFFER_HOURS = 72;
export const tradeHoldHours = (env: NodeJS.ProcessEnv = process.env) => {
  const n = Number(env.SITE_TRADE_HOLD_HOURS);
  // Trevor Dec 13 2026: "get rid of the trade holds now that only paying accounts can trade". 0 = no hold.
  return env.SITE_TRADE_HOLD_HOURS != null && env.SITE_TRADE_HOLD_HOURS !== "" && Number.isFinite(n) && n >= 0 ? n : 0;
};
const HOUR = 3_600_000;

export type TradeViewer = { id: string; email: string | null; frozenAt: Date | null; closedAt?: Date | null; riskStatus?: string | null };

// ---------- Eligibility ----------

/** The request's connection must not be outside the US or in an excluded state (when a lookup is configured). */
async function assertIp(ip: string | null | undefined, geo: GeoLookup | null | undefined) {
  if (!geo || !ip) return;
  const found = await geo(ip).catch(() => null);
  if (!found?.country) return;
  if (found.country.toUpperCase() !== "US" || (EXCLUDED_STATES as readonly string[]).includes(String(found.region ?? "").toUpperCase()))
    throw new SocialError("region", "Trading isn't available in your location.", 403);
}

async function friendship(db: Db | Tx, me: string, friendId: unknown) {
  if (typeof friendId !== "string" || friendId.length > 64) throw new SocialError("bad_id", "Choose a friend.");
  const row = await db.siteFriend.findUnique({ where: { id: friendId } });
  if (!row || (row.aId !== me && row.bId !== me) || row.status !== "accepted") throw new SocialError("not_friends", "You can only trade with friends.", 403);
  const other = otherOf(row, me);
  if (await blockedBetween(db, me, other)) throw new SocialError("not_friends", "You can only trade with friends.", 403);
  // Friend trades need a paid account on both sides too, now that there's no trade hold (Dec 13 2026). SITE_FRIEND_TRADE_PAID=off undoes it.
  if (process.env.SITE_FRIEND_TRADE_PAID !== "off") {
    if (!(await paidCollector(db, me))) throw new SocialError("paid_only", "Trading unlocks after your first top-up.", 403);
    if (!(await paidCollector(db, other))) throw new SocialError("not_paid", "Your friend can trade after their first top-up.", 403);
  }
  return { row, other };
}

/** Open trades (Trevor, Dec 13 2026): "p:<profile slug>" trades with a collector who isn't a friend. Both must be paying
 *  customers, the other's profile public, nobody blocked. Only their Open To Trades binder cards can be asked for. */
async function openParty(db: Db | Tx, me: string, otherId: string) {
  if (otherId === me) throw new SocialError("not_friends", "You can't trade with yourself.");
  const o = await db.siteCustomer.findUnique({ where: { id: otherId }, select: { profilePublic: true, username: true } });
  if (!o?.profilePublic || !o.username || (await blockedBetween(db, me, otherId))) throw new SocialError("not_friends", "This collector isn't open to trades.", 403);
  if (!(await paidCollector(db, me))) throw new SocialError("paid_only", "Trading with collectors who aren't your friends unlocks after your first top-up.", 403);
  if (!(await paidCollector(db, otherId))) throw new SocialError("not_friends", "This collector isn't open to trades yet.", 403);
}

async function party(db: Db | Tx, me: string, handle: unknown) {
  if (typeof handle === "string" && handle.startsWith("p:") && handle.length <= 80) {
    const o = await db.siteCustomer.findFirst({ where: { profileSlug: handle.slice(2) }, select: { id: true } });
    if (!o) throw new SocialError("not_friends", "This collector isn't open to trades.", 403);
    await openParty(db, me, o.id);
    return { key: "open:" + o.id, handle, other: o.id, open: true };
  }
  const { row, other } = await friendship(db, me, handle);
  return { key: row.id, handle: row.id, other, open: false };
}

/** When each copy reached its current owner's vault (latest event into VAULTED that wasn't a shipment release). */
async function vaultedAt(db: Db | Tx, copies: Pick<SiteCopy, "id" | "updatedAt">[]) {
  const ids = copies.map((c) => c.id);
  const events = ids.length
    ? await db.siteCopyEvent.findMany({ where: { copyId: { in: ids }, toStatus: "VAULTED", NOT: { fromStatus: "SHIP_LOCKED" } }, orderBy: { createdAt: "desc" }, select: { copyId: true, createdAt: true } })
    : [];
  const at = new Map<string, Date>();
  for (const e of events) if (!at.has(e.copyId)) at.set(e.copyId, e.createdAt);
  for (const c of copies) if (!at.has(c.id)) at.set(c.id, c.updatedAt);
  return at;
}

type Card = { id: string; name: string; set: string; number: string; condition: string; finish: string; language: string; image: string | null; tier: string | null; kind: string; tradable: boolean; holdUntil: string | null; note: string | null; sellBack: number | null };


/** A person's cards as trade tiles: name, set, condition, picture, pulled tier and current Sell Back offer. */
async function cardsOf(db: Db | Tx, ownerId: string, now: Date, env: NodeJS.ProcessEnv, onlyIds?: string[]): Promise<Card[]> {
  const copies = await db.siteCopy.findMany({
    where: { ownerId, status: "VAULTED", demo: false, ...(onlyIds ? { id: { in: onlyIds } } : {}) },
    orderBy: { updatedAt: "desc" },
    take: 1000,
  });
  const openings = [...new Set(copies.map((c) => c.openingId).filter((x): x is string => !!x))];
  const sealed = new Set(openings.length ? (await db.siteOpening.findMany({ where: { id: { in: openings }, sealed: true }, select: { id: true } })).map((o) => o.id) : []);
  const at = await vaultedAt(db, copies);
  const hold = tradeHoldHours(env) * HOUR;
  const offers = await sellBackOffers(db, copies);
  return copies
    .filter((c) => !(c.openingId && sealed.has(c.openingId)))
    .map((c) => {
      const until = new Date((at.get(c.id) ?? c.updatedAt).getTime() + hold);
      const held = until > now;
      return {
        id: c.id,
        name: c.name,
        set: c.setName,
        number: c.number,
        condition: c.condition,
        finish: c.finish,
        language: c.language,
        image: copyPicture(c),
        tier: null as string | null, // no tiers in trade (Trevor, Dec 13 2026)
        kind: c.kind,
        tradable: !held,
        holdUntil: held ? until.toISOString() : null,
        note: held ? "Trade Hold" : null,
        sellBack: offers.get(c.id) ?? null,
      };
    });
}

/** Your tradable cards and your friend's, for the trade builder. */
export async function tradeBuilder(db: Db, v: TradeViewer, friendId: unknown, env: NodeJS.ProcessEnv = process.env, now = new Date(), counterOf?: unknown) {
  await assertTrader(db, v.id, "you");
  const pt = await party(db, v.id, friendId);
  const other = pt.other;
  // Say so when the trade opens, not after cards are picked (Dec 14 2026: offers to collectors in a purchase review 403'd on Send).
  await assertTrader(db, other, "them");
  const them = await db.siteCustomer.findUnique({ where: { id: other }, select: { username: true } });
  const [mine, all] = await Promise.all([cardsOf(db, v.id, now, env), cardsOf(db, other, now, env)]);
  const orig = counterOf ? await counterable(db, v.id, other, counterOf, now) : null;
  const offered = pt.open ? await openTradeCardIds(db, other) : null;
  if (offered && orig) for (const id of orig.fromCopyIds) offered.add(id);
  const theirs = offered ? all.filter((c) => offered.has(c.id)) : all;
  return { friend: { id: pt.handle, name: them?.username ?? alias(other), open: pt.open }, mine, theirs, holdHours: tradeHoldHours(env), maxPerSide: MAX_CARDS_PER_SIDE, counterOf: orig?.id ?? null };
}

/** An open offer sent TO me by `other` that I may counter. */
async function counterable(db: Db | Tx, me: string, other: string, id: unknown, now: Date) {
  if (typeof id !== "string" || id.length > 64) throw new SocialError("bad_id", "Choose a trade.");
  const t = await db.siteTrade.findUnique({ where: { id } });
  if (!t || t.toId !== me || t.fromId !== other) throw new SocialError("not_found", "That offer is gone.", 404);
  if (t.status !== "pending" || t.expiresAt <= now) throw new SocialError("closed", "That offer is no longer open, so it can't be countered.", 409);
  return t;
}

const cleanIds = (raw: unknown) => {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 64))];
};

// ---------- Propose ----------

export async function proposeTrade(
  db: Db,
  v: TradeViewer,
  input: { friendId?: unknown; give?: unknown; get?: unknown; requestId?: unknown; counterOf?: unknown },
  opts: { ip?: string | null; geo?: GeoLookup | null; env?: NodeJS.ProcessEnv; now?: Date } = {},
) {
  const env = opts.env ?? process.env;
  const now = opts.now ?? new Date();
  const give = cleanIds(input.give), get = cleanIds(input.get);
  if (!give.length || !get.length) throw new SocialError("empty", "Pick at least one card on each side. Trades are card for card.");
  if (give.length > MAX_CARDS_PER_SIDE || get.length > MAX_CARDS_PER_SIDE) throw new SocialError("too_many", `Up to ${MAX_CARDS_PER_SIDE} cards on each side.`);
  const requestId = typeof input.requestId === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(input.requestId) ? input.requestId : randomUUID();
  const requestKey = `${v.id}:${requestId}`;
  const replay = await db.siteTrade.findUnique({ where: { requestKey } });
  if (replay) return { id: replay.id, status: replay.status, replay: true };
  await assertTrader(db, v.id, "you");
  await assertIp(opts.ip, opts.geo);
  const pt = await party(db, v.id, input.friendId);
  const other = pt.other;
  await assertTrader(db, other, "them");
  const orig = input.counterOf ? await counterable(db, v.id, other, input.counterOf, now) : null;
  if (pt.open) {
    const offered = await openTradeCardIds(db, other);
    if (orig) for (const id of orig.fromCopyIds) offered.add(id);
    if (get.some((id) => !offered.has(id))) throw new SocialError("unavailable", "You can only ask for cards in their Open To Trades binders.", 409);
  }
  const [mineOk, theirsOk] = await Promise.all([cardsOf(db, v.id, now, env, give), cardsOf(db, other, now, env, get)]);
  const bad = (ids: string[], ok: Card[]) => ids.find((id) => !ok.some((c) => c.id === id && c.tradable));
  if (bad(give, mineOk)) throw new SocialError("unavailable", "One of your cards can't be traded right now (it left your vault or is on a trade hold).", 409);
  if (bad(get, theirsOk)) throw new SocialError("unavailable", "One of their cards can't be traded right now.", 409);
  const [open, today] = await Promise.all([
    db.siteTrade.count({ where: { fromId: v.id, status: "pending" } }),
    db.siteTrade.count({ where: { fromId: v.id, createdAt: { gte: new Date(now.getTime() - 86_400_000) } } }),
  ]);
  if (open >= MAX_OPEN_OFFERS) throw new SocialError("too_many", "You have a lot of open offers. Cancel some first.", 429);
  if (today >= OFFERS_PER_DAY) throw new SocialError("slow_down", "You've sent a lot of offers today. Try again tomorrow.", 429);
  try {
    const t = await db.$transaction(async (tx) => {
      if (orig) {
        // The original closes as "countered" only if it's still open (a race with accept/cancel loses here).
        const n = await tx.siteTrade.updateMany({ where: { id: orig.id, status: "pending", toId: v.id }, data: { status: "countered", decidedAt: now } });
        if (!n.count) throw new SocialError("closed", "That offer is no longer open, so it can't be countered.", 409);
      }
      const t = await tx.siteTrade.create({
        data: {
          fromId: v.id, toId: other, friendId: pt.key, fromCopyIds: give, toCopyIds: get, requestKey, createdAt: now, expiresAt: new Date(now.getTime() + OFFER_HOURS * HOUR),
          ...(orig ? { parentId: orig.id, threadId: orig.threadId ?? orig.id } : {}),
        },
      });
      const me = await tx.siteCustomer.findUnique({ where: { id: v.id }, select: { username: true } });
      const name = me?.username ?? alias(v.id);
      await addNotice(tx, other, orig
        ? { kind: "trade", title: "Counter-Offer", body: `${name} countered your trade offer: ${give.length} card${give.length === 1 ? "" : "s"} for ${get.length} of yours.`, href: "/friends?tab=trades", dedupeKey: "trade-counter:" + t.id }
        : { kind: "trade", title: "New Trade Offer", body: `${name} offered ${give.length} card${give.length === 1 ? "" : "s"} for ${get.length} of yours.`, href: "/friends?tab=trades", dedupeKey: "trade-offer:" + t.id });
      return t;
    });
    return { id: t.id, status: t.status, replay: false };
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") {
      const t = await db.siteTrade.findUniqueOrThrow({ where: { requestKey } });
      return { id: t.id, status: t.status, replay: true };
    }
    throw e;
  }
}

// ---------- Accept / decline / cancel ----------

export class TradeFailed extends SocialError {}

/** The recipient accepts: the atomic swap. Returns {status:"completed"} or throws with nothing moved. */
export async function acceptTrade(db: Db, v: TradeViewer, tradeId: unknown, opts: { ip?: string | null; geo?: GeoLookup | null; env?: NodeJS.ProcessEnv; now?: Date } = {}) {
  const env = opts.env ?? process.env;
  const now = opts.now ?? new Date();
  if (typeof tradeId !== "string" || tradeId.length > 64) throw new SocialError("bad_id", "Choose a trade.");
  await assertIp(opts.ip, opts.geo);
  let held: string | null = null;
  try {
    const done = await db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "SiteTrade" WHERE id = ${tradeId} FOR UPDATE`;
        const t = await tx.siteTrade.findUnique({ where: { id: tradeId } });
        if (!t || t.toId !== v.id) throw new SocialError("not_found", "That offer is gone.", 404);
        if (t.status === "completed") return { status: "completed" as const, replay: true };
        if (t.status === "review") return { status: "review" as const, replay: true };
        if (t.status !== "pending") throw new SocialError("closed", "That offer is no longer open.", 409);
        if (t.expiresAt <= now) {
          await tx.siteTrade.update({ where: { id: t.id }, data: { status: "expired", decidedAt: now } });
          return { status: "expired" as const, replay: false };
        }
        await assertTrader(tx, t.toId, "you");
        await assertTrader(tx, t.fromId, "them");
        if (t.friendId.startsWith("open:")) await openParty(tx, v.id, t.fromId);
        else await friendship(tx, v.id, t.friendId);
        const name = (await tx.siteCustomer.findUnique({ where: { id: v.id }, select: { username: true } }))?.username ?? alias(v.id);
        // Lock both people first (fixed order), so two lopsided trades accepted at once can't each miss the other.
        await tx.$queryRaw`SELECT id FROM "SiteCustomer" WHERE id = ANY(${[t.fromId, t.toId]}::text[]) ORDER BY id FOR NO KEY UPDATE`;
        held = await tradeCheck(tx, t, env, now);
        if (held) {
          await assertCards(tx, t, now, env);
          await tx.siteTrade.update({ where: { id: t.id }, data: { status: "review", reason: held.slice(0, 300), decidedAt: now } });
          await addNotice(tx, t.fromId, { kind: "trade", title: "Trade Being Checked", body: `${name} accepted your trade. Cardbit checks some trades before the cards move, and we'll let you know when it's done.`, href: "/friends?tab=trades", dedupeKey: "trade-check:" + t.id });
          return { status: "review" as const, replay: false };
        }
        await swapCards(tx, t, now, env);
        await addNotice(tx, t.fromId, { kind: "trade", title: "Trade Complete", body: `${name} accepted your trade. The cards are in your vault.`, href: "/friends?tab=trades", dedupeKey: "trade-done:" + t.id });
        return { status: "completed" as const, replay: false };
      },
      { timeout: 15_000 },
    );
    if (held && done.status === "review" && !done.replay) void alertTradeCheck(held, env);
    return done;
  } catch (e) {
    if (e instanceof TradeFailed) {
      await db.siteTrade.updateMany({ where: { id: tradeId, status: "pending" }, data: { status: "failed", reason: e.code, decidedAt: now } });
    }
    throw e;
  }
}

/** Lock every card in the trade and make sure each is still there and tradable. */
async function assertCards(tx: Tx, t: SiteTrade, now: Date, env: NodeJS.ProcessEnv) {
  const all = [...t.fromCopyIds, ...t.toCopyIds].sort();
  // Lock every card row in a fixed order (no deadlocks with another trade on the same cards).
  await tx.$queryRaw`SELECT id FROM "SiteCopy" WHERE id = ANY(${all}::text[]) ORDER BY id FOR UPDATE`;
  const [give, get] = await Promise.all([cardsOf(tx, t.fromId, now, env, t.fromCopyIds), cardsOf(tx, t.toId, now, env, t.toCopyIds)]);
  const missing = t.fromCopyIds.some((id) => !give.some((c) => c.id === id && c.tradable)) || t.toCopyIds.some((id) => !get.some((c) => c.id === id && c.tradable));
  if (missing) throw new TradeFailed("unavailable", "A card in this offer is no longer available, so the trade can't happen.", 409);
  return all;
}

/** The swap itself: every card moves, the trade completes, and other open offers on these cards close. */
async function swapCards(tx: Tx, t: SiteTrade, now: Date, env: NodeJS.ProcessEnv) {
  const all = await assertCards(tx, t, now, env);
  await moveCards(tx, t.fromCopyIds, t.fromId, t.toId, `trade ${t.id}`);
  await moveCards(tx, t.toCopyIds, t.toId, t.fromId, `trade ${t.id}`);
  await tx.siteTrade.update({ where: { id: t.id }, data: { status: "completed", decidedAt: now } });
  // Any other open offer that used one of these cards can't happen any more.
  await tx.siteTrade.updateMany({ where: { status: { in: ["pending", "review"] }, id: { not: t.id }, OR: [{ fromCopyIds: { hasSome: all } }, { toCopyIds: { hasSome: all } }] }, data: { status: "cancelled", reason: "card_traded", decidedAt: now } });
  const movedIn = await tx.siteCopy.findMany({ where: { id: { in: all } }, select: { id: true, name: true, ownerId: true } });
  await registerCopies(tx, t.fromId, movedIn.filter((c) => c.ownerId === t.fromId));
  await registerCopies(tx, t.toId, movedIn.filter((c) => c.ownerId === t.toId));
}

async function moveCards(tx: Tx, ids: string[], from: string, to: string, reason: string) {
  for (const id of ids) {
    const n = await tx.siteCopy.updateMany({ where: { id, ownerId: from, status: "VAULTED" }, data: { ownerId: to } });
    if (n.count !== 1) throw new TradeFailed("unavailable", "A card in this offer is no longer available, so the trade can't happen.", 409);
    await tx.siteCopyEvent.create({ data: { copyId: id, fromStatus: "VAULTED", toStatus: "VAULTED", actor: `customer:${to}`, reason: `${reason}: from ${from} to ${to}`.slice(0, 300) } });
  }
}

export async function closeTrade(db: Db, v: TradeViewer, tradeId: unknown, action: "decline" | "cancel", now = new Date()) {
  if (typeof tradeId !== "string" || tradeId.length > 64) throw new SocialError("bad_id", "Choose a trade.");
  // While staff check an accepted trade, either side can still call it off.
  const where = action === "decline" ? { id: tradeId, toId: v.id, status: "pending" } : { id: tradeId, OR: [{ fromId: v.id, status: { in: ["pending", "review"] } }, { toId: v.id, status: "review" }] };
  const t = await db.siteTrade.findFirst({ where });
  if (!t) throw new SocialError("closed", "That offer is no longer open.", 409);
  const n = await db.siteTrade.updateMany({ where, data: { status: action === "decline" ? "declined" : "cancelled", reason: null, decidedAt: now } });
  if (!n.count) throw new SocialError("closed", "That offer is no longer open.", 409);
  if (action === "decline") {
    const name = (await db.siteCustomer.findUnique({ where: { id: v.id }, select: { username: true } }))?.username ?? alias(v.id);
    await addNotice(db, t.fromId, { kind: "trade", title: "Trade Declined", body: `${name} declined your trade offer.`, href: "/friends?tab=trades", dedupeKey: "trade-declined:" + t.id });
  } else if (t.status === "review") {
    const name = (await db.siteCustomer.findUnique({ where: { id: v.id }, select: { username: true } }))?.username ?? alias(v.id);
    await addNotice(db, t.fromId === v.id ? t.toId : t.fromId, { kind: "trade", title: "Trade Cancelled", body: `${name} cancelled the trade. Your cards never left your vault.`, href: "/friends?tab=trades", dedupeKey: "trade-cancelled:" + t.id });
  }
  return { status: action === "decline" ? "declined" : "cancelled" };
}

/** Close offers whose 72 hours ran out (called lazily whenever trades are listed). */
export async function expireTrades(db: Db | Tx, now = new Date()) {
  const r = await db.siteTrade.updateMany({ where: { status: "pending", expiresAt: { lte: now } }, data: { status: "expired", decidedAt: now } });
  return r.count;
}

// ---------- Lists ----------

const STATUS_LABEL: Record<string, string> = { countered: "Countered", pending: "Waiting", review: "Being Checked", completed: "Completed", declined: "Declined", cancelled: "Cancelled", expired: "Expired", failed: "Couldn't Complete", reversed: "Reversed by Cardbit" };

/** The customer's trades: incoming and outgoing offers plus history (newest first), with current Sell Back offers. */
export async function tradesView(db: Db, v: TradeViewer, now = new Date()) {
  await expireTrades(db, now);
  const rows = await db.siteTrade.findMany({ where: { OR: [{ fromId: v.id }, { toId: v.id }] }, orderBy: { createdAt: "desc" }, take: 100 });
  const ids = [...new Set(rows.flatMap((t) => [...t.fromCopyIds, ...t.toCopyIds]))];
  const copies = ids.length ? await db.siteCopy.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, setName: true, number: true, condition: true, image: true, photos: true, kind: true, sealedType: true, pulledTier: true, status: true, ownerId: true, printingKey: true, retailBits: true } }) : [];
  const offers = await sellBackOffers(db, copies);
  const people = [...new Set(rows.map((t) => (t.fromId === v.id ? t.toId : t.fromId)))];
  const custs = await db.siteCustomer.findMany({ where: { id: { in: people } }, select: { id: true, username: true, profileSlug: true } });
  const names = new Map(custs.map((c) => [c.id, c.username]));
  const slugs = new Map(custs.map((c) => [c.id, c.profileSlug]));
  // Trade chat: message counts and unread per thread.
  const threads = [...new Set(rows.map((t) => t.threadId ?? t.id))];
  const msgs = threads.length
    ? await db.siteTradeMessage.groupBy({ by: ["threadId"], where: { threadId: { in: threads }, hiddenAt: null }, _count: { _all: true } })
    : [];
  const unread = threads.length
    ? await db.siteTradeMessage.groupBy({ by: ["threadId"], where: { threadId: { in: threads }, hiddenAt: null, readAt: null, senderId: { not: v.id } }, _count: { _all: true } })
    : [];
  const msgCount = new Map(msgs.map((m) => [m.threadId, m._count._all]));
  const unreadCount = new Map(unread.map((m) => [m.threadId, m._count._all]));
  const tile = (id: string, owner: string, pending: boolean) => {
    const c = copies.find((x) => x.id === id);
    if (!c) return { id, name: "Card", set: "", number: "", condition: "", image: null, tier: null, available: false, sellBack: null };
    return { id, name: c.name, set: c.setName, number: c.number, condition: c.condition, image: copyPicture(c), tier: null as string | null, available: !pending || (c.ownerId === owner && c.status === "VAULTED"), sellBack: offers.get(c.id) ?? null };
  };
  const list = rows.map((t) => {
    const mineSent = t.fromId === v.id;
    const other = mineSent ? t.toId : t.fromId;
    const pending = t.status === "pending" || t.status === "review";
    return {
      id: t.id,
      direction: mineSent ? "sent" : "received",
      with: names.get(other) ?? alias(other),
      friendId: t.friendId,
      // The trade builder's handle for the other side (friend row id, or "p:<profile>" for an open trade).
      handle: t.friendId.startsWith("open:") ? (slugs.get(other) ? "p:" + slugs.get(other) : null) : t.friendId,
      thread: t.threadId ?? t.id,
      counter: !!t.parentId,
      messages: msgCount.get(t.threadId ?? t.id) ?? 0,
      unread: unreadCount.get(t.threadId ?? t.id) ?? 0,
      status: t.status,
      label: STATUS_LABEL[t.status] ?? t.status,
      youGive: (mineSent ? t.fromCopyIds : t.toCopyIds).map((id) => tile(id, v.id, pending)),
      youGet: (mineSent ? t.toCopyIds : t.fromCopyIds).map((id) => tile(id, other, pending)),
      createdAt: t.createdAt.toISOString(),
      expiresAt: t.expiresAt.toISOString(),
      decidedAt: t.decidedAt?.toISOString() ?? null,
    };
  });
  return {
    incoming: list.filter((t) => t.status === "pending" && t.direction === "received"),
    outgoing: list.filter((t) => t.status === "review" || (t.status === "pending" && t.direction === "sent")),
    history: list.filter((t) => t.status !== "pending" && t.status !== "review"),
  };
}

export const openTradeCount = (db: Db, me: string, now = new Date()) => db.siteTrade.count({ where: { toId: me, status: "pending", expiresAt: { gt: now } } });

// ---------- Trade chat (Trevor, Dec 13 2026) ----------
// Both sides of a trade thread (first offer + counters) can message each other: while an offer in the thread is open,
// and for 7 days after the last one closed. Same rules as friend chat: the instant filter, the AI check (room
// "trade"), pacing, chat mutes, blocks and reports to the Card Broker Flagged queue. Never values or payments: the
// filter already stops links, contact details and off-platform payment talk.
export const TRADE_MSG_MAX = 280;
const TRADE_CHAT_DAYS = 7;
const TRADE_MSG_GAP_MS = 1_500;
const TRADE_MSG_PER_MINUTE = 12;
const TRADE_MSG_HISTORY = 80;

/** The thread's trades, the two people, and whether chat is still open. Throws unless `me` is one of them. */
async function threadOf(db: Db | Tx, me: string, threadId: unknown, now: Date) {
  if (typeof threadId !== "string" || threadId.length > 64) throw new SocialError("bad_id", "Choose a trade.");
  const trades = await db.siteTrade.findMany({ where: { OR: [{ id: threadId }, { threadId }] }, orderBy: { createdAt: "asc" } });
  const first = trades.find((t) => t.id === threadId);
  if (!first || first.threadId || (first.fromId !== me && first.toId !== me)) throw new SocialError("not_found", "That trade is gone.", 404);
  const other = first.fromId === me ? first.toId : first.fromId;
  const open = trades.some((t) => t.status === "pending" && t.expiresAt > now);
  const last = Math.max(...trades.map((t) => (t.decidedAt ?? t.expiresAt).getTime()));
  const canWrite = open || now.getTime() - last < TRADE_CHAT_DAYS * 86_400_000;
  return { first, other, trades, canWrite };
}

export async function tradeMessages(db: Db, v: TradeViewer, threadId: unknown, now = new Date()) {
  const th = await threadOf(db, v.id, threadId, now);
  const rows = await db.siteTradeMessage.findMany({ where: { threadId: th.first.id, hiddenAt: null }, orderBy: { createdAt: "desc" }, take: TRADE_MSG_HISTORY });
  await db.siteTradeMessage.updateMany({ where: { threadId: th.first.id, senderId: th.other, readAt: null }, data: { readAt: now } });
  const name = (await db.siteCustomer.findUnique({ where: { id: th.other }, select: { username: true } }))?.username ?? alias(th.other);
  return {
    thread: th.first.id,
    with: name,
    canWrite: th.canWrite && !(await blockedBetween(db, v.id, th.other)),
    messages: rows.reverse().map((m) => ({ id: m.id, mine: m.senderId === v.id, body: m.body, createdAt: m.createdAt.toISOString() })),
  };
}

export async function sendTradeMessage(db: Db, v: TradeViewer, threadId: unknown, raw: unknown, env: NodeJS.ProcessEnv = process.env, classify: Classifier = claudeClassify, now = new Date()) {
  const access = await chatAccess(db, v, env);
  if (!access.canRead) throw new SocialError(access.reason, access.reason === "age" ? "Confirm you're 18 or older to chat." : "You can't chat right now.", 403);
  if (access.mutedUntil) throw new SocialError("muted", "You're muted in chat for now, including trade chat.", 403);
  const th = await threadOf(db, v.id, threadId, now);
  if (!th.canWrite) throw new SocialError("closed", "This trade chat has closed.", 409);
  if (await blockedBetween(db, v.id, th.other)) throw new SocialError("not_friends", "You can't message this collector.", 403);
  let body: string;
  try {
    body = cleanBody(raw);
  } catch (e) {
    if (e instanceof ChatError && e.hit?.strike && !access.staff) await recordFilterBlock(db, v.id, "trade", String(raw ?? "").slice(0, 1000), e.hit);
    if (e instanceof ChatError) throw new SocialError(e.code, e.message, e.status);
    throw e;
  }
  const recent = await db.siteTradeMessage.findMany({ where: { senderId: v.id, createdAt: { gte: new Date(now.getTime() - 60_000) } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  if (recent[0] && now.getTime() - recent[0].createdAt.getTime() < TRADE_MSG_GAP_MS) throw new SocialError("slow_down", "Slow down a little.", 429);
  if (recent.length >= TRADE_MSG_PER_MINUTE) throw new SocialError("slow_down", "You're sending messages too fast. Try again in a minute.", 429);
  const verdict = access.staff || !aiOn(env)
    ? null
    : await classify({
        body,
        room: "trade",
        context: (await db.siteTradeMessage.findMany({ where: { threadId: th.first.id, hiddenAt: null }, orderBy: { createdAt: "desc" }, take: 4, select: { senderId: true, body: true } }))
          .reverse()
          .map((m) => ({ name: m.senderId === v.id ? "author" : "trader", body: m.body })),
      });
  if (verdict?.action === "hide") {
    const until = await recordAiHide(db, v.id, "trade", body, verdict);
    throw new SocialError("held", "That message wasn't sent because it breaks the chat rules." + (until ? " You're muted in chat for now." : ""), 422);
  }
  const m = await db.siteTradeMessage.create({ data: { threadId: th.first.id, senderId: v.id, body: [...body].slice(0, TRADE_MSG_MAX).join(""), createdAt: now }, select: { id: true } });
  if (verdict?.action === "review") await recordAiReview(db, v.id, "trade", m.id, body, verdict);
  const name = (await db.siteCustomer.findUnique({ where: { id: v.id }, select: { username: true } }))?.username ?? alias(v.id);
  // One bell notice per thread per 30 minutes, so a back-and-forth doesn't flood the bell.
  const slot = Math.floor(now.getTime() / 1_800_000);
  await addNotice(db, th.other, { kind: "trade", title: "Trade Message", body: `${name}: ${[...body].slice(0, 90).join("")}`, href: "/friends?tab=trades&thread=" + th.first.id, dedupeKey: `trade-msg:${th.first.id}:${slot}` });
  return { id: m.id, ...(await tradeMessages(db, v, th.first.id, now)) };
}

/** Report a trade-chat message you received (Flagged queue, room "trade"). */
export async function reportTradeMessage(db: Db, v: TradeViewer, messageId: unknown, reason: unknown) {
  if (typeof messageId !== "string" || messageId.length > 64) throw new SocialError("bad_id", "Choose a message.");
  const m = await db.siteTradeMessage.findFirst({ where: { id: messageId, hiddenAt: null, senderId: { not: v.id } } });
  if (!m) throw new SocialError("gone", "That message is gone.", 404);
  await threadOf(db, v.id, m.threadId, new Date(0)); // must be one of the two traders
  const why = (REPORT_REASONS as readonly string[]).includes(reason as string) ? (reason as string) : "other";
  const recent = await db.siteChatFlag.count({ where: { source: "report", reporterId: v.id, createdAt: { gte: new Date(Date.now() - 3_600_000) } } });
  if (recent >= 20) throw new SocialError("slow_down", "You've sent a lot of reports. Staff will catch up soon.", 429);
  await db.siteChatFlag
    .create({ data: { source: "report", category: why, room: "trade", customerId: m.senderId, messageId: m.id, body: m.body, reporterId: v.id, reason: "Trade chat report" } })
    .catch((e) => {
      if ((e as { code?: string }).code !== "P2002") throw e;
    });
  return { reported: true };
}

/** Unread trade-chat messages (Trades tab badge). */
export const unreadTradeMessages = async (db: Db, me: string) => {
  const mine = await db.siteTrade.findMany({ where: { OR: [{ fromId: me }, { toId: me }], threadId: null }, select: { id: true }, orderBy: { createdAt: "desc" }, take: 200 });
  return mine.length ? db.siteTradeMessage.count({ where: { threadId: { in: mine.map((t) => t.id) }, senderId: { not: me }, readAt: null, hiddenAt: null } }) : 0;
};

// ---------- Staff ----------

/** Staff list of trades with both emails (Card Broker / staff page). */
export async function staffTrades(db: Db, opts: { q?: string; status?: string; limit?: number } = {}) {
  const where: Prisma.SiteTradeWhereInput = {};
  if (opts.status && Object.keys(STATUS_LABEL).includes(opts.status)) where.status = opts.status;
  const q = (opts.q ?? "").trim().toLowerCase();
  if (q) {
    const people = await db.siteCustomer.findMany({ where: { OR: [{ email: { contains: q } }, { usernameKey: { contains: q.replace(/_/g, "") } }] }, select: { id: true }, take: 200 });
    const pid = people.map((p) => p.id);
    where.OR = [{ id: q }, { fromId: { in: pid } }, { toId: { in: pid } }];
  }
  const rows = await db.siteTrade.findMany({ where, orderBy: { createdAt: "desc" }, take: Math.min(Math.max(opts.limit ?? 100, 1), 300) });
  const ids = [...new Set(rows.flatMap((t) => [t.fromId, t.toId]))];
  const who = new Map((await db.siteCustomer.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, username: true } })).map((c) => [c.id, c]));
  const cids = [...new Set(rows.flatMap((t) => [...t.fromCopyIds, ...t.toCopyIds]))];
  const copies = new Map((cids.length ? await db.siteCopy.findMany({ where: { id: { in: cids } }, select: { id: true, title: true, status: true, ownerId: true, retailBits: true } }) : []).map((c) => [c.id, c]));
  const card = (id: string) => { const c = copies.get(id); return { id, title: c?.title ?? id, status: c?.status ?? "?", ownerId: c?.ownerId ?? null, retailBits: c?.retailBits ?? null }; };
  return rows.map((t) => ({
    id: t.id,
    status: t.status,
    reason: t.reason,
    createdAt: t.createdAt.toISOString(),
    decidedAt: t.decidedAt?.toISOString() ?? null,
    from: { id: t.fromId, email: who.get(t.fromId)?.email ?? null, username: who.get(t.fromId)?.username ?? null, cards: t.fromCopyIds.map(card) },
    to: { id: t.toId, email: who.get(t.toId)?.email ?? null, username: who.get(t.toId)?.username ?? null, cards: t.toCopyIds.map(card) },
  }));
}

/** Staff: approve (the cards swap now) or decline a trade that is waiting for a check. */
export async function staffDecideTrade(db: Db, actor: string, tradeId: unknown, decision: "approve" | "decline", reason?: unknown, opts: { env?: NodeJS.ProcessEnv; now?: Date } = {}) {
  const env = opts.env ?? process.env;
  const now = opts.now ?? new Date();
  if (typeof tradeId !== "string" || tradeId.length > 64) throw new SocialError("bad_id", "Choose a trade.");
  const why = String(reason ?? "").trim().slice(0, 200);
  return db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM "SiteTrade" WHERE id = ${tradeId} FOR UPDATE`;
      const t = await tx.siteTrade.findUnique({ where: { id: tradeId } });
      if (!t) throw new SocialError("not_found", "No such trade.", 404);
      if (t.status !== "review") throw new SocialError("closed", "This trade isn't waiting for a check any more.", 409);
      const note = `${decision === "approve" ? "approved" : "declined"} by staff ${actor}${why ? ": " + why : ""}`.slice(0, 300);
      if (decision === "approve") {
        await assertTrader(tx, t.fromId, "them");
        await assertTrader(tx, t.toId, "them");
        await swapCards(tx, t, now, env);
      }
      await tx.siteTrade.update({ where: { id: t.id }, data: { status: decision === "approve" ? "completed" : "declined", reason: note, decidedAt: now } });
      for (const id of [t.fromId, t.toId])
        await addNotice(tx, id, decision === "approve"
          ? { kind: "trade", title: "Trade Complete", body: "Your trade has been checked and the cards are in your vault.", href: "/friends?tab=trades", dedupeKey: "trade-checked:" + t.id }
          : { kind: "trade", title: "Trade Not Approved", body: "Cardbit didn't approve one of your trades. Your cards never left your vault. Questions? Email Support@cardbit.com.", href: "/friends?tab=trades", dedupeKey: "trade-checked:" + t.id });
      return { status: decision === "approve" ? "completed" as const : "declined" as const };
    },
    { timeout: 15_000 },
  );
}

/** Staff: undo a completed trade (cards go back to who gave them). Only while every card is still VAULTED with its new owner. */
export async function staffUndoTrade(db: Db, actor: string, tradeId: unknown, reason: unknown, now = new Date()) {
  if (typeof tradeId !== "string" || tradeId.length > 64) throw new SocialError("bad_id", "Choose a trade.");
  const why = String(reason ?? "").trim().slice(0, 200) || "staff undo";
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "SiteTrade" WHERE id = ${tradeId} FOR UPDATE`;
    const t = await tx.siteTrade.findUnique({ where: { id: tradeId } });
    if (!t) throw new SocialError("not_found", "No such trade.", 404);
    if (t.status !== "completed") throw new SocialError("closed", "Only a completed trade can be undone.", 409);
    const all = [...t.fromCopyIds, ...t.toCopyIds].sort();
    await tx.$queryRaw`SELECT id FROM "SiteCopy" WHERE id = ANY(${all}::text[]) ORDER BY id FOR UPDATE`;
    const back = async (ids: string[], holder: string, owner: string) => {
      for (const id of ids) {
        const n = await tx.siteCopy.updateMany({ where: { id, ownerId: holder, status: "VAULTED" }, data: { ownerId: owner } });
        if (n.count !== 1) throw new SocialError("moved", "A card from this trade already left the vault (sold back, shipping or traded again). Undo the later step first or use Adjust Balance.", 409);
        await tx.siteCopyEvent.create({ data: { copyId: id, fromStatus: "VAULTED", toStatus: "VAULTED", actor: `staff:${actor}`.slice(0, 190), reason: `trade ${t.id} undone: ${why}`.slice(0, 300) } });
      }
    };
    await back(t.fromCopyIds, t.toId, t.fromId);
    await back(t.toCopyIds, t.fromId, t.toId);
    await tx.siteTrade.update({ where: { id: t.id }, data: { status: "reversed", reason: `staff ${actor}: ${why}`.slice(0, 300), decidedAt: now } });
    for (const id of [t.fromId, t.toId])
      await addNotice(tx, id, { kind: "trade", title: "Trade Reversed", body: "Cardbit support reversed one of your trades. The cards went back to their original vaults.", href: "/friends?tab=trades", dedupeKey: "trade-undo:" + t.id });
    return { status: "reversed" };
  });
}
