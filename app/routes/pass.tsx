// Monthly plans page (standalone site; customer-facing name lives in site/play/plan-brand.ts). GET shows plans and the customer's plan; POST
// subscribes (Stripe Billing when SITE_PASS_PROVIDER=stripe: paid right on this page with Stripe Elements when
// SITE_STRIPE_PUBLISHABLE_KEY is set and JavaScript runs, else Stripe's hosted page; otherwise Coinflow), cancels
// renewal (Coinflow plans); Stripe plans are managed on /pass/manage. 404 unless CARDBIT_SITE=on.
// While SITE_SUBSCRIPTIONS is off (or the processor isn't set up) the page shows "Coming Soon".
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { unlocked } from "../site/promos/unlock.server";
import { heldView } from "../site/promos/unlocked-window.server";
import { TERMS_VERSION, clientIp, currentCustomer, siteOrigin } from "../site/core/auth.server";
import { esc, htmlResponse, simplePage } from "../site/core/simple-page";
import { appNavTags, passTag } from "../site/shell.server";
import { siteChromeHead, siteFooter, siteHeader, walletScript } from "../site/pages.server";
import { regionProofFor } from "../site/region-proof.server";
import { EXCLUDED_STATES, RegionBlocked, US_STATES, assertAllowedRegion, geoLookupFor } from "../site/region.server";
import { CoinflowError } from "../site/payments/coinflow.server";
import { createSubscriptionLink } from "../site/payments/coinflow-subscriptions.server";
import { cancelAtProcessor, createPortalLink, createStripePassCheckout, passProvider, passReady as subscriptionsReady } from "../site/payments/stripe-subscriptions.server";
import { embeddedCheckout, siteStripe, siteStripeConfig } from "../site/payments/stripe-site.server";
import { SITE_PAY_V } from "../site/shell.server";
import { threeDSecureFor } from "../site/core/guard.server";
import { LimitReached, PlayPaused, assertNotPaused, assertWithinLimits, fmtDate } from "../site/play/limits.server";
import { PLAN } from "../site/play/plan-brand";
import { sendPlanCanceledEmail } from "../site/play/plan-emails.server";
import { SOUNDTRACK, songReady, soundtrackPath, soundtrackReady } from "../site/play/soundtrack.server";
import { liveEvent, longEvent } from "../site/engage/events.server";
import { SubscriptionError, TIERS, currentSubscription, discountedCents, firstMonthBonus, firstMonthEligible, firstMonthPct, requestCancel, subscriptionView, tierById, type TierId } from "../site/play/subscriptions.server";
import { AGE_REQUIRED, ageConfirmed } from "../lib/cardbit-age.server";
import { SITE_SHOP } from "../site/rewards/rewards.server";
import { gateApi, gatePage } from "../site/waitlist/gate.server";
import { passAdMetadata } from "../site/marketing/meta-capi.server";

const on = () => process.env.CARDBIT_SITE === "on";
const PATH = PLAN.path;
const DISCORD_INVITE = "https://discord.gg/F9Z6jbgj4Y";
const fmt = (n: number) => n.toLocaleString("en-US");
const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
/** Auto-renewal consent shown next to the checkbox and stored with each sign-up. */
const RENEW_CONSENT_TEXT =
  "I agree that my plan renews automatically every month at the price shown, charged to my card until I cancel. I can cancel any time on this page or by emailing Support@cardbit.com, and my perks last through the month I paid for.";
const RENEW_CONSENT = `<span>${esc(RENEW_CONSENT_TEXT)} See the <a href="/policies#terms">Terms</a>.</span>`;
const wantsJson = (request: Request) => (request.headers.get("accept") || "").includes("application/json");
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const allowedStates = [...US_STATES].filter((s) => !(EXCLUDED_STATES as readonly string[]).includes(s)).sort();

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const host = new URL(origin).host;
    return host === new URL(request.url).host || host === request.headers.get("x-forwarded-host");
  } catch {
    return false;
  }
}

