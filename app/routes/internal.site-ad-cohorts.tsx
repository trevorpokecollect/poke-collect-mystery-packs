// Card Broker Marketing tab "Ad Cohorts" card ↔ site. Server-to-server only (pairing secret).
// POST {op:"report", weeks?, days?} → sign-up weeks × source: accounts, paid within 7 days, money paid within 7/30 days, ad spend;
//   plus freePack: Welcome Pack claim days × source (free-pack-cohorts.server.ts)
// POST {op:"saveSpend", week:"YYYY-MM-DD" (any day; stored as its Monday), platform:"meta"|"google"|"tiktok"|"other",
//       cents, note?, actor?} → {week, platform, cents}
import type { ActionFunctionArgs } from "react-router";
import db from "../db.server";
import { cardBrokerAuthorized } from "../site/core/internal-auth.server";
import { AdSpendError, adCohorts, saveAdSpend } from "../site/analytics/ad-cohorts.server";
import { freePackCohorts } from "../site/analytics/free-pack-cohorts.server";

export const loader = () => new Response("Not found", { status: 404 });

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST" || !cardBrokerAuthorized(request)) return Response.json({ error: "Unavailable." }, { status: 403 });
  const raw = await request.text();
  if (raw.length > 4000) return Response.json({ error: "Too large." }, { status: 413 });
  let b: Record<string, unknown>;
  try {
    b = JSON.parse(raw);
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 422 });
  }
  const headers = { "Cache-Control": "no-store" };
  try {
    if (b.op === "report") {
      const [report, freePack] = await Promise.all([adCohorts(db, { weeks: b.weeks }), freePackCohorts(db, { days: b.days })]);
      return Response.json({ ...report, freePack }, { headers });
    }
    if (b.op === "saveSpend") {
      const actor = typeof b.actor === "string" ? b.actor : null;
      return Response.json(await saveAdSpend(db, { week: b.week, platform: b.platform, cents: b.cents, note: b.note }, actor), { headers });
    }
  } catch (e) {
    if (e instanceof AdSpendError) return Response.json({ error: e.message }, { status: 422, headers });
    throw e;
  }
  return Response.json({ error: "Unknown op." }, { status: 422 });
}
