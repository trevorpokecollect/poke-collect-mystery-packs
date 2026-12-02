// cardbit.com/review: short link for the Trustpilot review page (printed QR on the shipment card, Dec 2 2026).
// A redirect we own, so the printed code keeps working if the review URL ever changes (TRUSTPILOT_REVIEW_URL).
import { trustpilotConfig } from "../site/engage/review-ask.server";

export const loader = () => {
  if (process.env.CARDBIT_SITE !== "on") return new Response("Not found", { status: 404 });
  return new Response(null, { status: 302, headers: { Location: trustpilotConfig().reviewUrl, "Cache-Control": "no-store" } });
};
