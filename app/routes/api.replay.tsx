// GET/POST /api/replay: Rip Replays (app/site/engage/replay.server.ts, Trevor Dec 12 2026).
// GET ?opening=<id> -> the opening's replay link if it has one.
// POST {action:"link", opening} -> makes (once) and returns the opening's replay link, with the collector's invite code.
// POST {action:"stop", opening | token} -> turns the link off (the collector's own only).
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer, siteOrigin } from "../site/core/auth.server";
import { json, sameOriginJson, siteOn } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { replayLink, replayOffer, replayStatus, stopReplay } from "../site/engage/replay.server";
import { referralCode, referralsOn } from "../site/engage/referrals.server";

const ID_RE = /^[A-Za-z0-9_-]{8,40}$/;
const refOf = (id: string) => (referralsOn() ? referralCode(db, id).catch(() => null) : Promise.resolve(null));

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign In to Cardbit.", code: "sign_in" }, 401);
  const opening = new URL(request.url).searchParams.get("opening") ?? "";
  if (!ID_RE.test(opening)) return json({ error: "Unknown opening." }, 400);
  return json(await replayStatus(db, customer, opening, siteOrigin(), await refOf(customer.id)));
}

export async function action({ request }: ActionFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (request.method !== "POST" || !sameOriginJson(request)) return json({ error: "Method not allowed." }, 405);
  const input = (await request.json().catch(() => null)) as { action?: unknown; opening?: unknown; token?: unknown } | null;
  const opening = typeof input?.opening === "string" && ID_RE.test(input.opening) ? input.opening : null;
  const token = typeof input?.token === "string" && ID_RE.test(input.token) ? input.token : null;
  if (!(input?.action === "link" && opening) && !(input?.action === "stop" && (opening || token))) return json({ error: "Unknown action." }, 400);
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign In to Cardbit.", code: "sign_in" }, 401);
  if (input!.action === "stop") return json(await stopReplay(db, customer, opening ? { openingId: opening } : { token: token! }));
  const made = await replayLink(db, customer, opening!, siteOrigin(), await refOf(customer.id));
  return json(made.ok ? { ...made, offer: replayOffer() } : made);
}
