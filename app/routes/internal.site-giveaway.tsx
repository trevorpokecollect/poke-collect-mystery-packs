// Card Broker → Giveaways tab ↔ the cardbit.com promotions (/internal/site-giveaway). Server-to-server only
// (pairing secret). Same action names and reply shapes the tab used against the old Shopify workspace:
// POST {action:"giveaway-desk", day?, search?}            → desk (config, rounds, events, stats, audit, proof, mailIn)
// POST {action:"giveaway-manage", intent, ...}            → settings | hold | release | adjust | free-entry, then desk
// POST {action:"giveaway-close"}                          → settles due drawings, then desk
// POST {action:"giveaway-export", day, cursor?, asOf?}    → one page of that day's entry events
// POST {action:"giveaway-mail-in", ref, receivedOn, postmarkedOn?, promo, account, region, adult, reject?} → desk
// Rotating prizes (Dec 8 2026), each replies with the Prizes desk:
// POST {action:"giveaway-prize-candidates", q, minBits?, maxBits?, kind?: card|slab|sealed, where?: any|pool|loose} | {action:"giveaway-prize-desk"} | {action:"giveaway-prize-add", copyIds, theme?, pinnedDay?} | {action:"giveaway-prize-bits", bits?, pinnedDay?, theme?}
//      {action:"giveaway-prize-update", id, pinnedDay?, theme?} | {action:"giveaway-prize-update", order:[ids]} | {action:"giveaway-prize-remove", id}
//      {action:"giveaway-prize-photo", id, data(base64), type} | {action:"giveaway-prize-photo", id, clear:true}
//      {action:"giveaway-prize-change", prizeId? | bits?, title?, reason, announce?}  (tonight's open drawing, Dec 17 2026)
import type { ActionFunctionArgs } from "react-router";
import db from "../db.server";
import { brokerActor, cardBrokerAuthorized } from "../site/core/internal-auth.server";
import { entryExport, manage, ownerView } from "../giveaway/service.server";
import { SITE_GIVEAWAY_SHOP as shop } from "../site/promos/promos.server";
import { logMailIn, mailInLog, MailInError } from "../site/promos/mail-in.server";
import { addBitsPrize, addPrizeCopies, changeOpenPrize, prizeCandidates, ensureSitePrize, prizeDesk, PrizeError, removePrize, setPrizePhoto, updatePrize } from "../site/promos/giveaway-prizes.server";
import { settleAndNotify } from "../site/promos/giveaway-notify.server";
import { announcePrizeChange } from "../site/community/drops-discord.server";

export const loader = () => new Response("Not found", { status: 404 });

const SAFE = /^(Enter |Choose |Add the |The daily giveaway|This adjustment|Select a draw|Invalid export)/;

async function desk(input: Record<string, unknown>) {
  const [view, mailIn] = await Promise.all([ownerView(db, input, shop), mailInLog(db)]);
  return { ...view, mailIn };
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST" || !cardBrokerAuthorized(request)) return Response.json({ error: "Unavailable." }, { status: 403 });
  const raw = await request.text();
  // Prize photos ride in the body as base64 (3 MB file ≈ 4 MB of text); everything else stays small.
  if (raw.length > 4_300_000 || (raw.length > 40_000 && !raw.includes('"giveaway-prize-photo"'))) return Response.json({ error: "Too large." }, { status: 413 });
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
        await settleAndNotify(db);
        return Response.json(await desk(b), { headers });
      case "giveaway-prize-desk":
        await ensureSitePrize(db);
        return Response.json(await prizeDesk(db), { headers });
      case "giveaway-prize-candidates":
        return Response.json({ candidates: await prizeCandidates(db, b) }, { headers });
      case "giveaway-prize-add":
        await addPrizeCopies(db, actor, b);
        return Response.json(await prizeDesk(db), { headers });
      case "giveaway-prize-bits":
        await addBitsPrize(db, actor, b);
        return Response.json(await prizeDesk(db), { headers });
      case "giveaway-prize-update":
        await updatePrize(db, actor, b);
        return Response.json(await prizeDesk(db), { headers });
      case "giveaway-prize-remove":
        await removePrize(db, actor, b);
        return Response.json(await prizeDesk(db), { headers });
      case "giveaway-prize-change": {
        // Change Tonight's Prize (Dec 17 2026): swap the open drawing's prize or fix its name. announce=true also posts
        // the new prize to Discord #giveaways.
        const r = await changeOpenPrize(db, actor, b);
        if (b.announce === true && r.changed === "prize") await announcePrizeChange(db).catch((e) => console.error("[giveaway] discord update", e instanceof Error ? e.message : e));
        return Response.json(await prizeDesk(db), { headers });
      }
      case "giveaway-prize-photo":
        await setPrizePhoto(db, b);
        return Response.json(await prizeDesk(db), { headers });
      case "giveaway-export":
        return Response.json(await entryExport(db, b, shop), { headers });
      case "giveaway-mail-in":
        await logMailIn(db, actor, b);
        return Response.json(await desk(b), { headers });
      default:
        return Response.json({ error: "Unknown action." }, { status: 400, headers });
    }
  } catch (e) {
    if (e instanceof MailInError || e instanceof PrizeError || (e instanceof Error && SAFE.test(e.message)))
      return Response.json({ error: e.message }, { status: 409, headers });
    throw e;
  }
}
