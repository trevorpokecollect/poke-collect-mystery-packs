// POST /api/store/action {action, requestId, id, amount, openLater, copyIds, quantity} -> {...result, state}
import type { ActionFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { StoreError, storeAction, storeState } from "../site/store/store.server";
import { json, sameOriginJson, siteOn, storeErrorResponse } from "../site/store/http.server";
import { clientIp } from "../site/core/auth.server";
import { RegionBlocked, assertWelcomeRegion, geoLookupFor } from "../site/region.server";
import { CopyLockError, FeePaymentError, ShippingError, createShipment, parseAddress } from "../site/shipping/service.server";
import { siteShippingDeps } from "../site/shipping/wire.server";
import { staffEmails } from "../site/shipping/staff.server";
import { GuardRefused, assertRate, assertShipAllowed } from "../site/core/guard.server";
import { gateApi } from "../site/waitlist/gate.server";
import { keepsCatalog, stateFor, withoutCatalog } from "../site/store/packed-state";

// ?packed=1 (the storefront, Dec 14 2026): each pack's repeated card bodies sent once (packed-state.ts).
const packIf = <T extends { packs?: unknown }>(request: Request, state: T) => stateFor(request, state);
import { TurnstileFailed, assertTurnstile } from "../site/promos/turnstile.server";

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

/** ship / ship-group with a delivery address → real vault shipment (fee in Cardbits, free at 30+ cards or 10,000 Cardbits of value). */
async function ship(request: Request, customer: { id: string; email: string; frozenAt: Date | null; closedAt: Date | null }, input: Record<string, unknown>) {
  if (customer.frozenAt || customer.closedAt) return json({ error: "This account is on hold. Contact Support@cardbit.com.", code: "account_frozen" }, 403);
  const requestId = String(input.requestId || "");
  const ids = input.action === "ship" ? [input.id] : input.copyIds;
  if (!UUID.test(requestId) || !Array.isArray(ids) || !ids.length || ids.length > 500 || ids.some((x) => typeof x !== "string" || x.length > 60) || new Set(ids).size !== ids.length)
    return json({ error: "Choose each held card once.", code: "invalid" }, 400);
  if (input.method !== undefined && input.method !== "CARDBITS") return json({ error: "Shipping is paid with Cardbits.", code: "invalid" }, 400);
  try {
    // A replayed click (same requestId) returns the shipment it already made, even during a hold.
    const already = await db.siteShipment.findUnique({ where: { idempotencyKey: `ship:${customer.id}:${requestId}`.slice(0, 190) }, select: { id: true } });
    if (!already) await assertShipAllowed(db, customer.id);
    const r = await createShipment(siteShippingDeps(), {
      customerId: customer.id,
      customerEmail: customer.email,
      copyIds: ids as string[],
      address: parseAddress(input.address),
      billing: null,
      ip: clientIp(request),
      staffTest: staffEmails().has(customer.email.trim().toLowerCase()),
      method: "CARDBITS",
      idempotencyKey: requestId,
    });
    return { shipmentId: r.shipment.id, replay: r.replay };
  } catch (e) {
    if (e instanceof GuardRefused) return json({ error: e.message, code: e.code }, e.status);
    if (e instanceof ShippingError && e.code === "ADDRESS_INVALID") return json({ error: e.message, code: "address_invalid", fields: e.details }, 400);
    if (e instanceof ShippingError) return json({ error: e.message, code: e.code.toLowerCase() }, 409);
    if (e instanceof RegionBlocked) return json({ error: e.message, code: "region_blocked" }, 403);
    if (e instanceof CopyLockError) return json({ error: "Some cards are no longer in your vault.", code: "unavailable", unavailable: e.unavailable }, 409);
    if (e instanceof FeePaymentError) return json({ error: e.code === "INSUFFICIENT_BITS" ? "Add Cardbits to pay for shipping." : e.message, code: e.code.toLowerCase() }, 409);
    throw e;
  }
}

export const loader = () => new Response("Not found", { status: 404 });

export async function action({ request }: ActionFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (request.method !== "POST" || !sameOriginJson(request)) return json({ error: "Invalid request.", code: "invalid" }, 400);
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign In to Continue.", code: "sign_in" }, 401);
  const raw = await request.text();
  if (raw.length > 28_000) return json({ error: "Select fewer cards.", code: "invalid" }, 413);
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    return json({ error: "Invalid request.", code: "invalid" }, 400);
  }
  try {
    if (input && typeof input.action === "string") await assertRate(customer.id, input.action);
  } catch (e) {
    if (e instanceof GuardRefused) {
      console.warn(`[store-refused] action=${String(input?.action).replace(/[^a-z-]/gi, "").slice(0, 24)} code=${e.code} status=${e.status}`);
      return json({ error: e.message, code: e.code }, e.status);
    }
    throw e;
  }
  if ((input?.action === "ship" || input?.action === "ship-group") && input?.address) {
    const shipped = await ship(request, customer, input);
    if (shipped instanceof Response) return shipped;
    const fresh = await db.siteCustomer.findUnique({ where: { id: customer.id } });
    return json({ ...shipped, state: packIf(request, await storeState(db, fresh, { fresh: true })) });
  }
  if (input?.action === "welcome-open") {
    try {
      await assertWelcomeRegion(clientIp(request), geoLookupFor(customer.email));
      await assertTurnstile(input.turnstile, clientIp(request));
    } catch (e) {
      if (e instanceof RegionBlocked) return json({ error: e.message, code: "region_blocked" }, 403);
      if (e instanceof TurnstileFailed) return json({ error: e.message, code: e.code }, 403);
      throw e;
    }
  }
  try {
    const result = await storeAction(db, customer, input);
    if (input?.action === "welcome-open") console.info("[welcome-open] opened");
    const fresh = await db.siteCustomer.findUnique({ where: { id: customer.id } });
    // The page keeps the shop it already has: no catalog rebuild before the answer (packed-state.ts, Dec 21 2026).
    if (keepsCatalog(request, input?.action)) return json({ ...result, state: withoutCatalog(await storeState(db, fresh)) });
    return json({ ...result, state: packIf(request, await storeState(db, fresh, { fresh: true })) });
  } catch (e) {
    logRefusal(input?.action, e);
    return storeErrorResponse(e);
  }
}

// Bug check, Dec 5 2026: refused buys and spins showed only a 403/409 in the request log, so a customer refused six
// times in a minute couldn't be explained. One line per refusal: action + reason code, no customer details.
const QUIET = new Set(["catalog_changed", "retry"]);
function logRefusal(action: unknown, e: unknown) {
  if (!(e instanceof StoreError) || e.status < 400 || e.status === 404 || QUIET.has(e.code)) return;
  const a = typeof action === "string" ? action.replace(/[^a-z-]/gi, "").slice(0, 24) : "?";
  // welcome_used covers two cases (already opened / same browser), so the first words tell them apart.
  const why = e.code === "welcome_used" ? (e.message.includes("browser") ? " why=browser" : " why=opened") : "";
  console.warn(`[store-refused] action=${a} code=${e.code} status=${e.status}${why}`);
}
