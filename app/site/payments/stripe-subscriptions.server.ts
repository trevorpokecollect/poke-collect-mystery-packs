// Pack Pass on Stripe Billing (standalone site). Trevor, Dec 1 2026: Stripe approved Cardbit, "build it
// for live". Coinflow stays the long-term primary for top-ups; Pack Pass may stay on Stripe.
//
// - SITE_PASS_PROVIDER=stripe (with a working SITE_STRIPE_* config) sells plans through Stripe hosted
//   Checkout in subscription mode. Card details never touch this app.
// - Prices are found by lookup key (cardbit_pass_<tier>) and created on first use, so the Stripe
//   dashboard needs no manual product setup. A price whose amount no longer matches the plan is replaced.
// - Cardbits are credited ONLY from a signature-verified invoice.paid webhook, after the invoice and its
//   subscription are re-read from Stripe; once per payment (creditSubscriptionPayment is idempotent).
//   Payment ids are "stripe:<payment_intent>", the same shape as top-ups, so refunds and disputes match.
// - Failed renewals mark the plan PAST_DUE (Stripe retries; perks keep a short grace, then stop).
// - Customers manage cards, plan switches, receipts and cancellation on our own page, /pass/manage (stripe-billing.server.ts).
// - A second plan paid in another tab is canceled and refunded automatically (one plan per account).
import { createHash } from "node:crypto";
import type Stripe from "stripe";
import type { PrismaClient, SiteSubscription } from "@prisma/client";
import { SITE_PAYMENT_METHODS, ensureStripeCustomer, siteStripe, siteStripeConfig, type CheckoutStart, type CheckoutUi, type SiteStripeConfig } from "./stripe-site.server";
import { cancelAtCoinflow, subscriptionsReady as coinflowPassReady } from "./coinflow-subscriptions.server";
import {
  SubscriptionError,
  TIERS,
  creditSubscriptionPayment,
  markSubscription,
  reverseSubscriptionPayment,
  startSubscription,
  tierById,
  type Tier,
} from "../play/subscriptions.server";
import { PLAN } from "../play/plan-brand";
import { finishCardUpdate } from "./stripe-billing.server";
import { sendMetaPassPurchase } from "../marketing/meta-capi.server";
export { ensureStripeCustomer };

type Env = NodeJS.ProcessEnv;
const SITE = "cardbit-site";
const KIND = "pack_pass";

/** Which processor sells Pack Pass plans. Stripe only when asked for AND configured. */
export function passProvider(env: Env = process.env): "stripe" | "coinflow" {
  return env.SITE_PASS_PROVIDER === "stripe" && siteStripeConfig(env) ? "stripe" : "coinflow";
}

/** Plans are open: SITE_SUBSCRIPTIONS=on and the chosen processor is set up. */
export function passReady(env: Env = process.env): boolean {
  if (env.SITE_SUBSCRIPTIONS !== "on") return false;
  return passProvider(env) === "stripe" ? true : coinflowPassReady(env);
}

export const lookupKey = (tier: Tier) => `cardbit_pass_${tier.id}`;
const productId = (tier: Tier) => `cardbit_pass_${tier.id}`;

type PriceApi = Pick<Stripe, "prices" | "products">;
const priceCache = new Map<string, string>();

/** The monthly Stripe price for a tier, created (with its product) the first time it's needed. */
export async function ensurePassPrice(stripe: PriceApi, tier: Tier, live: boolean): Promise<string> {
  const cacheKey = `${live ? "live" : "test"}:${tier.id}:${tier.cents}`;
  const hit = priceCache.get(cacheKey);
  if (hit) return hit;
  const found = await stripe.prices.list({ lookup_keys: [lookupKey(tier)], active: true, limit: 1 });
  const p = found.data[0];
  if (p && p.unit_amount === tier.cents && p.currency === "usd" && p.recurring?.interval === "month" && p.recurring.interval_count === 1) {
    priceCache.set(cacheKey, p.id);
    return p.id;
  }
  const name = `${PLAN.name} ${tier.name}`;
  try {
    await stripe.products.retrieve(productId(tier));
  } catch {
    await stripe.products.create({
      id: productId(tier),
      name,
      description: `${(tier.monthlyBits + tier.bonusBits).toLocaleString("en-US")} Cardbits every month plus member perks. Renews monthly until canceled.`,
      metadata: { site: SITE, kind: KIND, tier: tier.id },
    });
  }
  const created = await stripe.prices.create(
    {
      product: productId(tier),
      currency: "usd",
      unit_amount: tier.cents,
      recurring: { interval: "month", interval_count: 1 },
      lookup_key: lookupKey(tier),
      transfer_lookup_key: true,
      nickname: `${name} monthly`,
      metadata: { site: SITE, kind: KIND, tier: tier.id },
    },
    { idempotencyKey: `site-pass-price:${tier.id}:${tier.cents}` },
  );
  priceCache.set(cacheKey, created.id);
  return created.id;
}

