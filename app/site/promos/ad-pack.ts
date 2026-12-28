// The free pack page for ad clicks (Trevor, Dec 24 2026: "What else needs fixed?"). Almost every ad promises a free pack
// ("Get Your Free Pack") and links to cardbit.com, where Home opened on its own banners, so about 65% of the people an ad sent
// never started a sign-in (Dec 21 to 24). Someone who comes from one of those ads now sees the free pack first, drawn by the
// server so it shows before any script runs, with the normal Home right below it. Continue to Cardbit takes the page away for people
// who would rather see the site first (Trevor, 3:22 PM). The ads and their links stay as they are,
// and everyone else's Home, with its slim banner, doesn't change. Signing in still comes before the spin.
//
// SITE_AD_PACK (Railway):
//   staff (default)  only the preview on /new-buyer-offers (cookie cb_adp=1).
//   half             half of the ad clicks, picked by a hash of the click's own id, so a reload and the hop to Chrome keep the
//                    same answer. The staff page compares the two halves.
//   on               every ad click.
//   off              nobody.
// cardbit.com/?free-pack-page=1 shows the page as an ad click gets it, in any browser and any mode but off. Nothing links to it;
// it is for trying the page inside Facebook and Instagram, where the button opens Chrome or Safari (app-chrome.ts).
import { createHash } from "node:crypto";
import { fastUrl } from "../fast-assets";
import { awayLink, type Away } from "./app-chrome";

type Env = Record<string, string | undefined>;
export type AdPackMode = "off" | "staff" | "half" | "on";
export type AdPackArm = "page" | "home";
export const AD_COOKIE = "cb_adp";
const PREVIEW_ON = /(?:^|;\s*)cb_adp=1(?:;|$)/;
const SIGNED_IN = /(?:^|;\s*)cb_site=[^;\s]/; // SESSION_COOKIE, core/auth.server.ts
const PAID = /^(?:cpc|ppc|cpm|ads?|display|paid[-_]?(?:social|search)?)$/i;
const CLICK_IDS = ["fbclid", "ttclid", "gclid"];
/** An address that asks for something else keeps the page it asked for. */
const OTHER = ["giveaway", "cb_buy", "tour", "shop", "signin_error"];
/** What an ad's link carries; kept on the way to sign-in so the visit still counts for that ad. */
const TAGS = ["utm_source", "utm_medium", ...CLICK_IDS, "utm_campaign", "utm_content"];
const FREE_PACK = "/packs?free-pack=1";
const RETURN_MAX = 440; // safeReturn keeps 500; a friend's code and an email's code are added in the browser

export function adPackMode(env: Env = process.env): AdPackMode {
  const v = String(env.SITE_AD_PACK ?? "").trim().toLowerCase();
  return v === "off" || v === "half" || v === "on" ? v : "staff";
}

export const adPackPreview = (cookie: string | null, env: Env = process.env) => adPackMode(env) !== "off" && PREVIEW_ON.test(cookie ?? "");

export const adPackTrying = (search: string, env: Env = process.env) => adPackMode(env) !== "off" && new URLSearchParams(search).get("free-pack-page") === "1";

/** Which first screen a signed-out ad click gets. null = not a free pack ad click, or the page isn't on for customers. */
export function adPackArm(search: string, cookie: string | null, env: Env = process.env): AdPackArm | null {
  const mode = adPackMode(env), q = new URLSearchParams(search);
  if (mode === "off" || mode === "staff" || SIGNED_IN.test(cookie ?? "")) return null;
  if (!PAID.test(q.get("utm_medium") ?? "") || OTHER.some((k) => q.has(k))) return null;
  if (mode === "on") return "page";
  const click = CLICK_IDS.map((k) => q.get(k)).find(Boolean);
  if (!click) return null;
  return createHash("sha256").update(click).digest()[0] % 2 ? "page" : "home";
}

const ARM_NAME: Record<AdPackArm, string> = { page: "Free Pack Page", home: "Home, Free Pack Test" };
/** Landing pages as Analytics shows them, so the two halves can be compared: the ad click itself, and the same person arriving
 *  again in the phone's browser to sign in, or already signed in (app-chrome.ts). */
export const adPackLanding = (arm: AdPackArm) => ({ click: `/ (${ARM_NAME[arm]})`, again: [`/sign-in/app (${ARM_NAME[arm]})`, `/packs (${ARM_NAME[arm]})`] });
export function landingLabel(path: string, search: string, cookie: string | null, env: Env = process.env) {
  if (path !== "/" && path !== "/sign-in/app" && !(path === "/packs" && /[?&]free-pack=1(?:&|$)/.test(search))) return path;
  const arm = adPackArm(search, cookie, env);
  return arm ? `${path} (${ARM_NAME[arm]})` : path;
}

