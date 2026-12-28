// Staff community desk (Dec 1 2026): look up a collector by email or username, clear (and lock) a username, and review
// or undo trades. Same staff gate as the shipping desk (SITE_STAFF_EMAILS + a sign-in from the last 12 hours).
// Card Broker can do the same over /internal/site-social. Also: Discord pulls feed status + Send Test Post.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { currentStaffCandidate } from "../site/core/auth.server";
import { esc } from "../site/core/simple-page";
import { notFound, sameOrigin, staffUser } from "../site/shipping/staff.server";
import { SocialError } from "../site/engage/social/friends.server";
import { feedStats, sendTestPost } from "../site/community/discord.server";
import { staffDecideTrade, staffLookup, staffResetUsername, staffTrades, staffUndoTrade, staffUnlockUsername } from "../site/engage/social/staff-desk.server";
import { FAVICON_TAGS } from "../site/core/favicon";
import { SEASON, isSeasonMode, loadSeasonMode, seasonActive, setSeasonMode } from "../site/core/season.server";

const resolve = (r: Request) => currentStaffCandidate(prisma, r);
const ct = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const html = (body: string) =>
  new Response(body, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY", "Referrer-Policy": "same-origin" } });
const back = (msg: string, q = "") => new Response(null, { status: 303, headers: { Location: `/staff/community?msg=${encodeURIComponent(msg)}${q ? "&q=" + encodeURIComponent(q) : ""}` } });

export async function loader({ request }: LoaderFunctionArgs) {
  const staff = await staffUser(request, resolve);
  if (!staff) return notFound();
  const url = new URL(request.url);
  const msg = url.searchParams.get("msg");
  const q = (url.searchParams.get("q") || "").slice(0, 120);
  const [who, trades, waiting, feed, seasonMode] = await Promise.all([q ? staffLookup(prisma, q) : null, staffTrades(prisma, { q, limit: 100 }), staffTrades(prisma, { status: "review", limit: 100 }), feedStats(prisma), loadSeasonMode(prisma)]);
  const form = (fields: Record<string, string>, label: string, cls = "", extra = "") =>
    `<form method="post">${Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`).join("")}${extra}<button class="${cls}">${label}</button></form>`;
  const person = who
    ? `<section class="card"><h2>${esc(who.shown)} <small>${esc(who.email)}</small></h2>
<p>Username: <b>${esc(who.username ?? "(none, shows " + who.shown + ")")}</b>${who.locked ? ' <span class="tag red">Locked</span>' : ""} · Profile ${who.profilePublic ? "public" : "private"} · ${who.friends} friends · ${who.tradesCompleted} completed trades · blocked ${who.blockedThem}× by others</p>
<div class="acts">${form({ intent: "reset", id: who.id, q }, "Clear Username")}${form({ intent: "reset_lock", id: who.id, q }, "Clear and Lock", "danger")}${who.locked ? form({ intent: "unlock", id: who.id, q }, "Unlock", "ghost") : ""}</div>
<h3>Username History</h3><table><tbody>${who.changes.map((c) => `<tr><td>${ct(c.at)}</td><td>${esc(c.from ?? "—")} → ${esc(c.to ?? "—")}</td><td><small>${esc(c.by)}</small></td></tr>`).join("") || '<tr><td class="empty">No changes.</td></tr>'}</tbody></table></section>`
    : q ? `<p class="msg">No collector matches “${esc(q)}”. Trades below are filtered by it.</p>` : "";
  const cards = (list: { title: string; status: string }[]) => list.map((c) => `${esc(c.title)} <small>(${esc(c.status)})</small>`).join("<br>");
  const rows = trades.map((t) => `<tr><td>${ct(t.createdAt)}<br><small>${esc(t.id)}</small></td><td><b>${esc(t.from.username ?? "")}</b><br><small>${esc(t.from.email ?? "")}</small><br>${cards(t.from.cards)}</td><td><b>${esc(t.to.username ?? "")}</b><br><small>${esc(t.to.email ?? "")}</small><br>${cards(t.to.cards)}</td><td><span class="tag">${esc(t.status)}</span>${t.reason ? `<br><small>${esc(t.reason)}</small>` : ""}${t.decidedAt ? `<br><small>${ct(t.decidedAt)}</small>` : ""}</td><td>${t.status === "completed" ? form({ intent: "undo", id: t.id, q }, "Undo Trade", "danger", '<input name="reason" placeholder="Reason" required maxlength="200">') : ""}</td></tr>`).join("");
  const waitRows = waiting.map((t) => `<tr><td>${ct(t.decidedAt ?? t.createdAt)}<br><small>${esc(t.reason ?? "")}</small></td><td><b>${esc(t.from.username ?? "")}</b><br><small>${esc(t.from.email ?? "")}</small><br>${cards(t.from.cards)}</td><td><b>${esc(t.to.username ?? "")}</b><br><small>${esc(t.to.email ?? "")}</small><br>${cards(t.to.cards)}</td><td>${form({ intent: "trade_approve", id: t.id, q }, "Approve Trade")}${form({ intent: "trade_decline", id: t.id, q }, "Decline", "danger", '<input name="reason" placeholder="Reason (staff only)" aria-label="Reason" maxlength="200">')}</td></tr>`).join("");
  const mode = process.env.SITE_TRADE_CHECK;
  const tradeCheck = `<section id="trade-check"><h2>Trades Waiting For You${waiting.length ? ` (${waiting.length})` : ""}</h2>
