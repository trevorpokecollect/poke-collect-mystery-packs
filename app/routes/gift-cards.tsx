// Cardbits Gift Cards page (Trevor, Dec 4 2026): cardbit.com/gift-cards. Pick a design, an amount ($10 to $500), who
// it's for and when it's emailed, then pay right on the page (Stripe Elements; hosted page without JavaScript).
// The purchase runs the same checks as a top-up for the BUYER (age, limits, breaks, new-account caps, rate limit,
// excluded states + VPN on the buyer's connection, Alabama sales tax). Rules: app/site/promos/gift-cards.server.ts.
// SITE_GIFT_CARDS=off hides buying (redeeming keeps working). 404 unless CARDBIT_SITE=on.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { clientIp, currentCustomer, siteOrigin } from "../site/core/auth.server";
import { esc, htmlResponse, simplePage } from "../site/core/simple-page";
import { SITE_PAY_V, appNavTags, passTag } from "../site/shell.server";
import { siteChromeHead, siteFooter, siteHeader, walletScript } from "../site/pages.server";
import { regionProofFor } from "../site/region-proof.server";
import { EXCLUDED_STATES, RegionBlocked, US_STATES, assertAllowedRegion, geoLookupFor } from "../site/region.server";
import { CoinflowError, coinflowConfigured, createCheckoutLink } from "../site/payments/coinflow.server";
import { createStripeCheckout, embeddedCheckout, siteStripe, siteStripeConfig, syncStripeTopup, topupProvider } from "../site/payments/stripe-site.server";
import { GuardRefused, assertRate, assertTopupAllowed, threeDSecureFor } from "../site/core/guard.server";
import { LimitReached, PlayPaused, assertNotPaused, assertWithinLimits } from "../site/play/limits.server";
import { STATE_NAMES, taxStates, taxesTopup, zipMatchesState, isUnknownTaxZip, unknownZipMessage } from "../site/payments/sales-tax.server";
import { topupReceiptSender } from "../site/payments/receipts.server";
import { AGE_REQUIRED, ageConfirmed } from "../lib/cardbit-age.server";
import { SITE_SHOP } from "../site/rewards/rewards.server";
import { gateApi, gatePage } from "../site/waitlist/gate.server";
import {
  GIFT_DESIGNS,
  GIFT_MAX_CENTS,
  GIFT_MESSAGE_MAX,
  GIFT_MIN_CENTS,
  GIFT_PRESETS,
  GIFT_SCHEDULE_DAYS,
  GiftError,
  changeRecipient,
  createGiftCard,
  fmtDay,
  giftArt,
  giftStatusLabel,
  maskCode,
  myGiftCards,
  parseGiftForm,
  todayCT,
} from "../site/promos/gift-cards.server";
import { advisoryLock } from "../site/core/lock-wait.server";

const on = () => process.env.CARDBIT_SITE === "on";
const selling = () => process.env.SITE_GIFT_CARDS !== "off";
const PATH = "/gift-cards";
const fmt = (n: number) => n.toLocaleString("en-US");
const usd0 = (c: number) => `$${fmt(c / 100)}`;
const allowedStates = [...US_STATES].filter((s) => !(EXCLUDED_STATES as readonly string[]).includes(s)).sort();
const wantsJson = (request: Request) => (request.headers.get("accept") || "").includes("application/json");
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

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

type Customer = NonNullable<Awaited<ReturnType<typeof currentCustomer>>>;
type Flash = { ok?: string; error?: string };

