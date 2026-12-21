// Staff list of automatic Mail Day photos (Dec 15 2026). Every photo the support inbox matched, paid and posted on
// /hits, newest first, with Hide / Show. Hiding takes the photo off /hits at once; it never takes the Cardbits back
// (use Adjust Balance in Card Broker for that). Same staff gate as the shipping desk.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { currentStaffCandidate } from "../site/core/auth.server";
import { esc } from "../site/core/simple-page";
import { notFound, sameOrigin, staffUser } from "../site/shipping/staff.server";
import { FAVICON_TAGS } from "../site/core/favicon";
import { rotateMailDayHit, setMailDayHitStatus, slipCode, straightenMailDayHits } from "../site/promos/mailday-auto.server";
import { MAILDAY_BITS } from "../site/promos/mailday";

const resolve = (r: Request) => currentStaffCandidate(prisma, r);
const ct = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const html = (body: string) =>
  new Response(body, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY", "Referrer-Policy": "same-origin" } });

export async function loader({ request }: LoaderFunctionArgs) {
  const staff = await staffUser(request, resolve);
  if (!staff) return notFound();
  const msg = new URL(request.url).searchParams.get("msg");
  const hits = await prisma.siteMailDayHit.findMany({
    orderBy: { createdAt: "desc" },
    take: 60,
    select: { id: true, shipmentId: true, customerId: true, status: true, alt: true, img480: true, fromEmail: true, aiNote: true, hiddenBy: true, hiddenAt: true, createdAt: true },
  });
  const ships = new Map(
    (await prisma.siteShipment.findMany({ where: { id: { in: hits.map((h) => h.shipmentId) } }, select: { id: true, trackingNumber: true, deliveredAt: true, items: { select: { title: true } } } })).map((s) => [s.id, s]),
  );
  const rows = hits.length
    ? hits
        .map((h) => {
          const s = ships.get(h.shipmentId);
          const img = `data:image/webp;base64,${Buffer.from(h.img480).toString("base64")}`;
          const live = h.status === "LIVE";
          return `<tr><td><img src="${img}" alt="${esc(h.alt)}" width="140" height="140"></td>
<td><strong>${esc(h.fromEmail)}</strong><br><small>${ct(h.createdAt)} · +${MAILDAY_BITS} Cardbits paid</small><br><small>Slip ${esc(slipCode(h.shipmentId))} · ${esc(s?.trackingNumber ?? "")}${s?.deliveredAt ? ` · delivered ${ct(s.deliveredAt)}` : ""}</small>
<p>${esc((s?.items ?? []).map((i) => i.title.split(" · ")[0]).join(", "))}</p>${h.aiNote ? `<p><small>AI: ${esc(h.aiNote)}</small></p>` : ""}</td>
<td>${live ? '<span class="tag">On /hits</span>' : `<span class="tag red">Hidden</span><br><small>${esc(h.hiddenBy ?? "")}${h.hiddenAt ? " " + ct(h.hiddenAt) : ""}</small>`}</td>
<td><form method="post"><input type="hidden" name="id" value="${esc(h.id)}"><input type="hidden" name="intent" value="${live ? "hide" : "show"}"><button class="${live ? "danger" : ""}">${live ? "Hide Photo" : "Show Photo"}</button></form>
<form method="post" class="rot"><input type="hidden" name="id" value="${esc(h.id)}"><input type="hidden" name="intent" value="rotate"><button name="deg" value="270" class="ghost" aria-label="Rotate left">⟲ Rotate Left</button><button name="deg" value="90" class="ghost" aria-label="Rotate right">Rotate Right ⟳</button></form></td></tr>`;
        })
        .join("")
    : `<tr><td colspan="4" class="empty">No automatic Mail Day photos yet.</td></tr>`;
  return html(`<!doctype html><html lang="en"><head><meta charset="utf-8">${FAVICON_TAGS}<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Mail Day Photos · cardbit</title>
<style>body{font:15px/1.45 system-ui,sans-serif;margin:0;background:#FAF8F3;color:#17213B}main{max-width:1100px;margin:0 auto;padding:16px}h1{margin:8px 0}table{width:100%;border-collapse:collapse;background:#fff;margin:12px 0 28px}td,th{padding:10px;border-bottom:1px solid #e6e2d8;text-align:left;vertical-align:top}td img{border-radius:10px;display:block}td p{margin:6px 0 0}button{font:inherit;border:0;border-radius:8px;padding:8px 12px;background:#4057F5;color:#fff;cursor:pointer;min-height:40px}button.danger{background:#b3261e}button.ghost{background:#fff;color:#17213B;border:1px solid #c9c3b4}.rot{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap}.bar{display:flex;gap:10px;align-items:center;flex-wrap:wrap}button:focus-visible,a:focus-visible{outline:2px solid #4057F5;outline-offset:2px}.tag{display:inline-block;padding:2px 8px;border-radius:99px;background:#00e6e133}.tag.red{background:#b3261e22;color:#b3261e}.msg{background:#e9ecff;padding:10px;border-radius:8px}.empty{color:#666}nav a{margin-right:14px}@media(max-width:700px){td,th{display:block;border:0}tr{border-bottom:1px solid #e6e2d8;display:block}}</style></head>
<body><main><nav><a href="/staff/shipping">Shipping Desk</a><a href="/staff/review">Fraud Review</a><a href="/hits">Shipped Hits</a></nav><h1>Mail Day Photos</h1>
${msg ? `<p class="msg" role="status">${esc(msg)}</p>` : ""}
<p>Photos the support inbox matched to a delivered shipment on the sender's own account. Each one already got ${MAILDAY_BITS} Bonus Cardbits and a reply, and shows on <a href="/hits">/hits</a>. Hide a photo if the crop shows a name, address or anything else that shouldn't be public. Hiding doesn't take the Cardbits back. New photos are turned upright on their own; if one still shows sideways or upside down, use Rotate Left / Rotate Right.</p>
<form method="post" class="bar"><input type="hidden" name="intent" value="straighten"><button class="ghost">Straighten All With AI</button><small>Checks every photo and turns the ones the AI is sure are sideways (about a minute).</small></form>
<table><thead><tr><th>Photo</th><th>Customer and Shipment</th><th>Status</th><th></th></tr></thead><tbody>${rows}</tbody></table>
</main></body></html>`);
}

export async function action({ request }: ActionFunctionArgs) {
  const staff = await staffUser(request, resolve);
  if (!staff) return notFound();
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const fd = await request.formData();
  const intent = String(fd.get("intent") || "");
  const back = (m: string) => new Response(null, { status: 303, headers: { Location: `/staff/mailday?msg=${encodeURIComponent(m)}` } });
  if (intent === "rotate") {
    const ok = await rotateMailDayHit(prisma, staff.email, String(fd.get("id") || ""), fd.get("deg"));
    return back(ok ? "Photo turned. /hits shows it within a minute." : "Photo not found.");
  }
  if (intent === "straighten") {
    const r = await straightenMailDayHits(prisma, staff.email);
    console.info(`[mailday] straighten by ${staff.email}: ${JSON.stringify(r)}`);
    return back(`Checked ${r.checked} photos: turned ${r.turned}${r.unsure ? `, ${r.unsure} the AI wasn't sure about (left as is)` : ""}.`);
  }
  if (intent !== "hide" && intent !== "show") return new Response(null, { status: 303, headers: { Location: "/staff/mailday" } });
  const ok = await setMailDayHitStatus(prisma, staff.email, String(fd.get("id") || ""), intent === "hide" ? "HIDDEN" : "LIVE");
  console.info(`[mailday] ${intent} ${String(fd.get("id"))} by ${staff.email}`);
  const done = !ok ? "Photo not found." : intent === "hide" ? "Photo hidden from /hits." : "Photo is back on /hits.";
  return new Response(null, { status: 303, headers: { Location: `/staff/mailday?msg=${encodeURIComponent(done)}` } });
}
