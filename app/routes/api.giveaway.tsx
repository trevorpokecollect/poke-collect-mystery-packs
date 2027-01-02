// GET/POST /api/giveaway: the site's Daily Giveaway entry window. Same request and response shapes as
// the Shopify proxy route (proxy.api.giveaway.tsx); consent comes from the site's email signup.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { json, sameOriginJson, siteOn } from "../site/store/http.server";
import { enterOrBonus } from "../giveaway/entries.server";
import { customerView, promptView } from "../giveaway/service.server";
import { SITE_GIVEAWAY_SHOP as shop, giveawayHeld, giveawaySignedUp } from "../site/promos/promos.server";
import { gateApi } from "../site/waitlist/gate.server";
import { throttle } from "../site/core/memo.server";
import { drawWindow } from "../giveaway/rules";
import { ensureSitePrize, prizeTitles, roundPrize } from "../site/promos/giveaway-prizes.server";
import { boostView } from "../site/promos/giveaway-boost.server";
import { settleAndNotify } from "../site/promos/giveaway-notify.server";
import { pastWinners, pastWinnersOn } from "../site/promos/giveaway-winners.server";
import { whatnotStep, whatnotStepPreview } from "../site/promos/whatnot-step.server";
import { TWIN_MESSAGE, giveawayTwin, noteTwin } from "../site/promos/giveaway-twins.server";

const SAFE = /^(Enter today|Choose an|Your entry|Visit Whatnot|Confirm you|The daily|Email subscription)/;

async function handle(request: Request, mutate: boolean) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const customer = await currentCustomer(db, request);
  const id = customer?.id ?? null;
  if (mutate && (!customer || request.method !== "POST")) return json({ error: "Sign in to enter." }, 403);
  if (mutate && !sameOriginJson(request)) return json({ error: "Use the giveaway page to enter." }, 415);
  // Past Winners (Jan 1 2027): its own read, only when the window opens, so the giveaway itself never waits for it.
  if (!mutate && new URL(request.url).searchParams.get("view") === "winners")
    return json({ winners: pastWinnersOn(customer) ? await pastWinners(db, id).catch((e) => (console.error("[giveaway-winners]", e instanceof Error ? e.message : e), [])) : [] });
  try {
    // Lazy close; never blocks the window. At most every 30 s per copy of the site (the giveaway clock job also settles).
    if (!mutate) await throttle("giveaway/settle", 30_000, () => settleAndNotify(db)).catch(() => 0);
    // Rotating prizes (Dec 8 2026): freeze the open drawing's prize the first time anyone looks.
    await throttle("giveaway/prize", 15_000, () => ensureSitePrize(db)).catch(() => null);
    const prize = await roundPrize(db, drawWindow(new Date()).day).catch(() => null);
    const held = customer ? await giveawayHeld(db, customer) : false;
    const prompt = new URL(request.url).searchParams.get("view") === "prompt";
    if (prompt && !mutate) {
      const view = await promptView(db, id, shop);
      return json("held" in view ? { ...view, held: view.held || held, prizeInfo: prize } : { ...view, prizeInfo: prize });
    }
    const opted = id ? await giveawaySignedUp(db, id) : false; // email news + text alerts (Dec 6 2026)
    if (mutate) {
      if (held) return json({ error: "Your entry is under review." }, 409);
      if (!opted) return json({ error: "Join Cardbit email news and text alerts before entering." }, 403);
      // One person, one account (Dec 15 2026): a newer account linked to an older entrant can't add entries.
      const twin = await giveawayTwin(db, id!).catch(() => null);
      if (twin) {
        await noteTwin(db, id!, twin).catch(() => null);
        console.warn(`[giveaway-duplicate] blocked via=${twin.via}`);
        return json({ error: TWIN_MESSAGE, code: "duplicate_account" }, 403);
      }
      const raw = await request.text();
      if (raw.length > 2048) return json({ error: "Request is too large." }, 413);
      const body = JSON.parse(raw);
      if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Invalid request." }, 400);
      if (prompt && (body.intent !== "enter" || typeof body.expectedDay !== "string")) return json({ error: "Choose today's giveaway." }, 400);
      const receipt = await enterOrBonus(db, id!, body, shop);
      if (prompt) return json(receipt);
    }
    const view = await customerView(db, id, opted, shop);
    // Double Giveaway Entries (Dec 17 2026): the window shows the boosted paid rate and a tag; staff see an upcoming one.
    const boost = await boostView(db, customer?.email ?? null).catch(() => null);
    if (boost) Object.assign(view, { purchaseEntries: view.purchaseEntries * boost.multiplier, entryBoost: boost });
    // Hours when every action counts twice (Dec 30 2026): the window shows what each one adds right now.
    if (boost?.all && boost.live) Object.assign(view, { shareEntries: view.shareEntries * 2, discordEntries: view.discordEntries * 2, freeBoost: 2 });
    // The big Whatnot button (Dec 26 2026), for accounts that have it; a failed lookup leaves today's step.
    const sample = !mutate && new URL(request.url).searchParams.get("whatnot") === "preview" ? whatnotStepPreview(view, customer) : null;
    const step = sample ? sample.whatnotStep : await whatnotStep(db, customer, view, { request }).catch(() => null);
    if (step) Object.assign(view, sample, { whatnotStep: step });
    const titles = await prizeTitles(db, view.winners.map((w) => w.day));
    const winners = view.winners.map((w) => ({ ...w, prize: titles.get(w.day) ?? null }));
    return json({ ...view, winners, ...(pastWinnersOn(customer) ? { pastWinners: true } : {}), held: view.held || held, prizeInfo: prize });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    return json({ error: SAFE.test(msg) ? msg : "Giveaway details are unavailable. Try again." }, 409);
  }
}
export const loader = ({ request }: LoaderFunctionArgs) => handle(request, false);
export const action = ({ request }: ActionFunctionArgs) => handle(request, true);
