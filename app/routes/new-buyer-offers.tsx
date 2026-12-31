// cardbit.com/new-buyer-offers (Trevor, Dec 23 2026): staff preview of the new buyer offers and the tour. Picking one sets a cookie
// on this device, and the live site then draws as it would for a new account (or one that just spent its first $10). It
// writes nothing and pays nothing. Switches and copy: site/promos/buyer-offers.ts.
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { htmlResponse, simplePage } from "../site/core/simple-page";
import { isTestEmail } from "../site/core/test-accounts.server";
import { appNavTags, passTag } from "../site/shell.server";
import { siteChromeHead, siteFooter, siteHeader, walletScript } from "../site/pages.server";
import { gatePage } from "../site/waitlist/gate.server";
import { OFFER_COOKIE, ROUND_TWO_BACK_DAYS, hasOffer, offerMode, offerPreview, roundTwoBackDates, tourReward, type OfferPreview } from "../site/promos/buyer-offers";
import { adPackMode } from "../site/promos/ad-pack";
import { ratingMode } from "../site/engage/tp-rating.server";
import { adPackCookie, adPackStats, adPackStatsHtml } from "../site/promos/ad-pack.server";
import { FIRST_COOKIE, firstVisitMode } from "../site/promos/first-visit";
import { PREVIEW_SECONDS, previewLink } from "../site/promos/staff-preview";
import { bankCheckStats, bankCheckStatsHtml, doubleStats, doubleStatsHtml, firstHourStats, firstHourStatsHtml, quickStats, quickStatsHtml, tourStats, tourStatsHtml } from "../site/promos/tour-stats.server";

const PATH = "/new-buyer-offers";
const DEMO = "/demo/cobalt"; // Mystery Pack
const go = (to: string, cookies: string[] = []) => {
  const headers = new Headers({ Location: to, "Cache-Control": "no-store" });
  for (const c of cookies) headers.append("Set-Cookie", c);
  return new Response(null, { status: 303, headers });
};
const cookie = (v: OfferPreview | null) => `${OFFER_COOKIE}=${v ?? ""}${v === "firsthour" ? `.${Math.floor(Date.now() / 1000) + 3600}` : ""}; Path=/; Max-Age=${v ? PREVIEW_SECONDS : 0}; SameSite=Lax; Secure`;
const visitCookie = (on: boolean) => `${FIRST_COOKIE}=${on ? 1 : ""}; Path=/; Max-Age=${on ? PREVIEW_SECONDS : 0}; SameSite=Lax; Secure`;
const PLACES: Record<string, (v: OfferPreview) => string> = { results: () => DEMO, home: () => "/", spin: () => "/packs?free-pack=1", tour: () => "/?tour=1", buy: (v) => `/cardbits?cb_buy=${v === "second" || v === "back" ? 2500 : 1000}` };

const STYLE = `<style>.nbo{max-width:760px;margin:0 auto}.nbo h1{margin:0 0 6px}.nbo>p{margin:0 0 18px;color:#b6c4c5}.nbo section{margin:0 0 14px;padding:16px;border:1px solid #2a3a3f;border-radius:14px;background:#121a1d}.nbo h2{margin:0 0 4px;font-size:20px}.nbo section p{margin:0 0 12px;color:#b6c4c5}.nbo .row{display:flex;flex-wrap:wrap;gap:8px}.nbo .row a{flex:1 1 200px;display:flex;align-items:center;justify-content:center;min-height:46px;padding:0 14px;border-radius:10px;border:1px solid #3e555c;color:#f6faf9;font-weight:800;text-align:center;text-decoration:none}.nbo .row a.main{border-color:#00e6e1;background:#00e6e1;color:#0b1113}.nbo .row a:focus-visible{outline:2px solid #00e6e1;outline-offset:2px}.nbo .on{color:#00e6e1}</style>`;

