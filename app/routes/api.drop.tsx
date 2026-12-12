// GET /api/drop: tonight's Grail Escape (engage/grail-escape.server.ts) for public/site/js/cardbit-site-drop.js.
// Public, the same for everyone (no customer data beyond the puller's public username), cached 10 s per copy.
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { json, siteOn } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { memo } from "../site/core/memo.server";
import { grailEscapeOn, grailEscapeView } from "../site/engage/grail-escape.server";

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn() || !grailEscapeOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const now = new Date();
  const drop = await memo("grail-escape", { ttlMs: 10_000, maxStaleMs: 30_000 }, () => grailEscapeView(db, new Date()));
  // A live one past its end time reads as over until the clock moves it on (at most ~30 s).
  return json({ now: now.toISOString(), drop: drop && drop.state === "live" && Date.parse(drop.endsAt) <= now.getTime() ? null : drop });
}
