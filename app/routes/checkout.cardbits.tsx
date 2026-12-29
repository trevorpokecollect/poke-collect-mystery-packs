// Standalone site: buy Cardbits with a card through Coinflow. 404 unless CARDBIT_SITE=on.
// GET shows the package + billing state/ZIP; POST checks the state block (billing + IP),
// records a PENDING SiteTopup and sends the shopper to Coinflow's hosted checkout.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { adMatchFromRequest } from "../site/marketing/meta-capi.server";
import db from "../db.server";
import { clientIp, currentCustomer, safeReturn, siteOrigin } from "../site/core/auth.server";
import { loadStaffPreviewStarts, staffPreviewAt } from "../site/engage/staff-preview.server";
import { esc, htmlResponse, simplePage } from "../site/core/simple-page";
import { regionProofFor } from "../site/region-proof.server";
import { EXCLUDED_STATES, RegionBlocked, US_STATES, assertAllowedRegion, geoLookupFor } from "../site/region.server";
import { CoinflowError, coinflowConfigured, createCheckoutLink, topupPackage } from "../site/payments/coinflow.server";
import { LimitReached, PlayPaused, assertNotPaused, assertWithinLimits } from "../site/play/limits.server";
import { createStripeCheckout, embeddedCheckout, openTopupSession, siteStripe, siteStripeConfig, topupProvider, updateStripeTopupSession } from "../site/payments/stripe-site.server";
import { GuardRefused, assertRate, assertTopupAllowed, threeDSecureFor } from "../site/core/guard.server";
import { PromoCodeError, normalizeCode, quotePromo, releasePendingUses } from "../site/promos/promo-codes.server";
import { claimFirstCode, type FirstTopupOffer } from "../site/promos/first-topup.server";
import { topupEventBonus } from "../site/promos/topup-event.server";
import { CheckoutCodeError, inviteCodeAtCheckout, referralFriendAmount } from "../site/engage/referrals.server";
import { gateCheckout, gatePass } from "../site/waitlist/gate.server";
import { topupMaxBits } from "../site/core/ledger.server";
import { STATE_NAMES, taxStates, taxesTopup, zipMatchesState, isUnknownTaxZip, unknownZipMessage } from "../site/payments/sales-tax.server";
import { advisoryLock } from "../site/core/lock-wait.server";

const on = () => process.env.CARDBIT_SITE === "on";
const fmt = (n: number) => n.toLocaleString("en-US");
const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
const allowedStates = [...US_STATES].filter((s) => !(EXCLUDED_STATES as readonly string[]).includes(s)).sort();

function form(o: { amount: number; returnTo: string; state?: string; zip?: string; promo?: string; error?: string }) {
  const p = topupPackage(o.amount)!;
  const opts = allowedStates.map((s) => `<option${s === o.state ? " selected" : ""}>${s}</option>`).join("");
  const err = o.error ? `<p class="err" role="alert">${esc(o.error)}</p>` : "";
  const bonus = p.bonusBits ? `<div class="sum"><span>Bonus</span><b>+${fmt(p.bonusBits)} Cardbits</b></div>` : "";
  return simplePage(
    "Buy Cardbits",
    `<h1>Buy Cardbits</h1><p class="sub">Paid securely by card.</p>${err}
     <div class="sum"><span>Cardbits</span><b>${fmt(p.baseBits)}</b></div>${bonus}
     <div class="sum"><span>Total</span><b>${usd(p.cents)}</b></div>
     <form method="post" id="f"><input type="hidden" name="amount" value="${p.baseBits}">
     <input type="hidden" name="return_to" value="${esc(o.returnTo)}"><input type="hidden" name="device_id" id="dev">
     <label for="state">Billing State</label><select id="state" name="state" required><option value="">Choose…</option>${opts}</select>
     <label for="zip">Billing ZIP Code</label><input id="zip" name="zip" inputmode="numeric" autocomplete="postal-code" pattern="[0-9]{5}" maxlength="5" required value="${esc(o.zip || "")}">
     ${taxStates().length ? `<p class="fine">${esc(taxStates().map((c) => STATE_NAMES[c] ?? c).join(", "))} Sales Tax Is Added at Checkout for ${taxStates().length > 1 ? "Those States" : "That State"}.</p>` : ""}
     <label for="promo">Promo Code (Optional)</label><input id="promo" name="promo" autocomplete="off" autocapitalize="characters" maxlength="32" value="${esc(o.promo || "")}">
     <button class="btn" type="submit">Continue To Payment</button></form>
     <p class="fine">Cardbits purchases are final sale. Not available in HI, ID, NV, UT or WA. <a href="${esc(o.returnTo)}">Cancel</a></p>
     <script>document.getElementById("f").addEventListener("submit",function(){try{var d=window.nSureSDK&&window.nSureSDK.getDeviceId();if(d)document.getElementById("dev").value=d}catch(e){}});</script>`,
  );
}