const SMALL = new Set(["mystery", "booster", "gold", "japanese", "wildcard", "grail", "pixel", "crown", "sapphire", "vintage"]); // a 300 px copy exists
/** The packs that can come up, the ones people know first. */
const ORDER = ["booster", "crown", "pixel", "gold", "mystery", "sapphire", "grail", "japanese", "wildcard", "vintage"];
export const reelOrder = (slugs: string[]) => [...new Set(slugs)].filter((s) => ORDER.includes(s)).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
/** When the pack list can't be read. */
export const REEL_FALLBACK = ["gold", "mystery", "japanese", "wildcard"];

const SECONDS = 1.7; // per pack
const SIDE = 4; // packs beyond each end, so the reel never shows a gap
const pct = (v: number) => `${Math.round(v * 1e4) / 100}%`;

function css(n: number) {
  const at = (i: number) => `transform:translate3d(calc(var(--slot)*${-i}),0,0)`;
  const reel = Array.from({ length: n }, (_, i) => `${pct(i / n)},${pct((i + 0.64) / n)}{${at(i)}}`).join("") + `to{${at(n)}}`;
  return `<style>
.cbfp{--ph:clamp(118px,33vh - 88px,330px);--ph:clamp(118px,33svh - 88px,330px);--pw:calc(var(--ph)*.5536);--slot:calc(var(--pw) + clamp(14px,2vw,30px));position:relative;z-index:902;box-sizing:border-box;min-height:100vh;min-height:100svh;display:flex;flex-direction:column;align-items:center;overflow:hidden;padding:calc(10px + env(safe-area-inset-top,0px)) 16px 22px;color:#f6faf9;text-align:center;font:15px/1.4 "Cardbit Atkinson","Atkinson Hyperlegible Next",system-ui,sans-serif;background:radial-gradient(ellipse 75% 44% at 50% 47%,rgba(0,230,225,.34),rgba(0,230,225,.09) 55%,transparent 80%),linear-gradient(180deg,#0b1316,#070b0e 60%,#05080a);border-bottom:1px solid #1f3236}
.cbfp *{box-sizing:border-box}
.cbfp p,.cbfp ol,.cbfp h1{margin:0;padding:0}
.cbfp a{-webkit-tap-highlight-color:transparent}
.cbfp a:focus-visible{outline:3px solid #00e6e1;outline-offset:3px;border-radius:12px}
.cbfp-top{display:flex;align-items:center;justify-content:space-between;width:100%;max-width:1180px;min-height:44px}
.cbfp-top img{display:block;width:120px;height:24px}
.cbfp-top a{display:inline-flex;align-items:center;min-height:44px;padding:0 4px;color:#cfe3e4;font-size:14px;font-weight:700;white-space:nowrap;text-decoration:none}
.cbfp-top a b{margin-left:5px;color:#00e6e1}
.cbfp-k{margin-top:clamp(2px,1vh,14px)!important;color:#5ff0f2;font:800 12px/1 "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase}
.cbfp-h{margin-top:7px!important;font:800 1em/.98 "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;letter-spacing:-.02em}
.cbfp-h span,.cbfp-h b{display:block}
.cbfp-h span{font-size:clamp(23px,3.9vh,38px);color:#fff}
.cbfp-h b{padding-bottom:.06em;font-size:clamp(46px,min(15vw,9.4vh),84px);line-height:.95;text-transform:uppercase;background:linear-gradient(180deg,#fff2c9 0%,#ffcf6e 45%,#ff9f2e 100%);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 3px 0 #7a3f00) drop-shadow(0 10px 24px rgba(255,150,40,.45))}
.cbfp-s{max-width:36em;margin-top:7px!important;color:#d3e2e4;font-size:clamp(14px,1.9vh,17px);text-wrap:balance}
.cbfp-stage{position:relative;flex:none;width:100vw;max-width:1000px;height:calc(var(--ph) + 46px);margin-top:clamp(2px,.8vh,14px)}
.cbfp-win{position:absolute;inset:0;overflow:hidden;-webkit-mask-image:linear-gradient(90deg,transparent,#000 16%,#000 84%,transparent);mask-image:linear-gradient(90deg,transparent,#000 16%,#000 84%,transparent)}
.cbfp-strip{position:absolute;top:23px;left:50%;display:flex;height:var(--ph);margin-left:calc(var(--slot)*${-SIDE - 0.5});animation:cbfpReel ${n * SECONDS}s cubic-bezier(.6,0,.2,1) infinite;will-change:transform}
.cbfp-strip i{flex:none;display:grid;place-items:center;width:var(--slot);height:var(--ph)}
.cbfp-strip img{display:block;width:var(--pw);height:var(--ph);object-fit:contain;transform:scale(.84);opacity:.62;animation:cbfpPop ${n * SECONDS}s cubic-bezier(.3,1.5,.5,1) infinite}
.cbfp-frame{position:absolute;left:50%;top:50%;width:calc(var(--pw) + 16px);height:calc(var(--ph) + 14px);transform:translate(-50%,-50%);border:4px solid #00e6e1;border-radius:16px;box-shadow:0 0 30px rgba(0,230,225,.75),inset 0 0 22px rgba(0,230,225,.3);pointer-events:none}
.cbfp-frame:before,.cbfp-frame:after{content:"";position:absolute;left:50%;margin-left:-13px;border:13px solid transparent}
.cbfp-frame:before{top:-12px;border-top:15px solid #00e6e1;border-bottom:0}
.cbfp-frame:after{bottom:-12px;border-bottom:15px solid #00e6e1;border-top:0}
.cbfp .cbfp-go{display:flex;align-items:center;justify-content:center;width:min(360px,100%);min-height:56px;margin-top:clamp(6px,1.2vh,20px);padding:10px 24px;border-radius:999px;background:linear-gradient(180deg,#ffd27e,#ffb65c);color:#2a1600;font:800 20px/1.1 "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;text-decoration:none;box-shadow:0 0 34px rgba(255,182,92,.5),0 5px 0 #a55f10}
.cbfp .cbfp-go:active{transform:translateY(2px);box-shadow:0 0 34px rgba(255,182,92,.5),0 3px 0 #a55f10}
.cbfp .cbfp-on{display:flex;align-items:center;justify-content:center;width:min(360px,100%);min-height:44px;margin-top:14px;padding:8px 24px;border:2px solid #2fb8b3;border-radius:999px;background:rgba(8,20,23,.72);color:#e9fbfb;font:800 16px/1.1 "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif;text-decoration:none}
.cbfp .cbfp-on:active{transform:translateY(1px)}
.cbfp-steps{display:flex;gap:8px;width:100%;max-width:620px;margin-top:clamp(18px,2.8vh,28px)!important;list-style:none}
.cbfp-steps li{flex:1 1 0;display:flex;flex-direction:column;align-items:center;gap:6px;color:#f6faf9;font:800 13.5px/1.2 "Cardbit Outfit","Cardbit Outfit Fallback",system-ui,sans-serif}
.cbfp-steps li b{display:grid;place-items:center;width:26px;height:26px;border:2px solid #00e6e1;border-radius:50%;color:#00e6e1;font-size:13px}
.cbfp-fine{max-width:640px;margin-top:clamp(14px,2.2vh,22px)!important;color:#93a7aa;font-size:12px;line-height:1.45}
/* The cookie box is up to 175 px tall: on a short screen the buttons go above the reel, so they are never under it. */
@media (max-width:350px){.cbfp-top a span{display:none}}
/* Up to 383 px wide the cookie text takes one more line. */
@media (max-width:383px) and (max-height:690px){.cbfp{--ph:clamp(90px,33vh - 118px,330px);--ph:clamp(90px,33svh - 118px,330px)}.cbfp .cbfp-on{margin-top:10px}}
@media (max-height:625px),(max-width:350px) and (max-height:690px){.cbfp-top~*{order:3}.cbfp .cbfp-k,.cbfp .cbfp-h,.cbfp .cbfp-s{order:0}.cbfp .cbfp-go{order:1;margin-top:12px}.cbfp .cbfp-on{order:1}}
@media (max-height:500px){.cbfp .cbfp-k,.cbfp .cbfp-s{display:none}.cbfp .cbfp-go{min-height:50px;margin-top:6px}.cbfp .cbfp-on{margin-top:8px}}
@media (min-width:700px){.cbfp{--ph:clamp(150px,33vh,330px);--ph:clamp(150px,33svh,330px)}.cbfp-top img{width:150px;height:30px}.cbfp-k{font-size:13px}.cbfp-s{max-width:46em}.cbfp-steps li{flex-direction:row;justify-content:center;gap:9px;font-size:15px}}
/* Trustpilot rating (Dec 28 2026): the reel gives up its height, so the buttons stay where they were. On short screens it goes under them. */
.cbfp-tp{flex:none;display:flex;align-items:center;justify-content:center;width:100%;height:24px;margin-top:8px}
@media (max-width:699px) and (min-height:701px){.cbfp.has-tp{--ph:clamp(100px,33vh - 120px,330px);--ph:clamp(100px,33svh - 120px,330px)}}
@media (min-width:700px){.cbfp.has-tp{--ph:clamp(130px,33vh - 32px,330px);--ph:clamp(130px,33svh - 32px,330px)}}
@media (max-width:699px) and (max-height:700px){.cbfp .cbfp-tp{order:2;margin-top:14px}.cbfp .cbfp-steps,.cbfp .cbfp-fine{order:3}}
@keyframes cbfpReel{${reel}}
@keyframes cbfpPop{0%,${pct(0.64 / n)}{transform:none;opacity:1}${pct(1 / n)},${pct(1 - 0.36 / n)}{transform:scale(.84);opacity:.62}to{transform:none;opacity:1}}
@media (prefers-reduced-motion:reduce){.cbfp-strip,.cbfp-strip img{animation:none}.cbfp-strip i:nth-child(${SIDE + 1}) img{transform:none;opacity:1}}
</style>`;
}

