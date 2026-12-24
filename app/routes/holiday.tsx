// cardbit.com/holiday (Trevor, Dec 4 2026): Holiday Advent Calendar, 12 Days of Cardbit and the Christmas Eve Mega
// Giveaway on one page. Server-rendered; forms post here and redirect back (refresh never resends). The door reveal
// shows from ?door=N after the redirect and reads the stored claim, so a replay shows the same reward.
// Dec 7 2026 redesign (Trevor: clearer that every door gives Mega entries, more graphics, better readability, flashier
// door opening): ChatGPT-made art in public/site/img/holiday/v2/ (icon rule, Dec 6 2026), a 3-step "How It Works"
// strip, gift-box doors with an entries chip on each, a staged box-opening reveal (shake, burst, rewards count up,
// confetti; Skip and reduced motion jump to the end) and a rebuilt Mega Giveaway section. The reveal is cosmetic only:
// it reads the stored claim and never issues anything.
// Engines: app/site/promos/holiday.server.ts, app/site/engage/events.server.ts. 404 unless CARDBIT_SITE=on.
import { spinLockOn, unlocked } from "../site/promos/unlock.server";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { createHash } from "node:crypto";
import heroSource from "../../public/site/js/cardbit-holiday-hero.js?raw";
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
  ADVENT_CARD_MIN_DOORS, CATCH_UP_DOOR, HolidayError, LEVELS, MEGA_MAIL_IN_ENTRIES, adventView, holidaySettings, joinMega, megaView, openAdventDoor, settleMega,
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

/** ChatGPT-made art (Dec 7 2026). Bump ART_V when a file changes. */
const HERO_V = createHash("sha256").update(heroSource).digest("hex").slice(0, 10);
const ART_V = "1";
const art = (name: string) => `/site/img/holiday/v2/${name}.webp?v=${ART_V}`;
/** Real brand art where it exists (Trevor, Dec 7 2026): the Cardbits emblem, the Sparks logo and a Pokémon card back. */
const REAL: Record<string, string> = { coins: "cardbit-bits-card-emblem.png", sparks: "cardbit-sparks.svg", card: "cardbit-card-back-en.webp" };
const ico = (name: string, cls = "hd-ico", size = 64) =>
  `<img class="${cls}${name === "card" ? " hd-cb" : ""}" src="${REAL[name] ? assetUrl(REAL[name]) : art("icon-" + name)}" alt="" width="${size}" height="${size}" decoding="async">`;
/** Door colors → box art. c0 red, c1 green, c2 gold, c3 white, c4 teal. */
const BOX = ["box-red", "box-green", "box-gold", "box-white", "box-teal"];

