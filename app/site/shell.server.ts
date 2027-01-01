import { ICONS, iconFile } from "../lib/cardbit-levels";
import { bindersOn } from "./engage/social/flags";
import { robotsTags } from "./seo.server";
/**
 * Cardbit standalone site: HTML shell for the storefront pages.
 *
 * The approved Cardbit Dark design is one client app (public/site/assets/cardbit-storefront.js)
 * with path routing. The server sends this shell; the client renders the page for the URL and
 * reads data from /api/store/* (see public/site/js/cardbit-site-store.js).
 *
 * Mirrors the theme's layout/cardbit-dark.liquid. Regenerate assets and partials with
 * scripts/site/port-theme.mjs; do not hand-edit public/site/assets.
 */
import { protectionScript } from "./payments/coinflow.server";
import { taxStates, withTaxCopy } from "./payments/sales-tax.server";
import { topupMaxBits } from "./core/ledger.server";
import manifest from "./assets-manifest.json";
import { fastUrl } from "./fast-assets";
import howItWorks from "./partials/how-it-works.html?raw";
import { siteRates } from "../giveaway/site-rates.server";
import { drawWindow } from "../giveaway/rules";
import giveaway from "./partials/giveaway.html?raw";
import siteStoreSource from "../../public/site/js/cardbit-site-store.js?raw";
import siteCssSource from "../../public/site/css/cardbit-site.css?raw";
import siteCardsCssSource from "../../public/site/css/cardbit-site-cards.css?raw";
import siteAuthSource from "../../public/site/js/cardbit-site-auth.js?raw";
import sitePaySource from "../../public/site/js/cardbit-site-pay.js?raw";
import siteAuthCssSource from "../../public/site/css/cardbit-site-auth.css?raw";
import sitePlaySource from "../../public/site/js/cardbit-site-play.js?raw";
import sitePlayCssSource from "../../public/site/css/cardbit-site-play.css?raw";
import siteChatSource from "../../public/site/js/cardbit-site-chat.js?raw";
import sitePassSource from "../../public/site/js/cardbit-site-pass.js?raw";
import siteEmotesSource from "../../public/site/js/cardbit-site-emotes.js?raw";
import siteLivePullsSource from "../../public/site/js/cardbit-site-live-pulls.js?raw";
import siteLivePullsCssSource from "../../public/site/css/cardbit-site-live-pulls.css?raw";
import { pullReactOn, withPullReactCopy } from "./play/pull-react.server";
import sitePullCardSource from "../../public/site/js/cardbit-site-pull-card.js?raw";
import sitePullCardCssSource from "../../public/site/css/cardbit-site-pull-card.css?raw";
import siteDecodeSource from "../../public/site/js/cardbit-site-decode.js?raw";
import siteCalmSource from "../../public/site/js/cardbit-site-calm.js?raw";
import siteGiftboxSource from "../../public/site/js/cardbit-site-giftbox.js?raw";
// The 3D box bundle is ~550 KB, so its cache key comes from its small source file (three.js is pinned).
import siteBox3dSource from "../../scripts/site/box3d/box3d.src.js?raw";
import siteGiftboxCssSource from "../../public/site/css/cardbit-site-giftbox.css?raw";
import siteStageSource from "../../public/site/js/cardbit-site-stage.js?raw";
import siteSpinSource from "../../public/site/js/cardbit-site-spin.js?raw";
import siteSpinCssSource from "../../public/site/css/cardbit-site-spin.css?raw";
import siteSeasonSource from "../../public/site/js/cardbit-site-season.js?raw";
import sitePartySource from "../../public/site/js/cardbit-site-party.js?raw";
import { seasonClientJson, seasonOn, withSeasonCopy } from "./core/season.server";
import { partyPage } from "./promos/party-mode";
import { welcomePackOn, withWelcomeCopy } from "./promos/welcome-pack.server";
import siteDecodeCssSource from "../../public/site/css/cardbit-site-decode.css?raw";
import siteUprightSource from "../../public/site/js/cardbit-site-upright.js?raw";
import siteSealedSource from "../../public/site/js/cardbit-site-sealed.js?raw";
import siteCard3dSource from "../../public/site/js/cardbit-site-card3d.js?raw";
import siteAlphaVidSource from "../../public/site/js/cardbit-site-alphavid.js?raw";
import siteCard3dCssSource from "../../public/site/css/cardbit-site-card3d.css?raw";
import siteVaultSource from "../../public/site/js/cardbit-site-vault.js?raw";
import siteBinderKitSource from "../../public/site/js/cardbit-site-binder-kit.js?raw";
import siteBinderKitCssSource from "../../public/site/css/cardbit-site-binder-kit.css?raw";
import siteMultiSource from "../../public/site/js/cardbit-site-multi.js?raw";
import siteMultiCssSource from "../../public/site/css/cardbit-site-multi.css?raw";
import { turnstileSiteKey } from "./promos/turnstile.server";
import siteMusicSource from "../../public/site/js/cardbit-site-music.js?raw";
import siteMusicCssSource from "../../public/site/css/cardbit-site-music.css?raw";
import siteChatCssSource from "../../public/site/css/cardbit-site-chat.css?raw";
import sitePulseSource from "../../public/site/js/cardbit-site-pulse.js?raw";
import siteAdsSource from "../../public/site/js/cardbit-site-ads.js?raw";
import siteAppNavSource from "../../public/site/js/cardbit-site-appnav.js?raw";
import siteAppNavCssSource from "../../public/site/css/cardbit-site-appnav.css?raw";
import siteBellSource from "../../public/site/js/cardbit-site-bell.js?raw";
import siteEventsSource from "../../public/site/js/cardbit-site-events.js?raw";
import siteEventsCssSource from "../../public/site/css/cardbit-site-events.css?raw";
import siteExchangeSource from "../../public/site/js/cardbit-site-exchange.js?raw";
import siteMissionsSource from "../../public/site/js/cardbit-site-missions.js?raw";
import siteMissionsCssSource from "../../public/site/css/cardbit-site-missions.css?raw";
import siteBitbotsSource from "../../public/site/js/cardbit-site-bitbots.js?raw";
import siteBitbotsCssSource from "../../public/site/css/cardbit-site-bitbots.css?raw";
import siteBellCssSource from "../../public/site/css/cardbit-site-bell.css?raw";
import siteFriendsSource from "../../public/site/js/cardbit-site-friends.js?raw";
import siteMarketSource from "../../public/site/js/cardbit-site-market.js?raw";
import siteCatalogSource from "../../public/site/js/cardbit-site-catalog.js?raw";
import siteCatalogCssSource from "../../public/site/css/cardbit-site-catalog.css?raw";
import siteMarketCssSource from "../../public/site/css/cardbit-site-market.css?raw";
import siteFriendsCssSource from "../../public/site/css/cardbit-site-friends.css?raw";
import siteReviewSource from "../../public/site/js/cardbit-site-review.js?raw";
import siteReviewCssSource from "../../public/site/css/cardbit-site-review.css?raw";
import siteUnlocksSource from "../../public/site/js/cardbit-site-unlocks.js?raw";
import siteMythicAlertSource from "../../public/site/js/cardbit-site-mythic-alert.js?raw";
import siteMythicAlertCssSource from "../../public/site/css/cardbit-site-mythic-alert.css?raw";
import siteDropSource from "../../public/site/js/cardbit-site-drop.js?raw";
import siteDropCssSource from "../../public/site/css/cardbit-site-drop.css?raw";
import siteSidesCssSource from "../../public/site/css/cardbit-site-sides.css?raw";
import siteUnlocksCssSource from "../../public/site/css/cardbit-site-unlocks.css?raw";
import siteUnlockedSource from "../../public/site/js/cardbit-site-unlocked.js?raw";
import siteUnlockedCssSource from "../../public/site/css/cardbit-site-unlocked.css?raw";
import sitePostageSource from "../../public/site/js/cardbit-site-postage.js?raw";
import sitePostageCssSource from "../../public/site/css/cardbit-site-postage.css?raw";
import siteTourSource from "../../public/site/js/cardbit-site-tour.js?raw";
import siteTourCssSource from "../../public/site/css/cardbit-site-tour.css?raw";
import siteReplaySource from "../../public/site/js/cardbit-site-replay.js?raw";
import siteReplayCssSource from "../../public/site/css/cardbit-site-replay.css?raw";
const chatOn = () => process.env.SITE_CHAT === "on"; // same flag as app/site/play/chat.server.ts
import { createHash } from "node:crypto";
import { signInProviders } from "./core/oauth.server";
import { PASS_ICON_URLS, passClientJson } from "./play/pass-icons";
import { planClientJson, withPlanCopy } from "./play/plan-brand";
import { passReady as subscriptionsReady } from "./payments/stripe-subscriptions.server";
import { helpTags } from "./help/tag.server";
import { LOADER_HEAD, loaderMarkup } from "./loader.server";
import { FAVICON_TAGS } from "./core/favicon";
import { homePromosAttr } from "./promos/strip";
import { firstVisitTag } from "./promos/first-visit";
import { appChoiceTag, appChromeTag } from "./promos/app-chrome";
import { staffPreviewTag } from "./promos/staff-preview";

