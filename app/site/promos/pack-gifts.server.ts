// Gift Packs (Trevor, Dec 12 2026: "We can do gift packs").
//
// A member buys one pack for a friend with Cardbits from their own balance. The friend gets a private link
// (cardbit.com/gift/<token>), by email if the buyer typed one and always as a link the buyer can text or share. The
// friend signs in or creates a free account and opens the pack right there; it plays like any other opening.
//
// Rules:
// - One gift = one paid pack = at most one opening. The buyer's PACK ledger row (ref = gift id) is the payment; the
//   friend's opening carries the pack's price with no second charge. A replayed Send or Open never charges or draws twice.
// - The pack is drawn from the live pool when the friend opens it (the same fair draw as any pack), so nothing is
//   held back from other collectors while a gift waits. If that pack has sold out or ended by then, the friend picks
//   any pack on sale at or under the gift's price; Cardbits left over go back to the buyer.
// - Unopened after GIFT_PACK_DAYS: the Cardbits go back to the buyer. The buyer can also cancel an unopened gift.
//   Returns are a positive PACK ledger row (ref = gift id), so they read as the pack payment undone, not a cash refund.
// - Sending needs a first top-up (paid Cardbits), 18+, no break or self-exclusion, and is counted in the buyer's
//   spending limits. At most MAX_OPEN unopened gifts per buyer. A buyer can't open their own gift.
// - Opening needs 18+, no break, and the same state check as the free Welcome Pack (excluded states can't open).
//   The friend's cards are theirs like any pull: Sell Back follows the normal Locked Cardbits rule until their first
//   top-up, and shipping follows the normal rules.
// - Dec 13 2026 (Trevor): gifting lives in Friends. Each gift goes one of three ways, picked on the send page:
//   "friend" (a Cardbit friend: recipientId is set, they get a bell notice and an email to their account, and ONLY
//   they can open it), "email" (we email the link to the address typed), or "link" (the buyer texts/shares it).
// - The link carries the buyer's invite code: a new friend who later tops up $20+ is a normal referral (the referral
//   checks, holds and linked-account rules all still apply).
import { isBlend } from "../store/blend";
import { listedCopies } from "../store/list-read.server";
import { drawsFromList, listMode } from "../store/pick-list";
import { randomInt } from "node:crypto";
import type { Prisma, PrismaClient, SitePackGift } from "@prisma/client";
import { applyLedger, balanceOf, InsufficientCardbits } from "../core/ledger.server";
import { onceAcrossCopies } from "../core/lease.server";
import { packEnded } from "../core/restock.server";
import { forget } from "../core/memo.server";
import { AGE_REQUIRED, ageConfirmed } from "../../lib/cardbit-age.server";
import { LimitReached, PlayPaused, assertNotPaused, assertWithinLimits } from "../play/limits.server";
import { CATALOG_KEY, SITE_SHOP_KEY, StoreError, anyPack, assertUnderHardStop, lockKey, lockedPool, openOnePack, openablePack } from "../store/store.server";
import { activeTier } from "../play/subscriptions.server";
import { staffEmails } from "../shipping/staff.server";
import { hasFirstPurchase } from "./promos.server";
import { ALPHABET } from "./redeem-codes.server";
import { addNotice } from "../engage/notices.server";
import { blockedBetween, otherOf } from "../engage/social/friends.server";

type Tx = Prisma.TransactionClient;

export const GIFT_PACK_DAYS = 30;
export const MAX_OPEN = 10;
export const GIFT_PACK_MESSAGE_MAX = 200;

export const packGiftsOn = (env: Record<string, string | undefined> = process.env) => env.SITE_GIFT_PACKS !== "off";

export class PackGiftError extends Error {
  constructor(readonly code: string, message: string, readonly status = 409) {
    super(message);
    this.name = "PackGiftError";
  }
}

