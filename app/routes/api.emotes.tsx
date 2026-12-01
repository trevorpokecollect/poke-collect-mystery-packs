// GET/POST /api/emotes: emote reactions (Trevor, Dec 1 2026). See app/site/play/emotes.ts for the unlock rules.
//   GET                         -> { signedIn, tray }   (the viewer's BitBot, every emote, unlocked or how to unlock)
//   GET ?pulls=<id>,<id>        -> { reactions: { <copyId>: { owner, pills, total } } }  (Live Pulls / chat pull cards)
//   POST {action:"pull", ids, emote}             react to pulls (owner: their opening's cards; others: one pull).
//                                                emote null clears your reaction.
//   POST {action:"buy", emote, expected, requestId}  unlock a Spark Shop emote (charged once per requestId).
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { json, sameOriginJson, siteOn } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { EmoteError, buyEmote, emoteView, pullReactions, reactToPulls } from "../site/play/emotes.server";

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const customer = await currentCustomer(db, request);
  const params = new URL(request.url).searchParams;
  const pulls = (params.get("pulls") || "").split(",").map((x) => x.trim()).filter((x) => /^[a-z0-9]{8,40}$/i.test(x)).slice(0, 40);
  if (pulls.length) {
    const map = await pullReactions(db, pulls, customer?.id ?? null);
    return json({ reactions: Object.fromEntries(map) });
  }
  if (!customer) return json({ signedIn: false, tray: null });
  return json({ signedIn: true, tray: await emoteView(db, customer.id) });
}

export async function action({ request }: ActionFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (request.method !== "POST" || !sameOriginJson(request)) return json({ error: "Method not allowed." }, 405);
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign In to Use Emotes.", code: "sign_in" }, 401);
  const input = (await request.json().catch(() => null)) as { action?: unknown; ids?: unknown; emote?: unknown; expected?: unknown; requestId?: unknown } | null;
  try {
    if (input?.action === "pull") {
      const r = await reactToPulls(db, customer, input.ids, input.emote === null ? null : input.emote);
      const ids = (Array.isArray(input.ids) ? input.ids : [input.ids]).filter((x): x is string => typeof x === "string");
      return json({ ok: true, ...r, reactions: Object.fromEntries(await pullReactions(db, ids, customer.id)) });
    }
    if (input?.action === "buy") {
      const r = await buyEmote(db, customer.id, input.emote, input.expected, input.requestId);
      return json({ ok: true, ...r, tray: await emoteView(db, customer.id) });
    }
    return json({ error: "Unknown action." }, 400);
  } catch (e) {
    if (e instanceof EmoteError) return json({ error: e.message, code: e.code, ...(e.price ? { price: e.price } : {}) }, e.status);
    throw e;
  }
}
