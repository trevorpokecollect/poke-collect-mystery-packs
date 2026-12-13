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
// - History: every trade row stays (completed, declined, cancelled, expired, failed, reversed), and each moved card
//   gets a SiteCopyEvent. Staff can undo a completed trade while every card is still in its new owner's vault.
import type { Prisma, PrismaClient, SiteCopy } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { EXCLUDED_STATES, type GeoLookup } from "../../region.server";
import { assertNotPaused, PlayPaused } from "../../play/limits.server";
import { ageConfirmed } from "../../../lib/cardbit-age.server";
import { SITE_SHOP } from "../../rewards/rewards.server";
import { addNotice } from "../notices.server";
import { registerCopies } from "../dex.server";
import { blockedBetween, otherOf, SocialError } from "./friends.server";
import { alias } from "./usernames.server";
import { openTradeCardIds, paidCollector } from "./binders.server";
import { priceKey } from "../../core/stock.server";

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;
export const MAX_CARDS_PER_SIDE = 10;
export const MAX_OPEN_OFFERS = 10;
export const OFFERS_PER_DAY = 30;
export const OFFER_HOURS = 72;
export const tradeHoldHours = (env: NodeJS.ProcessEnv = process.env) => {
  const n = Number(env.SITE_TRADE_HOLD_HOURS);
  return Number.isFinite(n) && n >= 0 ? n : 72;
};
const HOUR = 3_600_000;

export type TradeViewer = { id: string; email: string | null; frozenAt: Date | null; closedAt?: Date | null; riskStatus?: string | null };

// ---------- Eligibility ----------

async function assertTrader(db: Db | Tx, id: string, who: "you" | "them") {
  const c = await db.siteCustomer.findUnique({ where: { id }, select: { frozenAt: true, closedAt: true, riskStatus: true, username: true } });
  const you = who === "you";
  if (!c || c.closedAt) throw new SocialError("unavailable", you ? "Sign In to trade." : "This collector can't trade right now.", 403);
  if (c.frozenAt) throw new SocialError("on_hold", you ? "This account is on hold. Contact Support@cardbit.com." : "This collector can't trade right now.", 403);
  if (c.riskStatus === "review") throw new SocialError("review", you ? "Trading is paused on your account while we check a recent purchase. Contact Support@cardbit.com." : "This collector can't trade right now.", 403);
  if (!c.username) throw new SocialError("username", you ? "Pick a username first." : "This collector can't trade right now.", 403);
  try {
    await assertNotPaused(db as Db, id);
  } catch (e) {
    if (e instanceof PlayPaused) throw new SocialError("paused", you ? "Trading is paused during your break." : "This collector can't trade right now.", 403);
    throw e;
  }
  if (!(await ageConfirmed(db as Db, SITE_SHOP, id))) throw new SocialError("age", you ? "Confirm you're 18 or older to trade." : "This collector can't trade right now.", 403);
  // Excluded states: the state on their latest top-up.
  const last = await db.siteTopup.findFirst({ where: { customerId: id }, orderBy: { createdAt: "desc" }, select: { billingState: true } });
  if (last && (EXCLUDED_STATES as readonly string[]).includes(last.billingState.toUpperCase()))
    throw new SocialError("region", you ? "Trading isn't available in your state." : "This collector can't trade right now.", 403);
}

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

/**
 * Cardbit's current standard Sell Back offer (Cardbits) per copy, as a value reference on trade sheets (Trevor, Dec 1
 * 2026: "include the buyback prices on the trade sheets so people have reference of value when trading"). Same base
 * offer the vault uses, without any Pack Pass bonus so both sides see the same number. null = no current offer (or
 * an offer above the selling price, which the vault refuses too). Never retail or market values.
 */
async function sellBackOffers(db: Db | Tx, copies: { id: string; printingKey: string; condition: string; retailBits: number | null }[]) {
  const keys = [...new Set(copies.map((c) => priceKey(c.printingKey, c.condition)))];
  const prices = new Map((keys.length ? await db.sitePrice.findMany({ where: { printingKey: { in: keys } }, select: { printingKey: true, retailBits: true, buybackBits: true } }) : []).map((r) => [r.printingKey, r]));
  const out = new Map<string, number | null>();
  for (const c of copies) {
    const p = prices.get(priceKey(c.printingKey, c.condition));
    const base = p?.buybackBits ?? null;
    const retail = c.retailBits ?? p?.retailBits ?? null;
    out.set(c.id, base && base > 0 && !(retail != null && base > retail) ? base : null);
  }
  return out;
}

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
        image: c.image,
        tier: c.pulledTier,
        kind: c.kind,
        tradable: !held,
        holdUntil: held ? until.toISOString() : null,
        note: held ? "Trade Hold" : null,
        sellBack: offers.get(c.id) ?? null,
      };
    });
}

