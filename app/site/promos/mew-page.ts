// The Green RGB Mew Giveaway page body (cardbit.com/mew). Pure markup: the route (app/routes/mew.tsx) passes in the stored
// state, so this file can't add an entry. Dates, rates and the switch: mew-mode.ts.
//
// Second version (Trevor, Dec 23 2026): "should we have other ways to claim entries? Make the postcard entry more hidden
// too … don't show the double entry days … The page also doesn't look great". The scene is ChatGPT art with an empty light
// beam; the real card's picture floats in it. Postcards and the Double Entry Day dates are only in the Official Rules.
import { SOCIAL, STATES } from "../../giveaway/rules";
import { fastUrl } from "../fast-assets";
import { MEW_ARV_BITS, MEW_CLOSES_UTC, MEW_DAILY, MEW_DRAW_UTC, MEW_FRIEND, MEW_FRIEND_MAX, MEW_ONCE, MEW_OPENS_UTC, MEW_PER_100, MEW_WEEK_BONUS, MEW_WEEK_DAYS, MEW_WHATNOT, MEW_WHATNOT_PLACE, mewBoost, type MewPhase } from "./mew-mode";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" })[c]!);
const num = (n: number) => n.toLocaleString("en-US");

/** join: not signed up or linked yet. ready: done, entries not claimed. */
export type OnceState = "join" | "ready" | "claimed";
export type MewPage = {
  phase: MewPhase; boost: number;
  /** 2 while every action counts twice (mew-mode.ts doubleAll). */
  freeBoost?: number;
  now: number; skew?: number; // skew: how far a staff preview's clock is from the real one
  signedIn: boolean; entries: number; claimed: boolean; needsDetails: boolean; held: boolean;
  claims: number; friends: number; texts: OnceState; discord: OnceState; invite: string | null; // invite: this collector's code
  /** The optional Whatnot step (mew.server.ts mewWhatnot); null hides it. typed and error: a username that didn't work. */
  whatnot: { state: "join" | "name" | "ready" | "claimed"; name: string | null; typed?: string; error?: string } | null;
  /** The free Welcome Pack this collector hasn't opened yet: ready to spin, or after the email and text sign-up. */
  freePack?: "signup" | "ready" | null;
  /** The free Welcome Pack is running: signed-out visitors read that new people get one too. */
  guestPack?: boolean;
  drawn: boolean; won: "pending" | "awarded" | null; participants: number; totalEntries: number;
  commitment: string | null; seed: string | null; snapshotHash: string | null;
  added?: number; // entries just added (the stored claim was found)
  /** A Free Pack event's button in place of the $25 one while it runs (topup-spin.server.ts promoButtonBits). */
  promoBits?: number | null;
  path: string; card: string; bits: string;
};

const ART_V = 5; // bump when the hero art changes
const ART = (name: string) => `/site/img/mew/${name}.webp?v=${ART_V}`;