const CSS = `
main{max-width:1100px!important;padding:22px 18px 44px!important}
.hd-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.hd-ico{width:1.35em;height:1.35em;vertical-align:-.3em;flex:none;object-fit:contain}
img.hd-cb{object-fit:contain;filter:drop-shadow(0 3px 6px rgba(0,0,0,.45))}
.hd-how img.hd-cb{transform:rotate(-8deg)}
/* Glow rays reach past narrow phone screens (393px iPhone scrolled sideways 31px, nightly check Dec 7 2026): clip sideways only. */
.hd{overflow-x:clip}
.hd{--red:#e2394a;--red2:#a3172a;--pine:#1fa36a;--gold:#ffd27a;--gold2:#f0a637;--ink:#f6faf9;--mut:#c3d0d2;--card:#111b1d;--line:#26383b;color:var(--ink)}
.hd p{line-height:1.5}

/* String lights */
.hd-lights{position:relative;height:34px;margin:0 -6px 2px;overflow:hidden}
.hd-lights:before{content:"";position:absolute;left:0;right:0;top:-16px;height:28px;border-bottom:2px solid #2c3f3b;border-radius:0 0 50% 50%/0 0 100% 100%}
.hd-lights ul{position:relative;display:flex;justify-content:space-between;list-style:none;margin:0;padding:0 8px}
.hd-lights li{width:12px;height:18px;margin-top:var(--y,8px);border-radius:50% 50% 50% 50%/40% 40% 60% 60%;background:var(--c);box-shadow:0 0 12px 2px var(--c);animation:hd-tw 1.6s ease-in-out infinite;animation-delay:var(--d)}
.hd-lights li:before{content:"";display:block;width:6px;height:5px;margin:-4px auto 0;border-radius:2px;background:#3b4b48}
@keyframes hd-tw{50%{opacity:.35;box-shadow:0 0 3px 0 var(--c)}}

/* Hero */
.hd-hero{position:relative;overflow:hidden;display:grid;grid-template-columns:1.15fr 1fr;gap:10px;align-items:stretch;min-height:340px;padding:34px 34px 0;border-radius:26px;
  background:radial-gradient(520px 320px at 0% 0%,rgba(214,40,57,.5),transparent 70%),radial-gradient(520px 360px at 100% 0%,rgba(28,140,90,.45),transparent 70%),radial-gradient(400px 200px at 70% 100%,rgba(255,210,122,.18),transparent 70%),linear-gradient(180deg,#1d1322,#0c1a1c 75%);border:1px solid rgba(255,214,140,.3);box-shadow:0 24px 60px rgba(0,0,0,.35)}
.hd-hero .txt{position:relative;z-index:3;align-self:center;padding-bottom:46px}
.hd-kick{display:inline-flex;gap:8px;align-items:center;margin:0 0 14px;padding:7px 14px 7px 8px;border-radius:999px;font:800 13px/1 'Cardbit Outfit',sans-serif;letter-spacing:.12em;text-transform:uppercase;color:#ffe9bd;background:rgba(214,40,57,.3);border:1px solid rgba(255,150,150,.5)}
.hd-kick .hd-ico{width:22px;height:22px}
.hd-hero h1{text-align:left;font-size:clamp(2.2rem,5.4vw,3.6rem);line-height:1;margin:0 0 12px;text-shadow:0 4px 30px rgba(214,40,57,.5)}
.hd-hero h1 em{font-style:normal;color:var(--gold)}
.hd-lead{margin:0 0 18px;color:#eef3f4;font-size:1.15rem;max-width:34ch}
.hd-lead b{color:var(--gold)}
.hd-count{display:flex;gap:8px;flex-wrap:wrap}
.hd-count a{display:inline-flex;gap:8px;align-items:center;min-height:46px;padding:8px 15px;border-radius:13px;background:rgba(8,16,18,.6);border:1px solid rgba(255,255,255,.16);color:#fff;font:800 .98rem 'Cardbit Outfit',sans-serif;text-decoration:none;transition:border-color .2s,transform .2s}
.hd-count a:hover{border-color:var(--gold);transform:translateY(-1px)}
.hd-count a .hd-ico{width:24px;height:24px}
.hd-count .big{background:linear-gradient(135deg,#ee4a5a,#a8172a);border-color:rgba(255,190,190,.55);box-shadow:0 6px 20px rgba(214,40,57,.35)}
.hd-stage{position:relative;z-index:1;min-height:260px;pointer-events:none}
.hd-latch{position:absolute;left:46%;bottom:30px;width:170px;transform:translateX(-50%);filter:drop-shadow(0 16px 30px rgba(0,0,0,.5));z-index:2}
.hd-latch img{display:block;width:100%;height:auto}
.hd-latch svg.hat{position:absolute;left:22.5%;top:-24%;width:58%;transform:rotate(-6deg);transform-origin:40% 80%}
.hd-tree{position:absolute;right:-10px;bottom:22px;width:170px;height:auto;z-index:1;filter:drop-shadow(0 10px 24px rgba(0,0,0,.45))}
.hd-pile{position:absolute;left:-6px;bottom:20px;width:150px;height:auto;z-index:3;filter:drop-shadow(0 10px 20px rgba(0,0,0,.5))}
.hd-ground{position:absolute;left:0;right:0;bottom:0;height:48px;z-index:2;background:radial-gradient(60% 120% at 20% 100%,#eef7fb 60%,transparent 61%),radial-gradient(70% 120% at 80% 100%,#e3f0f5 60%,transparent 61%);opacity:.95}
.hd-float{animation:hd-float 4s ease-in-out infinite}
@keyframes hd-float{50%{transform:translateY(-6px)}}

/* Grand prize art: a gold gift with real Cardbits emblems rising out of it (Trevor: Cardbits, not coins) */
.hd-prizeart{position:relative;width:min(300px,80%);aspect-ratio:1;margin:-4px auto 6px}
.hd-prizeart .bx{position:absolute;left:12%;right:12%;bottom:0;width:76%;height:auto;z-index:2;filter:drop-shadow(0 18px 28px rgba(0,0,0,.5))}
.hd-prizeart .glow{position:absolute;left:10%;right:10%;top:8%;bottom:30%;border-radius:50%;background:radial-gradient(circle,rgba(120,240,255,.55),rgba(64,87,245,.25) 45%,transparent 70%);z-index:0}
.hd-prizeart .rays{position:absolute;inset:-12% -12% 18%;border-radius:50%;z-index:0;background:repeating-conic-gradient(from 0deg,rgba(150,240,255,.32) 0 7deg,transparent 7deg 20deg);-webkit-mask:radial-gradient(closest-side,#000 25%,transparent 100%);mask:radial-gradient(closest-side,#000 25%,transparent 100%);animation:hd-spin 22s linear infinite}
.hd-prizeart .tk{position:absolute;z-index:1;height:auto;filter:drop-shadow(0 0 14px rgba(63,214,232,.75)) drop-shadow(0 8px 14px rgba(0,0,0,.45))}
.hd-prizeart .t1{width:30%;left:35%;top:2%;animation:hd-tk 3.2s ease-in-out infinite}
.hd-prizeart .t2{width:22%;left:12%;top:20%;transform:rotate(-16deg);animation:hd-tk2 3.6s .4s ease-in-out infinite}
.hd-prizeart .t3{width:22%;right:12%;top:18%;transform:rotate(14deg);animation:hd-tk3 3.4s .8s ease-in-out infinite}
.hd-prizeart .sp{position:absolute;z-index:3;width:16px;height:16px;background:radial-gradient(circle,#fff 0 18%,transparent 20%),conic-gradient(from 45deg,transparent 0 20%,#e8fdff 22% 28%,transparent 30% 45%,#e8fdff 47% 53%,transparent 55% 70%,#e8fdff 72% 78%,transparent 80% 95%,#e8fdff 97%);-webkit-mask:radial-gradient(circle,#000 0 30%,transparent 70%);mask:radial-gradient(circle,#000 0 30%,transparent 70%);animation:hd-sp 2.4s ease-in-out infinite}
@keyframes hd-tk{50%{transform:translateY(-8px) rotate(3deg)}}
@keyframes hd-tk2{0%,100%{transform:rotate(-16deg)}50%{transform:translateY(-7px) rotate(-10deg)}}
@keyframes hd-tk3{0%,100%{transform:rotate(14deg)}50%{transform:translateY(-6px) rotate(8deg)}}
.hd-big img{width:.62em;height:auto;margin-right:.14em;vertical-align:-.04em;filter:drop-shadow(0 0 12px rgba(63,214,232,.6))}

/* Hero: real snow (canvas) + Latch opening a gift on a 7 s loop */
.hd-herofx{position:absolute;left:-12%;width:124%;top:-90px;height:calc(100% + 90px);z-index:2;pointer-events:none}
.hd-stage.hd-live .hd-act{display:none}
.hd-snowfx{position:absolute;inset:0;width:100%;height:100%;z-index:4;pointer-events:none}
.hd-act{position:absolute;left:46%;bottom:26px;width:200px;height:240px;transform:translateX(-50%);z-index:2}
.hd-act .hd-latch{position:absolute;left:50%;bottom:34px;width:150px;transform:translateX(-50%);animation:hl-latch 7s ease-in-out infinite}
.hd-hgift{position:absolute;left:50%;bottom:0;width:108px;height:108px;margin-left:-54px;z-index:3}
.hd-hgift>img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 8px 12px rgba(0,0,0,.5))}
.hd-hgift .cl{animation:hl-closed 7s ease-in-out infinite;transform-origin:50% 90%}
.hd-hgift .op{opacity:0;animation:hl-open 7s ease-in-out infinite}
.hd-hgift .rays{position:absolute;inset:-70%;border-radius:50%;opacity:0;background:repeating-conic-gradient(from 0deg,rgba(255,222,140,.55) 0 8deg,transparent 8deg 22deg);-webkit-mask:radial-gradient(closest-side,#000 25%,transparent 100%);mask:radial-gradient(closest-side,#000 25%,transparent 100%);animation:hl-rays 7s linear infinite}
.hd-hgift .fl{position:absolute;inset:-30%;border-radius:50%;opacity:0;background:radial-gradient(circle,#fff,rgba(255,230,160,.8) 35%,transparent 65%);animation:hl-flash 7s ease-out infinite}
.hd-hgift .pop{position:absolute;left:50%;top:30%;height:auto;opacity:0;filter:drop-shadow(0 0 10px rgba(255,230,160,.8))}
.hd-hgift .pb{width:46px;margin-left:-23px;animation:hl-popb 7s cubic-bezier(.2,1.2,.4,1) infinite}
.hd-hgift .pc{width:44px;margin-left:-22px;animation:hl-popc 7s cubic-bezier(.2,1.2,.4,1) infinite}
@keyframes hl-latch{0%,14%{transform:translateX(-50%) translateY(0)}7%{transform:translateX(-50%) translateY(-4px)}20%,29%{transform:translateX(-50%) translateY(6px) rotate(-3deg) scaleY(.96)}35%{transform:translateX(-50%) translateY(-26px) rotate(2deg) scaleY(1.04)}41%{transform:translateX(-50%) translateY(0) scaleY(.97)}47%,59%,71%{transform:translateX(-50%) translateY(-8px)}53%,65%,77%{transform:translateX(-50%) translateY(0)}100%{transform:translateX(-50%) translateY(0)}}
@keyframes hl-closed{0%,15%{opacity:1;transform:none}7%{transform:translateY(-3px)}18%{transform:rotate(-6deg)}21%{transform:rotate(6deg)}24%{transform:rotate(-9deg) scale(1.05)}27%{transform:rotate(9deg) scale(1.08)}30%{transform:rotate(-4deg) scale(1.1);opacity:1}32%{transform:scale(1.25);opacity:0}88%{opacity:0;transform:scale(.8)}94%,100%{opacity:1;transform:none}}
@keyframes hl-open{0%,31%{opacity:0;transform:scale(.7)}35%{opacity:1;transform:scale(1.08)}39%,84%{opacity:1;transform:none}90%,100%{opacity:0;transform:scale(.9)}}
@keyframes hl-rays{0%,31%{opacity:0;transform:scale(.4) rotate(0)}38%{opacity:1;transform:scale(1) rotate(20deg)}84%{opacity:.9;transform:scale(1) rotate(80deg)}90%,100%{opacity:0;transform:scale(.6) rotate(90deg)}}
@keyframes hl-flash{0%,30%{opacity:0;transform:scale(.3)}33%{opacity:1;transform:scale(1)}40%,100%{opacity:0;transform:scale(1.6)}}
@keyframes hl-popb{0%,32%{opacity:0;transform:translate(0,0) scale(.3) rotateY(0)}44%{opacity:1;transform:translate(-80px,-74px) scale(1) rotateY(360deg)}80%{opacity:1;transform:translate(-82px,-80px) scale(1) rotateY(360deg)}88%,100%{opacity:0;transform:translate(-82px,-50px) scale(.6) rotateY(360deg)}}
@keyframes hl-popc{0%,35%{opacity:0;transform:translate(0,0) scale(.3) rotate(0)}48%{opacity:1;transform:translate(82px,-70px) scale(1) rotate(12deg)}80%{opacity:1;transform:translate(84px,-76px) scale(1) rotate(8deg)}88%,100%{opacity:0;transform:translate(84px,-46px) scale(.6) rotate(8deg)}}
@media (max-width:860px){.hd-act{left:50%;width:170px;height:200px;bottom:22px}.hd-act .hd-latch{width:118px;bottom:30px}.hd-hgift{width:80px;height:80px;margin-left:-40px}}
@media (max-width:520px){.hd-act{width:150px;height:176px}.hd-act .hd-latch{width:100px;bottom:26px}.hd-hgift{width:70px;height:70px;margin-left:-35px}.hd-hgift .pb{width:32px;margin-left:-16px}.hd-hgift .pc{width:30px;margin-left:-15px}}
@media (prefers-reduced-motion:reduce){.hd-act .hd-latch,.hd-hgift *,.hd-prizeart *{animation:none!important}.hd-hgift .cl{opacity:1}}

/* How it works strip */
.hd-how{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin:22px 0 0;padding:0;list-style:none;counter-reset:how}
.hd-how li{position:relative;display:grid;grid-template-columns:64px 1fr;gap:14px;align-items:center;padding:16px 18px;border-radius:18px;background:linear-gradient(160deg,#152224,#0f1719);border:1px solid var(--line)}
/* Step numbers sit inside the card edge: .hd clips sideways, which cut off a -9px badge on phones (Trevor, Dec 8 2026). */
.hd-how li:before{counter-increment:how;content:counter(how);position:absolute;z-index:2;top:-9px;left:12px;display:grid;place-items:center;width:22px;height:22px;border-radius:50%;background:var(--red);color:#fff;font:800 .78rem/1 'Cardbit Outfit',sans-serif;box-shadow:0 0 0 3px #101619}
.hd-how li.ent{border-color:rgba(255,210,122,.55);background:radial-gradient(240px 120px at 0% 50%,rgba(255,210,122,.16),transparent),linear-gradient(160deg,#1d1a14,#111717)}
.hd-how img{width:64px;height:64px;object-fit:contain;filter:drop-shadow(0 6px 12px rgba(0,0,0,.4))}
.hd-how b{display:block;font:800 1.08rem/1.2 'Cardbit Outfit',sans-serif;color:#fff}
.hd-how span{display:block;margin-top:3px;color:var(--mut);font-size:.93rem;line-height:1.35}
.hd-how .ent b{color:var(--gold)}

/* Sections */
.hd-sec{margin-top:40px;scroll-margin-top:90px}
.hd-sec>h2{display:flex;gap:12px;align-items:center;font:800 clamp(1.5rem,3.2vw,2rem)/1.15 'Cardbit Outfit',sans-serif;margin:0 0 6px}
.hd-sec>h2 .hd-ico{width:44px;height:44px}
.hd-sub{margin:0 0 18px;color:var(--mut);font-size:1.02rem}
.hd-soon{display:inline-flex;gap:8px;align-items:center;margin:0 0 14px;padding:9px 14px;border-radius:12px;background:rgba(255,190,90,.1);border:1px solid rgba(255,190,90,.4);color:#ffd9a0;font:800 .95rem 'Cardbit Outfit',sans-serif}

/* Progress: doors toward the card + entries from doors */
.hd-prog{display:grid;grid-template-columns:1fr auto;gap:14px;align-items:center;margin:0 0 22px;padding:14px 16px;border-radius:16px;background:#0f1a1b;border:1px solid var(--line)}
.hd-prog .row{display:flex;justify-content:space-between;gap:10px;margin:0 0 8px;font:800 .98rem 'Cardbit Outfit',sans-serif}
.hd-prog .row span{color:var(--gold)}
.hd-prog .bar{position:relative;height:14px;border-radius:99px;background:#1c2a2c;overflow:hidden}
.hd-prog .bar i{display:block;height:100%;border-radius:99px;background:repeating-linear-gradient(-45deg,#e2394a 0 10px,#fff 10px 14px);box-shadow:0 0 12px rgba(226,57,74,.6)}
.hd-prog.done .bar i{background:repeating-linear-gradient(-45deg,#1fa36a 0 10px,#fff 10px 14px)}
.hd-prog .ents{display:flex;gap:10px;align-items:center;padding:8px 14px 8px 8px;border-radius:14px;background:rgba(255,210,122,.08);border:1px solid rgba(255,210,122,.45)}
.hd-prog .ents img{width:40px;height:40px}
.hd-prog .ents b{display:block;font:800 1.3rem/1 'Cardbit Outfit',sans-serif;color:var(--gold)}
.hd-prog .ents small{display:block;margin-top:2px;color:var(--mut);font-size:.78rem}

/* Doors */
.hd-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:22px 14px;list-style:none;margin:0;padding:0}
.hd-door{position:relative;display:flex;flex-direction:column;align-items:center;text-align:center;gap:8px}
.hd-box{position:relative;width:100%;aspect-ratio:1;display:grid;place-items:center;isolation:isolate}
.hd-box>img{grid-area:1/1;width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 10px 16px rgba(0,0,0,.45));transition:transform .25s}
.hd-box .op{display:none}
.hd-box .num{position:absolute;left:50%;bottom:6%;z-index:2;transform:translateX(-50%);display:grid;place-items:center;min-width:46px;height:34px;padding:0 10px;border-radius:10px;background:#fffaf0;color:#1a1f2b;font:800 1.3rem/1 'Cardbit Outfit',sans-serif;box-shadow:0 3px 0 rgba(0,0,0,.25),0 6px 14px rgba(0,0,0,.35)}
.hd-box .rays{position:absolute;inset:-18%;z-index:-1;border-radius:50%;opacity:0;background:repeating-conic-gradient(from 0deg,rgba(255,222,140,.55) 0 8deg,transparent 8deg 22deg);-webkit-mask:radial-gradient(closest-side,#000 30%,transparent 100%);mask:radial-gradient(closest-side,#000 30%,transparent 100%)}
.hd-box .sp{position:absolute;z-index:3;width:14px;height:14px;opacity:0;background:radial-gradient(circle,#fff 0 18%,transparent 20%),conic-gradient(from 45deg,transparent 0 20%,#fff6c8 22% 28%,transparent 30% 45%,#fff6c8 47% 53%,transparent 55% 70%,#fff6c8 72% 78%,transparent 80% 95%,#fff6c8 97%);-webkit-mask:radial-gradient(circle,#000 0 30%,transparent 70%);mask:radial-gradient(circle,#000 0 30%,transparent 70%)}
.hd-wd{font:800 .78rem 'Cardbit Outfit',sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#a9b9bc}
.hd-get{display:flex;flex-wrap:wrap;justify-content:center;gap:5px}
.hd-chip{display:inline-flex;gap:5px;align-items:center;padding:4px 9px 4px 5px;border-radius:999px;background:#14211f;border:1px solid #2b4440;font:800 .82rem/1 'Cardbit Outfit',sans-serif;color:#f1faf7;white-space:nowrap}
.hd-chip img{width:18px;height:18px;object-fit:contain}
.hd-chip.g{color:var(--gold);border-color:rgba(255,210,122,.5);background:rgba(255,210,122,.08)}
.hd-chip.e{color:#2a1606;border-color:transparent;background:linear-gradient(135deg,#ffe49a,#f0a637)}
.hd-door.big .hd-wd{color:var(--gold)}
.hd-door .flag{position:absolute;top:2px;right:2px;z-index:4;padding:4px 8px;border-radius:999px;font:800 .66rem 'Cardbit Outfit',sans-serif;letter-spacing:.06em;text-transform:uppercase;background:#0d1617;color:var(--gold);border:1px solid rgba(255,210,122,.55)}
.hd-door.open .hd-box>img.cl{animation:hd-wiggle 2.4s ease-in-out infinite;transform-origin:50% 90%}
.hd-door.open .hd-box .rays{opacity:1;animation:hd-spin 14s linear infinite}
.hd-door.open .hd-box .sp{animation:hd-sp 2.2s ease-in-out infinite}
.hd-door.open .hd-wd{color:#fff}
.hd-door.open:after{content:"Today";position:absolute;top:2px;left:2px;z-index:4;padding:4px 8px;border-radius:999px;background:var(--red);color:#fff;font:800 .66rem 'Cardbit Outfit',sans-serif;letter-spacing:.06em;text-transform:uppercase;box-shadow:0 0 14px rgba(226,57,74,.7)}
@keyframes hd-wiggle{0%,78%,100%{transform:rotate(0) scale(1)}82%{transform:rotate(-5deg) scale(1.04)}86%{transform:rotate(5deg) scale(1.04)}90%{transform:rotate(-3deg)}94%{transform:rotate(2deg)}}
@keyframes hd-spin{to{transform:rotate(360deg)}}
@keyframes hd-sp{0%,100%{opacity:0;transform:scale(.3) rotate(0)}50%{opacity:1;transform:scale(1.15) rotate(90deg)}}
.hd-door:not(.open):not(.opened):not(.missed) .hd-box:hover>img{transform:translateY(-3px) rotate(-1.5deg)}
.hd-door.opened .hd-box>img.cl{display:none}
.hd-door.opened .hd-box .op{display:block;filter:drop-shadow(0 8px 14px rgba(0,0,0,.45)) saturate(.9)}
.hd-door.opened .num{background:#1fa36a;color:#fff}
.hd-door.locked .hd-box>img{filter:drop-shadow(0 10px 16px rgba(0,0,0,.45)) saturate(.85) brightness(.8)}
.hd-door.locked .num{background:#dfe5e6}
.hd-door.missed .hd-box>img{filter:grayscale(1) brightness(.5)}
.hd-door.missed .num{background:#5d6a6c;color:#cfd8da;text-decoration:line-through}
.hd-door.missed .hd-get{opacity:.55}
.hd-door.xmas{grid-column:span 2}
.hd-door.xmas .hd-box{aspect-ratio:auto;height:auto;min-height:150px}
.hd-door.xmas .hd-box>img{max-height:180px}
.hd-door form{margin:0;width:100%}
.hd-open{position:relative;overflow:hidden;white-space:nowrap;display:grid;place-items:center;width:100%;min-height:46px;border:0;border-radius:12px;background:linear-gradient(135deg,#ffe49a,#f0a637);box-shadow:0 3px 0 #a8631a,0 8px 18px rgba(240,166,55,.3);color:#2a1606;font:800 1.02rem 'Cardbit Outfit',sans-serif;cursor:pointer;text-decoration:none}
.hd-open:hover{filter:brightness(1.07)}.hd-open:active{transform:translateY(2px);box-shadow:0 1px 0 #a8631a}
.hd-open:after{content:"";position:absolute;top:0;bottom:0;left:-60%;width:40%;background:linear-gradient(100deg,transparent,rgba(255,255,255,.75),transparent);transform:skewX(-20deg);animation:hd-shine 3s ease-in-out infinite}
@keyframes hd-shine{0%,60%{left:-60%}100%{left:130%}}
.hd-open[disabled]{cursor:wait;opacity:.85}

/* Tile opening (plays for ~1 s before the form posts) */
.hd-door.is-opening .hd-box>img.cl{animation:hd-shake .7s cubic-bezier(.36,.07,.19,.97) both,hd-pop .35s .7s ease-in forwards}
.hd-door.is-opening .hd-box .rays{opacity:1;animation:hd-spin 2s linear infinite,hd-flare .9s ease-out forwards}
.hd-door.is-opening .hd-box:after{content:"";position:absolute;inset:10%;z-index:5;border-radius:50%;background:radial-gradient(circle,#fff,rgba(255,236,170,.8) 40%,transparent 70%);opacity:0;animation:hd-flash .5s .7s ease-out forwards}
.hd-burst{position:absolute;left:50%;top:50%;z-index:6;width:10px;height:10px;margin:-5px;border-radius:2px;background:var(--c);pointer-events:none;animation:hd-burst .9s cubic-bezier(.15,.7,.3,1) forwards}
@keyframes hd-shake{10%,90%{transform:translateX(-2px) rotate(-2deg)}20%,80%{transform:translateX(4px) rotate(3deg)}30%,50%,70%{transform:translateX(-6px) rotate(-5deg) scale(1.04)}40%,60%{transform:translateX(6px) rotate(5deg) scale(1.06)}}
@keyframes hd-pop{to{transform:scale(1.35);opacity:0;filter:brightness(2.2)}}
@keyframes hd-flare{to{transform:scale(1.6)}}
@keyframes hd-flash{0%{opacity:0;transform:scale(.4)}40%{opacity:1}100%{opacity:0;transform:scale(1.8)}}
@keyframes hd-burst{0%{transform:translate(0,0) rotate(0) scale(1);opacity:1}100%{transform:translate(var(--x),var(--y)) rotate(var(--r)) scale(.6);opacity:0}}

/* 12 Days ornaments */
.hd-garland{position:relative;margin:0 0 18px;padding:24px 4px 4px}
.hd-garland:before{content:"";position:absolute;left:0;right:0;top:0;height:24px;border-bottom:2px solid #3a5a3f;border-radius:0 0 50% 50%/0 0 100% 100%}
.hd-garland ol{position:relative;display:grid;grid-template-columns:repeat(12,1fr);gap:6px;list-style:none;margin:0;padding:0}
.hd-orn{display:flex;flex-direction:column;align-items:center;gap:6px;margin-top:var(--y,0)}
.hd-orn .cap{width:12px;height:8px;border-radius:2px 2px 0 0;background:linear-gradient(#e5e5e5,#8f8f8f)}
.hd-orn .ball{display:grid;place-items:center;width:clamp(38px,6vw,60px);aspect-ratio:1;margin-top:-2px;border-radius:50%;background:radial-gradient(circle at 32% 28%,rgba(255,255,255,.8) 0 8%,transparent 26%),radial-gradient(circle at 60% 75%,rgba(0,0,0,.25),transparent 60%),var(--c);box-shadow:0 6px 14px rgba(0,0,0,.35),inset 0 -4px 8px rgba(0,0,0,.2);color:#fff;font:800 clamp(.9rem,1.7vw,1.1rem)/1 'Cardbit Outfit',sans-serif;text-shadow:0 1px 2px rgba(0,0,0,.55)}
.hd-orn .lbl{font:800 .74rem/1.2 'Cardbit Outfit',sans-serif;color:#c9d6d8;text-align:center;max-width:10ch}
.hd-orn.ended{opacity:.4}
.hd-orn.live .ball{box-shadow:0 0 0 3px #fff,0 0 26px 6px var(--c);animation:hd-float 2.4s ease-in-out infinite}
.hd-orn.live .lbl{color:#fff}
.hd-today{display:grid;grid-template-columns:auto 1fr auto;gap:18px;align-items:center;padding:18px 22px;border-radius:20px;background:radial-gradient(380px 200px at 0% 50%,rgba(31,163,106,.35),transparent),#0f1a19;border:1px solid rgba(80,200,140,.45)}
.hd-today .g{width:72px;height:72px;object-fit:contain}
.hd-today small{font:800 .78rem 'Cardbit Outfit',sans-serif;letter-spacing:.1em;text-transform:uppercase;color:#8be3b6}
.hd-today .t{margin:2px 0 0;font:800 clamp(1.2rem,2.6vw,1.5rem)/1.2 'Cardbit Outfit',sans-serif}
.hd-today .nx{margin:4px 0 0;color:var(--mut);font-size:.92rem}

/* Mega Giveaway */
.hd-mega{position:relative;overflow:hidden;display:grid;grid-template-columns:1fr 1.1fr;gap:8px;align-items:center;padding:26px 26px 22px;border-radius:24px;background:radial-gradient(460px 300px at 20% 30%,rgba(255,210,122,.28),transparent 70%),radial-gradient(400px 260px at 100% 100%,rgba(214,40,57,.3),transparent 70%),linear-gradient(160deg,#2a1218,#12191b 70%);border:1px solid rgba(255,210,122,.5);box-shadow:0 24px 60px rgba(0,0,0,.35)}
.hd-mega .prize{position:relative;text-align:center}
.hd-mega .prize>img{display:block;width:min(300px,100%);height:auto;margin:-6px auto -10px;filter:drop-shadow(0 18px 30px rgba(0,0,0,.5))}
.hd-mega .when{display:inline-flex;gap:8px;align-items:center;padding:7px 14px;border-radius:999px;background:#0d1415;border:1px solid rgba(255,210,122,.45);color:#ffe9bd;font:800 .9rem 'Cardbit Outfit',sans-serif}
.hd-big{margin:12px 0 0;font:800 clamp(3rem,8vw,4.4rem)/1 'Cardbit Outfit',sans-serif;color:var(--gold);text-shadow:0 6px 30px rgba(255,190,90,.4)}
.hd-big+span{display:block;margin-top:2px;font:800 1.1rem 'Cardbit Outfit',sans-serif;color:#fff}
.hd-plus{margin:10px 0 0;color:#eef3f4;font-size:1.02rem}
.hd-plus b{color:var(--gold)}
.hd-ways{display:grid;gap:10px;margin:0;padding:0;list-style:none}
.hd-ways li{display:grid;grid-template-columns:52px 1fr auto;gap:12px;align-items:center;padding:12px 14px;border-radius:16px;background:rgba(8,14,15,.72);border:1px solid #33403f}
.hd-ways li.top{border-color:rgba(255,210,122,.6);background:linear-gradient(90deg,rgba(255,210,122,.14),rgba(8,14,15,.72) 60%)}
.hd-ways img{width:52px;height:52px;object-fit:contain}
.hd-ways b{display:block;font:800 1.02rem/1.2 'Cardbit Outfit',sans-serif;color:#fff}
.hd-ways span{display:block;margin-top:2px;font-size:.86rem;line-height:1.3;color:var(--mut)}
.hd-ways em{font:800 1.05rem 'Cardbit Outfit',sans-serif;font-style:normal;color:var(--gold);white-space:nowrap;text-align:right}
.hd-ways em small{display:block;font-size:.7rem;color:var(--mut)}
.hd-you{display:grid;grid-template-columns:auto 1fr auto;gap:18px;align-items:center;margin-top:14px;padding:18px 20px;border-radius:20px;background:#0f171a;border:1px solid #2b4448}
.hd-you .tix{display:flex;gap:12px;align-items:center}
.hd-you .tix img{width:58px;height:58px}
.hd-total{font:800 2.6rem/1 'Cardbit Outfit',sans-serif;color:#fff}
.hd-total small{display:block;margin-top:4px;font-size:.82rem;color:var(--mut)}
.hd-you h3{font:800 1.15rem/1.2 'Cardbit Outfit',sans-serif;margin:0 0 4px}
.hd-you p{margin:0;color:var(--mut)}
.hd-in{display:inline-flex;gap:6px;align-items:center;padding:8px 14px;border-radius:999px;background:rgba(31,163,106,.15);border:1px solid rgba(80,200,140,.5);color:#9ff0c4;font:800 .95rem 'Cardbit Outfit',sans-serif}
.hd-join{display:grid;grid-template-columns:1fr auto;gap:10px;align-items:end}
.hd-join label{margin:0 0 6px}
.hd-age{display:flex;gap:10px;align-items:flex-start;font-weight:400;color:#d3dbe0;font-size:.92rem}
.hd-age input{width:20px;height:20px;min-height:0;margin-top:1px;flex:none;accent-color:#e2394a}
.hd-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:10px 20px;border:0;border-radius:12px;background:#00e6e1;color:#092022;font:800 1.02rem 'Cardbit Outfit',sans-serif;text-decoration:none;cursor:pointer}
.hd-btn.red{background:linear-gradient(135deg,#ee4a5a,#b01d30);color:#fff;box-shadow:0 3px 0 #6e0f1c}
.hd-btn.gold{background:linear-gradient(135deg,#ffe49a,#f0a637);color:#2a1606;box-shadow:0 3px 0 #a8631a}

/* Fine print */
.hd-fine{margin:34px 0 0;border-radius:14px;background:#0d1416;border:1px solid #233236}
.hd-fine summary{cursor:pointer;padding:14px 16px;font:800 .98rem 'Cardbit Outfit',sans-serif;color:#d6e0e2}
.hd-fine ul{margin:0;padding:0 18px 16px 34px;color:#a9b8bb;font-size:.9rem;line-height:1.6}
.hd-hash{font:12px ui-monospace,monospace;color:#7f9093;word-break:break-all}
.hd-err{margin:14px 0 0}

/* Door reveal: box drops in, shakes, bursts open, rewards count up. Tap Skip (or anywhere) to jump to the end. */
.hd-reveal{position:fixed;inset:0;z-index:2000;display:grid;place-items:center;align-content:center;gap:0;padding:16px;overflow:auto;background:radial-gradient(600px 500px at 50% 35%,rgba(120,20,36,.55),rgba(4,10,12,.92) 70%);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
.hd-rv-fx{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:1}
.hd-rstage{position:relative;z-index:2;width:min(260px,62vw);aspect-ratio:1;margin-bottom:-28px}
.hd-rstage img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 24px 40px rgba(0,0,0,.6))}
.hd-rstage .rays{position:absolute;inset:-55%;border-radius:50%;opacity:0;background:repeating-conic-gradient(from 0deg,rgba(255,222,140,.5) 0 7deg,transparent 7deg 18deg);-webkit-mask:radial-gradient(closest-side,#000 25%,transparent 100%);mask:radial-gradient(closest-side,#000 25%,transparent 100%)}
.hd-rstage .glow{position:absolute;inset:-10%;border-radius:50%;opacity:0;background:radial-gradient(circle,rgba(255,240,190,.95),rgba(255,200,90,.4) 35%,transparent 65%)}
.hd-rstage .rv-op{opacity:0}
.hd-rbox{position:relative;z-index:3;width:min(440px,100%);padding:44px 22px 20px;border-radius:24px;text-align:center;background:radial-gradient(320px 200px at 50% 0%,rgba(255,210,122,.3),transparent),linear-gradient(170deg,#2a1218,#111c1f 60%);border:1px solid rgba(255,210,122,.6);box-shadow:0 30px 90px #000c;opacity:0;transform:translateY(30px) scale(.96)}
.hd-rbox h2{font:800 1.75rem/1.15 'Cardbit Outfit',sans-serif;margin:0 0 14px}
.hd-gets{list-style:none;margin:0 0 12px;padding:0;display:grid;gap:8px}
.hd-gets li{display:grid;grid-template-columns:44px 1fr;gap:12px;align-items:center;padding:10px 14px;border-radius:14px;background:rgba(8,14,15,.78);border:1px solid #3a3a2c;text-align:left;opacity:0;transform:translateY(14px) scale(.9)}
.hd-gets li img{width:44px;height:44px;object-fit:contain}
.hd-gets li b{display:block;font:800 1.4rem/1 'Cardbit Outfit',sans-serif;color:#fff;font-variant-numeric:tabular-nums}
.hd-gets li span{display:block;margin-top:3px;color:var(--mut);font-size:.88rem}
.hd-gets li.e{border-color:rgba(255,210,122,.6);background:linear-gradient(90deg,rgba(255,210,122,.16),rgba(8,14,15,.78))}
.hd-gets li.e b{color:var(--gold)}
.hd-gets li.c{grid-template-columns:1fr;text-align:center;justify-items:center}
.hd-gets li.c .cardimg{width:150px;height:auto;border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.5),0 0 30px rgba(255,210,122,.35)}
.hd-gets li.c b{font-size:1.1rem;color:var(--gold)}
.hd-rtot{margin:0 0 14px;color:var(--mut);font-size:.92rem}
.hd-rtot b{color:var(--gold)}
.hd-skip{position:fixed;top:max(14px,env(safe-area-inset-top));right:14px;z-index:5;min-height:44px;padding:8px 16px;border-radius:999px;border:1px solid rgba(255,255,255,.3);background:rgba(8,14,15,.7);color:#fff;font:800 .95rem 'Cardbit Outfit',sans-serif;cursor:pointer}
.hd-reveal.done .hd-skip{display:none}
/* timeline */
.hd-reveal.go .hd-rstage .rv-cl{animation:rv-drop .5s cubic-bezier(.2,1.3,.4,1) both,rv-shake1 .45s .6s ease-in-out,rv-shake2 .45s 1.15s ease-in-out,rv-shake3 .5s 1.7s ease-in-out,rv-gone .25s 2.2s ease-in forwards}
.hd-reveal.go .hd-rstage .glow{animation:rv-glow 1.2s 2.05s ease-out forwards}
.hd-reveal.go .hd-rstage .rays{animation:rv-rays .6s 2.15s ease-out forwards,hd-spin 18s 2.15s linear infinite}
.hd-reveal.go .hd-rstage .rv-op{animation:rv-open .6s 2.2s cubic-bezier(.2,1.4,.4,1) forwards}
.hd-reveal.go .hd-rbox{animation:rv-up .5s 2.55s cubic-bezier(.2,1.2,.4,1) forwards}
.hd-reveal.go .hd-gets li{animation:rv-item .45s cubic-bezier(.2,1.5,.4,1) forwards;animation-delay:calc(2.85s + var(--i) * .22s)}
@keyframes rv-drop{from{transform:translateY(-120%) scale(.6) rotate(-12deg);opacity:0}}
@keyframes rv-shake1{25%{transform:rotate(-4deg)}75%{transform:rotate(4deg)}}
@keyframes rv-shake2{20%{transform:rotate(-7deg) scale(1.03)}60%{transform:rotate(7deg) scale(1.05)}}
@keyframes rv-shake3{15%{transform:rotate(-10deg) scale(1.06)}35%{transform:rotate(10deg) scale(1.08)}55%{transform:rotate(-8deg) scale(1.1)}75%{transform:rotate(6deg) scale(1.12)}}
@keyframes rv-gone{to{transform:scale(1.4);opacity:0;filter:brightness(2.5)}}
@keyframes rv-glow{0%{opacity:0;transform:scale(.3)}25%{opacity:1;transform:scale(1.4)}100%{opacity:.55;transform:scale(1.1)}}
@keyframes rv-rays{from{opacity:0;transform:scale(.4)}to{opacity:1;transform:scale(1)}}
@keyframes rv-open{from{opacity:0;transform:scale(.5) translateY(20px)}to{opacity:1;transform:none}}
@keyframes rv-up{to{opacity:1;transform:none}}
@keyframes rv-item{to{opacity:1;transform:none}}
.hd-reveal.done .hd-rstage .rv-cl{opacity:0;animation:none}
.hd-reveal.done .hd-rstage .rv-op,.hd-reveal.done .hd-rbox,.hd-reveal.done .hd-gets li{opacity:1;transform:none;animation:none}
.hd-reveal.done .hd-rstage .rays{opacity:1;animation:hd-spin 18s linear infinite}
.hd-reveal.done .hd-rstage .glow{opacity:.55;animation:none}

@media (max-width:860px){
  .hd-hero{grid-template-columns:1fr;padding:24px 18px 0;min-height:0}
  .hd-hero .txt{padding-bottom:0}
  .hd-stage{min-height:250px}
  .hd-herofx{top:-24px;height:calc(100% + 24px)}
  .hd-latch{width:124px;bottom:24px;left:50%}
  .hd-tree{width:120px;right:0}
  .hd-pile{width:110px}
  .hd-how{grid-template-columns:1fr;gap:14px}
  .hd-how li{grid-template-columns:52px 1fr;padding:12px 14px}
  .hd-how img{width:52px;height:52px}
  .hd-prog{grid-template-columns:1fr}
  .hd-grid{grid-template-columns:repeat(3,1fr);gap:18px 10px}
  .hd-garland ol{grid-template-columns:repeat(6,1fr);row-gap:16px}
  .hd-orn{margin-top:0!important}
  .hd-today{grid-template-columns:auto 1fr}
  .hd-today .hd-btn{grid-column:1/-1}
  .hd-mega{grid-template-columns:1fr;padding:20px 16px}
  .hd-you{grid-template-columns:1fr}
  .hd-join{grid-template-columns:1fr}
}
@media (max-width:520px){
  main{padding:16px 12px 36px!important}
  .hd-hero h1{font-size:2.1rem}
  .hd-lead{font-size:1.02rem}
  .hd-count{gap:6px}.hd-count a{min-height:40px;padding:7px 11px;font-size:.88rem}
  .hd-stage{min-height:240px}
  .hd-latch{width:104px}
  .hd-tree{width:100px}
  .hd-pile{width:92px}
  .hd-grid{gap:16px 8px}
  .hd-door{gap:6px}
  .hd-box .num{min-width:36px;height:28px;font-size:1.05rem;padding:0 7px}
  .hd-wd{font-size:.68rem;letter-spacing:.04em}
  .hd-chip{padding:3px 7px 3px 4px;font-size:.72rem}
  .hd-chip img{width:15px;height:15px}
  .hd-door .flag,.hd-door.open:after{font-size:.58rem;padding:3px 6px}
  .hd-door.xmas{grid-column:1/-1}
  .hd-open{min-height:42px;font-size:.95rem}
  .hd-open .hd-x{display:none}
  .hd-garland ol{grid-template-columns:repeat(4,1fr)}
  .hd-ways li{grid-template-columns:42px 1fr auto;gap:10px;padding:10px 12px}
  .hd-ways img{width:42px;height:42px}
}
@media (prefers-reduced-motion:reduce){
  .hd-box .sp{display:none}
  .hd-lights li,.hd-door.open .hd-box>img.cl,.hd-door.open .hd-box .rays,.hd-float,.hd-orn.live .ball,.hd-open:after,.hd-reveal .hd-rstage .rays{animation:none!important}
}
`;