export async function loader({ request }: LoaderFunctionArgs) {
  if (process.env.CARDBIT_SITE !== "on") return new Response("Not found", { status: 404 });
  { const gated = gatePage(request); if (gated) return gated; }
  if (offerMode("two-pack") === "off" && offerMode("round-two") === "off") return new Response("Not found", { status: 404 });
  const customer = await currentCustomer(db, request);
  if (!customer) return go(`/sign-in?return_to=${encodeURIComponent(PATH)}`);
  if (!isTestEmail(customer.email)) return go("/");
  const q = new URL(request.url).searchParams;
  if (q.get("stop") === "1") return go(PATH, [cookie(null), visitCookie(false), adPackCookie(false, 0)]);
  const show = q.get("show");
  // The free pack window's sample spin ends on that pack's Demo Opening, as the account the tour is for.
  const pack = q.get("pack") ?? "";
  if (show === "visit" && firstVisitMode() !== "off") return /^[\w-]{1,64}$/.test(pack) ? go(previewLink(`/demo/${pack}`), [cookie("tour"), visitCookie(true)]) : go(previewLink(PLACES.spin("visit")), [cookie("visit"), visitCookie(true), adPackCookie(false, 0)]);
  if (show === "ad" && adPackMode() !== "off") return go(previewLink("/"), [adPackCookie(true, PREVIEW_SECONDS)]);
  if (show === "first" || show === "first3" || show === "second" || show === "back" || show === "double" || show === "card" || show === "cardlast" || show === "tour" || show === "loop" || (show === "firsthour" && offerMode("first-hour") !== "off") || (show === "quick" && offerMode("quick-buy") !== "off")) return go(previewLink((PLACES[q.get("to") ?? ""] ?? PLACES.results)(show)), [cookie(show)]);
  const now = offerPreview(request.headers.get("cookie"));
  const [soFar, doubled, quick, adClicks, bank, firstHour] = await Promise.all([tourStats(db).then(tourStatsHtml), doubleStats(db).then(doubleStatsHtml), quickStats(db).then(quickStatsHtml), adPackStats(db).then(adPackStatsHtml), bankCheckStats(db).then(bankCheckStatsHtml), firstHourStats(db).then(firstHourStatsHtml)].map((p) => p.catch(() => ""))); // the page still opens without them
  const row = (v: OfferPreview, results: string) =>
    `<div class="row"><a class="main" href="${PATH}?show=${v}&to=results">${results}</a><a href="${PATH}?show=${v}&to=home">Home Page</a><a href="${PATH}?show=${v}&to=buy">Buy Window</a></div>`;
  const ten = { off: "", staff: " <b>Only Staff See This Part:</b> the last step opens on $10 instead of $25, and its button says how many Cardbits that is worth.", half: " Half of new collectors start the last step on $10 instead of $25.", on: "" }[offerMode("tour-ten")];
  const photos = { off: "", staff: " <b>Only Staff See This Part:</b> step 1 starts with three big hits collectors photographed at home, under Ship It Home, and has a Read Our Reviews link to Trustpilot.", half: " Half of new collectors see three big-hit photos and a Read Our Reviews link in step 1.", on: "" }[offerMode("tour-photos")];
  const back = roundTwoBackDates(), backWho = { off: "", staff: "<b>Only Staff See This.</b>", half: "Half of these accounts get it.", on: "All of these accounts get it." }[offerMode("round-two-back")];
  const backNow = backWho + (back ? ` It runs from ${back.from} to ${back.to}.` : " No start date is set, so nobody gets it yet.");
  return htmlResponse(
    simplePage(
      "New Buyer Offers",
      `${STYLE}<div class="nbo"><h1>New Buyer Offers</h1><p><b>Staff Preview.</b> Customers can’t see this page or anything on it that isn’t turned on. Pick one and this tab shows the site the way that buyer would see it. It ends when you close the tab, after an hour, or with the strip at the top of the page. ${now ? `<b class="on">Now Showing: ${now === "double" ? "24-Hour Double Cardbits" : now === "second" ? "Second Purchase" : now === "back" ? "Round Two for Past One-Time Buyers" : now === "card" ? "Clearer Free Card Message" : now === "cardlast" ? "Free Card, Last 2 Days" : now === "tour" ? "New-Collector Tour and Open Chat" : now === "loop" ? "What a First $10 Opens" : now === "visit" ? "The Free Pack’s First Visit" : now === "hour" ? "New-Collector Tour, One-Hour Bonus" : now === "firsthour" ? "First-Hour Double Cardbits" : now === "first3" ? "First Purchase, Three Packs" : "First Purchase, Two Packs"}.</b> <a href="${PATH}?stop=1">Turn Off Preview</a>` : ""}</p>` +
        (adPackMode() === "off" ? "" : `<section><h2>Free Pack Page for Ad Clicks</h2><p>${{ staff: "<b>Only Staff See This.</b>", half: "Half of the people who come from an ad see it.", on: "Everyone who comes from an ad sees it.", off: "" }[adPackMode()]} The free pack fills the first screen, and the normal home page is right below it. The ads and their links stay the same. Get My Free Pack opens the sample spin here; a new visitor signs in first.</p>${adClicks}<div class="row"><a class="main" href="${PATH}?show=ad">See the Free Pack Page</a></div></section>`) +
        (firstVisitMode() === "off" ? "" : `<section><h2>The Free Pack’s First Visit</h2><p>${firstVisitMode() === "on" ? "On for everyone." : "<b>Only Staff See This.</b>"} The email and text step on one screen, a spin, then results with a bigger card and the tour button. This spin is a sample: it ends on a Demo Opening and saves nothing. For the first screen and sign-in, open cardbit.com in a private tab.</p><div class="row"><a class="main" href="${PATH}?show=visit">Free Pack Window, Results and Tour</a></div></section>`) +
        (ratingMode() === "off" ? "" : `<section><h2>Trustpilot Rating</h2><p>${ratingMode() === "on" ? "On for everyone." : "<b>Only Staff See This.</b>"} Our live Trustpilot rating shows with Mail Day Hits above the footer, and in step 1 of the tour. A tap opens our Trustpilot page in a new tab.</p><div class="row"><a class="main" href="${PATH}?show=tour&to=tour">In the Tour</a><a href="/packs">With Mail Day Hits</a></div></section>`) +
        (offerMode("first-hour") === "off" ? "" : `<section><h2>First-Hour Double Cardbits</h2><p>${{ staff: "<b>Only Staff See This.</b>", half: "Half of new accounts get it.", on: "Every new account gets it.", off: "" }[offerMode("first-hour")]} Opening the free pack starts one hour of +100% on a first top-up, up to 5,000 Bonus Cardbits. $10 gives 2,000 Cardbits, and the 500 sign-up Cardbits come on top. It replaces the +20%, the One-Hour +50% and any top-up bonus that day. The countdown shows on the free pack’s results, in the bar at the top, in the tour and in the Buy window. After the hour, a first top-up gets the usual +20%. Your preview’s hour starts when you tap a button here.</p>${firstHour}<div class="row"><a class="main" href="${PATH}?show=firsthour&to=results">After the Free Pack</a><a href="${PATH}?show=firsthour&to=tour">In the Tour</a><a href="${PATH}?show=firsthour&to=buy">Buy Window</a><a href="${PATH}?show=firsthour&to=home">Home Page</a></div></section>`) +
        `<section><h2>New-Collector Tour</h2><p>Five short steps for an account that opened its free Welcome Pack and never bought. Step 2 shows Today’s Top Chases: the biggest hit still in each pack, up to six, with the card’s own Cardbits price and its pack. Finishing adds ${tourReward()} Bonus Cardbits that unlock with the first top-up. It opens by itself on the first page after the free pack, once. Your place is kept only on this device. Tap Not Now on the last step, or tap Top Up and close the Buy window, to see the One-Hour Bonus: +50% on a first top-up for the next hour, added to any Top-Up Bonus running that day.${ten}${photos}</p>${soFar}<div class="row"><a class="main" href="${PATH}?show=tour&to=tour">Watch the Tour</a><a href="${PATH}?show=tour&to=results">After a Free Pack</a></div></section>` +
        `<section><h2>Open Chat, Votes and Demo Openings</h2><p>The same account can chat, react and vote for the Pull of the Week, with 30 seconds between messages. The online list shows everyone signed in, and private profiles stay private. Demo Openings of any pack open from the home page and from the free pack’s page in My Vault, besides the pack pages. Trades, friend messages, codes and reward payouts stay locked. Messages you send are posted for everyone.</p><div class="row"><a class="main" href="${PATH}?show=tour&to=home">Home Page and Chat</a></div></section>` +
        (offerMode("quick-buy") === "off" ? "" : `<section><h2>Short Buy Window for First-Time Buyers</h2><p>${{ staff: "<b>Only Staff See This.</b>", half: "Half of the people who never bought get it.", on: "Everyone who never bought gets it.", off: "" }[offerMode("quick-buy")]} Pay With Card is there right away, Apple Pay, Google Pay and Link join it as soon as they load, and everything fits the first screen. The bonus details and the promo code are one tap away. People who bought before keep the usual window.</p>${quick}<div class="row"><a class="main" href="${PATH}?show=quick&to=buy">Buy Window</a><a href="${PATH}?show=quick&to=tour">From the Tour</a></div></section>`) +
        (offerMode("bank-check") === "off" ? "" : `<section><h2>Fewer Bank Checks for New Buyers</h2><p>${{ staff: "<b>Only Staff Get This.</b>", half: "Half of all accounts get it.", on: "Everyone gets it.", off: "" }[offerMode("bank-check")]} A first purchase, or one in an account’s first week, no longer forces the bank’s extra check when it is under $100. Stripe or the bank can still ask for it. $100 and up always asks. Nothing looks different on the site.</p>${bank}</section>`) +
        `<section><h2>Buy Window: What a First $10 Opens</h2><p>An account that opened its free pack and never bought. The bonus box says that half of new collectors open 10 or more packs on their first $10.</p><div class="row"><a class="main" href="${PATH}?show=loop&to=buy">Buy Window</a></div></section>` +
        (hasOffer("pay-ship", customer) ? `<section><h2>Pay Postage to Ship</h2><p>Shipping stays 600 Cardbits, or free. This adds a second choice: pay the carrier’s own price by card. Pick a card, enter an address and tap Review Shipment to see it. See It With a Live Price also works when your shipment is free, and nothing can be paid or shipped from it. Ship Cards is the normal page: paying there is a real charge and makes a real shipment.</p><div class="row"><a class="main" href="/ship-together?see=postage">See It With a Live Price</a><a href="/ship-together">Ship Cards</a></div></section>` : "") +
        (offerMode("whatnot-step") === "off" ? "" : `<section><h2>Whatnot Invite First, Username After</h2><p>${{ staff: "<b>Only Staff See This.</b>", half: "Half of the people who still need the Whatnot step get it.", on: "Everyone who still needs the Whatnot step gets it.", off: "" }[offerMode("whatnot-step")]} One big Join Whatnot, Get $25 button. The username box opens after the tap. On the Whatnot Welcome Bonus page the claim form waits for the tap too. The previews save nothing.</p><div class="row"><a class="main" href="/?giveaway=open&whatnot=preview">Open the Giveaway</a><a href="/whatnot-bonus?whatnot=preview">Bonus Page</a></div></section>`) +
        `<section><h2>24 Hours: Double Cardbits on Your First Top-Up</h2><p>An account that opened its free pack and never bought. +100%, up to 5,000 Bonus Cardbits, with a $25 button. Replaces the +20% and any top-up bonus night.</p>${doubled}<div class="row"><a class="main" href="${PATH}?show=double&to=home">Home Page</a><a href="${PATH}?show=double&to=buy">Buy Window</a><a href="${PATH}?show=double&to=results">After a Pack</a></div></section>` +
        `<section><h2>Clearer Free Card Message, Mail Day Hits First</h2><p>An account that opened its free Welcome Pack and never bought. The bar and the results lead with how to keep the card, and Mail Day Hits sits above the packs on the home page. No new bonus.</p><div class="row"><a class="main" href="${PATH}?show=card&to=results">After a Free Pack</a><a href="${PATH}?show=card&to=home">Home Page</a><a href="${PATH}?show=cardlast&to=home">Last 2 Days</a></div></section>` +
        `<section><h2>Your First $10 Opens Two Packs</h2><p>A new account that has opened its free Welcome Pack and never bought. Skip the Demo Opening to see the offer under the cards.</p>${row("first", "After a Free Pack")}</section>` +
        `<section><h2>Bigger Size: Your First $10 Opens Three Packs</h2><p>The same offer with 1,300 Bonus Cardbits instead of 300.</p>${row("first3", "After a Free Pack")}</section>` +
        `<section><h2>Round Two: +1,000 Bonus Cardbits</h2><p>An account that spent its first $10 three hours ago and has 60 Cardbits left. Skip the Demo Opening to see the offer under the cards.</p>${row("second", "After the Cardbits Run Out")}</section>` +
        (offerMode("round-two-back") === "off" ? "" : `<section><h2>Round Two for Past One-Time Buyers</h2><p>${backNow} An account that bought Cardbits once, weeks ago, and has 60 left. The same +1,000 on one top-up of $25 or more, for ${ROUND_TWO_BACK_DAYS} days. Accounts that ever set a top-up or spend limit, a cool-off or a self-exclusion don’t get it.</p>${row("back", "After the Cardbits Run Out")}</section>`) +
        `<p>The Buy window in a preview is the real one: paying charges your card.</p></div>`,
      siteChromeHead() + appNavTags() + passTag(),
      { chrome: siteHeader("new-buyer-offers"), footer: siteFooter() + walletScript },
    ),
    200,
  );
}