<p>${mode === "on" ? '<span class="tag">On</span>' : mode === "staff" ? '<span class="tag">Staff Preview</span>' : '<span class="tag red">Off</span>'} When a collector keeps getting far more cards than they give, from many different people, the next trade like that waits here. No card has moved yet. Approve swaps the cards now; Decline leaves everything where it is. Both collectors are told either way. To act on an account, use <a href="/staff/review">Fraud Review</a>.</p>
<table><thead><tr><th>Accepted (CT)</th><th>Offered By (Gives)</th><th>Accepted By (Gives)</th><th></th></tr></thead><tbody>${waitRows || '<tr><td colspan="4" class="empty">Nothing is waiting.</td></tr>'}</tbody></table></section>`;
  const discord = `<section class="card" id="discord-feed"><h2>Discord Pulls Feed</h2>
<p>${feed.configured ? '<span class="tag">On</span>' : '<span class="tag red">Off</span>'} Posts ${esc(feed.tiers.join(" and "))} pulls from paid openings to #pulls-showcase, only for collectors who linked Discord and chose Share My Big Pulls. Demo openings never post.</p>
<p>Linked Discord: <b>${feed.linked}</b> · Sharing pulls: <b>${feed.sharing}</b> · Posted: <b>${feed.posted}</b>${feed.lastPostAt ? ` (last ${ct(feed.lastPostAt.toISOString())})` : ""} · Failed: <b>${feed.failed}</b>${feed.lastFail ? ` (last ${ct(feed.lastFail.at.toISOString())}: ${esc(feed.lastFail.error ?? "")})` : ""}</p>
${feed.configured ? form({ intent: "discord_test", q }, "Send Test Post", "ghost") + '<p class="empty">Posts a message marked “Test post, no card awarded” in #pulls-showcase. Nothing is recorded or awarded.</p>' : ""}</section>`;
  // Seasonal theme switch (Dec 5 2026). Auto = on Dec 1 to Jan 5 (Central time). SITE_SEASON=off in Railway overrides everything.
  const seasonLive = seasonActive(seasonMode);
  const dateCt = (ms: number) => new Date(ms).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric" });
  const seasonBtn = (mode: string, label: string) => form({ intent: "season", mode, q }, label + (seasonMode === mode ? " ✓" : ""), seasonMode === mode ? "" : "ghost");
  const season = `<section class="card" id="season"><h2>${SEASON.name} Theme</h2>
<p>${seasonLive ? '<span class="tag">Showing</span>' : '<span class="tag red">Hidden</span>'} Snowfall on the home banners (fireworks from Dec 26 once the New Year Countdown is on), the Winter Scarf frame around avatars without a Pack Pass frame, and the Snowball, Cozy and Brr emotes. Nothing here changes odds, prices, Cardbits, XP, Sparks or the Leaderboard.</p>
<p>Mode: <b>${seasonMode === "auto" ? "Auto" : seasonMode === "on" ? "On" : "Off"}</b>. Auto shows it from ${dateCt(SEASON.startUtc)} until ${dateCt(SEASON.endUtc - 1)} (end of day, Central time). Changes reach every visitor within about 30 seconds (they see it on their next page load).${process.env.SITE_SEASON === "off" ? " <b>SITE_SEASON=off is set in Railway, so it stays hidden whatever the mode.</b>" : ""}</p>
<div class="acts">${seasonBtn("auto", "Auto")}${seasonBtn("on", "On Now")}${seasonBtn("off", "Off Now")}</div></section>`;
  return html(`<!doctype html><html lang="en"><head><meta charset="utf-8">${FAVICON_TAGS}<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Community Desk · cardbit</title>
