// GET /api/recent?limit=12[&hit=1][&today=1][&pack=<id>]: Live Pulls feed for the home page. Revealed, paid (non-demo) pulls only;
// never sealed or unopened packs. Each pull carries the anonymous "Collector XXXX" badge (icon, frame, profile link)
// for public profiles only (Dec 1 2026); private profiles get collector: null. Never emails or real names; value = Cardbits (shown, Dec 4 2026), never retail.
// &big=1 (Dec 26 2026): the chat's big pulls instead (chatPulls: Mythics from the last hour, Epic and Legendary from the last 10 minutes).
// Staff only (Dec 1 2026): &demo=1 with &pack= returns pretend pulls ({ demo: true }) so the pack page's Recent Pulls
// layout can be tested; the page labels them "Demo — no purchase". Everyone else gets the real feed, demo ignored.
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentStaffCandidate } from "../site/core/auth.server";
import { staffUser } from "../site/shipping/staff.server";
import { siteOn } from "../site/store/http.server";
import { memo } from "../site/core/memo.server";
import { biggestHitsToday, chatPulls, demoPackPulls, latestHit, latestMythic, recentPulls } from "../site/store/store.server";
import { potwShoutout } from "../site/engage/pull-of-week.server";

/** Staff check that never redirects: a stale staff sign-in just counts as not staff here. */
async function isStaff(request: Request) {
  try {
    return !!(await staffUser(request, (r) => currentStaffCandidate(db, r)));
  } catch {
    return false;
  }
}

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  const params = new URL(request.url).searchParams;
  // ?mythic=1 (Dec 11 2026): only the newest real Mythic pull from the last 30 minutes, for the site-wide Mythic
  // announcement (public/site/js/cardbit-site-mythic-alert.js, every page). One shared cached read for everyone.
  if (params.get("mythic") === "1") {
    const mythic = await memo("recent/mythic", { ttlMs: 10_000, maxStaleMs: 30_000 }, () => latestMythic(db));
    return new Response(JSON.stringify({ mythic }), { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=10" } });
  }
  const limit = Number(params.get("limit") || 12);
  // F9: ?pack=<id> narrows the feed to one pack (the pack page's Recent Pulls).
  const pack = (params.get("pack") || "").slice(0, 80) || undefined;
  if (pack && params.get("staff") === "1") {
    // The pack page asks once whether to show the staff-only Demo Pulls switch. Private: never cached.
    const staff = await isStaff(request);
    // &hits=1: Rare and up only (pack page "Recent Hits", Dec 5 2026).
    const hits = params.get("hits") === "1";
    const body = staff && params.get("demo") === "1" ? { pulls: await demoPackPulls(db, pack), demo: true, staff } : { pulls: await recentPulls(db, limit, pack, hits), staff, hits };
    return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" } });
  }
  // ?hit=1 adds latestHit: the newest Epic or Legendary pull, for the home page's Latest Hit tile.
  // Same feed for every visitor: one read per few seconds per copy of the site (launch load, Dec 4 2026).
  const wantHit = params.get("hit") === "1";
  // &hits=1 (Dec 5 2026): home Live Pulls shows Rare and up only; falls back to every pull while there are no hits yet.
  const hitsOnly = params.get("hits") === "1";
  const ttl = { ttlMs: 5_000, maxStaleMs: 15_000 };
  const [pulls, hit] = await Promise.all([
    params.get("big") === "1" ? memo("recent/chat", { ttlMs: 10_000, maxStaleMs: 30_000 }, () => chatPulls(db)) : memo(`recent/${Math.min(Math.max(Math.floor(limit) || 12, 1), 24)}/${pack ?? ""}/${hitsOnly ? "hits" : "all"}`, ttl, async () => {
      const rows = await recentPulls(db, limit, pack, hitsOnly);
      return hitsOnly && !rows.length ? recentPulls(db, limit, pack) : rows;
    }),
    wantHit ? memo("recent/latest-hit", ttl, () => latestHit(db)) : Promise.resolve(undefined),
  ]);
  // ?hit=1 or &potw=1 (Dec 6 2026): last week's Pull of the Week winner for the home strip and the chat card.
  const potw = wantHit || params.get("potw") === "1" ? await memo("recent/potw", { ttlMs: 60_000, maxStaleMs: 300_000 }, () => potwShoutout(db)).catch(() => null) : undefined;
  // &today=1 (Dec 11 2026): Biggest Hits Today, the home strip above Live Pulls. One shared read every 30 s per copy of the site.
  const today = params.get("today") === "1" ? await memo("recent/biggest-today", { ttlMs: 30_000, maxStaleMs: 120_000 }, () => biggestHitsToday(db)).catch(() => null) : undefined;
  const out: Record<string, unknown> = { pulls };
  if (today !== undefined) out.today = today;
  if (hit !== undefined) out.latestHit = hit;
  if (potw !== undefined) out.potw = potw;
  return new Response(JSON.stringify(out), {
    headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=15" },
  });
}
