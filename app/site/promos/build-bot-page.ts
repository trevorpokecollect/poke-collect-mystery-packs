// The Build-A-BitBot page body (Trevor, Jan 1 2027). Pure markup: the route (app/routes/build-a-bitbot.tsx) passes in
// the stored state, so this file can't pay anything. Art: build-bot-art.ts.
import { BOT_NAME, PARTS, PART_COUNT, SECTIONS, botSvg, partSvg } from "./build-bot-art";
import { BUILD_BOT_DAYS, BUILD_BOT_START_UTC } from "./build-bot-mode";

/** Rewards (Trevor's decision card, Jan 1 2027). How It Works, Policies, Ask Latch and the chat tip name them too. */
export const DAILY_BITS = 50;
export const BONUS_BITS = 250;
export const BONUS_EVERY = 5;
/** What the nth claim pays: the daily Cardbits, plus the bonus on parts 5, 10, 15 and 20. Later days pay the daily only. */
export const claimBits = (nth: number) => DAILY_BITS + (nth <= PART_COUNT && nth % BONUS_EVERY === 0 ? BONUS_BITS : 0);

export type BuildPage = {
  claims: number; // days claimed so far; parts are this, up to 20
  claimedToday: boolean; signedIn: boolean;
  bought: boolean; // only accounts that have bought Cardbits can add parts; anyone else signed in gets a Buy button
  day: number; // event day, 1 to 27; above 27 once it's over
  now: number; skew?: number; path: string; next?: string;
  bits: string; // the Cardbit picture
  added?: { part: number; bits: number } | null; // just claimed: plays the landing
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" })[c]!);
const num = (n: number) => n.toLocaleString("en-US");

export const BUILD_CSS = `
main{max-width:1100px!important;padding:22px 18px 44px!important}
.bb{--cy:#35e1ff;--mut:#c3d0d2;--ok:#8ff0c0;overflow-x:clip;color:#f6faf9}
.bb-hero{position:relative;overflow:hidden;display:grid;grid-template-columns:1.1fr 1fr;align-items:center;gap:12px;min-height:420px;padding:0 42px;border-radius:26px;border:1px solid rgba(53,225,255,.28);box-shadow:0 24px 60px rgba(0,0,0,.4);background:radial-gradient(420px 360px at 76% 46%,rgba(53,225,255,.2),transparent 72%),linear-gradient(rgba(53,225,255,.055) 1px,transparent 1px) 0 0/28px 28px,linear-gradient(90deg,rgba(53,225,255,.055) 1px,transparent 1px) 0 0/28px 28px,linear-gradient(180deg,#071a21,#04262e)}
.bb-hero h1{margin:0 0 10px;text-align:left;font:800 clamp(2.3rem,5vw,3.6rem)/1 'Cardbit Outfit',sans-serif}
.bb-lead{margin:0 0 20px;max-width:30em;color:#dbe8ea;font-size:1.08rem;line-height:1.45}
.bb-prog{max-width:400px;margin:0 0 20px}
.bb-prog p{display:flex;justify-content:space-between;gap:10px;margin:0 0 8px;font:800 1rem/1.2 'Cardbit Outfit',sans-serif}
.bb-prog p span{color:var(--mut)}
.bb-track{position:relative;height:12px;border-radius:9px;background:#0a1417;border:1px solid #2b474e;overflow:hidden}
.bb-track i{display:block;height:100%;border-radius:9px;background:linear-gradient(90deg,#00b9d6,#35e1ff)}
.bb-track::after{content:'';position:absolute;inset:0;background:linear-gradient(90deg,transparent calc(100% - 2px),#04191f 0) 0 0/25% 100%}
.bb-go{position:relative;display:inline-grid;place-items:center;min-height:56px;padding:0 28px;border:0;border-radius:15px;background:#00e6e1;color:#06181c;font:800 1.16rem 'Cardbit Outfit',sans-serif;text-decoration:none;cursor:pointer;box-shadow:0 4px 0 #00807f,0 12px 30px rgba(0,230,225,.3)}
.bb-go:hover{filter:brightness(1.08)}.bb-go:focus-visible{outline:3px solid #fff;outline-offset:2px}
.bb-hero form{margin:0}
.bb-pay{display:flex;align-items:center;gap:7px;margin:14px 0 0;font:800 1rem 'Cardbit Outfit',sans-serif}
.bb-pay img{width:24px;height:24px;object-fit:contain}
.bb-wait{margin:0;font:800 1.05rem/1.4 'Cardbit Outfit',sans-serif;color:var(--ok)}
.bb-wait b{display:block;color:#fff;font-size:1.5rem;font-variant-numeric:tabular-nums}
.bb-stage{position:relative;display:grid;place-items:center;padding:16px 0}
.kb-bot{display:block;width:100%;max-width:400px;height:auto;overflow:visible}
.kb-p.off *{fill:none!important;stroke:#3d7686!important;stroke-width:1.5!important;stroke-dasharray:4 3!important;filter:none!important;opacity:1!important}
.kb-p.off.next *{stroke:var(--cy)!important;stroke-width:2.2!important}
.kb-p.next{animation:bb-next 1.8s ease-in-out infinite}
@keyframes bb-next{50%{opacity:.35}}
.kb-p.drop{animation:bb-drop .75s cubic-bezier(.3,1.4,.5,1) .25s both;transform-box:fill-box;transform-origin:50% 50%}
@keyframes bb-drop{0%{opacity:0;transform:translateY(-70px) rotate(-14deg) scale(1.5)}60%{opacity:1}100%{opacity:1;transform:none}}
.kb-bot.alive .kb-all{animation:bb-alive 2.4s ease-in-out infinite;transform-origin:132px 232px}
@keyframes bb-alive{0%,100%{transform:scale(1,1)}50%{transform:scale(1.012,.982)}}
.bb-got{position:absolute;left:50%;bottom:14px;transform:translateX(-50%);display:grid;justify-items:center;gap:2px;width:max-content;max-width:94%;padding:11px 20px;border-radius:16px;background:rgba(4,16,20,.93);border:1px solid var(--cy);text-align:center;box-shadow:0 10px 34px rgba(0,0,0,.5);animation:bb-pop .4s cubic-bezier(.2,1.5,.4,1) .8s both}
.bb-got.up{bottom:auto;top:14px}
.bb-got b{display:flex;align-items:center;gap:7px;font:800 1.35rem/1.15 'Cardbit Outfit',sans-serif}.bb-got b img{width:26px;height:26px;object-fit:contain}
.bb-got span{color:#dbe8ea;font-size:.98rem}
@keyframes bb-pop{from{opacity:0;transform:translateX(-50%) scale(.6)}}
.bb h2{margin:34px 0 4px;font:800 clamp(1.5rem,3.2vw,2rem)/1.15 'Cardbit Outfit',sans-serif}
.bb-sub{margin:0 0 18px;color:var(--mut);font-size:1.02rem;line-height:1.5}
.bb-sets{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.bb-set{padding:14px;border-radius:18px;background:linear-gradient(180deg,#0b171c,#101d20);border:1px solid #22363b}
.bb-set.done{border-color:rgba(143,240,192,.5)}.bb-set.now{border-color:rgba(53,225,255,.6)}
.bb-set header{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 10px}
.bb-set h3{margin:0;font:800 1.12rem/1.2 'Cardbit Outfit',sans-serif}
.bb-prize{display:flex;align-items:center;gap:5px;font:800 .95rem/1.2 'Cardbit Outfit',sans-serif;text-align:right}
.bb-prize img{width:19px;height:19px;object-fit:contain}.bb-set.done .bb-prize{color:var(--ok)}
.bb-row{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:7px;margin:0;padding:0;list-style:none}
.bb-row li{display:flex;flex-direction:column;align-items:center;gap:5px;padding:8px 3px;border-radius:12px;background:#0a1317;text-align:center;border:1px solid transparent}
.bb-row li.on{background:#10282f}.bb-row li.next{border-color:var(--cy)}
.bb-row svg{display:block;width:100%;height:54px;overflow:visible}
.bb-row span{font-size:.8rem;line-height:1.15;color:#9fb0b3}.bb-row li.on span,.bb-row li.next span{color:#eef6f7}
.bb-pv{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;justify-content:center;margin:0 0 14px;padding:10px 12px;border:1px dashed #5b7076;border-radius:14px;color:#c3d0d2;font-size:.9rem}
.bb-pv span{display:flex;flex-wrap:wrap;gap:6px;justify-content:center}.bb-pv span a{display:grid;place-items:center;min-width:40px;min-height:40px;padding:0 6px;border:1px solid #36525a;border-radius:10px;color:#fff;font-weight:700;text-decoration:none}.bb-pv span a[aria-current]{background:#00e6e1;border-color:#00e6e1;color:#06181c}.bb-pv .t{display:grid;place-items:center;min-height:40px}
.bb-fine{margin:26px 0 0;border-radius:14px;background:#0d1416;border:1px solid #233236}
.bb-fine summary{cursor:pointer;padding:14px 16px;font:800 1rem 'Cardbit Outfit',sans-serif}
.bb-fine ul{margin:0;padding:0 20px 16px 34px;color:var(--mut);line-height:1.5}
@media (max-width:760px){
  main{padding:14px 12px 36px!important}
  .bb-hero{grid-template-columns:1fr;gap:0;min-height:0;padding:20px 16px 22px;text-align:center;background-position:50% 30%,0 0,0 0,0 0}
  .bb-hero h1{text-align:center;font-size:2.3rem;margin-bottom:8px}.bb-lead{margin:0 auto;font-size:1rem}
  .bb-hero .txt{display:contents}.bb-hero h1{order:1}.bb-lead{order:2}.bb-stage{order:3;padding:8px 0 10px}.bb-prog{order:4;width:100%;max-width:none;margin:0 0 16px}.bb-act{order:5}
  .kb-bot{max-width:250px}.bb-go{width:100%;max-width:340px}.bb-pay{justify-content:center}
  .bb-sets{grid-template-columns:1fr;gap:12px}.bb-set{padding:12px 10px}.bb-row{gap:5px}.bb-row svg{height:46px}.bb-row span{font-size:.75rem}
}
@media (prefers-reduced-motion:reduce){.kb-p.next,.kb-p.drop,.kb-bot.alive .kb-all,.bb-got{animation:none!important}}
`;

/** Claim days still possible, today included while it's unclaimed. */
const daysLeft = (p: BuildPage) => Math.max(0, BUILD_BOT_DAYS - p.day + (p.claimedToday ? 0 : 1));

/** One line under the parts heading: the daily rule, and how many days can still be missed. */
function paceLine(p: BuildPage, have: number) {
  const need = PART_COUNT - have, spare = daysLeft(p) - need;
  if (p.day > BUILD_BOT_DAYS) return "Build-A-BitBot ended January 28.";
  if (!need) return `${BOT_NAME} is finished. Come back each day through January 28 for ${DAILY_BITS} more Bonus Cardbits.`;
  const base = `One part a day through January 28. Every ${BONUS_EVERY} parts pays ${BONUS_BITS} extra Bonus Cardbits.`;
  if (spare < 0) return `${base} There aren't enough days left to finish ${BOT_NAME}, but your daily Cardbits and part bonuses still count.`;
  return `${base} ${spare ? `You can miss ${spare} more ${spare === 1 ? "day" : "days"} and still finish ${BOT_NAME}.` : `Add a part every day from here to finish ${BOT_NAME}.`}`;
}

function actionHtml(p: BuildPage, have: number) {
  if (p.day > BUILD_BOT_DAYS) return `<p class="bb-wait">${have >= PART_COUNT ? `✓ ${BOT_NAME} Is Yours` : "This Event Has Ended"}</p>`;
  if (p.claimedToday) {
    if (p.day === BUILD_BOT_DAYS) return `<p class="bb-wait">✓ Done for Today. That Was the Last Day!</p>`;
    const next = BUILD_BOT_START_UTC + p.day * 86_400_000, s = Math.max(0, Math.floor((next - p.now) / 1000));
    const t = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, "0")).join(":");
    return `<p class="bb-wait">✓ ${have >= PART_COUNT ? "Done for Today. More Cardbits In" : "Part Added. Next One In"}<b class="bb-clock" data-until="${next - (p.skew ?? 0)}">${t}</b></p>`;
  }
  const nth = p.claims + 1, pay = `<p class="bb-pay"><img src="${p.bits}" alt="">+${claimBits(nth)} Bonus Cardbits Today</p>`;
  if (!p.signedIn) return `<a class="bb-go" href="/sign-in?return_to=${encodeURIComponent(p.path)}">Sign In to Build</a>${pay}`;
  if (!p.bought) return `<button type="button" class="bb-go" data-cb-buy-cardbits>Buy Cardbits to Unlock</button>${pay}`;
  return `<form method="post"><button class="bb-go">${have >= PART_COUNT ? "Get Today's Cardbits" : "Add Today's Part"}</button></form>${pay}`;
}

