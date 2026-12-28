/**
 * Live Trustpilot rating on the site (Trevor, Dec 28 2026: "I just purchased the trustpilot plan that gives us the widget",
 * card "Build both, staff only first"). The Plus plan may show our TrustScore and stars, so three spots carry Trustpilot's own
 * widget (TrustBox), which always shows the current rating:
 *   1. the free pack page for ad clicks, above Get My Free Pack (promos/ad-pack.ts),
 *   2. every pack page, right under the Buy button (assets/cardbit-storefront.js draws the slot),
 *   3. above the footer on every page, in place of the plain "Read Our Reviews On" link (js/cardbit-site-review.js).
 * Not in the sign-in or Buy windows: a tap opens Trustpilot, which could pull someone out of checkout.
 * js/cardbit-site-review.js fills every slot after the page has loaded, and shows the plain link when Trustpilot can't load.
 *
 * SITE_TP_RATING: "staff" (default: staff and company test accounts, plus the free pack page's staff preview), "on" (everyone),
 * "off" (no one). Turn it off if the paid Trustpilot plan ever ends: the Free plan doesn't allow the rating on our site.
 */
import { isTestEmail } from "../core/test-accounts.server";

type Env = NodeJS.ProcessEnv;

/** Cardbit's public Trustpilot business unit (shown on trustpilot.com/review/cardbit.com). */
export const CARDBIT_TP_BUSINESS_UNIT = "6b0f9bbd886ba2aea746a2f7";

export function ratingMode(env: Env = process.env): "staff" | "on" | "off" {
  const v = String(env.SITE_TP_RATING ?? "").trim().toLowerCase();
  return v === "on" || v === "off" ? v : "staff";
}

function unit(env: Env) {
  const bu = (env.TRUSTPILOT_BUSINESS_UNIT_ID || "").trim();
  return /^[a-f0-9]{24}$/i.test(bu) ? bu : CARDBIT_TP_BUSINESS_UNIT;
}

/** The rating for this visitor (email of the signed-in account, or null), or null when they don't see it. */
export function ratingFor(email: string | null | undefined, env: Env = process.env) {
  const mode = ratingMode(env);
  return mode === "on" || (mode === "staff" && isTestEmail(email, env)) ? { businessUnitId: unit(env) } : null;
}

/** The rating on the free pack page: visitors are signed out there, so staff see it through that page's own preview. */
export function adPackRating(preview: boolean, env: Env = process.env) {
  const mode = ratingMode(env);
  return mode === "on" || (mode === "staff" && preview) ? unit(env) : null;
}

/** Keeps the pack page's slot open from the first paint once everyone sees the rating, so the page never shifts. */
export const ratingTag = (env: Env = process.env) => (ratingMode(env) === "on" ? `<script>document.documentElement.classList.add("cb-tp-rate")</script>` : "");
