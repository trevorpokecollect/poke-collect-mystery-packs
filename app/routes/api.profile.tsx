// GET/POST /api/profile: the signed-in customer's public collector profile link (F4).
// GET -> {public, href}. POST {public: boolean} turns it on or off.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { json, sameOriginJson, siteOn } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { ensureSlug, setProfilePublic } from "../site/engage/profiles.server";

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign In to Cardbit.", code: "sign_in" }, 401);
  return json({ public: customer.profilePublic, href: "/collector/" + (customer.profileSlug ?? (await ensureSlug(db, customer.id))) });
}

export async function action({ request }: ActionFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (request.method !== "POST" || !sameOriginJson(request)) return json({ error: "Method not allowed." }, 405);
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign In to Cardbit.", code: "sign_in" }, 401);
  const input = (await request.json().catch(() => null)) as { public?: unknown } | null;
  if (typeof input?.public !== "boolean") return json({ error: "Choose public or private." }, 400);
  return json(await setProfilePublic(db, customer.id, input.public));
}
