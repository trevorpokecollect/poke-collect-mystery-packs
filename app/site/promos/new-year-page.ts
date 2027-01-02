// The New Year Countdown page body (Trevor, Dec 23 2026: "another promotion similar to the advent calendar of the new
// year countdown. Something that makes you want to log in every day"). Seven firework rockets, one a day, Dec 26 to
// Jan 1. Pure markup: the route (app/routes/new-year.tsx) passes in the stored state, so this file can't pay anything.
import { BUILD_BOT_PATH, buildBotLive } from "./build-bot-mode";
import { NEW_YEAR_END_UTC, NEW_YEAR_UTC } from "./new-year-mode";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" })[c]!);

export type RocketState = "launched" | "missed" | "open" | "locked";
export type RocketReward = { bits?: number; sparks?: number };
/** launched: how many of the first six are done (New Year's Day rocket only). */
export type Rocket = { left: number; day: string; reward: RocketReward; state: RocketState; launched?: number };

/** Days left until 2027 → that day's fixed reward, the same for everyone. Raised on Dec 25 2026 ("increase the new years
 *  rewards a lot"): all Bonus Cardbits, no Sparks. How It Works, Policies and the chat tip name these amounts too. */
export const ROCKETS: readonly Omit<Rocket, "state">[] = [
  { left: 6, day: "2026-12-26", reward: { bits: 100 } },
  { left: 5, day: "2026-12-27", reward: { bits: 100 } },
  { left: 4, day: "2026-12-28", reward: { bits: 150 } },
  { left: 3, day: "2026-12-29", reward: { bits: 150 } },
  { left: 2, day: "2026-12-30", reward: { bits: 200 } },
  { left: 1, day: "2026-12-31", reward: { bits: 300 } },
  { left: 0, day: "2027-01-01", reward: { bits: 1000 } },
];
/** Rockets to launch Dec 26-31 for the New Year's Day gift. */
export const FINAL_MIN_ROCKETS = 5;

const num = (n: number) => n.toLocaleString("en-US");
export const rewardText = (r: RocketReward) => (r.bits ? `${num(r.bits)} Bonus Cardbits` : `${num(r.sparks ?? 0)} Sparks`);
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const COLORS = ["cyan", "violet", "rose"] as const;

export type CountdownPage = {
  rockets: Rocket[]; signedIn: boolean; now: number;
  bought: boolean; // only accounts that have bought Cardbits can launch; anyone else signed in gets a Buy button
  skew?: number; path: string; next?: string; // skew: how far a staff preview's clock is from the real one
  // next: where the reveal's Continue goes
  art: (name: string) => string; // ChatGPT-made art in img/new-year/
  sheets: string[]; // firework footage, the same sprite sheets as the home banner
  bits: string; sparks: string; rig: string; // real brand art
  revealed?: Rocket | null;
};

