// GET/POST /api/pull-card: the Pulled Card sheet for Live Pulls + Biggest Hits Today (Trevor, Dec 13 2026).
// Rules: app/site/engage/social/trade-interest.server.ts.
//   GET ?id=<copyId>                 -> { card, status: vault|sold|shipped|gone, mine, asked, asks, canAsk, tradeHref, shopHref }
//   POST {action:"ask", id}          -> { asked, already, wantSaved } (signed in; anonymous notice to the owner)
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { json, sameOriginJson, siteOn } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { InterestError, askToTrade, pullCard } from "../site/engage/social/trade-interest.server";

const idOf = (v: unknown) => (typeof v === "string" && /^[a-z0-9_-]{6,60}$/i.test(v) ? v : null);

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn() || process.env.SITE_PULL_CARD === "off") return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const id = idOf(new URL(request.url).searchParams.get("id"));
  if (!id) return json({ error: "Choose a card." }, 400);
  const me = await currentCustomer(db, request);
  const view = await pullCard(db, id, me?.id ?? null);
  if (!view) return json({ error: "That card isn't available.", code: "not_found" }, 404);
  return json({ ...view, signedIn: !!me });
}

export async function action({ request }: ActionFunctionArgs) {
  if (!siteOn() || process.env.SITE_PULL_CARD === "off") return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (request.method !== "POST" || !sameOriginJson(request)) return json({ error: "Method not allowed." }, 405);
  const me = await currentCustomer(db, request);
  if (!me) return json({ error: "Sign In to ask about trading for this card.", code: "sign_in" }, 401);
  const b = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const id = idOf(b.id);
  if (b.action !== "ask" || !id) return json({ error: "Unknown action." }, 400);
  try {
    return json(await askToTrade(db, id, me));
  } catch (e) {
    if (e instanceof InterestError) return json({ error: e.message, code: e.code }, e.status);
    throw e;
  }
}
