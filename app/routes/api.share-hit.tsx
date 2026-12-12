// GET/POST /api/share-hit: Shared Hit reward (app/site/engage/share-hit.server.ts, Trevor Dec 12 2026).
// GET ?opening=<id> -> may this opening earn the reward (highlights the results Share button) and its status.
// POST {action:"link"|"start", opening} -> makes the opening's share link; "start" (a Share tap) also pays in tap mode.
// POST {action:"visit", token} -> page script on a shared link's landing page; pays the sharer for a real visit.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer, siteOrigin } from "../site/core/auth.server";
import { json, sameOriginJson, siteOn } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { shareHitInfo, startShareHit, visitShareHit } from "../site/engage/share-hit.server";

const ID_RE = /^[A-Za-z0-9_-]{8,40}$/;

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign In to Cardbit.", code: "sign_in" }, 401);
  const opening = new URL(request.url).searchParams.get("opening") ?? "";
  if (!ID_RE.test(opening)) return json({ error: "Unknown opening." }, 400);
  return json(await shareHitInfo(db, customer, opening, siteOrigin()));
}

export async function action({ request }: ActionFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (request.method !== "POST" || !sameOriginJson(request)) return json({ error: "Method not allowed." }, 405);
  const input = (await request.json().catch(() => null)) as { action?: unknown; opening?: unknown; token?: unknown } | null;
  if (input?.action === "visit") {
    if (typeof input.token === "string") await visitShareHit(db, input.token, request).catch((e) => console.error("[share-hit] visit", e));
    return json({ ok: true });
  }
  if ((input?.action !== "start" && input?.action !== "link") || typeof input.opening !== "string" || !ID_RE.test(input.opening)) return json({ error: "Unknown action." }, 400);
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign In to Cardbit.", code: "sign_in" }, 401);
  return json(await startShareHit(db, customer, input.opening, request, siteOrigin(), process.env, new Date(), input.action === "start"));
}