export const COUNTDOWN_CSS = `
main{max-width:1100px!important;padding:22px 18px 44px!important}
.ny{--gold:#ffd27a;--cy:#5fe9ff;--mut:#c3d0d2;overflow-x:clip;color:#f6faf9}
.ny-hero{position:relative;overflow:hidden;isolation:isolate;display:grid;grid-template-columns:1.2fr 1fr;align-items:end;min-height:400px;padding:0 38px;border-radius:26px;background:var(--ny-wide) 50% 100%/cover no-repeat,linear-gradient(180deg,#020b10,#04191f 70%,#0b2229);border:1px solid rgba(95,233,255,.28);box-shadow:0 24px 60px rgba(0,0,0,.4)}
.ny-sky{position:absolute;inset:0;width:100%;height:100%;z-index:-1;pointer-events:none}
.ny-hero .txt{align-self:center;padding:34px 0}
.ny-hero h1{margin:0 0 18px;text-align:left;font:800 clamp(2.3rem,5.4vw,3.8rem)/1 'Cardbit Outfit',sans-serif;text-shadow:0 2px 18px rgba(0,0,0,.65)}
.ny-hero h1 em{display:block;font-style:normal;color:var(--gold)}
.ny-next{margin:0 0 8px;font:800 1rem 'Cardbit Outfit',sans-serif;color:#e6f4f6;text-shadow:0 1px 6px rgba(0,0,0,.7)}
.ny-clock[hidden]{display:none!important}
.ny-clock{display:flex;gap:10px;margin:0;padding:0;list-style:none}
.ny-clock li{min-width:76px;padding:11px 8px 9px;border-radius:14px;text-align:center;background:rgba(5,14,18,.78);border:1px solid rgba(95,233,255,.3)}
.ny-clock b{display:block;font:800 2.1rem/1 'Cardbit Outfit',sans-serif;font-variant-numeric:tabular-nums;color:#fff}
.ny-clock span{display:block;margin-top:5px;font-size:.8rem;color:var(--mut)}
.ny-stage{align-self:stretch;min-height:300px}
.ny h2{display:flex;gap:12px;align-items:center;margin:34px 0 4px;font:800 clamp(1.5rem,3.2vw,2rem)/1.15 'Cardbit Outfit',sans-serif}
.ny h2 img{width:44px;height:44px;object-fit:contain}
.ny-after{display:flex;margin:-4px 0 22px}
.ny-sub{margin:0 0 20px;color:var(--mut);font-size:1.02rem;line-height:1.5}
.ny-row{display:grid;grid-template-columns:repeat(6,minmax(0,1fr)) minmax(0,1.45fr);gap:12px;margin:0;padding:0;list-style:none;align-items:stretch}
.ny-day{position:relative;display:flex;flex-direction:column;align-items:center;gap:8px;padding:12px 8px 12px;border-radius:18px;background:linear-gradient(180deg,#0b171c,#101d20);border:1px solid #22363b;text-align:center}
.ny-pic{position:relative;display:flex;align-items:center;justify-content:center;width:100%;height:172px}
.ny-pic img{display:block;width:auto;max-width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 10px 14px rgba(0,0,0,.5))}
.ny-num{position:absolute;left:50%;top:53.5%;transform:translate(-50%,-50%) rotate(1deg);font:800 1.7rem/1 'Cardbit Outfit',sans-serif;color:#fff;text-shadow:0 2px 6px rgba(0,0,0,.6)}
.ny-when{font:800 .88rem/1.2 'Cardbit Outfit',sans-serif;color:#dbe6e8}
.ny-get{display:inline-flex;gap:4px;align-items:center;min-height:28px;white-space:nowrap;font:800 .86rem/1.1 'Cardbit Outfit',sans-serif;color:#fff}
.ny-get img{flex:none;width:18px;height:18px;object-fit:contain}
.ny-foot{margin-top:auto;width:100%;min-height:44px;display:grid;place-items:center;font:800 .88rem 'Cardbit Outfit',sans-serif;color:#9fb0b3}
.ny-foot form{margin:0;width:100%}
.ny-go{display:grid;place-items:center;width:100%;min-height:44px;padding:0 6px;border:0;border-radius:12px;background:#00e6e1;color:#06181c;font:800 1rem 'Cardbit Outfit',sans-serif;text-decoration:none;cursor:pointer}
.ny-go:hover{filter:brightness(1.08)}.ny-go:focus-visible{outline:3px solid #fff;outline-offset:2px}
.ny-launch.big{margin:0}.ny-launch.big .ny-go,.ny-go.big{position:relative;overflow:hidden;width:auto;max-width:320px;min-height:56px;padding:0 26px;border-radius:15px;font-size:1.18rem;box-shadow:0 4px 0 #00807f,0 12px 30px rgba(0,230,225,.35)}
.ny-launch.big .ny-go::after,.ny-go.big::after{content:'';position:absolute;top:0;bottom:0;left:-60%;width:40%;background:linear-gradient(100deg,transparent,rgba(255,255,255,.7),transparent);transform:skewX(-20deg);animation:ny-shine 3.6s ease-in-out infinite}
@keyframes ny-shine{0%,62%{transform:translateX(0) skewX(-20deg)}100%{transform:translateX(475%) skewX(-20deg)}}
.ny-day.open{border-color:var(--cy);background:radial-gradient(160px 150px at 50% 36%,rgba(95,233,255,.3),transparent 72%),#0d1c21;box-shadow:0 0 0 1px var(--cy),0 12px 34px rgba(95,233,255,.2)}
.ny-day.open .ny-when{color:var(--cy)}
/* The rocket and its number wiggle as one, on their own layer: redrawing the shadow each cycle froze the page for 0.3 s. */
.ny-day.open .ny-pic{animation:ny-ready 2.6s ease-in-out infinite;transform-origin:50% 95%;will-change:transform}
/* Never exactly upright: Chrome on Windows can stall about 0.25 s each time a layer goes from no turn to a turn. */
@keyframes ny-ready{0%,70%,100%{transform:rotate(.02deg)}76%{transform:translate(-1px,-2px) rotate(-1.6deg)}82%{transform:translate(1px,-4px) rotate(1.6deg)}88%{transform:translate(-1px,-3px) rotate(-1deg)}94%{transform:translateY(-1px) rotate(.02deg)}}
.ny-day.launched .ny-foot{color:#8ff0c0}
.ny-day.missed{opacity:.62}
.ny-day.final{background:radial-gradient(240px 200px at 50% 30%,rgba(255,210,122,.26),transparent 72%),#15180f;border-color:rgba(255,210,122,.55)}
.ny-day.final .ny-when,.ny-day.final .ny-get{color:var(--gold)}
.ny-day.final .ny-num{font-size:1.3rem}
.ny-pv{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;justify-content:center;margin:0 0 14px;padding:10px 12px;border:1px dashed #5b7076;border-radius:14px;color:#c3d0d2;font-size:.9rem}
.ny-pv span{display:flex;flex-wrap:wrap;gap:6px}.ny-pv span a{display:grid;place-items:center;min-width:40px;min-height:40px;padding:0 8px;border:1px solid #36525a;border-radius:10px;color:#fff;font-weight:700;text-decoration:none}.ny-pv span a[aria-current]{background:#00e6e1;border-color:#00e6e1;color:#06181c}.ny-pv .t{display:grid;place-items:center;min-height:40px}
@media(max-width:560px){.ny-pv{padding:10px 6px}.ny-pv span{gap:4px;flex-wrap:nowrap}.ny-pv span a{min-width:34px;padding:0 6px}}
.ny-fine{margin:26px 0 0;border-radius:14px;background:#0d1416;border:1px solid #233236}
.ny-fine summary{cursor:pointer;padding:14px 16px;font:800 1rem 'Cardbit Outfit',sans-serif}
.ny-fine ul{margin:0;padding:0 20px 16px 34px;color:var(--mut);line-height:1.5}
.ny-reveal{position:fixed;inset:0;z-index:2147482000;display:grid;place-items:center;background:#050C0E}
.ny-reveal video{position:absolute;left:50%;top:50%;width:min(100vw,100vh);height:min(100vw,100vh);transform:translate(-50%,-50%);object-fit:cover;-webkit-mask-image:linear-gradient(90deg,transparent,#000 14%,#000 86%,transparent),linear-gradient(transparent,#000 14%,#000 93%,transparent);-webkit-mask-composite:source-in;mask-image:linear-gradient(90deg,transparent,#000 14%,#000 86%,transparent),linear-gradient(transparent,#000 14%,#000 93%,transparent);mask-composite:intersect}
.ny-win{position:relative;display:grid;justify-items:center;gap:14px;padding:20px;text-align:center;opacity:0;transform:scale(.7)}
.ny-reveal.cut video{display:none}
.ny-reveal.shown .ny-win{opacity:1;transform:none;transition:opacity .25s,transform .45s cubic-bezier(.2,1.5,.4,1)}
.ny-win img{width:min(210px,50vw);height:auto;filter:drop-shadow(0 0 34px rgba(95,233,255,.55))}
.ny-win h2{margin:0;font-size:clamp(1.9rem,6vw,2.8rem)}
.ny-win .ny-go{width:auto;min-width:200px}
.ny-skip{position:absolute;z-index:2;right:16px;top:16px;min-height:44px;padding:0 18px;border-radius:12px;border:1px solid #36525a;background:#0d1a1e;color:#fff;font:800 .95rem 'Cardbit Outfit',sans-serif;cursor:pointer}
.ny-reveal.shown .ny-skip{display:none}
@media (max-width:900px){.ny-row{grid-template-columns:repeat(3,minmax(0,1fr))}.ny-day.final{grid-column:1/-1}.ny-pic{height:150px}.ny-day.final .ny-pic{height:190px}}
@media (max-width:640px){
  main{padding:14px 12px 36px!important}
  .ny-hero{grid-template-columns:1fr;min-height:0;padding:0 18px;text-align:center;background-image:var(--ny-tall),linear-gradient(180deg,#020b10,#04191f 70%,#0b2229)}
  .ny-hero .txt{padding:26px 0 0}.ny-hero h1{text-align:center;font-size:2.35rem;margin-bottom:14px}
  .ny-clock{justify-content:center;gap:7px}.ny-clock li{min-width:0;flex:1;max-width:78px}.ny-clock b{font-size:1.6rem}
  .ny-launch.big .ny-go,.ny-go.big{width:100%;max-width:300px;margin:0 auto}.ny-stage{min-height:242px}
  .ny h2{margin-top:26px}.ny-row{gap:8px}.ny-day{padding:10px 6px}.ny-pic{height:128px}.ny-num{font-size:1.35rem}.ny-get{font-size:.78rem;gap:3px;white-space:nowrap}.ny-get img{width:16px;height:16px}.ny-when{font-size:.82rem}
}
@media (max-width:400px){.ny-day:not(.final) .ny-get{font-size:.72rem;gap:2px}.ny-day:not(.final) .ny-get img{width:14px;height:14px}}
@media (max-width:350px){.ny-day:not(.final) .ny-get img{display:none}}
@media (prefers-reduced-motion:reduce){.ny-day.open .ny-pic,.ny-go::after{animation:none!important}.ny-reveal.shown .ny-win{transition:none}}
`;