async function page(customerId: string | null, flash?: { ok?: string; error?: string }) {
  const v = await subscriptionView(db, customerId);
  const ready = subscriptionsReady();
  // What this member's first paid month would release (Trevor, Dec 6 2026: "Show the bonuses if they exist as well").
  const me = customerId ? await db.siteCustomer.findUnique({ where: { id: customerId }, select: { id: true, email: true } }) : null;
  const held = me && !(await unlocked(db, me)) ? await heldView(db, me).catch(() => null) : null;
  const heldBits = held?.bits ?? 0, heldSparks = held?.rewards.sparks ?? 0, heldXp = held?.rewards.xp ?? 0;
  const live = v.current && ["PENDING", "ACTIVE", "PAST_DUE"].includes(v.current.status);
  // First paid month +20% bonus (Dec 6 2026): shown to signed-out visitors and accounts with no Pack Pass payment yet.
  const firstPct = firstMonthPct();
  const showFirst = firstPct > 0 && !live && (!customerId || (await firstMonthEligible(db, customerId)));
  // First month off (pass_discount event, Dec 21 2026): replaces the first-month bonus while it runs.
  const offEv = !live && (!customerId || (await firstMonthEligible(db, customerId))) ? await liveEvent(db, "pass_discount") : null;
  const offPct = offEv ? Math.round(offEv.multiplier) : 0;
  const offWhen = offEv && longEvent(offEv) ? "Today" : "Tonight";
  const firstLine = offPct
    ? `${offPct}% Off Your First Month ${offWhen}: Plus ${usd(discountedCents(TIERS[0].cents, offPct))}, Pro ${usd(discountedCents(TIERS[1].cents, offPct))}, Ultimate ${usd(discountedCents(TIERS[2].cents, offPct))}.`
    : showFirst ? `+${firstPct}% Bonus Cardbits on Your First Month: Plus +${fmt(firstMonthBonus(TIERS[0]))}, Pro +${fmt(firstMonthBonus(TIERS[1]))}, Ultimate +${fmt(firstMonthBonus(TIERS[2]))}.` : "";
  // Top banner (Trevor, Dec 6 2026: "That verbiage should be at the top, and better visibility, and should only show
  // if someone hasn't topped up yet"): signed-in accounts with no first purchase only.
  const amt = (icon: string, n: number, label: string) => `<span class="ftb-amt"><img src="${icon}" alt="" width="20" height="20">${fmt(n)} ${label}</span>`;
  const firstTopupBanner = held
    ? `<section class="ftb" id="pass-first-topup" aria-labelledby="ftb-h">
         <span class="ftb-ic">${ICON.unlock}</span>
         <div class="ftb-body">
           <p class="ftb-kicker">Haven't Topped Up Yet?</p>
           <h2 id="ftb-h">Joining Counts as Your First Top-Up</h2>
           <p class="ftb-txt">Your first paid month unlocks chat, friend messages, trades, the Spark Shop, bonus codes and mission and badge rewards, and adds every Cardbit you're holding.</p>
           <p class="ftb-bonus">${firstLine}</p>
           ${heldBits || heldSparks || heldXp ? `<p class="ftb-held"><b>Waiting for You Now</b>${[heldBits && amt("/site/assets/cardbit-bits-card-emblem.png", heldBits, "Cardbits"), heldSparks && amt("/site/assets/cardbit-sparks.svg", heldSparks, "Sparks"), heldXp && `<span class="ftb-amt"><span class="ftb-xp">XP</span>${fmt(heldXp)} XP</span>`].filter(Boolean).join("")}</p>` : ""}
         </div>
       </section>`
    : "";
  const msg = flash?.error ? `<p class="err" role="alert">${esc(flash.error)}</p>` : flash?.ok ? `<p class="note" role="status">${esc(flash.ok)}</p>` : "";
  const cards = TIERS.map((t) => {
    const mine = v.current?.tier === t.id && live;
    const cta = !ready && !mine
      ? `<button class="btn" disabled>Coming Soon</button>`
      : !customerId
      ? `<a class="btn" href="/sign-in?return_to=${encodeURIComponent(PATH)}">Sign In to Join</a>`
      : mine
        ? `<p class="mine">✓ Your Plan</p>`
        : live
          ? `<a class="btn" href="${PATH}/manage#change-plan">Switch in Manage Plan</a>`
          : !ready
          ? `<button class="btn" disabled>Coming Soon</button>`
          : `<button class="btn" form="join" name="tier" value="${t.id}">Join ${esc(t.name)}</button>`;
    const look = TIER_LOOK[t.id];
    const total = t.monthlyBits + t.bonusBits;
    return `<section class="plan t-${t.id}${mine ? " is-mine" : ""}" aria-labelledby="plan-${t.id}">
      ${look.tag ? `<span class="tag">${look.tag}</span>` : ""}
      <div class="plan-top"><img class="plan-icon" src="/site/img/pass/emotes/${look.icon}.svg" alt="" width="72" height="72">
        <div><h2 id="plan-${t.id}">${esc(t.name)}</h2>${offPct ? `<p class="price"><s class="was">${usd(t.cents)}</s> ${usd(discountedCents(t.cents, offPct))}<small> first month</small></p><p class="then">Then ${usd(t.cents)}/month</p>` : `<p class="price">${usd(t.cents)}<small>/month</small></p>`}</div></div>
      <div class="bits"><img src="/site/assets/cardbit-bits-card-emblem.png" alt="" width="34" height="34">
        <div><b>${fmt(total)}</b><span>Cardbits every month</span></div></div>
      <p class="bits-split">${fmt(t.monthlyBits)} + <em>${fmt(t.bonusBits)} bonus (+${Math.round((t.bonusBits / t.monthlyBits) * 100)}%)</em></p>
      ${offPct ? `<p class="first-month">First month: <b>${offPct}% off, full ${fmt(total)} Cardbits</b></p>` : showFirst ? `<p class="first-month">First month: <b>+${fmt(firstMonthBonus(t))} bonus Cardbits</b></p>` : ""}
      <ul class="perks">
        <li>${ICON.xp}<span><b>+${t.xpBonusPct}% XP</b> on every paid pack</span></li>
        <li>${ICON.spark}<span><b>+${t.sparksBonusPct}% Sparks</b> on every paid pack</span></li>
        <li>${ICON.star}<span><b>${esc(t.name)} portrait frame</b> around your icon</span></li>
        <li>${ICON.star}<span><b>${t.id === "plus" ? "3" : t.id === "pro" ? "6" : "All 8"} animated icon rings</b>${t.id === "plus" ? "" : t.id === "pro" ? ", including Prism, Circuit and Ember" : ", including Nova and Galaxy"}</span></li>
        <li>${ICON.note}<span><b>Pack opening soundtrack:</b> download all 12 songs in full</span></li>
        ${t.id === "plus" ? "" : `<li>${ICON.star}<span><b>Every emote unlocked</b> for chat and pack reactions</span></li>`}
        ${t.id === "ultimate" ? `<li>${ICON.star}<span><b>Legendary emote</b>, only on Ultimate</span></li>` : ""}
        ${t.id === "plus" ? "" : `<li>${ICON.star}<span><b>Card sleeves + reveal effects</b> for your openings${t.id === "ultimate" ? ", including the Gold Legendary sleeve" : ""}</span></li>`}
        ${t.id === "plus" ? "" : `<li>${ICON.box}<span><b>Free Ship Together</b> ${t.id === "ultimate" ? "2 shipments a month" : "1 shipment a month"}</span></li>`}
        ${t.id === "ultimate" ? `<li>${ICON.coin}<span><b>+3% Cardbits</b> on all buybacks</span></li>` : ""}
        <li>${ICON.chat}<span>Members' chat room + <b>${esc(PLAN.name)}</b> Discord role</span></li>
      </ul>${cta}</section>`;
  }).join("");
  const status = live && v.current?.comp
    ? `<div class="mybox"><div class="sum"><span>Your Plan</span><b>${esc(tierById(v.current.tier)?.name || v.current.tier)} · Staff Test Pass</b></div>
       ${v.current.currentPeriodEnd ? `<p class="fine">Perks on until ${esc(fmtDate(new Date(v.current.currentPeriodEnd)))}. No charge and no monthly Cardbits.</p>` : ""}</div>`
    : live && v.current
    ? `<div class="mybox"><div class="sum"><span>Your Plan</span><b>${esc(tierById(v.current.tier)?.name || v.current.tier)} · ${esc(v.current.status === "PAST_DUE" ? "Payment Retrying" : v.current.status === "PENDING" ? "Activating" : "Active")}</b></div>
       ${v.current.currentPeriodEnd ? `<p class="fine">Renews ${esc(fmtDate(new Date(v.current.currentPeriodEnd)))}.</p>` : ""}
       ${v.current.provider === "stripe"
         ? `<a class="btn" href="${PATH}/manage">Manage Plan</a><p class="fine">Change your card or plan, see receipts, or cancel renewal.</p></div>`
         : `<form method="post"><button class="btn ghost" name="op" value="cancel">Cancel Renewal</button></form><p class="fine">Perks last until the end of the month you paid for.</p></div>`}`
    : v.current?.status === "CANCELED" && v.perksTier && v.current.currentPeriodEnd
      ? `<p class="note">Your ${esc(tierById(v.perksTier)?.name || "")} perks last until ${esc(fmtDate(new Date(v.current.currentPeriodEnd)))}.</p>${v.current.provider === "stripe" ? `<div class="mybox"><a class="btn ghost" href="${PATH}/manage">Manage Plan</a><p class="fine">Changed your mind? Turn renewal back on from Manage Plan, or see past receipts.</p></div>` : ""}`
      : "";
  return simplePage(
    PLAN.name,
    `<style>${PASS_CSS}</style>${firstTopupBanner}
     <header class="hero">
       <div class="orbit" aria-hidden="true">${["latch-hype", "latch-holo-love", "latch-gold-legend", "zappix-hype", "blazebit-lol"].map((i, n) => `<img class="o o${n}" src="/site/img/pass/emotes/${i}.svg" alt="" width="64" height="64">`).join("")}</div>
       <p class="kicker">${v.perksTier ? `Your Plan: ${esc(tierById(v.perksTier)?.name || "Member")}` : ready ? "Monthly Plan" : "Coming Soon"}</p>
       <h1 class="title">${esc(PLAN.name)}</h1>
       <p class="sub">Cardbits every month with a bonus on top, faster levels, extra Sparks and member-only perks.</p>
       ${offPct && !firstTopupBanner ? `<p class="first-month hero-first"><b>${offPct}% Off Your First Month, ${offWhen} Only.</b> Plus ${usd(discountedCents(TIERS[0].cents, offPct))}, Pro ${usd(discountedCents(TIERS[1].cents, offPct))}, Ultimate ${usd(discountedCents(TIERS[2].cents, offPct))} for your first month, then the regular price. You still get every monthly Cardbit.</p>` : showFirst && !firstTopupBanner ? `<p class="first-month hero-first"><b>+${firstPct}% Bonus Cardbits on Your First Month.</b> Plus +${fmt(firstMonthBonus(TIERS[0]))}, Pro +${fmt(firstMonthBonus(TIERS[1]))}, Ultimate +${fmt(firstMonthBonus(TIERS[2]))}.</p>` : ""}
       <ul class="steps" aria-label="How it works">
         <li><span>1</span>Pick a Plan</li><li><span>2</span>Cardbits Land Every Month</li><li><span>3</span>Cancel Any Time</li>
       </ul>
     </header>${msg}${status}
     ${customerId && ready && !live ? `<form method="post" id="join" class="joinbox"><input type="hidden" name="op" value="join"><div class="bill"><div><label for="state">Billing State</label><select id="state" name="state" required><option value="">Choose…</option>${allowedStates.map((st) => `<option>${st}</option>`).join("")}</select></div>
       <div><label for="zip">Billing ZIP Code</label><input id="zip" name="zip" inputmode="numeric" autocomplete="postal-code" pattern="[0-9]{5}" maxlength="5" required></div></div>
       <label class="agree"><input type="checkbox" name="renew_ok" value="yes" required> ${RENEW_CONSENT}</label></form>` : ""}
     <div class="plans">${cards}</div>
     ${soundtrackBox(ready && soundtrackReady(), !!v.perksTier && soundtrackReady(), !!customerId)}
     <section class="droles" id="discord-role" aria-labelledby="dr-h">${ICON.chat}<div><h2 id="dr-h">Claim Your ${esc(PLAN.name)} Discord Role</h2>
       <ol><li>Link Discord on <a href="/account/discord">My Account &rarr; Discord</a>.</li>
       <li>In the <a href="${DISCORD_INVITE}" target="_blank" rel="noopener">Cardbit Discord</a>, open the server menu (tap the server name), choose <b>Linked Roles</b>, tap <b>${esc(PLAN.name)}</b>, connect <b>Cardbit</b> and tap <b>Finish</b>.</li></ol>
       <p>The teal ${esc(PLAN.name)} role comes with every active plan: Plus, Pro or Ultimate. Claim your level role (Rookie to Mythic) the same way. Just joined? Tap <b>Update My Roles</b> on the Discord page, or it updates within the hour.</p></div></section>
     <p class="free">${ICON.gift}<span>Daily Spins, giveaway entries and the leaderboard stay <b>free for everyone</b>. A plan never adds spins, entries or points.</span></p>
     <p class="fine">Renews automatically every month at the plan's price, charged to the card you use at checkout, until you cancel. Cancel any time on this page or by emailing Support@cardbit.com, at least a day before your renewal date to avoid the next charge; perks last through the month you paid for. Monthly charges are final once the month's Cardbits are added, except as the <a href="/policies#refund-policy">Refund Policy</a> says. Plan Cardbits are store credit (100 = $1), never cash, and follow the Terms. Bonus Cardbits are promotional. ${firstPct > 0 ? `First-month bonus: an account&rsquo;s first paid ${esc(PLAN.name)} month adds ${firstPct}% of that plan&rsquo;s monthly Cardbits as bonus Cardbits, once per account; it&rsquo;s taken back if that payment is refunded or charged back.` : ""} Plan charges count toward your Top-Up Limits.
     Not available in ${EXCLUDED_STATES.join(", ")}. 18+. <a href="/policies#terms">Terms</a></p>${walletScript}${customerId && ready && !live ? PAY_IN_PAGE : ""}`,
    siteChromeHead() + appNavTags() + passTag(), // phones: the site's bottom tab bar, with Pack Pass lit
    { chrome: siteHeader("pass"), footer: siteFooter(), index: "/pass", description: "Pack Pass: a monthly Cardbit plan with Cardbits every month plus bonus Cardbits, faster levels, extra Sparks and member perks. Cancel any time." }, // U9: the normal site header and footer
  );
}