export const MEW_CSS = `
main{max-width:1100px!important;padding:0!important;margin-top:0!important;border:0!important;background:none!important;box-shadow:none!important}
.mw{--g:#3ef09b;--mut:#b5c9c5;--ln:#21403a;--pn:#0c1918;color:#f6faf9}
.mw h1,.mw h2,.mw h3{font-family:'Cardbit Outfit',sans-serif;font-weight:800}
body:has(.mw){overflow-x:clip}
.mw-hero{position:relative;isolation:isolate;width:100vw;margin-left:calc(50% - 50vw);overflow:hidden}
.mw-scene{position:absolute;z-index:-1;bottom:calc(-.032*min(100vw,1560px));left:50%;width:min(100vw,1560px);aspect-ratio:2/1;transform:translateX(-50%)}
.mw-scene>picture img{display:block;width:100%;height:100%;object-fit:cover;-webkit-mask:linear-gradient(90deg,transparent,#000 12%,#000 90%,transparent),linear-gradient(transparent 6.5%,#000 18%,#000 80%,transparent 96%);-webkit-mask-composite:source-in;mask:linear-gradient(90deg,transparent,#000 12%,#000 90%,transparent),linear-gradient(transparent 6.5%,#000 18%,#000 80%,transparent 96%);mask-composite:intersect}
.mw-card{position:absolute;left:76.6%;top:42.5%;width:18.4%;transform:translate(-50%,-50%);perspective:900px}
.mw-card::before{content:"";position:absolute;inset:-34%;border-radius:50%;background:radial-gradient(closest-side,rgba(130,255,190,.62),rgba(62,240,155,.2) 55%,transparent);animation:mw-glow 3.6s ease-in-out infinite}
.mw-tilt{position:relative;display:block;animation:mw-float 6.5s ease-in-out infinite}
.mw-face{position:relative;display:block;overflow:hidden;border-radius:4.8%/3.45%;transform:rotateX(var(--rx,0deg)) rotateY(var(--ry,0deg));transition:transform .25s ease-out;box-shadow:0 0 0 1.5px rgba(214,255,232,.55),0 0 46px rgba(62,240,155,.75),0 26px 46px rgba(0,0,0,.65)}
.mw-face img{display:block;width:100%;height:auto;aspect-ratio:660/920;object-fit:cover}
.mw-face::after{content:"";position:absolute;inset:-20% -60%;background:linear-gradient(105deg,transparent 42%,rgba(255,255,255,.5) 50%,transparent 58%);transform:translateX(-60%);animation:mw-shine 5.5s ease-in-out 1s infinite}
@keyframes mw-float{0%,100%{transform:translateY(7px) rotate(-1.4deg)}50%{transform:translateY(-7px) rotate(1.4deg)}}
@keyframes mw-glow{50%{opacity:.55;transform:scale(.93)}}
@keyframes mw-shine{0%,55%{transform:translateX(-60%)}85%,100%{transform:translateX(60%)}}
.mw-copy{box-sizing:border-box;width:min(1100px,100vw - 32px);min-height:min(43.5vw,679px);margin:0 auto;padding:40px 0 74px;display:flex;flex-direction:column;justify-content:center;align-items:flex-start}
.mw-copy>*{max-width:560px}
.mw-kick{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 14px}
.mw-chip{padding:5px 13px;border-radius:99px;background:rgba(62,240,155,.15);border:1px solid rgba(62,240,155,.5);color:#a8ffd3;font:800 .9rem 'Cardbit Outfit',sans-serif}
.mw-chip.x2{background:#ffd27a;border-color:#ffd27a;color:#2a1b00}
.mw-hero h1{margin:0 0 12px;text-align:left;font-size:clamp(2.7rem,5.6vw,4.5rem);line-height:.98;letter-spacing:-.02em}
.mw-hero h1 em{display:block;font-style:normal;color:var(--g);text-shadow:0 0 34px rgba(62,240,155,.45)}
.mw-sub{text-wrap:balance;margin:0 0 22px;color:#d3e3df;font-size:1.14rem;line-height:1.5}.mw-sub b{color:#fff}
.mw-worth{display:inline-flex;gap:6px;align-items:center;white-space:nowrap;color:#fff;font:800 1.08rem 'Cardbit Outfit',sans-serif;vertical-align:-5px}.mw-worth img{width:20px;height:22px;object-fit:contain}
.mw-cta{display:flex;flex-wrap:wrap;gap:10px;align-items:center}.mw-cta form,.mw form{margin:0}
.mw-btn{display:inline-grid;place-items:center;min-height:56px;padding:0 28px;border:0;border-radius:15px;background:linear-gradient(180deg,#6bffb8,#2be68b);color:#03170c;font:800 1.14rem 'Cardbit Outfit',sans-serif;text-decoration:none;cursor:pointer;box-shadow:0 0 30px rgba(62,240,155,.45),inset 0 1px 0 rgba(255,255,255,.55)}
.mw-btn.s{background:rgba(5,18,17,.72);color:#d5fff0;box-shadow:inset 0 0 0 1.5px rgba(62,240,155,.55)}
.mw-btn:hover,.mw-mini:hover,.mw-amts button:hover{filter:brightness(1.09)}.mw-btn:active,.mw-mini:active,.mw-amts button:active{transform:translateY(1px)}
.mw a:focus-visible,.mw button:focus-visible,.mw summary:focus-visible{outline:3px solid #fff;outline-offset:2px}
.mw-done{display:inline-flex;gap:8px;align-items:center;min-height:56px;margin:0;padding:0 20px;border-radius:15px;background:rgba(62,240,155,.16);border:1px solid rgba(62,240,155,.45);color:#a8ffd3;font:800 1.04rem/1.25 'Cardbit Outfit',sans-serif}
.mw-pack{display:grid;grid-template-columns:auto minmax(0,1fr);gap:14px 18px;align-items:center;width:100%;box-sizing:border-box;padding:16px 18px;border-radius:20px;background:rgba(6,20,18,.82);border:1.5px solid rgba(62,240,155,.6);box-shadow:0 0 34px rgba(62,240,155,.22)}
.mw .mw-pack h2{margin:0 0 4px;font-size:1.5rem;line-height:1.12;text-wrap:balance}.mw-pack p{margin:0;color:#d3e3df;font-size:1.02rem;line-height:1.4;text-wrap:pretty}.mw-pack .mw-btn{grid-column:1/-1}
.mw-fan{display:flex;padding:0 6px}.mw-fan img{width:46px;height:83px;object-fit:contain;filter:drop-shadow(0 6px 10px rgba(0,0,0,.6))}.mw-fan img:nth-child(1){transform:rotate(-9deg) translate(9px,3px)}.mw-fan img:nth-child(2){position:relative;z-index:1;transform:scale(1.12)}.mw-fan img:nth-child(3){transform:rotate(9deg) translate(-9px,3px)}
.mw-new{flex:1 0 100%;display:flex;gap:12px;align-items:center;margin:0;color:#d3e3df;font-size:1rem;line-height:1.3}.mw-new b{display:block;color:#a8ffd3;font:800 1.16rem/1.2 'Cardbit Outfit',sans-serif}.mw-new .mw-fan img{width:32px;height:58px}
.mw-join{display:grid;grid-template-columns:minmax(0,150px) auto;gap:10px;align-items:end;max-width:430px}
.mw-join label{margin:0 0 5px}.mw-join select{min-height:56px;border-radius:15px}
.mw-join .age{grid-column:1/-1;grid-row:1;display:flex;gap:10px;align-items:center;margin:0;min-height:44px;font-weight:600;font-size:1rem;color:#dff0ec}
.mw-join .age input{flex:none;width:22px;min-height:22px;height:22px;margin:0;accent-color:#3ef09b}
.mw-bar{position:relative;z-index:1;margin-top:-34px!important;display:grid;grid-template-columns:1.1fr 1.5fr 1.1fr;margin:0;padding:0;list-style:none;border-radius:20px;border:1px solid rgba(62,240,155,.34);background:linear-gradient(180deg,rgba(20,48,41,.86),rgba(9,24,22,.94));box-shadow:0 18px 44px rgba(0,0,0,.38)}
.mw-bar.two{grid-template-columns:1fr 1fr}
.mw-bar li{display:flex;flex-direction:column;justify-content:center;padding:16px 24px;min-width:0}.mw-bar li+li{border-left:1px solid rgba(62,240,155,.2)}
.mw-bar span{color:var(--mut);font-size:.95rem;line-height:1.35}
.mw-bar b{font:800 1.8rem/1.15 'Cardbit Outfit',sans-serif;font-variant-numeric:tabular-nums}.mw-bar .g{color:var(--g);font-size:2.2rem}
.mw-clock{display:flex;gap:14px;margin:2px 0 0;padding:0;list-style:none}
.mw-bar .mw-clock li{display:block;padding:0;border:0}.mw-clock b{font-size:1.8rem}.mw-clock small{margin-left:3px;color:var(--mut);font:700 .95rem 'Cardbit Atkinson',sans-serif}
.mw h2{margin:44px 0 14px;font-size:clamp(1.6rem,3.2vw,2.1rem);line-height:1.12;letter-spacing:-.01em}
.mw-ways{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:14px;margin:0;padding:0;list-style:none}
.mw-ways>li{position:relative;grid-column:span 2;display:grid;grid-template-columns:52px minmax(0,1fr);grid-template-rows:auto 1fr auto;gap:4px 14px;padding:20px;border-radius:20px;background:var(--pn);border:1px solid var(--ln)}
.mw-ways>li.big{grid-column:span 3;grid-template-columns:72px minmax(0,1fr);padding:24px}
.mw-ways>li.buy{border-color:rgba(62,240,155,.6);background:radial-gradient(90% 120% at 100% 0,rgba(62,240,155,.22),transparent 62%),var(--pn)}
.mw-ico{grid-row:1/3;width:52px;height:52px;object-fit:contain}.big .mw-ico{width:72px;height:72px}
.mw h3{margin:0;font-size:1.16rem;line-height:1.2}.big h3{font-size:1.4rem}
.mw-ways p{margin:0;color:var(--mut);font-size:1rem;line-height:1.42}
.mw-amt{display:block;margin:0 0 2px;color:var(--g);font:800 1.1rem/1.2 'Cardbit Outfit',sans-serif}.big .mw-amt{font-size:1.3rem}
.mw-amt s{margin-right:6px;color:#7f9691}
.mw-act{grid-column:1/-1;margin-top:12px}
.mw-mini{display:grid;place-items:center;width:100%;min-height:48px;padding:0 12px;border:0;border-radius:13px;background:#0f2a25;box-shadow:inset 0 0 0 1.5px rgba(62,240,155,.5);color:#c9ffe4;font:800 1.02rem 'Cardbit Outfit',sans-serif;text-decoration:none;cursor:pointer}
.mw-mini.p{background:linear-gradient(180deg,#6bffb8,#2be68b);box-shadow:none;color:#03170c}.mw-mini.off{background:#12211f;box-shadow:none;color:#9bb2ad;cursor:default}
.mw-amts{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px}
.mw-amts button{display:grid;gap:1px;justify-items:center;min-height:72px;padding:9px 4px;border:0;border-radius:14px;background:linear-gradient(180deg,#6bffb8,#2be68b);color:#03170c;font:800 1.34rem/1.1 'Cardbit Outfit',sans-serif;cursor:pointer}
.mw-amts small{font:800 .92rem/1.15 'Cardbit Outfit',sans-serif;opacity:.8}
.mw-ways>li.wn{grid-column:1/-1;grid-template-columns:72px minmax(0,1fr) minmax(0,400px);column-gap:20px;align-items:center;border-color:rgba(62,240,155,.6);background:radial-gradient(70% 160% at 0 50%,rgba(62,240,155,.16),transparent 62%),var(--pn);scroll-margin-top:90px}
.wn .mw-ico{grid-row:1/3;align-self:center;border-radius:16px}.wn .mw-amt{font-size:1.7rem;line-height:1.1}.wn>div:not(.mw-act){align-self:end}.wn>p{grid-column:2;align-self:start}.wn .mw-act{grid-column:3;grid-row:1/3;margin:0}
.mw-wnb{display:inline-flex;width:100%;gap:10px;align-items:center;justify-content:center;min-height:56px;padding:0 14px;box-sizing:border-box;border-radius:15px;background:linear-gradient(180deg,#6bffb8,#2be68b);color:#03170c;font:800 1.14rem 'Cardbit Outfit',sans-serif;text-decoration:none;box-shadow:0 0 26px rgba(62,240,155,.35)}.mw-wnb:hover{filter:brightness(1.09)}.mw-wnb:active{transform:translateY(1px)}
.mw-wnb img{width:26px;height:26px;border-radius:7px}
.wn .mw-act>p{margin:9px 2px 0;font-size:.95rem;text-wrap:pretty}
.wn[data-open] .mw-ico{align-self:start}.wn[data-open] .mw-wnb{min-height:44px;background:none;box-shadow:none;color:#c9ffe4;font-size:1rem;text-decoration:underline;text-underline-offset:3px}.wn[data-open] .mw-wnb img{width:20px;height:20px}.wn[data-open] [data-mw-before],.wn:not([data-open]) .mw-wnf{display:none}
.mw-wnf label{margin:0 0 5px;font-size:1rem}.mw-wnf input{min-height:52px;border-radius:13px;font-size:1.06rem}.mw-wnf .mw-mini{min-height:52px;margin-top:9px;font-size:1.08rem}.mw-wnf .err{margin:0 0 9px}
.mw-week{display:grid;grid-template-columns:repeat(6,minmax(0,1fr)) minmax(0,1.5fr);gap:6px;margin:0 0 11px;padding:0;list-style:none}
.mw-week li{display:grid;place-items:center;height:38px;border-radius:11px;background:#12231f;border:1px solid #2a4a42;color:#8fb0a7;font:800 .96rem 'Cardbit Outfit',sans-serif}
.mw-week li.on{background:rgba(62,240,155,.2);border-color:var(--g);color:#a8ffd3}.mw-week li.now{border:2px solid var(--g);color:#fff}
.mw-week li:last-child{background:linear-gradient(180deg,#234a3f,#16332b);border-color:rgba(62,240,155,.6);color:var(--g)}.mw-week li:last-child.on{background:var(--g);color:#03170c}
.mw-road{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:0;margin:0;padding:0;list-style:none}
.mw-road li{position:relative;padding:32px 18px 0 0}
.mw-road li::before{content:"";position:absolute;top:8px;left:0;right:0;height:3px;background:#234039}.mw-road li:last-child::before{right:auto;width:0}
.mw-road li::after{content:"";position:absolute;top:0;left:0;width:19px;height:19px;border-radius:50%;background:#0c1918;border:3px solid #35594f;box-sizing:border-box}
.mw-road li.past::before,.mw-road li.now::before{background:linear-gradient(90deg,var(--g),#234039)}.mw-road li.past::before{background:var(--g)}
.mw-road li.past::after{background:var(--g);border-color:var(--g)}.mw-road li.now::after{background:var(--g);border-color:#d6ffe8;box-shadow:0 0 16px var(--g)}
.mw-road b{display:block;color:var(--g);font:800 1rem 'Cardbit Outfit',sans-serif}.mw-road h3{margin:1px 0 4px}.mw-road p{margin:0;color:var(--mut);font-size:1rem;line-height:1.42}
.mw-fine{margin:34px 0 0;border-radius:16px;background:#0d1416;border:1px solid #233236}
.mw-fine summary{min-height:50px;display:flex;align-items:center;cursor:pointer;padding:0 18px;font:800 1rem 'Cardbit Outfit',sans-serif;list-style:none}
.mw-fine summary::-webkit-details-marker{display:none}.mw-fine summary::after{content:"";margin-left:auto;width:9px;height:9px;border:solid var(--mut);border-width:0 2px 2px 0;transform:translateY(-2px) rotate(45deg)}.mw-fine[open] summary::after{transform:translateY(2px) rotate(-135deg)}
.mw-fine ul{margin:0;padding:0 20px 16px 36px;color:var(--mut);line-height:1.5}.mw-fine li{margin:0 0 5px}.mw-fine code{overflow-wrap:anywhere;font-size:.86em}
.mw-pop{position:fixed;z-index:60;left:50%;top:128px;margin:0;padding:13px 24px;border-radius:99px;background:linear-gradient(180deg,#6bffb8,#2be68b);color:#03170c;font:800 1.25rem 'Cardbit Outfit',sans-serif;white-space:nowrap;box-shadow:0 12px 40px rgba(0,0,0,.55),0 0 40px rgba(62,240,155,.55);transform:translateX(-50%);animation:mw-pop 3.4s cubic-bezier(.2,1.5,.4,1) both;pointer-events:none}
@keyframes mw-pop{0%{opacity:0;transform:translate(-50%,26px) scale(.6)}12%,82%{opacity:1;transform:translate(-50%,0) scale(1)}100%{opacity:0;transform:translate(-50%,-18px) scale(.96)}}
.mw-pv{margin:10px 0;border:1px dashed #5b7076;border-radius:12px;color:#c3d0d2;font-size:.92rem}.mw-pv summary{min-height:44px;display:flex;align-items:center;justify-content:center;gap:6px;padding:0 12px;cursor:pointer}.mw-pv summary b{color:#fff}
.mw-pv nav{display:flex;flex-wrap:wrap;gap:6px 8px;justify-content:center;padding:2px 12px 12px}.mw-pv p{flex:1 0 100%;margin:0;text-align:center}
.mw-rules{max-width:760px;margin:0 auto;line-height:1.6}.mw-rules h3{margin:20px 0 6px}
.mw-pv a{display:grid;place-items:center;min-height:40px;padding:0 11px;border:1px solid #36525a;border-radius:10px;color:#fff;font-weight:700;text-decoration:none}.mw-pv a[aria-current]{background:#00e6e1;border-color:#00e6e1;color:#06181c}
@media(max-width:1000px) and (min-width:761px){.mw-ways>li.big{grid-column:span 6}.mw-ways>li.wn{grid-template-columns:72px minmax(0,1fr) minmax(0,320px)}.mw-copy>*{max-width:52vw}.mw-bar li{padding:14px 16px}}
@media(max-width:760px){
  /* The whole scene shrinks with the screen (never cropped), so the title and the button show above the cookie box (Dec 26 2026). */
  .mw-hero{--s:min(100vw,520px,max(215px,(100svh - 456px)*1.2))}
  .mw-hero.new{--s:min(100vw,520px,max(150px,(100svh - 504px)*1.2))} /* one line about the free pack above the button */
  .mw-hero.more{--s:min(100vw,520px,max(150px,(100svh - 540px)*1.2))} /* the entry form or the free pack stands under the title */
  .mw-scene{position:relative;bottom:auto;left:auto;width:100vw;max-width:var(--s);margin:calc(var(--s)*-.035) auto 0;aspect-ratio:1;transform:none}
  .mw-scene>picture img{-webkit-mask:linear-gradient(transparent,#000 7%,#000 80%,transparent 99%),linear-gradient(90deg,transparent,#000 11%,#000 89%,transparent);-webkit-mask-composite:source-in;mask:linear-gradient(transparent,#000 7%,#000 80%,transparent 99%),linear-gradient(90deg,transparent,#000 11%,#000 89%,transparent);mask-composite:intersect}
  .mw-card{left:50%;top:42%;width:45%}
  .mw-copy{min-height:0;margin-top:calc(var(--s)*-.155);padding:0 0 20px;align-items:center;text-align:center}
  .mw-kick{justify-content:center;margin-bottom:6px}
  .mw-hero h1{text-align:center;font-size:clamp(2.1rem,10.4vw,3.1rem);margin-bottom:6px}.mw-hero h1 em{display:inline}
  .mw-sub{font-size:1.06rem;line-height:1.38;margin-bottom:12px}
  .mw-pack{gap:12px 14px;padding:14px;text-align:left}.mw .mw-pack h2{margin:0 0 3px;font-size:1.32rem}.mw-pack p{font-size:.98rem}.mw-fan{padding:0 2px}.mw-fan img{width:38px;height:69px}
  .mw-new{justify-content:center;gap:8px;text-align:left;font-size:.94rem}.mw-new b{font-size:1.08rem}.mw-new .mw-fan{padding:0}.mw-new .mw-fan img{width:24px;height:43px}
  .mw-cta,.mw-cta form,.mw-btn{width:100%}.mw-btn{min-height:52px}.mw-done{width:100%;justify-content:center;text-align:center;box-sizing:border-box}
  .mw-join{grid-template-columns:minmax(0,112px) minmax(0,1fr);max-width:none;width:100%;gap:4px 8px;text-align:left}.mw-join .mw-btn{padding:0 8px;font-size:1.08rem}.mw-join select{min-height:52px;padding-left:12px;padding-right:8px}
  .mw-bar{margin-top:0!important;grid-template-columns:1fr 1fr;border-radius:18px}.mw-bar.two{grid-template-columns:1fr}.mw-bar li{padding:13px 16px}.mw-bar>li.w{order:1;grid-column:1/-1;border-left:0;border-top:1px solid rgba(62,240,155,.2)}
  .mw-bar.two>li{border-left:0!important}.mw-bar b{font-size:1.4rem}.mw-bar .g{font-size:1.9rem}.mw-clock{gap:16px}.mw-clock b{font-size:1.6rem}
  .mw h2{margin:32px 0 11px}
  .mw-ways{grid-template-columns:1fr;gap:10px}.mw-ways>li,.mw-ways>li.big{grid-column:auto;padding:16px;border-radius:18px}
  .mw-ways>li.big{grid-template-columns:58px minmax(0,1fr)}.big .mw-ico{width:58px;height:58px}.big h3{font-size:1.28rem}
  .mw-ways>li.wn{grid-column:auto;grid-template-columns:58px minmax(0,1fr);column-gap:14px}.wn .mw-ico{width:58px;height:58px;align-self:start}.wn .mw-act{grid-column:1/-1;grid-row:auto;margin-top:12px}.wn .mw-amt{font-size:1.55rem}
  .mw-amts{gap:7px}.mw-amts button{font-size:1.2rem;min-height:66px}.mw-amts small{font-size:.86rem}
  .mw-road{grid-template-columns:1fr}.mw-road li{padding:0 0 22px 36px}.mw-road li:last-child{padding-bottom:0}
  .mw-road li::before{top:4px;bottom:-4px;left:8px;right:auto;width:3px;height:auto}.mw-road li.now::before{background:linear-gradient(var(--g),#234039)}.mw-road li::after{top:2px}
  .mw-pop{top:92px;font-size:1.12rem}
}
@media(max-width:374px){.mw-hero.new{--s:min(100vw,max(140px,(100svh - 510px)*1.2))}.mw-new{gap:6px;font-size:.9rem}.mw-new b{font-size:1rem}.mw-new .mw-fan img{width:20px;height:36px}}
@media(prefers-reduced-motion:reduce){.mw-card::before,.mw-tilt,.mw-face::after{animation:none}.mw-face::after{display:none}.mw-pop{animation:none}}
`;

