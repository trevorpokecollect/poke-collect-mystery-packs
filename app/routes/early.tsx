// Early top-ups (Trevor, Dec 3 2026: "allow people to top up early so they can start ripping immediately on launch").
// While coming-soon mode is on and CARDBIT_EARLY_TOPUP=on, a signed-in collector can see their balance and buy Cardbits
// here. Checkout, the region/VPN checks, limits, the ledger and the Founding Collector bonus are the normal ones; packs,
// the store and every other customer page stay behind the countdown. Once the site is open this page sends people to packs.
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { TOPUP_PACKAGES, balanceOf } from "../site/core/ledger.server";
import { esc, htmlResponse, simplePage } from "../site/core/simple-page";
import { earlyTopupOn, gatePass, previewRedirect } from "../site/waitlist/gate.server";
import { launchAt, launchLabel } from "../site/waitlist/page.server";
import { FOUNDING, foundingView, waitlistOn } from "../site/waitlist/waitlist.server";

const fmt = (n: number) => n.toLocaleString("en-US");
const go = (to: string, status = 302) => new Response(null, { status, headers: { Location: to, "Cache-Control": "no-store" } });

const STYLE = `<style>
.ep-pill{display:block;width:max-content;margin:0 auto 12px;padding:5px 12px;border-radius:999px;background:#00e6e11a;border:1px solid #00e6e155;color:var(--accent);font:800 .78rem 'Cardbit Outfit',system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase}
.ep-bal{display:flex;justify-content:space-between;align-items:center;padding:14px 16px;border-radius:12px;background:#0d1416;border:1px solid #2b4448;margin:0 0 16px}
.ep-bal b{font:800 1.35rem 'Cardbit Outfit',system-ui,sans-serif}
.ep-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.ep-pkg{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:14px 8px;border-radius:12px;border:1px solid #3b4a4e;background:#121b1e;color:var(--ink);text-decoration:none;text-align:center;min-height:44px}
.ep-pkg b{font:800 1.1rem 'Cardbit Outfit',system-ui,sans-serif}.ep-pkg span{color:var(--muted);font-size:.85rem}.ep-pkg em{font-style:normal;color:var(--gold);font-size:.8rem;font-weight:700}
.ep-pkg:hover,.ep-pkg:focus-visible{border-color:var(--accent)}.ep-pkg:active{transform:scale(.98)}
.ep-note{margin:16px 0 0;padding:12px 14px;border-radius:12px;background:#73e6dc12;border:1px solid #73e6dc44;font-size:.92rem}
.ep-note b{color:var(--gold)}
@media (prefers-reduced-motion:reduce){.ep-pkg:active{transform:none}}
</style>`;

export async function loader({ request }: LoaderFunctionArgs) {
  if (process.env.CARDBIT_SITE !== "on") return new Response("Not found", { status: 404 });
  const preview = previewRedirect(request);
  if (preview) return preview;
  if (!waitlistOn()) return go("/packs"); // launched: packs are open
  if (!earlyTopupOn() && !gatePass(request)) return go("/");
  const customer = await currentCustomer(db, request);
  if (!customer) return go(`/sign-in?return_to=${encodeURIComponent("/early")}`, 303);

  const [balance, founding] = await Promise.all([balanceOf(db, customer.id), foundingView(db, customer)]);
  const when = launchAt();
  const opens = when ? `Packs open ${launchLabel(when)}.` : "Packs open soon.";
  const pkgs = Object.entries(TOPUP_PACKAGES)
    .map(([base, p]) => {
      const bonus = p.bonus ? `<em>Includes ${fmt(p.bonus)} Bonus</em>` : "";
      return `<a class="ep-pkg" href="/checkout/cardbits?amount=${base}&amp;return_to=%2Fearly"><b>${fmt(Number(base) + p.bonus)} Cardbits</b><span>$${fmt(p.cents / 100)}</span>${bonus}</a>`;
    })
    .join("");
  let note = "";
  if (founding) {
    note = founding.emailCredited
      ? `<p class="ep-note"><b>Founding Collector.</b> Your founding bonus is unlocked.${founding.smsCredited ? "" : ` Confirm text alerts on your account after launch for the other ${fmt(FOUNDING.sms)} Cardbits.`}</p>`
      : `<p class="ep-note"><b>Founding Collector.</b> Your first top-up unlocks ${fmt(FOUNDING.email)} bonus Cardbits for your email${founding.smsCredited ? "" : `, plus ${fmt(FOUNDING.sms)} more once your phone confirms text alerts`}.</p>`;
  }
  const inner = `<span class="ep-pill">Early Access</span>
    <h1>Top Up Early</h1>
    <p class="sub">${esc(opens)} Add Cardbits now so you can rip the moment we go live.</p>
    <div class="ep-bal" role="status"><span>Your Balance</span><b>${fmt(balance)} Cardbits</b></div>
    <div class="ep-grid">${pkgs}</div>
    ${note}
    <p class="fine" style="margin-top:16px">Signed in as ${esc(customer.email)}. 100 Cardbits = $1. Cardbits purchases are final sale, and purchased Cardbits never expire. Packs, the shop and your Vault open at launch.</p>`;
  return htmlResponse(simplePage("Top Up Early", inner, STYLE, { back: "/" }));
}