/** Full-length soundtrack downloads (every plan). Non-members see the list with a lock and a join hint. */
function soundtrackBox(ready: boolean, member: boolean, signedIn: boolean) {
  const action = (slug: string, title: string, open: boolean) => member && open
    ? `<a class="dl" href="${soundtrackPath(slug)}" download aria-label="Download ${esc(title)}">${ICON.down}<span>Download</span></a>`
    : `<span class="lock">${ICON.lock}<span>${ready && (open || !member) ? "Members" : "Coming Soon"}</span></span>`;
  const hint = member
    ? "Thanks for being a member. Download any song, as often as you like, for your own listening."
    : !ready ? `Downloads open with ${esc(PLAN.name)}.`
    : signedIn ? "Join any plan above to download the full versions." : `<a href="/sign-in?return_to=${encodeURIComponent(PATH + "#soundtrack")}">Sign in</a> and join any plan above to download the full versions.`;
  return `<section id="soundtrack" class="sound" aria-labelledby="st-h">
    <div class="sound-top">${ICON.note}<div><h2 id="st-h">Pack Opening Soundtrack</h2>
    <p>Twelve original 8-bit songs made for Cardbit. One plays at random every time you open a pack. ${esc(PLAN.name)} members on any plan can download the full versions.</p></div></div>
    <ol class="songs">${SOUNDTRACK.map((s) => `<li><span class="st"><b>${esc(s.title)}</b><span class="len">${s.length}</span></span>${action(s.slug, s.title, songReady(s))}</li>`).join("")}</ol>
    <p class="fine">${hint}</p></section>`;
}