export function newGiftToken() {
  return Array.from({ length: 24 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
}
export const isGiftToken = (raw: unknown) => typeof raw === "string" && /^[A-Z0-9]{24}$/.test(raw);

const clean = (raw: unknown, max: number) =>
  String(raw ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export type PackGiftSendTo = "friend" | "email" | "link";
export type PackGiftInput = {
  packId: string;
  sendTo: PackGiftSendTo;
  friendId: string | null; // SiteFriend.id (the friendship row), for sendTo "friend"
  priceBits: number; // the price the buyer saw (a changed price asks them to review again)
  fromName: string;
  recipientName: string | null;
  recipientEmail: string | null;
  message: string | null;
  requestId: string;
};

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

/** Checks the gift form: who it goes to is always explicit (a friend, an email, or a link the buyer shares). */
export function parsePackGiftForm(fd: { get(name: string): unknown }): PackGiftInput {
  const packId = clean(fd.get("pack"), 60);
  if (!packId) throw new PackGiftError("invalid", "Choose a Pack to Gift.", 400);
  const priceBits = Number(fd.get("price"));
  if (!Number.isSafeInteger(priceBits) || priceBits <= 0) throw new PackGiftError("invalid", "Choose a Pack to Gift.", 400);
  const fromName = clean(fd.get("from_name"), 40);
  if (!fromName) throw new PackGiftError("invalid", "Enter Your Name So They Know Who It's From.", 400);
  const rawTo = String(fd.get("send_to") ?? "");
  const sendTo: PackGiftSendTo = rawTo === "friend" || rawTo === "email" || rawTo === "link" ? rawTo : "link";
  const friendId = sendTo === "friend" ? clean(fd.get("friend"), 40) : "";
  if (sendTo === "friend" && !/^[a-z0-9]{10,40}$/i.test(friendId)) throw new PackGiftError("invalid", "Choose the Friend You're Sending It To.", 400);
  const rawEmail = sendTo === "email" ? clean(fd.get("recipient_email"), 200).toLowerCase() : "";
  if (sendTo === "email" && !EMAIL.test(rawEmail)) throw new PackGiftError("invalid", rawEmail ? "Check Their Email Address." : "Enter Their Email So We Can Send It.", 400);
  const requestId = String(fd.get("request_id") ?? "");
  if (!UUID.test(requestId)) throw new PackGiftError("invalid", "Review This Gift Again.", 400);
  return {
    packId,
    sendTo,
    friendId: friendId || null,
    priceBits,
    fromName,
    recipientName: sendTo === "friend" ? null : clean(fd.get(sendTo === "link" ? "recipient_name_link" : "recipient_name"), 40) || null,
    recipientEmail: rawEmail || null,
    message: clean(fd.get("message"), GIFT_PACK_MESSAGE_MAX) || null,
    requestId,
  };
}

/**
 * Sending moves value to another account, so it always needs a paid first purchase (a credited top-up or a paid Pack
 * Pass month), even if the Top-Up Lock switch is turned off. Staff accounts can send for testing.
 */
export async function canSendPackGifts(db: PrismaClient, customer: { id: string; email: string }) {
  if (staffEmails().has(customer.email.trim().toLowerCase())) return true;
  if (await hasFirstPurchase(db, customer.id)) return true;
  return !!(await activeTier(db, customer.id).catch(() => null));
}

type Buyer = { id: string; email: string; frozenAt: Date | null; closedAt: Date | null };

async function guardPlay(fn: () => Promise<void>) {
  try {
    await fn();
  } catch (e) {
    if (e instanceof PlayPaused || e instanceof LimitReached) throw new PackGiftError(e.code, e.message, 403);
    throw e;
  }
}

/** Sends a gift: charges the buyer the pack's price once and makes the link. Replays return the same gift. */
export async function sendPackGift(db: PrismaClient, buyer: Buyer, g: PackGiftInput, now = new Date()): Promise<{ gift: SitePackGift; replay: boolean }> {
  if (!packGiftsOn()) throw new PackGiftError("off", "Gift Packs Aren't Available Right Now.", 404);
  if (buyer.frozenAt || buyer.closedAt) throw new PackGiftError("account_frozen", "This account is on hold. Contact Support@cardbit.com.", 403);
  const requestKey = `${buyer.id}:${g.requestId}`;
  const prior = await db.sitePackGift.findUnique({ where: { requestKey } });
  if (prior) return { gift: prior, replay: true };
  if (!(await ageConfirmed(db, SITE_SHOP_KEY, buyer.id))) throw new PackGiftError(AGE_REQUIRED.code, AGE_REQUIRED.error, 403);
  // Gifts are paid from Cardbits, so they need a first top-up like the other Locked features (free Cardbits alone can't
  // be sent to another account).
  if (!(await canSendPackGifts(db, buyer))) throw new PackGiftError("topup_required", "Gift Packs Unlock With Your First Top-Up.", 403);
  return db.$transaction(
    async (tx) => {
      await lockKey(tx, `site-customer:${buyer.id}`);
      const again = await tx.sitePackGift.findUnique({ where: { requestKey } });
      if (again) return { gift: again, replay: true };
      await guardPlay(() => assertNotPaused(tx, buyer.id));
      const friend = g.sendTo === "friend" ? await giftFriend(tx, buyer.id, g.friendId) : null;
      const pack = await openablePack(tx, g.packId, buyer.email);
      // Shared-pool packs (Dec 14 2026) aren't giftable yet: a gift opens later from one pool, a blend draws from several.
      if (!pack || pack.kind !== "pack" || !pack.active || (isBlend(pack.id) && listMode(pack.id) !== "on")) throw new PackGiftError("not_found", "This Pack Can't Be Gifted Right Now.", 404);
      if (packEnded(pack, now)) throw new PackGiftError("pack_ended", "This Limited Pack Has Ended.", 410);
      if (pack.priceBits !== g.priceBits) throw new PackGiftError("catalog_changed", "The Pack Price Changed. Review It Again.");
      const pool = await giftPool(tx, pack.id);
      if (!anyPack(pool, pack)) throw new PackGiftError("sold_out", "This Pack Has Sold Out. Choose Another One.");
      const open = await tx.sitePackGift.count({ where: { buyerId: buyer.id, status: "ACTIVE" } });
      if (open >= MAX_OPEN) throw new PackGiftError("too_many", `You Have ${MAX_OPEN} Gifts Waiting to Be Opened. Cancel One or Wait for Your Friends to Open Them.`);
      await guardPlay(() => assertWithinLimits(tx, buyer.id, "spend", pack.priceBits));
      let token = newGiftToken();
      for (let i = 0; i < 3 && (await tx.sitePackGift.findUnique({ where: { token }, select: { id: true } })); i++) token = newGiftToken();
      const gift = await tx.sitePackGift.create({
        data: {
          token,
          requestKey,
          buyerId: buyer.id,
          packId: pack.id,
          priceBits: pack.priceBits,
          fromName: g.fromName,
          recipientName: friend ? friend.name : g.recipientName,
          recipientEmail: friend ? null : g.recipientEmail,
          recipientId: friend?.id ?? null,
          message: g.message,
          expiresAt: new Date(now.getTime() + GIFT_PACK_DAYS * 86_400_000),
        },
      });
      try {
        await applyLedger(tx, {
          customerId: buyer.id,
          delta: -pack.priceBits,
          kind: "PACK",
          idempotencyKey: `pack-gift:${gift.id}`,
          ref: gift.id,
          note: `Gift Pack: ${pack.title}${friend ? ` for ${friend.name}` : g.recipientName ? ` for ${g.recipientName}` : ""}`.slice(0, 190),
        });
      } catch (e) {
        if (e instanceof InsufficientCardbits) throw new PackGiftError("insufficient_bits", "Add Cardbits Before Sending This Gift.");
        throw e;
      }
      if (friend)
        await addNotice(tx, friend.id, {
          kind: "gift",
          title: `${g.fromName} Sent You a Pack!`,
          body: `Your ${pack.title} gift is waiting. Open it within ${GIFT_PACK_DAYS} days.`,
          href: `/gift/${gift.token}`,
          dedupeKey: `pack-gift:${gift.id}`,
          at: now,
        });
      return { gift, replay: false };
    },
    { timeout: 15_000 },
  );
}

/**
 * The friend on the other side of one of the buyer's friendships (by SiteFriend.id, never a customer id from the
 * form). Must be an accepted friendship, not blocked either way, with an open account and a username.
 */
async function giftFriend(tx: Tx, buyerId: string, friendId: string | null) {
  const row = friendId ? await tx.siteFriend.findUnique({ where: { id: friendId } }) : null;
  if (!row || row.status !== "accepted" || (row.aId !== buyerId && row.bId !== buyerId)) throw new PackGiftError("not_friend", "Pick One of Your Friends to Send It To.", 404);
  const id = otherOf(row, buyerId);
  if (await blockedBetween(tx, buyerId, id)) throw new PackGiftError("not_friend", "You Can't Send a Gift to This Collector.", 403);
  const c = await tx.siteCustomer.findUnique({ where: { id }, select: { id: true, username: true, closedAt: true, frozenAt: true } });
  if (!c || c.closedAt || c.frozenAt || !c.username) throw new PackGiftError("not_friend", "This Friend Can't Receive Gifts Right Now.", 403);
  return { id: c.id, name: c.username };
}

/** What the gift page shows. Null for an unknown link. */
export async function previewPackGift(db: PrismaClient, token: unknown) {
  if (!isGiftToken(token)) return null;
  const g = await db.sitePackGift.findUnique({ where: { token: token as string } });
  if (!g) return null;
  const pack = await db.sitePack.findUnique({ where: { id: g.packId }, select: { id: true, title: true, priceBits: true, active: true, cardsPerPack: true, style: true, limitedUntil: true, limitedEnds: true } });
  return { gift: g, pack };
}

/** The cards a gifted pack would draw from now: its own pool, or its published list. */
const giftPool = async (db: Tx | PrismaClient, packId: string) =>
  listMode(packId) === "on" ? listedCopies(db, packId) : db.siteCopy.findMany({ where: { packId, status: "POOLED" }, select: { printingKey: true, language: true } });

/** Packs the friend may open instead when the gifted one is gone: on sale, in stock, at or under the gift's price. */
export async function giftSwapChoices(db: PrismaClient, priceBits: number, now = new Date()) {
  const packs = await db.sitePack.findMany({ where: { active: true, kind: "pack", priceBits: { gt: 0, lte: priceBits } }, orderBy: { sortOrder: "asc" } });
  const out: typeof packs = [];
  for (const p of packs) {
    if (packEnded(p, now) || (isBlend(p.id) && listMode(p.id) !== "on")) continue;
    const pool = await giftPool(db, p.id);
    if (anyPack(pool, p)) out.push(p);
  }
  return out;
}

/** Whether the gifted pack itself can be opened right now. */
export async function giftedPackOpen(db: PrismaClient, packId: string, now = new Date()) {
  const p = await db.sitePack.findFirst({ where: { id: packId, active: true } });
  if (!p || packEnded(p, now)) return false;
  return anyPack(await giftPool(db, p.id), p);
}

type Opener = { id: string; email: string; frozenAt: Date | null; closedAt: Date | null };

/**
 * The friend opens the gift. `choice` = another pack id when the gifted pack can't be opened (at or under the gift's
 * price). Returns the opening id; opening it again (refresh, double tap) returns the same opening.
 */
export async function openPackGift(db: PrismaClient, opener: Opener, token: unknown, choice?: string | null, now = new Date()): Promise<{ openingId: string; replay: boolean; returnedBits: number }> {
  if (!isGiftToken(token)) throw new PackGiftError("not_found", "This Gift Link Isn't Valid.", 404);
  if (opener.frozenAt || opener.closedAt) throw new PackGiftError("account_frozen", "This account is on hold. Contact Support@cardbit.com.", 403);
  const peek = await db.sitePackGift.findUnique({ where: { token: token as string } });
  if (!peek) throw new PackGiftError("not_found", "This Gift Link Isn't Valid.", 404);
  if (peek.status === "OPENED" && peek.claimedBy === opener.id && peek.openingId) return { openingId: peek.openingId, replay: true, returnedBits: 0 };
  if (!(await ageConfirmed(db, SITE_SHOP_KEY, opener.id))) throw new PackGiftError(AGE_REQUIRED.code, AGE_REQUIRED.error, 403);
  const result = await db.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "SitePackGift" WHERE token = ${token as string} FOR UPDATE`;
      const g = await tx.sitePackGift.findUniqueOrThrow({ where: { id: rows[0].id } });
      if (g.status === "OPENED") {
        if (g.claimedBy === opener.id && g.openingId) return { openingId: g.openingId, replay: true, returnedBits: 0 };
        throw new PackGiftError("already_opened", "This Gift Has Already Been Opened.");
      }
      if (g.status === "CANCELED") throw new PackGiftError("canceled", "The Sender Canceled This Gift.");
      if (g.status === "EXPIRED" || g.expiresAt <= now) throw new PackGiftError("expired", "This Gift Expired and the Cardbits Went Back to the Sender.");
      if (g.buyerId === opener.id) throw new PackGiftError("own_gift", g.recipientId ? `This Is a Gift You Sent to ${g.recipientName ?? "a Friend"}. It's Waiting in Their Account.` : "This Is a Gift You Sent. Share the Link With Your Friend So They Can Open It.");
      if (g.recipientId && g.recipientId !== opener.id) throw new PackGiftError("not_yours", `This Gift Is for ${g.recipientName ?? "Another Collector"}. Only Their Account Can Open It.`, 403);
      await lockKey(tx, `site-customer:${opener.id}`);
      await guardPlay(() => assertNotPaused(tx, opener.id));
      const packId = choice && choice !== g.packId ? choice : g.packId;
      const row = await tx.sitePack.findFirst({ where: { id: packId, active: true, kind: "pack" } });
      const pack = row && { ...row, list: drawsFromList(row.id, false) }; // list packs (Dec 23 2026) draw from their published list
      if (!pack || packEnded(pack, now)) throw new PackGiftError(packId === g.packId ? "gift_pack_gone" : "not_found", packId === g.packId ? "This Pack Isn't on Sale Right Now. Pick Another Pack Below." : "That Pack Isn't Available. Pick Another One.");
      // The gifted pack is honored even if its price went up; another pack must fit in what the buyer paid.
      if (packId !== g.packId && pack.priceBits > g.priceBits) throw new PackGiftError("too_pricey", "Pick a Pack at or Under the Gift's Price.");
      const valueBits = Math.min(pack.priceBits, g.priceBits);
      const pool = await lockedPool(tx, pack);
      if (!anyPack(pool, pack)) throw new PackGiftError(packId === g.packId ? "gift_pack_gone" : "sold_out", packId === g.packId ? "This Pack Just Sold Out. Pick Another Pack Below." : "That Pack Just Sold Out. Pick Another One.");
      // EV hard stop (Dec 16 2026): the gift waits (nothing is used up) while the pack restocks.
      try {
        await assertUnderHardStop(tx, pack, pool);
      } catch (e) {
        if (e instanceof StoreError && e.code === "restocking") throw new PackGiftError("restocking", "This Pack Is Restocking. Try Again in a Few Minutes, or Pick Another Pack Below.");
        throw e;
      }
      const one = await openOnePack(tx, opener.id, { ...pack, priceBits: valueBits, title: `Gift Pack: ${pack.title}` }, pool, false, async () => {}, { gift: true });
      const returnedBits = g.priceBits - valueBits;
      if (returnedBits > 0)
        await applyLedger(tx, { customerId: g.buyerId, delta: returnedBits, kind: "PACK", idempotencyKey: `pack-gift-change:${g.id}`, ref: g.id, note: "Gift Pack: Cardbits left over after your friend picked a lower-priced pack" });
      await tx.sitePackGift.update({
        where: { id: g.id },
        data: { status: "OPENED", claimedBy: opener.id, openedAt: now, openingId: one.openingId, openedPackId: pack.id, returnedBits: { increment: returnedBits } },
      });
      return { openingId: one.openingId, replay: false, returnedBits };
    },
    { timeout: 15_000 },
  );
  if (!result.replay) forget(CATALOG_KEY);
  return result;
}

async function returnGift(tx: Tx, g: SitePackGift, status: "CANCELED" | "EXPIRED", reason: string, now: Date) {
  const back = g.priceBits - g.returnedBits;
  if (back > 0)
    await applyLedger(tx, {
      customerId: g.buyerId,
      delta: back,
      kind: "PACK",
      idempotencyKey: `pack-gift-return:${g.id}`,
      ref: g.id,
      note: status === "CANCELED" ? "Gift Pack canceled: Cardbits returned" : `Gift Pack not opened in ${GIFT_PACK_DAYS} days: Cardbits returned`,
    });
  await tx.sitePackGift.update({ where: { id: g.id }, data: { status, endedAt: now, endReason: reason.slice(0, 300), returnedBits: { increment: Math.max(0, back) } } });
  return back;
}

/** The buyer cancels an unopened gift; the Cardbits come back. */
export async function cancelPackGift(db: PrismaClient, buyerId: string, id: string, now = new Date()) {
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "SitePackGift" WHERE id = ${id} AND "buyerId" = ${buyerId} FOR UPDATE`;
    if (!rows.length) throw new PackGiftError("not_found", "That Gift Couldn't Be Found.", 404);
    const g = await tx.sitePackGift.findUniqueOrThrow({ where: { id } });
    if (g.status !== "ACTIVE") throw new PackGiftError("not_active", g.status === "OPENED" ? "Your Friend Already Opened This Gift." : "This Gift Has Already Ended.");
    const back = await returnGift(tx, g, "CANCELED", "Canceled by the sender", now);
    return { returnedBits: back, balance: await balanceOf(tx, buyerId) };
  });
}

/** Gifts past their date go back to their buyers. Safe to run on every copy at once (row lock + status check). */
export async function expirePackGifts(db: PrismaClient, now = new Date()) {
  const due = await db.sitePackGift.findMany({ where: { status: "ACTIVE", expiresAt: { lte: now } }, select: { id: true }, take: 200 });
  let expired = 0;
  for (const { id } of due) {
    const done = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "SitePackGift" WHERE id = ${id} FOR UPDATE`;
      const g = await tx.sitePackGift.findUniqueOrThrow({ where: { id } });
      if (g.status !== "ACTIVE" || g.expiresAt > now) return false;
      await returnGift(tx, g, "EXPIRED", `Not opened in ${GIFT_PACK_DAYS} days`, now);
      return true;
    });
    if (done) expired++;
  }
  return { due: due.length, expired };
}

