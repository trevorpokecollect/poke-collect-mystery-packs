// Trustpilot review asks (Trevor, Dec 2 2026). Rules this file keeps (Trustpilot guidelines + FTC 16 CFR 465):
//   - No incentives: asking never awards Cardbits, Sparks, XP, entries or anything else.
//   - No gating: we never ask how they feel first, and never route only happy customers to Trustpilot.
//   - No selective asks: every customer who reaches the same moment gets the same ask. The moments are
//     outcome-neutral (a delivered shipment, a 30th paid pack opening). Never add a trigger based on what someone
//     pulled, won, or how much they spent, and never skip customers because they had a problem or a ticket.
// Each ask shows once (state in AppValue "site-review-ask:<customerId>"), and at most one ask per 90 days.
// SITE_REVIEW_ASK=off hides the on-site prompt. The Trustpilot widget stays hidden until TRUSTPILOT_WIDGET=on and
// TRUSTPILOT_BUSINESS_UNIT_ID are set (plan: turn it on at ~20 reviews).
import type { Prisma, PrismaClient } from "@prisma/client";
import { isTestEmail } from "../core/test-accounts.server";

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

// ---- Trustpilot invitations after a delivery (Dec 28 2026; review-invite.server.ts has the rules) ----

export function inviteMode(env: Env = process.env): "off" | "staff" | "on" {
  const v = String(env.SITE_REVIEW_INVITES ?? "").trim().toLowerCase();
  return v === "on" || v === "staff" ? v : "off";
}
/** Our own Trustpilot address for trigger emails, or null (then invitations stay off). */
export function inviteAddress(env: Env = process.env): string | null {
  const v = (env.TRUSTPILOT_AFS_EMAIL || "").trim();
  return /^[^\s@]+@([\w-]+\.)*trustpilot\.com$/i.test(v) ? v : null;
}
/** Whether deliveries to this account lead to an invitation. Staff only in "staff"; everyone but staff in "on". */
export function invitesFor(email: string | null | undefined, env: Env = process.env): boolean {
  const mode = inviteMode(env);
  return mode !== "off" && !!inviteAddress(env) && isTestEmail(email, env) === (mode === "staff");
}

/**
 * When this customer was last asked for a review. Before invitations were on, every delivery email asked without a note, so a
 * delivery from before the switch counts as an ask too. `except`: the shipment being delivered now.
 */
export async function lastAskAt(db: Db, customerId: string, env: Env, now: Date, except?: string): Promise<Date | null> {
  const key = `site-review-invites:since:${inviteMode(env)}`;
  const since = await db.appValue.upsert({ where: { key }, create: { key, value: now.toISOString() }, update: {} });
  const state = await readState(db, customerId);
  const before = await db.siteShipment.findFirst({
    where: { customerId, deliveredAt: { gte: new Date(now.getTime() - COOLDOWN_DAYS * DAY), lt: new Date(since.value) }, ...(except ? { id: { not: except } } : {}) },
    orderBy: { deliveredAt: "desc" },
    select: { deliveredAt: true },
  });
  const times = [state.lastAt ? new Date(state.lastAt).getTime() : 0, before?.deliveredAt?.getTime() ?? 0];
  const last = Math.max(...times);
  return last ? new Date(last) : null;
}

/** The one ask this customer should see now, or null. Same rule for every customer. */
export async function reviewAskFor(db: Db, customerId: string, env: Env = process.env, now = new Date()): Promise<ReviewAsk | null> {
  const cfg = trustpilotConfig(env);
  if (!cfg.askOn) return null;
  const customer = await db.siteCustomer.findUnique({ where: { id: customerId }, select: { email: true, closedAt: true, frozenAt: true, signupMethod: true } });
  if (!customer || customer.closedAt || customer.frozenAt || customer.signupMethod === "demo") return null;
  const state = await readState(db, customerId);
  // With invitations on, a delivery is asked about by email, so only the 30th-pack ask is left here.
  const invites = invitesFor(customer.email, env);
  if (invites) {
    const last = await lastAskAt(db, customerId, env, now);
    if (last && now.getTime() - last.getTime() < COOLDOWN_DAYS * DAY) return null;
  }
  if (state.lastAt && now.getTime() - new Date(state.lastAt).getTime() < COOLDOWN_DAYS * DAY) return null;

  const delivered = invites ? null : await db.siteShipment.findFirst({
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

/** Records that an ask was shown (or clicked / dismissed). Showing it once uses it up. */
export async function recordReviewAsk(db: Db, customerId: string, key: string, action: AskAction, now = new Date()) {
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
