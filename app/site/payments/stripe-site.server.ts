// Stripe top-ups for the standalone site (live since Dec 1 2026 with Stripe's written approval; Coinflow stays
// available as the other processor). Live keys need SITE_STRIPE_LIVE_APPROVED=yes. Checkout runs inside our own
// Buy Cardbits window (Stripe Elements, ui_mode "elements") when SITE_STRIPE_PUBLISHABLE_KEY is set, otherwise on
// Stripe's hosted page. Either way Cardbits are credited only from a
// signed webhook after the session is re-read from Stripe. Crediting/refund/chargeback rules are
// shared with Coinflow (handleCoinflowEvent) so both processors behave the same.
import Stripe from "stripe";
import type { PrismaClient, SiteTopup } from "@prisma/client";
import { handleCoinflowEvent, type WebhookDeps } from "./coinflow.server";
import { taxesTopup, topupTaxCode } from "./sales-tax.server";

type Env = NodeJS.ProcessEnv;

export type SiteStripeConfig = { secretKey: string; webhookSecret: string; live: boolean; publishableKey?: string | null };

export function siteStripeConfig(env: Env = process.env): SiteStripeConfig | null {
  const secretKey = env.SITE_STRIPE_SECRET_KEY ?? "";
  const webhookSecret = env.SITE_STRIPE_WEBHOOK_SECRET ?? "";
  const live = /^(sk|rk)_live_/.test(secretKey);
  const test = /^(sk|rk)_test_/.test(secretKey);
  if ((!live && !test) || !webhookSecret.startsWith("whsec_")) return null;
  if (live && env.SITE_STRIPE_LIVE_APPROVED !== "yes") return null;
  // Publishable key for the on-site card form (Stripe Elements). Must be the same mode as the secret key.
  const pk = (env.SITE_STRIPE_PUBLISHABLE_KEY ?? "").trim();
  const publishableKey = (live ? /^pk_live_\w+$/ : /^pk_test_\w+$/).test(pk) ? pk : null;
  return { secretKey, webhookSecret, live, publishableKey };
}

/** Payment methods offered: cards (incl. Apple Pay / Google Pay wallets), Link (cards and Link's bank payments, which Stripe
 *  settles as a Link payment) and Cash App Pay. Link was off for part of Dec 4 2026; Trevor turned it back on the same day.
 *  No buy-now-pay-later or plain ACH debits for store credit (slow to settle and easy to reverse). */
export const SITE_PAYMENT_METHODS = ["card", "link", "cashapp"];

/** Checkout on our own page (Stripe Elements inside the Buy Cardbits window) when a publishable key is set. */
export const embeddedCheckout = (config: SiteStripeConfig | null) => Boolean(config?.publishableKey);
/** The key the Buy window may start Stripe with before our own answer (SITE_FAST_PAY), or null when top-ups don't use Stripe on our page. */
export const earlyStripeKey = (env: Env = process.env) => (topupProvider(env) === "stripe" ? siteStripeConfig(env)?.publishableKey ?? null : null);
export type CheckoutUi = "hosted" | "elements";
export type CheckoutStart =
  | { url: string; clientSecret?: undefined; totalCents?: undefined; taxCents?: undefined }
  | { clientSecret: string; url?: undefined; totalCents?: number; taxCents?: number };

/** Which processor sells top-ups: SITE_PAYMENT_PROVIDER=stripe switches to Stripe when configured. */
export function topupProvider(env: Env = process.env): "coinflow" | "stripe" {
  return env.SITE_PAYMENT_PROVIDER === "stripe" && siteStripeConfig(env) ? "stripe" : "coinflow";
}