/** Your tradable cards and your friend's, for the trade builder. */
export async function tradeBuilder(db: Db, v: TradeViewer, friendId: unknown, env: NodeJS.ProcessEnv = process.env, now = new Date()) {
  await assertTrader(db, v.id, "you");
  const pt = await party(db, v.id, friendId);
  const other = pt.other;
  const them = await db.siteCustomer.findUnique({ where: { id: other }, select: { username: true } });
  const [mine, all] = await Promise.all([cardsOf(db, v.id, now, env), cardsOf(db, other, now, env)]);
  const offered = pt.open ? await openTradeCardIds(db, other) : null;
  const theirs = offered ? all.filter((c) => offered.has(c.id)) : all;
  return { friend: { id: pt.handle, name: them?.username ?? alias(other), open: pt.open }, mine, theirs, holdHours: tradeHoldHours(env), maxPerSide: MAX_CARDS_PER_SIDE };
}

const cleanIds = (raw: unknown) => {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 64))];
};

// ---------- Propose ----------

export async function proposeTrade(
  db: Db,
  v: TradeViewer,
  input: { friendId?: unknown; give?: unknown; get?: unknown; requestId?: unknown },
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
  if (pt.open) {
    const offered = await openTradeCardIds(db, other);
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
      const t = await tx.siteTrade.create({
        data: { fromId: v.id, toId: other, friendId: pt.key, fromCopyIds: give, toCopyIds: get, requestKey, createdAt: now, expiresAt: new Date(now.getTime() + OFFER_HOURS * HOUR) },
      });
      const me = await tx.siteCustomer.findUnique({ where: { id: v.id }, select: { username: true } });
      await addNotice(tx, other, { kind: "trade", title: "New Trade Offer", body: `${me?.username ?? alias(v.id)} offered ${give.length} card${give.length === 1 ? "" : "s"} for ${get.length} of yours.`, href: "/friends?tab=trades", dedupeKey: "trade-offer:" + t.id });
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
  try {
    return await db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "SiteTrade" WHERE id = ${tradeId} FOR UPDATE`;
        const t = await tx.siteTrade.findUnique({ where: { id: tradeId } });
        if (!t || t.toId !== v.id) throw new SocialError("not_found", "That offer is gone.", 404);
        if (t.status === "completed") return { status: "completed" as const, replay: true };
        if (t.status !== "pending") throw new SocialError("closed", "That offer is no longer open.", 409);
        if (t.expiresAt <= now) {
          await tx.siteTrade.update({ where: { id: t.id }, data: { status: "expired", decidedAt: now } });
          return { status: "expired" as const, replay: false };
        }
        await assertTrader(tx, t.toId, "you");
        await assertTrader(tx, t.fromId, "them");
        if (t.friendId.startsWith("open:")) await openParty(tx, v.id, t.fromId);
        else await friendship(tx, v.id, t.friendId);
        const all = [...t.fromCopyIds, ...t.toCopyIds].sort();
        // Lock every card row in a fixed order (no deadlocks with another trade on the same cards).
        await tx.$queryRaw`SELECT id FROM "SiteCopy" WHERE id = ANY(${all}::text[]) ORDER BY id FOR UPDATE`;
        const [give, get] = await Promise.all([cardsOf(tx, t.fromId, now, env, t.fromCopyIds), cardsOf(tx, t.toId, now, env, t.toCopyIds)]);
        const missing = t.fromCopyIds.some((id) => !give.some((c) => c.id === id && c.tradable)) || t.toCopyIds.some((id) => !get.some((c) => c.id === id && c.tradable));
        if (missing) throw new TradeFailed("unavailable", "A card in this offer is no longer available, so the trade can't happen.", 409);
        await moveCards(tx, t.fromCopyIds, t.fromId, t.toId, `trade ${t.id}`);
        await moveCards(tx, t.toCopyIds, t.toId, t.fromId, `trade ${t.id}`);
        await tx.siteTrade.update({ where: { id: t.id }, data: { status: "completed", decidedAt: now } });
        // Any other open offer that used one of these cards can't happen any more.
        await tx.siteTrade.updateMany({ where: { status: "pending", id: { not: t.id }, OR: [{ fromCopyIds: { hasSome: all } }, { toCopyIds: { hasSome: all } }] }, data: { status: "cancelled", reason: "card_traded", decidedAt: now } });
        const movedIn = await tx.siteCopy.findMany({ where: { id: { in: all } }, select: { id: true, name: true, ownerId: true } });
        await registerCopies(tx, t.fromId, movedIn.filter((c) => c.ownerId === t.fromId));
        await registerCopies(tx, t.toId, movedIn.filter((c) => c.ownerId === t.toId));
        const name = (await tx.siteCustomer.findUnique({ where: { id: v.id }, select: { username: true } }))?.username ?? alias(v.id);
        await addNotice(tx, t.fromId, { kind: "trade", title: "Trade Complete", body: `${name} accepted your trade. The cards are in your vault.`, href: "/friends?tab=trades", dedupeKey: "trade-done:" + t.id });
        return { status: "completed" as const, replay: false };
      },
      { timeout: 15_000 },
    );
  } catch (e) {
    if (e instanceof TradeFailed) {
      await db.siteTrade.updateMany({ where: { id: tradeId, status: "pending" }, data: { status: "failed", reason: e.code, decidedAt: now } });
    }
    throw e;
  }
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
  const where = action === "decline" ? { id: tradeId, toId: v.id, status: "pending" } : { id: tradeId, fromId: v.id, status: "pending" };
  const t = await db.siteTrade.findFirst({ where });
  if (!t) throw new SocialError("closed", "That offer is no longer open.", 409);
  const n = await db.siteTrade.updateMany({ where, data: { status: action === "decline" ? "declined" : "cancelled", decidedAt: now } });
  if (!n.count) throw new SocialError("closed", "That offer is no longer open.", 409);
  if (action === "decline") {
    const name = (await db.siteCustomer.findUnique({ where: { id: v.id }, select: { username: true } }))?.username ?? alias(v.id);
    await addNotice(db, t.fromId, { kind: "trade", title: "Trade Declined", body: `${name} declined your trade offer.`, href: "/friends?tab=trades", dedupeKey: "trade-declined:" + t.id });
  }
  return { status: action === "decline" ? "declined" : "cancelled" };
}

/** Close offers whose 72 hours ran out (called lazily whenever trades are listed). */
export async function expireTrades(db: Db | Tx, now = new Date()) {
  const r = await db.siteTrade.updateMany({ where: { status: "pending", expiresAt: { lte: now } }, data: { status: "expired", decidedAt: now } });
  return r.count;
}

// ---------- Lists ----------

const STATUS_LABEL: Record<string, string> = { pending: "Waiting", completed: "Completed", declined: "Declined", cancelled: "Cancelled", expired: "Expired", failed: "Couldn't Complete", reversed: "Reversed by Cardbit" };

/** The customer's trades: incoming and outgoing offers plus history (newest first), with current Sell Back offers. */
export async function tradesView(db: Db, v: TradeViewer, now = new Date()) {
  await expireTrades(db, now);
  const rows = await db.siteTrade.findMany({ where: { OR: [{ fromId: v.id }, { toId: v.id }] }, orderBy: { createdAt: "desc" }, take: 100 });
  const ids = [...new Set(rows.flatMap((t) => [...t.fromCopyIds, ...t.toCopyIds]))];
  const copies = ids.length ? await db.siteCopy.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, setName: true, number: true, condition: true, image: true, pulledTier: true, status: true, ownerId: true, printingKey: true, retailBits: true } }) : [];
  const offers = await sellBackOffers(db, copies);
  const people = [...new Set(rows.map((t) => (t.fromId === v.id ? t.toId : t.fromId)))];
  const names = new Map((await db.siteCustomer.findMany({ where: { id: { in: people } }, select: { id: true, username: true } })).map((c) => [c.id, c.username]));
  const tile = (id: string, owner: string, pending: boolean) => {
    const c = copies.find((x) => x.id === id);
    if (!c) return { name: "Card", set: "", number: "", condition: "", image: null, tier: null, available: false, sellBack: null };
    return { name: c.name, set: c.setName, number: c.number, condition: c.condition, image: c.image, tier: c.pulledTier, available: !pending || (c.ownerId === owner && c.status === "VAULTED"), sellBack: offers.get(c.id) ?? null };
  };
  const list = rows.map((t) => {
    const mineSent = t.fromId === v.id;
    const other = mineSent ? t.toId : t.fromId;
    const pending = t.status === "pending";
    return {
      id: t.id,
      direction: mineSent ? "sent" : "received",
      with: names.get(other) ?? alias(other),
      friendId: t.friendId,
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
    outgoing: list.filter((t) => t.status === "pending" && t.direction === "sent"),
    history: list.filter((t) => t.status !== "pending"),
  };
}

export const openTradeCount = (db: Db, me: string, now = new Date()) => db.siteTrade.count({ where: { toId: me, status: "pending", expiresAt: { gt: now } } });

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