const signIn = (p: MewPage, cls: string, label: string) => `<a class="${cls}" href="/sign-in?return_to=${encodeURIComponent(p.path)}">${label}</a>`;
const claimForm = (cls: string, label: string, what = "") => `<form method="post">${what ? `<input type="hidden" name="what" value="${what}">` : ""}<button class="${cls}">${label}</button></form>`;

const fan = `<span class="mw-fan" aria-hidden="true">${["gold", "booster", "crown"].map((n) => `<img src="${fastUrl(`pack-${n}-side.webp`)}" alt="" width="96" height="173" decoding="async">`).join("")}</span>`;

const free = (p: MewPage) => p.freeBoost ?? 1;
/** "+100 Entries", with the usual number struck out while everything counts twice. */
const amt = (p: MewPage, n: number) => `${free(p) > 1 ? `<s>+${num(n)}</s>` : ""}+${num(n * free(p))}`;

/** The banner's action for where this collector is right now. */
function heroAction(p: MewPage) {
  if (p.won === "awarded") return `<a class="mw-btn" href="/vault">See It in Your Vault</a>`;
  if (p.won === "pending") return `<a class="mw-btn" href="mailto:Support@cardbit.com?subject=Green%20RGB%20Mew%20Giveaway">Email Support@cardbit.com</a>`;
  if (p.phase === "draw" || p.phase === "closed") return `<a class="mw-btn s" href="https://discord.gg/F9Z6jbgj4Y" target="_blank" rel="noopener">${p.drawn ? "Join Our Discord" : "Watch in Our Discord"}</a>`;
  // Half of the Mew ad's visitors left without tapping Sign In (Dec 26 2026), and nothing here said that new people get a free pack too.
  if (!p.signedIn) return `${p.guestPack ? `<p class="mw-new">${fan}<span><b>New Here? Get a Free Pack Too</b> When You Join Our Emails and Texts</span></p>` : ""}${signIn(p, "mw-btn", "Sign In to Enter Free")}`;
  if (p.held) return `<p class="mw-done">Your Entries Are Under Review. Email Support@cardbit.com.</p>`;
  // The Mew ad's visitors never saw their free pack: this page is not the shop, where its window opens by itself (Dec 26 2026).
  if (p.claimed && p.freePack)
    return `<div class="mw-pack">${fan}
      <div><h2>Your Free Pack Is Waiting</h2><p>${p.freePack === "signup" ? "Join Our Emails and Text Alerts, Then Spin. No Purchase Needed." : "Spin for One Random Pack on Us. No Purchase Needed."}</p></div>
      <a class="mw-btn" href="/packs?free-pack=1">Spin For My Free Pack</a></div><a class="mw-btn s" href="#mw-ways">Get More Mew Entries</a>`;
  if (p.claimed) return `<p class="mw-done" role="status">✓ Claimed Today. Back at Midnight CT</p><a class="mw-btn s" href="#mw-ways">Get More Entries</a>`;
  if (p.needsDetails)
    return `<form method="post" class="mw-join"><div><label for="mw-state">Your State</label><select id="mw-state" name="state" required><option value="">Choose…</option>${STATES.map((s) => `<option>${s}</option>`).join("")}</select></div>
      <label class="age"><input type="checkbox" name="age" value="on" required> I'm 18 or older and live in the US.</label><button class="mw-btn">Enter Free: +${MEW_DAILY * free(p)} Entries</button></form>`;
  return `${claimForm("mw-btn", `Claim ${MEW_DAILY * free(p)} Free Entries`)}<a class="mw-btn s" href="#mw-ways">More Ways to Enter</a>`;
}

