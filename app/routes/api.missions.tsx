// GET/POST /api/missions: F1 Missions + F3 Pokédex for the signed-in site customer (app/site/engage/missions.server.ts).
// GET -> {missions, ready, badges, dex}; GET ?summary=1 -> {count, size, recent, badges} for the My Vault tile. POST {action:"claim", id} claims a finished mission once.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { json, sameOriginJson, siteOn } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { MissionError, claimMission, missionsView } from "../site/engage/missions.server";
import { ensureSlug } from "../site/engage/profiles.server";
import { dexSummary } from "../site/engage/dex.server";

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign In to Cardbit.", code: "sign_in" }, 401);
  // ?summary=1: the My Vault Pokédex tile (count, newest scans, badges) without the full missions view.
  if (new URL(request.url).searchParams.get("summary") === "1") return json(await dexSummary(db, customer.id));
  return json({ ...(await missionsView(db, customer.id)), profile: "/collector/" + (customer.profileSlug ?? (await ensureSlug(db, customer.id))) });
}

export async function action({ request }: ActionFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (request.method !== "POST" || !sameOriginJson(request)) return json({ error: "Method not allowed." }, 405);
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign In to Cardbit.", code: "sign_in" }, 401);
  if (customer.frozenAt) return json({ error: "This account is on hold. Contact Support@cardbit.com.", code: "account_frozen" }, 403);
  const input = (await request.json().catch(() => null)) as { action?: unknown; id?: unknown } | null;
  if (input?.action !== "claim" || typeof input.id !== "string") return json({ error: "Unknown action." }, 400);
  try {
    const result = await claimMission(db, customer.id, input.id.slice(0, 60));
    return json({ result, ...(await missionsView(db, customer.id)) });
  } catch (e) {
    if (e instanceof MissionError) return json({ error: e.message, code: e.code }, e.status);
    throw e;
  }
}