// Hat stays code-drawn: it is part of the approved Latch art (winter theme, Dec 4 2026), not an icon.
const HAT = `<svg class="hat" viewBox="0 0 100 70" aria-hidden="true"><path d="M14 52C22 22 48 6 72 12c10 3 14 14 16 24-8-8-16-10-22-6 4 6 6 14 6 22z" fill="#d62839"/><path d="M60 14c8-2 16 4 20 14" fill="none" stroke="#a3172a" stroke-width="3" opacity=".5"/><rect x="6" y="48" width="74" height="16" rx="8" fill="#f8f8f4"/><circle cx="88" cy="40" r="9" fill="#f8f8f4"/></svg>`;
const LIGHT_COLORS = ["#ff4d5e", "#ffd27a", "#2fd47f", "#38e6e1", "#ff8a3d"];
const lights = () => `<div class="hd-lights" aria-hidden="true"><ul>${Array.from({ length: 22 }, (_, i) => `<li style="--c:${LIGHT_COLORS[i % 5]};--d:-${(i * 0.37) % 1.6}s;--y:${8 + Math.round(10 * Math.sin((i / 21) * Math.PI))}px"></li>`).join("")}</ul></div>`;
const latch = () => `<div class="hd-latch"><img alt="" src="${assetUrl("cardbit-latch-cheer.webp")}" width="170">${HAT}</div>`;

