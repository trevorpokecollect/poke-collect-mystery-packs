/** Cardbit standalone site: public collector profile (F4), cardbit.com/collector/<slug>. Only when CARDBIT_SITE=on. */
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { SITE_ENABLED, htmlResponse, notFound } from "../site/shell.server";
import { collectorPage } from "../site/pages.server";
import { collectorProfile } from "../site/engage/profiles.server";
import { gatePage } from "../site/waitlist/gate.server";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  if (!SITE_ENABLED()) return notFound();
  const gated = gatePage(request);
  if (gated) return gated;
  const viewer = await currentCustomer(db, request);
  const profile = await collectorProfile(db, String(params.slug ?? "").toLowerCase(), viewer?.id ?? null);
  const binder = new URL(request.url).searchParams.get("binder");
  const res = htmlResponse(collectorPage(profile, { binder: binder && /^[a-z0-9]{8,40}$/i.test(binder) ? binder : null }));
  if (!profile) return new Response(res.body, { status: 404, headers: res.headers });
  return res;
};
