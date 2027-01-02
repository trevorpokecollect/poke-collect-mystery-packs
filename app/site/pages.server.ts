/**
 * Cardbit standalone site: standalone (non-storefront) pages, ported from the theme.
 */
import policies from "./partials/policies.html?raw";
import { inviteAddress, inviteMode } from "./engage/review-ask.server";
import { withTaxCopy } from "./payments/sales-tax.server";
import { robotsTags } from "./seo.server";
import { SPARK_RATE_PERCENT } from "../lib/cardbit-sparks";
import { HAT_ICON_URLS, idleIconPath, withHat, withIdle } from "../lib/cardbit-levels";
import { STYLES, SITE_CSS_V, appNavTags, assetUrl, fontHints, communityTags, marketTag, missionsTag, bitbotsTag, rewardIconUrl, rewardIcons, shareMeta, pulseTag, passTag, sealedTag, spinTags, spinV2On } from "./shell.server";
import type { collectorProfile } from "./engage/profiles.server";
import { BADGE_CASE, LIMITED_BADGES } from "./engage/missions.server";
import { bitbotList, bitbotsMain } from "./engage/bitbots-page.server";
import rewardsIn from "./partials/rewards-in.html?raw";
import { withPassIconUrls } from "./play/pass-icons";
import { fastUrl } from "./fast-assets";
import { planClientJson, withPlanCopy } from "./play/plan-brand";
import { passReady as subscriptionsReady } from "./payments/stripe-subscriptions.server";
import rewardsOut from "./partials/rewards-out.html?raw";
import leaderboardIn from "./partials/leaderboard-in.html?raw";
import leaderboardOut from "./partials/leaderboard-out.html?raw";
import { FAVICON_TAGS } from "./core/favicon";
import { levelCapForEmail } from "./rewards/level-cap.server";
import { withPullReactCopy } from "./play/pull-react.server";
import { seasonOn, withSeasonCopy } from "./core/season.server";
import { withPastWinnersCopy } from "./promos/past-winners-copy";
import { mewPublic, withMewCopy } from "./promos/mew-mode";
import { newYearLive } from "./promos/new-year-mode";
import { withWelcomeCopy } from "./promos/welcome-pack.server";