/** Hosted Stripe Checkout for the first month of a plan. Returns the checkout URL. */
/** One-time percent-off coupon for an account's first Pack Pass month (pass_discount event, Dec 21 2026). */
export async function ensureFirstMonthCoupon(stripe: Pick<Stripe, "coupons">, pct: number): Promise<string> {
  const id = `cardbit_pass_first_${pct}`;
  try {
    const c = await stripe.coupons.retrieve(id);
    if (c.valid && c.percent_off === pct && c.duration === "once") return c.id;
  } catch (e) {
    if ((e as { code?: string }).code !== "resource_missing") throw e;
  }
  const c = await stripe.coupons.create(
    { id, percent_off: pct, duration: "once", name: `${pct}% Off Your First ${PLAN.name} Month`, metadata: { site: SITE, kind: KIND } },
    { idempotencyKey: `site-pass-coupon:${id}` },
  );
  return c.id;
}

export async function createStripePassCheckout(
  stripe: Pick<Stripe, "checkout" | "customers" | "prices" | "products"> & Partial<Pick<Stripe, "coupons">>,
  config: SiteStripeConfig,
  i: { customer: { id: string; email: string }; tier: Tier; successUrl: string; cancelUrl: string; threeDS?: "any" | "automatic"; ui?: CheckoutUi; adMeta?: Record<string, string>; firstMonthOffPct?: number | null },
): Promise<CheckoutStart> {
  const ui = i.ui ?? "hosted";
  const price = await ensurePassPrice(stripe, i.tier, config.live);
  const customer = await ensureStripeCustomer(stripe, i.customer);
  const off = i.firstMonthOffPct && stripe.coupons ? i.firstMonthOffPct : 0;
  const coupon = off ? await ensureFirstMonthCoupon(stripe as Pick<Stripe, "coupons">, off) : null;
  const meta = { site: SITE, kind: KIND, customerId: i.customer.id, tier: i.tier.id, ...(off ? { firstMonthOffPct: String(off) } : {}) };
  const session = await stripe.checkout.sessions.create(
    {
      mode: "subscription",
      customer,
      line_items: [{ price, quantity: 1 }],
      ...(coupon ? { discounts: [{ coupon }] } : {}),
      // In our own page (ui_mode "elements") the renewal terms sit next to the Pay button and the consent box;
      // Stripe allows neither cancel_url nor custom_text there.
      ...(ui === "elements"
        ? { ui_mode: "elements" as const, return_url: i.successUrl, billing_address_collection: "auto" as const }
        : {
            success_url: i.successUrl,
            cancel_url: i.cancelUrl,
            billing_address_collection: "required" as const,
            custom_text: {
              submit: {
                message: `${off ? `${off}% off your first month. ` : ""}Renews every month at $${(i.tier.cents / 100).toFixed(2)} until you cancel. Cancel any time from ${PLAN.name} or My Account on cardbit.com; perks last through the month you paid for.`,
              },
            },
          }),
      client_reference_id: i.customer.id,
      metadata: meta,
      // adMeta (consenting buyers only, see passAdMetadata) lets the first payment reach Meta as a Purchase with its value.
      subscription_data: { metadata: { ...meta, ...(i.adMeta ?? {}) }, description: `${PLAN.name} ${i.tier.name}` },
      allowed_payment_method_types: SITE_PAYMENT_METHODS,
      payment_method_options: { card: { request_three_d_secure: i.threeDS ?? "automatic" } },
    },
    // One open checkout per customer + plan per 10 minutes (double clicks reuse it).
    // The ad fields can change between clicks (consent, IP), and Stripe refuses a reused key with different parameters.
    { idempotencyKey: `site-pass:${i.customer.id}:${i.tier.id}:${ui}${off ? `:off${off}` : ""}:${Math.floor(Date.now() / 600_000)}${i.adMeta?.ad_ok ? `:${createHash("sha256").update(JSON.stringify(i.adMeta)).digest("hex").slice(0, 12)}` : ""}` },
  );
  if (ui === "elements") {
    if (!session.client_secret) throw new Error("Stripe returned no client secret.");
    return { clientSecret: session.client_secret };
  }
  if (!session.url) throw new Error("Stripe returned no Checkout URL.");
  return { url: session.url };
}