// ---------- email to the friend ----------

export type PackGiftMailer = (g: SitePackGift, packTitle: string, link: string, to: string) => Promise<void>;
const MAX_SENDS = 5;

/** Emails the link once (claimed first so two copies never send it twice); failed sends are retried by the clock. */
export async function deliverPackGift(db: PrismaClient, id: string, origin: string, send: PackGiftMailer) {
  const g = await db.sitePackGift.findUnique({ where: { id } });
  if (!g || g.status !== "ACTIVE" || !(g.recipientEmail || g.recipientId) || g.sentAt || g.sendAttempts >= MAX_SENDS) return false;
  // A friend's gift goes to the email on their account (never shown to the sender).
  const to = g.recipientEmail ?? (await db.siteCustomer.findUnique({ where: { id: g.recipientId! }, select: { email: true } }))?.email ?? null;
  if (!to) return false;
  const claim = await db.sitePackGift.updateMany({ where: { id, sentAt: null, sendAttempts: g.sendAttempts }, data: { sendAttempts: { increment: 1 } } });
  if (claim.count !== 1) return false;
  const pack = await db.sitePack.findUnique({ where: { id: g.packId }, select: { title: true } });
  try {
    await send(g, pack?.title ?? "Pack", giftLink(origin, g.token), to);
    await db.sitePackGift.update({ where: { id }, data: { sentAt: new Date(), sendError: null } });
    return true;
  } catch (e) {
    await db.sitePackGift.update({ where: { id }, data: { sendError: (e as Error).message.slice(0, 300) } });
    return false;
  }
}