async function page(customer: Customer | null, flash?: Flash, prior?: Record<string, string>) {
  const mine = customer ? await myGiftCards(db, customer.id) : [];
  const msg = flash?.error ? `<p class="err" role="alert">${esc(flash.error)}</p>` : flash?.ok ? `<p class="note ok" role="status">${esc(flash.ok)}</p>` : "";
  const v = (k: string, d = "") => esc(prior?.[k] ?? d);
  const pickDesign = prior?.design && prior.design in GIFT_DESIGNS ? prior.design : "winter";
  const pickAmount = prior?.amount ?? "50";
  const designs = Object.entries(GIFT_DESIGNS)
    .map(([id, d]) => `<label class="design"><input type="radio" name="design" value="${id}"${id === pickDesign ? " checked" : ""}><img src="${giftArt(id)}" alt="" width="240" height="150" loading="lazy"><span>${esc(d.name)}</span></label>`)
    .join("");
  const presets = GIFT_PRESETS.map((c) => `<label class="amt"><input type="radio" name="amount" value="${c / 100}"${String(c / 100) === pickAmount ? " checked" : ""}><span>${usd0(c)}</span><small>${fmt(c)} Cardbits</small></label>`).join("");
  const custom = GIFT_PRESETS.some((c) => String(c / 100) === pickAmount) ? "" : pickAmount;
  const today = todayCT();
  const max = todayCT(new Date(Date.now() + GIFT_SCHEDULE_DAYS * 86_400_000));
  const states = allowedStates.map((s) => `<option${prior?.state === s ? " selected" : ""}>${s}</option>`).join("");
  const fromDefault = customer?.username ?? "";
  const ready = selling() && (topupProvider() === "stripe" || coinflowConfigured());
  const buy = !ready
    ? `<button class="btn" disabled>Coming Soon</button>`
    : customer
      ? `<button class="btn" type="submit" id="giftgo"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2"/></svg>Continue to Payment</button>`
      : `<a class="btn" href="/sign-in?return_to=${encodeURIComponent(PATH)}">Sign In to Buy a Gift Card</a>`;
  const taxNote = taxStates().length ? `<p class="fine">${esc(taxStates().map((c) => STATE_NAMES[c] ?? c).join(", "))} Sales Tax Is Added at Checkout.</p>` : "";

  return simplePage(
    "Gift Cards",
    `<style>${CSS}</style>
    <header class="hero">
      <p class="kicker">Holiday Gifting</p>
      <h1 class="title">Cardbits Gift Cards</h1>
      <p class="sub">Give the fun of ripping packs. Pick a design, choose $${GIFT_MIN_CENTS / 100} to $${GIFT_MAX_CENTS / 100} and we'll email the code, now or on the day you choose.</p>
      <ul class="steps" aria-label="How it works"><li><span>1</span>Pick a Design</li><li><span>2</span>Choose an Amount</li><li><span>3</span>We Email the Code</li></ul>
      <p class="have">Got a gift card? <a href="/redeem">Redeem It Here</a></p>
    </header>${msg}
    <form method="post" id="giftform" class="grid" novalidate>
      <input type="hidden" name="op" value="buy"><input type="hidden" name="device_id" id="dev">
      <div class="col">
        <fieldset><legend><span class="n">1</span>Design</legend><div class="designs">${designs}</div></fieldset>
        <fieldset><legend><span class="n">2</span>Amount</legend><div class="amts">${presets}</div>
          <label for="custom" class="sm">Or Enter an Amount <small>($${GIFT_MIN_CENTS / 100} to $${GIFT_MAX_CENTS / 100}, Whole Dollars)</small></label>
          <div class="cin"><span aria-hidden="true">$</span><input id="custom" name="custom" inputmode="numeric" maxlength="3" autocomplete="off" placeholder="Custom" value="${esc(custom)}"></div>
          <p class="fine left">$1 = 100 Cardbits. Gift cards have no bonus Cardbits and can't use promo codes.</p>
        </fieldset>
        <fieldset><legend><span class="n">3</span>Who It's For</legend>
          <div class="two"><div><label for="rname">Their Name <small>(Optional)</small></label><input id="rname" name="recipient_name" maxlength="40" value="${v("recipient_name")}"></div>
          <div><label for="remail">Their Email</label><input id="remail" name="recipient_email" type="email" maxlength="200" autocomplete="off" value="${v("recipient_email")}"></div></div>
          <label class="check"><input type="checkbox" name="to_self" value="yes" id="toself"${prior?.to_self === "yes" ? " checked" : ""}> Send It to Me Instead (to Print or Hand Over Yourself)</label>
          <label for="fname">From</label><input id="fname" name="from_name" maxlength="40" required value="${v("from_name", fromDefault)}">
          <label for="msg">Message <small>(Optional, <span id="msgleft">${GIFT_MESSAGE_MAX}</span> Left)</small></label>
          <textarea id="msg" name="message" maxlength="${GIFT_MESSAGE_MAX}" rows="3" placeholder="Happy holidays! Hope you pull something shiny.">${v("message")}</textarea>
          <label for="when">Email It On</label><input id="when" name="deliver_on" type="date" min="${today}" max="${max}" value="${v("deliver_on", today)}">
          <p class="fine left">Today sends it right after payment. A later day sends it at about 9 AM Central.</p>
        </fieldset>
        <fieldset><legend><span class="n">4</span>Billing</legend>
          <div class="two"><div><label for="state">Billing State</label><select id="state" name="state" autocomplete="billing address-level1" required><option value="">Choose…</option>${states}</select></div>
          <div><label for="zip">Billing ZIP</label><input id="zip" name="zip" inputmode="numeric" autocomplete="billing postal-code" pattern="[0-9]{5}" maxlength="5" required value="${v("zip")}"></div></div>
          ${taxNote}
        </fieldset>
      </div>
      <aside class="col side">
        <div class="preview" aria-live="polite">
          <div class="pcard"><img id="pimg" src="${giftArt(pickDesign)}" alt="" width="600" height="375"><b class="pamt" id="pamt"></b></div>
          <dl class="pmeta"><div><dt>To</dt><dd id="pto">Your Recipient</dd></div><div><dt>From</dt><dd id="pfrom">${esc(fromDefault || "You")}</dd></div><div><dt>Arrives</dt><dd id="pwhen">Right After Payment</dd></div></dl>
          <p class="pmsg" id="pmsg" hidden></p>
          <div class="total"><span>Total</span><b id="ptotal"></b></div>
          ${buy}
          <p class="fine">Pay Securely by Card. Gift cards are final sale, never expire and have no cash value. Not available to buy in ${EXCLUDED_STATES.join(", ")}. 18+. <a href="/policies#gift-cards">Gift Card Terms</a></p>
        </div>
      </aside>
    </form>
    ${customer ? mineBox(mine) : ""}
    ${walletScript}${customer && ready ? PAY_IN_PAGE : ""}${FORM_JS}`,
    siteChromeHead() + appNavTags() + passTag(),
    { chrome: siteHeader("gift-cards"), footer: siteFooter(), index: "/gift-cards", description: "Cardbits gift cards: give the fun of opening Pokémon packs online. Pick a design and amount and we email the code." },
  );
}