/** Reward chips for a door: icon + amount + word, and the Mega entries in gold. */
const rewardChips = (r: DoorReward) => {
  if (r.card) return `<span class="hd-chip g">${ico("card")} Pokémon Card</span>`;
  const c: string[] = [];
  if (r.bits) c.push(`<span class="hd-chip g">${ico("coins")} ${num(r.bits)} Cardbits</span>`);
  if (r.sparks) c.push(`<span class="hd-chip">${ico("sparks")} ${num(r.sparks)} Sparks</span>`);
  if (r.xp) c.push(`<span class="hd-chip">${ico("xp")} ${num(r.xp)} XP</span>`);
  if (r.entries) c.push(`<span class="hd-chip e">${ico("ticket")} +${num(r.entries)} Entries</span>`);
  return c.join("");
};

function gotList(d: DoorView) {
  const g = d.got!;
  const li: string[] = [];
  let i = 0;
  const row = (cls: string, icon: string, n: number, label: string) =>
    `<li class="${cls}" style="--i:${i++}">${ico(icon, "", 88)}<div><b data-n="${n}">+${num(n)}</b><span>${label}</span></div></li>`;
  if (g.card) li.push(`<li class="c" style="--i:${i++}">${g.card.imageUrl ? `<img class="cardimg" alt="" src="${esc(g.card.imageUrl)}" width="150">` : ico("card", "", 88)}<div><b>${esc(g.card.title)}</b><span>Now in Your Vault</span></div></li>`);
  if (g.bits) li.push(row("", "coins", g.bits, "Bonus Cardbits"));
  if (g.sparks) li.push(row("", "sparks", g.sparks, "Sparks"));
  if (g.xp) li.push(row("", "xp", g.xp, "XP"));
  if (g.entries) li.push(row("e", "ticket", g.entries, "Christmas Eve Mega Giveaway Entries"));
  return li.join("");
}