const rewardChip = (r: RocketReward, p: CountdownPage) =>
  r.bits ? `<span class="ny-get"><img src="${p.bits}" alt="">${num(r.bits)} Cardbits</span>`
  : `<span class="ny-get"><img src="${p.sparks}" alt="">${num(r.sparks ?? 0)} Sparks</span>`;

const launchForm = (r: Rocket, p: CountdownPage, label: string, size = "") =>
  p.signedIn && !p.bought ? `<button type="button" class="ny-go${size}" data-cb-buy-cardbits${size ? "" : ` aria-label="Buy Cardbits to Unlock"`}>${size ? "Buy Cardbits to Unlock" : "Unlock"}</button>`
  : p.signedIn ? `<form method="post" class="ny-launch${size}"><input type="hidden" name="op" value="launch"><input type="hidden" name="left" value="${r.left}"><button class="ny-go">${label}</button></form>`
  : `<a class="ny-go${size}" href="/sign-in?return_to=${encodeURIComponent(p.path)}">${size ? "Sign In to Launch" : "Sign In"}</a>`;

/** Whether 5 of the first 6 can still happen: after two missed rockets the page stops offering the New Year's Day one. */
const reachable = (p: CountdownPage) => p.rockets.filter((r) => r.left && r.state !== "missed").length >= FINAL_MIN_ROCKETS;
const finalFoot = (r: Rocket, p: CountdownPage) =>
  !reachable(p) ? `Needs ${FINAL_MIN_ROCKETS} of 6 Launches`
  : r.launched ? (r.launched >= FINAL_MIN_ROCKETS ? "✓ Ready for New Year's Day" : `${r.launched} of ${FINAL_MIN_ROCKETS} Launched`)
  : `Launch ${FINAL_MIN_ROCKETS} of 6 to Unlock`;