function mineBox(mine: Awaited<ReturnType<typeof myGiftCards>>) {
  if (!mine.length) return `<section id="mine" class="mine"><h2>My Gift Cards</h2><p class="fine left">Gift cards you buy show up here, with their status and code.</p></section>`;
  const rows = mine
    .map((g) => {
      const canEdit = g.status === "ACTIVE";
      return `<li class="gc s-${g.status.toLowerCase()}">
        <img src="${giftArt(g.design)}" alt="" width="96" height="60" loading="lazy">
        <div class="gi"><b>${usd0(g.cents)} · ${fmt(g.bits)} Cardbits</b><span>To ${esc(g.recipientName ? `${g.recipientName} (${g.recipientEmail})` : g.recipientEmail)}</span>
          <span class="st">${esc(giftStatusLabel(g))}${g.status === "REDEEMED" && g.redeemedAt ? ` ${esc(fmtDay(g.redeemedAt))}` : ""}</span>
          ${["ACTIVE", "REDEEMED"].includes(g.status) ? `<details><summary>Show Code</summary><code>${esc(g.code)}</code></details>` : `<code class="masked">${esc(maskCode(g.code))}</code>`}
        </div>
        ${canEdit ? `<form method="post" class="fix"><input type="hidden" name="op" value="recipient"><input type="hidden" name="id" value="${esc(g.id)}"><label class="sr" for="fix-${esc(g.id)}">New Email</label><input id="fix-${esc(g.id)}" name="email" type="email" maxlength="200" placeholder="Fix Email and Resend" required><button class="btn ghost sm">${g.sentAt ? "Resend" : "Update"}</button></form>` : ""}
      </li>`;
    })
    .join("");
  return `<section id="mine" class="mine"><h2>My Gift Cards</h2><ul>${rows}</ul><p class="fine left">Typed the wrong email? Fix it here and we'll send the card again, as long as it hasn't been redeemed.</p></section>`;
}