const files = manifest as Record<string, string>;
// Cache-busting versions for the site's own files (not part of the theme port).
const version = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 10);
const SITE_STORE_V = version(siteStoreSource);
export const SITE_CSS_V = version(siteCssSource);
/** Product cards + card page (public/site/css/cardbit-site-cards.css); also on the Spark Shop page. */
export const SITE_CARDS_CSS_V = version(siteCardsCssSource);
const SITE_AUTH_V = version(siteAuthSource);
/** Stripe Elements checkout (Buy Cardbits window + Pack Pass page). */
export const SITE_PAY_V = version(sitePaySource);
const SITE_AUTH_CSS_V = version(siteAuthCssSource);
const SITE_PLAY_V = version(sitePlaySource);
const SITE_PLAY_CSS_V = version(sitePlayCssSource);
const SITE_CHAT_V = version(siteChatSource);
const SITE_PASS_V = version(sitePassSource);
const SITE_EMOTES_V = version(siteEmotesSource);
/** Pack Pass frames (public/site/js/cardbit-site-pass.js) and emote reactions (cardbit-site-emotes.js, Dec 1 2026).
 *  Loads before the scripts that draw avatars, chat and the pack results. */
export const passTag = () =>
  seasonTag() +
  partyTag() +
  `<script>window.cardbitPass=${passClientJson(seasonOn())}</script><script src="/site/js/cardbit-site-pass.js?v=${SITE_PASS_V}" defer></script>` +
  `<script src="/site/js/cardbit-site-emotes.js?v=${SITE_EMOTES_V}" defer></script>`;
/** Seasonal theme (Dec 5 2026): window.cardbitSeason + home banner snowfall, only while the theme is on (season.server.ts). */
const SITE_SEASON_V = version(siteSeasonSource);
export const seasonTag = () =>
  seasonOn() ? `<script>window.cardbitSeason=${seasonClientJson()}</script><script src="/site/js/cardbit-site-season.js?v=${SITE_SEASON_V}" defer></script>` : "";
/** New Year's Eve Party Poppers (Dec 31 2026): only around the event (SITE_NYE, promos/party-poppers.server.ts). */
const SITE_PARTY_V = version(sitePartySource);
export const partyTag = () => {
  const p = partyPage();
  return p ? `<script>window.cardbitParty=${JSON.stringify(p)}</script><script src="/site/js/cardbit-site-party.js?v=${SITE_PARTY_V}" defer></script>` : "";
};
const SITE_LIVE_PULLS_V = version(siteLivePullsSource);
const SITE_LIVE_PULLS_CSS_V = version(siteLivePullsCssSource);
const SITE_PULL_CARD_V = version(sitePullCardSource);
const SITE_PULL_CARD_CSS_V = version(sitePullCardCssSource);
// Pulled Card sheet + "Ask to Trade" (Dec 13 2026). Kill switch: SITE_PULL_CARD=off (feed taps go to the pack again).
const pullCardOn = () => process.env.SITE_PULL_CARD !== "off";
const SITE_DECODE_V = version(siteDecodeSource);
const SITE_CALM_V = version(siteCalmSource);
// Holiday Mystery Box gift-box intro (Dec 6 2026): wraps the opening player for packs with style "box" only.
const SITE_GIFTBOX_V = version(siteGiftboxSource);
const SITE_BOX3D_V = version(siteBox3dSource);
const SITE_GIFTBOX_CSS_V = version(siteGiftboxCssSource);
const SITE_STAGE_V = version(siteStageSource);
const SITE_DECODE_CSS_V = version(siteDecodeCssSource);
/** Daily Spin v2 (Trevor, Dec 7 2026): new reel, the opening's nebula + floor themed per spin, designed sound kit.
 * SITE_SPIN_V2=off loads the previous spin scene (cardbit-spin-fx.js) instead. Bump SPIN_AUDIO_V with public/site/audio/spin/. */
const SITE_SPIN_V = version(siteStageSource + siteSpinSource + siteSpinCssSource);
export const spinV2On = (env: NodeJS.ProcessEnv = process.env) => env.SITE_SPIN_V2 !== "off";
export const spinTags = () =>
  `<link rel="stylesheet" href="/site/css/cardbit-site-spin.css?v=${SITE_SPIN_V}">` +
  `<script src="/site/js/cardbit-site-stage.js?v=${SITE_STAGE_V}" defer></script><script src="/site/js/cardbit-site-spin.js?v=${SITE_SPIN_V}" defer></script>`;
// Pack opening music: twelve original 8-bit loops; the decode script picks one at random per opening.
// Bump OPENING_MUSIC_V whenever a file in public/site/audio/opening/ changes (source: scripts/audio/cardbit-opening-songs.py).
const OPENING_MUSIC_V = "s3";
const OPENING_MUSIC = ["pixel-rush", "neon-vault", "lucky-shuffle", "holo-hunt", "gold-rush-gallop", "boss-bit-showdown",
  "mint-condition", "chase-card-sprint", "shiny-signal", "booster-bounce", "sakura-rush", "legendary-lap"]
  .map((name) => `/site/audio/opening/${name}.mp3?v=${OPENING_MUSIC_V}`).join(" ");
/** Sideways (landscape) card scans shown upright everywhere (Trevor, Nov 25 2026). */
const SITE_UPRIGHT_V = version(siteUprightSource);
/** Sealed booster pack pictures framed the same way everywhere (Trevor, Dec 8 2026). */
const SITE_SEALED_V = version(siteSealedSource);
/** Sealed pictures framed/cut out (packs trimmed, booster boxes cut out of white) for standalone pages too: collector
 *  profiles, binders, Pull of the Week... (Trevor, Dec 16 2026: "make sure booster boxes show up cropped everywhere"). */
export const sealedTag = () => `<script src="/site/js/cardbit-site-sealed.js?v=${SITE_SEALED_V}" defer></script>`;
// Card pictures in 3D (Dec 3 2026): bigger pictures, idle tilt, pointer/touch 3D, holo sheen on holofoil only.
const SITE_CARD3D_V = version(siteCard3dSource + siteCard3dCssSource);
// Transparent slab turntables in every browser: stacked-alpha MP4 drawn through WebGL (Dec 8 2026).
const SITE_ALPHAVID_V = version(siteAlphaVidSource);
const SITE_VAULT_V = version(siteVaultSource);
// Add to Binder sheet + Share Binder (Dec 12 2026): My Vault, pack results, profiles and the Friends page.
const SITE_BINDER_KIT_V = version(siteBinderKitSource + siteBinderKitCssSource);
export const binderKitTags = () =>
  bindersOn() ? `<link rel="stylesheet" href="/site/css/cardbit-site-binder-kit.css?v=${SITE_BINDER_KIT_V}"><script src="/site/js/cardbit-site-binder-kit.js?v=${SITE_BINDER_KIT_V}" defer></script>` + allCardsTags() : "";