const TIER_LOOK: Record<TierId, { icon: string; tag?: string }> = {
  plus: { icon: "latch-love" },
  pro: { icon: "latch-holo-hype", tag: "Most Popular" },
  ultimate: { icon: "latch-gold-legend", tag: "Best Value" },
};

const svg = (d: string) => `<svg class="pi" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${d}</svg>`;
const ICON = {
  xp: svg('<path d="M13 2 4 14h7l-1 8 9-12h-7z" fill="currentColor"/>'),
  spark: svg('<path d="M12 2l2.2 6.3L20 10l-5.8 1.7L12 18l-2.2-6.3L4 10l5.8-1.7z" fill="currentColor"/><circle cx="19" cy="19" r="2" fill="currentColor"/>'),
  unlock: svg('<rect x="4.5" y="10.5" width="15" height="10.5" rx="2.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M8 10.5V7.5a4 4 0 0 1 7.6-1.7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'),
  star: svg('<path d="m12 3 2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z" fill="currentColor"/>'),
  chat: svg('<path d="M4 5h16v10H9l-5 4z" fill="currentColor"/>'),
  box: svg('<path d="M12 2 3 6.5v11L12 22l9-4.5v-11zM12 4.3l6.4 3.2L12 10.7 5.6 7.5zM5 9.1l6 3v7.6l-6-3zm8 10.6v-7.6l6-3v7.6z" fill="currentColor"/>'),
  coin: svg('<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M12 7v10M9.5 9.5h4a1.8 1.8 0 0 1 0 3.5h-3a1.8 1.8 0 0 0 0 3.5h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'),
  note: svg('<path d="M9 18.5a3 3 0 1 1-2-2.83V5l12-2v12.5a3 3 0 1 1-2-2.83V7.1L9 8.6z" fill="currentColor"/>'),
  down: svg('<path d="M11 3h2v10l3.5-3.5 1.4 1.4L12 16.8l-5.9-5.9 1.4-1.4L11 13zM4 19h16v2H4z" fill="currentColor"/>'),
  lock: svg('<path d="M7 10V7a5 5 0 0 1 10 0v3h1a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zm2 0h6V7a3 3 0 0 0-6 0z" fill="currentColor"/>'),
  gift: svg('<path d="M3 10h18v4H3zM5 14h14v7H5zM11 10h2v11h-2zM12 10c-2-4-6-4-6-1.5S10 10 12 10c2 0 6-.5 6-1.5S14 6 12 10z" fill="currentColor"/>'),
};