function tile(r: Rocket, i: number, p: CountdownPage) {
  const final = r.left === 0, d = new Date(r.day + "T12:00:00Z");
  const when = final ? "New Year's Day" : `${WD[d.getUTCDay()]}, Dec ${d.getUTCDate()}`;
  const pic = r.state === "launched" ? p.art("burst-badge") : r.state === "missed" ? p.art("rocket-used") : p.art(final ? "rocket-gold" : `rocket-${COLORS[i % 3]}`);
  const label = final ? "2027" : String(r.left);
  const foot = r.state === "launched" ? "✓ Launched" : r.state === "missed" ? "Missed" : r.state === "locked" ? (final ? finalFoot(r, p) : "Locked")
    : launchForm(r, p, "Launch");
  return `<li class="ny-day ${r.state}${final ? " final" : ""}"><div class="ny-pic"><img src="${pic}" alt="" width="265" height="420" decoding="async"${r.state === "open" ? "" : ` loading="lazy"`}>${r.state === "launched" ? "" : `<span class="ny-num">${label}</span>`}</div><span class="ny-when">${esc(when)}</span>${rewardChip(r.reward, p)}<div class="ny-foot">${foot}</div></li>`;
}

const ended = (p: CountdownPage) => p.now >= NEW_YEAR_END_UTC;
/** Jan 2 2027 on: links in old emails still open this page, so it says it's over and points to the event that took its place. */
const endedNote = (now: number) =>
  `<p class="ny-sub">The countdown has ended. Gifts from rockets you launched are already in your Cardbits.</p>${buildBotLive(now) ? `<p class="ny-after"><a class="ny-go big" href="${BUILD_BOT_PATH}">See Build-A-BitBot</a></p>` : ""}`;

