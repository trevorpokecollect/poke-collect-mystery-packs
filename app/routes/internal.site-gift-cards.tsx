// Card Broker ↔ site gift cards (/internal/site-gift-cards). Server-to-server only (pairing secret).
// POST {op:"list", status?: all|active|held|redeemed|voided, q?, offset?} → {total, next, summary, cards}
// POST {op:"action", id, action: release|void|resend, reason?, email?, requestId?, actor?} → {ok, status}
// Codes are masked (GIFT-••••-••••-XXXX); staff never see a full code.
import type { ActionFunctionArgs } from "react-router";
import db from "../db.server";
import { brokerActor, cardBrokerAuthorized } from "../site/core/internal-auth.server";
import { GiftError, deliverGiftCard, staffGiftAction, staffListGiftCards } from "../site/promos/gift-cards.server";
import { giftCardMailer } from "../site/payments/receipts.server";

export const loader = () => new Response("Not found", { status: 404 });

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST" || !cardBrokerAuthorized(request)) return Response.json({ error: "Unavailable." }, { status: 403 });
  const raw = await request.text();
  if (raw.length > 20_000) return Response.json({ error: "Too large." }, { status: 413 });
  let b: Record<string, unknown>;
  try {
    b = JSON.parse(raw);
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 422 });
  }
  const headers = { "Cache-Control": "no-store" };
  const actor = (typeof b.actor === "string" ? b.actor.slice(0, 200) : null) ?? brokerActor(request) ?? "staff";
  try {
    if (b.op === "list") return Response.json(await staffListGiftCards(db, { status: b.status, q: b.q, offset: b.offset }), { headers });
    if (b.op === "action") {
      const r = await staffGiftAction(db, b, actor);
      // Released or resent: email it now instead of waiting for the next clock tick.
      if (r.status === "ACTIVE") await deliverGiftCard(db, String(b.id), giftCardMailer()).catch((e) => console.error("[site] gift send failed", (e as Error).message));
      return Response.json(r, { headers });
    }
  } catch (e) {
    if (e instanceof GiftError) return Response.json({ error: e.message }, { status: e.status === 404 ? 404 : 422, headers });
    throw e;
  }
  return Response.json({ error: "Unknown op." }, { status: 422 });
}
