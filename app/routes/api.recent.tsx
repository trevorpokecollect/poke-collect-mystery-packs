// GET /api/recent?limit=12[&hit=1][&pack=<id>]: Live Pulls feed for the home page. Revealed, paid (non-demo) pulls only;
// never sealed or unopened packs. Each pull carries the anonymous "Collector XXXX" badge (icon, frame, profile link)
// for public profiles only (Dec 1 2026); private profiles get collector: null. Never emails, real names or values.
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { siteOn } from "../site/store/http.server";
import { latestHit, recentPulls } from "../site/store/store.server";

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  const params = new URL(request.url).searchParams;
  const limit = Number(params.get("limit") || 12);
  // F9: ?pack=<id> narrows the feed to one pack (the pack page's Recent Pulls).
  const pack = (params.get("pack") || "").slice(0, 80) || undefined;
  // ?hit=1 adds latestHit: the newest Epic or Legendary pull, for the home page's Latest Hit tile.
  const [pulls, hit] = await Promise.all([recentPulls(db, limit, pack), params.get("hit") === "1" ? latestHit(db) : Promise.resolve(undefined)]);
  return new Response(JSON.stringify(hit === undefined ? { pulls } : { pulls, latestHit: hit }), {
    headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=15" },
  });
}