function blocked(msg: string, returnTo: string, status = 400) {
  return htmlResponse(simplePage("Buy Cardbits", `<h1>Buy Cardbits</h1><p class="err" role="alert">${esc(msg)}</p><p><a href="${esc(returnTo)}">Back</a></p>`), status);
}

type Guarded =
  | { res: Response; problem: { error: string; status: number; code?: string } }
  | { res?: undefined; customer: NonNullable<Awaited<ReturnType<typeof currentCustomer>>>; amount: number };

async function guard(request: Request, amountRaw: string | null, returnTo: string): Promise<Guarded> {
  const customer = await currentCustomer(db, request);
  if (!customer) {
    const here = `/checkout/cardbits?amount=${encodeURIComponent(amountRaw || "")}&return_to=${encodeURIComponent(returnTo)}`;
    return {
      res: new Response(null, { status: 303, headers: { Location: `/sign-in?return_to=${encodeURIComponent(here)}` } }),
      problem: { error: "Sign In to Continue.", status: 401, code: "sign_in" },
    };
  }
  const fail = (error: string, status = 400) => ({ res: blocked(error, returnTo, status), problem: { error, status } });
  const amount = Number(amountRaw);
  if (!topupPackage(amount)) return fail(`Choose a Cardbits package or enter a whole-dollar amount from $10 to $${fmt(topupMaxBits() / 100)}.`);
  if (customer.frozenAt || customer.closedAt) return fail("This account can't buy Cardbits right now. Contact support@cardbit.com.", 403);
  try {
    await assertNotPaused(db, customer.id);
    await assertWithinLimits(db, customer.id, "topup", topupPackage(amount)!.cents);
  } catch (e) {
    if (e instanceof PlayPaused || e instanceof LimitReached)
      return { res: blocked(`${e.message} Manage them on the Limits & Breaks page (/account/limits).`, returnTo, 403), problem: { error: e.message, status: 403, code: e.code } };
    throw e;
  }
  try {
    await assertTopupAllowed(db, customer, topupPackage(amount)!.cents);
  } catch (e) {
    if (e instanceof GuardRefused) return { res: blocked(e.message, returnTo, e.status), problem: { error: e.message, status: e.status, code: e.code } };
    throw e;
  }
  if (topupProvider() === "coinflow" && !coinflowConfigured()) return fail("Card checkout isn't open yet.", 503);
  return { customer, amount };
}

// The storefront's Buy Cardbits dialog posts with Accept: application/json and gets
// {embedded} (pay inside the window with Stripe Elements), {redirect} (a hosted card checkout) or {error}. Same checks as the full-page form.
const wantsJson = (request: Request) => (request.headers.get("accept") || "").includes("application/json");
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

// Early top-ups before launch (gate.server earlyTopupOn): the rest of the site is still closed, so every link
// back from checkout goes to /early instead of a page that would bounce to the countdown.
const earlyReturn = (request: Request, to: string | null) => (gatePass(request) ? safeReturn(to || "/") : "/early");

export async function loader({ request }: LoaderFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  { const gated = gateCheckout(request, "page"); if (gated) return gated; }
  const url = new URL(request.url);
  const returnTo = earlyReturn(request, url.searchParams.get("return_to"));
  const g = await guard(request, url.searchParams.get("amount"), returnTo);
  if (g.res) return g.res;
  return htmlResponse(form({ amount: g.amount, returnTo, promo: normalizeCode(url.searchParams.get("promo")).slice(0, 32) }));
}

