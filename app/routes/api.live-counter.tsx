// GET /api/live-counter: the live pack opening counter (Trevor, Dec 9 2026). { on: false } outside the schedule
// (SITE_LIVE_COUNTER, default 4 PM to midnight Central), else { on: true, today }. Same answer for everyone:
// one read per 15 s per copy of the site. Real openings only; see app/site/engage/live-counter.server.ts.
import db from "../db.server";
import { siteOn } from "../site/store/http.server";
import { memo } from "../site/core/memo.server";
import { counterOn, liveCounter } from "../site/engage/live-counter.server";

export async function loader() {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  const body = counterOn() ? await memo("live-counter", { ttlMs: 15_000, maxStaleMs: 60_000 }, () => liveCounter(db)).catch(() => ({ on: false as const })) : { on: false as const };
  return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=15" } });
}
