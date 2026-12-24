// GET/POST /api/first-code: a first top-up code from an email's link (app/site/promos/first-code.server.ts, Trevor Dec 24 2026).
// GET ?code= -> what the code gives while it runs, for visitors who haven't signed in ({offer: null} for any other code).
// POST {code} saves it on the signed-in account -> {offer} as the account has it now, {offer: null} when it isn't one of those codes,
// or an error with code "promo" when this account can't use it.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { asFirstCode, codeRunning, firstCodes } from "../site/promos/first-code.server";
import { claimFirstCode, firstTopupConfig } from "../site/promos/first-topup.server";
import { PromoCodeError } from "../site/promos/promo-codes.server";
import { json, sameOriginJson, siteOn } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const code = asFirstCode(new URL(request.url).searchParams.get("code"));
  const c = code && firstTopupConfig().on ? (await firstCodes(db)).find((x) => x.code === code && codeRunning(x)) : null;
  return json({ offer: c ? { pct: c.pct, capBits: c.capBits, endsAt: c.endsAt.toISOString() } : null });
}

export async function action({ request }: ActionFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (request.method !== "POST" || !sameOriginJson(request)) return json({ error: "Method not allowed." }, 405);
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign In to Cardbit.", code: "sign_in" }, 401);
  const input = (await request.json().catch(() => null)) as { code?: unknown } | null;
  try {
    return json({ offer: await claimFirstCode(db, customer.id, input?.code) });
  } catch (e) {
    if (e instanceof PromoCodeError) return json({ error: e.message, code: "promo" }, 400);
    throw e;
  }
}
