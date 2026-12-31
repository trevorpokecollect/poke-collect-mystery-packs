// GET /api/store/state: catalog + the signed-in customer's wallet, vault, openings and history.
// GET /api/store/state?lite=1: only the header numbers (Cardbits balance, Sparks, signed in or not). Pages that just show the
// header (Rewards, Leaderboard, How It Works, Policies...) used to download the whole ~1.4 MB state for one number
// (Dec 8 2026 speed pass).
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { isTestEmail } from "../site/core/test-accounts.server";
import { balanceOf } from "../site/core/ledger.server";
import { offerPreview, previewHourEnds, previewOffers } from "../site/promos/buyer-offers";
import { mewBar } from "../site/promos/mew.server";
import { siteProgress } from "../site/rewards/rewards.server";
import { storeState } from "../site/store/store.server";
import { json, siteOn } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { stateFor } from "../site/store/packed-state";

export async function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const customer = await currentCustomer(db, request);
  if (new URL(request.url).searchParams.get("lite") === "1") {
    if (!customer) return json({ site: true, lite: true, account: null });
    const [bits, progress] = await Promise.all([balanceOf(db, customer.id), siteProgress(db, customer.id)]);
    return json({ site: true, lite: true, account: { id: customer.id, bits, sparks: progress.sparks, level: progress.level } });
  }
  // ?packed=1 (the storefront, Dec 14 2026): each pack's repeated card bodies sent once (packed-state.ts).
  // state.mew: the Mew Giveaway home bar (Dec 26 - Jan 31; staff preview by cookie), read beside the store state.
  const [store, mew] = await Promise.all([storeState(db, customer), mewBar(db, customer, request.headers.get("cookie")).catch((e) => { console.error("[mew] bar", (e as Error).message); return null; })]);
  // New buyer offers (Dec 23 2026): a staff device with the preview on sees them as a new account would (/new-buyer-offers).
  const preview = offerPreview(request.headers.get("cookie"));
  const state = { ...store, mew, ...(preview && store.account && isTestEmail(store.account.email) ? { account: previewOffers(store.account, preview, Date.now(), process.env, preview === "hour" || preview === "firsthour" ? previewHourEnds(request.headers.get("cookie")) : undefined) } : {}) };
  return json(stateFor(request, state));
}