// Search All Cards on Chase (Dec 13 2026). SITE_ALL_CARDS=off hides it (the Chase box stays empty).
const SITE_CATALOG_V = version(siteCatalogSource + siteCatalogCssSource);
const allCardsTags = () =>
  process.env.SITE_ALL_CARDS === "off" ? "" : `<link rel="stylesheet" href="/site/css/cardbit-site-catalog.css?v=${SITE_CATALOG_V}"><script src="/site/js/cardbit-site-catalog.js?v=${SITE_CATALOG_V}" defer></script>`;
// Multi-pack buying + back-to-back openings (Nov 30 2026).
const SITE_MULTI_V = version(siteMultiSource);
const SITE_MULTI_CSS_V = version(siteMultiCssSource);
const SITE_MUSIC_V = version(siteMusicSource);
const SITE_MUSIC_CSS_V = version(siteMusicCssSource);
/** Game music while browsing (Trevor, Dec 4 2026): SITE_GAME_MUSIC=off hides the home panel and player. */
const gameMusicOn = () => process.env.SITE_GAME_MUSIC !== "off";
/** Signal Decode opening (Trevor approved Nov 25 2026). SITE_DECODE=off falls back to the previous player. */
const decodeOn = () => process.env.SITE_DECODE !== "off";
/** GPU nebula background + shader reveal effects for the opening stage; SITE_STAGE_FX=off falls back to the 2D stage. */
const stageFxOn = () => decodeOn() && process.env.SITE_STAGE_FX !== "off";
const SITE_CHAT_CSS_V = version(siteChatCssSource);
const SITE_PULSE_V = version(sitePulseSource);
const SITE_ADS_V = version(siteAdsSource);
const SITE_APPNAV_V = version(siteAppNavSource + siteAppNavCssSource);
// Header bell inbox + Add to Home Screen (F12); rides along with the app nav on every page with the site header.
const SITE_BELL_V = version(siteBellSource + siteBellCssSource);
const SITE_EVENTS_V = version(siteEventsSource + siteEventsCssSource); // F11 event banner + Limited badges
const SITE_EXCHANGE_V = version(siteExchangeSource); // F8 One-step Exchange on Card Shop singles
// Trustpilot review prompt + footer link (Dec 2 2026); rides along with the app nav.
const SITE_REVIEW_V = version(siteReviewSource + siteReviewCssSource);
const SITE_UNLOCKS_V = version(siteUnlocksSource + siteUnlocksCssSource); // reward unlock toasts (Dec 4 2026)
const SITE_MYTHIC_ALERT_V = version(siteMythicAlertSource + siteMythicAlertCssSource); // site-wide Mythic pull announcement (Dec 11 2026)
const SITE_DROP_V = version(siteDropSource + siteDropCssSource); // Grail Escape nightly event (Dec 11 2026)
const SITE_SIDES_V = version(siteSidesCssSource); // Room for a side camera: folding iPhone, phones turned sideways (Dec 24 2026)
const SITE_UNLOCKED_V = version(siteUnlockedSource + siteUnlockedCssSource); // Everything Unlocked window after the first top-up (Dec 6 2026)
// New-collector tour (Dec 23 2026): never in the page itself. cardbit-site-unlocked.js loads it when the tour opens.
const SITE_TOUR_V = version(siteTourSource + siteTourCssSource);
const SITE_POSTAGE_V = version(sitePostageSource + sitePostageCssSource); // loaded by cardbit-collector-tools.js for accounts with account.payShip
const SITE_MISSIONS_V = version(siteMissionsSource + siteMissionsCssSource);
const SITE_BITBOTS_V = version(siteBitbotsSource + siteBitbotsCssSource);
// Rip Replays (Dec 12 2026): replay page controller + the share dialog's Replay Link / Save Video (cardbit-site-replay.js).
const SITE_REPLAY_V = version(siteReplaySource + siteReplayCssSource);
export const replayTag = () =>
  process.env.SITE_REPLAY === "off" ? "" : `<link rel="stylesheet" href="/site/css/cardbit-site-replay.css?v=${SITE_REPLAY_V}"><script src="/site/js/cardbit-site-replay.js?v=${SITE_REPLAY_V}" data-music="${OPENING_MUSIC}" data-lockup="${fastUrl("brand-lockup.webp")}" defer></script>`;
/** The opening player on its own (Signal Decode + GPU stage + card helpers), for pages outside the storefront app:
 *  the Rip Replay page. Same files and order as the storefront shell. */
export const openingPlayerTags = () =>
  [`<link rel="stylesheet" href="${assetUrl("cardbit-opening.css")}">`,
    ...(decodeOn() ? [`<link rel="stylesheet" href="/site/css/cardbit-site-decode.css?v=${SITE_DECODE_CSS_V}">`] : []),
    `<link rel="stylesheet" href="/site/css/cardbit-site-card3d.css?v=${SITE_CARD3D_V}">`,
    `<script src="${assetUrl("cardbit-card-media.js")}" defer></script>`,
    `<script src="${assetUrl("cardbit-latch-opening.js")}" defer></script>`,
    `<script src="${assetUrl("cardbit-opening.js")}" defer></script>`,
    `<script src="/site/js/cardbit-site-upright.js?v=${SITE_UPRIGHT_V}" defer></script>`,
    `<script src="/site/js/cardbit-site-sealed.js?v=${SITE_SEALED_V}" defer></script>`,
    `<script src="/site/js/cardbit-site-card3d.js?v=${SITE_CARD3D_V}" defer></script>`,
    `<script src="/site/js/cardbit-site-alphavid.js?v=${SITE_ALPHAVID_V}" defer></script>`,
    ...(stageFxOn() ? [`<script src="/site/js/cardbit-site-stage.js?v=${SITE_STAGE_V}" defer></script>`] : []),
    ...(decodeOn() ? [`<script src="/site/js/cardbit-site-decode.js?v=${SITE_DECODE_V}" data-bits="${assetUrl("cardbit-bits-card-emblem.png")}" data-music="${OPENING_MUSIC}" defer></script>`] : []),
  ].join("");
/** BitBots collection page (cardbit.com/bitbots, Dec 12 2026). */
export const bitbotsTag = () =>
  `<link rel="stylesheet" href="/site/css/cardbit-site-bitbots.css?v=${SITE_BITBOTS_V}"><script src="/site/js/cardbit-site-bitbots.js?v=${SITE_BITBOTS_V}" defer></script>`;
/** Trade Market (cardbit.com/trade, Dec 13 2026): every card open to trades, plus collectors. */
const SITE_MARKET_V = version(siteMarketSource + siteMarketCssSource);
export const marketTag = () =>
  `<script>window.CardbitRewardIcons=${rewardIcons()}</script>` +
  `<link rel="stylesheet" href="/site/css/cardbit-site-market.css?v=${SITE_MARKET_V}"><script src="/site/js/cardbit-site-market.js?v=${SITE_MARKET_V}" data-bits="${assetUrl("cardbit-bits-card-emblem.png")}" defer></script>`;
/** Missions on /rewards (F1) and the Pokédex page (F3). */
export const missionsTag = () =>
  `<link rel="stylesheet" href="/site/css/cardbit-site-missions.css?v=${SITE_MISSIONS_V}"><script src="/site/js/cardbit-site-missions.js?v=${SITE_MISSIONS_V}" defer></script>`;