export function countdownHtml(p: CountdownPage) {
  // Days are calendar days (Dec 29 = 3), like the rocket's number. The clock counts to the next rocket, midnight Central.
  const days = Math.max(0, Math.ceil((NEW_YEAR_UTC - p.now) / 86_400_000));
  const next = days ? NEW_YEAR_UTC - (days - 1) * 86_400_000 : 0, s = Math.max(0, Math.floor((next - p.now) / 1000));
  const parts: [string, number][] = [["Hours", Math.floor(s / 3600)], ["Minutes", Math.floor(s / 60) % 60], ["Seconds", s % 60]];
  // While today's rocket waits, the banner's own button launches it; the clock to the next one shows once it's launched.
  const r = p.revealed, open = p.rockets.find((x) => x.state === "open");
  const reveal = r ? `<div class="ny-reveal" id="ny-reveal" role="dialog" aria-modal="true" aria-labelledby="ny-won"><video muted playsinline preload="auto" src="${p.art("rocket-launch").replace(".webp", ".mp4")}"></video><button type="button" class="ny-skip">Skip</button>
    <div class="ny-win"><img src="${r.reward.bits ? p.bits : p.sparks}" alt=""><h2 id="ny-won">${r.reward.bits ? `+${num(r.reward.bits)} Cardbits` : `+${num(r.reward.sparks ?? 0)} Sparks`}</h2><a class="ny-go" href="${p.next ?? p.path}">Continue</a></div></div>` : "";
  return `<style>${COUNTDOWN_CSS}</style><div class="ny">
  <section class="ny-hero" style="--ny-wide:url(${p.art("skyline-wide")});--ny-tall:url(${p.art("skyline-tall")})" data-ny-hero="${esc(JSON.stringify({ rig: p.rig, rocket: p.art(days ? `rocket-${COLORS[(6 - Math.min(6, days)) % 3]}` : "rocket-gold"), label: days ? String(Math.min(6, days)) : "2027", sheets: p.sheets, finale: !days }))}"><canvas class="ny-sky" aria-hidden="true"></canvas>
    <div class="txt"><h1>${days ? `${days} ${days === 1 ? "Day" : "Days"} <em>to 2027</em>` : `Happy <em>New Year</em>`}</h1>${open ? launchForm(open, p, open.left ? "Launch Today's Rocket" : "Launch the 2027 Rocket", " big") : ""}${days && !open ? `<p class="ny-next">Next Rocket In</p>` : ""}<ul class="ny-clock"${days && !open ? "" : " hidden"} data-until="${next - (p.skew ?? 0)}" aria-label="Time until the next rocket">${parts.map(([l, n]) => `<li><b>${String(n).padStart(2, "0")}</b><span>${l}</span></li>`).join("")}</ul></div>
    <div class="ny-stage" aria-hidden="true"></div></section>
  <h2><img src="${p.art("icon-countdown")}" alt="">New Year Countdown</h2>
  ${ended(p) ? endedNote(p.now) : `<p class="ny-sub">${p.bought ? "" : "Rockets are for collectors who've bought Cardbits. "}A new rocket is ready at midnight Central.${reachable(p) ? ` Launch ${FINAL_MIN_ROCKETS} of the first 6 and get ${rewardText(ROCKETS[6].reward)} on New Year's Day.` : ""}</p>`}
  <ul class="ny-row">${p.rockets.map((x, i) => tile(x, i, p)).join("")}</ul>
  <details class="ny-fine"><summary>Rules &amp; Fine Print</summary><ul>
    <li>For collectors 18+ in the US whose account has bought Cardbits: a credited top-up (not a gift card) or a paid Pack Pass month, not refunded. One account per person, 3 accounts per internet connection.</li>
    <li>Each rocket is ready from 12:00 AM to 11:59 PM Central on its day. A missed rocket can't be launched later.</li>
    <li>Rewards are fixed and nothing is random. The New Year's Day ${num(ROCKETS[6].reward.bits ?? 0)} Cardbits are for collectors who launched ${FINAL_MIN_ROCKETS} or more rockets Dec 26–31.</li>
    <li>Bonus Cardbits have no cash value and show as a bonus in your history. Rockets still launch during a cool-off; self-exclusion pauses them.</li>
    <li><a href="/help#hiw-new-year">How It Works</a> · <a href="/policies">Policies</a></li>
  </ul></details>${reveal}</div>`;
}