const PASS_CSS = `
body{place-items:start center;padding:24px 16px 48px}
main{max-width:1040px;background:radial-gradient(700px 320px at 50% -60px,#00e6e12e,transparent 70%),linear-gradient(180deg,#172326 0%,var(--panel) 260px);overflow:hidden}
.hero{position:relative;text-align:center;padding:8px 0 6px}
.orbit{position:relative;height:84px;margin:0 auto 4px;max-width:420px}
.o{position:absolute;top:10px;width:64px;height:64px;border-radius:50%;filter:drop-shadow(0 8px 18px #0009);animation:float 4.5s ease-in-out infinite}
.o0{left:2%;width:52px;height:52px;top:20px;animation-delay:-1s}.o1{left:21%;animation-delay:-2.2s}.o2{left:calc(50% - 40px);width:80px;height:80px;top:0;animation-delay:-.4s}.o3{right:21%;animation-delay:-3s}.o4{right:2%;width:52px;height:52px;top:20px;animation-delay:-1.6s}
@keyframes float{0%,100%{transform:translateY(0)}50%{transform:translateY(-8px)}}
.kicker{display:inline-block;margin:0 0 6px;padding:4px 12px;border-radius:999px;border:1px solid #00e6e166;background:#00e6e114;color:var(--accent);font:800 .75rem 'Cardbit Outfit',system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase}
.title{font:800 clamp(2.4rem,7vw,3.6rem)/1.05 'Cardbit Outfit',system-ui,sans-serif;margin:0 0 8px;background:linear-gradient(100deg,#7ffcf8 0%,#00e6e1 35%,#6f86ff 65%,#ffb65c 100%);-webkit-background-clip:text;background-clip:text;color:transparent;background-size:200% 100%;animation:sheen 8s ease-in-out infinite}
@keyframes sheen{0%,100%{background-position:0% 50%}50%{background-position:100% 50%}}
.hero .sub{max-width:560px;margin:0 auto 16px;font-size:1.05rem}
.steps{display:flex;flex-wrap:wrap;justify-content:center;gap:8px 18px;list-style:none;padding:0;margin:0 0 6px;color:#d3dbe0;font-size:.92rem}
.steps li{display:flex;align-items:center;gap:8px}.steps span{display:grid;place-items:center;width:24px;height:24px;border-radius:50%;background:#00e6e122;color:var(--accent);font:800 .8rem 'Cardbit Outfit',system-ui,sans-serif}
.joinbox,.mybox{max-width:720px;margin:18px auto 0;padding:16px;border:1px solid var(--line);border-radius:14px;background:#0d1416aa}
.bill{display:grid;grid-template-columns:1fr 1fr;gap:12px}.bill label{margin-top:0}
.agree{display:flex;gap:10px;align-items:flex-start;margin:14px 0 0;font-size:.95rem;font-weight:400;line-height:1.45;color:var(--ink)}.agree input{margin-top:4px;width:18px;height:18px;min-height:0;flex:none;accent-color:#00e6e1}
.plans{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));margin-top:22px;align-items:stretch}
.plan{--c1:#00e6e1;--c2:#00a9b5;--glow:#00e6e133;position:relative;display:flex;flex-direction:column;border-radius:18px;padding:20px 18px 18px;background:linear-gradient(180deg,#1b282b,#121a1c) padding-box,linear-gradient(160deg,var(--c1),var(--c2) 45%,#2b3a3e 80%) border-box;border:2px solid transparent;box-shadow:0 18px 50px -20px var(--glow);transition:transform .2s ease,box-shadow .2s ease}
.plan:hover{transform:translateY(-4px);box-shadow:0 26px 60px -18px var(--glow)}
.plan::before{content:"";position:absolute;inset:0;border-radius:16px;background:radial-gradient(260px 140px at 80% -20px,var(--glow),transparent 70%);pointer-events:none}
.t-pro{--c1:#7ffcf8;--c2:#6f86ff;--glow:#6f86ff55}
.t-pro::after{content:"";position:absolute;inset:-2px;border-radius:18px;padding:2px;background:conic-gradient(from var(--a,0deg),#00e6e1,#6f86ff,#c77dff,#ffb65c,#00e6e1);-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude;animation:spin 6s linear infinite;pointer-events:none}
@property --a{syntax:'<angle>';inherits:false;initial-value:0deg}@keyframes spin{to{--a:360deg}}
.t-ultimate{--c1:#ffd59a;--c2:#ffb65c;--glow:#ffb65c4d}
.tag{position:absolute;z-index:2;top:-12px;left:50%;transform:translateX(-50%);white-space:nowrap;font:800 .72rem 'Cardbit Outfit',system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#062022;background:linear-gradient(90deg,var(--c1),var(--c2));border-radius:999px;padding:4px 12px;box-shadow:0 6px 18px -6px var(--glow)}
.plan-top{display:flex;align-items:center;gap:12px}
.plan-icon{width:72px;height:72px;border-radius:50%;background:radial-gradient(circle,var(--glow),transparent 70%);flex:none}
.plan h2{margin:0;font:800 1.45rem 'Cardbit Outfit',system-ui,sans-serif;color:var(--c1)}
.price{font:800 2.1rem/1.1 'Cardbit Outfit',system-ui,sans-serif;margin:2px 0 0}.price small{font-size:.9rem;color:var(--muted);margin-left:2px}
.price s.was{font-size:1.2rem;color:var(--muted);font-weight:700;margin-right:4px}.then{margin:2px 0 0;color:var(--muted);font-size:.85rem}
.bits{display:flex;align-items:center;gap:10px;margin:16px 0 2px;padding:10px 12px;border-radius:12px;background:linear-gradient(90deg,var(--glow),transparent);border:1px solid #ffffff14}
.bits img{flex:none}.bits b{display:block;font:800 1.55rem/1.1 'Cardbit Outfit',system-ui,sans-serif}.bits span{font-size:.85rem;color:var(--muted)}
.hero-first{display:inline-block;margin:10px auto 0}.first-month{margin:-4px 2px 10px;padding:6px 10px;border-radius:10px;background:#ffb65c14;border:1px solid #ffb65c55;color:#ffce95;font-size:.85rem}.first-month b{color:#ffb65c}.bits-split{margin:4px 2px 10px;font-size:.85rem;color:var(--muted)}.bits-split em{font-style:normal;color:var(--c1);font-weight:700}
.perks{list-style:none;padding:0;margin:4px 0 14px;display:grid;gap:9px;flex:1}
.perks li{display:flex;gap:10px;align-items:flex-start;font-size:.95rem;line-height:1.35}
.pi{width:20px;height:20px;flex:none;color:var(--c1);margin-top:1px}
.plan .btn{margin-top:auto;background:linear-gradient(90deg,var(--c1),var(--c2));color:#062022;box-shadow:0 10px 24px -12px var(--glow)}
.plan .btn[disabled]{background:#2a3639;color:#b6c4c5;box-shadow:none;cursor:not-allowed}
.btn.ghost{background:transparent;color:var(--accent);border:2px solid var(--accent)}
.mine{margin:auto 0 0;text-align:center;font:800 1rem 'Cardbit Outfit',system-ui,sans-serif;color:var(--c1);padding:12px;border:2px dashed var(--c1);border-radius:10px}
.is-mine{box-shadow:0 0 0 3px var(--glow),0 18px 50px -20px var(--glow)}
.ftb{display:flex;gap:16px;align-items:flex-start;max-width:860px;margin:18px auto 6px;padding:18px 20px;border-radius:18px;border:2px solid #FFB65C;background:radial-gradient(120% 160% at 0% 0%,#ffb65c2e,transparent 60%),linear-gradient(160deg,#241c12,#141a26);box-shadow:0 12px 40px #0008,0 0 30px #ffb65c22;text-align:left}.ftb-ic{flex:none;width:52px;height:52px;display:grid;place-items:center;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ffe6c2,#FFB65C 70%);color:#2a1a06}.ftb-ic svg{width:28px;height:28px}.ftb-body{min-width:0}.ftb-kicker{margin:0;color:#FFB65C;font:800 .75rem/1.2 var(--display,'Cardbit Outfit',system-ui);letter-spacing:.14em;text-transform:uppercase}.ftb h2{margin:2px 0 6px;font:800 1.45rem/1.15 var(--display,'Cardbit Outfit',system-ui);color:#fff}.ftb-txt{margin:0;color:#e3e9f2;font-size:.98rem}.ftb-bonus{margin:8px 0 0;color:#45e3ec;font-weight:800}.ftb-bonus:empty{display:none}.ftb-held{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:12px 0 0}.ftb-held b{color:#ffce95;margin-right:2px}.ftb-amt{display:inline-flex;align-items:center;gap:6px;padding:5px 11px;border-radius:999px;background:#ffffff10;border:1px solid #ffb65c55;color:#fff;font:800 .95rem/1 var(--display,'Cardbit Outfit',system-ui)}.ftb-amt img{width:18px;height:18px;object-fit:contain}.ftb-xp{display:inline-grid;place-items:center;width:20px;height:18px;border-radius:5px;background:#4057F5;color:#fff;font-size:.62rem}@media (max-width:640px){.ftb{margin:12px 12px 4px;padding:16px;gap:12px}.ftb-ic{width:42px;height:42px}.ftb-ic svg{width:22px;height:22px}.ftb h2{font-size:1.2rem}}.free{display:flex;gap:10px;align-items:center;justify-content:center;margin:22px auto 4px;max-width:640px;padding:10px 14px;border-radius:12px;background:#00e6e10f;border:1px solid #00e6e133;font-size:.92rem;text-align:left}.free .pi{color:var(--accent)}
.fine{margin-top:14px}
.droles{display:flex;gap:12px;align-items:flex-start;max-width:640px;margin:22px auto 4px;padding:14px 16px;border-radius:12px;background:#00e6e10f;border:1px solid #00e6e133;font-size:.92rem;text-align:left}.droles .pi{flex:none;width:22px;height:22px;color:var(--accent);margin-top:2px}.droles h2{margin:0 0 6px;font:800 1.05rem/1.2 var(--display,'Cardbit Outfit',system-ui)}.droles ol{margin:0 0 6px;padding-left:20px}.droles li{margin:2px 0}.droles p{margin:0;color:var(--muted,#b9c6c9)}
.sound{max-width:760px;margin:26px auto 0;padding:18px;border-radius:16px;border:1px solid #00e6e133;background:linear-gradient(180deg,#00e6e10d,transparent)}
.sound-top{display:flex;gap:12px;align-items:flex-start}.sound-top>.pi{width:30px;height:30px;color:var(--accent);margin-top:2px}
.sound h2{margin:0 0 4px;font:800 1.35rem 'Cardbit Outfit',system-ui,sans-serif}.sound-top p{margin:0;font-size:.95rem}
.songs{list-style:none;padding:0;margin:14px 0 0;display:grid;gap:8px;counter-reset:s}
.songs li{display:grid;grid-template-columns:auto 1fr auto;gap:10px;align-items:center;padding:10px 12px;border-radius:10px;background:#0d1416aa;border:1px solid var(--line);counter-increment:s}
.songs li::before{content:counter(s);display:grid;place-items:center;width:24px;height:24px;border-radius:6px;background:#00e6e122;color:var(--accent);font:800 .8rem 'Cardbit Outfit',system-ui,sans-serif}
.st{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 10px;min-width:0}.songs b{font:800 1rem 'Cardbit Outfit',system-ui,sans-serif;min-width:0;margin-right:auto}.len{color:var(--muted);font-size:.85rem;font-variant-numeric:tabular-nums}
.dl,.lock{display:inline-flex;gap:6px;align-items:center;font:800 .85rem 'Cardbit Outfit',system-ui,sans-serif;border-radius:999px;padding:6px 12px;white-space:nowrap}
.dl{background:linear-gradient(90deg,#00e6e1,#6f86ff);color:#062022;text-decoration:none}.dl:focus-visible{outline:3px solid #fff;outline-offset:2px}.dl .pi{color:#062022;width:16px;height:16px;margin:0}
.lock{color:var(--muted);border:1px solid var(--line)}.lock .pi{color:var(--muted);width:16px;height:16px;margin:0}
@media (max-width:560px){.bill{grid-template-columns:1fr}.orbit{height:70px}.o{width:48px;height:48px}.o2{width:64px;height:64px}}
@media (prefers-reduced-motion:reduce){.o,.title,.t-pro::after{animation:none}.plan,.plan:hover{transition:none;transform:none}}
`;

