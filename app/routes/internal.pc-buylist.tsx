// Poke-Collect buylist → Cardbits payouts (/internal/pc-buylist). Server-to-server only: Poke-Collect's Card Broker with
// PC_BUYLIST_SECRET and x-poke-collect: buylist. See app/site/payments/pc-buylist.server.ts.
// POST {op:"status"}                            → {available: true, excludedStates} (no email: lets the buylist page show or hide Cardbits)
// POST {op:"account", email, state?}            → {eligible, reason?, message?, excludedStates}
// POST {op:"credit", email, state?, cents, key, reference} → {cardbits, balance, ledgerId, replay}
import type { ActionFunctionArgs } from "react-router";
import db from "../db.server";
import { EXCLUDED_STATES } from "../site/region.server";
import { PcBuylistError, checkAccount, creditPayout, pcBuylistAuthorized } from "../site/payments/pc-buylist.server";

export const loader = () => new Response("Not found", { status: 404 });

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST" || !pcBuylistAuthorized(request)) return Response.json({ error: "Unavailable." }, { status: 403 });
  const raw = await request.text();
  if (raw.length > 4_000) return Response.json({ error: "Too large." }, { status: 413 });
  let b: Record<string, unknown>;
  try {
    b = JSON.parse(raw);
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 422 });
  }
  const headers = { "Cache-Control": "no-store" };
  try {
    if (b.op === "status") return Response.json({ available: true, excludedStates: [...EXCLUDED_STATES] }, { headers });
    if (b.op === "account") return Response.json(await checkAccount(db, b), { headers });
    if (b.op === "credit") return Response.json(await creditPayout(db, b), { headers });
  } catch (e) {
    if (e instanceof PcBuylistError) return Response.json({ error: e.message, reason: e.code }, { status: 422, headers });
    throw e;
  }
  return Response.json({ error: "Unknown op." }, { status: 422 });
}
