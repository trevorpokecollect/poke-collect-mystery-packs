// cardbit.com/holiday (Trevor, Dec 4 2026): Holiday Advent Calendar, 12 Days of Cardbit and the Christmas Eve Mega
// Giveaway on one page. Server-rendered; forms post here and redirect back (refresh never resends). The door reveal
// shows from ?door=N after the redirect and reads the stored claim, so a replay shows the same reward.
// Engines: app/site/promos/holiday.server.ts, app/site/engage/events.server.ts. 404 unless CARDBIT_SITE=on.
import { spinLockOn, unlocked } from "../site/promos/unlock.server";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { clientIp, currentCustomer } from "../site/core/auth.server";
import { takeToken } from "../site/core/guard.server";
import { esc, htmlResponse, simplePage } from "../site/core/simple-page";
import { appNavTags, assetUrl, passTag } from "../site/shell.server";
import { siteChromeHead, siteFooter, siteHeader, walletScript } from "../site/pages.server";
import { gateApi, gatePage } from "../site/waitlist/gate.server";
import { PlayPaused } from "../site/play/limits.server";
import { STATES } from "../giveaway/rules";
import { dealText, seriesView } from "../site/engage/events.server";
import {
  ADVENT_CARD_MIN_DOORS, CATCH_UP_DOOR, HolidayError, MEGA_MAIL_IN_ENTRIES, adventView, joinMega, megaView, openAdventDoor, settleMega,
  type DoorReward, type DoorView,
} from "../site/promos/holiday.server";

const on = () => process.env.CARDBIT_SITE === "on";
/** Local previews only (screenshots): SITE_HOLIDAY_NOW sets the page clock. Ignored on Railway. */
const clock = () => (process.env.SITE_HOLIDAY_NOW && !process.env.RAILWAY_ENVIRONMENT_ID ? new Date(process.env.SITE_HOLIDAY_NOW) : new Date());
const PATH = "/holiday";
const num = (n: number) => n.toLocaleString("en-US");
const TZ = "America/Chicago";
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const PACK_TITLES: Record<string, string> = { cobalt: "Mystery Pack", prism: "Booster Pack", gold: "Gold Pack", ember: "Japanese Pack", amethyst: "Wildcard Pack" };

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