const CSS = `
body{place-items:start center;padding:24px 16px 48px}
main{max-width:1080px;background:radial-gradient(700px 320px at 50% -60px,#ffb65c26,transparent 70%),linear-gradient(180deg,#172326 0%,var(--panel) 260px)}
.hero{text-align:center;padding:4px 0 6px}
.kicker{display:inline-block;margin:0 0 8px;padding:4px 12px;border-radius:999px;border:1px solid #ffb65c66;background:#ffb65c14;color:#ffb65c;font:800 .75rem 'Cardbit Outfit',system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase}
.title{font:800 clamp(2.2rem,6.5vw,3.4rem)/1.05 'Cardbit Outfit',system-ui,sans-serif;margin:0 0 8px;background:linear-gradient(100deg,#9fe8ff 0%,#00e6e1 40%,#ffb65c 100%);-webkit-background-clip:text;background-clip:text;color:transparent}
.hero .sub{max-width:600px;margin:0 auto 14px}
.steps{display:flex;flex-wrap:wrap;justify-content:center;gap:8px 18px;list-style:none;padding:0;margin:0;color:#d3dbe0;font-size:.92rem}
.steps li{display:flex;align-items:center;gap:8px}.steps span,.n{display:inline-grid;place-items:center;width:24px;height:24px;border-radius:50%;background:#00e6e122;color:var(--accent);font:800 .8rem 'Cardbit Outfit',system-ui,sans-serif}
.have{margin:12px 0 0;color:var(--muted);font-size:.92rem}
.ok{text-align:center;margin:14px 0 0}.err{margin:14px 0 0}
.grid{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:22px;margin-top:22px;align-items:start}
fieldset{border:1px solid var(--line);border-radius:14px;padding:14px 16px 16px;margin:0 0 16px;background:#0d1416aa;min-width:0}
legend{display:flex;align-items:center;gap:8px;padding:0 6px;font:800 1.05rem 'Cardbit Outfit',system-ui,sans-serif}
.designs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.design{position:relative;margin:0;cursor:pointer;border-radius:12px;overflow:hidden;border:2px solid transparent;background:#0b1114}
.design img{display:block;width:100%;height:auto;aspect-ratio:16/10;object-fit:cover}
.design span{display:block;padding:6px 10px;font:800 .9rem 'Cardbit Outfit',system-ui,sans-serif;color:var(--ink)}
.design input,.amt input{position:absolute;opacity:0;pointer-events:none}
.design:has(input:checked){border-color:var(--accent);box-shadow:0 0 0 3px #00e6e133}
.design:has(input:focus-visible),.amt:has(input:focus-visible){outline:2px solid var(--accent);outline-offset:2px}
.amts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.amt{position:relative;margin:0;display:flex;flex-direction:column;align-items:center;gap:2px;padding:10px 6px;border-radius:12px;border:1px solid #3b4a4e;background:#101a1c;cursor:pointer}
.amt span{font:800 1.25rem 'Cardbit Outfit',system-ui,sans-serif;color:var(--ink)}.amt small{color:var(--muted);font-size:.75rem}
.amt:has(input:checked){border-color:var(--accent);background:#00e6e114;box-shadow:0 0 0 2px #00e6e144}
.sm{margin-top:12px}label small,.sm small{font-weight:400;color:var(--muted)}
.cin{display:flex;align-items:center;gap:6px}.cin span{font:800 1.1rem 'Cardbit Outfit',system-ui,sans-serif;color:var(--muted)}
.two{display:grid;grid-template-columns:1fr 1fr;gap:12px}.two label{margin-top:0}
.check{display:flex;gap:10px;align-items:flex-start;font-weight:400;font-size:.92rem;color:var(--ink);margin-top:12px}.check input{width:18px;height:18px;min-height:0;margin-top:3px;flex:none;accent-color:#00e6e1}
textarea{width:100%;padding:10px 12px;border-radius:10px;border:1px solid #3b4a4e;background:#0d1416;color:var(--ink);font:inherit;resize:vertical}
input[type=date]{color-scheme:dark}
.fine.left{text-align:left;margin:8px 0 0}
.side{position:sticky;top:84px}
.preview{border:1px solid #2b4448;border-radius:16px;padding:14px;background:linear-gradient(180deg,#14201f,#0f1718)}
.pcard{position:relative;border-radius:14px;overflow:hidden;box-shadow:0 20px 50px -18px #000c;transform:perspective(900px) rotateX(4deg);transition:transform .3s ease}
.pcard:hover{transform:perspective(900px) rotateX(0)}
.pcard img{display:block;width:100%;height:auto}
.pamt{position:absolute;right:12px;bottom:10px;padding:4px 12px;border-radius:999px;background:#0b1114d9;color:#fff;font:800 1.35rem 'Cardbit Outfit',system-ui,sans-serif}
.pmeta{margin:12px 0 0;display:grid;gap:4px}.pmeta div{display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px solid var(--line)}
.pmeta dt{color:var(--muted);font-size:.85rem}.pmeta dd{margin:0;font-weight:700;text-align:right;overflow-wrap:anywhere}
.pmsg{margin:10px 0 0;padding:10px 12px;border-left:3px solid #ffb65c;background:#0b1114;border-radius:10px;font-style:italic;color:#e6eeee;overflow-wrap:anywhere}
.total{display:flex;justify-content:space-between;align-items:baseline;margin-top:12px;font:800 1.1rem 'Cardbit Outfit',system-ui,sans-serif}.total b{font-size:1.5rem;color:var(--accent)}
.btn{display:flex;align-items:center;justify-content:center;gap:8px}.btn[disabled]{background:#2a3639;color:#b6c4c5;cursor:not-allowed}
.btn.ghost{background:transparent;color:var(--accent);border:2px solid var(--accent)}.btn.sm{width:auto;margin:0;padding:8px 14px;font-size:.9rem}
.mine{margin:26px 0 0;padding:16px;border:1px solid var(--line);border-radius:14px;background:#0d1416aa}
.mine h2{margin:0 0 10px;font:800 1.35rem 'Cardbit Outfit',system-ui,sans-serif}
.mine ul{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.gc{display:grid;grid-template-columns:96px 1fr auto;gap:12px;align-items:center;padding:10px;border-radius:12px;border:1px solid var(--line);background:#101a1c}
.gc img{border-radius:8px;width:96px;height:60px;object-fit:cover}
.gi{display:flex;flex-direction:column;gap:2px;min-width:0}.gi span{color:var(--muted);font-size:.88rem;overflow-wrap:anywhere}.gi .st{color:var(--accent);font-weight:700}
.s-voided .st{color:var(--err)}.s-held .st{color:#ffb65c}
code{font:800 1rem 'Cardbit Outfit',monospace;letter-spacing:2px;color:var(--ink)}.masked{color:var(--muted)}
details summary{cursor:pointer;color:var(--accent);font-size:.88rem}
.fix{display:flex;gap:6px;align-items:center}.fix input{min-height:38px;padding:6px 10px;font-size:.9rem;width:210px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
@media (max-width:860px){.grid{grid-template-columns:1fr}.side{position:static}}
@media (max-width:560px){.two{grid-template-columns:1fr}.amts{grid-template-columns:repeat(2,minmax(0,1fr))}.gc{grid-template-columns:72px 1fr}.gc img{width:72px;height:45px}.fix{grid-column:1/-1;min-width:0}.fix input{flex:1;width:auto;min-width:0}}
@media (prefers-reduced-motion:reduce){.pcard,.pcard:hover{transform:none;transition:none}}
`;

