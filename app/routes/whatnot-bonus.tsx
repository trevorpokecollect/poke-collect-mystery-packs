// Whatnot Welcome Bonus claim page (Trevor, Dec 4 2026): cardbit.com/whatnot-bonus.
// 1) Join Whatnot with Poke-Collect's invite link ($25 new-buyer credit). 2) Buy anything from Poke-Collect's Whatnot Shop.
// 3) Enter your Whatnot username and order number here. Staff check it against Poke-Collect's Whatnot sales and add
// 2,000 Bonus Cardbits. Rules and staff tools: app/site/promos/whatnot-bonus.server.ts.
// 404 unless CARDBIT_SITE=on; the waitlist gate applies like every other page.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { clientIp, currentCustomer } from "../site/core/auth.server";
import { takeToken } from "../site/core/guard.server";
import { esc, htmlResponse, simplePage } from "../site/core/simple-page";
import { siteAgeConfirmed } from "../site/core/age.server";
import { appNavTags, passTag } from "../site/shell.server";
import { siteChromeHead, siteFooter, siteHeader, walletScript } from "../site/pages.server";
import { WHATNOT_INVITE } from "../site/partners.server";
import { EXCLUDED_STATES, geoLookupFor } from "../site/region.server";
import {
  ALLOWED_STATES, MAX_ATTEMPTS, WHATNOT_BONUS_BITS, WhatnotClaimError, myClaim, submitClaim, whatnotBonusOn, type ClaimView,
} from "../site/promos/whatnot-bonus.server";
import { claimPreview, claimWaits } from "../site/promos/whatnot-step.server";
import { gateApi, gatePage } from "../site/waitlist/gate.server";