/** Phones: bottom tab bar + small quick-action row (Trevor, Nov 26 2026). Every customer page with the site header. */
// Phones: mark the page as app layout before it first draws (Dec 5 2026 layout-shift pass). Before, the class came
// from cardbit-site-appnav.js after the page had drawn, so every page drew the old two-row header first and then
// jumped up 36px once the menu row moved to the tab bar. The script still owns the class after it loads.
const APP_EARLY = `<script>(function(){var d=document.documentElement,p=matchMedia("(max-width: 640px)").matches;if(p){d.classList.add("cb-app");if(location.pathname.indexOf("/open/")===0||location.pathname==="/open")d.classList.add("cb-app-immersive")}try{if(localStorage.getItem("cbMember")){d.classList.add("cb-member");var w=JSON.parse(localStorage.getItem("cbHeadW")||"{}")[p?"p":innerWidth<1100?"t":"d"];if(w){if(w.b)d.style.setProperty("--cb-bal-w",w.b+"px");if(w.s)d.style.setProperty("--cb-spk-w",w.s+"px");if(w.a)d.style.setProperty("--cb-acc-w",w.a+"px")}}}catch(e){}try{var eb=JSON.parse(localStorage.getItem("cbEbar")||"{}")[p?"p":"d"];if(eb>0&&eb<200&&!/^\\/(open|holiday)(\\/|$)/.test(location.pathname)){d.classList.add("cbe-reserve");d.style.setProperty("--cbe-h",eb+"px")}}catch(e){}})()</script>`;
// Shared GET requests (Dec 8 2026 speed pass): several scripts asked for the same account data at page load (Daily Rewards
// bubble + Rewards header badge both read /api/rewards; storefront refresh + collector sync both read /api/store/state;
// giveaway prompt and Free Pack checks twice), so signed-in pages waited on the slowest endpoints two or three times.
// Identical GETs to these endpoints that start while one is still loading now share that one response (each caller
// gets its own copy). Any POST/PUT/DELETE clears the shared list, so a read after an action is always fresh.
// fetch.early(url) (Dec 14 2026, slow first load on phones): the storefront page asks for its store state first thing in <head> (EARLY_STATE, before the stylesheets, which hold back later inline scripts), while
// its ~60 scripts are still downloading; store.js's first identical GET takes that response (once, within 15 s) instead of
// starting a new request after every script has run. SITE_EARLY_STATE=off removes the head kick.
export const EARLY_STATE = `<script>(function(){var u="/api/store/state?packed=2";if(!window.fetch)return;var p=fetch(u,{credentials:"same-origin",cache:"no-store",headers:{Accept:"application/json"}}),e=window.__cbEarly=window.__cbEarly||{};e[u]=p;p.catch(function(){if(e[u]===p)delete e[u]});setTimeout(function(){if(e[u]===p)delete e[u]},15000)})()</script>`;
const FETCH_SHARE = `<script>(function(){var f=window.fetch;if(!f||f.__cbShared)return;var live={},early=window.__cbEarly||{},re=/^\\/api\\/(store\\/state|rewards|giveaway|welcome|missions|notices|play|social|events)(\\?|$)/;function g(i,o){try{var m=(o&&o.method)||(i&&i.method)||"GET",u=typeof i==="string"?i:i&&i.url;if(String(m).toUpperCase()!=="GET"){live={};early={};return f.apply(this,arguments)}if(!u||(o&&o.signal)||(i&&i.signal&&typeof i!=="string"))return f.apply(this,arguments);var a=new URL(u,location.href);if(a.origin!==location.origin||!re.test(a.pathname+a.search))return f.apply(this,arguments);var k=a.pathname+a.search,p=live[k];if(!p&&early[k]){p=early[k];delete early[k];return p.then(function(r){return r.clone()})}if(!p){p=live[k]=f.apply(this,arguments);var d=function(){if(live[k]===p)delete live[k]};p.then(d,d)}return p.then(function(r){return r.clone()})}catch(e){return f.apply(this,arguments)}}g.__cbShared=1;g.early=function(u){try{var a=new URL(u,location.href),k=a.pathname+a.search;if(early[k]||live[k])return;var p=early[k]=f.call(window,u,{credentials:"same-origin",cache:"no-store",headers:{Accept:"application/json"}});p.catch(function(){if(early[k]===p)delete early[k]});var t=window.setTimeout;if(t)t(function(){if(early[k]===p)delete early[k]},15000)}catch(e){}};window.fetch=g})()</script>`;
// Fast page switching (Trevor, Dec 13 2026). SITE_FAST_NAV=off turns all of it off without a code change: the in-app
// links (cardbit-site-appnav.js), the saved store state (cardbit-site-store.js) and the link prefetching below.
export const fastNavOn = (env: NodeJS.ProcessEnv = process.env) => String(env.SITE_FAST_NAV ?? "").trim().toLowerCase() !== "off";
// - Back/Forward: pages may now come back from the browser's back-forward cache (htmlResponse). If the visitor signed in
//   or out since, the restored page reloads instead of showing the old header.
// - Chrome and Android: a page link is fetched ahead while the pointer rests on it or a finger presses it, so the
//   page arrives sooner (HTML only: nothing runs until the visitor actually opens it). Safari ignores this.
const FAST_NAV = `<script>addEventListener("pageshow",function(e){if(!e.persisted)return;var m=false;try{m=!!localStorage.getItem("cbMember")}catch(x){}if(m!==document.documentElement.classList.contains("cb-member"))location.reload()})</script>` +
  `<script type="speculationrules">{"prefetch":[{"where":{"and":[{"href_matches":"/*"},{"not":{"href_matches":["/api/*","/checkout/*","/sign-in*","/sign-out*","/auth/*","/staff/*","/internal/*","/app/*"]}},{"not":{"selector_matches":"[download],[target=_blank],[rel~=nofollow]"}}]},"eagerness":"moderate"}]}</script>`;
const FAST_NAV_OFF = `<script>document.documentElement.dataset.fastNav="off"</script>`;
// A window over the page (Dec 14 2026 lag): an open dialog that is actually showing (sign-in, free pack spin, Buy...) or the
// chat covering the page on phones/tablets. The home banner and snow skip drawing while this is true; CSS pauses the page's
// animations (polish/chat css). Dec 19 2026 (Trevor: "the banner keeps freezing"): a dialog left open but not showing
// (display:none, hidden, zero size, invisible) no longer counts, so it can't hold the banner on one frame for the visit.
const PAGE_COVERED = `<script>window.CardbitPageCovered=function(){if(window.CardbitChatCovers&&window.CardbitChatCovers())return true;var d=document.querySelectorAll("dialog[open]");for(var i=0;i<d.length;i++){var x=d[i];if(x.matches(":modal"))return true;if(!x.offsetWidth||!x.offsetHeight)continue;var c=getComputedStyle(x);if(c.visibility!=="hidden"&&c.opacity!=="0")return true}return false}</script>`;
export const appNavTags = () =>
  staffPreviewTag() + firstVisitTag() + appChromeTag() + appChoiceTag() + APP_EARLY + PAGE_COVERED + FETCH_SHARE + (fastNavOn() ? FAST_NAV : FAST_NAV_OFF) +
  `<link rel="stylesheet" href="/site/css/cardbit-site-appnav.css?v=${SITE_APPNAV_V}"><script src="/site/js/cardbit-site-appnav.js?v=${SITE_APPNAV_V}" defer></script>` +
  `<link rel="stylesheet" href="/site/css/cardbit-site-bell.css?v=${SITE_BELL_V}"><script src="/site/js/cardbit-site-bell.js?v=${SITE_BELL_V}" defer></script>` +
  `<link rel="stylesheet" href="/site/css/cardbit-site-events.css?v=${SITE_EVENTS_V}"><script src="/site/js/cardbit-site-events.js?v=${SITE_EVENTS_V}" defer></script>` +
  `<link rel="stylesheet" href="/site/css/cardbit-site-review.css?v=${SITE_REVIEW_V}"><script src="/site/js/cardbit-site-review.js?v=${SITE_REVIEW_V}" defer></script>` +
  `<link rel="stylesheet" href="/site/css/cardbit-site-unlocks.css?v=${SITE_UNLOCKS_V}"><script src="/site/js/cardbit-site-unlocks.js?v=${SITE_UNLOCKS_V}" defer></script>` +
  `<link rel="stylesheet" href="/site/css/cardbit-site-unlocked.css?v=${SITE_UNLOCKED_V}"><script src="/site/js/cardbit-site-unlocked.js?v=${SITE_UNLOCKED_V}" data-tour="${SITE_TOUR_V}" defer></script>` +
  `<link rel="stylesheet" href="/site/css/cardbit-site-mythic-alert.css?v=${SITE_MYTHIC_ALERT_V}"><script src="/site/js/cardbit-site-mythic-alert.js?v=${SITE_MYTHIC_ALERT_V}" defer></script>` +
  // Timed chase countdowns (Timed Mythics, Box Hunt, Pack Chase) read /api/drop through this script. Grail Escape was
  // retired Dec 21 2026 (Trevor: "too gimmicky and takes up too much screen space"), so /api/drop's `drop` is always null.
  `<link rel="stylesheet" href="/site/css/cardbit-site-drop.css?v=${SITE_DROP_V}"><script src="/site/js/cardbit-site-drop.js?v=${SITE_DROP_V}" defer></script>` +
  // Last on purpose: it moves windows, sheets and bars clear of a camera at the side of the screen.
  `<link rel="stylesheet" href="/site/css/cardbit-site-sides.css?v=${SITE_SIDES_V}">`;