// Live preview + total (works without it: the server checks everything).
const FORM_JS = `<script>
(function(){
  var f=document.getElementById('giftform');if(!f)return;
  var $=function(id){return document.getElementById(id)};
  var designs=${JSON.stringify(Object.fromEntries(Object.keys(GIFT_DESIGNS).map((k) => [k, giftArt(k)])))};
  var MIN=${GIFT_MIN_CENTS / 100},MAX=${GIFT_MAX_CENTS / 100},today=${JSON.stringify(todayCT())};
  function amount(){var c=String($('custom').value||'').trim();if(c)return /^\\d+$/.test(c)?Number(c):NaN;var r=f.querySelector('input[name=amount]:checked');return r?Number(r.value):NaN}
  function fmtDay(s){try{var p=s.split('-');return new Date(Date.UTC(+p[0],+p[1]-1,+p[2],18)).toLocaleDateString('en-US',{weekday:'short',month:'long',day:'numeric',timeZone:'UTC'})}catch(e){return s}}
  function draw(){
    var d=f.querySelector('input[name=design]:checked');if(d&&designs[d.value])$('pimg').src=designs[d.value];
    var a=amount(),ok=a>=MIN&&a<=MAX&&Math.floor(a)===a;
    $('pamt').textContent=ok?'$'+a:'';$('ptotal').textContent=ok?'$'+a.toFixed(2):'—';
    var self=$('toself').checked;$('remail').disabled=self;$('rname').disabled=self;
    $('pto').textContent=self?'You':($('rname').value.trim()||$('remail').value.trim()||'Your Recipient');
    $('pfrom').textContent=$('fname').value.trim()||'You';
    var w=$('when').value;$('pwhen').textContent=!w||w===today?'Right After Payment':fmtDay(w)+', 9 AM CT';
    var m=$('msg').value.trim();$('pmsg').hidden=!m;$('pmsg').textContent=m?'\\u201c'+m+'\\u201d':'';
    $('msgleft').textContent=String(${GIFT_MESSAGE_MAX}-$('msg').value.length);
  }
  f.addEventListener('input',function(e){if(e.target.id==='custom'){var v=e.target.value.replace(/\\D/g,'').slice(0,3);if(v!==e.target.value)e.target.value=v;if(v)f.querySelectorAll('input[name=amount]').forEach(function(r){r.checked=false})}draw()});
  f.addEventListener('change',function(e){if(e.target.name==='amount')$('custom').value='';draw()});
  f.addEventListener('submit',function(){try{var d=window.nSureSDK&&window.nSureSDK.getDeviceId();if(d)$('dev').value=d}catch(e){}},true);
  draw();
})();
</script>`;

/** Pay on this page: same window as the Pack Pass page (cardbit-site-pay.js). Without JavaScript the form posts and
 *  goes to Stripe's hosted page. */
