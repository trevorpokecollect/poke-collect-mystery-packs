// GET /api/events: F11 live/upcoming events (Double XP, Double Sparks) and Limited packs, for the site banner and badges.
// Public (no customer data). app/site/engage/events.server.ts
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { json, siteOn } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { memo } from "../site/core/memo.server";
import { eventsView } from "../site/engage/events.server";
import { doorRewardAt, holidaySettings, megaOpen, openDoorsOn } from "../site/promos/holiday.server";
import { cardbitDay } from "../lib/cardbit-levels";
import { daysTo2027, newYearLive, newYearMode, previewDay } from "../site/promos/new-year-mode";
import { buildBotLive, buildBotMode, previewParts } from "../site/promos/build-bot-mode";
import { isTestEmail } from "../site/core/test-accounts.server";
import { NEW_PACKS, freshPacks } from "../site/engage/new-packs";
import { currentCustomer } from "../site/core/auth.server";
import { loadStaffPreviewStarts, staffPreviewAt } from "../site/engage/staff-preview.server";
import { barsPaused } from "../site/engage/bars-pause.server";

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  // Public and the same for everyone: shared for 15 s per copy of the site (launch load, Dec 4 2026). `now` stays live.
  const now = new Date();
  const { events, limited, holiday, fresh } = await memo("events", { ttlMs: 15_000, maxStaleMs: 60_000 }, async () => {
    const at = new Date();
    const [events, packs, hs, onSale] = await Promise.all([
      eventsView(db, at),
      db.sitePack.findMany({ where: { active: true, limitedUntil: { gt: at } }, select: { id: true, limitedUntil: true, limitedLabel: true } }),
      holidaySettings(db),
      db.sitePack.findMany({ where: { active: true, id: { in: Object.keys(NEW_PACKS) } }, select: { id: true } }),
    ]);
    // Holiday events (Dec 7-25): today's Advent door for the site bar when no deal is live.
    const door = hs.advent ? openDoorsOn(cardbitDay(at)).today : null;
    return { events, limited: packs.map((p) => ({ id: p.id, label: p.limitedLabel || "Limited", until: p.limitedUntil!.toISOString() })), holiday: door ? { door, mega: hs.mega && megaOpen(at), entries: hs.mega ? doorRewardAt(hs.level, door, at).entries ?? 0 : 0 } : null, fresh: freshPacks(onSale, at) };
  });
  // Staff preview (Trevor, Dec 16 2026): a signed-in staff account sees tonight's events as already live (startsAt = now)
  // from noon CT until 6 PM. Only requests that carry a session cookie are looked up; everyone else gets the shared list.
  let shown = events;
  // New Year Countdown ribbon (Dec 26 - Jan 1). Before it opens, only a staff account on a device that opened the
  // /new-year preview gets it, for the day being previewed (it stands in for the Holiday ribbon there).
  let countdown = newYearLive(now.getTime()) ? { left: daysTo2027(now.getTime()) } : null, hol = holiday;
  const pv = countdown || newYearMode() === "off" ? null : previewDay(request.headers.get("cookie"));
  // Build-A-BitBot ribbon (Jan 2 - 28 2027), the same way: live for everyone, or a staff device previewing it.
  let buildBot = buildBotLive(now.getTime());
  const botPv = !buildBot && buildBotMode() !== "off" && previewParts(request.headers.get("cookie")) != null;
  if (/(^|;\s*)cb_site=/.test(request.headers.get("cookie") || "")) {
    const c = await currentCustomer(db, request).catch(() => null);
    if (pv != null && isTestEmail(c?.email)) { countdown = { left: pv }; hol = null; }
    if (botPv && isTestEmail(c?.email)) { buildBot = true; countdown = null; hol = null; }
    if (c) await loadStaffPreviewStarts(db, now);
    const at = staffPreviewAt(c?.email, now);
    if (at) {
      const rows = await eventsView(db, at).catch(() => []);
      const ids = new Set(rows.map((e) => e.id));
      // Events live now that end before the preview time stay live for staff too (Dec 17 2026).
      shown = [...rows.map((e) => (Date.parse(e.startsAt) <= at.getTime() && Date.parse(e.startsAt) > now.getTime() ? { ...e, live: true, startsAt: now.toISOString() } : e)), ...events.filter((e) => !ids.has(e.id))];
    }
  }
  return json({ now: now.toISOString(), barsPaused: await barsPaused(db), events: shown, limited, holiday: hol, countdown, buildBot, fresh: fresh.filter((f) => Date.parse(f.until) > now.getTime()) });
}
