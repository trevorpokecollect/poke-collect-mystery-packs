// GET/POST /api/trades: card-for-card trades between friends (Dec 1 2026). Rules: app/site/engage/social/trades.server.ts.
//   GET                       -> { incoming, outgoing, history }
//   GET ?with=<friendId>      -> trade builder: { friend, mine, theirs, holdHours, maxPerSide }
//   POST {action:"propose", friendId, give:[cardIds], get:[cardIds], requestId}
//   POST {action:"accept"|"decline"|"cancel", id}
//   GET ?with=<handle>&counter=<tradeId>  -> builder for a counter-offer (Dec 13 2026); propose with counterOf
//   GET ?thread=<threadId>                -> trade chat { thread, with, canWrite, messages }
//   POST {action:"message", thread, body}  POST {action:"report", messageId, reason}
import { lockedResponse } from "../site/promos/unlock.server";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { json, sameOriginJson } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { clientIp, geoLookupFor } from "../site/region.server";
import { tradesOn } from "../site/engage/social/flags";
import { SocialError } from "../site/engage/social/friends.server";
import { acceptTrade, closeTrade, proposeTrade, reportTradeMessage, sendTradeMessage, tradeBuilder, tradeMessages, tradesView } from "../site/engage/social/trades.server";

const fail = (e: unknown) => {
  if (e instanceof SocialError) return json({ error: e.message, code: e.code }, e.status);
  throw e;
};

export async function loader({ request }: LoaderFunctionArgs) {
  if (!tradesOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const c = await currentCustomer(db, request);
  if (!c) return json({ error: "Sign In to trade.", code: "sign_in" }, 401);
  const sp = new URL(request.url).searchParams;
  const withId = sp.get("with");
  try {
    if (sp.get("thread")) return json(await tradeMessages(db, c, sp.get("thread")));
    return json(withId ? await tradeBuilder(db, c, withId, process.env, new Date(), sp.get("counter") || undefined) : await tradesView(db, c));
  } catch (e) {
    return fail(e);
  }
}

export async function action({ request }: ActionFunctionArgs) {
  if (!tradesOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (request.method !== "POST" || !sameOriginJson(request)) return json({ error: "Method not allowed." }, 405);
  const c = await currentCustomer(db, request);
  if (!c) return json({ error: "Sign In to trade.", code: "sign_in" }, 401);
  const b = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const where = { ip: clientIp(request), geo: geoLookupFor(c.email) };
  try {
    if (b.action === "propose" || b.action === "accept") { const lock = await lockedResponse(db, c, "Trades"); if (lock) return json({ ...lock.body, ...(await tradesView(db, c)) }, lock.status); }
    if (b.action === "propose") return json({ ...(await proposeTrade(db, c, { friendId: b.friendId, give: b.give, get: b.get, requestId: b.requestId, counterOf: b.counterOf || undefined }, where)), ...(await tradesView(db, c)) });
    if (b.action === "accept") return json({ ...(await acceptTrade(db, c, b.id, where)), ...(await tradesView(db, c)) });
    if (b.action === "message") return json(await sendTradeMessage(db, c, b.thread, b.body));
    if (b.action === "report") return json(await reportTradeMessage(db, c, b.messageId, b.reason));
    if (b.action === "decline" || b.action === "cancel") return json({ ...(await closeTrade(db, c, b.id, b.action)), ...(await tradesView(db, c)) });
    return json({ error: "Unknown action." }, 400);
  } catch (e) {
    if (e instanceof SocialError) return json({ error: e.message, code: e.code, ...(await tradesView(db, c).catch(() => ({}))) }, e.status);
    return fail(e);
  }
}