const CSS = `
main{max-width:1080px!important;padding:22px 18px 40px!important}
.hd-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.hd-ico{width:1.1em;height:1.1em;vertical-align:-.18em;flex:none}

/* String lights across the top */
.hd-lights{position:relative;height:34px;margin:0 -6px 4px;overflow:hidden}
.hd-lights:before{content:"";position:absolute;left:0;right:0;top:-16px;height:28px;border-bottom:2px solid #2c3f3b;border-radius:0 0 50% 50%/0 0 100% 100%}
.hd-lights ul{position:relative;display:flex;justify-content:space-between;list-style:none;margin:0;padding:0 8px}
.hd-lights li{width:12px;height:18px;margin-top:var(--y,8px);border-radius:50% 50% 50% 50%/40% 40% 60% 60%;background:var(--c);box-shadow:0 0 12px 2px var(--c);animation:hd-tw 1.6s ease-in-out infinite;animation-delay:var(--d)}
.hd-lights li:before{content:"";display:block;width:6px;height:5px;margin:-4px auto 0;border-radius:2px;background:#3b4b48}
@keyframes hd-tw{50%{opacity:.35;box-shadow:0 0 3px 0 var(--c)}}

/* Hero */
.hd-hero{position:relative;overflow:hidden;display:grid;grid-template-columns:1fr 260px;gap:12px;align-items:end;min-height:300px;padding:30px 30px 0;border-radius:24px;
  background:radial-gradient(420px 300px at 0% 0%,rgba(214,40,57,.42),transparent 70%),radial-gradient(460px 320px at 100% 10%,rgba(28,140,90,.42),transparent 70%),linear-gradient(180deg,#1b1420,#0e1a1c 70%);border:1px solid rgba(255,214,140,.25)}
.hd-hero .txt{position:relative;z-index:3;align-self:center;padding-bottom:40px}
.hd-kick{display:inline-flex;gap:6px;align-items:center;margin:0 0 12px;padding:7px 13px;border-radius:999px;font:800 12px/1 'Cardbit Outfit',sans-serif;letter-spacing:.12em;text-transform:uppercase;color:#ffe2a8;background:rgba(214,40,57,.28);border:1px solid rgba(255,140,140,.45)}
.hd-hero h1{text-align:left;font-size:clamp(2rem,5.2vw,3.3rem);line-height:1.02;margin:0 0 10px;text-shadow:0 4px 30px rgba(214,40,57,.45)}
.hd-hero h1 em{font-style:normal;color:#ffd27a}
.hd-hero p{margin:0 0 16px;color:#e5ecef;font-size:1.08rem}
.hd-count{display:flex;gap:8px;flex-wrap:wrap}
.hd-count a{display:inline-flex;gap:7px;align-items:center;min-height:42px;padding:8px 14px;border-radius:12px;background:rgba(8,16,18,.55);border:1px solid rgba(255,255,255,.14);color:#fff;font:800 .92rem 'Cardbit Outfit',sans-serif;text-decoration:none}
.hd-count a:hover{border-color:#ffd27a}
.hd-count .big{background:linear-gradient(135deg,#e2394a,#a8172a);border-color:rgba(255,190,190,.5)}
.hd-stage{position:relative;z-index:1;height:260px;pointer-events:none}
.hd-latch{position:absolute;left:50%;bottom:24px;width:170px;transform:translateX(-50%);filter:drop-shadow(0 16px 30px rgba(0,0,0,.5))}
.hd-latch img{display:block;width:100%;height:auto}
.hd-latch svg.hat{position:absolute;left:22.5%;top:-24%;width:58%;transform:rotate(-6deg);transform-origin:40% 80%}
.hd-gifts{position:absolute;bottom:14px;left:0;right:0;display:flex;justify-content:space-between;align-items:flex-end;pointer-events:none}
.hd-tree{position:absolute;right:-6px;bottom:18px;width:96px}
.hd-ground{position:absolute;left:0;right:0;bottom:0;height:44px;z-index:1;background:radial-gradient(60% 120% at 20% 100%,#eef7fb 60%,transparent 61%),radial-gradient(70% 120% at 80% 100%,#e3f0f5 60%,transparent 61%);opacity:.95}
.hd-snow{position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:1}
.hd-snow i{position:absolute;top:-10px;width:6px;height:6px;border-radius:50%;background:#fff;opacity:.75;animation:hd-fall linear infinite}
@keyframes hd-fall{to{transform:translateY(340px) translateX(24px);opacity:.1}}

/* Section headings */
.hd-sec{margin-top:34px;scroll-margin-top:90px}
.hd-sec>h2{display:flex;gap:10px;align-items:center;font:800 clamp(1.4rem,3vw,1.8rem)/1.15 'Cardbit Outfit',sans-serif;margin:0 0 4px}
.hd-sec>h2 .hd-ico{width:1.25em;height:1.25em}
.hd-sub{margin:0 0 16px;color:#b8c7ca}
.hd-prog{display:flex;align-items:center;gap:12px;margin:0 0 16px;padding:12px 14px;border-radius:14px;background:#10191b;border:1px solid #2a3a3c}
.hd-prog .bar{flex:1;height:12px;border-radius:99px;background:#1c2a2c;overflow:hidden}
.hd-prog .bar i{display:block;height:100%;border-radius:99px;background:repeating-linear-gradient(-45deg,#e2394a 0 10px,#fff 10px 14px)}
.hd-prog b{font:800 .95rem 'Cardbit Outfit',sans-serif;white-space:nowrap}
.hd-prog.done .bar i{background:repeating-linear-gradient(-45deg,#1fa36a 0 10px,#fff 10px 14px)}
.hd-soon{display:inline-flex;gap:8px;align-items:center;margin:0 0 14px;padding:9px 14px;border-radius:12px;background:rgba(255,190,90,.1);border:1px solid rgba(255,190,90,.4);color:#ffd9a0;font:800 .92rem 'Cardbit Outfit',sans-serif}

/* Advent gift boxes */
.hd-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(128px,1fr));gap:14px;list-style:none;margin:0;padding:0}
.hd-door{position:relative;display:flex;flex-direction:column;align-items:center;text-align:center;gap:8px}
.hd-box{position:relative;width:100%;aspect-ratio:1/0.92;border-radius:14px;background:var(--g);box-shadow:inset 0 -10px 0 rgba(0,0,0,.18),0 8px 20px rgba(0,0,0,.35);display:grid;place-items:center;overflow:visible}
.hd-box:before{content:"";position:absolute;inset:0;border-radius:14px;background:linear-gradient(90deg,transparent 43%,var(--rb) 43% 57%,transparent 57%),linear-gradient(180deg,transparent 30%,var(--rb) 30% 42%,transparent 42%)}
.hd-box .bow{position:absolute;top:-14px;left:50%;width:44px;height:24px;transform:translateX(-50%)}
.hd-box .num{position:relative;z-index:1;display:grid;place-items:center;width:52px;height:52px;margin-top:10px;border-radius:50%;background:#fffaf0;color:#1a1f2b;font:800 1.45rem/1 'Cardbit Outfit',sans-serif;box-shadow:0 3px 0 rgba(0,0,0,.2)}
.hd-door.c0{--g:linear-gradient(160deg,#e2394a,#a3172a);--rb:#ffd27a}
.hd-door.c1{--g:linear-gradient(160deg,#21a36c,#0f6b45);--rb:#f4f1e8}
.hd-door.c2{--g:linear-gradient(160deg,#f2c35c,#c58a1f);--rb:#c8202f}
.hd-door.c3{--g:linear-gradient(160deg,#f4f1e8,#cfd8dc);--rb:#e2394a}
.hd-door.c4{--g:linear-gradient(160deg,#1fc3c0,#0b7f84);--rb:#fffaf0}
.hd-wd{font:800 .72rem 'Cardbit Outfit',sans-serif;letter-spacing:.1em;text-transform:uppercase;color:#93a4a7}
.hd-get{display:flex;flex-wrap:wrap;justify-content:center;gap:4px}
.hd-chip{display:inline-flex;gap:4px;align-items:center;padding:4px 8px;border-radius:999px;background:#13221f;border:1px solid #2b4440;font:800 .78rem/1 'Cardbit Outfit',sans-serif;color:#eaf6f2;white-space:nowrap}
.hd-chip.g{color:#ffd27a;border-color:rgba(255,210,122,.45);background:rgba(255,210,122,.08)}
.hd-door.big .hd-wd{color:#ffd27a}
.hd-door.open .hd-box{animation:hd-wiggle 2.4s ease-in-out infinite;box-shadow:0 0 0 3px #ffd27a,0 0 30px rgba(255,210,122,.55),inset 0 -10px 0 rgba(0,0,0,.18)}
@keyframes hd-wiggle{0%,80%,100%{transform:rotate(0)}85%{transform:rotate(-4deg)}90%{transform:rotate(4deg)}95%{transform:rotate(-2deg)}}
.hd-door.opened .hd-box{background:#13201e;box-shadow:inset 0 0 0 2px #2c7a5c}
.hd-door.opened .hd-box:before,.hd-door.opened .bow{display:none}
.hd-door.opened .num{background:#1fa36a;color:#fff}
.hd-door.locked .hd-box{filter:saturate(.9) brightness(.88)}
.hd-door.missed .hd-box{filter:saturate(.2) brightness(.55)}
.hd-door.missed .num{text-decoration:line-through}
.hd-door.missed .hd-get{opacity:.6}
.hd-door .flag{position:absolute;top:8px;right:8px;z-index:2;padding:3px 7px;border-radius:999px;font:800 .62rem 'Cardbit Outfit',sans-serif;letter-spacing:.06em;text-transform:uppercase;background:#0d1617;color:#ffd27a;border:1px solid rgba(255,210,122,.5)}
.hd-door.xmas{grid-column:span 2}
.hd-door.xmas .hd-box{aspect-ratio:auto;height:calc(100% - 0px);min-height:118px}
.hd-door form{margin:0;width:100%}
.hd-open{display:grid;place-items:center;width:100%;min-height:44px;border:0;border-radius:10px;background:linear-gradient(135deg,#ffd27a,#f0a637);color:#2a1606;font:800 .98rem 'Cardbit Outfit',sans-serif;cursor:pointer;text-decoration:none}
.hd-open:hover{filter:brightness(1.07)}.hd-open:active{transform:scale(.97)}

/* 12 Days ornaments */
.hd-garland{position:relative;margin:0 0 16px;padding:22px 4px 4px}
.hd-garland:before{content:"";position:absolute;left:0;right:0;top:0;height:24px;border-bottom:2px solid #3a5a3f;border-radius:0 0 50% 50%/0 0 100% 100%}
.hd-garland ol{position:relative;display:grid;grid-template-columns:repeat(12,1fr);gap:4px;list-style:none;margin:0;padding:0}
.hd-orn{display:flex;flex-direction:column;align-items:center;gap:6px;margin-top:var(--y,0)}
.hd-orn .cap{width:12px;height:8px;border-radius:2px 2px 0 0;background:linear-gradient(#d9d9d9,#8f8f8f)}
.hd-orn .ball{display:grid;place-items:center;width:clamp(34px,6vw,56px);aspect-ratio:1;margin-top:-2px;border-radius:50%;background:radial-gradient(circle at 32% 28%,rgba(255,255,255,.75) 0 8%,transparent 26%),var(--c);box-shadow:0 6px 14px rgba(0,0,0,.35);color:#fff;font:800 clamp(.8rem,1.6vw,1.05rem)/1 'Cardbit Outfit',sans-serif;text-shadow:0 1px 2px rgba(0,0,0,.5)}
.hd-orn .lbl{font:800 .66rem/1.15 'Cardbit Outfit',sans-serif;color:#a7b6b9;text-align:center;max-width:9ch}
.hd-orn.ended{opacity:.4}
.hd-orn.live .ball{box-shadow:0 0 0 3px #fff,0 0 26px 6px var(--c)}
.hd-orn.live .lbl{color:#fff}
.hd-today{display:grid;grid-template-columns:auto 1fr auto;gap:16px;align-items:center;padding:18px 20px;border-radius:18px;background:radial-gradient(380px 200px at 0% 50%,rgba(31,163,106,.35),transparent),#0f1a19;border:1px solid rgba(80,200,140,.45)}
.hd-today .g{width:58px;height:58px}
.hd-today small{font:800 .75rem 'Cardbit Outfit',sans-serif;letter-spacing:.1em;text-transform:uppercase;color:#8be3b6}
.hd-today .t{margin:2px 0 0;font:800 clamp(1.15rem,2.6vw,1.45rem)/1.2 'Cardbit Outfit',sans-serif}
.hd-today .nx{margin:4px 0 0;color:#a7b6b9;font-size:.88rem}

/* Mega Giveaway */
.hd-cols{display:grid;grid-template-columns:1.25fr 1fr;gap:16px;align-items:stretch}
.hd-mega{position:relative;overflow:hidden;padding:24px 22px 22px;border-radius:20px;text-align:center;background:radial-gradient(400px 240px at 50% 0%,rgba(255,210,122,.25),transparent),linear-gradient(160deg,#2a1218,#13191b 70%);border:1px solid rgba(255,210,122,.45)}
.hd-mega:before,.hd-mega:after{content:"";position:absolute;background:linear-gradient(#e2394a,#a3172a);opacity:.9}
.hd-mega:before{top:0;bottom:0;left:22px;width:16px}
.hd-mega:after{left:0;right:0;top:22px;height:16px}
.hd-mega>*{position:relative;z-index:1}
.hd-mega .when{display:inline-block;padding:6px 12px;border-radius:999px;background:#0d1415;border:1px solid rgba(255,210,122,.4);color:#ffe2a8;font:800 .82rem 'Cardbit Outfit',sans-serif}
.hd-big{margin:14px 0 2px;font:800 clamp(2.6rem,7vw,3.8rem)/1 'Cardbit Outfit',sans-serif;color:#ffd27a;text-shadow:0 6px 30px rgba(255,190,90,.35)}
.hd-big+span{display:block;font:800 1rem 'Cardbit Outfit',sans-serif;color:#fff}
.hd-plus{margin:10px 0 16px;color:#e5ecef}
.hd-ways{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.hd-ways div{padding:12px 6px;border-radius:12px;background:rgba(8,14,15,.7);border:1px solid #2c3a3c}
.hd-ways b{display:block;margin:4px 0 2px;font:800 1.15rem 'Cardbit Outfit',sans-serif;color:#fff}
.hd-ways span{font-size:.74rem;color:#a7b6b9;line-height:1.25;display:block}
.hd-ways .hd-ico{width:26px;height:26px}
.hd-card{padding:20px;border-radius:20px;background:#0f171a;border:1px solid #2b4448;display:flex;flex-direction:column;gap:10px}
.hd-card h3{font:800 1.2rem/1.2 'Cardbit Outfit',sans-serif;margin:0}
.hd-total{font:800 3rem/1 'Cardbit Outfit',sans-serif;color:#fff}
.hd-total small{display:block;margin-top:4px;font-size:.85rem;color:#a7b6b9}
.hd-in{display:inline-flex;gap:6px;align-items:center;align-self:flex-start;padding:7px 12px;border-radius:999px;background:rgba(31,163,106,.15);border:1px solid rgba(80,200,140,.5);color:#9ff0c4;font:800 .9rem 'Cardbit Outfit',sans-serif}
.hd-join{display:grid;grid-template-columns:1fr auto;gap:10px;align-items:end}
.hd-join label{margin:0 0 6px}
.hd-age{display:flex;gap:10px;align-items:flex-start;font-weight:400;color:#d3dbe0;font-size:.9rem}
.hd-age input{width:20px;height:20px;min-height:0;margin-top:1px;flex:none;accent-color:#e2394a}
.hd-btn{display:inline-flex;align-items:center;justify-content:center;min-height:46px;padding:10px 18px;border:0;border-radius:10px;background:#00e6e1;color:#092022;font:800 1rem 'Cardbit Outfit',sans-serif;text-decoration:none;cursor:pointer}
.hd-btn.red{background:linear-gradient(135deg,#ee4a5a,#b01d30);color:#fff}
.hd-btn.gold{background:linear-gradient(135deg,#ffd27a,#f0a637);color:#2a1606}

/* Fine print */
.hd-fine{margin:30px 0 0;border-radius:14px;background:#0d1416;border:1px solid #233236}
.hd-fine summary{cursor:pointer;padding:14px 16px;font:800 .95rem 'Cardbit Outfit',sans-serif;color:#cfdadc}
.hd-fine ul{margin:0;padding:0 18px 16px 34px;color:#9fb0b3;font-size:.86rem;line-height:1.6}
.hd-hash{font:12px ui-monospace,monospace;color:#7f9093;word-break:break-all}

/* Door reveal */
.hd-reveal{position:fixed;inset:0;z-index:80;display:grid;place-items:center;padding:16px;background:rgba(4,10,12,.8);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}
.hd-rbox{position:relative;width:min(420px,100%);padding:30px 22px 20px;border-radius:22px;text-align:center;background:radial-gradient(300px 200px at 50% 0%,rgba(255,210,122,.3),transparent),linear-gradient(170deg,#2a1218,#111c1f 60%);border:1px solid rgba(255,210,122,.55);box-shadow:0 30px 90px #000c;animation:hd-pop .55s cubic-bezier(.2,1.4,.4,1)}
@keyframes hd-pop{from{transform:scale(.6) rotate(-6deg);opacity:0}}
.hd-rbox .hd-latch{position:relative;left:auto;bottom:auto;transform:none;width:120px;margin:-84px auto 6px}
.hd-rbox h2{font:800 1.6rem/1.2 'Cardbit Outfit',sans-serif;margin:4px 0 12px}
.hd-confetti{position:absolute;inset:0;overflow:hidden;border-radius:22px;pointer-events:none}
.hd-confetti i{position:absolute;top:-12px;width:8px;height:12px;border-radius:2px;background:var(--c);animation:hd-conf 2.2s ease-in forwards;animation-delay:var(--d)}
@keyframes hd-conf{to{transform:translateY(520px) rotate(540deg);opacity:0}}
.hd-gets{list-style:none;margin:0 0 14px;padding:0;display:grid;gap:8px}
.hd-gets li{padding:12px;border-radius:12px;background:rgba(8,14,15,.75);border:1px solid #3a3a2c;font:800 1.1rem 'Cardbit Outfit',sans-serif}
.hd-gets li.c{color:#ffd27a}
.hd-gets img{display:block;width:150px;margin:6px auto;border-radius:8px}
.hd-err{margin:14px 0 0}

@media (max-width:820px){
  .hd-hero{grid-template-columns:1fr;padding:22px 18px 0;min-height:0}
  .hd-hero .txt{padding-bottom:0}
  .hd-stage{height:190px}
  .hd-latch{width:120px;bottom:20px}
  .hd-tree{width:70px}
  .hd-cols{grid-template-columns:1fr}
  .hd-grid{grid-template-columns:repeat(3,1fr);gap:12px}
  .hd-garland ol{grid-template-columns:repeat(6,1fr);row-gap:14px}
  .hd-orn{margin-top:0!important}
  .hd-today{grid-template-columns:auto 1fr}
  .hd-today .hd-btn{grid-column:1/-1}
  .hd-ways{grid-template-columns:repeat(3,1fr)}
  .hd-join{grid-template-columns:1fr}
}
@media (max-width:520px){
  .hd-hero h1{font-size:1.9rem}
  .hd-count{gap:6px}.hd-count a{min-height:38px;padding:7px 11px;font-size:.84rem}
  .hd-stage{height:170px;margin-top:26px}
  .hd-latch{width:104px}
  .hd-tree{width:58px}
  .hd-grid{gap:10px 8px}
  .hd-door{gap:5px}
  .hd-box .num{width:38px;height:38px;font-size:1.1rem;margin-top:6px}
  .hd-box .bow{width:34px;height:19px;top:-11px}
  .hd-wd{font-size:.62rem;letter-spacing:.06em}
  .hd-chip{padding:3px 6px;font-size:.68rem}
  .hd-door .flag{top:5px;right:5px;font-size:.55rem;padding:2px 5px}
  .hd-door.xmas{grid-column:1/-1}
  .hd-door.xmas .hd-box{min-height:96px}
  .hd-open{min-height:40px;font-size:.88rem}
  .hd-garland ol{grid-template-columns:repeat(4,1fr)}
}
@media (prefers-reduced-motion:reduce){.hd-snow,.hd-confetti{display:none}.hd-lights li,.hd-door.open .hd-box,.hd-rbox{animation:none}}
`;

