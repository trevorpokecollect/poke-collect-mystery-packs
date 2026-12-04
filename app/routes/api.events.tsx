// GET /api/events: F11 live/upcoming events (Double XP, Double Sparks) and Limited packs, for the site banner and badges.
// Public (no customer data). app/site/engage/events.server.ts
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { json, siteOn } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { memo } from "../site/core/memo.server";
import { eventsView } from "../site/engage/events.server";

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  // Public and the same for everyone: shared for 15 s per copy of the site (launch load, Dec 4 2026). `now` stays live.
  const now = new Date();
  const { events, limited } = await memo("events", { ttlMs: 15_000, maxStaleMs: 60_000 }, async () => {
    const at = new Date();
    const [events, packs] = await Promise.all([
      eventsView(db, at),
      db.sitePack.findMany({ where: { active: true, limitedUntil: { gt: at } }, select: { id: true, limitedUntil: true, limitedLabel: true } }),
    ]);
    return { events, limited: packs.map((p) => ({ id: p.id, label: p.limitedLabel || "Limited", until: p.limitedUntil!.toISOString() })) };
  });
  return json({ now: now.toISOString(), events, limited });
}