// Official Rules body (Trevor approved showing it, Nov 24 2026). Source: the rules thread's
// official-rules-page.html with the draft banner and counsel review notes removed.
const optional = import.meta.glob("./partials/official-rules.html", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const officialRules = optional["./partials/official-rules.html"] ?? null;

export function page(title: string, description: string, body: string, styles: string[], path: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <meta name="theme-color" content="#0b0f17">
    ${robotsTags(path)}
    <meta name="referrer" content="same-origin">
    <title>${title} · cardbit</title>
    ${shareMeta({ title: `${title} · cardbit`, description })}
    ${FAVICON_TAGS}
    ${styles.includes("cardbit-storefront.css") ? fontHints() : ""}
    ${styles.map((name) => `<link rel="stylesheet" href="${assetUrl(name)}">`).join("\n    ")}
    ${styles.includes("cardbit-storefront.css") ? `<link rel="stylesheet" href="/site/css/cardbit-site.css?v=${SITE_CSS_V}">` : ""}
    <style>body{margin:0;background:#101619;color:#f6faf9}</style>
    ${pulseTag()}
    ${styles.includes("cardbit-storefront.css") && !body.includes("cardbit-site-pass.js") ? passTag() : ""}
    ${styles.includes("cardbit-storefront.css") ? appNavTags() : ""}
    ${styles.includes("cardbit-storefront.css") && !body.includes("cardbit-site-sealed.js") ? sealedTag() : ""}
  </head>
  <body>${body}</body>
</html>`;
}

/** The Trustpilot invitation line shows once those emails are on for customers (engage/review-invite.server.ts). */
export const withInviteCopy = (html: string, env: NodeJS.ProcessEnv = process.env) =>
  inviteMode(env) === "on" && inviteAddress(env) ? html : html.replace(/<!--review-invites-->[\s\S]*?<!--\/review-invites-->/g, "");

export function policiesPage(): string {
  return page(
    "Policies",
    "Cardbit Terms of Service, Refund, Shipping and Privacy policies: Cardbits, packs, vault storage, buybacks and shipping.",
    // One footer on every page (U6): the site footer under the policy page's own support box.
    withWelcomeCopy(withTaxCopy(withPlanCopy(withSeasonCopy(withPullReactCopy(withInviteCopy(policies)), seasonOn()), subscriptionsReady()))) + `<div id="cardbit-store" data-mode="site" class="cb-standalone cb-foot-only">${siteFooter()}</div>`,
    ["cardbit-policy-page.css", ...STYLES],
    "/policies",
  );
}

/** `spinPrizes` is Official Rules C4 drawn from the live Daily Spin prize table (rewards/spin-rules.server.ts). */
/** Official Rules Part G by itself, for the staff preview on /mew (the rules page only shows it once the giveaway opens). */
export const mewRulesHtml = () => /<h2 id="mew">[\s\S]*?(?=<!--mew:end-->)/.exec(officialRules ?? "")?.[0] ?? "";

export function officialRulesPage(spinPrizes = "", giveaway: { effective: string; schedule: string } | null = null): string | null {
  if (!officialRules) return null;
  // Site header and footer around the Policies page's legal type, so the rules read like the approved legal pages.
  const body = `<div id="cardbit-store" data-mode="site" class="cb-standalone">${siteHeader()}
<div class="cbp" id="cbp"><main class="cbp-frame cbp-legal" id="cbp-main" tabindex="-1"><p class="cbp-crumb"><a href="/policies">All Policies</a></p><h1>Official Rules</h1><div class="cbp-legal-body">${withPastWinnersCopy(withMewCopy(officialRules)).replace("<!--spin-prizes-->", spinPrizes).replace("<!--PRIZE_SCHEDULE-->", giveaway?.schedule ?? "").replaceAll("[EFFECTIVE DATE]", giveaway?.effective ?? "the date posted on this page")}</div></main></div>
${siteFooter()}</div>${walletScript}`;
  return page("Official Rules", "Official Rules for Cardbit's Daily Giveaway, Daily Spinner and Weekly Leaderboard.", body, [...STYLES, "cardbit-policy-page.css"], "/official-rules");
}

// Same header and footer the storefront draws (cardbit-storefront.js header()/footer()), for pages served outside it.
const navLink = (to: string, label: string, current: string) =>
  `<a class="cb-navlink" href="/${to}"${current === to ? ' aria-current="page"' : ""}><span class="cb-nav-icon cb-nav-${to}" aria-hidden="true"></span><span>${label}</span></a>`;
const userIcon = '<svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21c1-5 5-7 9-7s8 2 9 7m-5-14a4 4 0 1 1-8 0 4 4 0 0 1 8 0"/></svg>';
// Chase left the header for My Account (Trevor, Dec 3 2026); Pokédex takes its place beside Packs.
// "Card Shop" became "Cards" (Dec 13 2026): appnav.js turns it into a drop-down (My Vault, Trade Market, Chase).
// The Card Shop left the menus on Dec 30 2026 (Trevor): its singles are "Buy From Cardbit" in the Trade Market.
export function siteHeader(current = ""): string {
  return `<a href="#cbp-main" class="cb-skip">Skip to Content</a><header class="cb-header"><div class="cb-wrap cb-head">` +
    `<a class="cb-brand" href="/" aria-label="Cardbit Home"><span class="cb-lockup"><img class="cb-logo-exact" alt="" src="${fastUrl("brand-lockup.webp")}"></span></a>` +
    `<nav aria-label="Shop" class="cb-nav">${navLink("packs", "Packs", current)}${navLink("pokedex", "Pokédex", current)}${navLink("shop", "Cards", current).replace('href="/shop"', 'href="/trade"')}${navLink("help", "How It Works", current)}${navLink("partners", "Partners", current)}${navLink("pass", "Pack Pass", current).replace('class="cb-navlink"', 'class="cb-navlink cb-nav-passlink"')}</nav>` +
    `<nav aria-label="Account" class="cb-account"><a class="cb-wallet-link" href="/cardbits?cb_buy=" aria-label="Buy Cardbits"><span class="cb-buy-label">Buy Cardbits</span><span class="cb-balance"><img alt="" width="19" height="19" style="object-fit:contain" src="${fastUrl("bits-card-emblem.webp")}"><span data-wallet-balance>0</span></span></a>` +
    `<a class="cb-sparks-link" href="/sparks" aria-label="Sparks" hidden><img alt="" width="20" height="20" src="${assetUrl("cardbit-sparks.svg")}"><span data-sparks-balance>0</span></a>` +
    `<a class="cb-binder-link" aria-label="My Account" href="/account">${userIcon}<span>My Account</span></a></nav></div></header>`;
}
const DISCORD_LINK = '<div class="cb-foot-socials"><a class="cb-foot-social" href="https://discord.gg/F9Z6jbgj4Y" target="_blank" rel="noopener" aria-label="Join Our Discord (opens in a new tab)"><svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M20.3 4.4A19.6 19.6 0 0 0 15.4 3l-.6 1.3a18.2 18.2 0 0 0-5.6 0L8.6 3a19.5 19.5 0 0 0-4.9 1.5C.6 9.1-.3 13.6.1 18.1a19.7 19.7 0 0 0 6 3l1.3-2.1a12.8 12.8 0 0 1-2-1l.5-.4a14 14 0 0 0 12.2 0l.5.4a12.8 12.8 0 0 1-2 1l1.3 2.1a19.6 19.6 0 0 0 6-3c.5-5.2-.9-9.7-3.6-13.7ZM8 15.4c-1.2 0-2.2-1.1-2.2-2.4S6.8 10.6 8 10.6s2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z"/></svg><span>Join Our Discord</span></a><a class="cb-foot-social cb-foot-facebook" href="https://www.facebook.com/cardbitshop" target="_blank" rel="noopener" aria-label="Follow Cardbit on Facebook (opens in a new tab)"><svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M24 12a12 12 0 1 0-13.9 11.9v-8.4H7.1V12h3V9.4c0-3 1.8-4.7 4.5-4.7 1.3 0 2.7.2 2.7.2v3h-1.5c-1.5 0-2 .9-2 1.9V12h3.4l-.5 3.5h-2.9v8.4A12 12 0 0 0 24 12Z"/></svg><span>Facebook</span></a><a class="cb-foot-social cb-foot-instagram" href="https://www.instagram.com/cardbitshop" target="_blank" rel="noopener" aria-label="Follow Cardbit on Instagram (opens in a new tab)"><svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".6" fill="currentColor"/></svg><span>Instagram</span></a><a class="cb-foot-social cb-foot-whatnot" href="/whatnot-bonus" aria-label="Whatnot Welcome Bonus: Get 2,000 Bonus Cardbits"><img class="cb-foot-logo" alt="" width="18" height="18" src="'+assetUrl("cardbit-giveaway-whatnot.png")+'"><span>Whatnot</span><b class="cb-foot-badge">+2,000 Cardbits</b></a></div>';
/** One footer everywhere (Trevor, Dec 1 2026, U6): Shop / Rewards / Help & Trust groups. Keep in step with
 *  footer() in cardbit-storefront.js (scripts/site/patches/ui-polish.json). */
export function siteFooter(): string {
  return `<footer class="cb-footer"><div class="cb-wrap"><div class="cb-foot-main"><div><img alt="cardbit" width="135" height="27" loading="lazy" src="${fastUrl("brand-lockup.webp")}"><p>Hosted by Poke-Collect</p></div>` +
    `<nav class="cb-foot-groups" aria-label="Footer"><div class="cb-foot-col"><h2 class="cb-foot-h">Shop</h2><a href="/packs">Browse Packs</a><a href="/chase">Chase</a><a href="/trade">Trade Market</a><a href="/ship-together">Ship Together</a><a href="/pass">Pack Pass</a><a href="/cardbits">Buy Cardbits</a><a href="/gift-cards">Gift Cards</a><a href="/help#hiw-sell-own">Sell Your Cards</a></div><div class="cb-foot-col"><h2 class="cb-foot-h">Rewards</h2><a href="/rewards">Rewards</a><a href="/sparks">Spark Shop</a><a href="/leaderboard">Leaderboard</a><a href="/bitbots">BitBots</a>${newYearLive() ? '<a href="/new-year">New Year Countdown</a>' : '<a href="/holiday">Holiday Event</a>'}${mewPublic() ? '<a href="/mew">Mew Giveaway</a>' : ""}</div><div class="cb-foot-col"><h2 class="cb-foot-h">Help &amp; Trust</h2><a href="/help">How It Works</a><a href="/verified-shuffle">Verified Shuffle</a><a href="/policies">Policies</a><a href="/account/limits">Limits &amp; Breaks</a><a href="/partners">Partners</a><a href="mailto:Support@cardbit.com">Contact Us</a></div></nav></div>` +
    `<div class="cb-foot-end"><span>Cardbit, LLC · Madison, Alabama</span>${DISCORD_LINK}</div></div></footer>`;
}
// Fills the header wallet from the signed-in account (0 when signed out).
// Pages without the Buy window (no cardbit-site-auth.js) send header + Buy buttons to /cardbits?cb_buy=, which opens it (Trevor, Dec 6 2026).
export const walletScript = `<script>document.addEventListener("click",e=>{const t=e.target.closest&&e.target.closest(".cb-wallet-link,[data-cb-buy-cardbits]");if(!t||(window.CardbitSiteAuth&&window.CardbitSiteAuth.buy))return;e.preventDefault();location.assign("/cardbits?cb_buy=")});</script><script>fetch("/api/store/state?lite=1",{credentials:"same-origin",headers:{Accept:"application/json"}}).then(r=>r.ok?r.json():null).then(s=>{const b=s&&s.account?Number(s.account.bits):0;for(const el of document.querySelectorAll("[data-wallet-balance]"))el.textContent=b.toLocaleString("en-US");try{if(s&&s.account)localStorage.setItem("cbMember","1");else if(s)localStorage.removeItem("cbMember")}catch(e){}document.documentElement.classList.toggle("cb-member",!!(s&&s.account));const sp=s&&s.account?s.account.sparks:null,pill=document.querySelector(".cb-sparks-link");if(pill&&sp!=null){const v=Number(sp).toLocaleString("en-US");pill.querySelector("[data-sparks-balance]").textContent=v;pill.setAttribute("aria-label","Sparks, Balance "+v);pill.hidden=false}const a=document.querySelector(".cb-wallet-link");if(a)a.setAttribute("aria-label","Buy Cardbits, Balance "+b.toLocaleString("en-US")+" Cardbits")}).catch(()=>{})</script>` +
  // Level badge beside My Account, the same one the storefront header shows (launch polish, Dec 3 2026).
  `<script>window.CardbitRewardIcons=window.CardbitRewardIcons||${rewardIcons()}</script><script src="${assetUrl("cardbit-rewards-nav.js")}" defer></script>`;
/** Stylesheets + wallet filler for a simple page that borrows the site header and footer (Pack Pass, U9). */
export const siteChromeHead = () =>
  fontHints() +
  ["cardbit-storefront.css", "cardbit-brand-motion.css"].map((n) => `<link rel="stylesheet" href="${assetUrl(n)}">`).join("") +
  `<link rel="stylesheet" href="/site/css/cardbit-site.css?v=${SITE_CSS_V}">`;
/** Swap a theme section's minimal header/footer for the full site header/footer. */
function withChrome(html: string): string {
  return html
    .replace(/<a class="cb-skip"[^>]*>[^<]*<\/a>\s*<header class="cb-header">[\s\S]*?<\/header>/, (m) => m.match(/<a class="cb-skip"[^>]*>[^<]*<\/a>/)![0] + siteHeader().replace(/^<a [^>]*>[^<]*<\/a>/, ""))
    .replace(/<footer class="cb-footer">[\s\S]*?<\/footer>/, siteFooter())
    .replace('<div id="cardbit-store"', '<div id="cardbit-store" data-mode="site"');
}

const escapeHtml = (v: string) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Signed-in variant gets the customer's first and last name for the initials avatar. */
function member(html: string, customer: { name: string | null; email: string } | null) {
  if (!customer) return html;
  const parts = (customer.name || customer.email.split("@")[0]).trim().split(/\s+/);
  const first = parts[0] || "", last = parts.length > 1 ? parts[parts.length - 1] : "";
  return html.replace("%%FIRST%%", escapeHtml(first)).replace("%%LAST%%", escapeHtml(last));
}

const rewardStyles = [...STYLES, "cardbit-rewards.css"];
const script = (name: string) => `<script src="${assetUrl(name)}" defer></script>`;

export function rewardsPage(customer: { name: string | null; email: string } | null): string {
  const body = withChrome(member(withPassIconUrls(customer ? rewardsIn : rewardsOut), customer)) + walletScript + (customer ? `<script>window.cardbitPlan=${planClientJson()}</script>` + passTag() + (spinV2On() ? spinTags() : script("cardbit-spin-fx.js")) + script("cardbit-rewards.js") + missionsTag() : "");
  return page("Rewards", "Cardbit Rewards: levels, XP, daily check-in streaks, free Daily Spins and BitBot icons.", body, rewardStyles, "/rewards");
}

/** BitBots collection page (cardbit.com/bitbots, Dec 12 2026): every BitBot, how to get it, progress and Equip. */
export function bitbotsPage(customer: { name: string | null; email: string } | null): string {
  const cap = levelCapForEmail(customer?.email);
  const bots = bitbotList((file) => assetUrl(file), cap);
  const data = JSON.stringify({ bots, signedIn: Boolean(customer) }).replace(/</g, "\\u003c");
  const body = `<div id="cardbit-store" data-mode="site" class="cb-standalone">${siteHeader()}${bitbotsMain(bots, Boolean(customer), cap)}${siteFooter()}</div>` +
    walletScript + (customer ? `<script>window.cardbitPlan=${planClientJson()}</script>${passTag()}` : "") + `<script>window.cardbitBitbots=${data}</script>${bitbotsTag()}`;
  return page("BitBots", `Collect all ${bots.length} Cardbit BitBots: see how to unlock each one, track your progress and equip your favorite.`, body, STYLES, "/bitbots");
}

/** F3 My Pokédex (cardbit.com/pokedex): drawn by cardbit-site-missions.js from /api/missions. */
export function pokedexPage(): string {
  const body = `<div id="cardbit-store" data-mode="site" class="cb-standalone">${siteHeader("pokedex")}` +
    `<main id="cbp-main" class="cb-wrap cbdx" data-pokedex tabindex="-1"><h1>My Pokédex</h1><p class="cbdx-empty" role="status">Loading Your Pokédex…</p></main>` +
    `${siteFooter()}</div>${walletScript}${missionsTag()}`;
  return page("My Pokédex", "Your Cardbit Pokédex: every Pokémon species you've collected, plus themed collections.", body, STYLES, "/pokedex");
}

/** Trade Market (cardbit.com/trade, Trevor Dec 13 2026): every card collectors put in a public Open To Trades binder,
 *  plus those collectors, with search and filters. Cards for cards only; shows the Sell Back offer as a guide (Dec 13 2026). Drawn by cardbit-site-market.js
 *  from GET /api/binders?market=1. */
export function marketPage(): string {
  const body = `<div id="cardbit-store" data-mode="site" class="cb-standalone">${siteHeader()}` +
    `<main id="cbp-main" class="cb-wrap cbmk" data-market tabindex="-1"><p class="cb-kicker">Collector to Collector</p><h1>Trade Market</h1><p class="cbmk-status" role="status">Loading Cards Up for Trade…</p></main>` +
    `${siteFooter()}</div>${walletScript}<script>window.cardbitPlan=${planClientJson()}</script>${passTag()}${marketTag()}`;
  return page("Trade Market", "Browse every Pokémon card collectors have put up for trade on Cardbit. Search, filter and trade cards for cards.", body, STYLES, "/trade");
}

/** Friends & Trades (cardbit.com/friends, Dec 1 2026): drawn by cardbit-site-friends.js from /api/social and /api/trades. */
export function friendsPage(): string {
  const body = `<div id="cardbit-store" data-mode="site" class="cb-standalone">${siteHeader()}` +
    `<main id="cbp-main" class="cb-wrap cbfr" data-friends tabindex="-1"><p class="cb-kicker">Community</p><h1>Friends &amp; Trades</h1><p class="cbfr-status" role="status">Loading…</p></main>` +
    `${siteFooter()}</div>${walletScript}<script>window.cardbitPlan=${planClientJson()}</script>${passTag()}${communityTags()}`;
  return page("Friends & Trades", "Find collectors, add friends, chat 1:1 and trade cards for cards on Cardbit.", body, STYLES, "/friends");
}

type CollectorView = NonNullable<Awaited<ReturnType<typeof collectorProfile>>>;

/** Showcase binders on a collector profile (Dec 12 2026): 9-pocket pages, swipe on phones, two-page spread on
 *  desktop. Cards on the viewer's Want List wear a ribbon; For Trade binders link to a trade (friends) or Add Friend.
 *  Never values. Paging buttons are wired in cardbit-site-friends.js; without JS the pages still scroll. */
function bindersHtml(p: CollectorView, openId?: string | null): string {
  const e = escapeHtml;
  const bd = p.binders;
  if (!bd) return "";
  if (!bd.binders.length) return p.own ? `<section class="cbbd-sec" id="binders"><div class="bcase-head"><h2>Binders</h2></div><p class="cbcp-muted">Show off your best cards or open a binder to trades.</p><p><a class="cb-secondary" href="/friends?tab=binders">Make a Binder</a></p></section>` : "";
  const name = e(p.name);
  const wantedIds = bd.binders.filter((b) => b.forTrade).flatMap((b) => b.cards.filter((c) => c.wanted && c.id).map((c) => c.id as string));
  const banner = !p.own && bd.forTradeWanted
    ? `<div class="cbbd-match"><p><b>${bd.forTradeWanted} Card${bd.forTradeWanted === 1 ? "" : "s"} From Your Want List</b> ${bd.forTradeWanted === 1 ? "is" : "are"} in ${name}'s Open To Trades binders.</p>` +
      ((p.friend === "friends" && p.friendId) || p.openTrade
        ? `<a class="cb-primary" href="/friends?tab=trades&amp;with=${encodeURIComponent(p.friend === "friends" && p.friendId ? p.friendId : "p:" + p.slug)}${wantedIds.length ? "&amp;get=" + encodeURIComponent(wantedIds.slice(0, 10).join(",")) : ""}">Offer a Trade</a>`
        : p.friend === "none" || p.friend === "signed_out" || p.friend === "no_username" ? `<span class="cbcp-muted">Trades are between friends. Add ${name} as a friend to offer one.</span>` : p.friend === "outgoing" ? `<span class="cbcp-muted">Friend request sent. You can trade once ${name} accepts.</span>` : "") +
      `</div>`
    : "";
  const pocket = (c: (typeof bd.binders)[number]["cards"][number] | undefined) =>
    c
      ? `<li class="cbbd-pocket${c.wanted ? " is-wanted" : ""}" title="${e(c.name)}" style="--t:#2a3b40">${c.image ? `<img src="${e(c.image)}" alt="${e(c.name)}" loading="lazy" decoding="async">` : `<span class="cbfr-noimg" aria-hidden="true"></span>`}` +
        `<span class="cbbd-cap"><b>${e(c.name)}</b><small>${e(c.set)}${c.number ? " · #" + e(c.number) : ""}${c.condition ? " · " + e(c.condition) : ""}</small></span>${c.wanted ? `<span class="cbbd-want">Your Want List</span>` : ""}</li>`
      : `<li class="cbbd-pocket is-empty" aria-hidden="true"></li>`;
  const book = (b: (typeof bd.binders)[number], i: number) => {
    const pages: string[] = [];
    const per = 9;
    const n = Math.max(1, Math.ceil(b.cards.length / per));
    for (let k = 0; k < n; k++) {
      const cards = b.cards.slice(k * per, k * per + per);
      pages.push(`<ol class="cbbd-page" aria-label="Page ${k + 1} of ${n}">${Array.from({ length: per }, (_, j) => pocket(cards[j])).join("")}</ol>`);
    }
    const isOpen = bd.binders.some((x) => x.id === openId) ? b.id === openId : i === 0;
    // Share Binder (Dec 12 2026): link to this binder + a picture of its first page. Never values.
    const shareData = { url: `/collector/${p.slug}?binder=${b.id}`, title: b.title, owner: p.name, forTrade: b.forTrade, theme: b.theme, private: p.own && !b.public, friendsOnly: p.own && !p.public,
      cards: b.cards.slice(0, 9).map((c) => ({ name: c.name, image: c.image, tier: c.tier })), count: b.cards.length };
    const share = b.cards.length ? `<p class="cbbd-share"><button type="button" class="cb-ghost" data-bshare="${e(JSON.stringify(shareData))}">Share Binder</button></p>` : "";
    return `<div class="cbbd" id="binder-${e(b.id)}" data-theme="${e(b.theme)}"${isOpen ? "" : " hidden"}><div class="cbbd-bhead"><b>${e(b.title)}</b><small>${b.forTrade ? `<i class="cbbd-tag is-trade">Open To Trades</i>` : `<i class="cbbd-tag">Showcase</i>`}${b.cards.length} Card${b.cards.length === 1 ? "" : "s"}${p.own && !b.public ? " · Only You" : ""}</small></div>` +
      `<div class="cbbd-book" data-binder-book><div class="cbbd-pages" tabindex="0" role="group" aria-label="${e(b.title)} pages">${pages.join("")}</div>` +
      (n > 1 ? `<div class="cbbd-nav"><button type="button" class="cb-ghost" data-bpage="-1" aria-label="Previous Page">‹</button><span data-bpage-n aria-live="polite">Page 1 of ${n}</span><button type="button" class="cb-ghost" data-bpage="1" aria-label="Next Page">›</button></div>` : "") + share + `</div></div>`;
  };
  // Binder shelf (Dec 12 2026): covers on top, one binder open below. Covers are links (?binder=) so they work without JS.
  const sel = bd.binders.some((x) => x.id === openId) ? openId : bd.binders[0]?.id;
  const mini = (b: (typeof bd.binders)[number]) => `<span class="cbbd-mini" aria-hidden="true">${Array.from({ length: 9 }, (_, j) => { const c = b.cards[j]; return c?.image ? `<img src="${e(c.image)}" alt="" loading="lazy" decoding="async">` : "<i></i>"; }).join("")}</span>`;
  const shelf = bd.binders.length > 1
    ? `<ul class="cbbd-shelf is-profile">${bd.binders.map((b) => `<li data-theme="${e(b.theme)}"><a class="cbbd-cv" href="?binder=${e(b.id)}#binders" data-bshow="${e(b.id)}"${b.id === sel ? ' aria-current="true"' : ""}>${mini(b)}<span class="cbbd-cv-t"><b>${e(b.title)}</b><small>${b.forTrade ? `<i class="cbbd-tag is-trade">Trades</i>` : `<i class="cbbd-tag">Showcase</i>`}${b.cards.length}</small></span></a></li>`).join("")}</ul>`
    : "";
  return `<section class="cbbd-sec" id="binders"><div class="bcase-head"><h2>Binders</h2><p class="cbcp-muted"><b>${bd.binders.length}</b> Binder${bd.binders.length === 1 ? "" : "s"}${p.own ? ` · <a href="/friends?tab=binders">Edit</a>` : ""}</p></div>${banner}${shelf}${bd.binders.map(book).join("")}</section>`;
}
const TIER_COLOR: Record<string, string> = { Mythic: "#FF2BD6", Legendary: "#FFB65C", Epic: "#c77dff", Rare: "#4f8bff", Uncommon: "#3ad29f", Common: "#9aa7b3" };
/** F4 public collector profile (cardbit.com/collector/<slug>). Anonymous name only; never values or account details. */
export function collectorPage(p: CollectorView | null, opts: { binder?: string | null } = {}): string {
  const e = escapeHtml;
  let main: string;
  if (!p) {
    main = `<h1>Collector Not Found</h1><p class="cbcp-muted">This profile is private or doesn't exist.</p><p><a class="cb-secondary" href="/packs">Browse Packs</a></p>`;
  } else {
    const icon = (p.hat && HAT_ICON_URLS[withHat(withIdle(p.iconId, p.iconIdle), true) ?? ""]) || (idleIconPath(p.iconId, p.iconIdle) ?? rewardIconUrl(p.iconId)); // Santa Hat on the BitBot (Dec 2026), else the animated BitBot (Dec 4 2026), else still
    const initials = /^Collector\s/.test(p.name) ? p.name.replace(/^Collector\s*/, "").slice(0, 2) : p.name.slice(0, 2).toUpperCase();
    const since = new Date(p.since).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "America/Chicago" });
    // Own-profile bar (Trevor, Dec 12 2026: condense profiles on phones): one slim row instead of a big box.
    const own = p.own
      ? `<div class="cbcp-own"><p><span class="cbcp-vis${p.public ? " is-public" : ""}">${p.public ? "Public Profile" : "Private Profile"}</span> <small>${p.public ? "No name, email, balance or values shown." : "Only you and friends can see it."}${p.hasUsername ? "" : " Pick a username on the Friends page."}</small></p>` +
        `<button type="button" class="cb-ghost" data-profile-public="${p.public ? "0" : "1"}">${p.public ? "Make Private" : "Make Public"}</button><a class="cb-ghost" href="/friends?tab=settings">Privacy</a><p role="status" class="cbcp-muted" data-profile-status></p></div>`
      : "";
    // Community row (Dec 1 2026): Add Friend / Accept / Message / Trade, by friendship state. Handles are the profile slug or friendship id.
    const social =
      p.friend === "friends" && p.friendId
        ? `<button type="button" class="cb-primary" data-dm="${e(p.friendId)}">Message</button><a class="cb-secondary" href="/friends?tab=trades&amp;with=${encodeURIComponent(p.friendId)}">Trade</a>`
        : p.friend === "incoming" && p.friendId
          ? `<button type="button" class="cb-primary" data-accept="${e(p.friendId)}">Accept Friend Request</button>`
          : p.friend === "outgoing"
            ? `<button type="button" class="cb-secondary" disabled>Request Sent</button>`
            : p.friend === "none" && p.takesRequests && p.hasUsername
              ? `<button type="button" class="cb-primary" data-add="${e(p.slug)}">Add Friend</button>` + (p.openTrade && p.binders?.binders.some((b) => b.forTrade) ? `<a class="cb-secondary" href="/friends?tab=trades&amp;with=${encodeURIComponent("p:" + p.slug)}">Trade</a>` : "")
              : p.friend === "no_username"
                ? `<a class="cb-secondary" href="/friends">Pick a Username to Add Friends</a>`
                : p.friend === "signed_out"
                  ? `<a class="cb-secondary" href="/sign-in?return_to=${encodeURIComponent("/collector/" + p.slug)}">Sign In to Add Friend</a>`
                  : "";
    const block = p.friend !== "self" && p.friend !== "signed_out" ? `<button type="button" class="cb-ghost" data-block="${e(p.slug)}">Block</button>` : "";
    const socialRow = social || block ? `<div class="cbcp-social" data-profile-social>${social}${block}<p data-social-status role="status"></p></div>` : "";
    // Badge Case (Trevor, Dec 1 2026): every badge has its own collectible art; earned ones shine, the rest wait as locked silhouettes.
    const earned = new Map(p.badges.map((b) => [b.id, b]));
    const caseGroups = [["Themed Collections", ["Collections"]], ["Pokédex Milestones", ["Pokédex"]], ["Pokédex Regions", ["Regions"]], ["Packs and Pulls", ["Packs", "Pulls"]], ["Daily and Levels", ["Daily", "Levels"]], ["Vault and Shop", ["Vault", "Shop"]], ["Community", ["Community", "Follow"]]] as const;
    const slot = (b: (typeof BADGE_CASE)[number]) => {
      const got = earned.get(b.id);
      const when = got ? new Date(got.at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Chicago" }) : "";
      return `<li class="bcase-slot${got ? " is-earned" : " is-locked"}"><span class="bcase-art">${b.art ? `<img src="${e(b.art)}" alt="" width="120" height="120" loading="lazy" decoding="async">` : ""}${got ? "" : `<span class="bcase-lock" aria-hidden="true"></span>`}</span>` +
        `<span class="bcase-name">${e(b.badge)}</span><span class="bcase-sub">${got ? "Earned " + e(when) : "Locked"}</span></li>`;
    };
    const limited = LIMITED_BADGES.filter((b) => earned.has(b.id));
    const earnedList = [...limited, ...BADGE_CASE.filter((b) => earned.has(b.id))];
    const badges = (earnedList.length ? `<ul class="bcase-grid cbcp-earned">${earnedList.map(slot).join("")}</ul>` : `<p class="cbcp-muted">No badges yet.</p>`) +
      `<details class="cbcp-more"><summary>See All ${BADGE_CASE.length} Badges</summary><div class="bcase" role="group" aria-label="Badge Case">` +
      (limited.length ? `<div class="bcase-row"><h3>Limited Edition</h3><ul class="bcase-grid">${limited.map(slot).join("")}</ul></div>` : "") +
      caseGroups.map(([label, groups]) => { const list = BADGE_CASE.filter((b) => (groups as readonly string[]).includes(b.group)); return list.length ? `<div class="bcase-row"><h3>${label}</h3><ul class="bcase-grid">${list.map(slot).join("")}</ul></div>` : ""; }).join("") + `</div></details>`;
    const best = p.best.length
      ? `<ul class="cbcp-pulls">${p.best.map((c) => `<li style="--t:${TIER_COLOR[c.tier ?? ""] ?? "#9aa7b3"}">${c.image ? `<img src="${e(c.image)}" alt="" loading="lazy" decoding="async">` : `<span class="cbcp-noimg" aria-hidden="true"></span>`}<span class="cbcp-tier">${e(c.tier ?? "")}</span><strong>${e(c.name)}</strong><span>${e(c.set)}${c.number ? " · #" + e(c.number) : ""}</span></li>`).join("")}</ul>`
      : `<p class="cbcp-muted">No big pulls yet.</p>`;
    // Jump chips (Dec 12 2026): the profile is long on phones, so one row of section links under the stats.
    const hasBinders = !!p.binders && (p.binders.binders.length > 0 || p.own);
    const jump = `<nav class="cbcp-jump" aria-label="Profile Sections">${hasBinders ? `<a href="#binders">Binders</a>` : ""}<a href="#pulls">Best Pulls</a>${p.vault ? `<a href="#vault">Vault</a>` : ""}<a href="#dex">Pokédex</a><a href="#badges">Badges</a></nav>`;
    main = own +
      `<section class="cbcp-hero"><div class="cbcp-av" data-tier="${e(p.ring ?? p.tier ?? "")}"${p.noScarf ? " data-noscarf=\"1\"" : ""} style="--c:${e(p.color ?? "#4057F5")}">${icon ? `<img src="${e(icon)}" alt="">` : `<span>${e(initials)}</span>`}</div>` +
      `<div><p class="cbcp-kicker">${e(p.rank)}</p><h1>${e(p.name)}</h1><p class="cbcp-muted">Level ${p.level}${p.stars ? ` ★${p.stars}` : ""} · Collecting Since ${e(since)}${p.online ? ` · <span class="cbcp-online"><i class="cbfr-dot"></i>Online</span>` : ""}</p>${socialRow}</div></section>` +
      `<dl class="cbcp-stats"><div><dt>Packs Opened</dt><dd>${p.packs.toLocaleString("en-US")}</dd></div><div><dt>Pokédex</dt><dd>${p.dex.count.toLocaleString("en-US")}<small> / ${p.dex.size.toLocaleString("en-US")}</small></dd></div><div><dt>Badges</dt><dd>${p.badges.length}</dd></div><div><dt>Best Streak</dt><dd>${p.bestStreak} Days</dd></div></dl>` +
      jump +
      bindersHtml(p, opts.binder) +
      `<section id="pulls"><h2>Best Pulls</h2>${best}</section>` +
      (p.vault
        ? `<section id="vault"><div class="bcase-head"><h2>Vault</h2><p class="cbcp-muted"><b>${p.vault.count.toLocaleString("en-US")}</b> Card${p.vault.count === 1 ? "" : "s"}${p.vault.count > p.vault.cards.length ? ` · Showing ${p.vault.cards.length}` : ""}</p></div>` +
          (p.vault.cards.length ? `<ul class="cbcp-vault">${p.vault.cards.map((c) => `<li class="cbfr-card" style="--t:#2a3b40">${c.image ? `<img src="${e(c.image)}" alt="" loading="lazy" decoding="async">` : `<span class="cbfr-noimg" aria-hidden="true"></span>`}<span class="cbfr-card-t"><b>${e(c.name)}</b><small>${e(c.set)}${c.number ? " · #" + e(c.number) : ""}</small>${c.condition ? `<em>${e(c.condition)}</em>` : ""}</span></li>`).join("")}</ul>` : `<p class="cbcp-muted">No cards in the vault right now.</p>`) +
          (p.own && !p.vaultPublic ? `<p class="cbcp-muted">Only you can see your vault here. Friends still see your cards when building a trade.</p>` : "") + `</section>`
        : "") +
      `<section id="dex"><div class="bcase-head"><h2>Pokédex</h2><p class="cbcp-muted"><b>${p.dex.count.toLocaleString("en-US")}</b> of ${p.dex.size.toLocaleString("en-US")} Species</p></div>` +
        `<div class="cbcp-bar" role="img" aria-label="${p.dex.count} of ${p.dex.size} species"><i style="width:${Math.min(100, Math.round((p.dex.count / Math.max(1, p.dex.size)) * 1000) / 10)}%"></i></div>` +
        (p.dex.recent.length ? `<h3 class="cbcp-sub">Newest Entries</h3><ul class="cbcp-dexrow">${p.dex.recent.map((d) => `<li><img src="${e(d.image ?? "")}" alt="" loading="lazy" decoding="async">#${d.dex} ${e(d.name)}</li>`).join("")}</ul>` : "") +
        (p.dex.progress.length ? (() => {
          // Collections (Dec 12 2026, condensed): started ones first, 6 shown, the rest behind See All.
          const coll = (x: (typeof p.dex.progress)[number]) => `<li class="${x.have >= x.total ? "is-done" : ""}"><b>${e(x.title)}</b><small>${x.have} of ${x.total}${x.have >= x.total ? " · Complete" : ""}</small><div class="cbcp-bar"><i style="width:${Math.round((x.have / Math.max(1, x.total)) * 100)}%"></i></div></li>`;
          const list = [...p.dex.progress].sort((a, b) => b.have / Math.max(1, b.total) - a.have / Math.max(1, a.total));
          return `<h3 class="cbcp-sub">Collections</h3><ul class="cbcp-colls">${list.slice(0, 6).map(coll).join("")}</ul>` +
            (list.length > 6 ? `<details class="cbcp-more"><summary>See All ${list.length} Collections</summary><ul class="cbcp-colls">${list.slice(6).map(coll).join("")}</ul></details>` : "");
        })() : "") +
      `</section>` +
      `<section id="badges"><div class="bcase-head"><h2>Badge Case</h2><p class="cbcp-muted"><b>${p.badges.filter((b) => !LIMITED_BADGES.some((l) => l.id === b.id)).length}</b> of ${BADGE_CASE.length} Collected${limited.length ? ` · ${limited.length} Limited` : ""}</p></div>${badges}</section>`;
  }
  const body = `<div id="cardbit-store" data-mode="site" class="cb-standalone">${siteHeader()}<main id="cbp-main" class="cb-wrap cbcp" tabindex="-1">${main}</main>${siteFooter()}</div>${walletScript}` +
    passTag() + communityTags() + `<script>(function(){var a=document.querySelector('.cbcp-av[data-tier]');var t=a&&a.dataset.tier;function f(){if(a&&window.CardbitPass&&window.CardbitPass.frame)window.CardbitPass.frame(a,t||null,{noScarf:a.dataset.noscarf==='1'})}if(document.readyState==='complete')f();else addEventListener('load',f);` +
    `var b=document.querySelector('[data-profile-public]');if(b)b.addEventListener('click',function(){b.disabled=true;fetch('/api/profile',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({public:b.dataset.profilePublic==='1'})}).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error||'');location.reload()})}).catch(function(e){b.disabled=false;document.querySelector('[data-profile-status]').textContent=e.message||'Something Went Wrong. Try Again.'})})})()</script>`;
  // A shared binder link (?binder=<id>) names the binder in the link preview and opens it.
  const shared = p && opts.binder ? p.binders?.binders.find((b) => b.id === opts.binder && b.public && b.cards.length) : null;
  if (p && shared) return page(`${shared.title.replace(/[<>&"]/g, "")} · ${p.name.replace(/[<>&"]/g, "")}'s Binder`, `${shared.cards.length} card${shared.cards.length === 1 ? "" : "s"} in ${p.name}'s ${shared.forTrade ? "Open To Trades" : "showcase"} binder on Cardbit.`, body, [...STYLES, "cardbit-rewards.css"], "");
  return page(p ? p.name : "Collector", "A Cardbit collector's profile: level, badges, best pulls and Pokédex.", body, [...STYLES, "cardbit-rewards.css"], "");
}

export function leaderboardPage(customer: { name: string | null; email: string } | null): string {
  const body = withChrome(member(withPassIconUrls(customer ? leaderboardIn : leaderboardOut), customer)) + walletScript + `<script>window.cardbitPlan=${planClientJson()}</script>` + passTag() + script("cardbit-leaderboard.js");
  return page("Leaderboard", "Cardbit Weekly Leaderboard: the top collectors this week.", body, rewardStyles, "/leaderboard");
}

// ---------- Spark Shop (Trevor, Nov 26 2026): cardbit.com/sparks ----------
type SparkCard = { key: string; title: string; set: string; number: string; finish: string; language: string; condition: string; image: string | null; tier: string | null; sparks: number; left: number };
export type SparkShopView = {
  open: boolean;
  signedIn: boolean;
  balance: number | null;
  cards: SparkCard[];
  confirm?: SparkCard | null;
  requestId?: string;
  /** The shop swaps its cards every N days (spark-refresh.server.ts); null = no schedule. */
  refreshDays?: number | null;
  notice?: { kind: "ok" | "err"; text: string; link?: { href: string; label: string } } | null;
};
const fmtN = (n: number) => n.toLocaleString("en-US");
const SPARK_CSS = `<style>
.sx{max-width:1180px;margin:0 auto;padding:28px 16px 64px}
.sx-hero{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:18px;padding:24px;border:1px solid #23474b;border-radius:20px;background:radial-gradient(600px 220px at 15% 0%,#0f3f42 0%,#121b1e 70%)}
.sx-hero h1{font:800 clamp(1.9rem,4vw,2.6rem)/1.05 'Cardbit Outfit',system-ui,sans-serif;margin:0 0 6px;display:flex;align-items:center;gap:10px}
.sx-hero p{margin:0;color:#b6c4c5;max-width:560px}
.sx-bal{display:flex;align-items:center;gap:10px;padding:12px 18px;border-radius:14px;background:#0c1416;border:1px solid #2b4448}
.sx-bal b{font:800 1.6rem/1 'Cardbit Outfit',system-ui,sans-serif}.sx-bal span{color:#b6c4c5;font-size:.85rem;display:block}
.sx-btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 18px;border-radius:12px;border:0;background:#00e6e1;color:#092022;font:800 1rem 'Cardbit Outfit',system-ui,sans-serif;text-decoration:none;cursor:pointer}
.sx-btn.alt{background:#13262a;color:#f6faf9;border:1px solid #2b4448}.sx-btn[aria-disabled=true]{background:#1b2a2d;color:#8fa0a3;cursor:not-allowed}
.sx-earn{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;margin:16px 0 0;padding:0;list-style:none}
.sx-earn li{padding:12px 14px;border-radius:14px;background:#121b1e;border:1px solid #20383c;color:#d3dbe0;font-size:.92rem}.sx-earn b{display:block;color:#f6faf9;font-family:'Cardbit Outfit',system-ui,sans-serif}
.sx-note{margin:18px 0 0;padding:12px 14px;border-radius:12px;border:1px solid #2f6f6c;background:#0e2a2b}.sx-note.err{border-color:#ff6b6b66;background:#ff6b6b14;color:#ffd0d0}
.sx-confirm{margin:18px 0 0;display:flex;flex-wrap:wrap;gap:16px;align-items:center;padding:18px;border-radius:18px;border:1px solid #00e6e1;background:#0e2224}
.sx-confirm img{width:96px;height:auto;border-radius:4.8%/3.4%}.sx-confirm h2{margin:0 0 4px;font:800 1.25rem 'Cardbit Outfit',system-ui,sans-serif}.sx-confirm p{margin:0;color:#b6c4c5}
.sx-confirm form{display:flex;gap:10px;flex-wrap:wrap;margin-left:auto}
.sx-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin:30px 0 12px}.sx-head h2{margin:0;font:800 1.35rem 'Cardbit Outfit',system-ui,sans-serif}.sx-head span{color:#8fa0a3}
.sx-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(168px,1fr));gap:14px;margin:0;padding:0;list-style:none}
.sx-card{position:relative;display:flex;flex-direction:column;padding:10px;border-radius:16px;background:linear-gradient(180deg,#172328,#131c20 55%);border:1.5px solid #26383d;overflow:hidden}
/* Product cards match cardbit.com everywhere (Nov 30 2026): a tier outlines the whole card in its color; condition tag on the picture. */
.sx-card.has-tier{border:2px solid var(--pc-tier);background:linear-gradient(180deg,color-mix(in srgb,var(--pc-tier) 16%,#152026),#131c20 48%);box-shadow:0 0 0 1px color-mix(in srgb,var(--pc-tier) 22%,transparent)}
.sx-cond{position:absolute;top:18px;right:18px;z-index:2;padding:1px 8px;border-radius:999px;border:1px solid #9df9ff80;background:#0b1215e6;color:#d7f9fc;font:800 .7rem/1.5 'Cardbit Outfit',system-ui,sans-serif;letter-spacing:.04em}
/* Card scans (TCGplayer JPGs) have white outside the card's rounded corners: size the img to the picture itself and round it like a real card. */
.sx-art{aspect-ratio:63/80;border-radius:11px;background:radial-gradient(ellipse at 50% 110%,#24343a,transparent 72%),#0e1619;display:grid;place-items:center;padding:8px 10px}.sx-art img{display:block;width:100%;height:auto;max-height:100%;object-fit:contain;border-radius:4.8%/3.4%}
.sx-art .sx-ph{color:#4d6366;font:800 .9rem 'Cardbit Outfit',system-ui,sans-serif;text-align:center}
.sx-body{display:flex;flex-direction:column;gap:4px;padding:10px 4px 2px;flex:1}
.sx-body h3{margin:0;font:800 .98rem/1.2 'Cardbit Outfit',system-ui,sans-serif}.sx-body small{color:#8fa0a3}
.sx-price{display:flex;align-items:center;gap:6px;font:800 1.05rem 'Cardbit Outfit',system-ui,sans-serif}.sx-left{margin-top:auto;padding-top:4px}
.sx-card .sx-btn{margin-top:8px;width:100%}
/* Dec 1 2026: the storefront's #cardbit-store a{color:inherit} outranked .sx-btn and turned button text white on cyan (1.5:1). Re-assert dark text at ID specificity (about 11:1). */
#cardbit-store .sx-btn{color:#092022}#cardbit-store .sx-btn.alt{color:#f6faf9}#cardbit-store .sx-btn[aria-disabled=true]{color:#8fa0a3}
.sx-btn.sx-cost{gap:6px;white-space:nowrap}.sx-card .sx-btn.sx-cost{padding:0 8px;font-size:.98rem}
/* Spark-colored price buttons (Trevor, Dec 1 2026, picked the dark version): dark fill, apricot Spark border, warm light text (~12:1). */
#cardbit-store .sx-btn.sx-cost{background:linear-gradient(180deg,#2a1d10,#1a130c);border:2px solid #ffb65c;color:#ffe2b8;box-shadow:0 0 0 1px #ffb65c22,0 0 14px -4px #ffb65c80}#cardbit-store a.sx-btn.sx-cost:hover{background:linear-gradient(180deg,#3a2812,#24190e);border-color:#ffc982;color:#fff1dc}#cardbit-store .sx-btn.sx-cost[aria-disabled=true]{background:#1b2023;border-color:#ffb65c4d;color:#a8a29a;box-shadow:none}#cardbit-store .sx-btn.sx-cost[aria-disabled=true] img{filter:grayscale(1);opacity:.6}#cardbit-store .sx-btn.sx-cost.alt{background:#13262a;border:2px solid #ffb65c80;color:#f6faf9;box-shadow:none}
.sx-tier{align-self:flex-start;font-size:.75rem;font-weight:800;letter-spacing:.02em;color:var(--pc-tier,#73e6dc)}
.sx-empty{padding:40px 16px;text-align:center;border:1px dashed #2b4448;border-radius:18px;color:#b6c4c5}
p.sx-fine{margin:28px 0 0;color:#8fa0a3;font-size:.85rem}p.sx-fine a{color:#5fe3ec}
.sx :focus-visible{outline:2px solid #00e6e1;outline-offset:2px}
@media (max-width:560px){.sx-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.sx-hero{padding:18px}.sx-confirm form{margin-left:0;width:100%}.sx-confirm form .sx-btn{flex:1}}
</style>`;

// Same tier colors and condition tags as the storefront's product cards.
const SX_TIER_COLORS: Record<string, string> = { Common: "#f4f7ff", Uncommon: "#62e987", Rare: "#538fff", Epic: "#b47aff", Legendary: "#ff9b3c", Mythic: "#ff2bd6" };
/** Card name without the repeated number ("Mega Golurk ex - 047/103" -> "Mega Golurk ex"), like the storefront cards. */
function sxName(c: { name?: string; title: string; number?: string }) {
  const name = c.name || c.title, num = String(c.number || "").split("/")[0].trim();
  if (!num) return name;
  const safe = num.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return name.replace(new RegExp(`\\s+[-\u2013]\\s+#?${safe}(?:/[A-Za-z0-9-]+)?(?=\\s*(?:\\(|$))`), "").trim() || name;
}
const SX_COND: Record<string, string> = { "near mint": "NM", "lightly played": "LP", "moderately played": "MP", "heavily played": "HP", damaged: "DMG" };

export function sparkShopPage(v: SparkShopView): string {
  const spark = (size: number) => `<img alt="" width="${size}" height="${size}" src="${assetUrl("cardbit-sparks.svg")}">`;
  const card = (c: SparkCard) => {
    const short = v.signedIn && v.balance != null && v.balance < c.sparks;
    // The button carries the price (Trevor, Dec 1 2026): "⚡ 1,375 Sparks". No separate price line on the card.
    const cost = `${spark(20)}${fmtN(c.sparks)} Sparks`;
    const need = short ? fmtN(c.sparks - (v.balance ?? 0)) : "";
    const action = !v.signedIn
      ? `<a class="sx-btn sx-cost alt" href="/sign-in?return_to=${encodeURIComponent("/sparks")}" aria-label="Sign in to redeem ${escapeHtml(c.title)} for ${fmtN(c.sparks)} Sparks">${cost}</a>`
      : short
        ? `<span class="sx-btn sx-cost" aria-disabled="true" aria-label="${fmtN(c.sparks)} Sparks. You need ${need} more Sparks">${cost}</span>`
        : `<a class="sx-btn sx-cost" href="/sparks?card=${c.key}#sx-confirm" aria-label="Redeem ${escapeHtml(c.title)} for ${fmtN(c.sparks)} Sparks">${cost}</a>`;
    const color = c.tier ? SX_TIER_COLORS[c.tier] : undefined;
    const cond = SX_COND[String(c.condition || "").toLowerCase()];
    return `<li class="sx-card${color ? " has-tier" : ""}"${color ? ` style="--pc-tier:${color}"` : ""}>${cond ? `<span class="sx-cond" title="${escapeHtml(c.condition)}">${cond}</span>` : ""}<div class="sx-art">${c.image ? `<img src="${escapeHtml(c.image)}" alt="${escapeHtml(c.title)}" loading="lazy" width="245" height="342">` : `<span class="sx-ph">${escapeHtml(c.title)}</span>`}</div>` +
      `<div class="sx-body"><h3>${escapeHtml(sxName(c))}</h3><small>${escapeHtml([c.set, c.number, c.finish, c.language !== "English" ? c.language : ""].filter(Boolean).join(" · "))}</small>` +
      `${c.tier ? `<span class="sx-tier">${escapeHtml(c.tier)}</span>` : ""}<small class="sx-left">${c.left === 1 ? "1 Left" : fmtN(c.left) + " Left"}${short ? ` · <span class="sx-short">Need ${need} More</span>` : ""}</small>${action}</div></li>`;
  };
  const notice = v.notice
    ? `<p class="sx-note${v.notice.kind === "err" ? " err" : ""}" role="${v.notice.kind === "err" ? "alert" : "status"}">${escapeHtml(v.notice.text)}${v.notice.link ? ` <a href="${escapeHtml(v.notice.link.href)}">${escapeHtml(v.notice.link.label)}</a>` : ""}</p>`
    : "";
  const confirm = v.confirm && v.requestId
    ? `<section class="sx-confirm" id="sx-confirm" aria-labelledby="sx-confirm-h">${v.confirm.image ? `<img src="${escapeHtml(v.confirm.image)}" alt="" width="96" height="134">` : ""}<div><h2 id="sx-confirm-h">Redeem ${escapeHtml(v.confirm.title)}?</h2><p>${fmtN(v.confirm.sparks)} Sparks · ${escapeHtml(v.confirm.condition)}. It goes straight to My Vault.</p></div>` +
      `<form method="post"><input type="hidden" name="card" value="${v.confirm.key}"><input type="hidden" name="sparks" value="${v.confirm.sparks}"><input type="hidden" name="requestId" value="${escapeHtml(v.requestId)}"><button class="sx-btn">Redeem for ${fmtN(v.confirm.sparks)} Sparks</button><a class="sx-btn alt" href="/sparks">Cancel</a></form></section>`
    : "";
  const balance = v.signedIn && v.balance != null
    ? `<div class="sx-bal">${spark(34)}<div><b>${fmtN(v.balance)}</b><span>Your Sparks</span></div></div>`
    : v.signedIn ? "" : `<a class="sx-btn" href="/sign-in?return_to=${encodeURIComponent("/sparks")}">Sign In</a>`;
  const list = !v.open
    ? `<div class="sx-empty"><p><b>The Spark Shop Opens Soon.</b></p><p>Keep earning Sparks. You'll be able to spend them here on cards.</p></div>`
    : v.cards.length
      ? `<ul class="sx-grid">${v.cards.map(card).join("")}</ul>`
      : `<div class="sx-empty"><p><b>The Spark Shop Is Restocking.</b></p><p>New cards are added regularly. Your Sparks stay in your account until you spend them.</p></div>`;
  const body = `<div id="cardbit-store" data-mode="site" class="cb-standalone">${siteHeader()}<main class="sx" id="cbp-main" tabindex="-1">
<section class="sx-hero"><div><h1>${spark(40)}Spark Shop</h1><p>Trade your Sparks for cards. Prices are about <b>500 Sparks for every $1</b> of card value, and each card ships from our vault like any other.${v.refreshDays ? ` The cards here are swapped for new ones <b>every ${v.refreshDays} days</b>.` : ""}</p></div>${balance}</section>
<ul class="sx-earn"><li><b>Low Pulls Earn Sparks</b>When a paid pack's cards are worth less than you paid, you get ${SPARK_RATE_PERCENT}% of the difference.</li><li><b>Daily Spins</b>Free spins on the <a href="/rewards">Rewards</a> page can land on Sparks.</li><li><b>Pack Pass Bonus</b><a href="/pass">Pack Pass</a> members earn extra Sparks on paid packs.</li></ul>
${notice}${confirm}
<div class="sx-head"><h2>Cards Available</h2><span>${v.open ? fmtN(v.cards.reduce((a, c) => a + c.left, 0)) + " Cards" : ""}</span></div>
${list}
<p class="sx-fine">Sparks have no cash value, can't be transferred and are spent only here. Prices follow each card's current Cardbit price, so they can change; you always see the price before you redeem. A redeemed card goes to My Vault, where you can keep it, ship it or sell it back like any other card. <a href="/help#hiw-sparks">How Sparks Work</a> · <a href="/policies">Policies</a></p>
</main>${siteFooter()}</div>${walletScript}`;
  return page("Spark Shop", "Spend Sparks on trading cards in the Cardbit Spark Shop. About 500 Sparks for every $1 of card value.", SPARK_CSS + body, STYLES, "/sparks");
}
