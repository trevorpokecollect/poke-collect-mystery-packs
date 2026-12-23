// The Green RGB Mew Giveaway page body (cardbit.com/mew). Pure markup: the route (app/routes/mew.tsx) passes in the stored
// state, so this file can't add an entry. Dates, rates and the switch: mew-mode.ts.
import { STATES } from "../../giveaway/rules";
import { MEW_ARV_BITS, MEW_CLOSES_UTC, MEW_DAILY, MEW_DOUBLE_DAYS, MEW_DRAW_UTC, MEW_MAIL_IN, MEW_OPENS_UTC, MEW_PER_100, mewBoost, type MewPhase } from "./mew-mode";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" })[c]!);
const num = (n: number) => n.toLocaleString("en-US");

export type MewPage = {
  phase: MewPhase; boost: number; day: string; // day: today, Central (YYYY-MM-DD)
  now: number; skew?: number; // skew: how far a staff preview's clock is from the real one
  signedIn: boolean; entries: number; byKind: Record<string, number>; claimed: boolean; needsDetails: boolean; held: boolean;
  drawn: boolean; won: "pending" | "awarded" | null; participants: number; totalEntries: number;
  commitment: string | null; seed: string | null; snapshotHash: string | null;
  added?: number; // free entries just added (the stored claim was found)
  path: string; card: string; bits: string;
};