/** Ad pixel IDs from Railway variables (Trevor 2026-11-25: Meta, TikTok, Google Ads). Malformed values are ignored. */
export function adPixels(env: NodeJS.ProcessEnv = process.env) {
  const pick = (v: string | undefined, re: RegExp) => (v && re.test(v.trim()) ? v.trim() : "");
  return {
    meta: pick(env.CARDBIT_SITE_META_PIXEL_ID, /^\d{6,20}$/),
    tiktok: pick(env.CARDBIT_SITE_TIKTOK_PIXEL_ID, /^[A-Z0-9]{10,30}$/i),
    gads: pick(env.CARDBIT_SITE_GOOGLE_ADS_ID, /^AW-\d{6,15}$/),
    gadsPurchase: pick(env.CARDBIT_SITE_GOOGLE_ADS_PURCHASE_LABEL, /^[A-Za-z0-9_-]{4,40}$/),
    gadsLead: pick(env.CARDBIT_SITE_GOOGLE_ADS_LEAD_LABEL, /^[A-Za-z0-9_-]{4,40}$/),
  };
}

/** Consent banner + ad pixels (public/site/js/cardbit-site-ads.js). Left out entirely until a pixel ID is set. */
export function adsTag(env: NodeJS.ProcessEnv = process.env) {
  const p = adPixels(env);
  if (!p.meta && !p.tiktok && !p.gads) return "";
  return `<script src="/site/js/cardbit-site-ads.js?v=${SITE_ADS_V}" data-meta="${p.meta}" data-tiktok="${p.tiktok}" data-gads="${p.gads}" data-gads-purchase="${p.gadsPurchase}" data-gads-lead="${p.gadsLead}" defer></script>`;
}

/** First-party analytics beacon (Card Broker Analytics tab) plus the ad consent script. Every customer page includes it. */
export const pulseTag = () => `<script src="/site/js/cardbit-site-pulse.js?v=${SITE_PULSE_V}" defer></script>${adsTag()}`;

export const SITE_ENABLED = () => process.env.CARDBIT_SITE === "on";

export function assetUrl(name: string): string {
  const hash = files[name];
  if (!hash) throw new Error(`Cardbit site asset missing from manifest: ${name}`);
  return `/site/assets/${name}?v=${hash}`;
}

const escapeAttr = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

// Script order matches layout/cardbit-dark.liquid; every script is deferred, so they run in order.
export const STYLES = [
  "cardbit-storefront.css",
  "cardbit-collector-tools.css",
  "cardbit-collector-pages.css",
  "cardbit-latch-player.css",
  "cardbit-opening.css",
  "cardbit-brand-motion.css",
  "cardbit-values.css",
  "cardbit-how-it-works.css",
  "cardbit-topups.css",
  "cardbit-polish.css",
  "cardbit-flair.css",
  "cardbit-portfolio.css",
  "cardbit-welcome.css",
  "cardbit-giveaway-entry.css",
];
const SCRIPTS = [
  "cardbit-collector-rules.js",
  "cardbit-value-view.js",
  "SITE_STORE",
  "cardbit-card-media.js",
  "cardbit-latch-opening.js",
  "cardbit-opening.js",
  "cardbit-share-pull.js",
  "cardbit-collector-tools.js",
  "cardbit-brand-motion.js",
  "cardbit-hero-scenes.js",
  "cardbit-collector-pages.js",
  "cardbit-flair.js",
  "cardbit-how-it-works.js",
  "WELCOME",
  "cardbit-storefront.js",
  "cardbit-rewards-nav.js",
  "cardbit-market-chart.js",
  "PORTFOLIO",
];

function assetMap(): string {
  // window.cardbitAssets: theme files keyed without the "cardbit-" prefix, as the storefront expects.
  const map: Record<string, string> = {};
  for (const name of Object.keys(files)) {
    if (/\.(?:webp|png|jpe?g|svg|mp4|wav)$/i.test(name)) map[name.replace(/^cardbit-/, "")] = assetUrl(name);
  }
  // Speed pass (Dec 4 2026): small UI pictures use right-sized copies (public/site/fast). The logo was an 85 KB,
  // 850 px file shown ~180 px wide; the emblems become WebP at the same size.
  map["brand-lockup.webp"] = fastUrl("brand-lockup.webp");
  map["brand-emblem.png"] = fastUrl("brand-emblem.webp");
  map["bits-card-emblem.png"] = fastUrl("bits-card-emblem.webp");
  return JSON.stringify(map).replace(/</g, "\\u003c");
}

/** Vault Portfolio (React, ~107 KB gzipped) and its chart library (TradingView Lightweight Charts) are only used on
 *  My Vault, inside <cardbit-vault-portfolio>. Speed pass (Dec 4 2026): they load right after the page has rendered
 *  instead of holding up every first render; the custom element upgrades itself when the file arrives. Chart first,
 *  in order (async=false), because the portfolio reads window.LightweightCharts when it draws.
 *  Dec 14 2026 (slow first visits): ~100 KB that every page downloaded right after it drew. Now it loads at once only
 *  when a <cardbit-vault-portfolio> is on the page (My Vault), otherwise 2.5 s after the page has fully loaded. */
function portfolioLateTag(): string {
  const chart = JSON.stringify(assetUrl("cardbit-market-chart.js"));
  const portfolio = JSON.stringify(assetUrl("cardbit-portfolio.js"));
  return `<script>(function(){function go(){[[${chart}],[${portfolio},"/api/portfolio"]].forEach(function(f){var s=document.createElement("script");s.src=f[0];s.async=false;if(f[1])s.setAttribute("data-portfolio-endpoint",f[1]);document.head.appendChild(s)})}var done=0;function once(){if(done)return;done=1;go()}function need(){return document.querySelector("cardbit-vault-portfolio")}function start(){if(need())return once();new MutationObserver(function(_,o){if(need()){o.disconnect();once()}}).observe(document.documentElement,{childList:true,subtree:true});addEventListener("load",function(){setTimeout(once,2500)},{once:true})}if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start()})();</script>`;
}

/** 480 px pack wrappers for shelves and the pack page portrait. The opening and share pictures keep the full files. */
export const PACK_THUMB_IDS = ["mystery", "booster", "gold", "japanese", "wildcard", "grail", "chase", "collector", "bit", "holiday-box", "slab", "booster-box", "madness-box", "friday-five", "pixel", "crown", "emerald", "sapphire", "vintage"] as const;
const packThumbs = () => Object.fromEntries(PACK_THUMB_IDS.map((id) => [id, fastUrl(`pack-${id}.webp`)]));

/** Head hints: body + heading fonts, and the pack picture on a pack page (it's the biggest thing on screen). */
/** Body + heading font preloads. Every page with the site header uses them (Dec 5 2026: the other pages drew in the
 * fallback font first and their text re-wrapped, moving buttons, when the web fonts arrived). */
export const fontHints = () =>
  `<link rel="preload" href="${fastUrl("atkinson.woff2")}" as="font" type="font/woff2" crossorigin>` +
  `<link rel="preload" href="${assetUrl("cardbit-outfit-800-latin.woff2")}" as="font" type="font/woff2" crossorigin>`;
