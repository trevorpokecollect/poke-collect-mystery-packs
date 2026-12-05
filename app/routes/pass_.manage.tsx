// Manage Pack Pass (/pass/manage): our own billing page for Stripe plans, in place of Stripe's billing portal
// (Trevor, Dec 2 2026). Shows the plan, next charge, card on file and receipts, and lets the customer switch plans
// (from the next renewal), cancel or resume renewal, and save a new card (Stripe Elements, setup mode).
// Everything is read live from Stripe (site/payments/stripe-billing.server.ts). 404 unless CARDBIT_SITE=on.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer, siteOrigin } from "../site/core/auth.server";
import { esc, htmlResponse, simplePage } from "../site/core/simple-page";
import { SITE_PAY_V, appNavTags, passTag } from "../site/shell.server";
import { siteChromeHead, siteFooter, siteHeader, walletScript } from "../site/pages.server";
import { cancelAtProcessor } from "../site/payments/stripe-subscriptions.server";
import { billingStripe, billingView, changePlanAtRenewal, finishCardUpdate, resumeRenewal, startCardUpdate, type BillingView } from "../site/payments/stripe-billing.server";
import { PLAN } from "../site/play/plan-brand";
import { sendPlanCanceledEmail } from "../site/play/plan-emails.server";
import { SubscriptionError, TIERS, requestCancel, tierById, type Tier } from "../site/play/subscriptions.server";
import { gateApi, gatePage } from "../site/waitlist/gate.server";
import type { SiteSubscription } from "@prisma/client";

const on = () => process.env.CARDBIT_SITE === "on";
const PATH = `${PLAN.path}/manage`;
const fmt = (n: number) => n.toLocaleString("en-US");
const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
const fmtDate = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const see = (to: string) => new Response(null, { status: 303, headers: { Location: to } });
const wantsJson = (request: Request) => (request.headers.get("accept") || "").includes("application/json");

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

/** The customer's newest Stripe plan that still matters (active, retrying, or canceled with perks left). */
async function planOf(customerId: string) {
  return db.siteSubscription.findFirst({
    where: { customerId, provider: "stripe", OR: [{ status: { in: ["ACTIVE", "PAST_DUE", "PENDING"] } }, { status: "CANCELED", currentPeriodEnd: { gt: new Date() } }] },
    orderBy: { createdAt: "desc" },
  });
}

