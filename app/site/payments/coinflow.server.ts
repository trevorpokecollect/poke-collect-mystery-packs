// Coinflow card checkout for Cardbits top-ups on the standalone site.
// Flow: SiteTopup (PENDING) → Coinflow hosted checkout link → webhook "Settled" credits the
// wallet exactly once (TOPUP + separate BONUS ledger rows). Refunds and chargebacks take the
// Cardbits back as far as the balance allows, record the rest as owed and freeze on chargeback.
// No card data ever touches this app. Keys come from Railway variables only.
import { createHmac, timingSafeEqual, createHash } from "node:crypto";
import type { Prisma, PrismaClient, SiteTopup } from "@prisma/client";
import { applyLedger, balanceOf, TOPUP_MIN_BITS, TOPUP_PACKAGES, topupBonusFor, topupMaxBits } from "../core/ledger.server";
import { reclaimVaultCards, returnReclaimedValue } from "./reclaim.server";
import { clawUnlocks, releaseLocked } from "../promos/unlock.server";
import { settleWelcome, siteFundEntries, voidSiteFundEntries } from "../promos/promos.server";
import { megaFundEntries, voidMegaFundEntries } from "../promos/holiday.server";
import { mewFriendEntries, mewFundEntries, voidMewFundEntries } from "../promos/mew.server";
import { clawFounding, settleFounding } from "../waitlist/waitlist.server";
import { awardFirstTopup, clawFirstTopup } from "../promos/first-topup.server";
import { MYSTERY_NOTE, rollMysteryBonus } from "../promos/mystery-bonus.server";
import { awardRoundTwo, clawRoundTwo } from "../promos/round-two.server";
import { awardTwoPack, clawTwoPack } from "../promos/two-pack.server";
import { awardReferralFriend, clawReferralFriend } from "../engage/referrals.server";
import { applyMilestoneBoost, clawMilestones } from "../promos/milestones.server";
import { activateGiftCard, restoreGiftCard, reverseGiftCard } from "../promos/gift-cards.server";
import { isFirstTopup, sendMetaPurchase } from "../marketing/meta-capi.server";
import { assessTopupRisk, sendRiskAlert, type ProcessorRisk, type RiskOutcome } from "./risk.server";

type Tx = Prisma.TransactionClient;
type Env = NodeJS.ProcessEnv;

export class CoinflowError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "CoinflowError";
  }
}

export function coinflowConfigured(env: Env = process.env) {
  return Boolean(env.COINFLOW_API_KEY && env.COINFLOW_API_BASE);
}

/** API root without the /merchant/v2 suffix, e.g. https://api-sandbox.coinflow.cash/api */
export function apiRoot(env: Env = process.env) {
  return (env.COINFLOW_API_BASE || "https://api-sandbox.coinflow.cash/api").replace(/\/+$/, "").replace(/\/merchant(\/v\d+)?$/, "");
}

const escapeHtmlAttr = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** Chargeback-protection device script (Coinflow requires it on every page). */
export function protectionScript(env: Env = process.env) {
  if (env.CARDBIT_SITE !== "on") return "";
  const partner = env.COINFLOW_NSURE_PARTNER_ID || (env.COINFLOW_ENV === "production" ? "" : "COINFTEST");
  const appId = env.COINFLOW_NSURE_APP_ID || "9JBW2RHC7JNJN8ZQ";
  if (!partner) return "";
  const cfg = JSON.stringify({ appId, partnerId: partner }).replace(/</g, "\\u003c");
  // Async (speed pass Dec 4 2026): it no longer holds up first paint. The device id is read only when a form is
  // submitted (checkout + sign-in), long after this loads; init runs as soon as the SDK arrives.
  return `<script src="https://sdk.nsureapi.com/sdk.js" async onload="try{window.nSureSDK&&window.nSureSDK.init(${escapeHtmlAttr(cfg)})}catch(e){}"></script>`;
}

/** A valid top-up (base Cardbits): a package, or a custom whole-dollar amount from $10 to the cap. 100 Cardbits = $1. */
export function topupPackage(amount: number, env: NodeJS.ProcessEnv = process.env) {
  const p = TOPUP_PACKAGES[amount];
  if (p) return { baseBits: amount, bonusBits: p.bonus, cents: p.cents };
  if (!Number.isInteger(amount) || amount % 100 !== 0 || amount < TOPUP_MIN_BITS || amount > topupMaxBits(env)) return null;
  return { baseBits: amount, bonusBits: topupBonusFor(amount), cents: amount };
}