function doorTile(d: DoorView, signedIn: boolean) {
  const isCatch = d.door === CATCH_UP_DOOR;
  const wd = isCatch ? "" : WD[new Date(d.day + "T12:00:00Z").getUTCDay()];
  const big = !isCatch && (wd === "Sat" || wd === "Sun" || d.door === 24);
  const ci = d.door === 25 || d.door === 24 ? 2 : isCatch ? 4 : d.door % 4;
  const cls = ["hd-door", `c${ci}`, d.state, big ? "big" : "", d.door === 25 ? "xmas" : ""].filter(Boolean).join(" ");
  const label = isCatch ? "Bonus Door" : `Door ${d.door}`;
  const flag = d.door === 25 ? "Dec 25" : d.door === 24 ? "Eve" : big ? "Big" : isCatch ? "Bonus" : "";
  const when = isCatch ? "Any Day Dec 7–13" : d.door === 25 ? "Christmas Day" : `${wd} · Dec ${d.door}`;
  const got = d.state === "opened" && d.got ? (d.got.card ? `<span class="hd-chip g">${ico("card")} ${esc(d.got.card.title)}</span>` : rewardChips({ bits: d.got.bits, sparks: d.got.sparks, xp: d.got.xp, entries: d.got.entries })) : rewardChips(d.reward);
  const status = d.state === "opened" ? "Opened" : d.state === "missed" ? "Missed" : d.state === "open" ? "Open Today" : "Locked";
  const btn = d.state !== "open"
    ? ""
    : signedIn
      ? `<form method="post" class="hd-open-f"><input type="hidden" name="op" value="open"><input type="hidden" name="door" value="${d.door}"><button class="hd-open">Open<span class="hd-x">&nbsp;${isCatch ? "Bonus Door" : `Door ${d.door}`}</span></button></form>`
      : `<a class="hd-open" href="/sign-in?return_to=${encodeURIComponent(PATH)}">Sign In to Open</a>`;
  const sparks = d.state === "open" ? `<i class="sp" style="left:8%;top:14%"></i><i class="sp" style="right:6%;top:28%;animation-delay:.7s"></i><i class="sp" style="left:22%;bottom:18%;animation-delay:1.4s"></i>` : "";
  return `<li class="${cls}" aria-label="${esc(`${label}, ${when}, ${status}`)}">${flag ? `<span class="flag">${flag}</span>` : ""}<div class="hd-box"><span class="rays"></span>${sparks}<img class="cl" src="${art(BOX[ci])}" alt="" width="256" height="256" loading="lazy" decoding="async"><img class="op" src="${art("box-open")}" alt="" width="256" height="256" loading="lazy" decoding="async"><span class="num">${d.state === "opened" ? "✓" : isCatch ? "★" : d.door}</span></div><span class="hd-wd">${esc(when)}</span><span class="hd-get">${got}</span>${btn}</li>`;
}

