// Pay to Ship (Trevor, Dec 23 2026: "We can also build the pay to ship option, but it needs to calculate actual postage").
//
// 600 Cardbits stays the normal way to ship. This adds a second choice: pay the carrier's own postage by card, Apple Pay
// or Google Pay. The price is a live label rate for this address and this parcel (weight, size and any required insurance
// or signature), the same rate the shipping desk buys. Cardbit covers the card fee.
// - Postage buys no Cardbits. It is not a top-up: no bonus, no unlock, no first-purchase offer (SiteShipPayment, never SiteTopup).
// - The shipment is made only after Stripe says the postage is paid. If the cards are gone by then, the card is refunded.
// - Canceling the shipment refunds the postage to the card (service.server.ts cancelShipment).
// - One Stripe session per quote; everything below can be replayed (webhook, the page's own check, the sweep).
// Off for customers: SITE_PAY_SHIP = staff (default) | half | on | off.
import type { PrismaClient, SiteShipPayment } from "@prisma/client";
import type Stripe from "stripe";
import { onceAcrossCopies } from "../core/lease.server";
import { advisoryLock } from "../core/lock-wait.server";
import { GuardRefused, assertShipAllowed, takeToken, threeDSecureFor } from "../core/guard.server";
import { addNotice } from "../engage/notices.server";
import { SITE_PAYMENT_METHODS, type SiteStripeConfig } from "../payments/stripe-site.server";
import { regionProofFor } from "../region-proof.server";
import { RegionBlocked, assertAllowedRegion, zipStateMismatch } from "../region.server";
import { PackageError, planParcel } from "./packages.server";
import { ShippingError, contentsOf, createShipment, resolveFee, type ShippingDeps } from "./service.server";
import { CopyLockError, FeePaymentError } from "./types";
import type { Address, Rate } from "./shippo.server";

/** A quote can be paid for this long. The card form opened from it may finish later; that payment is still honored. */
export const QUOTE_MINUTES = 30;
/** Card forms opened in a day without paying (card testing). */
export const MAX_UNPAID_A_DAY = 10;
const MIN_CENTS = 50; // Stripe's smallest charge
const MAX_CENTS = 20_000;

type PayCustomer = { id: string; email: string; createdAt: Date; riskStatus: string; frozenAt: Date | null; closedAt: Date | null };
type PayStripe = Pick<Stripe, "checkout"> & { refunds?: Pick<Stripe["refunds"], "create"> };

export type PostageQuote = { payId: string; cents: number; carrier: string; service: string; days: number | null; expiresAt: string };

/** Cheapest tracked rate. Media and library mail can't carry cards; everything else Shippo returns is tracked. */
export function postageRate(rates: Rate[], services?: string[] | null): Rate | null {
  const ok = rates.filter(
    (r) => Number.isInteger(r.amountCents) && r.amountCents >= MIN_CENTS && r.amountCents <= MAX_CENTS && !/media|library|letter/i.test(r.serviceToken) && (!services?.length || services.includes(r.serviceToken)),
  );
  return ok.sort((a, b) => a.amountCents - b.amountCents || (a.days ?? 99) - (b.days ?? 99))[0] ?? null;
}

function assertOpen(c: PayCustomer) {
  if (c.frozenAt || c.closedAt) throw new GuardRefused("ship_hold", "This account is on hold. Contact support@cardbit.com.", 403);
}

/** Live postage for these cards to this address. Returns {free:true} when they ship free anyway. `look` (staff only) shows the
 *  price even then: nothing is saved, so there is nothing to pay. */