export type CheckoutInput = {
  topup: SiteTopup;
  email: string;
  ip: string;
  deviceId?: string | null;
  callbackUrl: string;
};

/** Ask Coinflow for a hosted checkout link for this top-up. */
export async function createCheckoutLink(i: CheckoutInput, env: Env = process.env, fetcher: typeof fetch = fetch) {
  if (!coinflowConfigured(env)) throw new CoinflowError("Card checkout isn't set up yet.");
  const t = i.topup;
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json",
    Authorization: env.COINFLOW_API_KEY!,
    "x-coinflow-auth-user-id": t.customerId,
  };
  if (env.COINFLOW_AUTH_BLOCKCHAIN) headers["x-coinflow-auth-blockchain"] = env.COINFLOW_AUTH_BLOCKCHAIN;
  if (i.deviceId) headers["x-device-id"] = i.deviceId.slice(0, 200);
  const total = t.baseBits + t.bonusBits;
  const body: Record<string, unknown> = {
    subtotal: { cents: t.cents, currency: "USD" },
    presentment: "USD",
    email: i.email,
    idempotencyKey: t.id,
    webhookInfo: { topupId: t.id, customerId: t.customerId, kind: t.kind === "GIFT" ? "cardbits_gift_card" : "cardbits_topup" },
    standaloneLinkConfig: { callbackUrl: i.callbackUrl, endUserDeviceIpAddress: i.ip },
    chargebackProtectionData: [
      {
        productName: t.kind === "GIFT" ? `Cardbits Gift Card (${total.toLocaleString("en-US")} Cardbits)` : `${total.toLocaleString("en-US")} Cardbits`,
        productType: env.COINFLOW_PRODUCT_TYPE || "topUp",
        quantity: 1,
        rawProductData: { sku: `cardbits-${t.baseBits}`, baseBits: t.baseBits, bonusBits: t.bonusBits },
      },
    ],
  };
  if (env.COINFLOW_SETTLEMENT_TYPE) body.settlementType = env.COINFLOW_SETTLEMENT_TYPE;
  const res = await fetcher(`${apiRoot(env)}/checkout/link`, { method: "POST", headers, body: JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) {
    // Log status + Coinflow's message only; never the request headers.
    console.error("[site] coinflow checkout link failed", res.status, text.slice(0, 500));
    throw new CoinflowError("Card checkout is unavailable right now. Please try again.", res.status);
  }
  let link: unknown;
  try {
    link = (JSON.parse(text) as { link?: unknown }).link;
  } catch {
    link = null;
  }
  if (typeof link !== "string" || !/^https:\/\//.test(link)) throw new CoinflowError("Coinflow returned no checkout link.");
  return link;
}

// ---- Webhooks -------------------------------------------------------------------------------

const safeEq = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * Accepts either the Authorization header (= Webhook Validation Key) or the
 * Coinflow-Signature header (t=<unix>,v1=<hex HMAC-SHA256 of "{t}.{raw}">, 5 min tolerance).
 */
export function verifyWebhook(raw: string, headers: Headers, secret: string | undefined, nowSec = Math.floor(Date.now() / 1000)) {
  if (!secret || secret.length < 16) return false;
  const auth = headers.get("authorization");
  if (auth && (safeEq(auth, secret) || safeEq(auth.replace(/^Bearer\s+/i, ""), secret))) return true;
  const sig = headers.get("coinflow-signature");
  if (!sig) return false;
  const parts = Object.fromEntries(
    sig.split(",").map((p) => {
      const k = p.indexOf("=");
      return [p.slice(0, k).trim(), p.slice(k + 1).trim()];
    }),
  );
  const t = Number(parts.t);
  if (!Number.isFinite(t) || Math.abs(nowSec - t) > 300 || !parts.v1) return false;
  const want = createHmac("sha256", secret).update(`${parts.t}.${raw}`).digest("hex");
  return safeEq(want, String(parts.v1).toLowerCase());
}

type Cents = { cents?: number; currency?: string };
export type CoinflowEvent = {
  eventType?: string;
  category?: string;
  created?: string;
  data?: {
    id?: string;
    paymentId?: string;
    refundId?: string;
    chargebackId?: string;
    customerId?: string;
    subtotal?: Cents;
    total?: Cents;
    totals?: { subtotal?: Cents; total?: Cents };
    webhookInfo?: { topupId?: string; customerId?: string } | null;
    /** Processor fraud score when it sends one (Stripe Radar outcome, mapped in stripe-site.server). */
    risk?: ProcessorRisk;
    /** Stripe card fingerprint (no card data), saved on the top-up for the referral same-card check. */
    cardFingerprint?: string | null;
    /** Sales tax paid on top of the subtotal (Stripe Tax, taxed states only). Recorded apart, never Cardbits. */
    tax?: { cents: number; state?: string | null } | null;
  };
};

export type WebhookDeps = {
  db: PrismaClient;
  /** Called after a top-up is credited (send receipt). Errors are logged, not retried. */
  onCredited?: (topup: SiteTopup, balance: number, email: string) => Promise<void>;
  /** Staff fraud alert (defaults to email). */
  riskAlert?: (topup: SiteTopup, email: string, outcome: RiskOutcome) => Promise<void>;
  /** Server-side ad Purchase (defaults to Meta Conversions API; off without its token). */
  adPurchase?: (topup: SiteTopup, opts?: { first?: boolean }) => Promise<unknown>;
};

export const eventId = (raw: string) => createHash("sha256").update(raw).digest("hex");

async function lockTopup(tx: Tx, where: { id?: string; paymentId?: string }) {
  const rows = where.id
    ? await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "SiteTopup" WHERE id = ${where.id} FOR UPDATE`
    : await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "SiteTopup" WHERE "paymentId" = ${where.paymentId} FOR UPDATE`;
  return rows.length ? tx.siteTopup.findUniqueOrThrow({ where: { id: rows[0].id } }) : null;
}

/** Take back up to `bits` Cardbits; whatever was already spent is recorded as owed. */
async function clawBack(tx: Tx, t: SiteTopup, bits: number, kind: "REFUND" | "CHARGEBACK", key: string) {
  const prior = await tx.siteLedger.findUnique({ where: { idempotencyKey: key } });
  if (prior) return { taken: -prior.delta, owed: 0, replay: true };
  const balance = await balanceOf(tx, t.customerId);
  const taken = Math.max(0, Math.min(balance, bits));
  if (taken > 0)
    await applyLedger(tx, { customerId: t.customerId, delta: -taken, kind, idempotencyKey: key, ref: t.id, note: `${t.provider === "stripe" ? "Stripe" : "Coinflow"} ${kind.toLowerCase()}` });
  return { taken, owed: bits - taken, replay: false };
}

/** Process one verified webhook. Returns a short result string for the event log. */
export async function handleCoinflowEvent(deps: WebhookDeps, ev: CoinflowEvent): Promise<string> {
  const { db } = deps;
  const type = ev.eventType || "";
  const d = ev.data || {};

  if (type === "Settled") {
    const topupId = d.webhookInfo?.topupId;
    if (!topupId || !d.id) return "ignored:no_topup";
    let credited: { t: SiteTopup; balance: number; risk: RiskOutcome } | null = null;
    const result = await db.$transaction(async (tx) => {
      const t = await lockTopup(tx, { id: topupId });
      if (!t) return "ignored:unknown_topup";
      if (t.status !== "PENDING") return t.paymentId === d.id ? "replay" : "ignored:already_settled";
      const cents = d.subtotal?.cents;
      const currency = (d.subtotal?.currency || "USD").toUpperCase();
      if (cents !== t.cents || currency !== "USD") {
        console.error("[site] coinflow settled amount mismatch", t.id, cents, currency);
        return "rejected:amount_mismatch";
      }
      if (d.webhookInfo?.customerId && d.webhookInfo.customerId !== t.customerId) return "rejected:customer_mismatch";
      const taxCents = d.tax && Number.isSafeInteger(d.tax.cents) && d.tax.cents > 0 ? d.tax.cents : 0;
      await tx.siteTopup.update({
        where: { id: t.id },
        data: {
          status: "CREDITED",
          paymentId: d.id,
          ...(d.cardFingerprint ? { cardFingerprint: String(d.cardFingerprint).slice(0, 64) } : {}),
          ...(taxCents ? { taxCents, taxState: (d.tax?.state || t.billingState || "").slice(0, 2).toUpperCase() || null } : {}),
        },
      });
      if (taxCents) Object.assign(t, { taxCents, taxState: (d.tax?.state || t.billingState || "").slice(0, 2).toUpperCase() || null }); // receipt shows the tax line
      if (t.kind === "GIFT") {
        // Gift card: nothing is credited to the buyer. The fraud review runs on the buyer's payment as usual, and a
        // flagged payment holds the card (not emailed, can't be redeemed) until staff release it in Card Broker.
        const risk = await assessTopupRisk(tx, t, d.risk);
        await activateGiftCard(tx, t, risk.action !== "none");
        credited = { t, balance: await balanceOf(tx, t.customerId), risk };
        return "credited:gift";
      }
      const mystery = await rollMysteryBonus(tx, t); // Mystery Bonus (Jan 3 2027): adds its part to t.bonusBits and t.eventBits
      await applyLedger(tx, { customerId: t.customerId, delta: t.baseBits, kind: "TOPUP", idempotencyKey: `topup:${t.id}:base`, ref: d.id, note: t.provider === "stripe" ? "Stripe top-up" : "Coinflow card top-up" });
      // The Top-Up Bonus event's part (eventBits, Dec 15 2026) gets its own row so promotional credit stays identifiable.
      const eventBits = Math.max(0, Math.min(t.eventBits ?? 0, t.bonusBits));
      if (t.bonusBits - eventBits > 0)
        await applyLedger(tx, { customerId: t.customerId, delta: t.bonusBits - eventBits, kind: "BONUS", idempotencyKey: `topup:${t.id}:bonus`, ref: d.id, note: "Top-up bonus" });
      if (eventBits > 0)
        await applyLedger(tx, { customerId: t.customerId, delta: eventBits, kind: "BONUS", idempotencyKey: `topup:${t.id}:event`, ref: d.id, note: mystery ? `${MYSTERY_NOTE}${mystery.pct}%)` : `Top-Up Bonus Event (+${t.baseBits > 0 ? Math.round((eventBits * 100) / t.baseBits) : 0}%)` });
      await siteFundEntries(tx, t.customerId, t.id, t.baseBits); // Daily Giveaway: 1 entry per 100 paid Cardbits
      await megaFundEntries(tx, t.customerId, t.id, t.baseBits); // Christmas Eve Mega Giveaway (Dec 7-24 only)
      await mewFundEntries(tx, t.customerId, t.id, t.baseBits); // Green RGB Mew Giveaway (Dec 26 - Jan 28, SITE_MEW=on)
      await settleFounding(tx, t.customerId, { topupId: t.id }); // Founding Collector bonus unlocks with the first top-up
      await settleWelcome(tx, t.customerId, t.id); // Signup Lock: Welcome Rewards (200 email + 300 texts) unlock with the first top-up
      await releaseLocked(tx, t.customerId, t.id); // Locked Cardbits from Sell Back before the first top-up
      await awardTwoPack(tx, t); // Two-Pack Offer: +300 on a first purchase (Dec 23 2026); before the next line, which ends the offer
      await awardFirstTopup(tx, t); // First Top-Up Bonus: +20% within 24h of the Buy nudge (Dec 5 2026)
      const friendExtra = await awardReferralFriend(tx, t); // Invited friend: extra +20% (max 1,000) on a first top-up of $20+ (Dec 7 2026)
      if (friendExtra > 0) await mewFriendEntries(tx, t); // and Mew Giveaway entries for the friend who invited them
      await awardRoundTwo(tx, t); // Round Two Bonus: +1,000 on a $25+ top-up within 72 h of the first, or in the 7 days for past one-time buyers
      await applyMilestoneBoost(tx, t); // Collector Milestones Top-Up Boost: +10% up to 150 (Dec 6 2026)
      // Fraud review: a risky payment pauses shipping (or freezes the account) and alerts staff.
      const risk = await assessTopupRisk(tx, t, d.risk);
      credited = { t, balance: await balanceOf(tx, t.customerId), risk };
      return "credited";
    });
    if (credited) {
      const c = credited as { t: SiteTopup; balance: number; risk: RiskOutcome };
      const customer = await db.siteCustomer.findUnique({ where: { id: c.t.customerId } });
      if (customer && deps.onCredited) await deps.onCredited(c.t, c.balance, customer.email).catch((e) => console.error("[site] topup receipt failed", e));
      if (customer) await (deps.riskAlert ?? sendRiskAlert)(c.t, customer.email, c.risk);
      // Meta Conversions API (consenting buyers only); never throws. A first paid top-up also sends FirstPurchase (Dec 13 2026).
      const first = await isFirstTopup(db, c.t).catch(() => false);
      await (deps.adPurchase ?? sendMetaPurchase)(c.t, { first });
    }
    return result;
  }

  if (type === "Refund") {
    const paymentId = d.paymentId || d.id;
    if (!paymentId) return "ignored:no_payment";
    const refundCents = d.totals?.subtotal?.cents ?? d.subtotal?.cents;
    return db.$transaction(async (tx) => {
      const t = await lockTopup(tx, { paymentId });
      if (!t) return "ignored:unknown_payment";
      const full = t.baseBits + t.bonusBits;
      // A Stripe refund amount includes the sales tax paid on top (taxCents); Cardbits come back in proportion to
      // the whole charge, and the tax part is recorded as tax refunded.
      const paid = t.cents + t.taxCents;
      const partial = typeof refundCents === "number" && refundCents < paid;
      const bits = partial ? Math.round((full * refundCents) / paid) : full;
      const taxBack = t.taxCents ? Math.min(t.taxCents - t.taxRefundedCents, partial ? Math.round((t.taxCents * refundCents) / paid) : t.taxCents) : 0;
      const want = Math.max(0, Math.min(bits, full - t.clawedBits));
      if (want === 0) return "replay";
      const key = `refund:${d.refundId || paymentId}`;
      if (t.kind === "GIFT") {
        const gr = await reverseGiftCard(tx, t, want, "REFUND", key);
        if (gr.replay) return "replay";
        await tx.siteTopup.update({
          where: { id: t.id },
          data: { status: "REFUNDED", clawedBits: { increment: want - gr.owed }, owedBits: { increment: gr.owed }, ...(taxBack > 0 ? { taxRefundedCents: { increment: taxBack } } : {}) },
        });
        return gr.owed ? `refunded:gift:owed_${gr.owed}` : gr.voided ? "refunded:gift_voided" : "refunded:gift";
      }
      const r = await clawBack(tx, t, want, "REFUND", key);
      if (r.replay) return "replay";
      await clawFounding(tx, t, "REFUND");
      await clawFirstTopup(tx, t, "REFUND");
      await clawTwoPack(tx, t, "REFUND");
      await clawRoundTwo(tx, t, "REFUND");
      await clawReferralFriend(tx, t, "REFUND");
      await clawUnlocks(tx, t, "REFUND"); // sign-up rewards + Locked Cardbits that this first top-up released
      await voidSiteFundEntries(tx, t.id);
      await voidMegaFundEntries(tx, t.id);
      await voidMewFundEntries(tx, t.id);
      // Spent already: take unshipped vault cards back to cover what's owed (Trevor, Dec 2).
      const back = r.owed > 0 ? await reclaimVaultCards(tx, { customerId: t.customerId, owedBits: r.owed, key, kind: "REFUND", ref: t.id, label: "Top-up refund" }) : null;
      const recovered = back?.recoveredBits ?? 0;
      await tx.siteTopup.update({
        where: { id: t.id },
        data: {
          status: "REFUNDED",
          clawedBits: { increment: r.taken + recovered },
          owedBits: { increment: r.owed - recovered },
          ...(taxBack > 0 ? { taxRefundedCents: { increment: taxBack } } : {}),
        },
      });
      await clawMilestones(tx, t.customerId, t.id, "REFUND"); // after the status change, so lifetime paid drops first
      const tail = back?.cards ? `:cards_${back.cards}` : "";
      return r.owed - recovered ? `refunded:owed_${r.owed - recovered}${tail}` : `refunded${tail}`;
    });
  }

  if (type === "Card Payment Chargeback Opened") {
    const paymentId = d.id || d.paymentId;
    if (!paymentId) return "ignored:no_payment";
    return db.$transaction(async (tx) => {
      const t = await lockTopup(tx, { paymentId });
      if (!t) return "ignored:unknown_payment";
      const want = t.baseBits + t.bonusBits - t.clawedBits;
      if (t.kind === "GIFT") {
        const gr = await reverseGiftCard(tx, t, want, "CHARGEBACK", `chargeback:${paymentId}`);
        if (gr.replay) return "replay";
        await tx.siteTopup.update({ where: { id: t.id }, data: { status: "CHARGEBACK", clawedBits: { increment: want - gr.owed }, owedBits: { increment: gr.owed } } });
        await tx.siteCustomer.update({ where: { id: t.customerId }, data: { frozenAt: new Date() } }); // the buyer, per policy
        return gr.owed ? `chargeback:gift:owed_${gr.owed}` : "chargeback:gift";
      }
      const r = want > 0 ? await clawBack(tx, t, want, "CHARGEBACK", `chargeback:${paymentId}`) : { taken: 0, owed: 0, replay: false };
      if (r.replay) return "replay";
      await voidSiteFundEntries(tx, t.id);
      await voidMegaFundEntries(tx, t.id);
      await voidMewFundEntries(tx, t.id);
      await clawFounding(tx, t, "CHARGEBACK");
      await clawFirstTopup(tx, t, "CHARGEBACK");
      await clawTwoPack(tx, t, "CHARGEBACK");
      await clawRoundTwo(tx, t, "CHARGEBACK");
      await clawReferralFriend(tx, t, "CHARGEBACK");
      await clawUnlocks(tx, t, "CHARGEBACK"); // sign-up rewards + Locked Cardbits that this first top-up released
      const back = r.owed > 0 ? await reclaimVaultCards(tx, { customerId: t.customerId, owedBits: r.owed, key: `chargeback:${paymentId}`, kind: "CHARGEBACK", ref: t.id, label: "Top-up chargeback" }) : null;
      const recovered = back?.recoveredBits ?? 0;
      await tx.siteTopup.update({
        where: { id: t.id },
        data: { status: "CHARGEBACK", clawedBits: { increment: r.taken + recovered }, owedBits: { increment: r.owed - recovered } },
      });
      await clawMilestones(tx, t.customerId, t.id, "CHARGEBACK");
      // Policy: freeze the account on any chargeback; staff reviews and unfreezes.
      await tx.siteCustomer.update({ where: { id: t.customerId }, data: { frozenAt: new Date() } });
      const tail = back?.cards ? `:cards_${back.cards}` : "";
      return r.owed - recovered ? `chargeback:owed_${r.owed - recovered}${tail}` : `chargeback${tail}`;
    });
  }

  if (type === "Card Payment Chargeback Won" || type === "Card Payment Chargeback Lost") {
    const paymentId = d.id || d.paymentId;
    if (!paymentId) return "ignored:no_payment";
    const won = type.endsWith("Won");
    return db.$transaction(async (tx) => {
      const t = await lockTopup(tx, { paymentId });
      if (!t) return "ignored:unknown_payment";
      if (t.status !== "CHARGEBACK") return "replay";
      if (won && t.kind === "GIFT") {
        await restoreGiftCard(tx, t, `chargeback:${paymentId}`);
        await tx.siteTopup.update({ where: { id: t.id }, data: { status: "CHARGEBACK_WON", clawedBits: 0, owedBits: 0 } });
        return "chargeback_won:gift";
      }
      if (won) {
        const taken = await tx.siteLedger.findUnique({ where: { idempotencyKey: `chargeback:${paymentId}` } });
        if (taken)
          await applyLedger(tx, { customerId: t.customerId, delta: -taken.delta, kind: "CHARGEBACK", idempotencyKey: `chargeback-won:${paymentId}`, ref: t.id, note: "Chargeback won: Cardbits returned" });
        const cardValue = await returnReclaimedValue(tx, { customerId: t.customerId, key: `chargeback:${paymentId}`, ref: t.id });
        await tx.siteTopup.update({
          where: { id: t.id },
          data: { status: "CHARGEBACK_WON", clawedBits: { decrement: (taken ? -taken.delta : 0) + cardValue }, owedBits: 0 },
        });
        return "chargeback_won"; // account stays frozen until staff review
      }
      await tx.siteTopup.update({ where: { id: t.id }, data: { status: "CHARGEBACK_LOST" } });
      return "chargeback_lost";
    });
  }

  return "logged";
}
