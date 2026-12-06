// GET/POST /api/share-reward: once-a-day XP + Sparks for sharing a pull (app/site/engage/share-reward.server.ts).
// GET -> {on, claimed, xp, sparks} for today. POST {action:"claim"} pays today's reward once (click-only).
import { lockedResponse } from "../site/promos/unlock.server";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { json, sameOriginJson, siteOn } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { claimShareReward, shareRewardToday } from "../site/engage/share-reward.server";

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign In to Cardbit.", code: "sign_in" }, 401);
  return json(await shareRewardToday(db, customer.id));
}

export async function action({ request }: ActionFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (request.method !== "POST" || !sameOriginJson(request)) return json({ error: "Method not allowed." }, 405);
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign In to Cardbit.", code: "sign_in" }, 401);
  if (customer.frozenAt || customer.closedAt) return json({ error: "This account is on hold. Contact Support@cardbit.com.", code: "account_frozen" }, 403);
  const input = (await request.json().catch(() => null)) as { action?: unknown } | null;
  if (input?.action !== "claim") return json({ error: "Unknown action." }, 400);
  { const lock = await lockedResponse(db, customer, "Share Rewards"); if (lock) return json(lock.body, lock.status); }
  return json(await claimShareReward(db, customer.id));
}
