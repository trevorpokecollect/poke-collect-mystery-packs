// GET/POST /api/tour: the new-collector tour (app/site/promos/tour.server.ts, Trevor Dec 23 2026).
// GET -> everything the tour shows for this account; ?preview=1 (staff accounts only) draws it as a new collector sees it, and
// &later=1 as it is after "Not Now", with the One-Hour Bonus running.
// POST {action: "start" | "step" | "skip" | "hide" | "done" | "later" | "buy", step} saves the place; "skip" and "hide" leave a reminder in the bell.
// "later" (Not Now on the last step, or the Buy window opened there closed without paying) starts the One-Hour Bonus and answers with the tour again when a limited-time bonus is running. A staff preview never saves anything.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { json, sameOriginJson, siteOn } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { isTestEmail } from "../site/core/test-accounts.server";
import { hasOffer, offerPreview, previewHourEnds } from "../site/promos/buyer-offers";
import { TOUR_ACTIONS, TOUR_STEPS, grantTourReward, notNow, recordTour, remindTour, tourData, type TourAction } from "../site/promos/tour.server";

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign In to Cardbit.", code: "sign_in" }, 401);
  if (!hasOffer("tour", customer)) return json({ error: "Not found." }, 404);
  const q = new URL(request.url).searchParams, preview = q.get("preview") === "1" && isTestEmail(customer.email);
  const cookie = request.headers.get("cookie"), firstHourEnds = preview && offerPreview(cookie) === "firsthour" ? previewHourEnds(cookie) : null; // First-Hour Double Cardbits, with the clock the preview started
  return json(await tourData(db, customer, { preview, later: q.get("later") === "1", firstHourEnds }));
}

export async function action({ request }: ActionFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (request.method !== "POST" || !sameOriginJson(request)) return json({ error: "Method not allowed." }, 405);
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign In to Cardbit.", code: "sign_in" }, 401);
  if (!hasOffer("tour", customer)) return json({ error: "Not found." }, 404);
  const input = (await request.json().catch(() => null)) as { action?: unknown; step?: unknown } | null;
  const act = TOUR_ACTIONS.includes(input?.action as TourAction) ? (input!.action as TourAction) : null;
  if (!act) return json({ error: "Unknown action." }, 400);
  const s = await recordTour(db, customer.id, act, input?.step);
  const left = act === "skip" || act === "hide";
  if (left) await remindTour(db, customer);
  const granted = !left && s.step === TOUR_STEPS - 1 ? await grantTourReward(db, customer) : 0;
  const offer = act === "later" && s.step === TOUR_STEPS - 1 ? await notNow(db, customer) : null;
  return json({ ok: true, granted, ...(offer?.boost ? { tour: await tourData(db, customer) } : {}), step: s.step, ended: !!(s.skippedAt || s.doneAt) });
}
