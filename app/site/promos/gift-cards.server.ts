// Cardbits Gift Cards (Trevor, Dec 4 2026: holiday idea 2).
//
// A signed-in buyer pays $10 to $500 for a gift card through the same checkout as a top-up (SiteTopup kind GIFT, so
// the region, VPN, Top-Up Limit, new-account cap, sales tax, Radar and fraud review all apply to the BUYER). Nothing is
// credited to the buyer. Once the payment settles the card becomes ACTIVE and its code is emailed to the recipient
// (now or on a chosen day); a payment the fraud review flags holds the card (HELD) until staff release it.
//
// The recipient redeems the code on /redeem: its Cardbits are added once as PAID Cardbits (ledger kind GIFT, ref =
// gift card id; the purchase itself is the buyer's SiteTopup). This is a purchase, not a transfer between accounts:
// there is still no way to move a balance from one account to another.
//
// Refunds and chargebacks: an unredeemed card is voided (a partial refund lowers its value); a redeemed card's
// Cardbits are taken back from the redeemer as far as the balance allows, then unshipped vault cards are returned, the
// same as a refunded top-up. A chargeback also freezes the buyer and puts the redeemer (when someone else) under review.
//
// Codes are GIFT-XXXX-XXXX-XXXX (12 letters from the look-alike-free alphabet, about 59 random bits).
import { randomInt } from "node:crypto";
import type { Prisma, PrismaClient, SiteGiftCard, SiteTopup } from "@prisma/client";
import { applyLedger, balanceOf } from "../core/ledger.server";
import { reclaimVaultCards, returnReclaimedValue } from "../payments/reclaim.server";
import { ALPHABET, compactCode } from "./redeem-codes.server";
import { onceAcrossCopies } from "../core/lease.server";

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

export const GIFT_MIN_CENTS = 1000;
export const GIFT_MAX_CENTS = 50000;
export const GIFT_PRESETS = [1000, 2500, 5000, 10000, 25000, 50000];
export const GIFT_SCHEDULE_DAYS = 60;
export const GIFT_MESSAGE_MAX = 240;
const TZ = "America/Chicago";

export const GIFT_DESIGNS = {
  winter: { name: "Winter Wonder", accent: "#9fe8ff" },
  gift: { name: "Gift Box", accent: "#FFB65C" },
  celebrate: { name: "Celebrate", accent: "#00e6e1" },
  gold: { name: "Gold Foil", accent: "#f3c46b" },
} as const;
export type GiftDesign = keyof typeof GIFT_DESIGNS;
export const giftArt = (design: string) => `/site/assets/gift/${design in GIFT_DESIGNS ? design : "winter"}.jpg`;

export class GiftError extends Error {
  constructor(message: string, readonly status = 422) {
    super(message);
    this.name = "GiftError";
  }
}

export function newGiftCode() {
  const part = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  return `GIFT-${part()}-${part()}-${part()}`;
}
export const isGiftCode = (raw: unknown) => /^GIFT[A-Z0-9]{12}$/.test(compactCode(raw));
/** "GIFT-••••-••••-7KQ2": what staff screens and receipts show. */
export const maskCode = (code: string) => code.replace(/^(GIFT)-(\w{4})-(\w{4})-(\w{4})$/, "$1-••••-••••-$4");

const clean = (raw: unknown, max: number) =>
  String(raw ?? "")
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** A day in Central time ("2026-12-25") → 9:00 AM CT that day. */
export function deliveryTime(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const [y, m, d] = day.split("-").map(Number);
  // 9 AM CT is 15:00 UTC in standard time and 14:00 UTC in daylight time.
  const probe = new Date(Date.UTC(y, m - 1, d, 15));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) return null;
  const hour = Number(probe.toLocaleString("en-US", { timeZone: TZ, hour: "numeric", hour12: false }));
  return new Date(probe.getTime() - (hour - 9) * 3_600_000);
}
export const todayCT = (now = new Date()) => now.toLocaleDateString("en-CA", { timeZone: TZ });
export const fmtDay = (d: Date) => d.toLocaleDateString("en-US", { timeZone: TZ, weekday: "short", month: "long", day: "numeric", year: "numeric" });

export type GiftInput = {
  cents: number;
  recipientEmail: string;
  recipientName: string | null;
  fromName: string;
  message: string | null;
  design: GiftDesign;
  deliverAt: Date | null;
};