// Inline art (no emoji fonts needed).
const SVG = {
  gift: (c = "#e2394a", r = "#ffd27a") => `<svg class="hd-ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="9" width="18" height="12" rx="2" fill="${c}"/><rect x="2" y="6.5" width="20" height="4" rx="1.2" fill="${c}" opacity=".85"/><rect x="10.5" y="6.5" width="3" height="14.5" fill="${r}"/><path d="M12 6.5C9 2 5.5 4 7.5 6.5ZM12 6.5c3-4.5 6.5-2.5 4.5 0Z" fill="${r}"/></svg>`,
  tree: () => `<svg class="hd-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l3.5 5H14l4 5h-2l4.5 6h-17L8 12H6l4-5H8.5z" fill="#1fa36a"/><rect x="10.5" y="18" width="3" height="4" fill="#8a5a2b"/><circle cx="10" cy="11" r="1" fill="#ffd27a"/><circle cx="14" cy="14.5" r="1" fill="#e2394a"/><circle cx="9" cy="16" r="1" fill="#00e6e1"/></svg>`,
  star: () => `<svg class="hd-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6 6.6.8-4.9 4.6 1.3 6.6L12 17.3 6.1 20.5l1.3-6.6L2.5 9.3l6.6-.8z" fill="#ffd27a"/></svg>`,
  coin: () => `<svg class="hd-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" fill="#00e6e1"/><circle cx="12" cy="12" r="7" fill="none" stroke="#0a3a3b" stroke-width="1.4"/><text x="12" y="16.2" text-anchor="middle" font-size="11" font-weight="800" fill="#0a2a2b" font-family="Arial">B</text></svg>`,
  mail: () => `<svg class="hd-ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="2" fill="#f4f1e8"/><path d="M3 6l9 7 9-7" fill="none" stroke="#e2394a" stroke-width="1.8"/></svg>`,
  bow: () => `<svg class="bow" viewBox="0 0 44 24" aria-hidden="true"><path d="M22 14C14 2 2 4 6 14c3 7 12 3 16 0zm0 0c8-12 20-10 16 0-3 7-12 3-16 0z" fill="var(--rb)"/><circle cx="22" cy="14" r="4.5" fill="var(--rb)" stroke="rgba(0,0,0,.2)"/></svg>`,
  hat: () => `<svg class="hat" viewBox="0 0 100 70" aria-hidden="true"><path d="M14 52C22 22 48 6 72 12c10 3 14 14 16 24-8-8-16-10-22-6 4 6 6 14 6 22z" fill="#d62839"/><path d="M60 14c8-2 16 4 20 14" fill="none" stroke="#a3172a" stroke-width="3" opacity=".5"/><rect x="6" y="48" width="74" height="16" rx="8" fill="#f8f8f4"/><circle cx="88" cy="40" r="9" fill="#f8f8f4"/></svg>`,
  bigTree: () => `<svg class="hd-tree" viewBox="0 0 100 150" aria-hidden="true"><path d="M50 4l6 12h-12z" fill="#ffd27a"/><path d="M50 14l22 30H60l26 34H72l28 38H0l28-38H14l26-34H28z" fill="#178a59"/><path d="M50 14l22 30H60l26 34H72l28 38H50z" fill="#0f6b45" opacity=".55"/><rect x="43" y="116" width="14" height="22" fill="#7a4a22"/><circle cx="40" cy="50" r="4" fill="#e2394a"/><circle cx="60" cy="66" r="4" fill="#ffd27a"/><circle cx="34" cy="86" r="4" fill="#00e6e1"/><circle cx="66" cy="96" r="4" fill="#e2394a"/><circle cx="48" cy="104" r="4" fill="#ffd27a"/><circle cx="56" cy="38" r="3" fill="#00e6e1"/></svg>`,
};
const LIGHT_COLORS = ["#ff4d5e", "#ffd27a", "#2fd47f", "#38e6e1", "#ff8a3d"];
const lights = () => `<div class="hd-lights" aria-hidden="true"><ul>${Array.from({ length: 22 }, (_, i) => `<li style="--c:${LIGHT_COLORS[i % 5]};--d:-${(i * 0.37) % 1.6}s;--y:${8 + Math.round(10 * Math.sin((i / 21) * Math.PI))}px"></li>`).join("")}</ul></div>`;
const snow = () => `<div class="hd-snow" aria-hidden="true">${Array.from({ length: 30 }, (_, i) => `<i style="left:${(i * 37) % 100}%;animation-duration:${6 + (i % 5)}s;animation-delay:-${(i * 1.3) % 8}s;transform:scale(${0.5 + (i % 4) * 0.25})"></i>`).join("")}</div>`;
// Hero Latch takes its size from the CSS (phones shrink it); only the reveal box passes a fixed width.
const latch = (w?: number) =>
  `<div class="hd-latch"${w ? ` style="width:${w}px"` : ""}><img alt="" src="${assetUrl("cardbit-latch-cheer.webp")}" width="${w ?? 170}">${SVG.hat()}</div>`;