function speedHints(indexPath?: string, top?: string): string {
  const tags = [fontHints()];
  if (top != null) return [...tags, top].join("\n    "); // that block is the first screen, not the banner
  const pack = /^\/packs\/([a-z]+)$/.exec(indexPath || "")?.[1];
  if (pack && (PACK_THUMB_IDS as readonly string[]).includes(pack) && files[`cardbit-latch-pack-${pack}.webp`]) {
    const thumb = fastUrl(`pack-${pack}.webp`);
    tags.push(`<link rel="preload" as="image" href="${thumb}" imagesrcset="${thumb} 480w, ${assetUrl(`cardbit-latch-pack-${pack}.webp`)} 842w" imagesizes="(min-width: 700px) 410px, 45vw" fetchpriority="high">`);
  }
  // Home banner (Dec 14 2026, Trevor's incognito iPhone video: the banner stayed an empty starfield for ~9 s): its first
  // slide's pictures start downloading from <head>, ahead of the ~400 pictures further down the page.
  if (indexPath === "/") {
    // Pack wrappers: the 480 px shelf copies, the same files the banner draws (Dec 17 2026 image-weight pass, was 842 px).
    for (const f of ["latch-rig-cut.webp", "brand-emblem.png", "latch-pack-gold.webp", "card-gold-charizard-ex-151-199.webp", "latch-pack-booster.webp", "card-booster-venusaur-ex-151-182.webp"]) {
      const pack = /^latch-pack-([a-z-]+)\.webp$/.exec(f)?.[1];
      const href = pack && (PACK_THUMB_IDS as readonly string[]).includes(pack) ? fastUrl(`pack-${pack}.webp`) : files[`cardbit-${f}`] ? assetUrl(`cardbit-${f}`) : null;
      if (href) tags.push(`<link rel="preload" as="image" href="${href}" fetchpriority="high">`);
    }
  }
  return tags.join("\n    ");
}

const ICON_IDS = ICONS.map((i) => i.id); // every BitBot (app/lib/cardbit-levels.ts)
/** One icon's URL (BitBots, Latch, or a Pack Pass emote), or null. */
export function rewardIconUrl(id: string | null | undefined): string | null {
  if (!id) return null;
  if (ICON_IDS.includes(id)) return assetUrl(iconFile(id));
  return PASS_ICON_URLS[id] ?? null;
}
const SITE_FRIENDS_V = version(siteFriendsSource + siteFriendsCssSource);
/** Friends & Trades page (Dec 1 2026) and the profile page's Add Friend / Message / Trade buttons: the friends script,
 *  icon map, and the chat rail (friend chat opens in it). */
export const communityTags = () =>
  `<script>window.CardbitRewardIcons=${rewardIcons()}</script>` +
  `<link rel="stylesheet" href="/site/css/cardbit-site-friends.css?v=${SITE_FRIENDS_V}"><script src="/site/js/cardbit-site-friends.js?v=${SITE_FRIENDS_V}" data-bits="${assetUrl("cardbit-bits-card-emblem.png")}"${bindersOn() ? "" : ` data-binders="off"`} defer></script>` + binderKitTags() +
  (chatOn() ? `<link rel="stylesheet" href="/site/css/cardbit-site-chat.css?v=${SITE_CHAT_CSS_V}"><script src="/site/js/cardbit-site-chat.js?v=${SITE_CHAT_V}" defer></script>` : "");
export function rewardIcons(): string {
  // Latch & the BitBots icons for the header Rewards badge (same files as the Rewards page).
  const map: Record<string, string> = {};
  for (const id of ICON_IDS) map[id] = assetUrl(iconFile(id));
  Object.assign(map, PASS_ICON_URLS); // Pack Pass emotes (site only)
  return JSON.stringify(map).replace(/</g, "\\u003c");
}

/** Link previews (Open Graph / X cards). Banners: public/site/share/, made by scripts/site/share-banners.mjs. */
export type Share = { title: string; description: string; image?: string; path?: string };
export const HOME_SHARE: Share = {
  title: "cardbit · Digital Packs, Pokémon Cards You Own",
  description: "Open Pokémon packs online. Every pull is a card you can keep in your vault, ship to your door or sell back for Cardbits.",
  image: "cardbit-share.png",
  path: "/",
};
export function shareMeta(share: Share, env: NodeJS.ProcessEnv = process.env): string {
  let origin = "https://cardbit.com";
  try { if (env.SITE_ORIGIN) origin = new URL(env.SITE_ORIGIN).origin; } catch { /* keep default */ }
  const image = `${origin}/site/share/${share.image || HOME_SHARE.image}`;
  const tags: [string, string, string][] = [
    ["name", "description", share.description],
    ["property", "og:type", "website"],
    ["property", "og:site_name", "cardbit"],
    ["property", "og:title", share.title],
    ["property", "og:description", share.description],
    ["property", "og:image", image],
    ["property", "og:image:width", "1200"],
    ["property", "og:image:height", "630"],
    ["property", "og:image:alt", "Cardbit packs and Latch, the Cardbit mascot"],
    ["name", "twitter:card", "summary_large_image"],
    ["name", "twitter:title", share.title],
    ["name", "twitter:description", share.description],
    ["name", "twitter:image", image],
  ];
  if (share.path) tags.splice(5, 0, ["property", "og:url", origin + share.path]);
  return tags.map(([k, n, v]) => `<meta ${k}="${n}" content="${escapeAttr(v)}">`).join("\n    ");
}

export interface ShellOptions {
  title?: string;
  /** Link preview for this page; the home banner when left out. */
  share?: Share;
  /** Extra data-* attributes on #cardbit-store. */
  data?: Record<string, string>;
  /** Site path of a public page ("/packs"): indexable with a canonical link. Left out = noindex. */
  indexPath?: string;
  /** Search-readable page content (seo-content.server.ts), shown until the client app renders the page. */
  seo?: string;
  /** Extra <head> tags (home page structured data). */
  head?: string;
  /** A first screen above the store, drawn at once, so the page skips the Shuffling loader (promos/ad-pack.ts). */
  top?: { html: string; hints: string } | null;
}

/** Home/storefront first load (Dec 14 2026, Trevor: "the home page still loads slow"): extras that nothing on the first
 *  screen needs (snow, card shine/confetti, Daily Rewards bubble and header streak, chat, Ask Latch, the bell, review ask,
 *  unlock toasts, Mythic alert, game music) no longer run before the page draws. They are parked as type="cb/late" and
 *  the inline loader at the end of <body> adds them, in their original order, right after the store first draws
 *  (cardbit:storefront-rendered) or the page loads, at most 3 s in. Every caller reaches them with ?. so a moment's
 *  absence is safe. SITE_LATE_SCRIPTS=off keeps the old order. */
const LATE_SCRIPT = /cardbit-(?:site-season|flair|site-play|site-chat|site-help|site-bell|site-review|site-unlocks|site-unlocked|site-mythic-alert|site-music)\.js/;
const LATE_LOADER = `<script>(function(){var done=0;function go(){if(done)return;done=1;var list=document.querySelectorAll('script[type="cb/late"]');for(var i=0;i<list.length;i++){var o=list[i],s=document.createElement("script");for(var j=0;j<o.attributes.length;j++){var a=o.attributes[j];if(a.name==="type"||a.name==="data-late-src")continue;s.setAttribute(a.name,a.value)}s.async=false;s.src=o.getAttribute("data-late-src");o.parentNode.insertBefore(s,o.nextSibling)}}function soon(){var r=window.requestIdleCallback;r?r(go,{timeout:400}):setTimeout(go,50)}addEventListener("cardbit:storefront-rendered",soon,{once:true});addEventListener("load",soon,{once:true});setTimeout(go,3000)})()</script>`;
export function lateScripts(html: string, env: NodeJS.ProcessEnv = process.env): string {
  if (env.SITE_LATE_SCRIPTS === "off") return html;
  let parked = 0;
  const out = html.replace(/<script src="([^"]+)"([^>]*?) defer><\/script>/g, (tag, src: string, attrs: string) => {
    if (!LATE_SCRIPT.test(src)) return tag;
    parked++;
    return `<script type="cb/late" data-late-src="${src}"${attrs}></script>`;
  });
  return parked ? out.replace("</body>", `${LATE_LOADER}\n  </body>`) : out;
}