function heroText(p: MewPage): [string, string] {
  const worth = `<span class="mw-worth"><img src="${p.bits}" alt="">${num(MEW_ARV_BITS)} Cardbits</span>`;
  if (p.won === "awarded") return ["The Mew <em>Is Yours!</em>", "It's in your Vault. Keep it, sell it back, or ship it free with insurance and a signature."];
  if (p.won === "pending") return ["You Were <em>Drawn!</em>", "Email <b>Support@cardbit.com</b> from your account's email within 7 days to confirm and claim your RGB Mew."];
  if (p.drawn) return ["The Winner <em>Is Drawn</em>", "Thanks for entering! We've told the winner on Cardbit, and they have 7 days to confirm. If they don't, a backup is next."];
  if (p.phase === "closed") return ["Entries Are <em>Closed</em>", "One collector wins the <b>Mew G/RGB</b>. Watch the live drawing Friday, Jan 29 at 8 PM CT on Discord and Instagram."];
  if (p.claimed && p.freePack && !p.held) return ["You're <em>In!</em>", "Today's free Mew entries are saved. Come back after midnight CT for more."];
  return ["Win an <em>RGB Mew</em>", `Worth ${worth}. One collector wins it live on Friday, Jan&nbsp;29.`];
}

const icon = (src: string) => `<img class="mw-ico" src="${src}" alt="" width="72" height="72" loading="lazy" decoding="async">`;
/** Top-up amounts in the Buy card (purchased Cardbits). The Buy Cardbits window opens on the one tapped. */
const BUY_BITS = [1000, 2500, 5000, 10_000];