/** Checks the gift form. `selfEmail` is the buyer's email ("send it to me" fills it in). */
export function parseGiftForm(fd: { get(name: string): unknown }, selfEmail: string, now = new Date()): GiftInput {
  const dollars = String(fd.get("amount") ?? "").trim().replace(/^\$/, "");
  if (!/^\d{1,4}$/.test(dollars)) throw new GiftError(`Choose an Amount From $${GIFT_MIN_CENTS / 100} to $${GIFT_MAX_CENTS / 100}.`, 400);
  const cents = Number(dollars) * 100;
  if (cents < GIFT_MIN_CENTS || cents > GIFT_MAX_CENTS) throw new GiftError(`Gift Cards Are $${GIFT_MIN_CENTS / 100} to $${GIFT_MAX_CENTS / 100} in Whole Dollars.`, 400);
  const toSelf = fd.get("to_self") === "yes";
  const recipientEmail = (toSelf ? selfEmail : clean(fd.get("recipient_email"), 200)).toLowerCase();
  if (!EMAIL.test(recipientEmail)) throw new GiftError("Enter the Recipient's Email Address.", 400);
  const fromName = clean(fd.get("from_name"), 40);
  if (!fromName) throw new GiftError("Enter Your Name So They Know Who It's From.", 400);
  const design = String(fd.get("design") ?? "winter") as GiftDesign;
  if (!(design in GIFT_DESIGNS)) throw new GiftError("Choose a Card Design.", 400);
  const when = String(fd.get("deliver_on") ?? "").trim();
  let deliverAt: Date | null = null;
  if (when && when !== todayCT(now)) {
    deliverAt = deliveryTime(when);
    if (!deliverAt) throw new GiftError("Choose a Valid Delivery Date.", 400);
    if (when < todayCT(now)) throw new GiftError("Choose Today or a Day Ahead for Delivery.", 400);
    if (deliverAt.getTime() - now.getTime() > GIFT_SCHEDULE_DAYS * 86_400_000) throw new GiftError(`Delivery Can Be Scheduled Up to ${GIFT_SCHEDULE_DAYS} Days Ahead.`, 400);
  }
  return {
    cents,
    recipientEmail,
    recipientName: clean(fd.get("recipient_name"), 40) || null,
    fromName,
    message: clean(fd.get("message"), GIFT_MESSAGE_MAX) || null,
    design,
    deliverAt,
  };
}

/** The gift card row for a new GIFT top-up. Call inside the checkout transaction, right after the SiteTopup is made. */
export async function createGiftCard(tx: Tx, topup: SiteTopup, g: GiftInput) {
  for (let i = 0; i < 4; i++) {
    const code = newGiftCode();
    const taken = await tx.siteGiftCard.findUnique({ where: { compact: compactCode(code) }, select: { id: true } });
    if (taken) continue;
    return tx.siteGiftCard.create({
      data: {
        code,
        compact: compactCode(code),
        bits: g.cents,
        cents: g.cents,
        buyerId: topup.customerId,
        topupId: topup.id,
        recipientEmail: g.recipientEmail,
        recipientName: g.recipientName,
        fromName: g.fromName,
        message: g.message,
        design: g.design,
        deliverAt: g.deliverAt,
      },
    });
  }
  throw new Error("Could not make a unique gift code.");
}

// ---------- payment events (called from handleCoinflowEvent for SiteTopup kind GIFT) ----------

/** Payment settled: the card goes ACTIVE, or HELD when the fraud review flagged the payment. */
export async function activateGiftCard(tx: Tx, t: SiteTopup, held: boolean) {
  const g = await tx.siteGiftCard.findUnique({ where: { topupId: t.id } });
  if (!g) throw Error(`Gift top-up ${t.id} has no gift card.`);
  if (g.status !== "PENDING") return g;
  return tx.siteGiftCard.update({ where: { id: g.id }, data: { status: held ? "HELD" : "ACTIVE" } });
}