/** The Stripe customer for a site customer: reused by email + metadata, created once otherwise. */
export async function ensureStripeCustomer(stripe: Pick<Stripe, "customers">, c: { id: string; email: string }) {
  const list = await stripe.customers.list({ email: c.email, limit: 20 });
  const mine = list.data.find((x) => !("deleted" in x && x.deleted) && x.metadata?.cardbitCustomerId === c.id);
  if (mine) return mine.id;
  const made = await stripe.customers.create(
    { email: c.email, metadata: { cardbitCustomerId: c.id, site: "cardbit-site" } },
    { idempotencyKey: `site-customer:${c.id}` },
  );
  return made.id;
}

let client: { key: string; stripe: Stripe } | null = null;
export function siteStripe(config: SiteStripeConfig) {
  if (!client || client.key !== config.secretKey) client = { key: config.secretKey, stripe: new Stripe(config.secretKey, { maxNetworkRetries: 2 }) };
  return client.stripe;
}

/** The one line item of a top-up session: the Cardbits (with any bonus) at the pre-tax price. Shared by session
 *  create and the Buy Cardbits sheet's amount change, so both describe the purchase the same way. */
export function topupLineItem(t: Pick<SiteTopup, "cents" | "baseBits" | "bonusBits" | "kind">, taxed: boolean, env: Env = process.env) {
  const total = t.baseBits + t.bonusBits;
  const gift = t.kind === "GIFT";
  return {
    quantity: 1,
    price_data: {
      currency: "usd",
      unit_amount: t.cents,
      product_data: {
        name: gift ? `Cardbits Gift Card (${total.toLocaleString("en-US")} Cardbits)` : `${total.toLocaleString("en-US")} Cardbits`,
        description: gift ? "Emailed to your recipient. Gift cards are final sale." : "Cardbits are final sale.",
        ...(taxed ? { tax_code: topupTaxCode(env) } : {}),
      },
      ...(taxed ? { tax_behavior: "exclusive" as const } : {}),
    },
  };
}

/**
 * Buy Cardbits sheet (Dec 5 2026): the shopper changed the amount or promo code after the payment buttons loaded.
 * The open Checkout Session gets the new line item (Stripe Tax recomputes any tax), so Apple Pay / Google Pay and
 * the card form charge the new total without a new session. Call with the SiteTopup already updated inside the
 * caller's transaction, so a Stripe failure rolls the row back too. Returns what the shopper now pays.
 */
export async function updateStripeTopupSession(stripe: Pick<Stripe, "checkout">, sessionId: string, t: SiteTopup, env: Env = process.env) {
  const s = await stripe.checkout.sessions.update(sessionId, { line_items: [topupLineItem(t, taxesTopup(t.billingState, env), env)] });
  const taxCents = s.total_details?.amount_tax ?? 0;
  return { totalCents: s.amount_total ?? t.cents + taxCents, taxCents };
}

/** Whether an open elements session can still take an amount change for this top-up, and its 3-D Secure setting. */
export async function openTopupSession(stripe: Pick<Stripe, "checkout">, sessionId: string, topupId: string) {
  if (!/^cs_(test|live)_\w+$/.test(sessionId)) return null;
  const s = await stripe.checkout.sessions.retrieve(sessionId);
  if (s.metadata?.topupId !== topupId || s.status !== "open" || s.payment_status !== "unpaid" || s.ui_mode !== "elements") return null;
  return { threeDS: (s.payment_method_options?.card?.request_three_d_secure ?? "automatic") as string };
}