function ways(p: MewPage) {
  const x = p.boost, per$ = MEW_PER_100 * x;
  // Seven boxes: the days claimed since the last bonus. Right after a 7th claim all seven stay lit until tomorrow.
  const mod = p.claims % MEW_WEEK_DAYS, lit = p.claimed && p.claims && !mod ? MEW_WEEK_DAYS : mod, next = p.claimed ? -1 : lit;
  const week = `<ol class="mw-week" aria-label="${lit} of ${MEW_WEEK_DAYS} days claimed">${Array.from({ length: MEW_WEEK_DAYS }, (_, i) => `<li class="${i < lit ? "on" : i === next && p.signedIn ? "now" : ""}">${i === MEW_WEEK_DAYS - 1 ? `+${MEW_WEEK_BONUS * free(p)}` : i < lit ? "✓" : i + 1}</li>`).join("")}</ol>`;
  const claim = !p.signedIn ? signIn(p, "mw-mini", "Sign In") : p.claimed ? `<span class="mw-mini off">✓ Claimed Today</span>` : p.needsDetails ? `<a class="mw-mini" href="#mw-top">Enter Free</a>` : claimForm("mw-mini", `Claim ${MEW_DAILY * free(p)} Free Entries`);
  const once = (what: "texts" | "discord", state: OnceState, href: string, label: string) =>
    !p.signedIn ? signIn(p, "mw-mini", "Sign In") : state === "claimed" ? `<span class="mw-mini off">✓ Entries Added</span>` : state === "ready" ? (p.needsDetails ? `<a class="mw-mini" href="#mw-top">Enter Free First</a>` : claimForm("mw-mini p", `Claim ${MEW_ONCE * free(p)} Entries`, what)) : `<a class="mw-mini" href="${href}">${label}</a>`;
  const invite = p.invite ? `<button type="button" class="mw-mini" data-mw-invite="${esc(p.invite)}">Share My Invite Link</button>` : p.signedIn ? `<a class="mw-mini" href="/rewards#invite">Invite a Friend</a>` : signIn(p, "mw-mini", "Sign In");
  return `<h2 id="mw-ways">Get More Entries</h2><ul class="mw-ways">
    <li class="big buy">${icon(ART("icon-buy"))}<div><span class="mw-amt">${x > 1 ? `<s>+${MEW_PER_100}</s>` : ""}+${per$} Entries per $1</span><h3>Buy Cardbits</h3></div><p>No limit, and you still spend every Cardbit on packs and cards.</p>
      <div class="mw-act mw-amts">${BUY_BITS.map((b) => (b === 2500 && p.promoBits) || b).map((b) => `<button type="button" data-mw-buy="${b}" aria-label="Buy $${b / 100} of Cardbits, adds ${num((b / 100) * per$)} entries">$${b / 100}<small>+${num((b / 100) * per$)}</small></button>`).join("")}</div></li>
    <li class="big">${icon(ART("icon-daily"))}<div><span class="mw-amt">${free(p) > 1 ? `${amt(p, MEW_DAILY)} Entries Today` : `+${MEW_DAILY} Entries Every Day`}</span><h3>Free Daily Entries</h3></div><p>One free tap a day. Every ${MEW_WEEK_DAYS}th day you claim adds ${MEW_WEEK_BONUS * free(p)} more.</p>
      <div class="mw-act">${week}${claim}</div></li>
    ${whatnotWay(p)}
    <li>${icon("/site/img/badges/friend-1.webp")}<div><span class="mw-amt">${amt(p, MEW_FRIEND)} Entries per Friend</span><h3>Invite Friends</h3></div><p>When a new friend's first top-up is $20 or more.${p.friends ? ` <b>${p.friends} of ${MEW_FRIEND_MAX} so far.</b>` : ""}</p><div class="mw-act">${invite}</div></li>
    <li>${icon(ART("icon-texts"))}<div><span class="mw-amt">${amt(p, MEW_ONCE)} Entries Once</span><h3>Get Text Alerts</h3></div><p>Hear about drops and events first.</p><div class="mw-act">${once("texts", p.texts, "/welcome", "Join Text Alerts")}</div></li>
    <li>${icon("/site/assets/cardbit-giveaway-discord.png")}<div><span class="mw-amt">${amt(p, MEW_ONCE)} Entries Once</span><h3>Link Your Discord</h3></div><p>The live drawing happens there.</p><div class="mw-act">${once("discord", p.discord, "/account/discord", "Link Discord")}</div></li></ul>`;
}