const confetti = () => `<div class="hd-confetti" aria-hidden="true">${Array.from({ length: 26 }, (_, i) => `<i style="left:${(i * 41) % 100}%;--c:${LIGHT_COLORS[i % 5]};--d:${(i % 9) * 0.08}s"></i>`).join("")}</div>`;

/** Short reward chips for a door (no sentences). */
const rewardChips = (r: DoorReward) => {
  if (r.card) return `<span class="hd-chip g">${SVG.gift("#ffd27a", "#e2394a")} Real Card</span>`;
  const c: string[] = [];
  if (r.bits) c.push(`<span class="hd-chip g">${num(r.bits)} Cardbits</span>`);
  if (r.sparks) c.push(`<span class="hd-chip">${num(r.sparks)} Sparks</span>`);
  if (r.xp) c.push(`<span class="hd-chip">${num(r.xp)} XP</span>`);
  return c.join("");
};

function gotList(d: DoorView) {
  const g = d.got!;
  const li: string[] = [];
  if (g.card) li.push(`<li class="c">${g.card.imageUrl ? `<img alt="" src="${esc(g.card.imageUrl)}" width="150">` : ""}${esc(g.card.title)}<br><span style="font-size:.85rem;color:#9ff6f3">In Your Vault</span></li>`);
  if (g.bits) li.push(`<li>+${num(g.bits)} Bonus Cardbits</li>`);
  if (g.sparks) li.push(`<li>+${num(g.sparks)} Sparks</li>`);
  if (g.xp) li.push(`<li>+${num(g.xp)} XP</li>`);
  if (g.entries) li.push(`<li>+${num(g.entries)} Mega Giveaway Entries</li>`);
  return li.join("");
}

