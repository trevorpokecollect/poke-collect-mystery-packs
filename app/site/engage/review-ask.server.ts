// Trustpilot review asks (Trevor, Dec 2 2026). Rules this file keeps (Trustpilot guidelines + FTC 16 CFR 465):
//   - No incentives: asking never awards Cardbits, Sparks, XP, entries or anything else.
//   - No gating: we never ask how they feel first, and never route only happy customers to Trustpilot.
//   - No selective asks: every customer who reaches the same moment gets the same ask. The moments are
//     outcome-neutral (a delivered shipment, a 30th paid pack opening). Never add a trigger based on what someone
//     pulled, won, or how much they spent, and never skip customers because they had a problem or a ticket.
// Each ask shows once (state in AppValue "site-review-ask:<customerId>"), and at most one ask per 90 days.
// SITE_REVIEW_FOLLOWUP=on (Dec 25 2026) moves the delivery ask out of the "Your Cards Made It Home!" email and this
// on-site card into one email 5 days after delivery (review-followup.server.ts): one ask per package.
// SITE_REVIEW_ASK=off hides the on-site prompt. The Trustpilot widget stays hidden until TRUSTPILOT_WIDGET=on and
// TRUSTPILOT_BUSINESS_UNIT_ID are set (plan: turn it on at ~20 reviews).
import type { Prisma, PrismaClient } from "@prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;
type Env = NodeJS.ProcessEnv;

export const PACKS_MILESTONE = 30;
export const DELIVERED_WINDOW_DAYS = 14;
export const COOLDOWN_DAYS = 90;
const DAY = 86_400_000;

export function trustpilotConfig(env: Env = process.env) {
  const businessUnitId = (env.TRUSTPILOT_BUSINESS_UNIT_ID || "").trim();
  return {
    /** Trustpilot's "write a review" page for the domain (works on the free plan, no API). */
    reviewUrl: (env.TRUSTPILOT_REVIEW_URL || "https://www.trustpilot.com/evaluate/cardbit.com").trim(),
    profileUrl: (env.TRUSTPILOT_PROFILE_URL || "https://www.trustpilot.com/review/cardbit.com").trim(),
    askOn: env.SITE_REVIEW_ASK !== "off",
    widget: env.TRUSTPILOT_WIDGET === "on" && /^[a-f0-9]{24}$/i.test(businessUnitId) ? { businessUnitId } : null,
  };
}

/** The delivery ask is its own email days later, instead of the delivered email + the on-site card. Off unless "on". */
export const reviewFollowupOn = (env: Env = process.env) => env.SITE_REVIEW_FOLLOWUP === "on";

type State = { asked: Record<string, string>; lastAt?: string };
const keyOf = (customerId: string) => `site-review-ask:${customerId}`;

async function readState(db: Db, customerId: string): Promise<State> {
  const row = await db.appValue.findUnique({ where: { key: keyOf(customerId) } });
  try {
    const s = row ? (JSON.parse(row.value) as State) : null;
    return s && typeof s.asked === "object" ? s : { asked: {} };
  } catch {
    return { asked: {} };
  }
}

export type ReviewAsk =
  | { reason: "delivered"; key: string; cardCount: number; reviewUrl: string }
  | { reason: "packs"; key: string; packs: number; reviewUrl: string };

/** True when this customer was asked (on the site or by email) in the last 90 days, or already about this package. */
export async function askedLately(db: Db, customerId: string, key: string, now = new Date()) {
  const state = await readState(db, customerId);
  return Boolean(state.asked[key]) || Boolean(state.lastAt && now.getTime() - new Date(state.lastAt).getTime() < COOLDOWN_DAYS * DAY);
}

/** The one ask this customer should see now, or null. Same rule for every customer. */
export async function reviewAskFor(db: Db, customerId: string, env: Env = process.env, now = new Date()): Promise<ReviewAsk | null> {
  const cfg = trustpilotConfig(env);
  if (!cfg.askOn) return null;
  const customer = await db.siteCustomer.findUnique({ where: { id: customerId }, select: { closedAt: true, frozenAt: true, signupMethod: true } });
  if (!customer || customer.closedAt || customer.frozenAt || customer.signupMethod === "demo") return null;
  const state = await readState(db, customerId);
  if (state.lastAt && now.getTime() - new Date(state.lastAt).getTime() < COOLDOWN_DAYS * DAY) return null;

  const delivered = reviewFollowupOn(env) ? null : await db.siteShipment.findFirst({
    where: { customerId, status: "DELIVERED", deliveredAt: { gte: new Date(now.getTime() - DELIVERED_WINDOW_DAYS * DAY) } },
    orderBy: { deliveredAt: "desc" },
    select: { id: true, cardCount: true },
  });
  if (delivered && !state.asked[`delivered:${delivered.id}`])
    return { reason: "delivered", key: `delivered:${delivered.id}`, cardCount: delivered.cardCount, reviewUrl: cfg.reviewUrl };

  if (!state.asked[`packs${PACKS_MILESTONE}`]) {
    const packs = await db.siteOpening.count({ where: { customerId, demo: false, reversedAt: null } });
    if (packs >= PACKS_MILESTONE) return { reason: "packs", key: `packs${PACKS_MILESTONE}`, packs, reviewUrl: cfg.reviewUrl };
  }
  return null;
}

export const ASK_ACTIONS = ["shown", "clicked", "dismissed"] as const;
export type AskAction = (typeof ASK_ACTIONS)[number];

/** Records that an ask was shown, clicked, dismissed or emailed. Showing or emailing it once uses it up. */
export async function recordReviewAsk(db: Db, customerId: string, key: string, action: AskAction | "emailed", now = new Date()) {
  if (!/^(delivered:[\w-]{1,40}|packs\d{1,4})$/.test(key)) return false;
  const state = await readState(db, customerId);
  state.asked[key] = state.asked[key] || now.toISOString();
  state.asked[`${key}:${action}`] = now.toISOString();
  state.lastAt = now.toISOString();
  // Keep the record small: drop the oldest entries past 60.
  const entries = Object.entries(state.asked).sort((a, b) => a[1].localeCompare(b[1])).slice(-60);
  state.asked = Object.fromEntries(entries);
  const value = JSON.stringify(state);
  await db.appValue.upsert({ where: { key: keyOf(customerId) }, create: { key: keyOf(customerId), value }, update: { value } });
  return true;
}