/**
 * The optional Whatnot step. The invite comes first; the username box waits for the tap (MEW_SCRIPT), as in the Daily
 * Giveaway. The link is the plain invite: anything added to it could cost the referral. cardbit-site-pulse.js counts the tap
 * under data-place.
 */
function whatnotWay(p: MewPage) {
  const w = p.whatnot;
  if (!w) return "";
  const open = w.state === "name" || !!w.error, claim = `Claim ${num(MEW_WHATNOT * free(p))} Entries`;
  const form = `<form method="post" class="mw-wnf"><input type="hidden" name="what" value="whatnot">${w.error ? `<p class="err" id="mw-wn-err" role="alert">${esc(w.error)}</p>` : ""}<label for="mw-wn-name">Your Whatnot Username</label><input id="mw-wn-name" name="username" value="${esc(w.typed ?? w.name ?? "")}" placeholder="@yourname" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="60" required${w.error ? ` aria-invalid="true" aria-describedby="mw-wn-err"` : ""}><button class="mw-mini p">${claim}</button></form>`;
  const join = `<a class="mw-wnb" href="${SOCIAL.whatnot.href}" target="_blank" rel="noopener" data-mw-wn data-place="${MEW_WHATNOT_PLACE}"><img src="/site/assets/cardbit-giveaway-whatnot.png" alt="" width="26" height="26"><span data-mw-wn-label>${open ? "Open Whatnot Again" : "Join Whatnot, Get $25"}</span></a>`;
  const act = !p.signedIn ? signIn(p, "mw-mini", "Sign In") : w.state === "claimed" ? `<span class="mw-mini off">✓ Entries Added</span>` : p.needsDetails ? `<a class="mw-mini" href="#mw-top">Enter Free First</a>`
    : w.state === "ready" && !w.error ? `<form method="post"><input type="hidden" name="what" value="whatnot"><button class="mw-mini p">${claim}</button></form><p>For your Whatnot account <b>@${esc(w.name ?? "")}</b>.</p>`
      : `${form}${join}<p data-mw-before>Then come back here and type your Whatnot username. Already on Whatnot? Tap it too.</p>`;
  return `<li class="wn" id="mw-whatnot"${open ? " data-open" : ""}><img class="mw-ico" src="/site/assets/cardbit-giveaway-whatnot.png" alt="" width="72" height="72" loading="lazy" decoding="async"><div><span class="mw-amt">${amt(p, MEW_WHATNOT)} Entries Once</span><h3>Sign Up for Whatnot</h3></div><p>That's ${MEW_WHATNOT / MEW_DAILY} days of free entries at once. It's free and optional, and new Whatnot buyers get $25 to spend there.</p><div class="mw-act">${act}</div></li>`;
}