export async function quotePostage(
  deps: ShippingDeps,
  customer: PayCustomer,
  input: { copyIds: string[]; address: Address; ip: string | null; staffTest: boolean; look?: boolean },
): Promise<{ free: true } | PostageQuote> {
  const { db } = deps;
  const now = deps.now?.() ?? new Date(), look = Boolean(input.look && input.staffTest);
  assertOpen(customer);
  if (!deps.provider) throw new ShippingError("Live postage isn't available right now. You can still ship for 600 Cardbits.", "PROVIDER_MISSING");
  await assertShipAllowed(db, customer.id);
  if (!(await takeToken(`c:${customer.id}:postage-quote`, { perMinute: 8, perHour: 40 }, now.getTime(), db)))
    throw new GuardRefused("rate_limited", "You're going a little fast. Wait a minute and try again.");
  const copyIds = [...new Set(input.copyIds)];
  if (!copyIds.length || copyIds.length !== input.copyIds.length) throw new ShippingError("Choose each held card once.", "DUPLICATE_COPY");
  const held = await db.siteCopy.findMany({ where: { id: { in: copyIds }, ownerId: customer.id, status: "VAULTED" }, select: { id: true } });
  if (held.length !== copyIds.length) {
    const ok = new Set(held.map((c) => c.id));
    throw new CopyLockError("Some cards are no longer in your vault.", copyIds.filter((id) => !ok.has(id)));
  }
  const { fee } = await resolveFee(deps, { customerId: customer.id, customerEmail: customer.email, copyIds, staffTest: input.staffTest, method: "CARDBITS" }, now);
  if (fee.kind === "FREE" && !look) return { free: true };

  const region = (a: Address, geo: ShippingDeps["geo"]) =>
    assertAllowedRegion({ action: "shipping", billing: { country: a.country, state: a.state }, shipping: { country: a.country, state: a.state }, ip: input.ip }, geo, regionProofFor(db, customer.id));
  await region(input.address, input.staffTest ? null : deps.geo);
  const check = await deps.provider.validateAddress(input.address);
  if (!check.valid)
    throw new ShippingError("We couldn't verify that address with the carrier.", "ADDRESS_INVALID", check.messages.length ? check.messages : ["Check the street, city, state and ZIP."]);
  const address: Address = { ...check.address, email: input.address.email, phone: input.address.phone };
  const typed = String(input.address.state || "").trim().toUpperCase(), carrier = String(address.state || "").trim().toUpperCase();
  if (typed && carrier && typed !== carrier) throw zipStateMismatch(typed, carrier);
  await region(address, null);

  const c = await contentsOf(db, customer.id, copyIds);
  let plan;
  try {
    plan = await planParcel(db, c.cards, undefined, c.items, c.extras);
  } catch (e) {
    if (e instanceof PackageError) throw new ShippingError(e.message, "BAD_PACKAGE");
    throw e;
  }
  const rate = postageRate(await deps.provider.rates(deps.from, address, plan.parcel, `quote:${customer.id}`), deps.services);
  if (!rate) throw new ShippingError("The carrier has no rate for that address right now. You can still ship for 600 Cardbits.", "NO_RATE");
  if (look) return { payId: "", cents: rate.amountCents, carrier: rate.carrier, service: rate.service, days: rate.days, expiresAt: now.toISOString() };
  const row = await db.siteShipPayment.create({
    data: {
      customerId: customer.id, copyIds, address: address as object, cents: rate.amountCents, carrier: rate.carrier, service: rate.service,
      serviceToken: rate.serviceToken, days: rate.days, parcel: plan.parcel as object, ip: input.ip, staffTest: input.staffTest,
      expiresAt: new Date(now.getTime() + QUOTE_MINUTES * 60_000), createdAt: now,
    },
  });
  return { payId: row.id, cents: row.cents, carrier: row.carrier, service: row.service, days: row.days, expiresAt: row.expiresAt.toISOString() };
}

