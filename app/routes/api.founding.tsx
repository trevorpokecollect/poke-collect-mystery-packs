// GET /api/founding: the signed-in collector's Founding Collector status (app/site/waitlist/waitlist.server.ts
// foundingView), for the "unlocks with your first top-up" notice and Buy Cardbits (public/site/js/cardbit-site-auth.js).
// Dec 4 2026: launch founders didn't realize the 1,000 Founding Cardbits wait for the first top-up.
// Non-founders get {founding:null} after one indexed lookup; the browser keeps the answer for the session.
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { json, siteOn } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { foundingView } from "../site/waitlist/waitlist.server";

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ signedIn: false, founding: null });
  const f = await foundingView(db, customer);
  return json({
    signedIn: true,
    founding: f && { locked: f.locked, target: f.target, have: f.have, toppedUp: f.toppedUp, phoneOnList: f.phoneOnList, amounts: f.amounts, bonus: f.bonus },
  });
}