let portalConfig: { key: string; id: string } | null = null;

/** Billing portal settings for Pack Pass: update card, see invoices, cancel at period end. No plan switching. */
export async function ensurePortalConfig(stripe: Pick<Stripe, "billingPortal">, config: SiteStripeConfig, origin: string) {
  const key = `${config.live}:${origin}`;
  if (portalConfig?.key === key) return portalConfig.id;
  const list = await stripe.billingPortal.configurations.list({ active: true, limit: 100 });
  const found = list.data.find((c) => c.metadata?.site === SITE && c.metadata?.v === "1");
  const id =
    found?.id ??
    (
      await stripe.billingPortal.configurations.create({
        business_profile: { headline: `Manage your ${PLAN.name}`, privacy_policy_url: `${origin}/policies#privacy-policy`, terms_of_service_url: `${origin}/policies#terms` },
        default_return_url: `${origin}${PLAN.path}`,
        features: {
          customer_update: { enabled: false },
          invoice_history: { enabled: true },
          payment_method_update: { enabled: true },
          subscription_cancel: {
            enabled: true,
            mode: "at_period_end",
            proration_behavior: "none",
            cancellation_reason: { enabled: true, options: ["too_expensive", "unused", "missing_features", "other"] },
          },
          subscription_update: { enabled: false },
        },
        metadata: { site: SITE, v: "1" },
      })
    ).id;
  portalConfig = { key, id };
  return id;
}

/** A one-time billing portal link for this plan's Stripe customer. */
export async function createPortalLink(
  stripe: Pick<Stripe, "billingPortal" | "subscriptions">,
  config: SiteStripeConfig,
  s: SiteSubscription,
  origin: string,
) {
  if (s.provider !== "stripe") throw new SubscriptionError("not_stripe", "Billing for this plan is managed by Support@cardbit.com.", 409);
  const sub = await stripe.subscriptions.retrieve(s.providerRef);
  const customer = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const configuration = await ensurePortalConfig(stripe, config, origin);
  const session = await stripe.billingPortal.sessions.create({ customer, configuration, return_url: `${origin}${PLAN.path}` });
  return session.url;
}

/** Stop renewals at Stripe (perks last through the paid month). */
export async function cancelAtStripe(s: SiteSubscription, env: Env = process.env) {
  if (s.provider !== "stripe") return;
  const config = siteStripeConfig(env);
  if (!config) throw new SubscriptionError("processor", "Couldn't reach the processor. Email Support@cardbit.com to cancel.", 503);
  await siteStripe(config).subscriptions.update(s.providerRef, { cancel_at_period_end: true });
}

/** Cancel renewal at whichever processor holds the plan. */
export async function cancelAtProcessor(s: SiteSubscription) {
  if (s.provider === "stripe") return cancelAtStripe(s);
  return cancelAtCoinflow(s);
}

// ---------- Webhooks ----------

export type PassHooks = {
  onPaid?: (paymentId: string) => Promise<void>;
  /** First payment of a plan → Meta Conversions API Purchase (consenting buyers only). Defaults to sendMetaPassPurchase. */
  adPurchase?: typeof sendMetaPassPurchase;
  onCanceled?: (providerRef: string) => Promise<void>;
};

type PassStripe = Pick<Stripe, "checkout" | "invoices" | "subscriptions"> & Partial<Pick<Stripe, "invoicePayments" | "refunds">>;

const idOf = (v: string | { id: string } | null | undefined) => (typeof v === "string" ? v : v?.id) || null;

function subscriptionOfInvoice(inv: Stripe.Invoice): string | null {
  const parent = inv.parent?.subscription_details?.subscription;
  const legacy = (inv as unknown as { subscription?: string | { id: string } | null }).subscription;
  return idOf(parent ?? legacy ?? null);
}

/** The PaymentIntent that paid an invoice (payment ids are keyed on it, like top-ups). */
async function paymentIntentOfInvoice(stripe: PassStripe, inv: Stripe.Invoice): Promise<string | null> {
  const legacy = idOf((inv as unknown as { payment_intent?: string | { id: string } | null }).payment_intent);
  if (legacy) return legacy;
  const inline = inv.payments?.data?.find((p) => p.status === "paid" && p.payment?.type === "payment_intent");
  if (inline) return idOf(inline.payment.payment_intent);
  if (!stripe.invoicePayments || !inv.id) return null;
  const list = await stripe.invoicePayments.list({ invoice: inv.id, status: "paid", limit: 10 });
  const p = list.data.find((x) => x.payment?.type === "payment_intent");
  return p ? idOf(p.payment.payment_intent) : null;
}