const PAY_IN_PAGE = `<style>
dialog.paydlg{width:min(460px,calc(100vw - 32px));max-height:calc(100dvh - 24px);overflow-y:auto;padding:24px 20px 20px;border:1px solid #2b4448;border-radius:18px;background:linear-gradient(180deg,#1a2427 0%,var(--panel) 120px);color:var(--ink);box-shadow:0 30px 90px #000c}
dialog.paydlg::backdrop{background:#050a0bcc}
.paydlg h2{font:800 1.45rem/1.2 'Cardbit Outfit',system-ui,sans-serif;margin:0 0 4px;text-align:center}.paydlg .sub{margin:0 0 14px}
.paydlg .x{position:absolute;top:10px;right:10px;width:36px;height:36px;border:0;border-radius:50%;background:#ffffff10;color:var(--ink);font-size:20px;cursor:pointer}
.paydlg .cbx-express[hidden]{display:none}
.paydlg .or{display:flex;align-items:center;gap:12px;margin:14px 0 12px;color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.14em}.paydlg .or::before,.paydlg .or::after{content:"";flex:1;height:1px;background:var(--line)}
.paydlg .card{min-height:120px}.paydlg .loading{display:flex;align-items:center;justify-content:center;gap:10px;min-height:120px;margin:0;color:var(--muted);font-size:.9rem}
.paydlg .spin{width:16px;height:16px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:payrot .7s linear infinite}@keyframes payrot{to{transform:rotate(1turn)}}
@media (prefers-reduced-motion:reduce){.paydlg .spin{animation-duration:2s}}
.paydlg .btn[disabled]{opacity:.6;cursor:default}.paydlg .secure{margin:8px 0 0;color:#8fa0a3;font-size:.75rem;text-align:center}
.paydlg .line{display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--line);font-size:.92rem}
</style>
<dialog class="paydlg" id="paydlg" aria-labelledby="paydlg-title"></dialog>
<script src="/site/js/cardbit-site-pay.js?v=${SITE_PAY_V}" defer></script>
<script>
(function () {
  var form = document.getElementById('giftform'), dlg = document.getElementById('paydlg');
  if (!form || !dlg || typeof dlg.showModal !== 'function' || !window.fetch) return;
  var busy = false, native = false, run = 0;
  var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  var usd = function (c) { return '$' + (c / 100).toFixed(2); };
  function topError(text) {
    var el = document.getElementById('gifterr');
    if (!el) { el = document.createElement('p'); el.id = 'gifterr'; el.className = 'err'; el.setAttribute('role', 'alert'); form.before(el); }
    el.textContent = text; el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  function close() { if (busy) return; run++; dlg.close(); dlg.innerHTML = ''; }
  dlg.addEventListener('cancel', function (e) { e.preventDefault(); close(); });
  dlg.addEventListener('click', function (e) { if (e.target === dlg || e.target.closest('[data-pay-close]')) close(); });
  function setBusy(button, on, label) {
    busy = on;
    if (on) { button.dataset.label = button.innerHTML; button.disabled = true; button.innerHTML = '<span class="spin" aria-hidden="true"></span>' + esc(label); }
    else { button.disabled = false; if (button.dataset.label) button.innerHTML = button.dataset.label; }
  }
  function show(html) { dlg.innerHTML = '<button type="button" class="x" data-pay-close aria-label="Close">×</button>' + html; if (!dlg.open) dlg.showModal(); }
  function open(p) {
    var me = ++run, total = usd(p.cents);
    var tax = p.taxCents > 0 ? '<div class="line"><span>Gift Card</span><b>' + usd(p.subtotalCents) + '</b></div><div class="line"><span>' + esc(p.taxLabel || 'Sales Tax') + '</span><b>' + usd(p.taxCents) + '</b></div>' : '';
    show('<h2 id="paydlg-title">Pay ' + total + '</h2><p class="sub">' + esc(p.bits.toLocaleString('en-US')) + ' Cardbits Gift Card for ' + esc(p.to) + '</p>' + tax +
      '<div class="cbx-express" data-cbx-express><div data-cbx-express-el></div><div class="or"><span>or Pay by Card</span></div></div>' +
      '<div class="card" data-cbx-card><p class="loading" data-cbx-loading role="status"><span class="spin" aria-hidden="true"></span>Loading Secure Card Form…</p></div>' +
      '<p class="err" data-pay-error role="alert" hidden></p>' +
      '<button type="button" class="btn" data-cbx-pay disabled>Pay ' + total + '</button>' +
      '<p class="secure">Card Details Go Straight to Stripe, Our Payment Processor. Cardbit Never Sees Your Card Number. Gift Cards Are Final Sale.</p>');
    var button = dlg.querySelector('[data-cbx-pay]');
    window.CardbitPay.mount(dlg, p, {
      active: function () { return me === run && dlg.open; },
      isBusy: function () { return busy; },
      setBusy: function (on) { setBusy(button, on, 'Processing…'); },
      setError: function (t) { var el = dlg.querySelector('[data-pay-error]'); if (el) { el.textContent = t || ''; el.hidden = !t; } },
      onPaid: function () { confirming(me, p); },
    });
  }
  function confirming(me, p) {
    busy = false;
    show('<h2 id="paydlg-title">Payment Received</h2><p class="sub">Getting Your Gift Card Ready…</p><p class="loading" role="status"><span class="spin" aria-hidden="true"></span>Confirming With Our Payment Processor…</p>');
    var started = Date.now(), cs = String(p.clientSecret || '').split('_secret_')[0];
    (function poll() {
      if (me !== run) return;
      fetch('?status=' + encodeURIComponent(p.topupId) + (cs.indexOf('cs_') === 0 ? '&cs=' + encodeURIComponent(cs) : ''), { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } })
        .then(function (r) { return r.json(); }).catch(function () { return {}; })
        .then(function (s) {
          if (me !== run) return;
          if ((s.status && s.status !== 'PENDING') || Date.now() - started > 45000) { location.assign(location.pathname + '?paid=' + encodeURIComponent(p.topupId) + '#mine'); return; }
          setTimeout(poll, 1200);
        });
    })();
  }
  window.addEventListener('load', function () { try { window.CardbitPay && window.CardbitPay.preload(); } catch (err) {} });
  form.addEventListener('submit', function (e) {
    if (native) return;
    e.preventDefault();
    if (busy || !window.CardbitPay) { if (!window.CardbitPay) { native = true; form.requestSubmit(e.submitter); } return; }
    var go = document.getElementById('giftgo'), label = go ? go.innerHTML : '';
    if (go) { go.disabled = true; go.textContent = 'One Moment…'; }
    busy = true;
    fetch(location.pathname, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' }, body: new URLSearchParams(new FormData(form)) })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        busy = false;
        if (go) { go.disabled = false; go.innerHTML = label; }
        if (d.embedded) { var old = document.getElementById('gifterr'); if (old) old.remove(); open(d.embedded); }
        else if (d.redirect) location.assign(d.redirect);
        else topError(d.error || 'Something Went Wrong. Please Try Again.');
      })
      .catch(function () { busy = false; native = true; form.requestSubmit(); });
  });
})();
</script>`;

