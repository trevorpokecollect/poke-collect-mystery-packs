// GET/POST /api/review-ask: the Trustpilot review prompt (app/site/engage/review-ask.server.ts).
// GET -> {ask, widget, profileUrl, strip, rating}. POST {key, action: "shown" | "clicked" | "dismissed"} records it.
// Never rewards anything and never asks how the customer feels first; see the rules in review-ask.server.ts.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { json, sameOriginJson, siteOn } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { stripFor, stripWidget } from "../site/engage/bottom-strip.server";
import { ratingFor } from "../site/engage/tp-rating.server";
import { hasOffer, offerMode, offerPreview } from "../site/promos/buyer-offers";
import { hasFirstPurchase } from "../site/promos/promos.server";
import { isTestEmail } from "../site/core/test-accounts.server";
import { ASK_ACTIONS, recordReviewAsk, reviewAskFor, trustpilotConfig, type AskAction } from "../site/engage/review-ask.server";

/** Mail Day Hits above the packs on the home page, for visitors who never bought (SITE_HITS_FIRST, promos/buyer-offers.ts). */
async function hitsFirst(request: Request, customer: { id: string; email: string } | null) {
  if (!customer) return offerMode("hits-first") === "on";
  if (!hasOffer("hits-first", customer)) return false;
  if (isTestEmail(customer.email) && offerPreview(request.headers.get("cookie"))?.startsWith("card")) return true; // staff preview
  return !(await hasFirstPurchase(db, customer.id));
}

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const cfg = trustpilotConfig();
  const base = { widget: cfg.widget, profileUrl: cfg.profileUrl, reviewUrl: cfg.reviewUrl };
  const customer = await currentCustomer(db, request);
  // Strip above the footer (Mail Day photos + Trustpilot TrustBox); staff-only preview unless SITE_BOTTOM_STRIP=on.
  const strip = stripFor(customer?.email ?? null) ? { widget: stripWidget(), top: await hitsFirst(request, customer) } : null;
  const rating = ratingFor(customer?.email ?? null); // live Trustpilot rating (tp-rating.server.ts)
  if (!customer) return json({ ...base, strip, rating, ask: null });
  return json({ ...base, strip, rating, ask: await reviewAskFor(db, customer.id) });
}

export async function action({ request }: ActionFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (request.method !== "POST" || !sameOriginJson(request)) return json({ error: "Method not allowed." }, 405);
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign In to Cardbit.", code: "sign_in" }, 401);
  const input = (await request.json().catch(() => null)) as { key?: unknown; action?: unknown } | null;
  const key = typeof input?.key === "string" ? input.key : "";
  const act = ASK_ACTIONS.includes(input?.action as AskAction) ? (input!.action as AskAction) : null;
  if (!key || !act) return json({ error: "Unknown action." }, 400);
  return json({ ok: await recordReviewAsk(db, customer.id, key, act) });
}