// Every refused checkout start is logged with its reason (bug test Dec 6 2026: several 403s had no log line, so we
// couldn't tell a frozen account, a play break, a limit, a region block or the gate apart). No emails or IPs.
export async function action(args: ActionFunctionArgs) {
  const res = await startCheckout(args);
  if (res.status >= 400 && res.status !== 404) {
    let why = "";
    try { const b = (await res.clone().json()) as { error?: string; code?: string }; why = `code=${b.code ?? "-"} error="${String(b.error ?? "").slice(0, 160)}"`; } catch { why = "html"; }
    console.warn(`[checkout-refused] status=${res.status} ${why} cust=${(await currentCustomer(db, args.request).catch(() => null))?.id ?? "none"}`);
  }
  return res;
}

async function startCheckout({ request }: ActionFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  { const gated = gateCheckout(request, "api"); if (gated) return gated; }
  const asJson = wantsJson(request);
  const fd = await request.formData();
  const returnTo = earlyReturn(request, String(fd.get("return_to") || "/"));
  const g = await guard(request, String(fd.get("amount") || ""), returnTo);
  if (g.res) return asJson ? json({ error: g.problem.error, code: g.problem.code }, g.problem.status) : g.res;
  if (asJson && fd.get("intent") === "amount") return changeAmount(request, fd, g.customer, g.amount);
  let state = String(fd.get("state") || "").trim().toUpperCase();
  let zip = String(fd.get("zip") || "").trim();
  const deviceId = String(fd.get("device_id") || "").slice(0, 200) || null;
  let promoRaw = String(fd.get("promo") || "").slice(0, 64);
  let invite: { code: string; bits: number } | null = null; // a friend's invite code from the Promo Code box (paid with the top-up)
  const again = (error: string, status = 400, code?: string) =>
    asJson ? json({ error, ...(code ? { code } : {}) }, status) : htmlResponse(form({ amount: g.amount, returnTo, state, zip, promo: promoRaw, error }), status);
  const go = (location: string) => (asJson ? json({ redirect: location }) : new Response(null, { status: 303, headers: { Location: location } }));
  // Buy Cardbits sheet (Dec 5 2026): no typing before Apple Pay / Google Pay. The sheet sends the state the shopper
  // used last time, or none, and then the state comes from their connection (the same IP lookup the region check
  // already runs). If the connection can't place them, the sheet asks for the state. ZIP is only needed where top-ups
  // are taxed (Stripe Tax finds the local rate from it); elsewhere the wallet or card form supplies the billing ZIP.
  let stateFromIp = false;
  if (asJson && !state) {
    const geo = geoLookupFor(g.customer.email);
    const ipNow = clientIp(request);
    const found = geo && ipNow ? await geo(ipNow).catch(() => null) : null;
    const region = found?.country === "US" ? String(found.region || "").toUpperCase() : "";
    if (!US_STATES.has(region)) return json({ error: "Choose Your Billing State.", code: "state" }, 400);
    // A proven account on a connection placed in an excluded state picks its billing state instead of being refused for the guess.
    if ((EXCLUDED_STATES as readonly string[]).includes(region) && (await regionProofFor(db, g.customer.id)?.(region)))
      return json({ error: "Choose Your Billing State.", code: "state" }, 400);
    state = region;
    stateFromIp = true;
  }
  if (asJson && !zip && !taxesTopup(state)) zip = "";
  else if (!/^\d{5}$/.test(zip)) return asJson && taxesTopup(state) ? json({ error: `Enter Your ${STATE_NAMES[state] ?? state} Billing ZIP Code for Sales Tax.`, code: "zip", state }, 400) : again("Enter a 5-digit ZIP code.");
  // Taxed states (Alabama): the ZIP must be in that state, since Stripe Tax finds the local rate from it, and the
  // top-up must go through Stripe (the only processor with tax wired).
  if (taxesTopup(state)) {
    if (!zipMatchesState(state, zip)) return again(`That ZIP code isn't in ${STATE_NAMES[state] ?? state}. Check your billing state and ZIP.`);
    if (topupProvider() !== "stripe") return again("Card checkout isn't available for your state right now. Please try again later.", 503);
  }
  try {
    await assertRate(g.customer.id, "topup");
  } catch (e) {
    if (e instanceof GuardRefused) return again(e.message, e.status);
    throw e;
  }
  const ip = clientIp(request);
  let region;
  try {
    region = await assertAllowedRegion({ action: "topup", billing: { country: "US", state }, ip }, geoLookupFor(g.customer.email), regionProofFor(db, g.customer.id));
  } catch (e) {
    if (e instanceof RegionBlocked) { console.warn(`[topup-region] refused ${e.code} source=${e.source} state=${state}`); return again(e.message, 403); }
    throw e;
  }
  if (!ip) return again("We couldn't confirm your connection. Please try again.");
  const pkg = topupPackage(g.amount)!;
  // A first top-up code from an email (Dec 24 2026) is saved on the account and sets the size of its First Top-Up Bonus.
  let firstTopup: FirstTopupOffer | null = null;
  try {
    firstTopup = await claimFirstCode(db, g.customer.id, promoRaw);
    if (firstTopup) promoRaw = "";
  } catch (e) {
    if (e instanceof PromoCodeError) return again(e.message, 400, "promo");
    throw e;
  }
  // A friend's invite code typed into the Promo Code box (Dec 11 2026): attach it, or say clearly why it can't be used.
  try {
    if (await inviteCodeAtCheckout(db, g.customer, promoRaw, pkg.baseBits)) { invite = { code: normalizeCode(promoRaw), bits: referralFriendAmount(pkg.baseBits) }; promoRaw = ""; }
  } catch (e) {
    if (e instanceof CheckoutCodeError) return again(e.message, 400, "promo");
    throw e;
  }
  // A promo code adds bonus Cardbits (checked here for a quick answer, and again under the lock).
  try {
    await quotePromo(db, { code: promoRaw, customerId: g.customer.id, cents: pkg.cents, baseBits: pkg.baseBits });
  } catch (e) {
    if (e instanceof PromoCodeError) return again(e.message, 400, "promo");
    throw e;
  }
  let p = { ...pkg };
  const provider = topupProvider();
  // Recheck the Top-Up Limit under a per-customer lock so two tabs can't both slip under it.
  let topup;
  try {
    topup = await db.$transaction(async (tx) => {
      await advisoryLock(tx, `site-topup:${g.customer.id}`);
      await assertNotPaused(tx, g.customer.id);
      await assertWithinLimits(tx, g.customer.id, "topup", p.cents);
      await assertTopupAllowed(tx, g.customer, p.cents);
      const promo = await quotePromo(tx, { code: promoRaw, customerId: g.customer.id, cents: pkg.cents, baseBits: pkg.baseBits });
      if (promo) {
        // Lock the code too, so its total-use cap can't be passed by two customers at once.
        await advisoryLock(tx, `site-promo:${promo.code}`);
        await quotePromo(tx, { code: promoRaw, customerId: g.customer.id, cents: pkg.cents, baseBits: pkg.baseBits });
        await releasePendingUses(tx, promo.code, g.customer.id);
        p = { ...pkg, bonusBits: pkg.bonusBits + promo.bonusBits };
      }
      // Top-Up Bonus event (Dec 15 2026): on top of every other bonus, for checkouts started while it runs.
      // Staff preview (Dec 17 2026): staff get what the preview shows them.
      await loadStaffPreviewStarts(tx);
      const pv = staffPreviewAt(g.customer.email);
      const ev = (pv ? await topupEventBonus(tx, pkg.baseBits, pv) : null) ?? (await topupEventBonus(tx, pkg.baseBits));
      if (ev) p = { ...p, bonusBits: p.bonusBits + ev.bits };
      return tx.siteTopup.create({
        data: { customerId: g.customer.id, ...p, promoCode: promo?.code ?? null, promoBits: promo?.bonusBits ?? 0, eventBits: ev?.bits ?? 0, eventId: ev?.id ?? null, provider, billingState: state, billingZip: zip, ip, ipRegion: region.ipRegion, deviceId, userAgent: (request.headers.get("user-agent") || "").slice(0, 300) || null, adMatch: adMatchFromRequest(request) ?? undefined },
      });
    });
  } catch (e) {
    if (e instanceof PlayPaused || e instanceof LimitReached) return again(e.message, 403);
    if (e instanceof GuardRefused) return again(e.message, e.status);
    if (e instanceof PromoCodeError) return again(e.message, 400, "promo");
    throw e;
  }
  const callbackUrl = `${siteOrigin()}/checkout/cardbits/return?topup=${encodeURIComponent(topup.id)}&return_to=${encodeURIComponent(returnTo)}`;
  if (provider === "stripe") {
    try {
      const config = siteStripeConfig()!;
      // The Buy Cardbits window pays in place (Stripe's card form inside our window); the full-page form and
      // a missing publishable key fall back to Stripe's hosted page.
      const inWindow = asJson && embeddedCheckout(config);
      const start = await createStripeCheckout(
        siteStripe(config),
        topup,
        g.customer.email,
        {
          success: callbackUrl,
          cancel: `${siteOrigin()}/checkout/cardbits?amount=${p.baseBits}&return_to=${encodeURIComponent(returnTo)}`,
        },
        await threeDSecureFor(db, g.customer, p.cents),
        inWindow ? "elements" : "hosted",
      );
      if (start.clientSecret)
        return json({
          embedded: {
            clientSecret: start.clientSecret,
            publishableKey: config.publishableKey,
            returnUrl: callbackUrl,
            topupId: topup.id,
            cents: start.totalCents ?? p.cents, // what they pay, sales tax included
            subtotalCents: p.cents,
            taxCents: start.taxCents ?? 0,
            taxLabel: start.taxCents ? `${STATE_NAMES[state] ?? state} Sales Tax` : null,
            bits: p.baseBits + p.bonusBits + (invite?.bits ?? 0),
            amount: p.baseBits,
            eventBits: topup.eventBits, // Top-Up Bonus event's part of bits (Dec 15 2026)
            promo: topup.promoCode ?? invite?.code ?? null,
            ...(firstTopup ? { firstTopup } : {}), // the bonus the code just set, so the window counts it
            state,
            stateFromIp,
          },
        });
      return go(start.url!);
    } catch (e) {
      if (taxesTopup(state) && isUnknownTaxZip(e))
        return asJson ? json({ error: unknownZipMessage(state), code: "zip", state }, 400) : again(unknownZipMessage(state));
      console.error("[site] stripe checkout failed", (e as Error).message);
      return again("Card checkout is unavailable right now. Please try again.", 502);
    }
  }
  try {
    const link = await createCheckoutLink({ topup, email: g.customer.email, ip, deviceId, callbackUrl });
    return go(link);
  } catch (e) {
    if (e instanceof CoinflowError) return again(e.message, 502);
    throw e;
  }
}

