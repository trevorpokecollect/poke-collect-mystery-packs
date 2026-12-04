// Manage Pack Pass (our own page at /pass/manage, in place of Stripe's billing portal). Trevor, Dec 2 2026:
// "Can we do a custom page for the managing billing?"
//
// Everything is read from and written to Stripe through the API; card details are only ever typed into Stripe's
// own fields (a Checkout Session in setup mode, mounted with Elements on our page).
//
// - Plan changes take effect at the next renewal (proration none): the next invoice charges the new price and
//   invoice.paid credits the new plan's Cardbits (creditSubscriptionPayment switches the row's tier only when the
//   paid amount matches the new plan). Nothing is charged or credited mid-month, so no partial grants.
// - Cancel = cancel at period end (existing requestCancel + webhook). Resume undoes it before the period ends.
// - New card = setup-mode Checkout Session; once complete, its payment method becomes the subscription's and
//   the customer's default (from the page right away, and again from the webhook if the tab was closed).
import type Stripe from "stripe";
import type { PrismaClient, SiteSubscription } from "@prisma/client";
import { SITE_PAYMENT_METHODS, siteStripe, siteStripeConfig, type SiteStripeConfig } from "./stripe-site.server";
import { ensurePassPrice } from "./stripe-subscriptions.server";
import { SubscriptionError, TIERS, tierById, type Tier } from "../play/subscriptions.server";
import { PLAN } from "../play/plan-brand";

const SITE = "cardbit-site";
const CARD_KIND = "pack_pass_card";

type BillingStripe = Pick<Stripe, "subscriptions" | "invoices" | "checkout" | "customers" | "paymentMethods" | "prices" | "products">;

export type CardOnFile = { label: string; detail: string | null; brand: string | null };
export type InvoiceRow = { id: string; number: string | null; date: Date; cents: number; status: string; url: string | null; pdf: string | null };
export type BillingView = {
  stripeStatus: string;
  /** Tier the customer is on now (the local row: perks and this month's Cardbits). */
  tier: Tier;
  /** Tier the next renewal charges, when a plan change is scheduled. */
  nextTier: Tier | null;
  cancelAtPeriodEnd: boolean;
  periodEnd: Date | null;
  nextCents: number | null;
  card: CardOnFile | null;
  invoices: InvoiceRow[];
};

const idOf = (v: string | { id: string } | null | undefined) => (typeof v === "string" ? v : v?.id) || null;
const cap = (s: string) => s.replace(/(^|[\s_-])([a-z])/g, (_m, a: string, b: string) => (a === "_" || a === "-" ? " " : a) + b.toUpperCase());
const BRANDS: Record<string, string> = { amex: "American Express", diners: "Diners Club", discover: "Discover", jcb: "JCB", mastercard: "Mastercard", unionpay: "UnionPay", visa: "Visa", eftpos_au: "Eftpos", cartes_bancaires: "Cartes Bancaires" };
const WALLETS: Record<string, string> = { apple_pay: "Apple Pay", google_pay: "Google Pay", link: "Link", samsung_pay: "Samsung Pay" };

/** How a saved payment method reads on the page ("Visa •••• 6913", "Expires 04/29"). */
export function describePaymentMethod(pm: Stripe.PaymentMethod | null | undefined): CardOnFile | null {
  if (!pm) return null;
  if (pm.type === "card" && pm.card) {
    const brand = BRANDS[pm.card.brand] || cap(pm.card.brand || "Card");
    const wallet = pm.card.wallet?.type ? WALLETS[pm.card.wallet.type] : null;
    return {
      label: `${brand} •••• ${pm.card.last4}${wallet ? ` (${wallet})` : ""}`,
      detail: pm.card.exp_month && pm.card.exp_year ? `Expires ${String(pm.card.exp_month).padStart(2, "0")}/${String(pm.card.exp_year).slice(-2)}` : null,
      brand: pm.card.brand || null,
    };
  }
  if (pm.type === "link") return { label: "Link", detail: pm.link?.email ? `Pays from your Link account` : null, brand: "link" };
  if (pm.type === "cashapp") return { label: "Cash App Pay", detail: pm.cashapp?.cashtag ? `${pm.cashapp.cashtag}` : null, brand: "cashapp" };
  return { label: cap(pm.type), detail: null, brand: pm.type };
}

