// GET/POST /api/referral: F6 invite link + referral counts for the signed-in customer (app/site/engage/referrals.server.ts).
// GET -> referralView. POST {action:"claim", code} attaches a friend's code to a new account (once).
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer, siteOrigin } from "../site/core/auth.server";
import { json, sameOriginJson, siteOn } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { ReferralError, claimReferral, referralView } from "../site/engage/referrals.server";
import { addNotice } from "../site/engage/notices.server";

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign In to Cardbit.", code: "sign_in" }, 401);
  return json(await referralView(db, customer.id, siteOrigin()));
}

export async function action({ request }: ActionFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (request.method !== "POST" || !sameOriginJson(request)) return json({ error: "Method not allowed." }, 405);
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign In to Cardbit.", code: "sign_in" }, 401);
  const input = (await request.json().catch(() => null)) as { action?: unknown; code?: unknown; auto?: unknown } | null;
  if (input?.action !== "claim" || typeof input.code !== "string") return json({ error: "Unknown action." }, 400);
  try {
    return json(await claimReferral(db, customer, input.code));
  } catch (e) {
    if (e instanceof ReferralError) {
      // A code saved from a ?ref= link or the sign-in window is claimed in the background after sign-in (bell), so the
      // customer never saw why it was refused (Dec 11 2026 support case). Tell them in their notifications.
      if (input.auto === true && e.code !== "off") {
        const code = String(input.code).trim().toUpperCase().slice(0, 10);
        await addNotice(db, customer.id, { kind: "referral", title: "Invite Code Not Added", body: `${code}: ${e.message}`, href: "/policies#referrals", dedupeKey: `referral-refused:${code}` }).catch(() => null);
      }
      return json({ error: e.message, code: e.code }, e.status);
    }
    throw e;
  }
}