/** Staff preview: every earlier rocket launched, the previewed day's waiting (or launched), nothing read or saved.
 *  bought = false shows the page as an account that never bought Cardbits. */
export const previewRockets = (day: number, done: boolean, bought = true): Rocket[] =>
  ROCKETS.map((r) => ({
    ...r,
    state: r.left > day ? (bought ? "launched" : "missed") : r.left < day || (!bought && !r.left) ? "locked" : done ? "launched" : "open",
    ...(r.left === 0 ? { launched: bought ? 6 - Math.max(day, 1) + (done || !day ? 1 : 0) : 0 } : {}),
  }));
export const previewBar = (path: string, day: number, bought: boolean) => `<nav class="ny-pv" aria-label="Staff preview"><b>Staff Preview: Nothing Is Paid</b><span>${ROCKETS.map((r) => `<a href="${path}?day=${r.left}${bought ? "" : "&bought=0"}"${r.left === day ? ' aria-current="page"' : ""}>${r.left || "2027"}</a>`).join("")}</span><a class="t" href="${path}?day=${day}${bought ? "&bought=0" : ""}">${bought ? "See It Before a Purchase" : "See It After a Purchase"}</a><a class="t" href="/">See the Home Page</a><a class="t" href="${path}?stop=1">Turn Off Preview</a></nav>`;

/** Clock and launch (the banner itself is cardbit-new-year-hero.js). Cosmetic only: the reward is already stored before the launch plays. */
export const COUNTDOWN_SCRIPT = `(function(){
var rm=matchMedia('(prefers-reduced-motion: reduce)').matches;
var ck=document.querySelector('.ny-clock');
if(ck){var bs=ck.querySelectorAll('b'),until=+ck.dataset.until;setInterval(function(){var s=Math.max(0,Math.floor((until-Date.now())/1000)),v=[Math.floor(s/3600),Math.floor(s/60)%60,s%60];bs.forEach(function(b,i){var t=String(v[i]).padStart(2,'0');if(b.textContent!==t)b.textContent=t})},1000)}
var rv=document.getElementById('ny-reveal');
if(rv){var v=rv.querySelector('video'),end=function(){if(rv.classList.contains('shown'))return;if(v.currentTime<1.8){v.pause();rv.classList.add('cut')}rv.classList.add('shown');rv.querySelector('.ny-win a').focus()};
  rv.querySelector('.ny-skip').addEventListener('click',end);addEventListener('keydown',function(e){if(e.key==='Escape')end()});v.addEventListener('error',end);
  v.addEventListener('timeupdate',function(){if(v.currentTime>1.9)end()});if(rm)end();else{var p=v.play();if(p)p.catch(end);setTimeout(end,6000)}}
})();`;