const isOurs = (meta: Stripe.Metadata | null | undefined) => meta?.site === SITE && meta?.kind === KIND;

/**
 * Make sure we have a SiteSubscription row for a Stripe subscription. Returns "ok", "duplicate" (a
 * second plan for an account that already has one; canceled + refunded at Stripe) or an ignore reason.
 */
async function ensureRow(db: PrismaClient, stripe: PassStripe, sub: Stripe.Subscription): Promise<"ok" | "duplicate" | `ignored:${string}`> {
  if (!isOurs(sub.metadata)) return "ignored:not_site";
  const existing = await db.siteSubscription.findUnique({ where: { providerRef: sub.id } });
  if (existing) return "ok";
  const tier = tierById(sub.metadata.tier);
  const customerId = sub.metadata.customerId;
  if (!tier || !customerId || !(await db.siteCustomer.findUnique({ where: { id: customerId } }))) return "ignored:unmatched_subscription";
  try {
    await startSubscription(db, { customerId, tier: tier.id, provider: "stripe", providerRef: sub.id });
    return "ok";
  } catch (e) {
    if ((e as { code?: string }).code !== "exists") throw e;
    // One plan per account: undo the extra one (paid in a second tab, or before the first webhook landed).
    console.warn("[site] duplicate pack pass, canceling + refunding", sub.id, customerId);
    await stripe.subscriptions.cancel(sub.id).catch((err) => console.error("[site] duplicate pass cancel failed", sub.id, (err as Error).message));
    const inv = idOf(sub.latest_invoice);
    if (inv && stripe.refunds) {
      const invoice = await stripe.invoices.retrieve(inv);
      const pi = await paymentIntentOfInvoice(stripe, invoice);
      if (pi) await stripe.refunds.create({ payment_intent: pi, reason: "duplicate", metadata: { site: SITE, kind: KIND } }, { idempotencyKey: `site-pass-dup:${sub.id}` }).catch((err) => console.error("[site] duplicate pass refund failed", sub.id, (err as Error).message));
    }
    return "duplicate";
  }
}

/** Mark a plan active again after the customer undoes a cancel in the portal. */
async function reactivate(db: PrismaClient, providerRef: string) {
  const s = await db.siteSubscription.findUnique({ where: { providerRef } });
  if (!s || s.status !== "CANCELED" || s.cancelReason === "chargeback") return "replay";
  await db.siteSubscription.update({ where: { id: s.id }, data: { status: "ACTIVE", canceledAt: null, cancelReason: null } });
  return "reactivated";
}

/**
 * Pack Pass events. Returns null when the event isn't about a Pack Pass subscription (the top-up
 * handler owns it). Safe to replay.
 */