export const giftLink = (origin: string, token: string) => `${origin.replace(/\/$/, "")}/gift/${token}`;

/** The buyer's gifts, newest first. */
export async function myPackGifts(db: PrismaClient, buyerId: string) {
  return db.sitePackGift.findMany({ where: { buyerId }, orderBy: { createdAt: "desc" }, take: 30 });
}

export const packGiftStatus = (g: Pick<SitePackGift, "status" | "sentAt" | "recipientEmail" | "recipientId">) =>
  g.status === "OPENED" ? "Opened"
  : g.status === "CANCELED" ? "Canceled, Cardbits Returned"
  : g.status === "EXPIRED" ? "Expired, Cardbits Returned"
  : g.recipientId ? "In Their Account, Waiting to Be Opened"
  : g.recipientEmail && g.sentAt ? "Emailed, Waiting to Be Opened"
  : "Waiting to Be Opened";

// ---------- clock ----------

let timer: ReturnType<typeof setInterval> | null = null;
/** Every 10 minutes: return expired gifts and retry failed emails. SITE_GIFT_PACKS_CLOCK=off stops it. */
export function startPackGiftClock(db: PrismaClient, origin: () => string, send: () => PackGiftMailer) {
  if (timer || process.env.NODE_ENV !== "production" || process.env.SITE_GIFT_PACKS_CLOCK === "off") return;
  const tick = () =>
    onceAcrossCopies(db, "pack-gifts", 10 * 60_000, async () => {
      await expirePackGifts(db);
      const retry = await db.sitePackGift.findMany({ where: { status: "ACTIVE", OR: [{ recipientEmail: { not: null } }, { recipientId: { not: null } }], sentAt: null, sendAttempts: { gt: 0, lt: MAX_SENDS } }, select: { id: true }, take: 50 });
      for (const r of retry) await deliverPackGift(db, r.id, origin(), send());
    }).catch((e) => console.error("[pack-gifts] clock failed", e));
  setTimeout(tick, 60_000);
  timer = setInterval(tick, 10 * 60_000);
  timer.unref?.();
}
