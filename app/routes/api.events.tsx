// GET /api/events: F11 live/upcoming events (Double XP, Double Sparks) and Limited packs, for the site banner and badges.
// Public (no customer data). app/site/engage/events.server.ts
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { json, siteOn } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { eventsView } from "../site/engage/events.server";

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const now = new Date();
  const [events, packs] = await Promise.all([
    eventsView(db, now),
    db.sitePack.findMany({ where: { active: true, limitedUntil: { gt: now } }, select: { id: true, limitedUntil: true, limitedLabel: true } }),
  ]);
  return json({ now: now.toISOString(), events, limited: packs.map((p) => ({ id: p.id, label: p.limitedLabel || "Limited", until: p.limitedUntil!.toISOString() })) });
}