export async function handleStripePassEvent(
  db: PrismaClient,
  stripe: PassStripe,
  config: SiteStripeConfig,
  event: Stripe.Event,
  hooks: PassHooks = {},
): Promise<string | null> {
  if (event.livemode !== config.live) return null; // top-up handler answers ignored:mode
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const obj = event.data.object;
      if (obj.mode === "setup" && obj.metadata?.kind === "pack_pass_card") return finishCardUpdate(stripe as never, config, obj.id);
      if (obj.mode !== "subscription") return null;
      const s = await stripe.checkout.sessions.retrieve(obj.id);
      if (!isOurs(s.metadata)) return "ignored:not_site";
      const subId = idOf(s.subscription);
      if (s.status !== "complete" || !subId) return "not_complete";
      const r = await ensureRow(db, stripe, await stripe.subscriptions.retrieve(subId));
      return r === "ok" ? "subscription_created" : r;
    }
    case "invoice.paid": {
      const inv = await stripe.invoices.retrieve(event.data.object.id!);
      const subId = subscriptionOfInvoice(inv);
      if (!subId) return null;
      const sub = await stripe.subscriptions.retrieve(subId);
      if (!isOurs(sub.metadata)) return "ignored:not_site";
      if (inv.status !== "paid" || inv.currency !== "usd") return "not_paid";
      if (inv.amount_paid <= 0) return "ignored:zero_invoice";
      const row = await ensureRow(db, stripe, sub);
      if (row !== "ok") return row;
      const pi = await paymentIntentOfInvoice(stripe, inv);
      const paymentId = `stripe:${pi ?? inv.id}`;
      const paidAt = inv.status_transitions?.paid_at ? new Date(inv.status_transitions.paid_at * 1000) : undefined;
      const offPct = inv.billing_reason === "subscription_create" ? Number(sub.metadata.firstMonthOffPct) || null : null;
      const r = await creditSubscriptionPayment(db, { providerRef: subId, paymentId, cents: inv.amount_paid, currency: inv.currency, paidAt, tier: sub.metadata.tier, firstMonthOffPct: offPct });
      if (r === "credited") await hooks.onPaid?.(paymentId).catch((e) => console.error("[site] pass receipt failed", (e as Error).message));
      if (r === "credited" && inv.billing_reason === "subscription_create" && sub.metadata.customerId)
        await (hooks.adPurchase ?? sendMetaPassPurchase)({ paymentId, customerId: sub.metadata.customerId, cents: inv.amount_paid, plan: tierById(sub.metadata.tier)?.name ?? "Plan", metadata: sub.metadata }); // never throws
      return r;
    }
    case "invoice.payment_failed": {
      const subId = subscriptionOfInvoice(event.data.object);
      if (!subId) return null;
      if (!(await db.siteSubscription.findUnique({ where: { providerRef: subId } }))) return "ignored:unknown_subscription";
      return markSubscription(db, subId, "PAST_DUE", "payment_failed");
    }
    case "customer.subscription.updated": {
      if (!isOurs(event.data.object.metadata)) return null;
      const sub = await stripe.subscriptions.retrieve(event.data.object.id);
      if (!(await db.siteSubscription.findUnique({ where: { providerRef: sub.id } }))) {
        const r = await ensureRow(db, stripe, sub);
        if (r !== "ok") return r;
      }
      if (sub.status === "canceled") return markSubscription(db, sub.id, "EXPIRED");
      if (sub.cancel_at_period_end || sub.cancel_at) {
        const r = await markSubscription(db, sub.id, "CANCELED", sub.cancellation_details?.reason || "customer_portal");
        if (r === "canceled") await hooks.onCanceled?.(sub.id).catch((e) => console.error("[site] pass cancel email failed", (e as Error).message));
        return r;
      }
      if (sub.status === "past_due" || sub.status === "unpaid") return markSubscription(db, sub.id, "PAST_DUE", sub.status);
      if (sub.status === "active") return reactivate(db, sub.id);
      return "logged";
    }
    case "customer.subscription.deleted": {
      if (!isOurs(event.data.object.metadata)) return null;
      return markSubscription(db, event.data.object.id, "EXPIRED", "ended");
    }
    default:
      return null;
  }
}

/**
 * Refunds and disputes on a Pack Pass payment (called when no top-up owns the payment). A dispute also
 * stops renewals at Stripe; reverseSubscriptionPayment freezes the account (policy: freeze on chargeback).
 */
export async function reverseStripePassPayment(db: PrismaClient, stripe: Partial<Pick<Stripe, "subscriptions">>, event: Stripe.Event): Promise<string | null> {
  let pi: string | null = null;
  let kind: "REFUND" | "CHARGEBACK";
  if (event.type === "charge.refunded") {
    pi = idOf(event.data.object.payment_intent);
    kind = "REFUND";
  } else if (event.type === "charge.dispute.created") {
    pi = idOf(event.data.object.payment_intent);
    kind = "CHARGEBACK";
  } else return null;
  if (!pi) return null;
  const paymentId = `stripe:${pi}`;
  const pay = await db.siteSubscriptionPayment.findUnique({ where: { paymentId } });
  if (!pay) return null;
  const r = await reverseSubscriptionPayment(db, paymentId, kind);
  if (kind === "CHARGEBACK" && stripe.subscriptions) {
    const s = await db.siteSubscription.findUnique({ where: { id: pay.subscriptionId } });
    if (s?.provider === "stripe")
      await stripe.subscriptions.cancel(s.providerRef).catch((e) => console.error("[site] pass cancel after dispute failed", s.providerRef, (e as Error).message));
  }
  return r;
}

/** Events the live webhook endpoint must send (top-ups + Pack Pass). */
export const SITE_STRIPE_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "charge.refunded",
  "charge.dispute.created",
  "charge.dispute.closed",
  "invoice.paid",
  "invoice.payment_failed",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "radar.early_fraud_warning.created",
] as const;

export { TIERS };