const on = () => process.env.CARDBIT_SITE === "on";
const PATH = "/whatnot-bonus";
const PC_WHATNOT = "https://www.whatnot.com/user/pokecollectcards";
const num = (n: number) => n.toLocaleString("en-US");
const NEW_TAB = ' target="_blank" rel="noopener"';
const sr = (t: string) => `<span class="wb-sr"> (${t})</span>`;
const TZ = "America/Chicago";
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: TZ, month: "short", day: "numeric", year: "numeric" });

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
main{max-width:620px!important}
.wb-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.wb-kick{display:block;width:max-content;margin:0 auto 10px;padding:6px 12px;border-radius:999px;font:800 11.5px/1 'Cardbit Outfit',sans-serif;letter-spacing:.12em;text-transform:uppercase;color:#ffd29a;background:rgba(255,182,92,.1);border:1px solid rgba(255,182,92,.4)}
.wb-amt{display:block;color:#FFB65C}
.wb-steps{list-style:none;margin:18px 0 6px;padding:0;display:grid;gap:10px;counter-reset:s}
.wb-steps li{display:grid;grid-template-columns:auto 1fr;gap:2px 12px;padding:12px 14px;border-radius:14px;background:#121b1e;border:1px solid #2b3b3f}
.wb-steps li::before{counter-increment:s;content:counter(s);grid-row:span 2;width:32px;height:32px;border-radius:10px;display:grid;place-items:center;font:800 15px 'Cardbit Outfit',sans-serif;color:#FFB65C;background:rgba(255,182,92,.12);border:1px solid rgba(255,182,92,.35)}
.wb-steps b{font-family:'Cardbit Outfit',sans-serif;font-size:1.02rem}
.wb-steps span{color:var(--muted);font-size:.92rem;line-height:1.4}
.wb-links{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}
.wb-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;padding:9px 16px;border-radius:10px;font:800 .95rem 'Cardbit Outfit',sans-serif;text-decoration:none;color:#17213B;background:linear-gradient(135deg,#ffc87a,#f29a2e);border:1px solid #ffd29a}
.wb-btn.ghost{color:var(--ink);background:#1a2427;border-color:#344145}
.wb-card{margin-top:18px;padding:16px;border-radius:14px;background:#0f171a;border:1px solid #2b4448}
.wb-card h2{font:800 1.2rem/1.2 'Cardbit Outfit',sans-serif;margin:0 0 4px}
.wb-pill{display:inline-block;padding:4px 10px;border-radius:999px;font:800 .78rem 'Cardbit Outfit',sans-serif;letter-spacing:.04em}
.wb-pill.wait{color:#ffd29a;background:rgba(255,182,92,.12);border:1px solid rgba(255,182,92,.45)}
.wb-pill.ok{color:#9ff6f3;background:rgba(0,230,225,.1);border:1px solid rgba(0,230,225,.4)}
.wb-pill.no{color:#ffb3b3;background:#ff6b6b1a;border:1px solid #ff6b6b55}
.wb-hint{color:#8fa0a3;font-size:.82rem;margin:6px 0 0}
.wb-age{display:flex;gap:10px;align-items:flex-start;margin-top:14px;font-weight:400;color:#d3dbe0}
.wb-age input{width:20px;height:20px;min-height:0;margin-top:2px;flex:none;accent-color:#00e6e1}
.wb-rules{margin:16px 0 0;padding-left:18px;color:#9fb0b3;font-size:.85rem;line-height:1.5}
input[aria-invalid=true],select[aria-invalid=true]{border-color:#ff8a8a}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
`;

const steps = `<ol class="wb-steps">
  <li><b>Join Whatnot With Poke-Collect's Link</b><span>New Whatnot buyers get $25 to spend. Use the link below so your account counts.</span></li>
  <li><b>Buy From Poke-Collect's Whatnot Shop</b><span>Any purchase from Poke-Collect's Whatnot Shop, using your $25 credit.</span></li>
  <li><b>Claim Here</b><span>Enter your Whatnot username and order number. We check it against Poke-Collect's Whatnot sales and add ${num(WHATNOT_BONUS_BITS)} Bonus Cardbits.</span></li>
</ol>
<div class="wb-links"><a class="wb-btn" href="${WHATNOT_INVITE}"${NEW_TAB}>Get $25 on Whatnot${sr("opens whatnot.com in a new tab")}</a><a class="wb-btn ghost" href="${PC_WHATNOT}"${NEW_TAB}>Poke-Collect's Whatnot Shop${sr("opens whatnot.com in a new tab")}</a></div>`;

const rules = `<ul class="wb-rules">
  <li>For new Whatnot buyers who sign up with Poke-Collect's link and buy from Poke-Collect's Whatnot Shop (not other sellers).</li>
  <li>One bonus per Cardbit account, per Whatnot account and per order. 18+, US only, not available in ${EXCLUDED_STATES.join(", ")}.</li>
  <li>Staff check claims by hand, usually within 2 business days. A canceled or refunded Whatnot order doesn't qualify, and a bonus can be taken back if it was. The bonus is for new Whatnot accounts, so established accounts and accounts Whatnot has removed don't qualify.</li>
  <li>Bonus Cardbits are promotional: no cash value, can't be transferred, and show as a bonus in your history. <a href="/policies#terms">Terms</a></li>
  <li>Cardbit isn't affiliated with or endorsed by Whatnot. Cardbit doesn't sell or stream on Whatnot; the Whatnot Shop is Poke-Collect's.</li>
</ul>`;

type Form = { username: string; orderNumber: string; state: string };
const blank: Form = { username: "", orderNumber: "", state: "" };

// The form waits until an invite link on this page is tapped (whatnot-step.server.ts). The tap itself is counted by the pulse script.
const waitScript = (preview: boolean) => `<script>(function(){var f=document.querySelector("[data-wb-fields]"),n=document.querySelector("[data-wb-note]");if(!f)return;
function open(e){var a=e.target.closest&&e.target.closest('a[href^="https://whatnot.com/invite/"]');if(!a||!f.hidden||(e.type==="auxclick"&&e.button!==1))return;f.hidden=false;n.textContent="Joined and bought from Poke-Collect's Whatnot Shop? Fill in your claim here."}
document.addEventListener("click",open);document.addEventListener("auxclick",open);${preview ? `f.closest("form").addEventListener("submit",function(e){e.preventDefault();n.textContent="Staff Preview: this is where the claim is sent. Nothing was saved.";n.scrollIntoView({block:"center"})});` : ""}})()</script><noscript><style>[data-wb-fields][hidden]{display:block!important}</style></noscript>`;

function formHtml(f: Form, needAge: boolean, err?: { message: string; field?: string }, wait: "" | "tap" | "preview" = "") {
  const bad = (k: string) => (err?.field === k ? ' aria-invalid="true" aria-describedby="wb-err"' : "");
  return `<form method="post" class="wb-card" novalidate>
    <h2>Claim Your Bonus</h2>
    ${err ? `<p class="err" id="wb-err" role="alert">${esc(err.message)}</p>` : ""}
    ${wait ? `<p class="wb-hint" role="status" data-wb-note>Your claim form opens here after you tap Get $25 on Whatnot. Already joined and bought? Tap it once, then come back.</p><div data-wb-fields hidden>` : ""}
    <label for="wb-user">Whatnot Username</label>
    <input id="wb-user" name="username" value="${esc(f.username)}" placeholder="@yourname" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="41" required${bad("username")}>
    <p class="wb-hint">Shown on your Whatnot profile.</p>
    <label for="wb-order">Order Number</label>
    <input id="wb-order" name="orderNumber" value="${esc(f.orderNumber)}" placeholder="10 digits, like 1625180811" inputmode="numeric" autocomplete="off" spellcheck="false" maxlength="60" required${bad("order")}>
    <p class="wb-hint">Open your Poke-Collect purchase in the Whatnot app and copy the number after "Order #". Orders placed before December 4, 2026 don't count.</p>
    <label for="wb-state">Your State</label>
    <select id="wb-state" name="state" required${bad("state")}><option value="">Choose…</option>${ALLOWED_STATES.map((s) => `<option${s === f.state ? " selected" : ""}>${s}</option>`).join("")}</select>
    ${needAge ? `<label class="wb-age"><input type="checkbox" name="age" value="on" required${bad("age")}> I'm 18 or older.</label>` : ""}
    <button class="btn">Send My Claim</button>${wait ? "</div>" : ""}
  </form>${wait ? waitScript(wait === "preview") : ""}`;
}

function statusHtml(c: ClaimView) {
  if (c.status === "PENDING")
    return `<div class="wb-card" role="status"><span class="wb-pill wait">Waiting for Staff Check</span>
      <h2 style="margin-top:10px">We Got Your Claim</h2>
      <div class="sum"><span>Whatnot Username</span><b>@${esc(c.username)}</b></div>
      <div class="sum"><span>Order Number</span><b>${esc(c.orderNumber)}</b></div>
      <div class="sum"><span>Sent</span><b>${esc(day(c.submittedAt))}</b></div>
      <p class="wb-hint">Staff usually check within 2 business days. You'll get a notice on Cardbit when it's done.</p></div>`;
  if (c.status === "APPROVED")
    return `<div class="wb-card" role="status"><span class="wb-pill ok">Approved</span>
      <h2 style="margin-top:10px">+${num(c.bits)} Bonus Cardbits Added</h2>
      <div class="sum"><span>Whatnot Username</span><b>@${esc(c.username)}</b></div>
      <div class="sum"><span>Approved</span><b>${esc(day(c.reviewedAt ?? c.submittedAt))}</b></div>
      <a class="btn" href="/packs">Open a Pack</a></div>`;
  return `<div class="wb-card" role="status"><span class="wb-pill no">Not Approved</span>
    <h2 style="margin-top:10px">We Couldn't Confirm That Order</h2>
    <p>${esc(c.denyReason ?? "")}</p>
    <p class="wb-hint">${c.canResubmit ? `You can fix it and send it again (${MAX_ATTEMPTS - c.attempts} ${MAX_ATTEMPTS - c.attempts === 1 ? "try" : "tries"} left).` : "This claim can't be sent again. Email Support@cardbit.com if you think it's a mistake."}</p></div>`;
}

function page(inner: string, status = 200) {
  return htmlResponse(
    simplePage(
      "Whatnot Welcome Bonus",
      `<style>${CSS}</style>
       <p class="wb-kick">Poke-Collect on Whatnot</p>
       <h1><span class="wb-amt">${num(WHATNOT_BONUS_BITS)} Bonus Cardbits</span>Whatnot Welcome Bonus</h1>
       <p class="sub">Join Whatnot with Poke-Collect's link, spend your $25 credit with Poke-Collect, and we'll add ${num(WHATNOT_BONUS_BITS)} Bonus Cardbits to your Cardbit account.</p>
       ${steps}${inner}${rules}`,
      siteChromeHead() + appNavTags() + passTag(),
      { chrome: siteHeader("partners"), footer: siteFooter() + walletScript },
    ),
    status,
  );
}

async function render(request: Request, f: Form = blank, err?: { message: string; field?: string }, status = 200) {
  if (!whatnotBonusOn()) return page(`<div class="wb-card"><h2>Paused</h2><p class="wb-hint">The Whatnot Welcome Bonus is paused right now. Check back soon.</p></div>`, status);
  const customer = await currentCustomer(db, request);
  if (!customer)
    return page(`<div class="wb-card"><h2>Sign In to Claim</h2><p class="wb-hint">Already bought from Poke-Collect on Whatnot? Sign in or create your free Cardbit account to send your claim.</p><a class="btn" href="/sign-in?return_to=${encodeURIComponent(PATH)}">Sign In to Claim</a></div>`, status);
  if (claimPreview(customer, request)) return page(formHtml(blank, true, undefined, "preview"), status);
  const claim = await myClaim(db, customer.id);
  const needAge = !(await siteAgeConfirmed(db, customer.id));
  if (claim && !claim.canResubmit) return page(statusHtml(claim), status);
  const prefill = claim && !f.username ? { username: claim.username, orderNumber: claim.orderNumber, state: claim.state } : f;
  return page((claim ? statusHtml(claim) : "") + formHtml(prefill, needAge, err, !claim && !err && (await claimWaits(db, customer, request)) ? "tap" : ""), status);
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
  const f: Form = { username: String(fd.get("username") ?? "").slice(0, 60), orderNumber: String(fd.get("orderNumber") ?? "").slice(0, 60), state: String(fd.get("state") ?? "").slice(0, 2) };
  const ip = clientIp(request);
  if (!(await takeToken(`whatnot:c:${customer.id}`, { perMinute: 5, perHour: 20 })) || !(await takeToken(`whatnot:ip:${ip ?? "?"}`, { perMinute: 10, perHour: 60 })))
    return render(request, f, { message: "Too Many Tries. Wait a Few Minutes and Try Again." }, 429);
  try {
    await submitClaim(db, customer, { ...f, age: fd.get("age") }, { ip, geo: geoLookupFor(customer.email) });
  } catch (e) {
    if (e instanceof WhatnotClaimError) return render(request, f, { message: e.message, field: e.field }, e.status);
    throw e;
  }
  // Post/redirect/get so a refresh doesn't resend the form.
  return new Response(null, { status: 303, headers: { Location: PATH, "Cache-Control": "no-store" } });
}
