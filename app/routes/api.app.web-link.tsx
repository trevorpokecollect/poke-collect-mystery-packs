// POST /api/app/web-link {path} -> {url}. iPhone app only (signed in with its app session).
// A one-time link that signs Safari's sheet in as the same customer, for Buy Cardbits and Pack Pass,
// where Apple Pay must run in Safari. See startWebLink in app/site/core/app-handoff.server.ts.
import type { ActionFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer, siteOrigin } from "../site/core/auth.server";
import { HandoffError, startWebLink } from "../site/core/app-handoff.server";
import { json, siteOn } from "../site/store/http.server";

export const loader = () => new Response("Not found", { status: 404 });

export async function action({ request }: ActionFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  if (!(request.headers.get("content-type") || "").toLowerCase().startsWith("application/json"))
    return json({ error: "Invalid request.", code: "invalid" }, 400);
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign in again.", code: "sign_in" }, 401);
  const body = (await request.json().catch(() => null)) as { path?: unknown } | null;
  try {
    const { path } = await startWebLink(db, customer.id, body?.path);
    return json({ url: siteOrigin() + path });
  } catch (e) {
    if (e instanceof HandoffError) return json({ error: e.message, code: e.code }, 400);
    throw e;
  }
}