export async function createStripeCheckout(
  stripe: Pick<Stripe, "checkout"> & Partial<Pick<Stripe, "customers">>,
  t: SiteTopup,
  email: string,
  urls: { success: string; cancel: string },
  threeDS: "any" | "automatic" = "automatic",
  ui: CheckoutUi = "hosted",
  env: Env = process.env,
): Promise<CheckoutStart> {
  const gift = t.kind === "GIFT";
  const meta = { topupId: t.id, customerId: t.customerId, site: "cardbit-site", ...(gift ? { kind: "gift_card" } : {}) };
  // Sales tax (Alabama only, SITE_TAX_STATES): Stripe Tax adds state + local tax on top of the package price from
  // the billing address. The address we already collected (state + ZIP) is put on the Stripe customer first, so the
  // tax is known when the window opens and shown as its own line before Pay.
  const taxed = taxesTopup(t.billingState, env);
  let who: { customer: string; customer_update?: { address: "auto" } } | { customer_email: string } = { customer_email: email };
  if (taxed) {
    if (!stripe.customers) throw new Error("Stripe customers API needed for taxed top-ups.");
    const customer = await ensureStripeCustomer(stripe as Pick<Stripe, "customers">, { id: t.customerId, email });
    await stripe.customers.update(customer, { address: { country: "US", state: t.billingState, postal_code: t.billingZip } });
    // Stripe's hosted page asks for the full billing address and recomputes tax from it.
    who = ui === "elements" ? { customer } : { customer, customer_update: { address: "auto" } };
  }
  const session = await stripe.checkout.sessions.create(
    {
      mode: "payment",
      ...who,
      line_items: [topupLineItem(t, taxed, env)],
      ...(taxed ? { automatic_tax: { enabled: true } } : {}),
      ...(ui === "elements"
        ? { ui_mode: "elements" as const, return_url: urls.success, billing_address_collection: "auto" as const }
        : { success_url: urls.success, cancel_url: urls.cancel, billing_address_collection: "required" as const }),
      client_reference_id: t.id,
      metadata: meta,
      payment_intent_data: { metadata: meta, statement_descriptor_suffix: "CARDBITS" },
      allowed_payment_method_types: SITE_PAYMENT_METHODS,
      payment_method_options: { card: { request_three_d_secure: threeDS } },
    },
    { idempotencyKey: `site-topup:${t.id}:${ui}${taxed ? ":tax" : ""}` },
  );
  if (ui === "elements") {
    if (!session.client_secret) throw new Error("Stripe returned no client secret.");
    const taxCents = session.total_details?.amount_tax ?? 0;
    return { clientSecret: session.client_secret, totalCents: session.amount_total ?? t.cents + taxCents, taxCents };
  }
  if (!session.url) throw new Error("Stripe returned no Checkout URL.");
  return { url: session.url };
}

/** Stripe Radar's verdict on the payment (risk_level normal/elevated/highest, risk_score with Radar for Fraud Teams). */
async function radarRisk(stripe: Partial<Pick<Stripe, "paymentIntents">>, paymentIntent: string) {
  if (!stripe.paymentIntents) return { risk: null, fingerprint: null };
  try {
    const intent = await stripe.paymentIntents.retrieve(paymentIntent, { expand: ["latest_charge"] });
    const charge = intent.latest_charge;
    const outcome = charge && typeof charge !== "string" ? charge.outcome : null;
    // Card fingerprint (Stripe's per-card hash, no card data): lets the referral check spot one card on two accounts.
    const fingerprint = charge && typeof charge !== "string" ? charge.payment_method_details?.card?.fingerprint ?? null : null;
    return { risk: outcome ? { level: outcome.risk_level ?? null, score: outcome.risk_score ?? null } : null, fingerprint };
  } catch (e) {
    console.warn("[site] radar lookup failed", (e as Error).message);
    return { risk: null, fingerprint: null };
  }
}

const pi = (v: string | { id: string } | null | undefined) => (typeof v === "string" ? v : v?.id) || null;

/**
 * Checks one Checkout Session with Stripe right after the shopper paid in the window, so Cardbits land without
 * waiting for the webhook. Only credits when Stripe says the session belongs to this top-up and is paid; the
 * credit itself is the webhook's once-only path. Returns true when it ran the credit path.
 */
