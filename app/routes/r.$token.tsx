// cardbit.com/r/<token>: a Rip Replay (app/site/engage/replay.server.ts). Plays a collector's saved opening again from
// its stored cards. Read-only: nothing is drawn, reserved or awarded here. Only when CARDBIT_SITE=on.
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { SITE_ENABLED, htmlResponse, notFound } from "../site/shell.server";
import { gatePage } from "../site/waitlist/gate.server";
import { countReplayView, replayView } from "../site/engage/replay.server";
import { replayPage } from "../site/engage/replay-page.server";
import { isBot } from "../site/analytics/track.server";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  if (!SITE_ENABLED()) return notFound();
  const gated = gatePage(request);
  if (gated) return gated;
  const token = String(params.token ?? "");
  const [view, viewer] = await Promise.all([replayView(db, token), currentCustomer(db, request).catch(() => null)]);
  if (!view) return htmlResponse(replayPage(null, null), 404);
  const own = Boolean(viewer && (await db.siteReplay.findUnique({ where: { token }, select: { customerId: true } }))?.customerId === viewer.id);
  if (!own && !isBot(request.headers.get("user-agent") || "")) await countReplayView(db, token).catch(() => {});
  return htmlResponse(replayPage(view, { own, signedIn: Boolean(viewer) }));
};