function doorTile(d: DoorView, signedIn: boolean) {
  const isCatch = d.door === CATCH_UP_DOOR;
  const wd = isCatch ? "" : WD[new Date(d.day + "T12:00:00Z").getUTCDay()];
  const big = !isCatch && (wd === "Sat" || wd === "Sun" || d.door === 24);
  const color = d.door === 25 || d.door === 24 ? "c2" : isCatch ? "c4" : `c${d.door % 4}`;
  const cls = ["hd-door", color, d.state, big ? "big" : "", d.door === 25 ? "xmas" : ""].filter(Boolean).join(" ");
  const label = isCatch ? "Bonus Door" : `Door ${d.door}`;
  const flag = d.door === 25 ? "Dec 25" : d.door === 24 ? "Eve" : big ? "Big" : isCatch ? "Bonus" : "";
  const when = isCatch ? "Any Day Dec 7–13" : d.door === 25 ? "Christmas Day" : `${wd} · Dec ${d.door}`;
  const got = d.state === "opened" && d.got ? (d.got.card ? `<span class="hd-chip g">${esc(d.got.card.title)}</span>` : rewardChips({ bits: d.got.bits, sparks: d.got.sparks, xp: d.got.xp })) : rewardChips(d.reward);
  const status = d.state === "opened" ? "✓ Opened" : d.state === "missed" ? "Missed" : d.state === "open" ? "Open Today" : "Locked";
  const btn = d.state !== "open"
    ? ""
    : signedIn
      ? `<form method="post"><input type="hidden" name="op" value="open"><input type="hidden" name="door" value="${d.door}"><button class="hd-open">Open</button></form>`
      : `<a class="hd-open" href="/sign-in?return_to=${encodeURIComponent(PATH)}">Sign In to Open</a>`;
  return `<li class="${cls}" aria-label="${esc(`${label}, ${when}, ${status}`)}">${flag ? `<span class="flag">${flag}</span>` : ""}<div class="hd-box">${SVG.bow()}<span class="num">${d.state === "opened" ? "✓" : isCatch ? "★" : d.door}</span></div><span class="hd-wd">${esc(when)}</span><span class="hd-get">${got}</span>${btn}</li>`;
}