export function mewHtml(p: MewPage) {
  const [title, sub] = heroText(p), open = p.phase === "open" || p.phase === "soon";
  const until = p.phase === "soon" ? MEW_OPENS_UTC : p.phase === "open" ? MEW_CLOSES_UTC : MEW_DRAW_UTC, s = Math.max(0, Math.floor((until - p.now) / 1000));
  const clock: [string, number][] = [["d", Math.floor(s / 86_400)], ["h", Math.floor(s / 3600) % 24], ["m", Math.floor(s / 60) % 60], ["s", s % 60]];
  const mine = p.signedIn ? `<li><span>Your Entries</span><b class="g">${num(p.entries)}</b></li>` : "";
  const bar = p.drawn
    ? `<ul class="mw-bar${mine ? "" : " two"}">${mine}<li><span>Collectors Entered</span><b>${num(p.participants)}</b></li><li${mine ? ` class="w"` : ""}><span>Total Entries</span><b>${num(p.totalEntries)}</b></li></ul>`
    : p.phase === "draw" ? ""
      : `<ul class="mw-bar${mine ? "" : " two"}">${mine}<li class="w"><span>${p.phase === "soon" ? "Entries Open In" : p.phase === "open" ? "Entries Close In" : "Live Drawing In"}</span><ul class="mw-clock" data-until="${until - (p.skew ?? 0)}" aria-label="Time left">${clock.map(([l, n]) => `<li><b>${String(n).padStart(2, "0")}</b><small>${l}</small></li>`).join("")}</ul></li><li><span>Live Drawing</span><b>Fri, Jan 29</b><span>8 PM CT</span></li></ul>`;
  const at = p.phase === "soon" ? -1 : p.phase === "open" ? 0 : p.phase === "closed" ? 1 : p.drawn ? 3 : 2;
  const road = ([["Sat, Dec 26", "Entries Open", `Claim ${MEW_DAILY} free entries every day through Jan 28.`], ["Thu, Jan 28", "Entries Close", "At 11:59 PM CT. Every entry is one chance."], ["Fri, Jan 29", "Live Drawing", "8 PM CT on Discord and Instagram. One winner, picked at random."], ["After the Drawing", "It's in Your Vault", "Keep it, sell it back, or we ship it free with insurance and a signature."]] as const)
    .map(([when, what, text], i) => `<li class="${i < at ? "past" : i === at ? "now" : ""}"><b>${when}</b><h3>${what}</h3><p>${text}</p></li>`).join("");
  return `<style>${MEW_CSS}</style><div class="mw" id="mw-top">${p.added ? `<p class="mw-pop" role="status">+${num(p.added)} Entries!</p>` : ""}
  <section class="mw-hero${open && p.signedIn && !p.held && (p.claimed ? p.freePack : p.needsDetails) ? " more" : open && !p.signedIn && p.guestPack ? " new" : ""}"><div class="mw-scene"><picture><source media="(max-width:760px)" srcset="${ART("hero-tall")}"><img src="${ART("hero-wide")}" alt="" width="2000" height="1000" fetchpriority="high"></picture>
      <div class="mw-card"><span class="mw-tilt"><span class="mw-face"><img src="${esc(p.card)}" alt="RGB Mew card, Mew G/RGB from the Pokémon 30th Celebration set" width="660" height="920" decoding="async" fetchpriority="high"></span></span></div></div>
    <div class="mw-copy">${open ? `<p class="mw-kick"><span class="mw-chip">Free to Enter</span>${p.boost > 1 ? `<span class="mw-chip x2">${free(p) > 1 ? "2× Every Entry Until Midnight CT" : "Double Entries Today"}</span>` : ""}</p>` : ""}
      <h1>${title}</h1><p class="mw-sub">${sub}</p><div class="mw-cta">${heroAction(p)}</div></div></section>
  ${bar}
  ${open ? ways(p) : ""}
  <h2>How It Works</h2><ol class="mw-road">${road}</ol>
  <details class="mw-fine"><summary>Rules &amp; Fine Print</summary><ul>
    <li>No purchase necessary to enter or win, and every entry has the same chance. The <a href="/official-rules#mew">Official Rules</a> list every way to enter, including free ones. Odds depend on how many entries we receive.</li>
    <li>For US residents 18+ (50 states and DC). One account per person, 3 accounts per internet connection. Staff and their households can't win.</li>
    <li>The prize is one Mew G/RGB from the Pokémon 30th Celebration set, English, Near Mint, ungraded.</li>
    <li>Entries count from 12:00 AM CT on Dec 26, 2026 to 11:59 PM CT on Jan 28, 2027. Bonus Cardbits, gift cards, Sell Back Cardbits, the Welcome Pack and Demo Openings add no entries. A refunded or disputed payment loses its entries.</li>
    ${p.whatnot ? `<li>Whatnot is optional. One Whatnot username counts for one Cardbit account. The invite is Poke-Collect's, and Poke-Collect may get a referral reward from Whatnot. Whatnot doesn't sponsor or run this giveaway.</li>` : ""}
    <li>Text alerts are optional and never required to buy. Message and data rates may apply. Reply STOP to opt out.</li>
    <li>The winner confirms by email within 7 days and sends a tax form (W-9) before the card is released. If they don't, a backup winner is next.</li>
    ${p.commitment ? `<li>Sealed drawing code, set before the first entry: <code>${esc(p.commitment)}</code></li>` : ""}
    ${p.seed ? `<li>Opened drawing code: <code>${esc(p.seed)}</code>. Entry list fingerprint: <code>${esc(p.snapshotHash ?? "")}</code></li>` : ""}
    <li><a href="/official-rules#mew">Official Rules</a> · <a href="/help#hiw-mew">How It Works</a> · <a href="/policies">Policies</a></li>
  </ul></details></div>`;
}

