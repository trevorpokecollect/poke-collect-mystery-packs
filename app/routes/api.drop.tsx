// GET /api/drop: tonight's Grail Escape (engage/grail-escape.server.ts) for public/site/js/cardbit-site-drop.js.
// Public, the same for everyone (no customer data beyond the puller's public username), cached 10 s per copy.
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { json, siteOn } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { memo } from "../site/core/memo.server";
import { grailEscapeOn, grailEscapeView } from "../site/engage/grail-escape.server";
import { spotlightViews } from "../site/engage/spotlight.server";

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn() || !grailEscapeOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const now = new Date();
  let drop = await memo("grail-escape", { ttlMs: 10_000, maxStaleMs: 30_000 }, () => grailEscapeView(db, new Date()));
  // Right at the end the clock moves the card out within a second or two (grail-escape.server.ts end timer): read it
  // nearly fresh then, so every screen plays the ending on time. A live one past its end shows no clock or odds
  // (the client hides it) and the client re-asks every 3 s until it reads found or escaped.
  if (drop && drop.state === "live" && Date.parse(drop.endsAt) <= now.getTime()) {
    drop = await memo("grail-escape:end", { ttlMs: 1_500, maxStaleMs: 3_000 }, () => grailEscapeView(db, new Date()));
  }
  // Spotlight Mythic (engage/spotlight.server.ts): the timed card and its end, for the countdown beside it.
  // `spotlights` lists every one (several packs can run one at once); `spotlight` stays the first, for older pages.
  const spotlights = await memo("spotlights", { ttlMs: 10_000, maxStaleMs: 30_000 }, () => spotlightViews(db, new Date())).catch(() => []);
  return json({ now: now.toISOString(), drop, spotlight: spotlights[0] ?? null, spotlights });
}