/** Opens Stripe's card form (inside our own window) for a quote. */
export async function startPostagePayment(
  deps: Pick<ShippingDeps, "db" | "now">,
  stripe: PayStripe,
  customer: PayCustomer,
  payId: string,
  returnUrl: string,
) {
  const { db } = deps;
  const now = deps.now?.() ?? new Date();
  assertOpen(customer);
  await assertShipAllowed(db, customer.id);
  if (!(await takeToken(`c:${customer.id}:postage-pay`, { perMinute: 4, perHour: 12 }, now.getTime(), db)))
    throw new GuardRefused("rate_limited", "You're going a little fast. Wait a minute and try again.");
  const row = await db.$transaction(async (tx) => {
    await advisoryLock(tx, `site-ship-pay:${customer.id}`);
    const r = await tx.siteShipPayment.findFirst({ where: { id: payId, customerId: customer.id } });
    if (!r) throw new ShippingError("That postage quote isn't available. Get a new one.", "NOT_FOUND");
    if (r.status !== "QUOTED" && r.status !== "PENDING") throw new ShippingError("That postage was already paid.", "WRONG_STATE");
    if (r.expiresAt <= now) throw new ShippingError("That postage quote expired. Get a new one.", "NO_RATE");
    const unpaid = await tx.siteShipPayment.count({ where: { customerId: customer.id, status: "PENDING", createdAt: { gt: new Date(now.getTime() - 86_400_000) }, id: { not: r.id } } });
    if (unpaid >= MAX_UNPAID_A_DAY) throw new GuardRefused("rate_limited", "Too many tries today. You can still ship for 600 Cardbits, or try a card again tomorrow.");
    const ids = r.copyIds as string[];
    if ((await tx.siteCopy.count({ where: { id: { in: ids }, ownerId: customer.id, status: "VAULTED" } })) !== ids.length)
      throw new CopyLockError("Some cards are no longer in your vault.", ids);
    return tx.siteShipPayment.update({ where: { id: r.id }, data: { status: "PENDING" } });
  });
  const n = (row.copyIds as string[]).length;
  const meta = { shipPayId: row.id, customerId: customer.id, site: "cardbit-site", kind: "shipping" };
  const session = await stripe.checkout.sessions.create(
    {
      mode: "payment",
      ui_mode: "elements" as const,
      customer_email: customer.email,
      line_items: [{
        quantity: 1,
        price_data: { currency: "usd", unit_amount: row.cents, product_data: { name: `Shipping (${`${row.carrier} ${row.service}`.trim()})`, description: `${n} ${n === 1 ? "card" : "cards"} from your Cardbit vault` } },
      }],
      return_url: returnUrl,
      billing_address_collection: "auto" as const,
      client_reference_id: row.id,
      metadata: meta,
      payment_intent_data: { metadata: meta, statement_descriptor_suffix: "SHIPPING" },
      allowed_payment_method_types: SITE_PAYMENT_METHODS,
      payment_method_options: { card: { request_three_d_secure: await threeDSecureFor(db as PrismaClient, customer, row.cents) } },
    },
    { idempotencyKey: `site-ship-pay:${row.id}` },
  );
  if (!session.client_secret) throw new Error("Stripe returned no client secret.");
  await db.siteShipPayment.update({ where: { id: row.id }, data: { sessionId: session.id } });
  return { clientSecret: session.client_secret, cents: row.cents };
}

export type PostageResult = { status: "waiting" } | { status: "shipped"; shipmentId: string } | { status: "refunded" | "refunding" };

const result = (r: Pick<SiteShipPayment, "status" | "shipmentId">): PostageResult =>
  r.status === "USED" && r.shipmentId ? { status: "shipped", shipmentId: r.shipmentId } : r.status === "REFUNDED" ? { status: "refunded" } : r.status === "REFUND_DUE" ? { status: "refunding" } : { status: "waiting" };

/** The customer's page asks right after paying, so nobody waits for the webhook. */
export async function checkPostagePayment(deps: ShippingDeps, stripe: PayStripe, config: SiteStripeConfig, customerId: string, payId: string): Promise<PostageResult> {
  const r = await deps.db.siteShipPayment.findFirst({ where: { id: payId, customerId } });
  if (!r) throw new ShippingError("That payment wasn't found.", "NOT_FOUND");
  if (r.status !== "PENDING" || !r.sessionId) return r.status === "PAID" ? settlePostage(deps, stripe, r.id) : result(r);
  const s = await stripe.checkout.sessions.retrieve(r.sessionId);
  return (await recordPaid(deps, stripe, config, s)) ?? { status: "waiting" };
}

const pi = (v: string | { id: string } | null | undefined) => (typeof v === "string" ? v : v?.id) || null;

/** Marks the quote paid from a session just read from Stripe, then makes the shipment. Null = not ours or not paid. */
async function recordPaid(deps: ShippingDeps, stripe: PayStripe, config: SiteStripeConfig, s: Stripe.Checkout.Session): Promise<PostageResult | null> {
  const payId = s.metadata?.shipPayId, paymentIntent = pi(s.payment_intent);
  if (s.metadata?.site !== "cardbit-site" || !payId || s.livemode !== config.live) return null;
  if (s.status !== "complete" || s.payment_status !== "paid" || s.mode !== "payment" || s.currency !== "usd" || !paymentIntent) return null;
  const r = await deps.db.siteShipPayment.findUnique({ where: { id: payId } });
  if (!r || (s.metadata.customerId && s.metadata.customerId !== r.customerId)) return null;
  const paid = await deps.db.siteShipPayment.updateMany({
    where: { id: r.id, status: { in: ["QUOTED", "PENDING"] } },
    data: { status: s.amount_total === r.cents ? "PAID" : "REFUND_DUE", paymentId: `stripe:${paymentIntent}`, sessionId: s.id, paidAt: deps.now?.() ?? new Date(), ...(s.amount_total === r.cents ? {} : { reason: "amount" }) },
  });
  if (paid.count && s.amount_total !== r.cents) console.error("[pay-ship] amount mismatch, refunding", { payId: r.id, want: r.cents, got: s.amount_total });
  return settlePostage(deps, stripe, r.id);
}

