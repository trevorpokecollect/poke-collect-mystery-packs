// /api/party: New Year's Eve Party Poppers (app/site/promos/party-poppers.server.ts, SITE_NYE).
// GET -> {now, party}: tonight's big prizes and who found them, the same for everyone (cached 5 s); every open page polls it.
// POST (signed in) -> {result}: asks for this account's midnight Free Pack. The server decides who gets one, once per account.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { giveMidnight, partyNews } from "../site/promos/party-poppers.server";
import { json, sameOriginJson, siteOn } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const party = await partyNews(db).catch(() => null);
  return json({ now: new Date().toISOString(), party });
}

export async function action({ request }: ActionFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (request.method !== "POST" || !sameOriginJson(request)) return json({ error: "Method not allowed." }, 405);
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ result: "signed_out" });
  return json({ result: await giveMidnight(db, customer.id) });
}