export const MEW_CSS = `
main{max-width:1100px!important;padding:0!important;border:0!important;background:none!important;box-shadow:none!important}
.mw{--g:#3ef09b;--mut:#b5c9c5;--ln:#24423b;color:#f6faf9;overflow-x:clip}
.mw h1,.mw h2,.mw h3,.mw-d{font-family:'Cardbit Outfit',sans-serif;font-weight:800}
.mw-hero{position:relative;isolation:isolate;display:grid;grid-template-columns:1.15fr .85fr;gap:24px;align-items:center;padding:34px 38px;border-radius:26px;border:1px solid rgba(62,240,155,.38);background:radial-gradient(60% 90% at 78% 45%,rgba(62,240,155,.26),transparent 70%),radial-gradient(50% 70% at 8% 0,rgba(0,230,225,.14),transparent 70%),linear-gradient(160deg,#0b1d1c,#071211 72%);box-shadow:0 24px 60px rgba(0,0,0,.4)}
.mw-kick{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 12px;font:800 .95rem 'Cardbit Outfit',sans-serif;color:var(--g)}
.mw-chip{padding:4px 11px;border-radius:99px;background:rgba(62,240,155,.14);border:1px solid rgba(62,240,155,.42);font-size:.82rem}
.mw-chip.x2{background:#ffd27a;border-color:#ffd27a;color:#2a1b00}
.mw-hero h1{margin:0 0 10px;text-align:left;font-size:clamp(2.2rem,5.2vw,3.5rem);line-height:1.03}
.mw-hero h1 em{display:block;font-style:normal;color:var(--g)}
.mw-sub{margin:0 0 16px;max-width:34em;color:var(--mut);font-size:1.06rem;line-height:1.5}.mw-sub b{color:#fff}
.mw-worth{display:inline-flex;gap:7px;align-items:center;white-space:nowrap;color:#fff;font:800 1rem 'Cardbit Outfit',sans-serif}.mw-worth img{width:19px;height:21px;object-fit:contain}
.mw-lab{margin:0 0 8px;font:800 .95rem 'Cardbit Outfit',sans-serif;color:#dff0ec}
.mw-clock{display:flex;gap:8px;margin:0 0 18px;padding:0;list-style:none}
.mw-clock li{min-width:70px;padding:10px 6px 8px;border-radius:13px;text-align:center;background:rgba(3,12,11,.6);border:1px solid rgba(62,240,155,.24)}
.mw-clock b{display:block;font:800 1.8rem/1 'Cardbit Outfit',sans-serif;font-variant-numeric:tabular-nums}
.mw-clock span{display:block;margin-top:4px;font-size:.78rem;color:var(--mut)}
.mw-cta{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.mw-cta form{margin:0}
.mw-btn{display:inline-grid;place-items:center;min-height:52px;padding:0 24px;border:0;border-radius:14px;background:var(--g);color:#04170d;font:800 1.08rem 'Cardbit Outfit',sans-serif;text-decoration:none;cursor:pointer;box-shadow:0 0 24px rgba(62,240,155,.34)}
.mw-btn.s{background:#0d2624;color:#7ff3ef;box-shadow:inset 0 0 0 1.5px #00b9b5}
.mw-btn:hover{filter:brightness(1.08)}.mw-btn:focus-visible,.mw a:focus-visible,.mw summary:focus-visible{outline:3px solid #fff;outline-offset:2px}
.mw-done{display:inline-flex;gap:8px;align-items:center;min-height:52px;padding:0 18px;border-radius:14px;background:rgba(62,240,155,.12);color:#8ff5c2;font:800 1rem/1.25 'Cardbit Outfit',sans-serif}
.mw-join{display:grid;grid-template-columns:minmax(0,150px) auto;gap:10px;align-items:end;max-width:430px}
.mw-join label{margin:0 0 5px}.mw-join select{min-height:52px;border-radius:14px}
.mw-join .age{grid-column:1/-1;grid-row:1;display:flex;gap:10px;align-items:center;margin:0;min-height:44px;font-weight:600;font-size:.98rem;color:#dff0ec}
.mw-join .age input{flex:none;width:22px;min-height:22px;height:22px;margin:0;accent-color:#3ef09b}
.mw-note{margin:12px 0 0;color:var(--mut);font-size:.94rem;line-height:1.45}
.mw-stage{position:relative;display:grid;place-items:center;min-height:390px}
.mw-stage::before{content:"";position:absolute;width:min(360px,96%);aspect-ratio:1;border-radius:50%;border:2px solid rgba(62,240,155,.3);background:radial-gradient(closest-side,rgba(62,240,155,.32),transparent)}
.mw-stage img{position:relative;display:block;width:min(262px,72%);height:auto;aspect-ratio:5/7;object-fit:cover;border-radius:4.6%/3.3%;box-shadow:0 0 44px rgba(62,240,155,.5),0 26px 50px rgba(0,0,0,.6);animation:mw-float 6s ease-in-out infinite;will-change:transform}
@keyframes mw-float{0%,100%{transform:translateY(6px) rotate(-3.4deg)}50%{transform:translateY(-8px) rotate(-1.2deg)}}
.mw-stats{display:grid;grid-template-columns:1.5fr 1fr 1fr;gap:12px;margin:14px 0 0;padding:0;list-style:none}
.mw-stats li{padding:15px 18px;border-radius:18px;background:#0d1a19;border:1px solid var(--ln)}
.mw-stats span{display:block;color:var(--mut);font-size:.92rem}
.mw-stats b{display:block;margin:2px 0 1px;font:800 1.75rem/1.15 'Cardbit Outfit',sans-serif}.mw-stats .g{color:var(--g)}
.mw h2{margin:32px 0 12px;font-size:clamp(1.45rem,3.2vw,1.9rem);line-height:1.15}
.mw-ways,.mw-steps{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:0;padding:0;list-style:none}
.mw-ways li,.mw-steps li{display:flex;flex-direction:column;gap:6px;padding:18px;border-radius:18px;background:#0d1a19;border:1px solid var(--ln)}
.mw-ways .hot{border-color:rgba(62,240,155,.55);background:linear-gradient(160deg,rgba(62,240,155,.13),#0d1a19 62%)}
.mw-amt{font:800 2rem/1 'Cardbit Outfit',sans-serif;color:var(--g)}.mw-amt small{font:700 1rem 'Cardbit Atkinson',sans-serif;color:var(--mut)}
.mw-amt s{margin-right:4px;color:#7f9691;font-size:1.3rem}
.mw h3{margin:2px 0 0;font-size:1.14rem}
.mw-ways p,.mw-steps p{margin:0;color:var(--mut);font-size:.97rem;line-height:1.45}
.mw-ways .act{margin-top:auto;padding-top:8px}
.mw-mini{display:grid;place-items:center;width:100%;min-height:44px;padding:0 12px;border:0;border-radius:12px;background:#0d2624;box-shadow:inset 0 0 0 1.5px #00b9b5;color:#7ff3ef;font:800 .98rem 'Cardbit Outfit',sans-serif;text-decoration:none;cursor:pointer}
.mw-mini.p{background:var(--g);box-shadow:none;color:#04170d}.mw-mini.off{background:#13201f;box-shadow:none;color:#8fa6a1;cursor:default}
.mw-days{display:flex;flex-wrap:wrap;gap:8px 10px;align-items:center;margin:12px 0 0;padding:13px 18px;border-radius:18px;border:1px solid rgba(255,210,122,.4);background:linear-gradient(100deg,rgba(255,210,122,.13),transparent 70%),#0d1a19}
.mw-days b{font:800 1.08rem 'Cardbit Outfit',sans-serif;color:#ffd27a}.mw-days p{flex:1 1 280px;margin:0;color:var(--mut);font-size:.97rem}
.mw-days ul{display:flex;gap:7px;margin:0;padding:0;list-style:none}
.mw-days li{padding:7px 13px;border-radius:99px;background:#14211f;border:1px solid #38524b;font:800 .92rem 'Cardbit Outfit',sans-serif;white-space:nowrap}
.mw-days li.now{background:#ffd27a;border-color:#ffd27a;color:#2a1b00}.mw-days li.past{opacity:.5;text-decoration:line-through}
.mw-steps li>span{display:grid;place-items:center;width:32px;height:32px;border-radius:50%;background:rgba(62,240,155,.16);color:var(--g);font:800 1rem 'Cardbit Outfit',sans-serif}
.mw-fine{margin:22px 0 0;border-radius:16px;background:#0d1416;border:1px solid #233236}
.mw-fine summary{min-height:48px;display:flex;align-items:center;cursor:pointer;padding:0 18px;font:800 1rem 'Cardbit Outfit',sans-serif}
.mw-fine ul{margin:0;padding:0 20px 16px 36px;color:var(--mut);line-height:1.5}.mw-fine li{margin:0 0 5px}.mw-fine code{overflow-wrap:anywhere;font-size:.86em}
.mw-pop{position:absolute;z-index:2;top:22px;right:26px;margin:0;padding:10px 18px;border-radius:99px;background:var(--g);color:#04170d;font:800 1.1rem 'Cardbit Outfit',sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.5);animation:mw-pop .5s cubic-bezier(.2,1.6,.4,1) both}
@keyframes mw-pop{from{opacity:0;transform:translateY(14px) scale(.7)}}
.mw-pv{display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center;justify-content:center;margin:0 0 14px;padding:10px 12px;border:1px dashed #5b7076;border-radius:14px;color:#c3d0d2;font-size:.92rem}
.mw-pv b{flex:1 0 100%;text-align:center}.mw-rules{max-width:760px;margin:0 auto;line-height:1.6}.mw-rules h3{margin:20px 0 6px}
.mw-pv a{display:grid;place-items:center;min-height:40px;padding:0 11px;border:1px solid #36525a;border-radius:10px;color:#fff;font-weight:700;text-decoration:none}.mw-pv a[aria-current]{background:#00e6e1;border-color:#00e6e1;color:#06181c}
@media(max-width:760px){
  .mw-hero{grid-template-columns:1fr;gap:4px;padding:16px 16px 20px;border-radius:22px}
  .mw-stage{order:-1;min-height:262px}.mw-stage::before{width:250px}.mw-stage img{width:166px}
  .mw-kick{margin-bottom:8px}.mw-sub{font-size:1rem;margin-bottom:12px}.mw-hero h1{font-size:2.05rem}.mw-hero h1 em{display:inline}
  .mw-clock{gap:6px}.mw-clock li{flex:1;min-width:0}.mw-clock b{font-size:1.5rem}
  .mw-cta,.mw-cta form,.mw-btn{width:100%}.mw-done{width:100%;justify-content:center;text-align:center}
  .mw-join{grid-template-columns:1fr;max-width:none;gap:6px}.mw-join .age{grid-row:auto}
  .mw-stats{grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}.mw-stats li{padding:12px 14px}.mw-stats li:first-child{grid-column:1/-1}.mw-stats b{font-size:1.4rem}
  .mw h2{margin-top:26px}.mw-ways,.mw-steps{grid-template-columns:1fr;gap:9px}.mw-ways li,.mw-steps li{padding:15px 16px}
  .mw-steps li{display:grid;grid-template-columns:32px 1fr;column-gap:12px}.mw-steps li>span{grid-row:1/3}
  .mw-days ul{width:100%}.mw-days li{flex:1;text-align:center;padding:7px 6px}.mw-days p{flex-basis:100%}
  .mw-pop{top:12px;right:12px}
}
@media(prefers-reduced-motion:reduce){.mw-stage img,.mw-pop{animation:none}.mw-stage img{transform:rotate(-2deg)}}
`;

