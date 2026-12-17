// GET /api/bars: is the staff "Pause Bars" switch on? (Dec 17 2026, app/site/engage/bars-pause.server.ts)
// Public, the same for everyone, tiny: open pages poll it every 20 s so a flip hides every event bar within ~30 s.
import db from "../db.server";
import { json, siteOn } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { barsPaused } from "../site/engage/bars-pause.server";

export async function loader({ request }: { request: Request }) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  return json({ paused: await barsPaused(db) });
}
