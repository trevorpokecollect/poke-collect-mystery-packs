// Stripe webhooks for the standalone site: Cardbits top-ups and Pack Pass (Stripe Billing).
// Live keys only with SITE_STRIPE_LIVE_APPROVED=yes. Separate from /webhooks/stripe (production Packs).
// 404 unless CARDBIT_SITE=on and Stripe is configured.
import type { ActionFunctionArgs } from "react-router";
import db from "../db.server";
import { eventId } from "../site/payments/coinflow.server";
import { topupReceiptSender } from "../site/payments/receipts.server";
import { handleSiteStripeEvent, siteStripe, siteStripeConfig } from "../site/payments/stripe-site.server";
import { handleStripePassEvent, reverseStripePassPayment, type PassHooks } from "../site/payments/stripe-subscriptions.server";
import { handlePostageEvent } from "../site/shipping/pay-ship.server";
import { siteShippingDeps } from "../site/shipping/wire.server";
import { sendPlanCanceledEmail, sendPlanPaymentEmail } from "../site/play/plan-emails.server";

export const loader = () => new Response("Not found", { status: 404 });

export async function action({ request }: ActionFunctionArgs) {
  const config = process.env.CARDBIT_SITE === "on" ? siteStripeConfig() : null;
  if (!config) return new Response("Not found", { status: 404 });
  const raw = await request.text();
  const stripe = siteStripe(config);
  let event;
  try {
    event = stripe.webhooks.constructEvent(raw, request.headers.get("stripe-signature") || "", config.webhookSecret);
  } catch {
    return new Response("Bad signature", { status: 400 });
  }
  const id = eventId(`stripe:${event.id}`);
  const prior = await db.siteWebhookEvent.findUnique({ where: { id } });
  if (prior?.processedAt) return Response.json({ ok: true, replay: true });
  if (!prior)
    await db.siteWebhookEvent
      .create({ data: { id, provider: "stripe", eventType: event.type.slice(0, 80), ref: event.id, payload: { id: event.id, type: event.type, livemode: event.livemode } } })
      .catch((e: { code?: string }) => {
        if (e.code !== "P2002") throw e;
      });
  const planHooks: PassHooks = {
    onPaid: (paymentId) => sendPlanPaymentEmail(db, paymentId),
    onCanceled: async (ref) => {
      const s = await db.siteSubscription.findUnique({ where: { providerRef: ref } });
      if (s) await sendPlanCanceledEmail(db, s.id);
    },
  };
  // Pack Pass first (subscription checkouts, invoices, subscription changes); everything else is a top-up.
  // Refunds and disputes try top-ups first, then Pack Pass payments.
  let result = await handleStripePassEvent(db, stripe, config, event, planHooks);
  // Postage paid by card (Pay to Ship) is neither: it has its own record and buys no Cardbits.
  if (result === null) result = await handlePostageEvent(() => siteShippingDeps(), db, stripe, config, event);
  if (result === null) result = await handleSiteStripeEvent({ db, onCredited: topupReceiptSender() }, stripe, config, event);
  if (/^ignored:(unknown_payment|no_payment)/.test(result)) result = (await reverseStripePassPayment(db, stripe, event)) ?? result;
  await db.siteWebhookEvent.update({ where: { id }, data: { result, processedAt: new Date() } });
  return Response.json({ ok: true, result });
}