const PRIOR_FIELDS = ["amount", "custom", "design", "recipient_name", "recipient_email", "to_self", "from_name", "message", "deliver_on", "state", "zip"];

export async function loader({ request }: LoaderFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  { const gated = gatePage(request); if (gated) return gated; }
  const customer = await currentCustomer(db, request);
  const url = new URL(request.url);
  const statusId = url.searchParams.get("status");
  if (statusId && wantsJson(request)) {
    if (!customer) return json({ status: "NOT_FOUND" }, 401);
    let t = await db.siteTopup.findFirst({ where: { id: statusId, customerId: customer.id, kind: "GIFT" } });
    const cs = url.searchParams.get("cs") || "";
    // Paid in the window: ask Stripe now instead of waiting for the webhook (same once-only path).
    if (t && t.status === "PENDING" && t.provider === "stripe" && /^cs_(live|test)_[A-Za-z0-9]+$/.test(cs)) {
      try {
        if (await syncStripeTopup({ db, onCredited: topupReceiptSender() }, cs, t.id)) t = await db.siteTopup.findFirst({ where: { id: t.id } });
      } catch (e) {
        console.warn("[site] stripe gift sync failed", (e as Error).message);
      }
    }
    return json({ status: t ? (t.status === "CREDITED" ? "PAID" : t.status === "PENDING" ? "PENDING" : "REVERSED") : "NOT_FOUND" });
  }
  const paid = url.searchParams.get("paid");
  let flash: Flash | undefined;
  if (paid && customer) {
    const g = await db.siteGiftCard.findFirst({ where: { topupId: paid, buyerId: customer.id } });
    flash = !g
      ? undefined
      : g.status === "ACTIVE"
        ? { ok: g.deliverAt && g.deliverAt > new Date() ? `Thanks! Your gift card will be emailed to ${g.recipientEmail} on ${fmtDay(g.deliverAt)}.` : `Thanks! Your gift card is on its way to ${g.recipientEmail}.` }
        : g.status === "HELD"
          ? { ok: "Thanks! We're double-checking the payment, usually within a day. The gift card is emailed as soon as it's verified." }
          : g.status === "PENDING"
            ? { ok: "We're confirming your payment. Your gift card shows up below as soon as it clears." }
            : { error: "This payment was reversed. Contact support@cardbit.com with questions." };
  }
  return htmlResponse(await page(customer, flash));
}

