// Delete Account (standalone site + iPhone app). 404 unless CARDBIT_SITE=on. Signed-out visitors go to sign-in.
// Rules: app/site/core/self-delete.server.ts.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { SESSION_COOKIE, currentCustomer, setCookie } from "../site/core/auth.server";
import { esc, htmlResponse, simplePage } from "../site/core/simple-page";
import { SelfDeleteError, deleteSummary, selfDeleteAccount } from "../site/core/self-delete.server";
import { unsubscribeAddress } from "../site/marketing/klaviyo.server";
import { cancelAtProcessor } from "../site/payments/stripe-subscriptions.server";
import { sendPlanCanceledEmail } from "../site/play/plan-emails.server";
import { currentSubscription, requestCancel } from "../site/play/subscriptions.server";
import { gateApi, gatePage } from "../site/waitlist/gate.server";

const on = () => process.env.CARDBIT_SITE === "on";
const PATH = "/account/delete";
const num = (n: number) => n.toLocaleString("en-US");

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

async function page(customerId: string, error?: string) {
  const s = await deleteSummary(db, customerId);
  const sub = await currentSubscription(db, customerId);
  const msg = error ? `<p class="err" role="alert">${esc(error)}</p>` : "";
  const blocked = s.shipping > 0;
  return simplePage(
    "Delete Account",
    `<style>.chk{display:flex;gap:8px;align-items:flex-start;font-weight:400}.chk input{width:auto;margin-top:4px;min-height:0}
     .warn{background:transparent;color:var(--err);border:2px solid var(--err)}ul.lose{margin:8px 0 0;padding-left:20px;color:#d3dbe0}</style>
     <h1>Delete Account</h1><p class="sub">This permanently deletes your Cardbit account. It can't be undone.</p>${msg}
     <div class="sum"><span>Cardbits Balance</span><b>${num(s.balance)}</b></div>
     <div class="sum"><span>Cards in My Vault</span><b>${num(s.vaulted)}</b></div>
     ${s.shipping ? `<div class="sum"><span>Cards Being Packed to Ship</span><b>${num(s.shipping)}</b></div>` : ""}
     ${sub ? `<div class="sum"><span>Pack Pass</span><b>Stops Renewing</b></div>` : ""}
     <p style="margin:16px 0 4px;font-weight:700">When you delete your account:</p>
     <ul class="lose"><li>Unused Cardbits are forfeited and can't be refunded.</li>
     <li>Cards still in My Vault go back to Cardbit's stock. <a href="/account">Ship or Sell Back</a> anything you want to keep first.</li>
     ${sub ? "<li>Your Pack Pass stops renewing.</li>" : ""}
     <li>Cardbit's marketing emails and texts stop.</li>
     <li>Your name, email, phone and chat messages are erased. Order and payment records are kept as the law requires (see our <a href="/policies#privacy-policy">Privacy Policy</a>).</li></ul>
     ${blocked ? `<p class="err" role="status">Your shipment is being packed. You can delete your account once it's on its way.</p>` : `
     <form method="post">
       ${s.vaulted ? `<label class="chk"><input type="checkbox" name="give_up" value="yes" required> I give up the ${num(s.vaulted)} card${s.vaulted === 1 ? "" : "s"} in My Vault.</label>` : ""}
       <label for="confirm">Type DELETE to Confirm</label><input id="confirm" name="confirm" autocomplete="off" autocapitalize="characters" spellcheck="false" required>
       <button class="btn warn" name="op" value="delete">Delete My Account</button></form>`}
     <p class="fine" style="margin-top:18px">Just need a break instead? Try <a href="/account/limits">Limits &amp; Breaks</a>. Questions: <a href="mailto:Support@cardbit.com">Support@cardbit.com</a></p>`,
    "",
    { back: "/account" },
  );
}

const donePage = () =>
  simplePage(
    "Account Deleted",
    `<h1>Account Deleted</h1><p class="sub">Your Cardbit account has been deleted. Thanks for collecting with us.</p><a class="btn" href="/">Back to Cardbit</a>`,
    "",
    { back: false },
  );

export async function loader({ request }: LoaderFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  { const gated = gatePage(request); if (gated) return gated; }
  if (new URL(request.url).searchParams.get("done") === "1") return htmlResponse(donePage());
  const customer = await currentCustomer(db, request);
  if (!customer) return new Response(null, { status: 303, headers: { Location: `/sign-in?return_to=${encodeURIComponent(PATH)}` } });
  return htmlResponse(await page(customer.id));
}

export async function action({ request }: ActionFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const customer = await currentCustomer(db, request);
  if (!customer) return new Response(null, { status: 303, headers: { Location: `/sign-in?return_to=${encodeURIComponent(PATH)}` } });
  const fd = await request.formData();
  try {
    await selfDeleteAccount(db, customer, { confirm: fd.get("confirm"), giveUpCards: fd.get("give_up") === "yes" }, {
      cancelPlan: async (id) => {
        const sub = await currentSubscription(db, id);
        if (!sub) return;
        if (sub.provider === "comp") {
          await db.siteSubscription.update({ where: { id: sub.id }, data: { status: "CANCELED", canceledAt: new Date(), cancelReason: "account_deleted" } });
          return;
        }
        try {
          await requestCancel(db, id, cancelAtProcessor, "account_deleted");
        } catch (e) {
          console.error("[site] self-delete: plan cancel failed", id, (e as Error).message);
          throw new SelfDeleteError("We couldn't stop your Pack Pass renewal just now. Try again in a minute, or email Support@cardbit.com.");
        }
        await sendPlanCanceledEmail(db, sub.id).catch(() => undefined);
      },
      unsubscribe: (email) => unsubscribeAddress({ db }, email),
    });
  } catch (e) {
    if (e instanceof SelfDeleteError) return htmlResponse(await page(customer.id, e.message), 400);
    throw e;
  }
  const headers = new Headers({ Location: `${PATH}?done=1`, "Cache-Control": "no-store" });
  headers.append("Set-Cookie", setCookie(SESSION_COOKIE, "", 0));
  return new Response(null, { status: 303, headers });
}
