/**
 * Live Trustpilot rating on the site (Trevor, Dec 28 2026: "I just purchased the trustpilot plan that gives us the widget").
 * The Plus plan may show our TrustScore and stars, so two spots carry Trustpilot's own widget (TrustBox), which always shows the
 * current rating. Trevor, Dec 29 2026: "Lets remove the trustpilot widget on the buy box. Just keep it on mail day hits and the tour."
 *   1. with Mail Day Hits above the footer, in place of the plain "Read Our Reviews On" link (js/cardbit-site-review.js),
 *   2. in the new-collector tour's first step, in place of its "Read Our Reviews" link (js/cardbit-site-tour.js).
 * js/cardbit-site-review.js fills every slot after the page has loaded, and shows the plain link when Trustpilot can't load.
 *
 * SITE_TP_RATING: "staff" (default: staff and company test accounts), "on" (everyone),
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