const ORN = ["#e2394a", "#1fa36a", "#f0a637", "#1fc3c0", "#b04ad6", "#e2394a", "#1fa36a", "#f0a637", "#1fc3c0", "#b04ad6", "#e2394a", "#f0a637"];
const shortDeal = (t: string) => t.replace(/^Day \d+: /, "").replace(/ Day$/, "");

async function render(request: Request, err?: string, status = 200) {
  const url = new URL(request.url);
  const customer = await currentCustomer(db, request);
  const now = clock();
  await settleMega(db, () => now).catch((e) => console.error("[holiday] mega settle", e));
  const [advent, mega, deals] = await Promise.all([adventView(db, customer?.id ?? null, now), megaView(db, customer?.id ?? null, now), seriesView(db, undefined, now)]);
  const doorParam = url.searchParams.get("door");
  const shownDoor = doorParam != null && /^\d{1,2}$/.test(doorParam) ? Number(doorParam) : -1;
  const revealDoor = [advent.catchUp, ...advent.doors].find((d) => d.door === shownDoor && d.got);
  const xmas = Date.UTC(2026, 11, 25, 6);
  const daysLeft = Math.max(0, Math.ceil((xmas - now.getTime()) / 86_400_000));

  const need = Math.max(0, ADVENT_CARD_MIN_DOORS - advent.opened);
  const prog = customer
    ? `<div class="hd-prog${advent.cardQualified ? " done" : ""}"><b>${advent.opened} Opened</b><div class="bar" role="progressbar" aria-label="Doors toward the Door 25 card" aria-valuemin="0" aria-valuemax="${ADVENT_CARD_MIN_DOORS}" aria-valuenow="${Math.min(advent.opened, ADVENT_CARD_MIN_DOORS)}"><i style="width:${Math.min(100, (advent.opened / ADVENT_CARD_MIN_DOORS) * 100)}%"></i></div><b>${advent.cardQualified ? "Door 25 Card Unlocked!" : `${need} More for a Real Card`}</b></div>`
    : "";
  const adventSec = `<section class="hd-sec" id="advent" aria-labelledby="hd-advent">
    <h2 id="hd-advent">${SVG.gift()} Holiday Advent Calendar</h2>
    <p class="hd-sub">One gift a day. Open ${ADVENT_CARD_MIN_DOORS} and Latch leaves you a real card on Christmas Day.</p>
    ${advent.on ? "" : `<p class="hd-soon">${SVG.star()} Opens Monday, Dec 7</p>`}${prog}
    <ul class="hd-grid">${doorTile(advent.catchUp, !!customer)}${advent.doors.map((d) => doorTile(d, !!customer)).join("")}</ul>
  </section>`;

  const live = deals.find((d) => d.live && !d.ended && d.kind !== "double_sparks") ?? deals.find((d) => d.live && !d.ended);
  const dealDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: TZ, day: "numeric" });
  const byDay = new Map<string, typeof deals>();
  for (const d of deals) { const k = dealDay(d.startsAt); byDay.set(k, [...(byDay.get(k) ?? []), d]); }
  const days = Array.from({ length: 12 }, (_, i) => String(14 + i));
  const nextDeal = deals.find((d) => !d.live && !d.ended && d.kind !== "double_sparks");
  const ornaments = days.map((day, i) => {
    const ds = byDay.get(day) ?? [];
    const st = ds.some((d) => d.live && !d.ended) ? "live" : ds.length && ds.every((d) => d.ended) ? "ended" : "";
    const main = ds.find((d) => d.kind !== "double_sparks") ?? ds[0];
    const y = Math.round(14 * Math.sin((i / 11) * Math.PI));
    return `<li class="hd-orn ${st}" style="--c:${ORN[i]};--y:${y}px"><span class="cap"></span><span class="ball">${day}</span><span class="lbl">${main ? esc(shortDeal(main.title)) : "Surprise"}</span><span class="hd-sr">Dec ${day}${st === "live" ? ", today" : ""}</span></li>`;
  }).join("");
  const dealHref = (k: string) => (k === "free_shipping" ? "/vault" : k === "spark_shop_off" ? "/sparks" : k === "spin_sparks" ? "/rewards" : k === "sellback_bonus" ? "/vault" : "/packs");
  const dealCta = (k: string) => (k === "free_shipping" ? "Ship Cards" : k === "spark_shop_off" ? "Spark Shop" : k === "spin_sparks" ? "Spin Now" : "Open Packs");
  const dealsSec = `<section class="hd-sec" id="twelve" aria-labelledby="hd-deals">
    <h2 id="hd-deals">${SVG.tree()} 12 Days of Cardbit</h2>
    <p class="hd-sub">A new deal every day, Dec 14–25.</p>
    <div class="hd-garland"><ol>${ornaments}</ol></div>
    <div class="hd-today" role="status">${SVG.gift("#1fa36a", "#ffd27a").replace('class="hd-ico"', 'class="g"')}
      <div><small>${live ? "Today's Deal" : "Starts Monday, Dec 14"}</small><p class="t">${live ? esc(dealText(live, live.packId ? PACK_TITLES[live.packId] : null)) : nextDeal ? esc(dealText(nextDeal, nextDeal.packId ? PACK_TITLES[nextDeal.packId] : null)) : "12 Deals, 12 Days"}</p>${live && nextDeal ? `<p class="nx">Tomorrow: ${esc(shortDeal(nextDeal.title))}</p>` : ""}</div>
      ${live ? `<a class="hd-btn gold" href="${dealHref(live.kind)}">${dealCta(live.kind)}</a>` : ""}
    </div>
  </section>`;

  const total = mega.prizes.reduce((a, b) => a + b, 0);
  const joinForm = `<form method="post" class="hd-join-f"><input type="hidden" name="op" value="join">
    <div class="hd-join"><div><label for="hd-state">Your State</label><select id="hd-state" name="state" required><option value="">Choose…</option>${STATES.map((s) => `<option>${s}</option>`).join("")}</select></div><button class="hd-btn red">Join</button></div>
    <label class="hd-age" style="margin-top:10px"><input type="checkbox" name="age" value="on" required> I'm 18 or older and live in the US.</label></form>`;
  const side = mega.drawn
    ? `<div class="hd-card" role="status"><h3>Winners Drawn</h3><p>${mega.youWon ? `You won ${num(mega.youWon)} Cardbits! They're in your balance.` : "Winners were notified on Cardbit and by email. Happy Holidays!"}</p></div>`
    : customer
      ? `<div class="hd-card"><h3>Your Entries</h3><div class="hd-total">${num(mega.entries)}<small>${num(mega.byKind.advent ?? 0)} from doors · ${num(mega.byKind.purchase ?? 0)} from top-ups · ${num((mega.byKind["12days"] ?? 0) + (mega.byKind["mail-in"] ?? 0))} other</small></div>
         ${mega.joined ? `<span class="hd-in">✓ You're In</span>` : mega.on ? joinForm : ""}${mega.held ? `<p class="hd-sub" style="margin:0">Your entries are under review. Email Support@cardbit.com.</p>` : ""}</div>`
      : `<div class="hd-card"><h3>Get in on It</h3><p class="hd-sub" style="margin:0">Sign in, open doors and join to collect entries.</p><a class="hd-btn red" href="/sign-in?return_to=${encodeURIComponent(PATH)}">Sign In</a></div>`;
  const megaSec = `<section class="hd-sec" id="mega" aria-labelledby="hd-mega">
    <h2 id="hd-mega">${SVG.star()} Christmas Eve Mega Giveaway</h2>
    <p class="hd-sub">${mega.prizes.length} winners · ${num(total)} Cardbits · No purchase necessary.</p>
    <div class="hd-cols">
      <div class="hd-mega">
        <span class="when">Drawing Thu, Dec 24 · 8 PM CT</span>
        <p class="hd-big">${num(mega.prizes[0])}</p><span>Cardbits Grand Prize</span>
        ${mega.prizes.length > 1 ? `<p class="hd-plus">+ ${mega.prizes.length - 1} prizes of ${num(mega.prizes[1])} Cardbits</p>` : ""}
        <div class="hd-ways">
          <div>${SVG.gift()}<b>10</b><span>per Advent door</span></div>
          <div>${SVG.coin()}<b>1</b><span>per 100 Cardbits topped up</span></div>
          <div>${SVG.tree()}<b>Bonus</b><span>on 12 Days deal days</span></div>
        </div>
      </div>
      ${side}
    </div>
  </section>`;

  const reveal = revealDoor
    ? `<div class="hd-reveal" id="hd-reveal" role="dialog" aria-modal="true" aria-labelledby="hd-rt"><div class="hd-rbox">${confetti()}${latch(120)}<h2 id="hd-rt">${revealDoor.door === CATCH_UP_DOOR ? "Bonus Door Opened!" : `Door ${revealDoor.door} Opened!`}</h2><ul class="hd-gets">${gotList(revealDoor)}</ul><a class="hd-btn gold" href="${PATH}" id="hd-close" style="width:100%" autofocus>Happy Holidays!</a></div></div>`
    : "";

  return htmlResponse(
    simplePage(
      "Holiday Event",
      `<style>${CSS}</style>
      ${lights()}
      <div class="hd-hero">${snow()}
        <div class="txt"><span class="hd-kick">${SVG.star()} Dec 7–25</span><h1>Latch's <em>Holiday</em> Countdown</h1><p>A gift every day until Christmas.</p>
          <div class="hd-count"><a class="big" href="#advent">${daysLeft > 0 ? `${daysLeft} Days to Christmas` : "Happy Holidays!"}</a><a href="#advent">${SVG.gift()} Advent</a><a href="#twelve">${SVG.tree()} 12 Days</a><a href="#mega">${SVG.star()} Mega Giveaway</a></div></div>
        <div class="hd-stage" aria-hidden="true">${SVG.bigTree()}${latch()}<div class="hd-gifts"><span style="width:46px;margin-left:8px">${SVG.gift().replace('class="hd-ico"', 'style="width:46px;height:46px"')}</span><span style="width:34px;margin-right:84px">${SVG.gift("#1fa36a", "#f4f1e8").replace('class="hd-ico"', 'style="width:34px;height:34px"')}</span></div></div>
        <div class="hd-ground"></div>
      </div>
      ${err ? `<p class="err hd-err" role="alert">${esc(err)}</p>` : ""}
      ${adventSec}${dealsSec}${megaSec}
      <details class="hd-fine"><summary>Rules &amp; Fine Print</summary><ul>
        <li>For signed-in collectors 18+ in the US. One account per person. Each door allows 3 accounts per internet connection.</li>
        <li>Doors open at 12:00 AM Central and lock at 11:59 PM. A missed door can't be reopened. The Bonus Door can be opened on any one day Dec 7–13.</li>
        <li>Door rewards are fixed. The Door 25 card is picked at random from the Advent card pool. If the pool is empty, or you opened fewer than ${ADVENT_CARD_MIN_DOORS} doors, you get Bonus Cardbits instead. There's a free mail-in alternative.</li>
        <li>Free Mega Giveaway entry by mail: ${MEGA_MAIL_IN_ENTRIES} entry per postcard marked "Mega Giveaway", one per person per day, received Dec 7–22. A postcard also joins you to the drawing. See the <a href="/official-rules#mega">Official Rules</a>.</li>
        <li>Bonus Cardbits and prizes have no cash value and show as a bonus in your history. Cool-off and self-exclusion pause doors. Staff can't win.</li>
        ${mega.commitment ? `<li>Mega drawing commitment (SHA-256 of the secret seed, shown before the drawing): <span class="hd-hash">${esc(mega.commitment)}</span></li>` : ""}
        <li><a href="/official-rules#advent">Official Rules</a> · <a href="/help">How It Works</a> · <a href="/policies">Policies</a></li>
      </ul></details>${reveal}`,
      siteChromeHead() + appNavTags() + passTag(),
      { chrome: siteHeader("holiday"), footer: siteFooter() + walletScript },
    ),
    status,
  );
}

