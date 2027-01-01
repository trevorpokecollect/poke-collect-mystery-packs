// GET/POST /api/notices: the header bell inbox for the signed-in site customer (app/site/engage/notices.server.ts).
// GET -> {unread, notices}. POST {action:"read", ids?: string[]} marks those (or all) read.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { json, sameOriginJson, siteOn } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { listNotices, markNoticesRead } from "../site/engage/notices.server";
import { ensureSellBackNotice } from "../site/store/sellback-bonus";
import { ensureAdventNotice } from "../site/promos/holiday.server";
import { ensureNewYearNotice } from "../site/promos/new-year.server";
import { ensureBuildBotNotice } from "../site/promos/build-bot.server";
import { ensureMewNotice } from "../site/promos/mew.server";

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ unread: 0, notices: [], signedIn: false });
  await ensureSellBackNotice(db, customer.id).catch((e) => console.error("[sbb] notice", e)); // Sell Back Bonus offer (Dec 6 2026)
  await ensureAdventNotice(db, customer.id).catch((e) => console.error("[advent] notice", e)); // daily door bell (Dec 7 2026)
  await ensureBuildBotNotice(db, customer.id).catch((e) => console.error("[build-bot] notice", e)); // today's BitBot part (Jan 2 - 28)
  await ensureNewYearNotice(db, customer.id).catch((e) => console.error("[new-year] notice", e)); // today's rocket (Dec 26 - Jan 1)
  await ensureMewNotice(db, customer.id).catch((e) => console.error("[mew] notice", e)); // opening and Double Entry Days (Dec 26 - Jan 28)
  return json({ ...(await listNotices(db, customer.id, 30)), signedIn: true });
}

export async function action({ request }: ActionFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (request.method !== "POST" || !sameOriginJson(request)) return json({ error: "Method not allowed." }, 405);
  const customer = await currentCustomer(db, request);
  if (!customer) return json({ error: "Sign In to Cardbit.", code: "sign_in" }, 401);
  const input = (await request.json().catch(() => null)) as { action?: unknown; ids?: unknown } | null;
  if (input?.action !== "read") return json({ error: "Unknown action." }, 400);
  const ids = Array.isArray(input.ids) ? input.ids.filter((x): x is string => typeof x === "string").slice(0, 100) : undefined;
  await markNoticesRead(db, customer.id, ids);
  return json(await listNotices(db, customer.id, 30));
}
