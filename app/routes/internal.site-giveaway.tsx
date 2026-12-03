// Card Broker → Giveaways tab ↔ the cardbit.com promotions (/internal/site-giveaway). Server-to-server only
// (pairing secret). Same action names and reply shapes the tab used against the old Shopify workspace:
// POST {action:"giveaway-desk", day?, search?}            → desk (config, rounds, events, stats, audit, proof, mailIn)
// POST {action:"giveaway-manage", intent, ...}            → settings | hold | release | adjust | free-entry, then desk
// POST {action:"giveaway-close"}                          → settles due drawings, then desk
// POST {action:"giveaway-export", day, cursor?, asOf?}    → one page of that day's entry events
// POST {action:"giveaway-mail-in", ref, receivedOn, postmarkedOn?, promo, account, region, adult, reject?} → desk
import type { ActionFunctionArgs } from "react-router";
import db from "../db.server";
import { brokerActor, cardBrokerAuthorized } from "../site/core/internal-auth.server";
import { entryExport, manage, ownerView } from "../giveaway/service.server";
import { SITE_GIVEAWAY_SHOP as shop, settleDueSiteRounds } from "../site/promos/promos.server";
import { logMailIn, mailInLog, MailInError } from "../site/promos/mail-in.server";

export const loader = () => new Response("Not found", { status: 404 });

const SAFE = /^(Enter |Choose |Add the |The daily giveaway|This adjustment|Select a draw|Invalid export)/;

async function desk(input: Record<string, unknown>) {
  const [view, mailIn] = await Promise.all([ownerView(db, input, shop), mailInLog(db)]);
  return { ...view, mailIn };
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST" || !cardBrokerAuthorized(request)) return Response.json({ error: "Unavailable." }, { status: 403 });
  const raw = await request.text();
  if (raw.length > 40_000) return Response.json({ error: "Too large." }, { status: 413 });
  let b: Record<string, unknown>;
  try {
    b = JSON.parse(raw);
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 422 });
  }
  const headers = { "Cache-Control": "no-store" };
  const actor = brokerActor(request);
  try {
    switch (b.action) {
      case "giveaway-desk":
        return Response.json(await desk(b), { headers });
      case "giveaway-manage":
        await manage(db, actor, b, shop);
        return Response.json(await desk(b), { headers });
      case "giveaway-close":
        await settleDueSiteRounds(db);
        return Response.json(await desk(b), { headers });
      case "giveaway-export":
        return Response.json(await entryExport(db, b, shop), { headers });
      case "giveaway-mail-in":
        await logMailIn(db, actor, b);
        return Response.json(await desk(b), { headers });
      default:
        return Response.json({ error: "Unknown action." }, { status: 400, headers });
    }
  } catch (e) {
    if (e instanceof MailInError || (e instanceof Error && SAFE.test(e.message)))
      return Response.json({ error: e.message }, { status: 409, headers });
    throw e;
  }
}