const ORN = ["#e2394a", "#1fa36a", "#f0a637", "#1fc3c0", "#b04ad6", "#e2394a", "#1fa36a", "#f0a637", "#1fc3c0", "#b04ad6", "#e2394a", "#f0a637"];
const shortDeal = (t: string) => t.replace(/^Day \d+: /, "").replace(/ Day$/, "");

/* Client script: the tile plays a short opening before its form posts, and the reveal runs its timeline with
   confetti; Skip, Escape, a tap or reduced motion jump to the end. Nothing here grants anything. */
const SCRIPT = `(function(){
var rm=matchMedia('(prefers-reduced-motion: reduce)').matches;
var C=['#ff4d5e','#ffd27a','#2fd47f','#38e6e1','#ffffff','#f0a637'];
(function snow(){var cv=document.querySelector('.hd-snowfx');if(!cv||!cv.getContext)return;var x=cv.getContext('2d'),host=cv.parentNode,W=0,H=0,F=[],vis=true,raf=0,last=0,t=0;
  function size(){var dpr=Math.min(2,devicePixelRatio||1),r=host.getBoundingClientRect();W=r.width;H=r.height;cv.width=W*dpr;cv.height=H*dpr;x.setTransform(dpr,0,0,dpr,0,0);var n=Math.round(Math.min(160,W*H/5200));while(F.length<n)F.push(mk(true));F.length=n}
  function mk(any){var l=Math.random(),z=l<.55?Math.random()*.35:l<.93?.35+Math.random()*.45:1+Math.random()*.6;return{x:Math.random()*W,y:any?Math.random()*H:-12,z:z,r:z>1?5+(z-1)*9:.8+z*z*3.6,v:.25+z*1.1,s:Math.random()*6.28,a:z>1?.2:.3+z*.6}}
  function draw(dt){x.clearRect(0,0,W,H);t+=dt;var wind=Math.sin(t*.00025)*.35;for(var i=0;i<F.length;i++){var f=F[i];f.y+=f.v*dt*.06;f.x+=(wind+Math.sin(t*.0012+f.s)*.35*f.z)*dt*.06;if(f.y>H+6){F[i]=mk(false);continue}if(f.x>W+6)f.x=-6;else if(f.x<-6)f.x=W+6;
    if(f.r>2.6){var g=x.createRadialGradient(f.x,f.y,0,f.x,f.y,f.r*1.6);g.addColorStop(0,'rgba(255,255,255,'+f.a+')');g.addColorStop(1,'rgba(255,255,255,0)');x.fillStyle=g;x.beginPath();x.arc(f.x,f.y,f.r*1.6,0,6.283);x.fill()}else{x.fillStyle='rgba(255,255,255,'+f.a+')';x.beginPath();x.arc(f.x,f.y,f.r,0,6.283);x.fill()}}}
  function loop(now){raf=0;if(!vis||document.hidden)return;var dt=last?Math.min(50,now-last):16;last=now;draw(dt);raf=requestAnimationFrame(loop)}
  function go(){if(!raf&&vis&&!document.hidden){last=0;raf=requestAnimationFrame(loop)}}
  size();addEventListener('resize',size);
  if(rm){draw(0);return}
  if('IntersectionObserver'in window)new IntersectionObserver(function(e){vis=e[0].isIntersecting;go()}).observe(host);
  document.addEventListener('visibilitychange',go);go()})();
document.addEventListener('submit',function(e){
  var f=e.target;if(!f.classList||!f.classList.contains('hd-open-f'))return;
  var b=f.querySelector('button');if(b&&b.disabled){e.preventDefault();return}
  if(b){b.disabled=true;b.textContent='Opening…'}
  if(rm)return;
  e.preventDefault();
  var li=f.closest('.hd-door'),box=li&&li.querySelector('.hd-box');
  if(li)li.classList.add('is-opening');
  setTimeout(function(){if(!box)return;for(var i=0;i<26;i++){var s=document.createElement('i');s.className='hd-burst';var a=Math.random()*6.283,r=60+Math.random()*90;s.style.cssText='--c:'+C[i%C.length]+';--x:'+Math.cos(a)*r+'px;--y:'+(Math.sin(a)*r-30)+'px;--r:'+(Math.random()*720-360)+'deg';box.appendChild(s)}},700);
  setTimeout(function(){HTMLFormElement.prototype.submit.call(f)},1050);
},true);
var rv=document.getElementById('hd-reveal');if(!rv)return;
var close=document.getElementById('hd-close'),cv=rv.querySelector('.hd-rv-fx'),done=false,timers=[];
function count(){rv.querySelectorAll('[data-n]').forEach(function(el){var n=+el.getAttribute('data-n'),li=el.closest('li'),k=li?+li.style.getPropertyValue('--i')||0:0;el.textContent='+0';timers.push(setTimeout(function(){var s=performance.now();(function st(){var p=Math.min(1,(performance.now()-s)/700);el.textContent='+'+Math.round(n*(1-Math.pow(1-p,3))).toLocaleString('en-US');if(p<1&&!done)requestAnimationFrame(st);else el.textContent='+'+n.toLocaleString('en-US')})()},2850+k*220))})}
function finish(){if(done)return;done=true;timers.forEach(clearTimeout);rv.classList.add('done');rv.querySelectorAll('[data-n]').forEach(function(el){el.textContent='+'+(+el.getAttribute('data-n')).toLocaleString('en-US')});if(close)close.focus()}
function confetti(){if(!cv||!cv.getContext)return;var x=cv.getContext('2d'),dpr=Math.min(2,devicePixelRatio||1),W=innerWidth,H=innerHeight;cv.width=W*dpr;cv.height=H*dpr;x.scale(dpr,dpr);
  var cx=W/2,cy=Math.min(H*.32,240),P=[];for(var i=0;i<160;i++){var a=Math.random()*6.283,v=4+Math.random()*9;P.push({x:cx,y:cy,vx:Math.cos(a)*v,vy:Math.sin(a)*v-5,w:6+Math.random()*6,h:8+Math.random()*8,r:Math.random()*6.283,vr:(Math.random()-.5)*.4,c:C[i%C.length],s:i%5===0})}
  var t0=performance.now();(function fr(t){var e=(t-t0)/1000;x.clearRect(0,0,W,H);P.forEach(function(p){p.vy+=.22;p.vx*=.99;p.vy*=.99;p.x+=p.vx;p.y+=p.vy;p.r+=p.vr;x.save();x.globalAlpha=Math.max(0,1-e/3.6);x.translate(p.x,p.y);x.rotate(p.r);x.fillStyle=p.c;if(p.s){x.beginPath();x.arc(0,0,p.w/2.4,0,6.283);x.fill()}else x.fillRect(-p.w/2,-p.h/2,p.w,p.h*Math.abs(Math.cos(p.r*1.6)));x.restore()});if(e<3.6)requestAnimationFrame(fr);else x.clearRect(0,0,W,H)})(t0)}
if(rm){finish();return}
rv.classList.add('go');count();
timers.push(setTimeout(confetti,2150));
timers.push(setTimeout(function(){done=true;rv.classList.add('done');if(close)close.focus()},2850+rv.querySelectorAll('.hd-gets li').length*220+500));
var sk=rv.querySelector('.hd-skip');if(sk)sk.addEventListener('click',function(e){e.stopPropagation();finish()});
rv.addEventListener('click',function(e){if(!done&&!e.target.closest('a'))finish()});
addEventListener('keydown',function(e){if(e.key==='Escape'){if(!done)finish();else if(close)location.href=close.href}});
})();`;