/** Paid postage -> its shipment, exactly once. When the shipment can't be made any more, the postage goes back to the card. */
export async function settlePostage(deps: ShippingDeps, stripe: PayStripe, payId: string): Promise<PostageResult> {
  const { db } = deps;
  const r = await db.siteShipPayment.findUniqueOrThrow({ where: { id: payId } });
  if (r.status === "REFUND_DUE") return refundRow(deps, stripe, r.id);
  if (r.status !== "PAID" || !r.paymentId) return result(r);
  const customer = await db.siteCustomer.findUnique({ where: { id: r.customerId }, select: { email: true, frozenAt: true, closedAt: true } });
  try {
    if (!customer || customer.frozenAt || customer.closedAt) throw new ShippingError("This account can't ship right now.", "WRONG_STATE");
    const { shipment } = await createShipment(deps, {
      customerId: r.customerId,
      customerEmail: customer.email,
      copyIds: r.copyIds as string[],
      address: r.address as unknown as Address,
      billing: null,
      ip: r.ip,
      staffTest: r.staffTest,
      method: "USD",
      paymentRef: r.paymentId,
      postage: { cents: r.cents, carrier: r.carrier, service: r.service },
      idempotencyKey: `postage-${r.id}`,
    });
    await db.siteShipPayment.updateMany({ where: { id: r.id, status: "PAID" }, data: { status: "USED", shipmentId: shipment.id } });
    return { status: "shipped", shipmentId: shipment.id };
  } catch (e) {
    // Only a clear "no" gives the money back. Anything else (database, network) is thrown, and Stripe or the sweep retries.
    if (!(e instanceof ShippingError || e instanceof CopyLockError || e instanceof FeePaymentError || e instanceof RegionBlocked)) throw e;
    // Two confirmations at once (webhook and page): if the other one made the shipment, that is the answer.
    const made = await db.siteShipment.findUnique({ where: { idempotencyKey: `ship:${r.customerId}:postage-${r.id}` }, select: { id: true } });
    if (made) {
      await db.siteShipPayment.updateMany({ where: { id: r.id, status: "PAID" }, data: { status: "USED", shipmentId: made.id } });
      return { status: "shipped", shipmentId: made.id };
    }
    console.warn(`[pay-ship] can't ship ${r.id}: ${(e as Error).message}`);
    await db.siteShipPayment.updateMany({ where: { id: r.id, status: "PAID" }, data: { status: "REFUND_DUE", reason: e instanceof CopyLockError ? "cards_unavailable" : "refused" } });
    return refundRow(deps, stripe, r.id);
  }
}

async function refundRow(deps: Pick<ShippingDeps, "db" | "now">, stripe: PayStripe, payId: string): Promise<PostageResult> {
  const { db } = deps;
  const r = await db.siteShipPayment.findUniqueOrThrow({ where: { id: payId } });
  if (r.status !== "REFUND_DUE" || !r.paymentId) return result(r);
  if (!stripe.refunds) throw new Error("Stripe refunds API needed.");
  let refundId: string | null = null;
  try {
    refundId = (await stripe.refunds.create(
      { payment_intent: r.paymentId.slice("stripe:".length), reason: "requested_by_customer", metadata: { site: "cardbit", kind: "shipping", shipPayId: r.id, customerId: r.customerId, why: r.reason ?? "" } },
      { idempotencyKey: `site-ship-pay-refund:${r.id}` },
    )).id;
  } catch (e) {
    const err = e as { code?: string; raw?: { code?: string } };
    if ((err.code ?? err.raw?.code) !== "charge_already_refunded") throw e;
  }
  const done = await db.siteShipPayment.updateMany({ where: { id: r.id, status: "REFUND_DUE" }, data: { status: "REFUNDED", refundId, refundedAt: deps.now?.() ?? new Date() } });
  if (done.count)
    await addNotice(db as PrismaClient, r.customerId, {
      kind: "shipping",
      title: "Your Postage Was Refunded",
      body: `$${(r.cents / 100).toFixed(2)} is on its way back to your card. ${r.reason === "canceled" ? "The shipment was canceled and your cards are back in My Vault." : "Those cards couldn't be shipped, so nothing was sent."}`,
      href: "/vault",
      dedupeKey: `postage-refund:${r.id}`,
    });
  return { status: "refunded" };
}