/** Speed pass (Dec 14 2026): every page head carried a run of 26 render-blocking /site/ stylesheets (38 in all), so a
 *  first visit on a phone waited on dozens of requests before drawing anything. A run of two or more plain /site/css or
 *  /site/assets stylesheets (only whitespace between them, so the cascade order with the inline <style> blocks is
 *  unchanged) becomes one link that scripts/site/serve.mjs joins in the same order. The ?v= is a hash of the files'
 *  own versions, so any file change gives a new URL. SITE_CSS_BUNDLE=off keeps separate files. */
const CSS_RUN = /(?:<link rel="stylesheet" href="\/site\/(?:css|assets)\/[a-z0-9][a-z0-9-]*\.css\?v=[A-Za-z0-9_-]+">\s*){2,}/g;
const CSS_ONE = /<link rel="stylesheet" href="\/site\/((?:css|assets)\/[a-z0-9][a-z0-9-]*)\.css\?v=([A-Za-z0-9_-]+)">/g;
export function cssBundle(html: string, env: NodeJS.ProcessEnv = process.env): string {
  if (env.SITE_CSS_BUNDLE === "off") return html;
  return html.replace(CSS_RUN, (run) => {
    const files: string[] = [], versions: string[] = [];
    for (const m of run.matchAll(CSS_ONE)) { files.push(m[1]); versions.push(m[2]); }
    if (files.length < 2) return run;
    const v = createHash("sha256").update(files.join(",") + "|" + versions.join(",")).digest("hex").slice(0, 10);
    return `<link rel="stylesheet" href="/site/assets/cb-bundle.css?f=${files.join(",")}&amp;v=${v}">`;
  });
}

export function storefrontShell(opts: ShellOptions = {}): string {
  return cssBundle(lateScripts(storefrontShellHtml(opts)));
}