export async function syncStripeTopup(deps: WebhookDeps, sessionId: string, topupId: string, env: Env = process.env, client?: Pick<Stripe, "checkout"> & Partial<Pick<Stripe, "paymentIntents">>) {
  const config = siteStripeConfig(env);
  if (!config) return false;
  const stripe = client ?? siteStripe(config);
  const s = await stripe.checkout.sessions.retrieve(sessionId);
  if (s.metadata?.topupId !== topupId || s.livemode !== config.live) return false;
  if (s.status !== "complete" || s.payment_status !== "paid") return false;
  const event = { type: "checkout.session.completed", livemode: config.live, data: { object: { id: s.id } } } as unknown as Stripe.Event;
  await handleSiteStripeEvent(deps, stripe, config, event);
  return true;
}

/** Handles one signature-verified Stripe event for site top-ups. Safe to replay. */
export async function handleSiteStripeEvent(
  deps: WebhookDeps,
  stripe: Pick<Stripe, "checkout"> & Partial<Pick<Stripe, "paymentIntents">>,
  config: SiteStripeConfig,
  event: Stripe.Event,
): Promise<string> {
  if (event.livemode !== config.live) return "ignored:mode";
  const db: PrismaClient = deps.db;
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const s = await stripe.checkout.sessions.retrieve(event.data.object.id);
      const topupId = s.metadata?.topupId;
      const paymentIntent = pi(s.payment_intent);
      if (s.metadata?.site !== "cardbit-site" || !topupId) return "ignored:not_site";
      if (s.status !== "complete" || s.payment_status !== "paid" || s.mode !== "payment" || s.currency !== "usd" || !paymentIntent)
        return "not_paid";
      const t = await db.siteTopup.findUnique({ where: { id: topupId } });
      if (!t || t.provider !== "stripe") return "ignored:unknown_topup";
      const radar = await radarRisk(stripe, paymentIntent);
      // Sales tax is paid on top of the package price: the pre-tax subtotal must match the top-up, tax is recorded apart.
      const taxCents = s.total_details?.amount_tax ?? 0;
      return handleCoinflowEvent(deps, {
        eventType: "Settled",
        data: {
          id: `stripe:${paymentIntent}`,
          subtotal: { cents: s.amount_total == null ? -1 : s.amount_total - taxCents, currency: "USD" },
          tax: taxCents > 0 ? { cents: taxCents, state: t.billingState } : null,
          webhookInfo: { topupId, customerId: s.metadata?.customerId },
          risk: radar.risk,
          cardFingerprint: radar.fingerprint,
        },
      });
    }
    case "charge.refunded": {
      const ch = event.data.object;
      const paymentIntent = pi(ch.payment_intent);
      if (!paymentIntent) return "ignored:no_payment";
      // amount_refunded is cumulative: this event's refund = new total - previous total.
      const prev = (event.data.previous_attributes as { amount_refunded?: number } | undefined)?.amount_refunded ?? 0;
      const cents = ch.amount_refunded - prev;
      if (cents <= 0) return "ignored:no_new_refund";
      return handleCoinflowEvent(deps, {
        eventType: "Refund",
        data: { paymentId: `stripe:${paymentIntent}`, refundId: `stripe:${paymentIntent}:${ch.amount_refunded}`, totals: { subtotal: { cents } } },
      });
    }
    case "charge.dispute.created": {
      const paymentIntent = pi(event.data.object.payment_intent);
      if (!paymentIntent) return "ignored:no_payment";
      return handleCoinflowEvent(deps, { eventType: "Card Payment Chargeback Opened", data: { id: `stripe:${paymentIntent}` } });
    }
    case "charge.dispute.closed": {
      const d = event.data.object;
      const paymentIntent = pi(d.payment_intent);
      if (!paymentIntent) return "ignored:no_payment";
      if (d.status !== "won" && d.status !== "lost") return "ignored:dispute_status";
      return handleCoinflowEvent(deps, {
        eventType: d.status === "won" ? "Card Payment Chargeback Won" : "Card Payment Chargeback Lost",
        data: { id: `stripe:${paymentIntent}` },
      });
    }
    default:
      return "logged";
  }
}