/** Pay for a plan right on this page: Join opens a small window with Stripe's card form (cardbit-site-pay.js).
 *  Without JavaScript, or when the server answers {redirect}, the normal form post / hosted checkout still works. */
const PAY_IN_PAGE = `<style>
dialog.paydlg{width:min(460px,calc(100vw - 32px));max-height:calc(100dvh - 24px);overflow-y:auto;padding:24px 20px 20px;border:1px solid #2b4448;border-radius:18px;background:linear-gradient(180deg,#1a2427 0%,var(--panel) 120px);color:var(--ink);box-shadow:0 30px 90px #000c}
dialog.paydlg::backdrop{background:#050a0bcc}
.paydlg h2{font:800 1.45rem/1.2 'Cardbit Outfit',system-ui,sans-serif;margin:0 0 4px;text-align:center}
.paydlg .sub{margin:0 0 16px}
.paydlg .x{position:absolute;top:10px;right:10px;width:36px;height:36px;border:0;border-radius:50%;background:#ffffff10;color:var(--ink);font-size:20px;cursor:pointer}
.paydlg .x:focus-visible,.paydlg .btn:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.paydlg .cbx-express[hidden]{display:none}
.paydlg .or{display:flex;align-items:center;gap:12px;margin:14px 0 12px;color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.14em}
.paydlg .or::before,.paydlg .or::after{content:"";flex:1;height:1px;background:var(--line)}
.paydlg .card{min-height:120px}
.paydlg .loading{display:flex;align-items:center;justify-content:center;gap:10px;min-height:120px;margin:0;color:var(--muted);font-size:.9rem}
.paydlg .spin{width:16px;height:16px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:payrot .7s linear infinite}
@keyframes payrot{to{transform:rotate(1turn)}}
@media (prefers-reduced-motion:reduce){.paydlg .spin{animation-duration:2s}}
.paydlg .btn{display:flex;align-items:center;justify-content:center;gap:8px}
.paydlg .btn[disabled]{opacity:.6;cursor:default}
.paydlg .renew{margin:12px 0 0;color:var(--muted);font-size:.8rem;text-align:center}
.paydlg .secure{margin:8px 0 0;color:#8fa0a3;font-size:.75rem;text-align:center}
</style>
<dialog class="paydlg" id="paydlg" aria-labelledby="paydlg-title"></dialog>
<script src="/site/js/cardbit-site-pay.js?v=${SITE_PAY_V}" defer></script>
<script>
(function () {
  var form = document.getElementById('join'), dlg = document.getElementById('paydlg');
  if (!form || !dlg || typeof dlg.showModal !== 'function' || !window.fetch) return;
  var busy = false, native = false, run = 0;
  var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  var usd = function (c) { return '$' + (c / 100).toFixed(2); };
  function topError(text) {
    var el = document.getElementById('joinerr');
    if (!el) { el = document.createElement('p'); el.id = 'joinerr'; el.className = 'err'; el.setAttribute('role', 'alert'); form.prepend(el); }
    el.textContent = text; el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  function close() { if (busy) return; run++; dlg.close(); dlg.innerHTML = ''; }
  dlg.addEventListener('cancel', function (e) { e.preventDefault(); close(); });
  dlg.addEventListener('click', function (e) { if (e.target === dlg || e.target.closest('[data-pay-close]')) close(); });
  function setBusy(button, on, label) {
    busy = on;
    if (on) { button.dataset.label = button.innerHTML; button.disabled = true; button.innerHTML = '<span class="spin" aria-hidden="true"></span>' + esc(label); }
    else { button.disabled = false; if (button.dataset.label) button.innerHTML = button.dataset.label; }
  }
  function show(html) { dlg.innerHTML = '<button type="button" class="x" data-pay-close aria-label="Close">×</button>' + html; if (!dlg.open) dlg.showModal(); }
  function open(p) {
    var me = ++run, price = usd(p.cents), renew = usd(p.renewCents || p.cents), off = p.firstMonthOffPct && p.renewCents && p.renewCents !== p.cents;
    show('<h2 id="paydlg-title">Join ' + esc(p.name) + '</h2><p class="sub">' + (off ? price + ' for Your First Month (' + p.firstMonthOffPct + '% Off), Then ' + renew + ' a Month. Cancel Any Time.' : price + ' a Month. Cancel Any Time.') + '</p>' +
      '<div class="cbx-express" data-cbx-express><div data-cbx-express-el></div><div class="or"><span>or Pay by Card</span></div></div>' +
      '<div class="card" data-cbx-card><p class="loading" data-cbx-loading role="status"><span class="spin" aria-hidden="true"></span>Loading Secure Card Form…</p></div>' +
      '<p class="err" data-pay-error role="alert" hidden></p>' +
      '<button type="button" class="btn" data-cbx-pay disabled>Pay ' + price + ' and Join</button>' +
      '<p class="renew">Renews Every Month at ' + renew + ' Until You Cancel. Perks Last Through the Month You Paid For.</p>' +
      '<p class="renew">Counts as Your First Top-Up if You Haven\u2019t Topped Up: Unlocks Everything and Adds Any Cardbits You Are Holding.</p>' +
      '<p class="secure">Card Details Go Straight to Stripe, Our Payment Processor. Cardbit Never Sees Your Card Number.</p>');
    var button = dlg.querySelector('[data-cbx-pay]');
    window.CardbitPay.mount(dlg, p, {
      active: function () { return me === run && dlg.open; },
      isBusy: function () { return busy; },
      setBusy: function (on) { setBusy(button, on, 'Processing…'); },
      setError: function (t) { var el = dlg.querySelector('[data-pay-error]'); if (el) { el.textContent = t || ''; el.hidden = !t; } },
      onPaid: function () { activating(me, p); },
    });
  }
  function activating(me, p) {
    busy = false;
    show('<h2 id="paydlg-title">Payment Received</h2><p class="sub">Starting Your ' + esc(p.name) + ' Plan…</p><p class="loading" role="status"><span class="spin" aria-hidden="true"></span>Confirming With Our Payment Processor…</p>');
    var started = Date.now();
    (function poll() {
      if (me !== run) return;
      fetch('?status=1', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } })
        .then(function (r) { return r.json(); }).catch(function () { return {}; })
        .then(function (s) {
          if (me !== run) return;
          if (s.active || Date.now() - started > 30000) { location.assign(location.pathname + '?joined=1'); return; }
          setTimeout(poll, 1500);
        });
    })();
  }
  window.addEventListener('load', function () { try { window.CardbitPay && window.CardbitPay.preload(); } catch (err) {} });
  form.addEventListener('submit', function (e) {
    if (native) return;
    e.preventDefault();
    // iPhone app (Dec 5 2026): pay in Safari's sheet so Apple Pay works; the app signs the sheet in and opens this page.
    if (/\\bCardbitApp\\//.test(navigator.userAgent)) {
      try { window.webkit.messageHandlers.cardbit.postMessage({ type: 'pay', path: location.pathname + '#join' }); return; } catch (err) {}
    }
    if (busy || !window.CardbitPay) { if (!window.CardbitPay) { native = true; form.requestSubmit(e.submitter); } return; }
    var submitter = e.submitter, fd = new FormData(form);
    if (submitter && submitter.name) fd.set(submitter.name, submitter.value);
    var label = submitter ? submitter.innerHTML : '';
    if (submitter) { submitter.disabled = true; submitter.textContent = 'One Moment…'; }
    busy = true;
    fetch(form.getAttribute('action') || location.pathname, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' }, body: new URLSearchParams(fd) })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        busy = false;
        if (submitter) { submitter.disabled = false; submitter.innerHTML = label; }
        if (d.embedded) { var old = document.getElementById('joinerr'); if (old) old.remove(); open(d.embedded); }
        else if (d.redirect) location.assign(d.redirect);
        else topError(d.error || 'Something Went Wrong. Please Try Again.');
      })
      .catch(function () { busy = false; native = true; form.requestSubmit(submitter); });
  });
})();
</script>`;

