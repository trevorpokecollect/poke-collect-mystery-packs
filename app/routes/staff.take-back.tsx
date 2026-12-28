// Staff: close a list of accounts and take their vault cards back to inventory. Same gate as the Fraud Review page
// (SITE_STAFF_EMAILS + a sign-in from the last 12 hours). Check The List shows what would happen and changes nothing;
// Close needs the number of accounts typed in. Rules: app/site/core/take-back.server.ts.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { currentStaffCandidate } from "../site/core/auth.server";
import { esc } from "../site/core/simple-page";
import { FAVICON_TAGS } from "../site/core/favicon";
import { TAKE_BACK_MAX, parseIds, takeBackMany, takeBackPreview, type TakeBackRow } from "../site/core/take-back.server";
import { notFound, sameOrigin, staffUser } from "../site/shipping/staff.server";

const resolve = (r: Request) => currentStaffCandidate(prisma, r);
const num = (n: number) => n.toLocaleString("en-US");
const plural = (n: number, one: string) => `${num(n)} ${one}${n === 1 ? "" : "s"}`;
const HEADERS = { "Cache-Control": "no-store", "X-Frame-Options": "DENY", "Referrer-Policy": "same-origin" };

const page = (body: string) =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8">${FAVICON_TAGS}<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Close Accounts · cardbit</title>
<style>*{box-sizing:border-box}body{font:15px/1.45 system-ui,sans-serif;margin:0;background:#FAF8F3;color:#17213B}main{max-width:1100px;margin:0 auto;padding:16px}h1{margin:8px 0}table{width:100%;border-collapse:collapse;background:#fff;margin:12px 0 28px}td,th{padding:10px;border-bottom:1px solid #e6e2d8;text-align:left;vertical-align:top;overflow-wrap:anywhere}textarea,input{font:inherit;width:100%;padding:10px;border:1px solid #bbb5a6;border-radius:8px;background:#fff;color:inherit}textarea{min-height:150px;font-family:ui-monospace,monospace;font-size:13px}label{display:block;font-weight:600;margin:12px 0 4px}button{font:inherit;border:0;border-radius:8px;padding:11px 16px;margin:12px 8px 0 0;background:#4057F5;color:#fff;cursor:pointer}button.ghost{background:#e9ecff;color:#17213B}button.danger{background:#b3261e}.card{background:#fff;padding:14px 16px;border-radius:12px;margin:12px 0}.tag{display:inline-block;padding:2px 8px;border-radius:99px;background:#1b7f4b22;color:#14603a}.tag.red{background:#b3261e22;color:#b3261e}.msg{background:#e9ecff;padding:10px;border-radius:8px}nav a{margin-right:14px}@media(max-width:700px){td,th{display:block;border:0;padding:6px 10px}thead{display:none}tr{border-bottom:1px solid #e6e2d8;display:block}}</style></head>
<body><main><nav><a href="/staff/review">Fraud Review</a><a href="/staff/community">Community Desk</a><a href="/staff/stock">Stock</a></nav><h1>Close Accounts And Take Cards Back</h1>${body}</main></body></html>`,
    { headers: { ...HEADERS, "Content-Type": "text/html; charset=utf-8" } },
  );

const listForm = (ids: string[] = [], reason = "") => `<form method="post" class="card"><p>For accounts that broke the one account per person rule. Every card in the vault goes back to inventory, open trade offers are cancelled, and the account closes. Freeze each account and refund its payments first: an account that isn't frozen, or still has a payment, is skipped.</p>
<label for="ids">Account IDs, One Per Line (Up To ${TAKE_BACK_MAX})</label><textarea id="ids" name="ids" required>${esc(ids.join("\n"))}</textarea>
<label for="reason">Reason (Staff Only)</label><input id="reason" name="reason" required minlength="3" maxlength="300" value="${esc(reason)}">
<button name="intent" value="check">Check The List</button></form>`;

const cell = (v: string | number) => {
  const s = String(v);
  return `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`;
};
/** One line per card (and one for an account with none), so there's a record to put a genuine customer right. */
export const takeBackCsv = (rows: TakeBackRow[]) =>
  [
    ["Account ID", "Email", "Joined (UTC)", "Status", "Cardbits Balance", "Card ID", "Card", "Condition", "Sell Back Offer (Cardbits)"],
    ...rows.flatMap((r) => (r.cards.length ? r.cards : [{ id: "", title: "", condition: "", offer: null }]).map((c) => [r.id, r.email, r.createdAt ?? "", r.blocked ?? "Ready", r.balance, c.id, c.title, c.condition, c.offer ?? ""])),
  ].map((l) => l.map(cell).join(",")).join("\r\n");

export async function loader({ request }: LoaderFunctionArgs) {
  if (!(await staffUser(request, resolve))) return notFound();
  return page(listForm());
}

export async function action({ request }: ActionFunctionArgs) {
  const staff = await staffUser(request, resolve);
  if (!staff) return notFound();
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const fd = await request.formData();
  const intent = String(fd.get("intent") || "");
  const ids = parseIds(fd.get("ids"));
  const reason = String(fd.get("reason") || "").trim().slice(0, 300);
  const say = (m: string) => `<p class="msg" role="status">${m}</p>`;
  if (!ids.length) return page(say("Paste at least one account ID.") + listForm([], reason));
  if (ids.length > TAKE_BACK_MAX) return page(say(`That's ${num(ids.length)} accounts. Do up to ${TAKE_BACK_MAX} at a time.`) + listForm([], reason));
  if (reason.length < 3) return page(say("Add a reason.") + listForm(ids));
  const hidden = (list: string[]) => `<input type="hidden" name="ids" value="${esc(list.join(" "))}"><input type="hidden" name="reason" value="${esc(reason)}">`;
  const closeForm = (list: string[], label: string) => `<form method="post" class="card">${hidden(list)}<label for="count">Type ${list.length} To Confirm</label><input id="count" name="count" inputmode="numeric" autocomplete="off" required><button class="danger" name="intent" value="close">${label}</button></form>`;

  if (intent === "csv")
    return new Response("\ufeff" + takeBackCsv(await takeBackPreview(prisma, ids)), {
      headers: { ...HEADERS, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="accounts-to-close.csv"' },
    });

  if (intent === "close") {
    if (Number(String(fd.get("count") || "").trim()) !== ids.length) return page(say("The number doesn't match, so nothing was changed.") + closeForm(ids, `Close ${plural(ids.length, "Account")}`));
    const r = await takeBackMany(prisma, staff.email, ids, reason);
    console.info(`[take-back] ${staff.email}: closed ${r.closed}, cards ${r.cards}, skipped ${r.skipped.length}, left ${r.left.length}`);
    return page(
      say(`Closed ${plural(r.closed, "account")}. ${plural(r.cards, "card")} went back to inventory, worth ${num(r.value)} Cardbits at Sell Back offers. ${num(r.skipped.length)} skipped.`) +
        (r.left.length ? `<h2>${plural(r.left.length, "Account")} Still To Do</h2>${closeForm(r.left, "Continue")}` : "") +
        (r.skipped.length ? `<h2>Skipped</h2><table><thead><tr><th>Account</th><th>Why</th></tr></thead><tbody>${r.skipped.map((s) => `<tr><td>${esc(s.id)}</td><td>${esc(s.why)}</td></tr>`).join("")}</tbody></table>` : "") +
        (r.left.length ? "" : listForm([], "")),
    );
  }

  const rows = await takeBackPreview(prisma, ids);
  const ready = rows.filter((r) => !r.blocked);
  const cards = ready.reduce((s, r) => s + r.cards.length, 0), value = ready.reduce((s, r) => s + r.value, 0), unpriced = ready.reduce((s, r) => s + r.unpriced, 0);
  return page(
    say(`Nothing has changed yet. ${plural(ready.length, "account")} ready, ${num(rows.length - ready.length)} would be skipped. ${plural(cards, "card")} would go back to inventory, worth ${num(value)} Cardbits at Sell Back offers${unpriced ? ` (${num(unpriced)} with no offer right now)` : ""}.`) +
      `<form method="post">${hidden(ids)}<button class="ghost" name="intent" value="csv">Download This List</button></form>` +
      (ready.length ? closeForm(ready.map((r) => r.id), `Close ${plural(ready.length, "Account")} And Take ${plural(cards, "Card")} Back`) : "") +
      `<table><thead><tr><th>Account</th><th>Status</th><th>Cards</th><th>Value</th></tr></thead><tbody>${[...rows]
        .sort((a, b) => Number(!!b.blocked) - Number(!!a.blocked))
        .map((r) => `<tr><td><strong>${esc(r.email || r.id)}</strong><br><small>${esc(r.id)}</small></td><td><span class="tag${r.blocked ? " red" : ""}">${esc(r.blocked ?? "Ready")}</span></td><td><small>${r.cards.map((c) => esc(c.title)).join("<br>") || "None"}</small></td><td>${num(r.value)}</td></tr>`)
        .join("")}</tbody></table>` +
      listForm(ids, reason),
  );
}