async function lockGift(tx: Tx, topupId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "SiteGiftCard" WHERE "topupId" = ${topupId} FOR UPDATE`;
  return rows.length ? tx.siteGiftCard.findUniqueOrThrow({ where: { id: rows[0].id } }) : null;
}

export type GiftReversal = { taken: number; owed: number; recovered: number; voided: boolean; replay: boolean; cards: number };

/**
 * Refund or chargeback of a gift card's payment. `bits` = how many of the card's Cardbits the refund covers.
 * Unredeemed: lower the card's value (void it at zero). Redeemed: take that many Cardbits back from the redeemer.
 */
export async function reverseGiftCard(tx: Tx, t: SiteTopup, bits: number, kind: "REFUND" | "CHARGEBACK", key: string, now = new Date()): Promise<GiftReversal> {
  const g = await lockGift(tx, t.id);
  const none = { taken: 0, owed: 0, recovered: 0, voided: false, replay: false, cards: 0 };
  if (!g) return none;
  if (await tx.siteStaffAction.findUnique({ where: { requestId: `gift-reverse:${key}`.slice(0, 190) } })) return { ...none, replay: true };
  let out: GiftReversal = none;
  const reason = kind === "REFUND" ? "Payment refunded" : "Payment disputed (chargeback)";
  if (g.status === "VOIDED") {
    out = { ...none, voided: true };
  } else if (g.status !== "REDEEMED") {
    const left = Math.max(0, g.bits - bits);
    await tx.siteGiftCard.update({
      where: { id: g.id },
      data: left > 0 ? { bits: left } : { status: "VOIDED", voidedAt: now, voidReason: reason },
    });
    out = { ...none, voided: left === 0 };
  } else if (g.redeemedBy) {
    const want = Math.max(0, Math.min(bits, g.bits - g.clawedBits));
    const balance = await balanceOf(tx, g.redeemedBy);
    const taken = Math.min(balance, want);
    if (taken > 0)
      await applyLedger(tx, { customerId: g.redeemedBy, delta: -taken, kind, idempotencyKey: `gift-${kind.toLowerCase()}:${key}`.slice(0, 190), ref: g.id, note: `Gift card ${maskCode(g.code)}: ${reason.toLowerCase()}` });
    const owed = want - taken;
    const back = owed > 0 ? await reclaimVaultCards(tx, { customerId: g.redeemedBy, owedBits: owed, key: `gift:${key}`, kind, ref: g.id, label: `Gift card ${kind === "REFUND" ? "refund" : "chargeback"}` }) : null;
    const recovered = back?.recoveredBits ?? 0;
    await tx.siteGiftCard.update({ where: { id: g.id }, data: { clawedBits: { increment: taken + recovered }, owedBits: { increment: owed - recovered } } });
    if (kind === "CHARGEBACK" && g.redeemedBy !== g.buyerId)
      await tx.siteCustomer.update({
        where: { id: g.redeemedBy },
        data: { riskStatus: "review", riskNote: `Redeemed gift card ${maskCode(g.code)} whose payment was disputed. Check for a link to the buyer.`.slice(0, 900) },
      });
    out = { ...none, taken, owed: owed - recovered, recovered, cards: back?.cards ?? 0 };
  }
  await tx.siteStaffAction.create({
    data: {
      action: "gift_reverse",
      actor: "system:payments",
      customerId: g.redeemedBy ?? g.buyerId,
      orderType: "PAYMENT",
      orderRef: t.id,
      reason: `${reason}: gift card ${maskCode(g.code)} ${out.voided ? "voided" : g.status === "REDEEMED" ? `(${out.taken + out.recovered} Cardbits taken back)` : "value lowered"}`.slice(0, 300),
      requestId: `gift-reverse:${key}`.slice(0, 190),
      detail: out,
    },
  });
  return out;
}

/** Chargeback won: give back what the chargeback took (a voided, never-redeemed card comes back to life). */
export async function restoreGiftCard(tx: Tx, t: SiteTopup, key: string) {
  const g = await lockGift(tx, t.id);
  if (!g) return 0;
  if (g.status === "VOIDED" && !g.redeemedBy && g.voidReason?.includes("chargeback")) {
    await tx.siteGiftCard.update({ where: { id: g.id }, data: { status: "ACTIVE", voidedAt: null, voidReason: null } });
    return 0;
  }
  if (!g.redeemedBy) return 0;
  const taken = await tx.siteLedger.findUnique({ where: { idempotencyKey: `gift-chargeback:${key}`.slice(0, 190) } });
  if (taken)
    await applyLedger(tx, { customerId: g.redeemedBy, delta: -taken.delta, kind: "CHARGEBACK", idempotencyKey: `gift-chargeback-won:${key}`.slice(0, 190), ref: g.id, note: "Chargeback won: gift card Cardbits returned" });
  const cards = await returnReclaimedValue(tx, { customerId: g.redeemedBy, key: `gift:${key}`, ref: g.id });
  const back = (taken ? -taken.delta : 0) + cards;
  await tx.siteGiftCard.update({ where: { id: g.id }, data: { clawedBits: Math.max(0, g.clawedBits - back), owedBits: 0 } });
  return back;
}

// ---------- redeem ----------

export type GiftRedeemResult = { code: string; bits: number; fromName: string; message: string | null; design: string; already: boolean; balance: number };

/** What the redeem page shows for a valid, redeemable code (or null). */
export async function previewGift(db: Db, raw: unknown) {
  if (!isGiftCode(raw)) return null;
  const g = await db.siteGiftCard.findUnique({ where: { compact: compactCode(raw) } });
  if (!g || !["ACTIVE", "REDEEMED"].includes(g.status)) return null;
  return { code: g.code, bits: g.bits, fromName: g.fromName, message: g.message, design: g.design, redeemed: g.status === "REDEEMED" };
}

/** Adds the card's Cardbits to this customer once. Throws GiftError with a customer-facing reason. */
export async function redeemGiftCard(db: PrismaClient, customer: { id: string; frozenAt: Date | null; closedAt: Date | null }, raw: unknown, now = new Date()): Promise<GiftRedeemResult> {
  const compact = compactCode(raw);
  if (customer.frozenAt || customer.closedAt) throw new GiftError("This Account Can't Redeem Codes Right Now. Contact Support@cardbit.com.", 403);
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "SiteGiftCard" WHERE compact = ${compact} FOR UPDATE`;
    const g = rows.length ? await tx.siteGiftCard.findUniqueOrThrow({ where: { id: rows[0].id } }) : null;
    if (!g || g.status === "PENDING") throw new GiftError("That Code Isn't Valid. Check It and Try Again.");
    const out = { code: g.code, bits: g.bits, fromName: g.fromName, message: g.message, design: g.design };
    if (g.status === "REDEEMED") {
      if (g.redeemedBy === customer.id) return { ...out, already: true, balance: await balanceOf(tx, customer.id) };
      throw new GiftError("That Gift Card Has Already Been Redeemed.");
    }
    if (g.status === "VOIDED") throw new GiftError("That Gift Card Is No Longer Valid. Contact Support@cardbit.com if You Think This Is a Mistake.");
    if (g.status === "HELD") throw new GiftError("That Gift Card Is Still Being Verified. Try Again a Little Later.", 409);
    await tx.siteGiftCard.update({ where: { id: g.id }, data: { status: "REDEEMED", redeemedBy: customer.id, redeemedAt: now } });
    const { entry } = await applyLedger(tx, {
      customerId: customer.id,
      delta: g.bits,
      kind: "GIFT",
      idempotencyKey: `gift:${g.id}`,
      ref: g.id,
      note: `Gift card ${maskCode(g.code)} from ${g.fromName}`.slice(0, 190),
    });
    return { ...out, already: false, balance: entry.balanceAfter };
  });
}