const short = (day: string) => new Date(day + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const list = (items: string[]) => items.slice(0, -1).join(", ") + " and " + items[items.length - 1];
export const DOUBLE_DAYS_TEXT = list(MEW_DOUBLE_DAYS.map(short));

const signIn = (p: MewPage, cls: string, label: string) => `<a class="${cls}" href="/sign-in?return_to=${encodeURIComponent(p.path)}">${label}</a>`;
const claimForm = (cls: string, label: string) => `<form method="post"><button class="${cls}">${label}</button></form>`;
const buyBtn = (cls: string, label = "Buy Cardbits") => `<button type="button" class="${cls}" data-cb-buy-cardbits>${label}</button>`;

/** The banner's action for where this collector is right now. */
function heroAction(p: MewPage) {
  if (p.won === "awarded") return `<a class="mw-btn" href="/vault">See It in Your Vault</a>`;
  if (p.won === "pending") return `<a class="mw-btn" href="mailto:Support@cardbit.com?subject=Green%20RGB%20Mew%20Giveaway">Email Support@cardbit.com</a>`;
  if (p.phase === "draw" || p.phase === "closed") return `<a class="mw-btn s" href="https://discord.gg/F9Z6jbgj4Y" target="_blank" rel="noopener">${p.drawn ? "Join Our Discord" : "Watch in Our Discord"}</a>`;
  if (!p.signedIn) return signIn(p, "mw-btn", "Sign In to Enter Free");
  if (p.held) return `<p class="mw-done">Your Entries Are Under Review. Email Support@cardbit.com.</p>`;
  if (p.claimed) return `<p class="mw-done" role="status">✓ Free Entries Claimed. Back at Midnight CT</p>${buyBtn("mw-btn s", "Buy Cardbits for More")}`;
  if (p.needsDetails)
    return `<form method="post" class="mw-join"><div><label for="mw-state">Your State</label><select id="mw-state" name="state" required><option value="">Choose…</option>${STATES.map((s) => `<option>${s}</option>`).join("")}</select></div>
      <label class="age"><input type="checkbox" name="age" value="on" required> I'm 18 or older and live in the US.</label><button class="mw-btn">Enter Free: +${MEW_DAILY} Entries</button></form>`;
  return `${claimForm("mw-btn", `Claim ${MEW_DAILY} Free Entries`)}${buyBtn("mw-btn s")}`;
}

function heroText(p: MewPage): [string, string] {
  const worth = `<span class="mw-worth"><img src="${p.bits}" alt="">${num(MEW_ARV_BITS)} Cardbits</span>`;
  if (p.won === "awarded") return ["The Mew <em>Is Yours!</em>", "It's in your Vault. Keep it, sell it back, or ship it free with insurance and a signature."];
  if (p.won === "pending") return ["You Were <em>Drawn!</em>", "Email <b>Support@cardbit.com</b> from your account's email within 7 days to confirm and claim your Green RGB Mew."];
  if (p.drawn) return ["The Winner <em>Is Drawn</em>", "Thanks for entering! We've told the winner on Cardbit, and they have 7 days to confirm. If they don't, a backup is next."];
  if (p.phase === "closed") return ["Entries Are <em>Closed</em>", "One winner gets the <b>Mew G/RGB</b>. Watch the live drawing Friday, Jan 29 at 8 PM CT on Discord and Instagram."];
  return ["Win a <em>Green RGB Mew</em>", `A real <b>Mew G/RGB</b> from the 30th Celebration set, Near Mint, worth ${worth}. One winner, drawn live Friday, Jan 29 at 8 PM CT.`];
}

/** 10 per $1, with the usual rate struck through on a Double Entry Day. */
const amount = (base: number, x: number, unit: string) => `<span class="mw-amt">${x > 1 ? `<s>+${num(base)}</s>` : ""}+${num(base * x)} <small>${unit}</small></span>`;

export function mewHtml(p: MewPage) {
  const [title, sub] = heroText(p), open = p.phase === "open" || p.phase === "soon", x = open ? p.boost : 1;
  const until = p.phase === "soon" ? MEW_OPENS_UTC : p.phase === "open" ? MEW_CLOSES_UTC : MEW_DRAW_UTC, s = Math.max(0, Math.floor((until - p.now) / 1000));
  const clock: [string, number][] = [["Days", Math.floor(s / 86_400)], ["Hours", Math.floor(s / 3600) % 24], ["Minutes", Math.floor(s / 60) % 60], ["Seconds", s % 60]];
  const free = (p.byKind.daily ?? 0), bought = p.byKind.purchase ?? 0, mail = p.byKind["mail-in"] ?? 0;
  const claim = !p.signedIn ? signIn(p, "mw-mini", "Sign In") : p.claimed ? `<span class="mw-mini off">✓ Claimed Today</span>` : p.needsDetails ? `<a class="mw-mini" href="#mw-top">Enter Free</a>` : claimForm("mw-mini", `Claim ${MEW_DAILY}`);
  const ways = `<h2>Ways to Earn Entries</h2><ul class="mw-ways">
    <li class="hot">${amount(MEW_PER_100, x, "per $1")}<h3>Buy Cardbits</h3><p>$10 adds ${num(MEW_PER_100 * 10 * x)} entries and $100 adds ${num(MEW_PER_100 * 100 * x)}. No limit, and you still spend every Cardbit on packs and cards.</p><div class="act">${buyBtn("mw-mini p")}</div></li>
    <li>${amount(MEW_DAILY, 1, "every day")}<h3>Free Daily Entries</h3><p>One tap a day, no purchase needed. Come back every day through Jan 28.</p><div class="act">${claim}</div></li>
    <li>${amount(MEW_MAIL_IN, x, "per postcard")}<h3>Enter by Mail</h3><p>One free postcard a day, received by Jan 28. Each counts the same as buying $10 of Cardbits.</p><div class="act"><a class="mw-mini" href="/official-rules#mew">How to Mail In</a></div></li></ul>
  <section class="mw-days" aria-label="Double Entry Days"><b>Double Entry Days</b><p>Buying Cardbits and postcards count twice on these days.</p><ul>${MEW_DOUBLE_DAYS.map((d) => `<li class="${d === p.day ? "now" : d < p.day ? "past" : ""}">${d === p.day ? "Today" : short(d)}</li>`).join("")}</ul></section>`;
  return `<style>${MEW_CSS}</style><div class="mw" id="mw-top">
  <section class="mw-hero">${p.added ? `<p class="mw-pop" role="status">+${p.added} Entries!</p>` : ""}
    <div><p class="mw-kick"><span>Mew Giveaway</span>${open ? `<span class="mw-chip">Free to Enter</span>${x > 1 ? `<span class="mw-chip x2">Double Entry Day</span>` : ""}` : ""}</p>
      <h1>${title}</h1><p class="mw-sub">${sub}</p>
      ${p.drawn || p.phase === "draw" ? "" : `<p class="mw-lab">${p.phase === "soon" ? "Entries Open In" : p.phase === "open" ? "Entries Close In" : "Live Drawing In"}</p><ul class="mw-clock" data-until="${until - (p.skew ?? 0)}" aria-label="Time left">${clock.map(([l, n]) => `<li><b>${String(n).padStart(2, "0")}</b><span>${l}</span></li>`).join("")}</ul>`}
      <div class="mw-cta">${heroAction(p)}</div></div>
    <div class="mw-stage"><img src="${esc(p.card)}" alt="Green RGB Mew card, Mew G/RGB from the Pokémon 30th Celebration set" width="600" height="840" decoding="async" fetchpriority="high"></div></section>
  ${p.signedIn || p.drawn ? `<ul class="mw-stats">
    ${p.signedIn ? `<li><span>Your Entries</span><b class="g">${num(p.entries)}</b><span>${num(free)} free · ${num(bought)} from Cardbits · ${num(mail)} by mail</span></li>` : ""}
    ${p.drawn ? `<li><span>Collectors Entered</span><b>${num(p.participants)}</b></li><li><span>Total Entries</span><b>${num(p.totalEntries)}</b></li>`
      : `<li><span>Entries Close</span><b>Thu, Jan 28</b><span>11:59 PM CT</span></li><li><span>Live Drawing</span><b>Fri, Jan 29</b><span>8 PM CT</span></li>`}</ul>` : ""}
  ${open ? ways : ""}
  <h2>How the Drawing Works</h2><ol class="mw-steps">
    <li><span>1</span><h3>Enter by Jan 28</h3><p>Entries close Thursday, Jan 28 at 11:59 PM CT. Every entry is one chance.</p></li>
    <li><span>2</span><h3>Live Drawing Jan 29</h3><p>One winner is picked at random, live on Discord and Instagram at 8 PM CT.</p></li>
    <li><span>3</span><h3>The Mew Goes to Your Vault</h3><p>Keep it, sell it back, or we ship it free with insurance and a signature.</p></li></ol>
  <details class="mw-fine"><summary>Rules &amp; Fine Print</summary><ul>
    <li>No purchase necessary to enter or win. Buying Cardbits adds entries, and so do free daily entries and postcards. Odds depend on how many entries we receive.</li>
    <li>For US residents 18+ (50 states and DC). One account per person, 3 accounts per internet connection. Staff and their households can't win.</li>
    <li>Entries count from 12:00 AM CT on Dec 26, 2026 to 11:59 PM CT on Jan 28, 2027. Double Entry Days: ${DOUBLE_DAYS_TEXT}.</li>
    <li>Bonus Cardbits, gift cards, Sell Back Cardbits, the Welcome Pack and Demo Openings add no entries. A refunded or disputed payment loses its entries.</li>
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
addEventListener('pageshow',function(e){if(e.persisted)location.reload()});
})();`;

/** Staff preview states: nothing is read or saved. Sample numbers only. */
export const MEW_PREVIEWS = { enter: "First Visit", open: "Ready to Claim", claimed: "Claimed", double: "Double Day", guest: "Signed Out", closed: "Entries Closed", won: "Winner", drawn: "Not Drawn" } as const;
export type MewPreview = keyof typeof MEW_PREVIEWS;
export const isMewPreview = (v: string | null): v is MewPreview => !!v && Object.hasOwn(MEW_PREVIEWS, v);
export function previewMew(view: MewPreview): Omit<MewPage, "path" | "card" | "bits" | "added"> {
  const day = view === "double" ? "2027-01-15" : view === "closed" || view === "won" || view === "drawn" ? "2027-01-29" : "2027-01-05";
  // The same clock time as now, moved to the day being shown (the drawing's own day jumps to after 8 PM CT once drawn).
  const drawn = view === "won" || view === "drawn", real = Date.now(), now = drawn ? MEW_DRAW_UTC + 3_600_000 : Date.parse(day + "T06:00:00Z") + Math.min((real - 6 * 3_600_000) % 86_400_000, view === "closed" ? 19 * 3_600_000 : 86_399_000);
  const byKind: Record<string, number> = view === "enter" || view === "guest" ? {} : { daily: 350 + (view === "claimed" ? MEW_DAILY : 0), purchase: 1200 };
  return {
    phase: drawn ? "draw" : view === "closed" ? "closed" : "open", boost: mewBoost(day), day, now, skew: now - real, signedIn: view !== "guest",
    entries: Object.values(byKind).reduce((a, b) => a + b, 0), byKind, claimed: view === "claimed", needsDetails: view === "enter" || view === "guest", held: false,
    drawn, won: view === "won" ? "pending" : null, participants: drawn ? 2140 : 0, totalEntries: drawn ? 1_284_500 : 0, commitment: null, seed: null, snapshotHash: null,
  };
}
export const mewPreviewBar = (path: string, view: MewPreview | "rules") => `<nav class="mw-pv" aria-label="Staff preview"><b>Staff Preview: Sample Numbers, Nothing Is Saved</b>${(Object.keys(MEW_PREVIEWS) as MewPreview[]).map((v) => `<a href="${path}?view=${v}"${v === view ? ' aria-current="page"' : ""}>${MEW_PREVIEWS[v]}</a>`).join("")}<a href="${path}?view=rules"${view === "rules" ? ' aria-current="page"' : ""}>Official Rules</a><a href="/">See the Home Page</a><a href="${path}?stop=1">Turn Off Preview</a></nav>`;