export async function loader({ request }: LoaderFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  { const gated = gatePage(request); if (gated) return gated; }
  const customer = await currentCustomer(db, request);
  const url = new URL(request.url);
  if (url.searchParams.get("status") && wantsJson(request)) {
    const s = customer ? await currentSubscription(db, customer.id) : null;
    return json({ active: Boolean(s && ["ACTIVE", "PAST_DUE"].includes(s.status)), tier: s?.tier ?? null });
  }
  return htmlResponse(await page(customer?.id ?? null, url.searchParams.get("joined") ? { ok: "Thanks! Your plan activates as soon as the payment clears." } : undefined));
}

export async function action({ request }: ActionFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const customer = await currentCustomer(db, request);
  if (!customer) return new Response(null, { status: 303, headers: { Location: `/sign-in?return_to=${encodeURIComponent(PATH)}` } });
  const fd = await request.formData();
  const asJson = wantsJson(request) && fd.get("op") === "join";
  const fail = async (error: string, status = 400) => (asJson ? json({ error }, status) : htmlResponse(await page(customer.id, { error }), status));
  try {
    if (fd.get("op") === "cancel") {
      const s = await requestCancel(db, customer.id, cancelAtProcessor);
      await sendPlanCanceledEmail(db, s.id);
      return htmlResponse(await page(customer.id, { ok: "Renewal canceled. Your perks last until the end of this month." }));
    }
    if (fd.get("op") === "portal") {
      const config = siteStripeConfig();
      const s = await db.siteSubscription.findFirst({ where: { customerId: customer.id, provider: "stripe" }, orderBy: { createdAt: "desc" } });
      if (!config || !s) return fail("Billing for your plan is handled by Support@cardbit.com.", 409);
      try {
        const link = await createPortalLink(siteStripe(config), config, s, siteOrigin());
        return new Response(null, { status: 303, headers: { Location: link } });
      } catch (e) {
        if (e instanceof SubscriptionError) throw e;
        console.error("[site] billing portal failed", (e as Error).message);
        return fail("Billing is unavailable right now. Please try again.", 502);
      }
    }
    if (fd.get("op") === "join") {
      const tier = tierById(fd.get("tier"));
      if (!tier) return fail("Choose a plan.");
      if (!subscriptionsReady()) return fail(`${PLAN.name} isn't open yet.`, 503);
      if (fd.get("renew_ok") !== "yes") return fail("Please tick the box to agree to the monthly renewal terms.");
      if (customer.frozenAt || customer.closedAt) return fail("This account is on hold. Contact Support@cardbit.com.", 403);
      if (!(await ageConfirmed(db, SITE_SHOP, customer.id))) return fail(AGE_REQUIRED.error, 403);
      await assertNotPaused(db, customer.id);
      await assertWithinLimits(db, customer.id, "topup", tier.cents);
      if (await currentSubscription(db, customer.id)) return fail("You already have a plan. Cancel it before switching.", 409);
      const ip = clientIp(request);
      if (!ip) return fail("We couldn't confirm your connection. Please try again.");
      const state = String(fd.get("state") || "").trim().toUpperCase();
      const zip = String(fd.get("zip") || "").trim();
      if (!/^[0-9]{5}$/.test(zip)) return fail("Enter a 5-digit billing ZIP code.");
      await assertAllowedRegion({ action: "topup", billing: { country: "US", state }, ip }, geoLookupFor(customer.email), regionProofFor(db, customer.id));
      // Proof of the customer's auto-renewal consent (state automatic-renewal laws).
      await db.sitePlayEvent.create({ data: { customerId: customer.id, kind: "plan_consent", detail: { tier: tier.id, cents: tier.cents, termsVersion: TERMS_VERSION, consent: RENEW_CONSENT_TEXT, ip, state, at: new Date().toISOString() } } });
      if (passProvider() === "stripe") {
        const config = siteStripeConfig()!;
        const offEv = (await firstMonthEligible(db, customer.id)) ? await liveEvent(db, "pass_discount", new Date(), { fresh: true }) : null;
        const firstMonthOffPct = offEv ? Math.round(offEv.multiplier) : null;
        const inPage = asJson && embeddedCheckout(config);
        try {
          const start = await createStripePassCheckout(siteStripe(config), config, {
            customer: { id: customer.id, email: customer.email },
            tier,
            successUrl: `${siteOrigin()}${PATH}?joined=1`,
            cancelUrl: `${siteOrigin()}${PATH}`,
            threeDS: await threeDSecureFor(db, customer, tier.cents),
            ui: inPage ? "elements" : "hosted",
            adMeta: passAdMetadata(request, ip),
            firstMonthOffPct,
          });
          if (start.clientSecret)
            return json({ embedded: { clientSecret: start.clientSecret, publishableKey: config.publishableKey, returnUrl: `${siteOrigin()}${PATH}?joined=1`, tier: tier.id, name: tier.name, cents: firstMonthOffPct ? discountedCents(tier.cents, firstMonthOffPct) : tier.cents, renewCents: tier.cents, firstMonthOffPct } });
          if (asJson) return json({ redirect: start.url });
          return new Response(null, { status: 303, headers: { Location: start.url! } });
        } catch (e) {
          console.error("[site] stripe pass checkout failed", (e as Error).message);
          return fail("Checkout is unavailable right now. Please try again.", 502);
        }
      }
      const link = await createSubscriptionLink({ customerId: customer.id, email: customer.email, tier: tier.id as TierId, ip, callbackUrl: `${siteOrigin()}${PATH}?joined=1` });
      if (asJson) return json({ redirect: link });
      return new Response(null, { status: 303, headers: { Location: link } });
    }
    return fail("Choose an option.");
  } catch (e) {
    if (e instanceof PlayPaused || e instanceof LimitReached || e instanceof RegionBlocked || e instanceof SubscriptionError || e instanceof CoinflowError) return fail(e.message, 403);
    throw e;
  }
}
