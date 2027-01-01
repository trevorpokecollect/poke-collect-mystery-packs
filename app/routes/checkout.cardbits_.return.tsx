// Where Coinflow / Stripe send the shopper after paying (and what the Buy Cardbits window polls). Cardbits are credited only by the verified
// webhook; this page just waits for it and shows the result.
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer, safeReturn } from "../site/core/auth.server";
import { balanceOf } from "../site/core/ledger.server";
import { esc, htmlResponse, simplePage } from "../site/core/simple-page";
import { topupReceiptSender } from "../site/payments/receipts.server";
import { syncStripeTopup } from "../site/payments/stripe-site.server";
import { isFirstTopup } from "../site/marketing/meta-capi.server";
import { topupCreditedBits } from "../site/payments/topup-credit.server";
import { mewTopupEntries } from "../site/promos/mew.server";

export async function loader({ request }: LoaderFunctionArgs) {
  if (process.env.CARDBIT_SITE !== "on") return new Response("Not found", { status: 404 });
  const url = new URL(request.url);
  const returnTo = safeReturn(url.searchParams.get("return_to") || "/");
  const customer = await currentCustomer(db, request);
  if (!customer) return new Response(null, { status: 303, headers: { Location: `/sign-in?return_to=${encodeURIComponent(url.pathname + url.search)}` } });
  const id = url.searchParams.get("topup") || "";
  let t = id ? await db.siteTopup.findFirst({ where: { id, customerId: customer.id } }) : null;
  // Paid in the window: ask Stripe about this checkout now instead of waiting for the webhook. The session is
  // re-read from Stripe with our secret key and credited through the same once-only path as the webhook.
  const cs = url.searchParams.get("cs") || "";
  if (t && t.status === "PENDING" && t.provider === "stripe" && /^cs_(live|test)_[A-Za-z0-9]+$/.test(cs)) {
    try {
      if (await syncStripeTopup({ db, onCredited: topupReceiptSender() }, cs, t.id)) t = await db.siteTopup.findFirst({ where: { id: t.id } });
    } catch (e) {
      console.warn("[site] stripe topup sync failed", (e as Error).message);
    }
  }
  // First paid top-up: the browser pixel also sends FirstPurchase (same event id as the server's, Dec 13 2026).
  const first = t && t.status === "CREDITED" ? await isFirstTopup(db, t).catch(() => false) : false;
  const ad = t ? { event: "purchase", id: t.id, value: t.cents / 100, ...(first ? { first: true } : {}) } : null;
  // The Buy Cardbits window polls this as JSON after paying in place.
  if ((request.headers.get("accept") || "").includes("application/json")) {
    const body = !t
      ? { status: "NOT_FOUND" }
      : t.status === "CREDITED"
        ? { status: "CREDITED", ...(await topupCreditedBits(db, t)), ...(t.eventBits > 0 && t.baseBits > 0 ? { mysteryPct: Math.round((t.eventBits * 100) / t.baseBits) } : {}), balance: await balanceOf(db, customer.id), ad, mewEntries: await mewTopupEntries(db, t.id) }
        : { status: t.status === "PENDING" ? "PENDING" : "REVERSED" };
    return new Response(JSON.stringify(body), { status: t ? 200 : 404, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  }
  const back = `<a class="btn" href="${esc(returnTo)}">Continue</a>`;
  if (!t) return htmlResponse(simplePage("Payment", `<h1>Payment Not Found</h1><p class="sub">We couldn't find that payment on your account.</p>${back}`), 404);
  if (t.status === "CREDITED") {
    const bal = await balanceOf(db, customer.id);
    // Includes bonuses paid as their own rows (First Top-Up Bonus, Invited Friend Bonus, Top-Up Boost; Dec 18 2026).
    const { bits: total, extras } = await topupCreditedBits(db, t);
    const incl = extras.length ? ` Includes ${extras.map((x) => `${x.bits.toLocaleString("en-US")} ${esc(x.label)}`).join(" + ")}.` : "";
    const mew = await mewTopupEntries(db, t.id);
    const mewLine = mew ? `<p class="sub"><b>+${mew.toLocaleString("en-US")} Mew Giveaway Entries.</b> <a href="/mew">See Your Entries</a></p>` : "";
    // Ad partners (only after the visitor accepted ad cookies) get the dollars charged, sent once per top-up.
    const adEvent = `<meta name="cb-ad-event" content="${esc(JSON.stringify(ad))}">`;
    return htmlResponse(simplePage("Payment", `<h1>Cardbits Added</h1><p class="sub">${total.toLocaleString("en-US")} Cardbits were added.${incl} Your balance is ${bal.toLocaleString("en-US")} Cardbits.</p>${mewLine}${back}`, adEvent));
  }
  if (t.status !== "PENDING") return htmlResponse(simplePage("Payment", `<h1>Payment Update</h1><p class="sub">This payment was reversed. Contact support@cardbit.com with questions.</p>${back}`));
  const ageMin = (Date.now() - t.createdAt.getTime()) / 60000;
  const wait = ageMin < 15 ? `<meta http-equiv="refresh" content="3">` : "";
  const msg = ageMin < 15
    ? "We're confirming your payment. This page updates on its own."
    : "Your payment hasn't been confirmed yet. If you were charged, your Cardbits will appear as soon as it settles.";
  return htmlResponse(simplePage("Payment", `<h1>Confirming Payment</h1><p class="sub" role="status">${msg}</p>${back}`, wait));
}
