// GET /api/drop: the timed chase countdowns (Timed Mythics, Box Hunt, Pack Chase) for public/site/js/cardbit-site-drop.js.
// Grail Escape was retired Dec 21 2026: `drop` is always null now (kept in the shape for pages still open).
// Public, the same for everyone (no customer data beyond the puller's public username), cached 10 s per copy.
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { json, siteOn } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { memo } from "../site/core/memo.server";
import { spotlightViews } from "../site/engage/spotlight.server";

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const now = new Date();
  const drop = null;
  // Spotlight Mythic (engage/spotlight.server.ts): the timed card and its end, for the countdown beside it.
  // `spotlights` lists every one (several packs can run one at once); `spotlight` stays the first, for older pages.
  const spotlights = await memo("spotlights", { ttlMs: 10_000, maxStaleMs: 30_000 }, () => spotlightViews(db, new Date())).catch(() => []);
  return json({ now: now.toISOString(), drop, spotlight: spotlights[0] ?? null, spotlights });
}