async function render(request: Request, err?: string, status = 200) {
  const url = new URL(request.url);
  const customer = await currentCustomer(db, request);
  const now = clock();
  await settleMega(db, () => now).catch((e) => console.error("[holiday] mega settle", e));
  const [advent, mega, deals, hs] = await Promise.all([adventView(db, customer?.id ?? null, now), megaView(db, customer?.id ?? null, now), seriesView(db, undefined, now), holidaySettings(db)]);
  const L = LEVELS[hs.level] ?? LEVELS.standard;
  const perDoor = L.doorEntries;
  const doorParam = url.searchParams.get("door");
  const shownDoor = doorParam != null && /^\d{1,2}$/.test(doorParam) ? Number(doorParam) : -1;
  const revealDoor = [advent.catchUp, ...advent.doors].find((d) => d.door === shownDoor && d.got);
  const xmas = Date.UTC(2026, 11, 25, 6);
  const daysLeft = Math.max(0, Math.ceil((xmas - now.getTime()) / 86_400_000));
  const fromDoors = mega.byKind.advent ?? 0;
  // Hero scene: today's door number on the gift and the entries it adds (Dec 24 gives more). Central time, CST in December.
  const ctDay = new Date(now.getTime() - 6 * 3_600_000).toISOString().slice(0, 10);
  const todayDoor = advent.doors.find((d) => d.day === ctDay);
  const hero = JSON.stringify({
    rig: assetUrl("cardbit-latch-rig-cut.webp"), box: art("box-red"), lid: art("gift-lid"), base: art("gift-base"),
    bits: assetUrl("cardbit-bits-card-emblem.png"), sparks: assetUrl("cardbit-sparks.svg"), card: assetUrl("cardbit-card-back-en.webp"), ticket: art("icon-ticket"),
    door: todayDoor?.door ?? 0, entries: mega.open ? (todayDoor?.reward.entries ?? perDoor) : 0,
  });

  const need = Math.max(0, ADVENT_CARD_MIN_DOORS - advent.opened);
  const prog = customer
    ? `<div class="hd-prog${advent.cardQualified ? " done" : ""}"><div><div class="row"><b>${advent.opened} ${advent.opened === 1 ? "Door" : "Doors"} Opened</b><span>${advent.cardQualified ? "Christmas Day Card Unlocked!" : advent.cardNeedsPurchase ? `<button type="button" data-cb-buy-cardbits style="all:unset;cursor:pointer;text-decoration:underline">Buy Cardbits to Unlock Your Card</button>` : `${need} More for Your Card`}</span></div><div class="bar" role="progressbar" aria-label="Doors toward the Christmas Day card" aria-valuemin="0" aria-valuemax="${ADVENT_CARD_MIN_DOORS}" aria-valuenow="${Math.min(advent.opened, ADVENT_CARD_MIN_DOORS)}"><i style="width:${Math.max(3, Math.min(100, (advent.opened / ADVENT_CARD_MIN_DOORS) * 100))}%"></i></div></div>
       ${mega.on ? `<a class="ents" href="#mega" style="text-decoration:none;color:inherit">${ico("ticket")}<div><b>${num(fromDoors)}</b><small>Mega Entries From Doors</small></div></a>` : ""}</div>`
    : "";
  const how = `<ol class="hd-how" aria-label="How the Advent Calendar works">
    <li>${ico("gift", "", 128)}<div><b>Open a Door Every Day</b><span>Each door has Cardbits, Sparks or XP.</span></div></li>
    ${mega.open ? `<li class="ent">${ico("ticket", "", 128)}<div><b>Every Door = +${perDoor} Entries</b><span>Into the Christmas Eve Mega Giveaway for ${num(mega.prizes[0] ?? 0)} Cardbits.</span></div></li>` : mega.drawn ? `<li class="ent">${ico("trophy", "", 128)}<div><b>Mega Giveaway Drawn</b><span>${mega.winnerCount} winners shared ${num(mega.prizes.slice(0, mega.winnerCount).reduce((a, b) => a + b, 0))} Cardbits.</span></div></li>` : ""}
    <li>${ico("card", "", 128)}<div><b>Open ${ADVENT_CARD_MIN_DOORS}, Get a Pokémon Card</b><span>For collectors who've bought Cardbits. Latch leaves it in your Vault on Christmas Day.</span></div></li>
  </ol>`;
  const adventSec = `<section class="hd-sec" id="advent" aria-labelledby="hd-advent">
    <h2 id="hd-advent">${ico("gift")} Holiday Advent Calendar</h2>
    <p class="hd-sub">A new door opens at midnight Central. Miss a day and that door locks, so come back daily.</p>
    ${advent.on ? "" : `<p class="hd-soon">${ico("calendar")} Opens Monday, Dec 7</p>`}${prog}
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
    // A deal swapped mid-day (Dec 21 2026: Day 8's 5% Back became Double XP) ends early; the label shows the one that ran last.
    const main = ds.filter((d) => d.kind !== "double_sparks").sort((a, b) => Date.parse(b.endsAt) - Date.parse(a.endsAt))[0] ?? ds[0];
    const y = Math.round(14 * Math.sin((i / 11) * Math.PI));
    return `<li class="hd-orn ${st}" style="--c:${ORN[i]};--y:${y}px"><span class="cap"></span><span class="ball">${day}</span><span class="lbl">${main ? esc(shortDeal(main.title)) : "Surprise"}</span><span class="hd-sr">Dec ${day}${st === "live" ? ", today" : ""}</span></li>`;
  }).join("");
  const dealHref = (k: string) => (k === "free_shipping" ? "/vault" : k === "spark_shop_off" ? "/sparks" : k === "spin_sparks" ? "/rewards" : k === "sellback_bonus" ? "/vault" : "/packs");
  const dealCta = (k: string) => (k === "free_shipping" ? "Ship Cards" : k === "spark_shop_off" ? "Spark Shop" : k === "spin_sparks" ? "Spin Now" : "Open Packs");
  const dealsSec = `<section class="hd-sec" id="twelve" aria-labelledby="hd-deals">
    <h2 id="hd-deals">${ico("tree")} 12 Days of Cardbit</h2>
    <p class="hd-sub">A new deal every day, Dec 14–25.</p>
    <div class="hd-garland"><ol>${ornaments}</ol></div>
    <div class="hd-today" role="status">${ico("gift", "g", 128)}
      <div><small>${live ? "Today's Deal" : "Starts Monday, Dec 14"}</small><p class="t">${live ? esc(dealText(live, live.packId ? PACK_TITLES[live.packId] : null)) : nextDeal ? esc(dealText(nextDeal, nextDeal.packId ? PACK_TITLES[nextDeal.packId] : null)) : "12 Deals, 12 Days"}</p>${live && nextDeal ? `<p class="nx">Tomorrow: ${esc(shortDeal(nextDeal.title))}</p>` : ""}</div>
      ${live ? `<a class="hd-btn gold" href="${dealHref(live.kind)}">${dealCta(live.kind)}</a>` : ""}
    </div>
  </section>`;

  const total = mega.prizes.reduce((a, b) => a + b, 0);
  const joinForm = `<form method="post" class="hd-join-f"><input type="hidden" name="op" value="join">
    <div class="hd-join"><div><label for="hd-state">Your State</label><select id="hd-state" name="state" required><option value="">Choose…</option>${STATES.map((s) => `<option>${s}</option>`).join("")}</select></div><button class="hd-btn red">Join the Drawing</button></div>
    <label class="hd-age" style="margin-top:10px"><input type="checkbox" name="age" value="on" required> I'm 18 or older and live in the US.</label></form>`;
  const you = mega.drawn
    ? `<div class="hd-you" role="status">${ico("trophy", "", 128).replace("<img", '<img style="width:58px;height:58px"')}<div><h3>Winners Drawn</h3><p>${mega.youWon ? `You won ${num(mega.youWon)} Cardbits! They're in your balance.` : "Winners were notified on Cardbit and by email. Happy Holidays!"}</p></div></div>`
    : customer
      ? `<div class="hd-you"><div class="tix">${ico("ticket", "", 128)}<div class="hd-total">${num(mega.entries)}<small>Your Entries · ${num(fromDoors)} from doors · ${num(mega.byKind.purchase ?? 0)} from top-ups · ${num((mega.byKind["12days"] ?? 0) + (mega.byKind["mail-in"] ?? 0))} other</small></div></div>
         <div>${mega.joined ? `<h3>You're in the Drawing</h3><p>Keep opening doors to add more entries.</p>` : `<h3>Join Once to Count Your Entries</h3><p>Entries you earn before joining still count.</p>`}${mega.held ? `<p style="margin-top:6px">Your entries are under review. Email Support@cardbit.com.</p>` : ""}</div>
         ${mega.joined ? `<span class="hd-in">✓ You're In</span>` : mega.open ? joinForm : ""}</div>`
      : `<div class="hd-you">${ico("ticket", "", 128).replace("<img", '<img style="width:58px;height:58px"')}<div><h3>Get in on It</h3><p>Sign in, open doors and join to collect entries.</p></div><a class="hd-btn red" href="/sign-in?return_to=${encodeURIComponent(PATH)}">Sign In</a></div>`;
  const megaSec = `<section class="hd-sec" id="mega" aria-labelledby="hd-mega">
    <h2 id="hd-mega">${ico("trophy")} Christmas Eve Mega Giveaway</h2>
    <p class="hd-sub">${mega.prizes.length} winners share ${num(total)} Cardbits. No purchase necessary.</p>
    <div class="hd-mega">
      <div class="prize"><div class="hd-prizeart" aria-hidden="true"><span class="rays"></span><span class="glow"></span><img class="bx" src="${art("box-gold")}" alt="" width="320" height="320"><img class="tk t1" src="${assetUrl("cardbit-bits-card-emblem.png")}" alt="" width="120" height="140"><img class="tk t2" src="${assetUrl("cardbit-bits-card-emblem.png")}" alt="" width="120" height="140"><img class="tk t3" src="${assetUrl("cardbit-bits-card-emblem.png")}" alt="" width="120" height="140"><i class="sp" style="left:14%;top:22%"></i><i class="sp" style="right:12%;top:12%;animation-delay:.8s"></i><i class="sp" style="right:22%;top:48%;animation-delay:1.5s"></i></div>
        <span class="when">${ico("calendar")} ${mega.drawn ? "Drawn" : "Drawing"} Thu, Dec 24 · 8 PM CT</span>
        <p class="hd-big"><img src="${assetUrl("cardbit-bits-card-emblem.png")}" alt="" width="60" height="70">${num(mega.prizes[0] ?? 0)}</p><span>Cardbits Grand Prize</span>
        ${mega.prizes.length > 1 ? `<p class="hd-plus">+ <b>${mega.prizes.length - 1} more prizes</b> of ${num(mega.prizes[1])} Cardbits</p>` : ""}
      </div>
      <div><h3 style="font:800 1.15rem 'Cardbit Outfit',sans-serif;margin:0 0 10px">${mega.open || !mega.drawn ? "How to Get Entries" : "How Entries Were Earned"}</h3>
        <ul class="hd-ways">
          <li class="top">${ico("gift", "", 128)}<div><b>Open Advent Doors</b><span>Every door Dec 7–24 plus the Bonus Door. Christmas Eve's door gives ${num(perDoor + L.eve.entries)}.</span></div><em>+${perDoor}<small>per door</small></em></li>
          <li>${ico("coins", "", 128)}<div><b>Top Up Cardbits</b><span>Paid Cardbits only, not bonuses.</span></div><em>+1<small>per 100</small></em></li>
          <li>${ico("tree", "", 128)}<div><b>12 Days Deal Days</b><span>Watch for bonus-entry deals Dec 14–25.</span></div><em>Bonus</em></li>
        </ul>
      </div>
    </div>
    ${you}
  </section>`;

  const reveal = revealDoor
    ? (() => {
        const ci = revealDoor.door === 25 || revealDoor.door === 24 ? 2 : revealDoor.door === CATCH_UP_DOOR ? 4 : revealDoor.door % 4;
        const tot = revealDoor.got?.entries && !mega.drawn ? `<p class="hd-rtot">You now have <b>${num(mega.entries)} Mega Giveaway entries</b>.${mega.joined || !mega.on ? "" : " Join the drawing below so they count."}</p>` : "";
        return `<div class="hd-reveal" id="hd-reveal" role="dialog" aria-modal="true" aria-labelledby="hd-rt"><canvas class="hd-rv-fx" aria-hidden="true"></canvas><button type="button" class="hd-skip">Skip</button>
          <div class="hd-rstage" aria-hidden="true"><span class="rays"></span><span class="glow"></span><img class="rv-cl" src="${art(BOX[ci])}" alt="" width="256" height="256"><img class="rv-op" src="${art("box-open")}" alt="" width="256" height="256"></div>
          <div class="hd-rbox"><h2 id="hd-rt">${revealDoor.door === CATCH_UP_DOOR ? "Bonus Door Opened!" : `Door ${revealDoor.door} Opened!`}</h2><ul class="hd-gets">${gotList(revealDoor)}</ul>${tot}<a class="hd-btn gold" href="${PATH}${tot && !mega.joined && mega.on ? "#mega" : "#advent"}" id="hd-close" style="width:100%">Happy Holidays!</a></div></div>`;
      })()
    : "";

  return htmlResponse(
    simplePage(
      "Holiday Event",
      `<style>${CSS}</style><div class="hd">
      ${lights()}
      <div class="hd-hero"><canvas class="hd-snowfx" aria-hidden="true"></canvas>
        <div class="txt"><span class="hd-kick">${ico("calendar")} Dec 7–25</span><h1>Latch's <em>Holiday</em> Countdown</h1><p class="hd-lead">Open a gift every day until Christmas.${mega.open ? ` Every door also adds <b>${perDoor} entries</b> to the Mega Giveaway.` : ""}</p>
          <div class="hd-count"><a class="big" href="#advent">${daysLeft > 0 ? `${daysLeft} ${daysLeft === 1 ? "Day" : "Days"} to Christmas` : "Happy Holidays!"}</a><a href="#advent">${ico("gift")} Advent</a><a href="#twelve">${ico("tree")} 12 Days</a><a href="#mega">${ico("trophy")} Mega Giveaway</a></div></div>
        <div class="hd-stage" aria-hidden="true" data-hero="${esc(hero)}"><img class="hd-tree" src="${art("tree-big")}" alt="" width="384" height="384"><div class="hd-act">${latch()}<div class="hd-hgift"><span class="rays"></span><span class="fl"></span><img class="cl" src="${art("box-red")}" alt="" width="320" height="320"><img class="op" src="${art("box-open")}" alt="" width="320" height="320"><img class="pop pb" src="${assetUrl("cardbit-bits-card-emblem.png")}" alt="" width="120" height="140"><img class="pop pc hd-cb" src="${assetUrl("cardbit-card-back-en.webp")}" alt="" width="120" height="167"></div></div><img class="hd-pile" src="${art("gift-pile")}" alt="" width="256" height="256"></div>
        <div class="hd-ground"></div>
      </div>
      ${how}
      ${err ? `<p class="err hd-err" role="alert">${esc(err)}</p>` : ""}
      ${adventSec}${dealsSec}${megaSec}
      <details class="hd-fine"><summary>Rules &amp; Fine Print</summary><ul>
        <li>For signed-in collectors 18+ in the US. One account per person. Each door allows 3 accounts per internet connection.</li>
        <li>Doors open at 12:00 AM Central and lock at 11:59 PM. A missed door can't be reopened. The Bonus Door can be opened on any one day Dec 7–13.</li>
        <li>Door rewards are fixed. The Door 25 card is for collectors who opened ${ADVENT_CARD_MIN_DOORS}+ doors and have bought Cardbits (a top-up or a paid Pack Pass month) by Christmas Day, and is picked at random from the Advent card pool. If the pool is empty, or you don't qualify, you get 50 Bonus Cardbits instead. A free mail-in postcard also qualifies, no purchase needed.</li>
        <li>Free Mega Giveaway entry by mail: ${MEGA_MAIL_IN_ENTRIES} entry per postcard marked "Mega Giveaway", one per person per day, received Dec 7–22. A postcard also joins you to the drawing. See the <a href="/official-rules#mega">Official Rules</a>.</li>
        <li>Bonus Cardbits and prizes have no cash value and show as a bonus in your history. Doors still open during a cool-off; self-exclusion pauses them. Staff can't win.</li>
        ${mega.commitment ? `<li>Mega drawing commitment (SHA-256 of the secret seed, shown before the drawing): <span class="hd-hash">${esc(mega.commitment)}</span></li>` : ""}
        <li><a href="/official-rules#advent">Official Rules</a> · <a href="/help">How It Works</a> · <a href="/policies">Policies</a></li>
      </ul></details>${reveal}</div><script>${SCRIPT}</script><script src="/site/js/cardbit-holiday-hero.js?v=${HERO_V}" defer></script>`,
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