/** cancelShipment's refund. */
export async function refundPostageFor(deps: Pick<ShippingDeps, "db" | "now">, stripe: PayStripe, shipmentId: string) {
  const r = await deps.db.siteShipPayment.findUnique({ where: { shipmentId }, select: { id: true } });
  return r ? refundRow(deps, stripe, r.id) : null;
}

/** createShipment's check that this postage was really paid, by this customer, for this amount. */
export async function postagePaid(db: PrismaClient, paymentRef: string, cents: number, customerId: string) {
  const r = await db.siteShipPayment.findUnique({ where: { paymentId: paymentRef } });
  return Boolean(r && r.customerId === customerId && r.cents === cents && r.status === "PAID");
}

/** Stripe webhook events about postage. Null = not a postage payment (top-ups and Pack Pass take it from there). */
export async function handlePostageEvent(deps: () => ShippingDeps, db: PrismaClient, stripe: PayStripe, config: SiteStripeConfig, event: Stripe.Event): Promise<string | null> {
  if (event.livemode !== config.live) return null;
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      if (!event.data.object.metadata?.shipPayId) return null;
      const r = await recordPaid(deps(), stripe, config, await stripe.checkout.sessions.retrieve(event.data.object.id));
      return r ? `postage:${r.status}` : "postage:not_paid";
    }
    case "charge.refunded": {
      const paymentIntent = pi(event.data.object.payment_intent);
      const r = paymentIntent ? await db.siteShipPayment.findUnique({ where: { paymentId: `stripe:${paymentIntent}` } }) : null;
      if (!r) return null;
      // A refund made in Stripe's dashboard. The shipment itself stays as staff left it.
      if (event.data.object.refunded) await db.siteShipPayment.updateMany({ where: { id: r.id, status: { not: "REFUNDED" } }, data: { status: "REFUNDED", refundedAt: new Date() } });
      return "postage:refund";
    }
    case "charge.dispute.created": {
      const paymentIntent = pi(event.data.object.payment_intent);
      const r = paymentIntent ? await db.siteShipPayment.findUnique({ where: { paymentId: `stripe:${paymentIntent}` } }) : null;
      if (!r) return null;
      // Policy: freeze the account on any chargeback. Cards that haven't left yet wait for a staff OK.
      await db.$transaction([
        db.siteShipPayment.update({ where: { id: r.id }, data: { status: "CHARGEBACK", reason: "chargeback" } }),
        db.siteCustomer.update({ where: { id: r.customerId }, data: { frozenAt: new Date() } }),
        db.siteShipment.updateMany({ where: { id: r.shipmentId ?? "", status: "PAID" }, data: { approvalNeeded: true, approvedAt: null, holdReason: "chargeback" } }),
      ]);
      return "postage:chargeback";
    }
    default:
      return null;
  }
}

/** Every few minutes: finish payments whose shipment or refund didn't get done the first time, and tidy old quotes. */
export async function sweepPostage(deps: ShippingDeps, stripe: PayStripe, now = new Date()) {
  const { db } = deps;
  const stuck = await db.siteShipPayment.findMany({ where: { status: { in: ["PAID", "REFUND_DUE"] }, updatedAt: { lt: new Date(now.getTime() - 2 * 60_000) } }, select: { id: true }, take: 20 });
  let done = 0;
  for (const r of stuck)
    try {
      await settlePostage(deps, stripe, r.id);
      done++;
    } catch (e) {
      console.error("[pay-ship] sweep", r.id, (e as Error).message);
    }
  // Addresses of quotes nobody paid aren't kept.
  const old = await db.siteShipPayment.deleteMany({ where: { status: "QUOTED", createdAt: { lt: new Date(now.getTime() - 7 * 86_400_000) } } });
  return { done, stuck: stuck.length, removed: old.count };
}

let timer: ReturnType<typeof setInterval> | null = null;
/** One copy of the site at a time; production only. */
export function startPostageSweep(db: PrismaClient, deps: () => ShippingDeps, stripe: () => PayStripe | null, env: NodeJS.ProcessEnv = process.env) {
  if (timer || env.NODE_ENV !== "production" || env.CARDBIT_SITE !== "on") return;
  timer = setInterval(() => {
    const client = stripe();
    if (client) void onceAcrossCopies(db, "ship-postage-sweep", 5 * 60_000, () => sweepPostage(deps(), client)).catch((e) => console.error("[pay-ship] sweep failed", e instanceof Error ? e.message : e));
  }, 5 * 60_000);
  timer.unref?.();
}
