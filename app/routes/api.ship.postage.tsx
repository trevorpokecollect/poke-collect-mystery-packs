// Pay to Ship: the ship window's live postage quote, its card form and the check right after paying.
// POST {op:"quote", copyIds, address} -> {free:true} | {payId, cents, carrier, service, days, expiresAt}
//      with look:true a staff account gets the price of a shipment that is free, and no payId
// POST {op:"pay", payId} -> {embedded:{clientSecret, publishableKey, cents}}
// POST {op:"check", payId} -> {status:"waiting"|"shipped"|"refunded"|"refunding", shipmentId?}
// Rules live in app/site/shipping/pay-ship.server.ts. 404 unless this account has the option.
import type { ActionFunctionArgs } from "react-router";
import db from "../db.server";
import { clientIp, currentCustomer, siteOrigin } from "../site/core/auth.server";
import { GuardRefused } from "../site/core/guard.server";
import { embeddedCheckout, siteStripe, siteStripeConfig } from "../site/payments/stripe-site.server";
import { hasOffer } from "../site/promos/buyer-offers";
import { RegionBlocked } from "../site/region.server";
import { checkPostagePayment, quotePostage, startPostagePayment } from "../site/shipping/pay-ship.server";
import { CopyLockError, ShippingError, parseAddress } from "../site/shipping/service.server";
import { staffEmails } from "../site/shipping/staff.server";
import { payShipReady, siteShippingDeps } from "../site/shipping/wire.server";
import { json, sameOriginJson, siteOn } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";

const notFound = () => new Response("Not found", { status: 404 });
export const loader = notFound;

export async function action({ request }: ActionFunctionArgs) {
  if (!siteOn()) return notFound();
  const gated = gateApi(request);
  if (gated) return gated;
  if (request.method !== "POST" || !sameOriginJson(request)) return json({ error: "Invalid request.", code: "invalid" }, 400);
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign In to Continue.", code: "sign_in" }, 401);
  const raw = await request.text();
  if (raw.length > 28_000) return json({ error: "Select fewer cards.", code: "invalid" }, 413);
  let input: Record<string, unknown>;
  try {
    input = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return json({ error: "Invalid request.", code: "invalid" }, 400);
  }
  const payId = String(input.payId || "").slice(0, 40);
  const config = siteStripeConfig();
  if (!config) return notFound();
  try {
    // Someone who already paid can always see how it ended, even if the option was switched off meanwhile.
    if (input.op === "check") return json(await checkPostagePayment(siteShippingDeps(), siteStripe(config), config, customer.id, payId));
    if (!hasOffer("pay-ship", customer) || !payShipReady()) return notFound();
    if (input.op === "quote") {
      const ids = input.copyIds;
      if (!Array.isArray(ids) || !ids.length || ids.length > 500 || ids.some((x) => typeof x !== "string" || x.length > 60))
        return json({ error: "Choose each held card once.", code: "invalid" }, 400);
      return json(
        await quotePostage(siteShippingDeps(), customer, {
          copyIds: ids as string[],
          address: parseAddress(input.address),
          ip: clientIp(request),
          staffTest: staffEmails().has(customer.email.trim().toLowerCase()),
          look: input.look === true,
        }),
      );
    }
    if (input.op === "pay") {
      if (!embeddedCheckout(config)) return json({ error: "Card payments aren't available right now.", code: "unavailable" }, 503);
      const start = await startPostagePayment({ db }, siteStripe(config), customer, payId, `${siteOrigin()}/vault?postage=${encodeURIComponent(payId)}`);
      return json({ embedded: { ...start, publishableKey: config.publishableKey } });
    }
    return json({ error: "Invalid request.", code: "invalid" }, 400);
  } catch (e) {
    if (e instanceof GuardRefused) return json({ error: e.message, code: e.code }, e.status);
    if (e instanceof RegionBlocked) return json({ error: e.message, code: "region_blocked" }, 403);
    if (e instanceof CopyLockError) return json({ error: e.message, code: "unavailable", unavailable: e.unavailable }, 409);
    if (e instanceof ShippingError)
      return json({ error: e.message, code: e.code.toLowerCase(), ...(e.details.length ? { fields: e.details } : {}) }, e.code === "ADDRESS_INVALID" ? 400 : 409);
    console.error("[pay-ship]", input.op, (e as Error).message);
    const error = input.op === "quote" ? "We couldn't get live postage right now. You can still ship for 600 Cardbits." : "Something went wrong. Please try again.";
    return json({ error, code: "failed" }, 502);
  }
}