/** The tier a Stripe subscription renews on (its price's lookup key, else its metadata). */
function tierOfSubscription(sub: Stripe.Subscription): Tier | null {
  const price = sub.items.data[0]?.price;
  const fromKey = price?.lookup_key?.startsWith("cardbit_pass_") ? tierById(price.lookup_key.slice("cardbit_pass_".length)) : null;
  return fromKey ?? tierById(sub.metadata?.tier) ?? null;
}

async function loadSub(stripe: BillingStripe, s: SiteSubscription) {
  if (s.provider !== "stripe") throw new SubscriptionError("not_stripe", "Billing for this plan is handled by Support@cardbit.com.", 409);
  const sub = await stripe.subscriptions.retrieve(s.providerRef, { expand: ["default_payment_method", "customer"] });
  if (sub.metadata?.customerId !== s.customerId) throw new SubscriptionError("not_yours", "This plan isn't on your account.", 403);
  return sub;
}

/** Everything the Manage page shows, read live from Stripe. */
export async function billingView(stripe: BillingStripe, s: SiteSubscription): Promise<BillingView> {
  const sub = await loadSub(stripe, s);
  const customer = typeof sub.customer === "string" ? null : sub.customer;
  const customerId = idOf(sub.customer)!;
  let pm = typeof sub.default_payment_method === "object" ? sub.default_payment_method : null;
  if (!pm && customer && !("deleted" in customer && customer.deleted)) {
    const def = idOf((customer as Stripe.Customer).invoice_settings?.default_payment_method as string | Stripe.PaymentMethod | null);
    if (def) pm = await stripe.paymentMethods.retrieve(def).catch(() => null);
  }
  const inv = await stripe.invoices.list({ customer: customerId, subscription: sub.id, limit: 12 });
  const tier = tierById(s.tier) ?? tierOfSubscription(sub)!;
  const renews = tierOfSubscription(sub);
  const item = sub.items.data[0];
  const periodEnd = item?.current_period_end ? new Date(item.current_period_end * 1000) : s.currentPeriodEnd;
  return {
    stripeStatus: sub.status,
    tier,
    nextTier: renews && renews.id !== tier.id ? renews : null,
    cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end || sub.cancel_at),
    periodEnd,
    nextCents: item?.price?.unit_amount ?? null,
    card: describePaymentMethod(pm),
    invoices: inv.data
      .filter((i) => i.status !== "draft")
      .map((i) => ({
        id: i.id!,
        number: i.number,
        date: new Date((i.status_transitions?.paid_at || i.created) * 1000),
        cents: i.status === "paid" ? i.amount_paid : i.amount_due,
        status: i.status || "open",
        url: i.hosted_invoice_url ?? null,
        pdf: i.invoice_pdf ?? null,
      })),
  };
}

/**
 * Switch plans from the next renewal. The current month stays as paid (perks and Cardbits unchanged); the next
 * charge is the new plan's price. Choosing the current plan again undoes a scheduled switch.
 */
export async function changePlanAtRenewal(stripe: BillingStripe, config: SiteStripeConfig, s: SiteSubscription, next: Tier) {
  if (s.status !== "ACTIVE") throw new SubscriptionError("not_active", s.status === "CANCELED" ? "Turn renewal back on before switching plans." : "Your plan needs a successful payment before you can switch.", 409);
  const sub = await loadSub(stripe, s);
  if (sub.status !== "active") throw new SubscriptionError("not_active", "Your plan needs a successful payment before you can switch.", 409);
  if (sub.cancel_at_period_end || sub.cancel_at) throw new SubscriptionError("canceled", "Turn renewal back on before switching plans.", 409);
  const item = sub.items.data[0];
  if (!item) throw new SubscriptionError("processor", "Couldn't read your plan. Please try again.", 502);
  if (tierOfSubscription(sub)?.id === next.id) return "unchanged" as const;
  const price = await ensurePassPrice(stripe, next, config.live);
  await stripe.subscriptions.update(
    sub.id,
    {
      items: [{ id: item.id, price }],
      proration_behavior: "none",
      metadata: { ...sub.metadata, tier: next.id },
      description: `${PLAN.name} ${next.name}`,
    },
    { idempotencyKey: `site-pass-switch:${sub.id}:${next.id}:${Math.floor(Date.now() / 60_000)}` },
  );
  return next.id === s.tier ? ("undone" as const) : ("scheduled" as const);
}