export async function loader({ request }: LoaderFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  { const gated = gatePage(request); if (gated) return gated; }
  return render(request);
}

export async function action({ request }: ActionFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const customer = await currentCustomer(db, request);
  if (!customer) return new Response(null, { status: 303, headers: { Location: `/sign-in?return_to=${encodeURIComponent(PATH)}` } });
  const fd = await request.formData();
  const op = String(fd.get("op") ?? "");
  const ip = clientIp(request);
  if (!(await takeToken(`holiday:c:${customer.id}`, { perMinute: 10, perHour: 60 })) || !(await takeToken(`holiday:ip:${ip ?? "?"}`, { perMinute: 30, perHour: 300 })))
    return render(request, "Too Many Tries. Wait a Minute and Try Again.", 429);
  try {
    if (op === "open") {
      const door = Number(fd.get("door"));
      if (spinLockOn() && !(await unlocked(db, customer))) return render(request, "Advent Doors Unlock With Your First Top-Up. Buy Cardbits to Open Today's Door.", 403);
      await openAdventDoor(db, customer, door, { ip, now: clock() });
      return new Response(null, { status: 303, headers: { Location: `${PATH}?door=${door}`, "Cache-Control": "no-store" } });
    }
    if (op === "join") {
      await joinMega(db, customer, { region: fd.get("state"), adult: fd.get("age") }, clock());
      return new Response(null, { status: 303, headers: { Location: `${PATH}#hd-mega`, "Cache-Control": "no-store" } });
    }
  } catch (e) {
    if (e instanceof HolidayError) return render(request, e.message, e.status);
    if (e instanceof PlayPaused) return render(request, e.message, 409);
    throw e;
  }
  return render(request, "Choose a door.", 400);
}
