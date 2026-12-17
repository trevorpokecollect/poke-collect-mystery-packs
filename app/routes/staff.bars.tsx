// Staff Pause Bars switch (Dec 17 2026): one button that hides every event/promo bar and countdown on cardbit.com
// within ~30 s, with no deploy (app/site/engage/bars-pause.server.ts). Events keep running; only their bars hide.
// Same staff gate as the shipping desk (SITE_STAFF_EMAILS + a sign-in from the last 12 h). Card Broker can do the same
// through site-admin op "bars-set" once its staff API lists that op (today it refuses unknown ops).
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { currentStaffCandidate } from "../site/core/auth.server";
import { esc } from "../site/core/simple-page";
import { notFound, sameOrigin, staffUser } from "../site/shipping/staff.server";
import { FAVICON_TAGS } from "../site/core/favicon";
import { barsStaffView, setBarsPaused } from "../site/engage/bars-pause.server";

const resolve = (r: Request) => currentStaffCandidate(prisma, r);
const ct = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " CT";
const html = (body: string) =>
  new Response(body, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY", "Referrer-Policy": "same-origin" } });

export async function loader({ request }: LoaderFunctionArgs) {
  const staff = await staffUser(request, resolve);
  if (!staff) return notFound();
  const msg = new URL(request.url).searchParams.get("msg");
  const v = await barsStaffView(prisma);
  return html(`<!doctype html><html lang="en"><head><meta charset="utf-8">${FAVICON_TAGS}<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Pause Bars · cardbit</title>
<style>body{font:16px/1.5 system-ui,sans-serif;margin:0;background:#FAF8F3;color:#17213B}main{max-width:640px;margin:0 auto;padding:16px}h1{margin:8px 0}.state{font-size:20px;padding:14px;border-radius:12px;background:#fff;border:1px solid #e6e2d8}.on{color:#b3261e}.off{color:#1b7a3a}button{font:inherit;font-weight:700;border:0;border-radius:10px;padding:14px 18px;width:100%;min-height:52px;background:#b3261e;color:#fff;cursor:pointer;margin-top:14px}button.resume{background:#1b7a3a}button:focus-visible,a:focus-visible{outline:2px solid #4057F5;outline-offset:2px}.msg{background:#e9ecff;padding:10px;border-radius:8px}nav a{margin-right:14px}small{color:#555}</style></head>
<body><main><nav><a href="/staff/shipping">Shipping Desk</a><a href="/staff/stock">Stock</a></nav><h1>Pause Bars</h1>
${msg ? `<p class="msg" role="status">${esc(msg)}</p>` : ""}
<p class="state">Event bars are <strong class="${v.paused ? "on" : "off"}">${v.paused ? "PAUSED (hidden)" : "showing"}</strong>${v.at ? `<br><small>Last changed ${esc(ct(v.at))}</small>` : ""}</p>
<p>Pausing hides the top events/Holiday bar, the Top-Up Bonus, Gold Rush, Slab Invasion and Box Hunt bars, the Slab Invasion home slide, Pack Sale "Left" chips and every countdown, on every page, within about 30 seconds. Events keep running: prices, XP and bonuses don't change. The Daily Giveaway bar stays. No deploy needed.</p>
<form method="post"><input type="hidden" name="paused" value="${v.paused ? "0" : "1"}"><button class="${v.paused ? "resume" : ""}">${v.paused ? "Show Event Bars Again" : "Pause All Event Bars"}</button></form>
</main></body></html>`);
}

export async function action({ request }: ActionFunctionArgs) {
  const staff = await staffUser(request, resolve);
  if (!staff) return notFound();
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const fd = await request.formData();
  const paused = String(fd.get("paused") || "") === "1";
  await setBarsPaused(prisma, staff.email, paused);
  const done = paused ? "Event bars paused. Every page hides them within about 30 seconds." : "Event bars are showing again (within about 30 seconds).";
  return new Response(null, { status: 303, headers: { Location: `/staff/bars?msg=${encodeURIComponent(done)}` } });
}