export const MEW_SCRIPT = `(function(){
var ck=document.querySelector('.mw-clock');
if(ck){var bs=ck.querySelectorAll('b'),until=+ck.dataset.until,t=setInterval(function(){var s=Math.max(0,Math.floor((until-Date.now())/1000)),v=[Math.floor(s/86400),Math.floor(s/3600)%24,Math.floor(s/60)%60,s%60];bs.forEach(function(b,i){var x=String(v[i]).padStart(2,'0');if(b.textContent!==x)b.textContent=x});if(!s){clearInterval(t);setTimeout(function(){location.reload()},4000+Math.random()*8000)}},1000)}
document.querySelectorAll('.mw form').forEach(function(f){f.addEventListener('submit',function(e){if(f.dataset.sent){e.preventDefault();return}f.dataset.sent='1';var b=f.querySelector('button');if(b)b.textContent='Adding Your Entries…'})});
document.querySelectorAll('[data-mw-buy]').forEach(function(b){b.addEventListener('click',function(){var n=+b.dataset.mwBuy,a=window.CardbitSiteAuth;if(a&&a.buy)a.buy(n);else location.assign('/cardbits?cb_buy='+n)})});
var wn=document.querySelector('.wn'),wj=wn&&wn.querySelector('[data-mw-wn]');
if(wj){var tapped=function(e){if(e.type==='auxclick'&&e.button!==1)return;if(wn.hasAttribute('data-open'))return;setTimeout(function(){wn.setAttribute('data-open','');wj.querySelector('[data-mw-wn-label]').textContent='Open Whatnot Again';wn.scrollIntoView({block:'nearest'});var i=wn.querySelector('#mw-wn-name');if(i)i.focus({preventScroll:true})},0)};wj.addEventListener('click',tapped);wj.addEventListener('auxclick',tapped);
var bad=wn.querySelector('.err');if(bad){wn.scrollIntoView({block:'center'});wn.querySelector('#mw-wn-name').focus({preventScroll:true})}}
var iv=document.querySelector('[data-mw-invite]');
if(iv)iv.addEventListener('click',function(){var u=location.origin+'/mew?ref='+iv.dataset.mwInvite,say=function(m){var o=iv.dataset.t||(iv.dataset.t=iv.textContent);iv.textContent=m;setTimeout(function(){iv.textContent=o},2600)};
if(navigator.share&&matchMedia('(pointer:coarse)').matches){navigator.share({title:'Win an RGB Mew',text:'Win an RGB Mew on Cardbit. It’s free to enter!',url:u}).catch(function(){});return}
(navigator.clipboard?navigator.clipboard.writeText(u):Promise.reject()).then(function(){say('✓ Link Copied')},function(){say(u.replace(/^https?:\\/\\//,''))})});
var fc=document.querySelector('.mw-face'),hero=document.querySelector('.mw-hero');
if(fc&&matchMedia('(hover:hover) and (prefers-reduced-motion:no-preference)').matches){hero.addEventListener('pointermove',function(e){var r=fc.getBoundingClientRect(),x=(e.clientX-r.left-r.width/2)/innerWidth,y=(e.clientY-r.top-r.height/2)/innerHeight;fc.style.setProperty('--ry',(x*34).toFixed(1)+'deg');fc.style.setProperty('--rx',(-y*26).toFixed(1)+'deg')});hero.addEventListener('pointerleave',function(){fc.style.removeProperty('--ry');fc.style.removeProperty('--rx')})}
if(/[?&]added=/.test(location.search)&&history.replaceState){var q=new URLSearchParams(location.search);q.delete('added');history.replaceState(history.state,'',location.pathname+(q.toString()?'?'+q:'')+location.hash)}
addEventListener('pageshow',function(e){if(e.persisted)location.reload()});
})();`;

/** Staff preview states: nothing is read or saved. Sample numbers only. */
export const MEW_PREVIEWS = { whatnot: "Whatnot: New", "whatnot-back": "Whatnot: After the Tap", "whatnot-ready": "Whatnot: Username on File", "whatnot-done": "Whatnot: Claimed", enter: "First Visit", open: "Ready to Claim", claimed: "Claimed", pack: "Claimed, Free Pack Waiting", double: "A Double Day", guest: "Signed Out", closed: "Entries Closed", won: "Winner", drawn: "Not Drawn" } as const;
export type MewPreview = keyof typeof MEW_PREVIEWS;
export const isMewPreview = (v: string | null): v is MewPreview => !!v && Object.hasOwn(MEW_PREVIEWS, v);
export function previewMew(view: MewPreview): Omit<MewPage, "path" | "card" | "bits" | "added"> {
  const day = view === "double" ? "2027-01-15" : view === "closed" || view === "won" || view === "drawn" ? "2027-01-29" : "2027-01-05";
  // The same clock time as now, moved to the day being shown (the drawing's own day jumps to after 8 PM CT once drawn).
  const drawn = view === "won" || view === "drawn", real = Date.now(), now = drawn ? MEW_DRAW_UTC + 3_600_000 : Date.parse(day + "T06:00:00Z") + Math.min((real - 6 * 3_600_000) % 86_400_000, view === "closed" ? 19 * 3_600_000 : 86_399_000);
  const fresh = view === "enter" || view === "guest", claims = fresh ? 0 : view === "claimed" ? 6 : 5, wnDone = view === "whatnot-done";
  return {
    phase: drawn ? "draw" : view === "closed" ? "closed" : "open", boost: mewBoost(day, now), now, skew: now - real, signedIn: view !== "guest",
    entries: fresh ? 0 : claims * MEW_DAILY + 1200 + MEW_FRIEND + MEW_ONCE + (wnDone ? MEW_WHATNOT : 0), claimed: view === "claimed" || view === "pack" || view.startsWith("whatnot"), freePack: view === "pack" ? "signup" : null, guestPack: view === "guest",
    whatnot: view === "whatnot-back" ? { state: "name", name: null } : view === "whatnot-ready" ? { state: "ready", name: "yourname" } : { state: wnDone ? "claimed" : "join", name: null }, needsDetails: fresh, held: false,
    claims, friends: fresh ? 0 : 1, texts: fresh ? "join" : "claimed", discord: fresh ? "join" : "ready", invite: view === "guest" ? null : "SAMPLE1",
    drawn, won: view === "won" ? "pending" : null, participants: drawn ? 2140 : 0, totalEntries: drawn ? 1_284_500 : 0, commitment: null, seed: null, snapshotHash: null,
  };
}
/** live: the giveaway is already open, so the way back is the page itself. */
export const mewPreviewBar = (path: string, view: MewPreview | "rules", live = false) => `<details class="mw-pv"><summary>Staff Preview: <b>${view === "rules" ? "Official Rules" : MEW_PREVIEWS[view]}</b> (Change)</summary><nav aria-label="Staff preview"><p>Sample numbers, nothing is saved.</p>${(Object.keys(MEW_PREVIEWS) as MewPreview[]).map((v) => `<a href="${path}?view=${v}"${v === view ? ' aria-current="page"' : ""}>${MEW_PREVIEWS[v]}</a>`).join("")}<a href="${path}?view=rules"${view === "rules" ? ' aria-current="page"' : ""}>Official Rules</a>${live ? `<a href="${path}">Back to the Live Page</a>` : `<a href="/">See the Home Page</a><a href="${path}?stop=1">Turn Off Preview</a>`}</nav></details>`;