/** Runs right after the block, before anything else on the page. A tap that comes before
 *  the sign-in window's script waits for it, and goes to the full sign-in page after four seconds. Inside Facebook and Instagram
 *  the button leaves for the phone's own browser with a friend's code and an email's code this browser had saved (HEAD: so the
 *  request log can count the taps against the arrivals), and the sign-in window opens behind it in case nothing else did.
 *  Continue to Cardbit leaves the normal Home, from its top; a reload keeps it that way, except where the page is being tried out. */
const SCRIPT = `<script>(function(){var d=document,s=d.getElementById("cb-first-pack"),K="cb-first-pack-left",here=location.pathname+location.search;
function left(){if(!s)return;s.remove();s=null;try{sessionStorage.setItem(K,here)}catch(e){}}
try{if(sessionStorage.getItem(K)===here)return left()}catch(e){}
if(s.dataset.preview&&!/(?:^|;\\s*)${AD_COOKIE}=1/.test(d.cookie)){s.remove();return}
var drawn=false,wait=null;function on(){if(!s)return;if(s.dataset.preview||/[?&]free-pack-page=1/.test(here)){s.remove();s=null}else left();scrollTo(0,0)}
addEventListener("cardbit:storefront-rendered",function(){drawn=true;if(wait)on();else if(location.pathname!=="/")left()});
function saved(k,n){try{var v=JSON.parse(localStorage.getItem(k)||"null");return v&&v.code&&Date.now()-v.at<2592e6?"&"+n+"="+v.code:""}catch(e){return""}}
function leave(a,e){var to=a.dataset.away,x=encodeURIComponent(saved("cbRef","ref")+saved("cardbit:promo:v1","promo"))+(window.cardbitChoice||""),plus=function(u){return u.replace(/return_to=[^&#]*/,"$&"+x)},u=plus(a.dataset.url),n=0,go;
try{fetch(u,{method:"HEAD",keepalive:true,redirect:"manual"}).catch(function(){})}catch(z){}
if(to==="chrome"){if(!a.dataset.sent){a.dataset.sent=1;a.href=plus(a.href)}go=a.href}
else{e.preventDefault();go=to==="safari"?u.replace(/^http/,"x-safari-http"):"instagram://extbrowser/?url="+encodeURIComponent(u);if(to==="safari")window.open(go,"_blank");else location.href=go}
setTimeout(function step(){if(window.CardbitSiteAuth)window.CardbitSiteAuth.away({to:to,link:go,returnTo:"${FREE_PACK}"});else if(n++<150)setTimeout(step,100)},700)}
addEventListener("click",function(e){var a=s&&s.contains(e.target)&&e.target.closest("a");if(!a||e.metaKey||e.ctrlKey||e.shiftKey)return;
if(a.dataset.away){e.stopImmediatePropagation();leave(a,e);return}
if("on" in a.dataset){e.preventDefault();e.stopImmediatePropagation();if(drawn)return on();a.textContent="One Moment…";wait=on;setTimeout(function(){if(s)location.href="/"},8000);return}
if(!/^\\/sign-in/.test(a.pathname)||window.CardbitSiteAuth)return;e.preventDefault();e.stopImmediatePropagation();if(a.dataset.wait)return;
a.dataset.wait="1";var was=a.innerHTML,t0=Date.now();if(a.className)a.textContent="One Moment…";
(function ready(){if(window.CardbitSiteAuth){a.innerHTML=was;delete a.dataset.wait;a.click()}else if(Date.now()-t0>4000)location.href=a.href;else setTimeout(ready,60)})()},true)})()</script>`;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The block that goes ahead of the store, and its <head> hints. `slugs` = the packs that can come up, in reel order.
 *  `away`: the browser its button opens from inside an app, on the site at `origin`. `rating`: our Trustpilot business unit, when the
 *  live rating shows above the button (engage/tp-rating.server.ts). */