/** Turn renewal back on (undo a cancel) before the paid month ends. */
export async function resumeRenewal(db: PrismaClient, stripe: BillingStripe, s: SiteSubscription) {
  if (s.status !== "CANCELED" || s.cancelReason === "chargeback") throw new SubscriptionError("not_canceled", "This plan can't be renewed from here. Email Support@cardbit.com.", 409);
  if (s.currentPeriodEnd && s.currentPeriodEnd <= new Date()) throw new SubscriptionError("ended", `Your plan has ended. Join again on the ${PLAN.name} page.`, 409);
  const sub = await loadSub(stripe, s);
  if (sub.status === "canceled") throw new SubscriptionError("ended", `Your plan has ended. Join again on the ${PLAN.name} page.`, 409);
  await stripe.subscriptions.update(sub.id, { cancel_at_period_end: false });
  // Same as the customer.subscription.updated webhook (reactivate), done now so the page is right at once.
  await db.siteSubscription.updateMany({ where: { id: s.id, status: "CANCELED" }, data: { status: "ACTIVE", canceledAt: null, cancelReason: null } });
}

/** A setup-mode Checkout Session for a new card, mounted with Elements on the Manage page. */
export async function startCardUpdate(stripe: BillingStripe, s: SiteSubscription, returnUrl: string) {
  const sub = await loadSub(stripe, s);
  const session = await stripe.checkout.sessions.create(
    {
      mode: "setup",
      ui_mode: "elements",
      currency: "usd",
      customer: idOf(sub.customer)!,
      return_url: returnUrl,
      allowed_payment_method_types: SITE_PAYMENT_METHODS,
      client_reference_id: s.customerId,
      metadata: { site: SITE, kind: CARD_KIND, customerId: s.customerId, subscription: sub.id },
      setup_intent_data: { metadata: { site: SITE, kind: CARD_KIND, customerId: s.customerId, subscription: sub.id } },
    },
    { idempotencyKey: `site-pass-card:${sub.id}:${Math.floor(Date.now() / 600_000)}` },
  );
  if (!session.client_secret) throw new Error("Stripe returned no client secret.");
  return { clientSecret: session.client_secret };
}

/**
 * Make a completed card-update session's payment method the default for the plan and the customer. Safe to
 * repeat. customerId (when given) must own the session.
 */
export async function finishCardUpdate(stripe: BillingStripe, config: SiteStripeConfig, sessionId: string, customerId?: string): Promise<string> {
  const cs = await stripe.checkout.sessions.retrieve(sessionId, { expand: ["setup_intent"] });
  if (cs.metadata?.site !== SITE || cs.metadata?.kind !== CARD_KIND) return "ignored:not_card_update";
  if (cs.livemode !== config.live) return "ignored:mode";
  if (customerId && cs.metadata.customerId !== customerId) return "ignored:not_yours";
  if (cs.mode !== "setup" || cs.status !== "complete") return "not_complete";
  const si = typeof cs.setup_intent === "object" ? cs.setup_intent : null;
  const pm = idOf(si?.payment_method as string | Stripe.PaymentMethod | null | undefined);
  if (!si || si.status !== "succeeded" || !pm) return "not_complete";
  const subId = cs.metadata.subscription;
  const sub = await stripe.subscriptions.retrieve(subId);
  if (sub.metadata?.customerId !== cs.metadata.customerId) return "ignored:not_yours";
  const customer = idOf(sub.customer)!;
  if (idOf(sub.default_payment_method) !== pm) await stripe.subscriptions.update(subId, { default_payment_method: pm });
  await stripe.customers.update(customer, { invoice_settings: { default_payment_method: pm } });
  return "card_updated";
}

/** The Stripe client + config for the Manage page, or null when Stripe isn't set up. */
export function billingStripe(env: NodeJS.ProcessEnv = process.env) {
  const config = siteStripeConfig(env);
  return config ? { config, stripe: siteStripe(config) as unknown as BillingStripe } : null;
}

export { TIERS };