export async function action({ request }: ActionFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const customer = await currentCustomer(db, request);
  if (!customer) return new Response(null, { status: 303, headers: { Location: `/sign-in?return_to=${encodeURIComponent(PATH)}` } });
  const fd = await request.formData();
  const asJson = wantsJson(request);
  const prior = Object.fromEntries(PRIOR_FIELDS.map((k) => [k, String(fd.get(k) ?? "")]));
  if (prior.custom) prior.amount = prior.custom;
  const fail = async (error: string, status = 400) => (asJson ? json({ error }, status) : htmlResponse(await page(customer, { error }, prior), status));

  if (fd.get("op") === "recipient") {
    try {
      await changeRecipient(db, customer.id, String(fd.get("id") ?? ""), String(fd.get("email") ?? ""));
      return htmlResponse(await page(customer, { ok: "Updated. We'll email the gift card to the new address." }));
    } catch (e) {
      if (e instanceof GiftError) return htmlResponse(await page(customer, { error: e.message }), e.status);
      throw e;
    }
  }
  if (fd.get("op") !== "buy") return fail("Choose an option.");
  if (!selling()) return fail("Gift cards aren't on sale right now.", 503);
  const provider = topupProvider();
  if (provider === "coinflow" && !coinflowConfigured()) return fail("Card checkout isn't open yet.", 503);

  // The form: custom amount wins over a preset.
  const form = { get: (k: string) => (k === "amount" ? prior.amount : fd.get(k)) };
  let gift;
  try {
    gift = parseGiftForm(form, customer.email);
  } catch (e) {
    if (e instanceof GiftError) return fail(e.message, e.status);
    throw e;
  }
  if (customer.frozenAt || customer.closedAt) return fail("This account can't buy gift cards right now. Contact support@cardbit.com.", 403);
  if (!(await ageConfirmed(db, SITE_SHOP, customer.id))) return fail(AGE_REQUIRED.error, 403);
  const state = String(fd.get("state") || "").trim().toUpperCase();
  const zip = String(fd.get("zip") || "").trim();
  if (!state) return fail("Choose your billing state.");
  if (!/^\d{5}$/.test(zip)) return fail("Enter a 5-digit billing ZIP code.");
  if (taxesTopup(state)) {
    if (!zipMatchesState(state, zip)) return fail(`That ZIP code isn't in ${STATE_NAMES[state] ?? state}. Check your billing state and ZIP.`);
    if (provider !== "stripe") return fail("Card checkout isn't available for your state right now. Please try again later.", 503);
  }
  const ip = clientIp(request);
  let region;
  try {
    await assertNotPaused(db, customer.id);
    await assertWithinLimits(db, customer.id, "topup", gift.cents);
    await assertTopupAllowed(db, customer, gift.cents);
    await assertRate(customer.id, "topup");
    // Excluded states and VPN/proxy: the BUYER's billing state and connection, same as a top-up.
    region = await assertAllowedRegion({ action: "topup", billing: { country: "US", state }, ip }, geoLookupFor(customer.email), regionProofFor(db, customer.id));
  } catch (e) {
    if (e instanceof PlayPaused || e instanceof LimitReached) return fail(`${e.message} Manage them on the Limits & Breaks page (/account/limits).`, 403);
    if (e instanceof GuardRefused) return fail(e.message, e.status);
    if (e instanceof RegionBlocked) return fail(e.message, 403);
    throw e;
  }
  if (!ip) return fail("We couldn't confirm your connection. Please try again.");
  const deviceId = String(fd.get("device_id") || "").slice(0, 200) || null;

  let topup;
  try {
    topup = await db.$transaction(async (tx) => {
      // Same per-customer lock and recheck as a top-up, so two tabs can't both slip under a limit.
      await advisoryLock(tx, `site-topup:${customer.id}`);
      await assertNotPaused(tx, customer.id);
      await assertWithinLimits(tx, customer.id, "topup", gift.cents);
      await assertTopupAllowed(tx, customer, gift.cents);
      const t = await tx.siteTopup.create({
        data: {
          customerId: customer.id,
          kind: "GIFT",
          baseBits: gift.cents,
          bonusBits: 0,
          cents: gift.cents,
          provider,
          billingState: state,
          billingZip: zip,
          ip,
          ipRegion: region.ipRegion,
          deviceId,
          userAgent: (request.headers.get("user-agent") || "").slice(0, 300) || null,
        },
      });
      await createGiftCard(tx, t, gift);
      return t;
    });
  } catch (e) {
    if (e instanceof PlayPaused || e instanceof LimitReached) return fail(e.message, 403);
    if (e instanceof GuardRefused) return fail(e.message, e.status);
    throw e;
  }

  const back = `${siteOrigin()}${PATH}?paid=${encodeURIComponent(topup.id)}#mine`;
  const to = gift.recipientName || gift.recipientEmail;
  if (provider === "stripe") {
    try {
      const config = siteStripeConfig()!;
      const inPage = asJson && embeddedCheckout(config);
      const start = await createStripeCheckout(siteStripe(config), topup, customer.email, { success: back, cancel: `${siteOrigin()}${PATH}` }, await threeDSecureFor(db, customer, gift.cents), inPage ? "elements" : "hosted");
      if (start.clientSecret)
        return json({
          embedded: {
            clientSecret: start.clientSecret,
            publishableKey: config.publishableKey,
            returnUrl: back,
            topupId: topup.id,
            cents: start.totalCents ?? gift.cents,
            subtotalCents: gift.cents,
            taxCents: start.taxCents ?? 0,
            taxLabel: start.taxCents ? `${STATE_NAMES[state] ?? state} Sales Tax` : null,
            bits: gift.cents,
            to,
          },
        });
      return asJson ? json({ redirect: start.url }) : new Response(null, { status: 303, headers: { Location: start.url! } });
    } catch (e) {
      if (taxesTopup(state) && isUnknownTaxZip(e)) return fail(unknownZipMessage(state));
      console.error("[site] stripe gift checkout failed", (e as Error).message);
      return fail("Card checkout is unavailable right now. Please try again.", 502);
    }
  }
  try {
    const link = await createCheckoutLink({ topup, email: customer.email, ip, deviceId, callbackUrl: back });
    return asJson ? json({ redirect: link }) : new Response(null, { status: 303, headers: { Location: link } });
  } catch (e) {
    if (e instanceof CoinflowError) return fail(e.message, 502);
    throw e;
  }
}