export function buildHtml(p: BuildPage) {
  const have = Math.min(p.claims, PART_COUNT), a = p.added, got = a?.part ? PARTS[a.part - 1] : null;
  const waiting = !p.claimedToday && p.day <= BUILD_BOT_DAYS;
  const landed = a ? `<div class="bb-got${a.part && a.part <= 10 ? " up" : ""}" role="status"><b><img src="${p.bits}" alt="">+${num(a.bits)} Cardbits</b><span>${got ? (a.part === PART_COUNT ? `${BOT_NAME} Is Alive!` : `${got.name} Added`) : "See You Tomorrow"}</span></div>` : "";
  const sets = SECTIONS.map((name, i) => {
    const parts = PARTS.slice(i * BONUS_EVERY, (i + 1) * BONUS_EVERY), end = (i + 1) * BONUS_EVERY, done = have >= end, now = !done && have >= end - BONUS_EVERY;
    const prize = `+${BONUS_BITS}${end === PART_COUNT ? ` and ${BOT_NAME}` : " Cardbits"}`;
    return `<section class="bb-set${done ? " done" : now ? " now" : ""}"><header><h3>${name}</h3><span class="bb-prize"><img src="${p.bits}" alt="">${done ? "✓ " : ""}${prize}</span></header><ul class="bb-row">${parts.map((x) => `<li class="${x.n <= have ? "on" : x.n === have + 1 && waiting ? "next" : ""}">${partSvg(x, x.n > have)}<span>${esc(x.name)}</span></li>`).join("")}</ul></section>`;
  }).join("");
  return `<style>${BUILD_CSS}</style><div class="bb">
  <section class="bb-hero"><div class="txt"><h1>Build-A-BitBot</h1>
    <p class="bb-lead">Add one part a day and get ${DAILY_BITS} Bonus Cardbits each time. Add all ${PART_COUNT} and ${BOT_NAME}, a BitBot you can't get any other way, is yours.</p>
    <div class="bb-prog"><p>${have} of ${PART_COUNT} Parts <span>Ends Jan 28</span></p><div class="bb-track" role="progressbar" aria-label="Parts added" aria-valuemin="0" aria-valuemax="${PART_COUNT}" aria-valuenow="${have}"><i style="width:${(have / PART_COUNT) * 100}%"></i></div></div>
    <div class="bb-act">${actionHtml(p, have)}</div></div>
    <div class="bb-stage">${botSvg(have, { drop: a?.part || null, next: waiting })}${landed}</div></section>
  <h2>${BOT_NAME}'s Parts</h2>
  <p class="bb-sub">${p.signedIn && !p.bought ? "Build-A-BitBot is for collectors who've bought Cardbits. " : ""}${paceLine(p, have)}</p>
  <div class="bb-sets">${sets}</div>
  <details class="bb-fine"><summary>Rules &amp; Fine Print</summary><ul>
    <li>For collectors 18+ in the US whose account has bought Cardbits: a credited top-up (not a gift card) or a paid Pack Pass month, not refunded. One account per person, 3 accounts per internet connection.</li>
    <li>Saturday, January 2 to Thursday, January 28, 2027. Each day runs from 12:00 AM to 11:59 PM Central. A missed day can't be made up, but it never takes parts away.</li>
    <li>Each day gives one part and ${DAILY_BITS} Bonus Cardbits. Parts 5, 10, 15 and 20 pay ${BONUS_BITS} more. After part 20, each remaining day still gives ${DAILY_BITS} Bonus Cardbits.</li>
    <li>Rewards are fixed and the same for everyone; nothing is random. ${BOT_NAME} is a profile icon with no cash value and can't be traded or sold. It joins your BitBots once all ${PART_COUNT} parts are on.</li>
    <li>Bonus Cardbits have no cash value and show as a bonus in your history. You can still add parts during a cool-off; self-exclusion pauses them.</li>
    <li><a href="/help#hiw-build-bot">How It Works</a> · <a href="/policies">Policies</a></li>
  </ul></details></div>`;
}

const STEPS = [0, 1, 4, 9, 14, 19, 20];
export const previewBar = (path: string, have: number, bought: boolean) => `<nav class="bb-pv" aria-label="Staff preview"><b>Staff Preview: Nothing Is Paid</b><span>${STEPS.map((n) => `<a href="${path}?parts=${n}"${n === have ? ' aria-current="page"' : ""}>${n}</a>`).join("")}</span><a class="t" href="${path}?parts=0${bought ? "&bought=0" : ""}">${bought ? "See It Before a Purchase" : "See It After a Purchase"}</a><a class="t" href="/">See the Home Page</a><a class="t" href="${path}?stop=1">Turn Off Preview</a></nav>`;

/** Counts down to the next part. */
export const BUILD_SCRIPT = `(function(){var b=document.querySelector('.bb-clock');if(!b)return;var u=+b.dataset.until;setInterval(function(){var s=Math.max(0,Math.floor((u-Date.now())/1000)),t=[Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(function(n){return String(n).padStart(2,'0')}).join(':');if(b.textContent!==t)b.textContent=t},1000)})();`;
