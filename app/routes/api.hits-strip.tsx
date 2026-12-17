// GET /api/hits-strip: the newest Mail Day photos for the strip above the footer (app/site/engage/bottom-strip.server.ts).
// Only visitors who see the strip get photos (staff preview while SITE_BOTTOM_STRIP is "staff").
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { json, siteOn } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { stripFor, stripHits } from "../site/engage/bottom-strip.server";

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const customer = await currentCustomer(db, request);
  if (!stripFor(customer?.email ?? null)) return json({ hits: [] });
  return json({ hits: await stripHits(db) });
}
