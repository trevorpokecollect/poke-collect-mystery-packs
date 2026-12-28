// Staff fraud review for the standalone site: accounts whose top-up was flagged (shipping paused or
// account frozen), with the reasons, and buttons to clear, trust or freeze. Same staff gate as the
// shipping desk (SITE_STAFF_EMAILS + a sign-in from the last 12 hours).
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { currentStaffCandidate } from "../site/core/auth.server";
import { esc } from "../site/core/simple-page";
import { notFound, sameOrigin, staffUser } from "../site/shipping/staff.server";
import { FAVICON_TAGS } from "../site/core/favicon";
import { decideFreePacks, freePackCheckState, freePackChecks, previewFreePackCheck, signupWatchMode, watchRules, type HoldRow } from "../site/promos/signup-watch.server";

const resolve = (r: Request) => currentStaffCandidate(prisma, r);
const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
const ct = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const html = (body: string) =>
  new Response(body, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY", "Referrer-Policy": "same-origin" } });

/** Free Packs Waiting (Dec 28 2026): free Welcome Packs held for a quick check, grouped by the browser they share. */
async function freePacks(staffId: string) {
  const mode = signupWatchMode();
  if (mode === "off") return "";
  const [{ groups, recent }, mine] = await Promise.all([freePackChecks(prisma), freePackCheckState(prisma, staffId)]);
  const rules = watchRules();
  const line = (r: HoldRow, pick: boolean) => `<tr><td>${pick ? `<label><input type="checkbox" name="pack" value="${esc(r.id)}"> <strong>${esc(r.email)}</strong></label>` : `<strong>${esc(r.email)}</strong>`}<br><small>Joined ${ct(r.joined)}</small></td><td><small>${r.reasons.map(esc).join("<br>")}</small></td></tr>`;
  const block = (g: HoldRow[]) => {
    const live = g[0].status === "waiting";
    const head = `<h3>${esc(g[0].browser)} · ${g.length} ${g.length === 1 ? "Account" : "Accounts"}${live ? "" : ' <span class="tag">Not Held, Preview Only</span>'}</h3>`;
    const table = `<table><thead><tr><th>Account</th><th>Why</th></tr></thead><tbody>${g.map((r) => line(r, live)).join("")}</tbody></table>`;
    return live
      ? `<form method="post" class="packs">${head}<p><button type="button" class="ghost" data-all>Check All</button></p>${table}<p><button name="intent" value="pack-release">Release Checked Packs</button> <button class="danger" name="intent" value="pack-decline">Turn Down Checked Packs</button></p></form>`
      : `<details>${head.replace("<h3>", "<summary>").replace("</h3>", "</summary>")}${table}</details>`;
  };
  const done = recent.map((r) => `<tr><td>${esc(r.email)}</td><td>${r.status === "released" ? "Released" : "Turned Down"}</td><td><small>${esc(r.decidedBy || "")}</small></td></tr>`).join("");
  return `<section id="free-packs"><h2>Free Packs Waiting</h2>
<p>${mode === "on" ? "These free Welcome Packs wait because the sign-up looks like part of a batch. Everything else on the account works, and a top-up lets the pack through by itself. Release the ones that look like different people." : "<strong>Preview: nobody is being held.</strong> This lists free packs that would have waited, so you can see how it behaves before it’s turned on."}</p>
${rules.same || rules.pairs.length ? "" : '<p class="msg">No rules are set, so nothing can match.</p>'}
<form method="post"><button class="ghost" name="intent" value="${mine === "preview" ? "pack-preview-off" : "pack-preview-on"}">${mine === "preview" ? "Stop Showing It on My Account" : "Show Me the Customer’s Screen"}</button></form>
${groups.length ? groups.map(block).join("") : '<p class="empty">No free packs are waiting.</p>'}
${done ? `<h3>Latest Decisions</h3><table><thead><tr><th>Account</th><th>Decision</th><th>By</th></tr></thead><tbody>${done}</tbody></table>` : ""}</section>
<script>document.addEventListener("click",function(e){var b=e.target.closest("[data-all]");if(!b)return;var c=[].slice.call(b.form.querySelectorAll("input[name=pack]")),on=c.some(function(x){return !x.checked});c.forEach(function(x){x.checked=on});b.textContent=on?"Uncheck All":"Check All"})</script>`;
}

export async function loader({ request }: LoaderFunctionArgs) {
  const staff = await staffUser(request, resolve);
  if (!staff) return notFound();
  const msg = new URL(request.url).searchParams.get("msg");
  const accounts = await prisma.siteCustomer.findMany({
    where: { OR: [{ riskStatus: "review" }, { frozenAt: { not: null } }] },
    orderBy: { updatedAt: "desc" },
    take: 200,
  });
  const flagged = await prisma.siteTopup.findMany({
    where: { riskLevel: { in: ["elevated", "highest"] } },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  const emails = new Map((await prisma.siteCustomer.findMany({ where: { id: { in: flagged.map((t) => t.customerId) } }, select: { id: true, email: true } })).map((c) => [c.id, c.email]));
  const btn = (id: string, intent: string, label: string, cls = "") =>
    `<form method="post"><input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="intent" value="${intent}"><button class="${cls}">${label}</button></form>`;
  const rows = accounts.length
    ? accounts
        .map(
          (c) => `<tr><td><strong>${esc(c.email)}</strong><br><small>Joined ${ct(c.createdAt)}</small></td>
<td>${c.frozenAt ? '<span class="tag red">Frozen</span>' : '<span class="tag">Shipping Paused</span>'}</td>
<td><small>${esc(c.riskNote || (c.frozenAt ? "Frozen (chargeback or staff)" : ""))}</small></td>
<td class="acts">${btn(c.id, "clear", "Clear")}${btn(c.id, "trust", "Trust Account", "ghost")}${c.frozenAt ? "" : btn(c.id, "freeze", "Freeze", "danger")}</td></tr>`,
        )
        .join("")
    : `<tr><td colspan="4" class="empty">Nothing to review.</td></tr>`;
  const recent = flagged
    .map((t) => {
      const reasons = Array.isArray(t.riskReasons) ? (t.riskReasons as { detail?: string; code: string }[]).map((r) => r.detail || r.code).join("; ") : "";
      return `<tr><td>${ct(t.createdAt)}</td><td>${esc(emails.get(t.customerId) || t.customerId)}</td><td>${usd(t.cents)} ${esc(t.provider)}</td><td>${esc(t.riskLevel || "")}</td><td><small>${esc(reasons)}</small></td><td>${esc(t.status)}</td></tr>`;
    })
    .join("");
  const packs = await freePacks(staff.id);
  return html(`<!doctype html><html lang="en"><head><meta charset="utf-8">${FAVICON_TAGS}<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Fraud Review · cardbit</title>
<style>body{font:15px/1.45 system-ui,sans-serif;margin:0;background:#FAF8F3;color:#17213B}main{max-width:1100px;margin:0 auto;padding:16px}h1{margin:8px 0}table{width:100%;border-collapse:collapse;background:#fff;margin:12px 0 28px}td,th{padding:10px;border-bottom:1px solid #e6e2d8;text-align:left;vertical-align:top}.acts form{display:inline-block;margin:0 6px 6px 0}button{font:inherit;border:0;border-radius:8px;padding:8px 12px;background:#4057F5;color:#fff;cursor:pointer}button.ghost{background:#e9ecff;color:#17213B}button.danger{background:#b3261e}.packs p button{margin:0 6px 8px 0}.tag{display:inline-block;padding:2px 8px;border-radius:99px;background:#FFB65C33}.tag.red{background:#b3261e22;color:#b3261e}.msg{background:#e9ecff;padding:10px;border-radius:8px}.empty{color:#666}h3{margin:20px 0 6px}summary{cursor:pointer;font-weight:700;padding:10px 0}label{cursor:pointer}nav a{margin-right:14px}@media(max-width:700px){td,th{display:block;border:0}tr{border-bottom:1px solid #e6e2d8;display:block}}</style></head>
<body><main><nav><a href="/staff/shipping">Shipping Desk</a><a href="/staff/stock">Stock</a><a href="/staff/take-back">Close Accounts</a></nav><h1>Fraud Review</h1>
${msg ? `<p class="msg" role="status">${esc(msg)}</p>` : ""}
${packs}
<h2>Flagged Accounts</h2>
<p>A flagged Cardbits purchase pauses shipping for that account. The worst cases also freeze it. Clear an account once you're happy it's genuine, or refund the payment in Stripe or Coinflow (that takes the Cardbits back automatically). Trust Account stops automatic reviews for that customer.</p>
<table><thead><tr><th>Account</th><th>Status</th><th>Why</th><th></th></tr></thead><tbody>${rows}</tbody></table>
<h2>Recent Flagged Purchases</h2><table><thead><tr><th>When (CT)</th><th>Customer</th><th>Amount</th><th>Risk</th><th>Signals</th><th>Status</th></tr></thead><tbody>${recent || '<tr><td colspan="6" class="empty">None yet.</td></tr>'}</tbody></table>
</main></body></html>`);
}

export async function action({ request }: ActionFunctionArgs) {
  const staff = await staffUser(request, resolve);
  if (!staff) return notFound();
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const fd = await request.formData();
  const id = String(fd.get("id") || "");
  const intent = String(fd.get("intent") || "");
  if (intent.startsWith("pack-")) {
    let done = "";
    if (intent === "pack-release" || intent === "pack-decline") {
      const n = await decideFreePacks(prisma, fd.getAll("pack").map(String), intent === "pack-release" ? "released" : "declined", staff.email);
      console.info(`[site-review] free packs ${intent} ${n} by ${staff.email}`);
      done = n ? `${n} free ${n === 1 ? "pack" : "packs"} ${intent === "pack-release" ? "released" : "turned down"}.` : "Check at least one waiting pack first.";
    } else if (signupWatchMode() !== "off" && (intent === "pack-preview-on" || intent === "pack-preview-off")) {
      await previewFreePackCheck(prisma, staff.id, intent === "pack-preview-on");
      done = intent === "pack-preview-on" ? "Open the Packs page to see what a customer sees while their free pack waits." : "Your account is back to normal.";
    }
    return new Response(null, { status: 303, headers: { Location: `/staff/review?msg=${encodeURIComponent(done)}#free-packs` } });
  }
  const c = await prisma.siteCustomer.findUnique({ where: { id } });
  if (!c) return new Response(null, { status: 303, headers: { Location: "/staff/review?msg=Account%20not%20found." } });
  const stamp = `${intent} by ${staff.email} ${new Date().toISOString()}`;
  const note = `${c.riskNote ? c.riskNote + " | " : ""}${stamp}`.slice(-1500);
  const data =
    intent === "clear"
      ? { riskStatus: "ok", frozenAt: null, riskNote: note }
      : intent === "trust"
        ? { riskStatus: "trusted", frozenAt: null, riskNote: note }
        : intent === "freeze"
          ? { riskStatus: "review", frozenAt: new Date(), riskNote: note }
          : null;
  if (!data) return new Response(null, { status: 303, headers: { Location: "/staff/review" } });
  await prisma.siteCustomer.update({ where: { id }, data });
  console.info(`[site-review] ${c.email}: ${stamp}`);
  const done = intent === "clear" ? "cleared" : intent === "trust" ? "trusted" : "frozen";
  return new Response(null, { status: 303, headers: { Location: `/staff/review?msg=${encodeURIComponent(`${c.email} ${done}.`)}` } });
}