/**
 * Buy Cardbits sheet: the shopper changed the amount (presets / keypad) or the promo code while Apple Pay, Google Pay
 * and the card form were already loaded. Updates the same PENDING top-up and its open Stripe session together, under
 * the same per-customer lock and checks as a new top-up, so the one-tap buttons always charge what the sheet shows.
 * Answers {restart: true} when the session can't be changed (paid, expired, different 3-D Secure rule): the sheet
 * then starts a fresh checkout for the new amount.
 */
async function changeAmount(request: Request, fd: FormData, customer: { id: string; email: string; createdAt: Date; riskStatus: string }, amount: number) {
  const topupId = String(fd.get("topup") || "");
  const sessionId = String(fd.get("session") || "");
  let promoRaw = String(fd.get("promo") || "").slice(0, 64);
  let invite: { code: string; bits: number } | null = null; // a friend's invite code from the Promo Code box (paid with the top-up)
  const restart = () => json({ restart: true });
  const config = siteStripeConfig();
  if (!config || topupProvider() !== "stripe" || !embeddedCheckout(config) || !topupId) return restart();
  try {
    await assertRate(customer.id, "topup-amount");
  } catch (e) {
    if (e instanceof GuardRefused) return json({ error: e.message }, e.status);
    throw e;
  }
  const current = await db.siteTopup.findFirst({ where: { id: topupId, customerId: customer.id, status: "PENDING", provider: "stripe", kind: "CARDBITS" } });
  if (!current) return restart();
  const stripe = siteStripe(config);
  const open = await openTopupSession(stripe, sessionId, current.id).catch(() => null);
  if (!open || open.threeDS !== (await threeDSecureFor(db, customer, amount))) return restart();
  const pkg = topupPackage(amount)!;
  let firstTopup: FirstTopupOffer | null = null; // a first top-up code from an email, like in startCheckout
  try {
    firstTopup = await claimFirstCode(db, customer.id, promoRaw);
    if (firstTopup) promoRaw = "";
  } catch (e) {
    if (e instanceof PromoCodeError) return json({ error: e.message, code: "promo" }, 400);
    throw e;
  }
  try {
    if (await inviteCodeAtCheckout(db, customer, promoRaw, pkg.baseBits)) { invite = { code: normalizeCode(promoRaw), bits: referralFriendAmount(pkg.baseBits) }; promoRaw = ""; }
  } catch (e) {
    if (e instanceof CheckoutCodeError) return json({ error: e.message, code: "promo" }, 400);
    throw e;
  }
  try {
    await quotePromo(db, { code: promoRaw, customerId: customer.id, cents: pkg.cents, baseBits: pkg.baseBits });
  } catch (e) {
    if (e instanceof PromoCodeError) return json({ error: e.message, code: "promo" }, 400);
    throw e;
  }
  try {
    const out = await db.$transaction(
      async (tx) => {
        await advisoryLock(tx, `site-topup:${customer.id}`);
        const t = await tx.siteTopup.findFirst({ where: { id: current.id, status: "PENDING" } });
        if (!t) return null;
        await assertNotPaused(tx, customer.id);
        await assertWithinLimits(tx, customer.id, "topup", pkg.cents);
        await assertTopupAllowed(tx, customer, pkg.cents);
        let p = { ...pkg };
        const promo = await quotePromo(tx, { code: promoRaw, customerId: customer.id, cents: pkg.cents, baseBits: pkg.baseBits });
        if (promo) {
          await advisoryLock(tx, `site-promo:${promo.code}`);
          await quotePromo(tx, { code: promoRaw, customerId: customer.id, cents: pkg.cents, baseBits: pkg.baseBits });
          await releasePendingUses(tx, promo.code, customer.id);
          p = { ...pkg, bonusBits: pkg.bonusBits + promo.bonusBits };
        }
        // Top-Up Bonus event: judged by when this checkout started, like a new one.
        const pv = staffPreviewAt(customer.email);
        const ev = (pv ? await topupEventBonus(tx, pkg.baseBits, pv) : null) ?? (await topupEventBonus(tx, pkg.baseBits, t.createdAt));
        if (ev) p = { ...p, bonusBits: p.bonusBits + ev.bits };
        const updated = await tx.siteTopup.update({
          where: { id: t.id },
          data: { baseBits: p.baseBits, bonusBits: p.bonusBits, cents: p.cents, promoCode: promo?.code ?? null, promoBits: promo?.bonusBits ?? 0, eventBits: ev?.bits ?? 0, eventId: ev?.id ?? null },
        });
        // Stripe last: if it fails, the row rolls back and the sheet keeps the old amount.
        const totals = await updateStripeTopupSession(stripe, sessionId, updated);
        return { updated, totals };
      },
      { timeout: 20000 },
    );
    if (!out) return restart();
    const { updated, totals } = out;
    return json({
      updated: {
        topupId: updated.id,
        cents: totals.totalCents,
        subtotalCents: updated.cents,
        taxCents: totals.taxCents,
        taxLabel: totals.taxCents ? `${STATE_NAMES[updated.billingState] ?? updated.billingState} Sales Tax` : null,
        bits: updated.baseBits + updated.bonusBits + (invite?.bits ?? 0),
        amount: updated.baseBits,
        eventBits: updated.eventBits,
        promo: updated.promoCode ?? invite?.code ?? null,
        ...(firstTopup ? { firstTopup } : {}),
      },
    });
  } catch (e) {
    if (e instanceof PlayPaused || e instanceof LimitReached) return json({ error: e.message, code: e.code }, 403);
    if (e instanceof GuardRefused) return json({ error: e.message, code: e.code }, e.status);
    if (e instanceof PromoCodeError) return json({ error: e.message, code: "promo" }, 400);
    console.error("[site] stripe amount change failed", (e as Error).message);
    return json({ error: "That Amount Couldn't Be Set. Please Try Again." }, 502);
  }
}