function storefrontShellHtml({ title = "cardbit · Packs and Singles", data = {}, share, indexPath, seo = "", head = "", top = null }: ShellOptions = {}): string {
  const attrs: Record<string, string> = {
    id: "cardbit-store",
    "data-routing": "path",
    "data-mode": "site",
    "data-api-base": "/api",
    "data-sign-in": "/sign-in",
    "data-topup-checkout": "/checkout/cardbits",
    "data-sign-in-providers": signInProviders().join(","),
    "data-policy-view": "/policies",
    "data-rewards-view": "/rewards",
    // Whatnot Welcome Bonus home banner (Dec 4 2026); empty when SITE_WHATNOT_BONUS=off hides the slide.
    // Animated version approved by Trevor Dec 4 9:50 PM CT.
    "data-whatnot-bonus": process.env.SITE_WHATNOT_BONUS === "off" ? "" : "/whatnot-bonus",
    // Promotions strip between Live Pulls and Shop Packs (Dec 4 2026): Gift Cards, 2,000 Bonus, Holiday Event.
    "data-promos": homePromosAttr(),
    "data-shelf-title": "Shop Packs",
    // Shelf order (Trevor, Dec 15 2026 9:08 AM CT): the Booster Mystery Box leads (top left of the desktop rows; on phones
    // its banner sits at the top). Collector, then Chase come right under it while they are on sale (asked for on
    // Dec 25 2026: "put collector pack at the top just below booster mystery", "Then chase below collector"), then the others.
    // Friday Five leads the shelf on Fridays (Dec 30 2026).
    "data-order": "madness-box,friday-five,booster-box,emerald,collector,chase,pixel,grail,bit,crown,sapphire,vintage,mystery,booster,gold,japanese,wildcard",
    "data-animate-header": "true",
    "data-autoplay-hero": "true",
    // Shop Packs on phones: Top Chases sit beside each pack (cardbit-site.css). Remove for the 3-card row under it.
    "data-chase-style": "beside",
    ...data,
  };
  const rootAttrs = Object.entries(attrs)
    .map(([key, value]) => `${key}="${escapeAttr(value)}"`)
    .join(" ");
  const styles = [
    ...STYLES.map((name) => `<link rel="stylesheet" href="${assetUrl(name)}">`),
    `<link rel="stylesheet" href="/site/css/cardbit-site.css?v=${SITE_CSS_V}">`,
    `<link rel="stylesheet" href="/site/css/cardbit-site-auth.css?v=${SITE_AUTH_CSS_V}">`,
    `<link rel="stylesheet" href="/site/css/cardbit-site-play.css?v=${SITE_PLAY_CSS_V}">`,
    `<link rel="stylesheet" href="/site/css/cardbit-site-live-pulls.css?v=${SITE_LIVE_PULLS_CSS_V}">`,
    ...(pullCardOn() ? [`<link rel="stylesheet" href="/site/css/cardbit-site-pull-card.css?v=${SITE_PULL_CARD_CSS_V}">`] : []),
    `<link rel="stylesheet" href="/site/css/cardbit-site-multi.css?v=${SITE_MULTI_CSS_V}">`,
    ...(gameMusicOn() ? [`<link rel="stylesheet" href="/site/css/cardbit-site-music.css?v=${SITE_MUSIC_CSS_V}">`] : []),
    ...(decodeOn() ? [`<link rel="stylesheet" href="/site/css/cardbit-site-decode.css?v=${SITE_DECODE_CSS_V}">`] : []),
    ...(chatOn() ? [`<link rel="stylesheet" href="/site/css/cardbit-site-chat.css?v=${SITE_CHAT_CSS_V}">`] : []),
    `<link rel="stylesheet" href="/site/css/cardbit-site-cards.css?v=${SITE_CARDS_CSS_V}">`,
    `<link rel="stylesheet" href="/site/css/cardbit-site-card3d.css?v=${SITE_CARD3D_V}">`,
    `<link rel="stylesheet" href="/site/css/cardbit-site-giftbox.css?v=${SITE_GIFTBOX_CSS_V}">`,
  ].join("\n    ");
  // Under a first screen of its own (free pack page) the sign-in script comes first, because its button is the only thing on
  // that screen: waiting its turn behind Home's scripts, a slow phone opened sign-in 4.7 s after the tap instead of 0.3 s.
  const authTag = `<script src="/site/js/cardbit-site-auth.js?v=${SITE_AUTH_V}" defer></script>`;
  const scripts = SCRIPTS.map((name) =>
    name === "SITE_STORE"
      ? `<script src="/site/js/cardbit-site-store.js?v=${SITE_STORE_V}" defer></script><script src="/site/js/cardbit-site-exchange.js?v=${SITE_EXCHANGE_V}" defer></script>`
      : name === "WELCOME"
        ? `<script src="${assetUrl("cardbit-welcome.js")}" data-cardbit-welcome data-endpoint="/api/welcome" data-policies="/policies" defer></script>`
        : name === "PORTFOLIO"
        ? portfolioLateTag()
        : name === "cardbit-market-chart.js"
        ? "" // loaded with the portfolio, after the page is up (portfolioLateTag)
        : `<script src="${assetUrl(name)}" defer></script>`,
  ).join("\n    ") + `\n    <script src="/site/js/cardbit-site-pay.js?v=${SITE_PAY_V}" data-postage="${SITE_POSTAGE_V}" defer></script>` +
    (top ? "" : `\n    ${authTag}`) +
    `\n    <script src="/site/js/cardbit-site-play.js?v=${SITE_PLAY_V}" defer></script>` +
    `\n    <script src="/site/js/cardbit-site-upright.js?v=${SITE_UPRIGHT_V}" defer></script>` +
    `\n    <script src="/site/js/cardbit-site-sealed.js?v=${SITE_SEALED_V}" defer></script>` +
    `\n    <script src="/site/js/cardbit-site-card3d.js?v=${SITE_CARD3D_V}" defer></script>` +
    `\n    <script src="/site/js/cardbit-site-alphavid.js?v=${SITE_ALPHAVID_V}" defer></script>` +
    `\n    <script src="/site/js/cardbit-site-vault.js?v=${SITE_VAULT_V}" defer></script>` +
    (binderKitTags() ? `\n    ${binderKitTags()}` : "") +
    `\n    <script src="/site/js/cardbit-site-multi.js?v=${SITE_MULTI_V}"${spinV2On() ? ` data-spin="/site/js/cardbit-site-spin.js?v=${SITE_SPIN_V}"` : ""} defer></script>` +
    (gameMusicOn() ? `\n    <script src="/site/js/cardbit-site-music.js?v=${SITE_MUSIC_V}" data-music="${OPENING_MUSIC}" defer></script>` : "") +
    `\n    <script src="/site/js/cardbit-site-live-pulls.js?v=${SITE_LIVE_PULLS_V}" data-back="${fastUrl("card-back-en.webp")}" defer></script>` +
    (pullCardOn() ? `\n    <script src="/site/js/cardbit-site-pull-card.js?v=${SITE_PULL_CARD_V}" defer></script>` : "") +
    (stageFxOn() ? `\n    <script src="/site/js/cardbit-site-stage.js?v=${SITE_STAGE_V}" defer></script>` : "") +
    (decodeOn() ? `\n    <script src="/site/js/cardbit-site-decode.js?v=${SITE_DECODE_V}" data-bits="${assetUrl("cardbit-bits-card-emblem.png")}" data-music="${OPENING_MUSIC}" defer></script>` : "") +
    (decodeOn() ? `\n    <script src="/site/js/cardbit-site-calm.js?v=${SITE_CALM_V}" defer></script>` : "") +
    (replayTag() ? `\n    ${replayTag()}` : "") +
    `\n    <script src="/site/js/cardbit-site-giftbox.js?v=${SITE_GIFTBOX_V}" data-box3d="/site/js/cardbit-site-box3d.js?v=${SITE_BOX3D_V}" defer></script>` +
    (chatOn() ? `\n    <script src="/site/js/cardbit-site-chat.js?v=${SITE_CHAT_V}" defer></script>` : "") +
    (chatOn() && process.env.SITE_SOCIAL !== "off" ? `\n    <script>window.cardbitSocial=1</script>` : "") +
    (helpTags("site", assetUrl("cardbit-latch-cheer.webp")) ? `\n    ${helpTags("site", assetUrl("cardbit-latch-cheer.webp"))}` : "");

  return `<!doctype html>
<html lang="en"${decodeOn() ? "" : ' data-cb-decode="off"'}${/* in the page from its first frame, so the rows don't grow later */ pullReactOn() ? ' data-cb-pullreact="1"' : ""}>
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <meta name="theme-color" content="#101619">${process.env.SITE_EARLY_STATE === "off" ? "" : `\n    ${EARLY_STATE}`}
    ${robotsTags(indexPath ?? null)}
    <meta name="referrer" content="same-origin">
    <meta name="cb-topup-max" content="${topupMaxBits()}">${process.env.SITE_BUY_SHEET === "on" ? `\n    <meta name="cb-buy-sheet" content="on">` : ""}${taxStates().length ? `\n    <meta name="cb-tax-states" content="${escapeAttr(taxStates().join(","))}">` : ""}
    <title>${escapeAttr(title)}</title>
    ${shareMeta(share ?? { ...HOME_SHARE, title })}${head ? `\n    ${head}` : ""}
    ${FAVICON_TAGS}
    ${LOADER_HEAD}
    ${speedHints(indexPath, top?.hints)}${top ? `\n    ${authTag}` : ""}
    ${styles}
    <style>
      body { margin: 0; background: #101619; color: #f6faf9; }
      .cb-loading { margin: 0 auto; max-width: 80rem; min-height: 50vh; padding: 2rem; font: 1rem system-ui, sans-serif; }
      .cb-loading img { object-fit: contain; }
      .cb-seo { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
    </style>
    <script>
      // iPhone: Web Audio is muted by the ringer switch unless the page's audio session is "playback" (Safari 17+).
      // Trevor (Nov 26): opening music and sounds play even on silent. Set it when a sound engine starts, so
      // the site's own Sound toggle still decides whether anything plays.
      (function(){var s=navigator.audioSession,A=window.AudioContext||window.webkitAudioContext;if(!s||!A||A.cbPlayback)return;function P(o){try{s.type='playback'}catch(e){}return o===undefined?new A():new A(o)}P.prototype=A.prototype;P.cbPlayback=true;window.AudioContext=P;if(window.webkitAudioContext)window.webkitAudioContext=P})();
      window.cardbitAssets = ${assetMap()};
      window.cardbitValueIcon = window.cardbitAssets["bits-card-emblem.png"];
      window.cardbitSeoTitle = ${indexPath ? JSON.stringify({ p: indexPath.split(/[?#]/)[0].replace(/\/+$/, "") || "/", t: title }).replace(/</g, "\\u003c") : "null"};
      window.cardbitPackThumbs = ${JSON.stringify(packThumbs())};
      window.CardbitRewardIcons = ${rewardIcons()};
      window.cardbitPlan = ${planClientJson()};
      window.cardbitTurnstileKey = ${JSON.stringify(turnstileSiteKey())};
      window.cardbitWelcomeOn = ${welcomePackOn() ? "true" : "false"};
      window.cardbitWelcomeRetest = ${process.env.CARDBIT_DRAFT_SITE === "on" && process.env.SITE_WELCOME_PACK_RETEST === "on" ? "true" : "false"};
    </script>
    ${passTag()}
    ${protectionScript()}
    ${scripts}
    ${pulseTag()}
    ${appNavTags()}
  </head>
  <body>${top ? `\n    ${top.html}` : ""}
    <div ${rootAttrs}>
      <div class="cb-loading" data-cb-boot>${seo}</div>
    </div>
    ${top ? "" : loaderMarkup({ wait: ["shop"], maxMs: 6000 })}
    <script>(function(){var b=document.querySelector('[data-cb-boot]');if(!b)return cbLoaderReady('shop');var r=b.parentNode;new MutationObserver(function(_,o){if(!r.contains(b)){o.disconnect();cbLoaderReady('shop')}}).observe(r,{childList:true,subtree:true})})();</script>
    <noscript><p>Enable JavaScript to Browse the Cards or Open a Pack.</p><a href="mailto:Support@cardbit.com">Support@cardbit.com</a></noscript>
    ${withWelcomeCopy(withTaxCopy(withPlanCopy(withSeasonCopy(withPullReactCopy(howItWorks), seasonOn()), subscriptionsReady()))).replaceAll("{{GIVEAWAY_PAID_RATE}}", String(siteRates(drawWindow(new Date()).day).paidPer100)).replaceAll("{{GIVEAWAY_PAID_MIN}}", String(siteRates(drawWindow(new Date()).day).paidPer100 * 10))}
    ${giveaway.replace(/src="\/site\/assets\/([^"?]+)"/g, (m, name) => (files[name] ? `src="${assetUrl(name)}"` : m))}
  </body>
</html>`;
}

/** Browser hardening for every standalone-site page. Kept compatible with the inline scripts, Coinflow's
 *  device script and Stripe/Coinflow redirects: no script-src rules, only framing, plugins and base URL. */
export const SITE_SECURITY_HEADERS: Record<string, string> = {
  "Strict-Transport-Security": "max-age=31536000",
  "Content-Security-Policy": "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(self), microphone=(), geolocation=(), payment=(self)",
};

/** Site pages: "private, no-cache" instead of "no-store" (Dec 13 2026) so Back and Forward can restore the page instantly
 *  from the browser's back-forward cache (Chrome refuses no-store pages there). Still never kept by Cloudflare or any
 *  shared cache (private), and always re-checked with the server on a normal visit (no-cache). The page itself holds no
 *  balances or vault data: those come from /api, which stays no-store. SITE_FAST_NAV=off restores no-store. */
export function htmlResponse(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": fastNavOn() ? "private, no-cache" : "no-store", ...SITE_SECURITY_HEADERS },
  });
}

export const notFound = () => new Response("Not Found", { status: 404 });