export function adPackBlock(slugs: string[], search = "", preview = false, away: { to: Away; origin: string } | null = null, rating: string | null = null) {
  const packs = slugs.length ? slugs : REEL_FALLBACK, n = packs.length, wrap = (i: number) => packs[((i % n) + n) % n];
  const srcset = (s: string) => (SMALL.has(s) ? `${fastUrl(`pack-${s}-side.webp`)} 300w, ${fastUrl(`pack-${s}.webp`)} 480w` : "");
  const SIZES = "(min-width: 700px) 180px, 110px";
  const items = Array.from({ length: n + SIDE * 2 + 1 }, (_, k) => {
    const s = wrap(k - SIDE), delay = Math.round((((((k - SIDE) % n) + n) % n) - n) * SECONDS * 100) / 100;
    return `<i><img src="${fastUrl(`pack-${s}.webp`)}"${srcset(s) ? ` srcset="${srcset(s)}" sizes="${SIZES}"` : ""} width="480" height="867" alt="" style="animation-delay:${delay}s"></i>`;
  }).join("");
  const q = new URLSearchParams(search), carry = new URLSearchParams();
  for (const k of TAGS) if (q.get(k)) carry.set(k, q.get(k)!.slice(0, 300));
  const signIn = (to: string) => esc(`/sign-in?return_to=${encodeURIComponent(to)}${carry.size ? `&${carry}` : ""}`);
  let goes = `href="${preview ? "/new-buyer-offers?show=visit" : signIn(FREE_PACK)}"`;
  if (away && !preview) {
    // The browser it opens starts with nothing, so the address it comes back to after signing in carries the ad's tags as well.
    let back = FREE_PACK;
    for (const [k, v] of carry) { const more = `${back}&${k}=${encodeURIComponent(v)}`; if (more.length <= RETURN_MAX) back = more; }
    const url = `${away.origin}/sign-in/app?return_to=${encodeURIComponent(back)}${carry.size ? `&${carry}` : ""}`;
    goes = `${away.to === "chrome" ? `href="${esc(awayLink("chrome", url))}"` : goes} data-away="${away.to}" data-url="${esc(url)}"`;
  }
  const html =
    css(n) +
    `<section class="cbfp${rating ? " has-tp" : ""}" id="cb-first-pack" aria-labelledby="cbfp-h"${preview ? ` data-preview="1"` : ""}>` +
    `<div class="cbfp-top"><img src="${fastUrl("brand-lockup.webp")}" width="400" height="80" alt="cardbit"><a href="${signIn("/")}"><span>Have an Account?</span><b>Sign In</b></a></div>` +
    `<p class="cbfp-k">No Purchase Needed</p><h1 class="cbfp-h" id="cbfp-h"><span>Spin For Your</span><b>Free Pack</b></h1>` +
    `<p class="cbfp-s">Open a Pokémon Pack Online. Keep the Cards, Ship Them Home or Sell Them Back.</p>` +
    `<div class="cbfp-stage" aria-hidden="true"><div class="cbfp-win"><div class="cbfp-strip">${items}</div></div><div class="cbfp-frame"></div></div>` +
    (rating ? `<div class="cbfp-tp" data-cb-rate="star" data-bu="${esc(rating)}"></div>` : "") +
    `<a class="cbfp-go" ${goes}>Get My Free Pack</a><a class="cbfp-on" href="/" data-on>Continue to Cardbit</a>` +
    `<ol class="cbfp-steps"><li><b>1</b>Sign In</li><li><b>2</b>Join Emails and Texts</li><li><b>3</b>Spin and Open</li></ol>` +
    `<p class="cbfp-fine">One Free Pack per Person. Needs Cardbit Email News and Text Alerts (You Can Unsubscribe Any Time and Keep Your Cards). The Pack Is Picked at Random From the Packs on Sale; Premium Packs Like Gold Are Rare. Cards Go Straight to Your Vault: Keep, Ship or Sell Back.</p></section>` +
    SCRIPT;
  const hints = [0, 1, -1].map((i) => `<link rel="preload" as="image" href="${fastUrl(`pack-${wrap(i)}.webp`)}"${srcset(wrap(i)) ? ` imagesrcset="${srcset(wrap(i))}" imagesizes="${SIZES}"` : ""} fetchpriority="high">`).join("\n    ");
  return { html, hints };
}
