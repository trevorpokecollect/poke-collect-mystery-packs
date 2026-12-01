// Card Broker ↔ cardbit.com community tools (Dec 1 2026). Server-to-server only (pairing secret).
// POST {op:"lookup", q}                       → customer by email or username (username history, friends, trades)
// POST {op:"reset_username", customerId, lock?}  POST {op:"unlock_username", customerId}
// POST {op:"trades", q?, status?, limit?}     → trades with both emails and card titles/status
// POST {op:"undo_trade", id, reason}          → cards go back (only while every card is still in its new owner's vault)
import type { ActionFunctionArgs } from "react-router";
import db from "../db.server";
import { brokerActor, cardBrokerAuthorized } from "../site/core/internal-auth.server";
import { SocialError } from "../site/engage/social/friends.server";
import { UsernameError } from "../site/engage/social/usernames.server";
import { staffLookup, staffResetUsername, staffTrades, staffUndoTrade, staffUnlockUsername } from "../site/engage/social/staff-desk.server";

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
  const actor = brokerActor(request);
  const str = (k: string, max = 120) => (typeof b[k] === "string" ? (b[k] as string).slice(0, max) : "");
  const headers = { "Cache-Control": "no-store" };
  try {
    const r =
      b.op === "lookup" ? await staffLookup(db, str("q"))
      : b.op === "reset_username" ? await staffResetUsername(db, actor, str("customerId", 64), b.lock === true)
      : b.op === "unlock_username" ? await staffUnlockUsername(db, actor, str("customerId", 64))
      : b.op === "trades" ? await staffTrades(db, { q: str("q"), status: str("status", 20), limit: Number(b.limit) || undefined })
      : b.op === "undo_trade" ? await staffUndoTrade(db, actor, str("id", 64), str("reason", 200))
      : undefined;
    if (r === undefined) return Response.json({ error: "Unknown op." }, { status: 400, headers });
    return Response.json(r ?? { found: false }, { headers });
  } catch (e) {
    if (e instanceof SocialError || e instanceof UsernameError) return Response.json({ error: e.message, code: e.code }, { status: e.status, headers });
    throw e;
  }
}