// ---------- delivery ----------

export type GiftMailer = (g: SiteGiftCard) => Promise<void>;
const MAX_SENDS = 6;

/** Emails one card to its recipient if it's ACTIVE, unsent and due. Claimed with a conditional update so two app
 *  copies never send the same card at the same moment. Returns true when it sent. */
export async function deliverGiftCard(db: PrismaClient, id: string, send: GiftMailer, now = new Date()) {
  const g = await db.siteGiftCard.findUnique({ where: { id } });
  if (!g || g.status !== "ACTIVE" || g.sentAt || g.sendAttempts >= MAX_SENDS) return false;
  if (g.deliverAt && g.deliverAt > now) return false;
  const claim = await db.siteGiftCard.updateMany({ where: { id, sentAt: null, sendAttempts: g.sendAttempts }, data: { sendAttempts: { increment: 1 } } });
  if (claim.count !== 1) return false;
  try {
    await send(g);
    await db.siteGiftCard.update({ where: { id }, data: { sentAt: new Date(), sendError: null } });
    return true;
  } catch (e) {
    await db.siteGiftCard.update({ where: { id }, data: { sendError: (e as Error).message.slice(0, 300) } });
    return false;
  }
}

/** Every ACTIVE unsent card whose day has come (and failed sends, after a pause). Runs from the site clock. */
export async function deliverDueGiftCards(db: PrismaClient, send: GiftMailer, now = new Date()) {
  const due = await db.siteGiftCard.findMany({
    where: { status: "ACTIVE", sentAt: null, sendAttempts: { lt: MAX_SENDS }, OR: [{ deliverAt: null }, { deliverAt: { lte: now } }] },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
  let sent = 0;
  for (const g of due) {
    if (g.sendAttempts > 0 && now.getTime() - g.updatedAt.getTime() < 2 ** g.sendAttempts * 60_000) continue;
    if (await deliverGiftCard(db, g.id, send, now)) sent++;
  }
  return { due: due.length, sent };
}

// ---------- buyer's page ----------

export const giftStatusLabel = (g: Pick<SiteGiftCard, "status" | "sentAt" | "deliverAt">) =>
  g.status === "PENDING" ? "Awaiting Payment"
  : g.status === "HELD" ? "Verifying Payment"
  : g.status === "VOIDED" ? "Canceled"
  : g.status === "REDEEMED" ? "Redeemed"
  : g.sentAt ? "Delivered"
  : g.deliverAt ? `Scheduled for ${fmtDay(g.deliverAt)}`
  : "Sending";

export async function myGiftCards(db: PrismaClient, buyerId: string) {
  return db.siteGiftCard.findMany({ where: { buyerId, status: { not: "PENDING" } }, orderBy: { createdAt: "desc" }, take: 50 });
}

/** The buyer changes a not-yet-redeemed card's recipient email (a typo) and it's sent again. */
export async function changeRecipient(db: PrismaClient, buyerId: string, id: string, email: string) {
  const to = clean(email, 200).toLowerCase();
  if (!EMAIL.test(to)) throw new GiftError("Enter a Valid Email Address.", 400);
  const n = await db.siteGiftCard.updateMany({
    where: { id, buyerId, status: "ACTIVE" },
    data: { recipientEmail: to, sentAt: null, sendAttempts: 0, sendError: null },
  });
  if (n.count !== 1) throw new GiftError("That Gift Card Can't Be Changed Now.", 409);
}

// ---------- staff (Card Broker, /internal/site-gift-cards) ----------

export async function staffListGiftCards(db: PrismaClient, opts: { status?: unknown; q?: unknown; offset?: unknown } = {}) {
  const status = String(opts.status ?? "all").toUpperCase();
  const q = String(opts.q ?? "").trim().toLowerCase().slice(0, 120);
  const offset = Math.max(0, Math.floor(Number(opts.offset) || 0));
  const people = q.includes("@") ? await db.siteCustomer.findMany({ where: { email: { contains: q } }, select: { id: true }, take: 50 }) : [];
  const where: Prisma.SiteGiftCardWhereInput = {
    status: status === "ALL" ? { not: "PENDING" } : status,
    ...(q
      ? {
          OR: [
            { compact: { contains: compactCode(q) || "-" } },
            { recipientEmail: { contains: q } },
            { id: q },
            { topupId: q },
            ...(people.length ? [{ buyerId: { in: people.map((p) => p.id) } }, { redeemedBy: { in: people.map((p) => p.id) } }] : []),
          ],
        }
      : {}),
  };
  const [rows, total, sums] = await Promise.all([
    db.siteGiftCard.findMany({ where, orderBy: { createdAt: "desc" }, skip: offset, take: 50 }),
    db.siteGiftCard.count({ where }),
    db.siteGiftCard.groupBy({ by: ["status"], where: { status: { not: "PENDING" } }, _count: { _all: true }, _sum: { bits: true, cents: true } }),
  ]);
  const ids = [...new Set(rows.flatMap((r) => [r.buyerId, r.redeemedBy]).filter((x): x is string => !!x))];
  const emails = new Map((ids.length ? await db.siteCustomer.findMany({ where: { id: { in: ids } }, select: { id: true, email: true } }) : []).map((c) => [c.id, c.email]));
  const by = Object.fromEntries(sums.map((s) => [s.status, { count: s._count._all, bits: s._sum.bits ?? 0, cents: s._sum.cents ?? 0 }]));
  return {
    total,
    next: offset + rows.length < total ? offset + rows.length : null,
    // Outstanding = sold but not yet redeemed (a liability like unspent Cardbits).
    summary: { sold: sums.reduce((a, s) => a + s._count._all, 0), outstandingBits: (by.ACTIVE?.bits ?? 0) + (by.HELD?.bits ?? 0), byStatus: by },
    cards: rows.map((r) => ({
      id: r.id,
      code: maskCode(r.code),
      status: r.status,
      label: giftStatusLabel(r),
      bits: r.bits,
      cents: r.cents,
      design: GIFT_DESIGNS[r.design as GiftDesign]?.name ?? r.design,
      buyerId: r.buyerId,
      buyerEmail: emails.get(r.buyerId) ?? null,
      recipientEmail: r.recipientEmail,
      recipientName: r.recipientName,
      fromName: r.fromName,
      deliverAt: r.deliverAt?.toISOString() ?? null,
      sentAt: r.sentAt?.toISOString() ?? null,
      sendError: r.sendError,
      redeemedBy: r.redeemedBy,
      redeemedEmail: r.redeemedBy ? emails.get(r.redeemedBy) ?? null : null,
      redeemedAt: r.redeemedAt?.toISOString() ?? null,
      voidedAt: r.voidedAt?.toISOString() ?? null,
      voidReason: r.voidReason,
      clawedBits: r.clawedBits,
      owedBits: r.owedBits,
      topupId: r.topupId,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

async function staffLog(tx: Tx, g: SiteGiftCard, action: string, actor: string, reason: string, requestId: string) {
  await tx.siteStaffAction.create({
    data: { action, actor, customerId: g.buyerId, orderType: "PAYMENT", orderRef: g.topupId, reason: reason.slice(0, 300), requestId: requestId.slice(0, 190) },
  });
}

/** Staff: release a HELD card (payment checked) so it's emailed, or void an unredeemed card (refund the payment separately). */
export async function staffGiftAction(db: PrismaClient, input: { id?: unknown; action?: unknown; reason?: unknown; email?: unknown; requestId?: unknown }, actor: string, now = new Date()) {
  const id = String(input.id ?? "");
  const reason = clean(input.reason, 300);
  const requestId = String(input.requestId ?? "") || `gift-staff:${id}:${String(input.action)}:${now.getTime()}`;
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "SiteGiftCard" WHERE id = ${id} FOR UPDATE`;
    if (!rows.length) throw new GiftError("No such gift card.", 404);
    const g = await tx.siteGiftCard.findUniqueOrThrow({ where: { id } });
    if (input.action === "release") {
      if (g.status !== "HELD") throw new GiftError("Only a card waiting on payment review can be released.");
      await tx.siteGiftCard.update({ where: { id }, data: { status: "ACTIVE" } });
      await staffLog(tx, g, "gift_release", actor, reason || "Payment reviewed", requestId);
      return { ok: true, status: "ACTIVE" };
    }
    if (input.action === "void") {
      if (!["ACTIVE", "HELD"].includes(g.status)) throw new GiftError("Only an unredeemed card can be voided.");
      if (reason.length < 3) throw new GiftError("Add a reason (at least 3 characters).");
      await tx.siteGiftCard.update({ where: { id }, data: { status: "VOIDED", voidedAt: now, voidReason: `Staff: ${reason}`.slice(0, 300) } });
      await staffLog(tx, g, "gift_void", actor, reason, requestId);
      return { ok: true, status: "VOIDED" };
    }
    if (input.action === "resend") {
      if (g.status !== "ACTIVE") throw new GiftError("Only an active, unredeemed card can be sent again.");
      const to = input.email ? clean(input.email, 200).toLowerCase() : g.recipientEmail;
      if (!EMAIL.test(to)) throw new GiftError("Enter a valid email address.");
      await tx.siteGiftCard.update({ where: { id }, data: { recipientEmail: to, sentAt: null, sendAttempts: 0, sendError: null, deliverAt: null } });
      await staffLog(tx, g, "gift_resend", actor, `Send again to ${to}${reason ? `: ${reason}` : ""}`, requestId);
      return { ok: true, status: "ACTIVE" };
    }
    throw new GiftError("Unknown action.");
  });
}

// ---------- clock ----------

let giftTimer: ReturnType<typeof setInterval> | null = null;
/** Every 5 minutes: email gift cards whose delivery day has come, and retry failed sends. Each card is claimed
 *  before sending, so every app copy can run this. SITE_GIFT_DELIVERY=off stops it. */
export function startGiftCardClock(db: PrismaClient, send: () => GiftMailer) {
  if (giftTimer || process.env.NODE_ENV !== "production" || process.env.SITE_GIFT_DELIVERY === "off") return;
  const tick = () => onceAcrossCopies(db, "gift-cards", 5 * 60_000, () => deliverDueGiftCards(db, send())).catch((e) => console.error("[gift-cards] delivery failed", e));
  setTimeout(tick, 45_000);
  giftTimer = setInterval(tick, 5 * 60_000);
  giftTimer.unref?.();
}
