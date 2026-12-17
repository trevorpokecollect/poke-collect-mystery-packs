// GET /api/staff-slab-preview: read-only dry run of the Slab Invasion fill for signed-in staff/test accounts only
// (Trevor, Dec 17 2026: "How can we test how the slabs will look in the pools for tonight?"). Card Broker's staff API
// only forwards the ops it knows, so staff read this from the site directly. Writes nothing.
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { json, siteOn } from "../site/store/http.server";
import { currentCustomer } from "../site/core/auth.server";
import { isTestEmail } from "../site/core/test-accounts.server";
import { previewSlabInvasion } from "../site/engage/slab-invasion.server";

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  const c = await currentCustomer(db, request).catch(() => null);
  if (!c?.email || !isTestEmail(c.email)) return new Response("Not found", { status: 404 });
  return json(await previewSlabInvasion(db));
}