const TIER_ICON: Record<string, string> = { plus: "latch-love", pro: "latch-holo-hype", ultimate: "latch-gold-legend" };
const STATUS: Record<string, string> = { paid: "Paid", open: "Due", void: "Void", uncollectible: "Unpaid" };
const svg = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${d}</svg>`;
const I = {
  cal: svg('<path d="M7 2v2H4a1 1 0 0 0-1 1v15a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1h-3V2h-2v2H9V2zm-2 8h14v9H5z" fill="currentColor"/>'),
  card: svg('<path d="M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm-1 4v2h20V9zm3 6v2h5v-2z" fill="currentColor"/>'),
  doc: svg('<path d="M6 2h8l5 5v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zm7 1.5V8h4.5zM8 12v2h8v-2zm0 4v2h8v-2z" fill="currentColor"/>'),
  swap: svg('<path d="M7 4 3 8l4 4V9h11V7H7zm10 8v3H6v2h11v3l4-4z" fill="currentColor"/>'),
  back: svg('<path d="M15.4 5.4 14 4l-8 8 8 8 1.4-1.4L8.8 12z" fill="currentColor"/>'),
};

const CSS = `
body{place-items:start center;padding:24px 16px 48px}
main{max-width:860px;background:radial-gradient(640px 260px at 50% -80px,#00e6e126,transparent 70%),linear-gradient(180deg,#172326 0%,var(--panel) 240px)}
.top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 14px}
.backlink{display:inline-flex;align-items:center;gap:4px;color:var(--muted);text-decoration:none;font-weight:700;font-size:.92rem}.backlink svg{width:18px;height:18px}.backlink:hover,.backlink:focus-visible{color:var(--accent)}
.m-title{font:800 clamp(1.8rem,5vw,2.4rem)/1.1 'Cardbit Outfit',system-ui,sans-serif;margin:0 0 4px;text-align:left}
.m-sub{color:var(--muted);margin:0 0 18px}
.hero{--c1:#00e6e1;--c2:#00a9b5;--glow:#00e6e133;display:grid;grid-template-columns:auto 1fr auto;gap:16px;align-items:center;padding:18px;border-radius:18px;background:linear-gradient(180deg,#1b282b,#121a1c) padding-box,linear-gradient(160deg,var(--c1),var(--c2) 45%,#2b3a3e 80%) border-box;border:2px solid transparent;box-shadow:0 18px 50px -24px var(--glow)}
.hero.t-pro{--c1:#7ffcf8;--c2:#6f86ff;--glow:#6f86ff55}.hero.t-ultimate{--c1:#ffd59a;--c2:#ffb65c;--glow:#ffb65c4d}
.hero img{width:72px;height:72px;border-radius:50%;background:radial-gradient(circle,var(--glow),transparent 70%)}
.hero h2{margin:0;font:800 1.5rem/1.15 'Cardbit Outfit',system-ui,sans-serif;color:var(--c1)}
.hero .meta{margin:2px 0 0;color:var(--muted);font-size:.95rem}
.pill{display:inline-block;padding:4px 12px;border-radius:999px;font:800 .75rem 'Cardbit Outfit',system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;white-space:nowrap}
.pill.ok{background:#00e6e11f;color:var(--accent);border:1px solid #00e6e166}.pill.warn{background:#ffb65c1f;color:#ffcf8f;border:1px solid #ffb65c66}.pill.off{background:#ffffff0d;color:var(--muted);border:1px solid var(--line)}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:14px}
.box{padding:16px;border:1px solid var(--line);border-radius:14px;background:#0d1416aa}
.box h3{display:flex;align-items:center;gap:8px;margin:0 0 10px;font:800 1.05rem 'Cardbit Outfit',system-ui,sans-serif}.box h3 svg{width:20px;height:20px;color:var(--accent)}
.big{font:800 1.35rem/1.2 'Cardbit Outfit',system-ui,sans-serif;margin:0}.small{margin:4px 0 0;color:var(--muted);font-size:.9rem}
.box .btn{margin-top:12px}
.btn.ghost{background:transparent;color:var(--accent);border:2px solid var(--accent)}
.btn.danger{background:transparent;color:#ffb3b3;border:2px solid #ffb3b366}
.btn.sm{display:inline-flex;align-items:center;justify-content:center;width:auto;min-height:40px;padding:8px 16px;font-size:.95rem}
.wide{grid-column:1/-1}
.tiers{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.tier{--c1:#00e6e1;position:relative;display:flex;flex-direction:column;gap:2px;padding:12px;border-radius:12px;border:1px solid var(--line);background:#121a1c}
.tier.t-pro{--c1:#7ffcf8}.tier.t-ultimate{--c1:#ffd59a}
.tier b{font:800 1.1rem 'Cardbit Outfit',system-ui,sans-serif;color:var(--c1)}.tier .p{font:800 1rem 'Cardbit Outfit',system-ui,sans-serif}.tier .s{color:var(--muted);font-size:.85rem}
.tier.now{border-color:var(--c1);box-shadow:0 0 0 1px var(--c1) inset}
.tier .btn{margin-top:10px;min-height:40px;font-size:.95rem;padding:8px 10px}
.tier .here{margin-top:10px;text-align:center;font:800 .9rem 'Cardbit Outfit',system-ui,sans-serif;color:var(--c1);padding:9px;border:2px dashed var(--c1);border-radius:10px}
table{width:100%;border-collapse:collapse;font-size:.95rem}
th{text-align:left;color:var(--muted);font-weight:700;font-size:.8rem;text-transform:uppercase;letter-spacing:.08em;padding:0 8px 8px;border-bottom:1px solid var(--line)}
td{padding:10px 8px;border-bottom:1px solid #ffffff0d;font-variant-numeric:tabular-nums}
td a{color:var(--accent);font-weight:700}
.empty{color:var(--muted);margin:0}
details.confirm summary{list-style:none;cursor:pointer}details.confirm summary::-webkit-details-marker{display:none}
details.confirm[open] summary{display:none}
.confirm-panel{margin-top:12px;padding:12px;border-radius:12px;border:1px solid #ffb3b355;background:#ffb3b30d}
.confirm-panel p{margin:0 0 10px}
.row{display:flex;flex-wrap:wrap;gap:10px}
.note,.err{margin:0 0 14px}
.fine{margin-top:16px}
@media (max-width:640px){.grid{grid-template-columns:1fr}.tiers{grid-template-columns:1fr}.hero{grid-template-columns:auto 1fr}.hero .pill{grid-column:1/-1;justify-self:start}td:nth-child(3),th:nth-child(3){display:none}}
`;

function heroPill(v: BillingView, s: SiteSubscription) {
  if (v.cancelAtPeriodEnd || s.status === "CANCELED") return `<span class="pill off">Renewal Off</span>`;
  if (s.status === "PAST_DUE" || v.stripeStatus === "past_due") return `<span class="pill warn">Payment Retrying</span>`;
  if (s.status === "PENDING") return `<span class="pill warn">Activating</span>`;
  return `<span class="pill ok">Active</span>`;
}

function tierChoice(t: Tier, v: BillingView, canSwitch: boolean) {
  const renewsOn = v.nextTier ?? v.tier;
  const isNow = t.id === v.tier.id;
  const isNext = t.id === renewsOn.id;
  const action = isNext
    ? `<p class="here">${v.nextTier ? (isNow ? "Your Plan" : "Starts at Renewal") : "Your Plan"}</p>`
    : !canSwitch
      ? ""
      : `<button class="btn ${isNow ? "" : "ghost"}" name="tier" value="${t.id}">${isNow ? `Keep ${esc(t.name)}` : `Switch to ${esc(t.name)}`}</button>`;
  return `<div class="tier t-${t.id}${isNow ? " now" : ""}"><b>${esc(t.name)}</b><span class="p">${usd(t.cents)}/month</span><span class="s">${fmt(t.monthlyBits + t.bonusBits)} Cardbits a month</span>${action}</div>`;
}

async function page(customerId: string, flash?: { ok?: string; error?: string }) {
  const msg = flash?.error ? `<p class="err" role="alert">${esc(flash.error)}</p>` : flash?.ok ? `<p class="note" role="status">${esc(flash.ok)}</p>` : "";
  const s = await planOf(customerId);
  const api = billingStripe();
  const shell = (inner: string) =>
    simplePage(`Manage ${PLAN.name}`, `<style>${CSS}</style><div class="top"><a class="backlink" href="${PLAN.path}">${I.back}${esc(PLAN.name)}</a></div>${inner}`, siteChromeHead() + appNavTags() + passTag(), { chrome: siteHeader("pass"), footer: siteFooter() + walletScript });
  if (!s || !api)
    return shell(`<h1 class="m-title">Manage ${esc(PLAN.name)}</h1>${msg}<div class="box"><p class="big">You Don't Have a Plan Right Now</p><p class="small">Pick a plan to get Cardbits every month with a bonus on top.</p><a class="btn" href="${PLAN.path}">See Plans</a></div>`);
  let v: BillingView;
  try {
    v = await billingView(api.stripe, s);
  } catch (e) {
    console.error("[site] manage pass view failed", (e as Error).message);
    return shell(`<h1 class="m-title">Manage ${esc(PLAN.name)}</h1>${msg}<p class="err" role="alert">We couldn't load your billing details right now. Please refresh in a minute, or email Support@cardbit.com.</p>`);
  }
  const canceled = v.cancelAtPeriodEnd || s.status === "CANCELED";
  const ends = v.periodEnd ? fmtDate(v.periodEnd) : null;
  const canSwitch = !canceled && s.status === "ACTIVE" && v.stripeStatus === "active";
  const renews = v.nextTier ?? v.tier;
  const nextBox = canceled
    ? `<p class="big">No More Charges</p><p class="small">Your ${esc(v.tier.name)} perks last until ${esc(ends || "the end of this month")}.</p>
       <form method="post"><button class="btn sm" name="op" value="resume">Turn Renewal Back On</button></form>`
    : `<p class="big">${v.nextCents != null ? usd(v.nextCents) : usd(renews.cents)} on ${esc(ends || "your renewal date")}</p>
       <p class="small">${v.nextTier ? `Switches to ${esc(v.nextTier.name)} then: ${fmt(v.nextTier.monthlyBits + v.nextTier.bonusBits)} Cardbits a month.` : `Adds ${fmt(renews.monthlyBits + renews.bonusBits)} Cardbits when it's paid.`}</p>`;
  const cardBox = v.card
    ? `<p class="big">${esc(v.card.label)}</p>${v.card.detail ? `<p class="small">${esc(v.card.detail)}</p>` : ""}`
    : `<p class="big">No Card Saved</p><p class="small">Add one so your plan can renew.</p>`;
  const invoices = v.invoices.length
    ? `<table><thead><tr><th>Date</th><th>Amount</th><th>Receipt No.</th><th>Status</th><th><span class="sr-only">Receipt</span></th></tr></thead><tbody>${v.invoices
        .map((i) => `<tr><td>${esc(fmtDate(i.date))}</td><td>${usd(i.cents)}</td><td>${esc(i.number || "—")}</td><td>${esc(STATUS[i.status] || i.status)}</td><td>${i.url ? `<a href="${esc(i.url)}" target="_blank" rel="noopener">View</a>` : ""}${i.pdf ? ` · <a href="${esc(i.pdf)}" target="_blank" rel="noopener">PDF</a>` : ""}</td></tr>`)
        .join("")}</tbody></table>`
    : `<p class="empty">No receipts yet.</p>`;
  const cancelBox = canceled
    ? ""
    : `<div class="box wide"><h3>Cancel Renewal</h3><details class="confirm"><summary class="row"><span class="btn danger sm" role="button">Cancel Renewal</span></summary>
        <div class="confirm-panel"><p>You won't be charged again. Your ${esc(v.tier.name)} perks and this month's Cardbits stay until ${esc(ends || "the end of this month")}. You can turn renewal back on any time before then.</p>
        <form method="post" class="row"><button class="btn danger sm" name="op" value="cancel">Yes, Cancel Renewal</button><a class="btn ghost sm" href="${PATH}">Keep My Plan</a></form></div></details></div>`;
  const pub = api.config.publishableKey;
  return shell(`<h1 class="m-title">Manage ${esc(PLAN.name)}</h1><p class="m-sub">Your plan, payments and receipts, all in one place.</p>${msg}
    <section class="hero t-${v.tier.id}" aria-label="Your plan"><img src="/site/img/pass/emotes/${TIER_ICON[v.tier.id] || "latch-love"}.svg" alt="" width="72" height="72">
      <div><h2>${esc(PLAN.name)} ${esc(v.tier.name)}</h2><p class="meta">${usd(v.tier.cents)}/month · ${fmt(v.tier.monthlyBits + v.tier.bonusBits)} Cardbits a month (${fmt(v.tier.monthlyBits)} + ${fmt(v.tier.bonusBits)} bonus)</p></div>${heroPill(v, s)}</section>
    <div class="grid">
      <div class="box"><h3>${I.cal}${canceled ? "Renewal" : "Next Payment"}</h3>${nextBox}</div>
      <div class="box"><h3>${I.card}Payment Method</h3>${cardBox}${pub ? `<button type="button" class="btn ghost sm" id="newcard" data-pk="${esc(pub)}">${v.card ? "Change Card" : "Add Card"}</button>` : ""}</div>
      <div class="box wide" id="change-plan"><h3>${I.swap}Change Plan</h3>
        <form method="post"><input type="hidden" name="op" value="switch"><div class="tiers">${TIERS.map((t) => tierChoice(t, v, canSwitch)).join("")}</div></form>
        <p class="small">${canSwitch ? `A new plan starts at your next renewal${ends ? ` on ${esc(ends)}` : ""}. You keep ${esc(v.tier.name)} and this month's Cardbits until then, and nothing is charged today.` : canceled ? "Turn renewal back on to switch plans." : "You can switch once your latest payment goes through."}</p></div>
      <div class="box wide"><h3>${I.doc}Receipts</h3>${invoices}</div>
      ${cancelBox}
    </div>
    <p class="fine">Payments are processed securely by Stripe. Card details go straight to Stripe and Cardbit never sees your card number. Questions? Email <a href="mailto:Support@cardbit.com">Support@cardbit.com</a>. See the <a href="/policies#terms">Terms</a> and <a href="/policies#refund-policy">Refund Policy</a>.</p>
    ${pub ? CARD_SCRIPT : ""}`);
}

/** Change Card: a small window with Stripe's card form (setup mode: saves the card, charges nothing). */
const CARD_SCRIPT = `<style>
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
dialog.paydlg{width:min(460px,calc(100vw - 32px));max-height:calc(100dvh - 24px);overflow-y:auto;padding:24px 20px 20px;border:1px solid #2b4448;border-radius:18px;background:linear-gradient(180deg,#1a2427 0%,var(--panel) 120px);color:var(--ink);box-shadow:0 30px 90px #000c}
dialog.paydlg::backdrop{background:#050a0bcc}
.paydlg h2{font:800 1.45rem/1.2 'Cardbit Outfit',system-ui,sans-serif;margin:0 0 4px;text-align:center}
.paydlg .x{position:absolute;top:10px;right:10px;width:36px;height:36px;border:0;border-radius:50%;background:#ffffff10;color:var(--ink);font-size:20px;cursor:pointer}
.paydlg .x:focus-visible,.paydlg .btn:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.paydlg .cbx-express[hidden]{display:none}
.paydlg .or{display:flex;align-items:center;gap:12px;margin:14px 0 12px;color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.14em}
.paydlg .or::before,.paydlg .or::after{content:"";flex:1;height:1px;background:var(--line)}
.paydlg .card{min-height:120px}
.paydlg .loading{display:flex;align-items:center;justify-content:center;gap:10px;min-height:120px;margin:0;color:var(--muted);font-size:.9rem}
.paydlg .spin{width:16px;height:16px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:payrot .7s linear infinite}
@keyframes payrot{to{transform:rotate(1turn)}}
@media (prefers-reduced-motion:reduce){.paydlg .spin{animation-duration:2s}}
.paydlg .btn{display:flex;align-items:center;justify-content:center;gap:8px}.paydlg .btn[disabled]{opacity:.6;cursor:default}
.paydlg .secure{margin:10px 0 0;color:#8fa0a3;font-size:.75rem;text-align:center}
</style>
<dialog class="paydlg" id="paydlg" aria-labelledby="paydlg-title"></dialog>
<script src="/site/js/cardbit-site-pay.js?v=${SITE_PAY_V}" defer></script>
<script>
(function () {
  var btn = document.getElementById('newcard'), dlg = document.getElementById('paydlg');
  if (!btn || !dlg || typeof dlg.showModal !== 'function' || !window.fetch) { if (btn) btn.hidden = true; return; }
  var busy = false, run = 0;
  function close() { if (busy) return; run++; dlg.close(); dlg.innerHTML = ''; }
  dlg.addEventListener('cancel', function (e) { e.preventDefault(); close(); });
  dlg.addEventListener('click', function (e) { if (e.target === dlg || e.target.closest('[data-pay-close]')) close(); });
  function show(html) { dlg.innerHTML = '<button type="button" class="x" data-pay-close aria-label="Close">×</button>' + html; if (!dlg.open) dlg.showModal(); }
  function post(body) {
    return fetch(location.pathname, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' }, body: new URLSearchParams(body) }).then(function (r) { return r.json(); });
  }
  window.addEventListener('load', function () { try { window.CardbitPay && window.CardbitPay.preload(); } catch (err) {} });
  btn.addEventListener('click', function () {
    if (busy || !window.CardbitPay) return;
    var me = ++run;
    show('<h2 id="paydlg-title">Change Card</h2><p class="sub">Your Plan Renews on This Card. Nothing Is Charged Today.</p>' +
      '<div class="cbx-express" data-cbx-express><div data-cbx-express-el></div><div class="or"><span>or Enter a Card</span></div></div>' +
      '<div class="card" data-cbx-card><p class="loading" data-cbx-loading role="status"><span class="spin" aria-hidden="true"></span>Loading Secure Card Form…</p></div>' +
      '<p class="err" data-pay-error role="alert" hidden></p><button type="button" class="btn" data-cbx-pay disabled>Save Card</button>' +
      '<p class="secure">Card Details Go Straight to Stripe, Our Payment Processor. Cardbit Never Sees Your Card Number.</p>');
    var pay = dlg.querySelector('[data-cbx-pay]');
    var setError = function (t) { var el = dlg.querySelector('[data-pay-error]'); if (el) { el.textContent = t || ''; el.hidden = !t; } };
    post({ op: 'card' }).then(function (d) {
      if (me !== run) return;
      if (!d.clientSecret) { setError(d.error || 'Something Went Wrong. Please Try Again.'); var l = dlg.querySelector('[data-cbx-loading]'); if (l) l.remove(); return; }
      var cs = d.clientSecret.split('_secret_')[0];
      window.CardbitPay.mount(dlg, { clientSecret: d.clientSecret, publishableKey: btn.dataset.pk, mode: 'setup' }, {
        active: function () { return me === run && dlg.open; },
        isBusy: function () { return busy; },
        setBusy: function (on) { busy = on; pay.disabled = on; pay.textContent = on ? 'Saving…' : 'Save Card'; },
        setError: setError,
        onPaid: function () {
          show('<h2 id="paydlg-title">Saving Your Card…</h2><p class="loading" role="status"><span class="spin" aria-hidden="true"></span>Confirming With Stripe…</p>');
          busy = true;
          post({ op: 'card_saved', cs: cs }).catch(function () { return {}; }).then(function () { busy = false; location.assign(location.pathname + '?card=1'); });
        },
      });
    }).catch(function () { setError('Something Went Wrong. Please Try Again.'); });
  });
})();
</script>`;

export async function loader({ request }: LoaderFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  { const gated = gatePage(request); if (gated) return gated; }
  const customer = await currentCustomer(db, request);
  if (!customer) return see(`/sign-in?return_to=${encodeURIComponent(PATH)}`);
  const q = new URL(request.url).searchParams;
  const ok = q.get("card") ? "Card saved. Your plan renews on it from now on." : undefined;
  return htmlResponse(await page(customer.id, ok ? { ok } : undefined));
}

export async function action({ request }: ActionFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const customer = await currentCustomer(db, request);
  if (!customer) return see(`/sign-in?return_to=${encodeURIComponent(PATH)}`);
  const fd = await request.formData();
  const op = String(fd.get("op") || "");
  const asJson = wantsJson(request);
  const fail = async (error: string, status = 400) => (asJson ? json({ error }, status) : htmlResponse(await page(customer.id, { error }), status));
  const done = async (ok: string) => (asJson ? json({ ok }) : htmlResponse(await page(customer.id, { ok })));
  const api = billingStripe();
  const s = await planOf(customer.id);
  if (!api || !s) return fail("You don't have a plan to manage. Questions? Email Support@cardbit.com.", 409);
  try {
    if (op === "cancel") {
      const c = await requestCancel(db, customer.id, cancelAtProcessor);
      await sendPlanCanceledEmail(db, c.id);
      return done("Renewal canceled. You won't be charged again, and your perks last until the end of this month.");
    }
    if (op === "resume") {
      await resumeRenewal(db, api.stripe, s);
      return done("Renewal is back on. Your plan renews as normal.");
    }
    if (op === "switch") {
      const tier = tierById(fd.get("tier"));
      if (!tier) return fail("Choose a plan.");
      const r = await changePlanAtRenewal(api.stripe, api.config, s, tier);
      if (r === "unchanged") return done(`You're already set to renew on ${tier.name}.`);
      if (r === "undone") return done(`Plan switch canceled. You'll stay on ${tier.name}.`);
      return done(`Done. ${tier.name} starts at your next renewal, at ${usd(tier.cents)} a month.`);
    }
    if (op === "card") {
      if (!api.config.publishableKey) return fail("Card changes are unavailable right now. Email Support@cardbit.com.", 503);
      const r = await startCardUpdate(api.stripe, s, `${siteOrigin()}${PATH}?card=1`);
      return json({ clientSecret: r.clientSecret });
    }
    if (op === "card_saved") {
      const cs = String(fd.get("cs") || "");
      if (!/^cs_(live|test)_[A-Za-z0-9]+$/.test(cs)) return fail("Couldn't confirm the card.");
      const r = await finishCardUpdate(api.stripe, api.config, cs, customer.id);
      return r === "card_updated" ? done("Card saved.") : fail("Couldn't confirm the card yet. Refresh in a moment.", 409);
    }
    return fail("Choose an option.");
  } catch (e) {
    if (e instanceof SubscriptionError) return fail(e.message, 409);
    console.error("[site] manage pass failed", op, (e as Error).message);
    return fail("Something went wrong at our payment processor. Please try again.", 502);
  }
}
