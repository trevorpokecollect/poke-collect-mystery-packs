/**
 * Bottom-of-page strip (Trevor, Dec 17 2026: "add the trustpilot widget to the bottom of the page" + "a small carousel at
 * the bottom of the page" of Mail Day photos). Sits just above the site footer on every page with the app nav
 * (public/site/js/cardbit-site-review.js draws it; data from /api/review-ask and /api/hits-strip).
 *
 * - Photos: the same Mail Day photos as cardbit.com/hits (promos/hits.server.ts), newest delivery first, hidden ones
 *   stay hidden. Collectors agreed in the Mail Day Reward rules (Policies #mail-day) that Cardbit may share the photo on
 *   the website with their Cardbit username; the strip shows only that username, never a real name or address.
 * - Trustpilot: Cardbit's Trustpilot account is on the free plan (Dec 17 2026). Trustpilot's brand rules bar free-plan
 *   businesses from showing their TrustScore or stars on their site (and star TrustBoxes render as a bare logo), and
 *   Trevor doesn't want the "Review us" button. So by default the strip shows only the official Trustpilot logo with
 *   a "Read Our Reviews" link to the profile. Once the plan includes it, TRUSTPILOT_STRIP_TEMPLATE=<TrustBox id>
 *   (e.g. Micro Combo 5419b6ffb0d04a076446a9af) shows the live rating TrustBox instead.
 *
 * SITE_BOTTOM_STRIP: "staff" (default: staff and company test accounts only, the staff preview), "on" (everyone),
 * "off" (no one).
 */
import type { PrismaClient } from "@prisma/client";
import { isTestEmail } from "../core/test-accounts.server";
import { loadHitTiles } from "../promos/hits.server";
import { hitImage } from "../promos/hits";

type Env = NodeJS.ProcessEnv;

/** Cardbit's public Trustpilot business unit (shown on trustpilot.com/review/cardbit.com). */
export const CARDBIT_TP_BUSINESS_UNIT = "6b0f9bbd886ba2aea746a2f7";
export const TP_TEMPLATES = {
  reviewCollector: "56278e9abfbbba0bdcd568bc",
  microCombo: "5419b6ffb0d04a076446a9af",
  microReviewCount: "5419b6a8b0d04a076446a9ad",
  microStar: "5419b732fbfb950b10de65e5",
  mini: "53aa8807dec7e10d38f59f36",
} as const;
const HEIGHTS: Record<string, string> = {
  [TP_TEMPLATES.reviewCollector]: "52px",
  [TP_TEMPLATES.mini]: "150px",
};
export const STRIP_HITS = 12;

export function stripMode(env: Env = process.env): "staff" | "on" | "off" {
  const v = String(env.SITE_BOTTOM_STRIP ?? "").trim().toLowerCase();
  return v === "on" || v === "off" ? v : "staff";
}

/** Whether this visitor (email of the signed-in account, or null) sees the strip. */
export function stripFor(email: string | null | undefined, env: Env = process.env): boolean {
  const mode = stripMode(env);
  if (mode === "on") return true;
  if (mode === "off") return false;
  return isTestEmail(email, env);
}

export function stripWidget(env: Env = process.env) {
  const bu = (env.TRUSTPILOT_BUSINESS_UNIT_ID || "").trim();
  const businessUnitId = /^[a-f0-9]{24}$/i.test(bu) ? bu : CARDBIT_TP_BUSINESS_UNIT;
  const t = (env.TRUSTPILOT_STRIP_TEMPLATE || "").trim();
  if (t === "off") return null;
  // No template = logo + "Read Our Reviews" link only (free plan).
  const templateId = /^[a-f0-9]{24}$/i.test(t) ? t : null;
  return { businessUnitId, templateId, height: templateId ? (HEIGHTS[templateId] ?? "24px") : null };
}

export type StripHit = { img: string; img2x: string; alt: string; who: string; cards: string };

/** Newest shipped hits for the strip; never throws (loadHitTiles shows nothing on a database error). */
export async function stripHits(db: PrismaClient): Promise<StripHit[]> {
  const tiles = await loadHitTiles(db);
  return tiles.slice(0, STRIP_HITS).map((t) => ({
    // the strip tile is 92px (72px on phones): 240 covers 2x/3x screens, 480 only past that
    img: hitImage(t.hit, 240),
    img2x: hitImage(t.hit, 480),
    alt: t.hit.alt,
    who: t.collector?.name ?? t.username,
    cards: t.cards.join(", "),
  }));
}
