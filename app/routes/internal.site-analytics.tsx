// Card Broker "Analytics" tab ↔ site. Server-to-server only (pairing secret), read-only.
// POST {view:"overview", from?, to?} → totals, previous period, series, top packs
// POST {view:"live"} → people on the site now, today's totals, recent activity
// POST {view:"traffic", from?, to?} → sessions, sources, devices, places, pages
// POST {view:"funnel" | "sales" | "customers" | "metrics" | "marketing", from?, to?} → funnels + abandoned checkouts; sales by day,
//   product, tier and billing state, refunds, Cardbits owed; buyers, signup methods, top spenders, cohorts
// POST {view:"profit", from?, to?} → cash by day, card movements (copy ids for Card Broker to cost), pack spend, unspent Cardbits
// POST {view:"rewards", from?, to?} → Rewards visitors vs others (share who paid), claims, Daily Spins by tier, check-ins, level spread, Sparks
// POST {view:"pull-fates", from?, to?} → cards pulled from packs in the range by value band: sold back / shipped / held now
// POST {view:"cross-store", key, from?, to?} → taps to Poke-Collect and Whatnot, visits from Poke-Collect, and collectors as
//   one-way codes (HMAC with the caller's key) for Card Broker to match with Poke-Collect's orders. No emails or names.
// Dates are inclusive local days (America/Chicago), "YYYY-MM-DD"; default the last 30 days.
// Every ranged view also takes compare ("period" default | "year" | "year_weekday" | "custom" | "none") with
// compareFrom/compareTo for custom, and returns previousRange (null for none; `until` when cut to match now) + previous.
// Profit takes side:"compare" to get the comparison range's feed.
import type { ActionFunctionArgs } from "react-router";
import siteDb from "../db.server";
import { cardBrokerAuthorized } from "../site/core/internal-auth.server";
import { customers, funnel, live, marketing, metrics, overview, sales, traffic } from "../site/analytics/report.server";
import { CrossStoreError, crossStore } from "../site/analytics/cross-store.server";
import { lowMemory } from "../site/analytics/low-memory.server";
import { profit } from "../site/analytics/profit.server";
import { pullFates } from "../site/analytics/pull-fates.server";
import { rewardsReport } from "../site/analytics/rewards-report.server";

const db = lowMemory(siteDb);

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
  const q = { from: b.from, to: b.to, compare: b.compare, compareFrom: b.compareFrom, compareTo: b.compareTo };
  if (b.view === "overview") return Response.json(await overview(db, q), { headers });
  if (b.view === "live") return Response.json(await live(db), { headers });
  if (b.view === "traffic") return Response.json(await traffic(db, q), { headers });
  if (b.view === "funnel") return Response.json(await funnel(db, q), { headers });
  if (b.view === "sales") return Response.json(await sales(db, q), { headers });
  if (b.view === "customers") return Response.json(await customers(db, q), { headers });
  if (b.view === "metrics") return Response.json(await metrics(db, q), { headers });
  if (b.view === "profit") return Response.json(await profit(db, { ...q, side: b.side }), { headers });
  if (b.view === "pull-fates") return Response.json(await pullFates(db, q), { headers });
  if (b.view === "rewards") return Response.json(await rewardsReport(db, q), { headers });
  if (b.view === "marketing") return Response.json(await marketing(db, q), { headers });
  if (b.view === "cross-store") {
    try {
      return Response.json(await crossStore(db, { ...q, key: b.key }), { headers });
    } catch (e) {
      if (e instanceof CrossStoreError) return Response.json({ error: e.message }, { status: 422, headers });
      throw e;
    }
  }
  return Response.json({ error: "Unknown view." }, { status: 422 });
}
