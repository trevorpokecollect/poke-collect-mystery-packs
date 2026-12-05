// GET /apps/packs/giveaways: the Daily Giveaway's old (Shopify-era) share and referral address. Giveaway shares
// sent from cardbit.com used it until Dec 4 2026 and landed on a 404; send them to the home page's giveaway,
// keeping the friend's ?ref= code so the referral entry still counts.
import type { LoaderFunctionArgs } from "react-router";
import { siteOn } from "../site/store/http.server";

export function loader({ request }: LoaderFunctionArgs) {
  if (!siteOn()) return new Response("Not found", { status: 404 });
  const ref = new URL(request.url).searchParams.get("ref");
  const to = new URLSearchParams({ giveaway: "open" });
  if (ref && /^[0-9a-f-]{36}$/i.test(ref)) to.set("ref", ref);
  return new Response(null, { status: 301, headers: { Location: `/?${to}` } });
}
