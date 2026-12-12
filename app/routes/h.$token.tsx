// cardbit.com/h/<token>: a Shared Hit link (app/site/engage/share-hit.server.ts). Goes to the pack page the hit came
// from with the sharer's invite code. Nothing is paid here (link previews and bots fetch this URL); the landing page's
// script reports the visit to /api/share-hit.
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { SITE_ENABLED, notFound } from "../site/shell.server";
import { shareHitTarget } from "../site/engage/share-hit.server";
import { referralCode, referralsOn } from "../site/engage/referrals.server";

export const loader = async ({ params }: LoaderFunctionArgs) => {
  if (!SITE_ENABLED()) return notFound();
  const to = await shareHitTarget(db, String(params.token ?? ""), (id) => (referralsOn() ? referralCode(db, id) : Promise.resolve(null)));
  return new Response(null, { status: 302, headers: { Location: to ?? "/", "Cache-Control": "no-store", "Referrer-Policy": "strict-origin-when-cross-origin" } });
};