<style>body{font:15px/1.45 system-ui,sans-serif;margin:0;background:#FAF8F3;color:#17213B}main{max-width:1150px;margin:0 auto;padding:16px}h1{margin:8px 0}table{width:100%;border-collapse:collapse;background:#fff;margin:12px 0 28px}td,th{padding:10px;border-bottom:1px solid #e6e2d8;text-align:left;vertical-align:top}.acts form,td form{display:inline-flex;gap:6px;margin:0 6px 6px 0}button{font:inherit;border:0;border-radius:8px;padding:8px 12px;background:#4057F5;color:#fff;cursor:pointer}button.ghost{background:#e9ecff;color:#17213B}button.danger{background:#b3261e}input{font:inherit;padding:7px 10px;border:1px solid #ccc;border-radius:8px}.tag{display:inline-block;padding:2px 8px;border-radius:99px;background:#FFB65C33}.tag.red{background:#b3261e22;color:#b3261e}.msg{background:#e9ecff;padding:10px;border-radius:8px}.card{background:#fff;padding:14px 16px;border-radius:12px;margin:12px 0}.card h2 small{font-weight:400;color:#555}.empty{color:#666}nav a{margin-right:14px}@media(max-width:700px){td,th{display:block;border:0}tr{border-bottom:1px solid #e6e2d8;display:block}}</style></head>
<body><main><nav><a href="/staff/shipping">Shipping Desk</a><a href="/staff/review">Fraud Review</a><a href="/staff/stock">Stock</a></nav><h1>Community Desk</h1>
${msg ? `<p class="msg" role="status">${esc(msg)}</p>` : ""}
<p>Clear a username that breaks the rules (the collector goes back to their “Collector XXXX” name; Lock stops them picking a new one). Undo a trade for fraud or a mistake: the cards go back to their original vaults, but only while every card is still in its new owner’s vault. Customers are notified.</p>
<form method="get"><input name="q" value="${esc(q)}" placeholder="Email or username" aria-label="Email or username"> <button>Look Up</button></form>
${person}
${tradeCheck}
${season}
${discord}
<h2>Trades${q ? " for “" + esc(q) + "”" : ""}</h2><table><thead><tr><th>When (CT)</th><th>Offered By (Gives)</th><th>Accepted By (Gives)</th><th>Status</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="empty">No trades yet.</td></tr>'}</tbody></table>
</main></body></html>`);
}

export async function action({ request }: ActionFunctionArgs) {
  const staff = await staffUser(request, resolve);
  if (!staff) return notFound();
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const fd = await request.formData();
  const intent = String(fd.get("intent") || "");
  const id = String(fd.get("id") || "").slice(0, 64);
  const q = String(fd.get("q") || "").slice(0, 120);
  try {
    if (intent === "reset" || intent === "reset_lock") {
      await staffResetUsername(prisma, staff.email, id, intent === "reset_lock");
      return back(intent === "reset_lock" ? "Username cleared and locked." : "Username cleared.", q);
    }
    if (intent === "unlock") { await staffUnlockUsername(prisma, staff.email, id); return back("Username unlocked.", q); }
    if (intent === "season") {
      const mode = String(fd.get("mode") || "");
      if (!isSeasonMode(mode)) return back("Pick Auto, On or Off.", q);
      const r = await setSeasonMode(prisma, mode);
      console.log(`[season] ${staff.email} set the ${SEASON.name} Theme to ${mode}`);
      return back(`${SEASON.name} Theme set to ${mode === "auto" ? "Auto" : mode === "on" ? "On" : "Off"} (${r.on ? "showing" : "hidden"}).`, q);
    }
    if (intent === "discord_test") { const r = await sendTestPost(); return back(r.detail, q); }
    if (intent === "trade_approve" || intent === "trade_decline") {
      const r = await staffDecideTrade(prisma, staff.email, id, intent === "trade_approve" ? "approve" : "decline", fd.get("reason"));
      return back(r.status === "completed" ? "Trade approved. The cards have swapped and both collectors were notified." : "Trade declined. No cards moved and both collectors were notified.", q);
    }
    if (intent === "undo") { await staffUndoTrade(prisma, staff.email, id, fd.get("reason")); return back("Trade undone. Both collectors were notified.", q); }
  } catch (e) {
    if (e instanceof SocialError) return back(e.message, q);
    throw e;
  }
  return back("Nothing changed.", q);
}
