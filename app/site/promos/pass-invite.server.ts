import type { PrismaClient, Prisma } from "@prisma/client";
import { activeTier, firstMonthBonus, firstMonthEligible, firstMonthPct, subscriptionsOn, TIERS } from "../play/subscriptions.server";

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Pack Pass invite for repeat buyers (Trevor, Dec 7 2026: "push Pack Pass to anyone who has bought twice, lead with
 * the +20% first month"). Shown on the site to an account with 2+ paid Cardbits top-ups, no live Pack Pass, and no
 * Pack Pass payment ever (so the +20% first-month bonus still applies). Shown in the Buy Cardbits window and on the
 * Cardbits Added screen (no site-wide bar: Trevor, Dec 7 2026). SITE_PASS_INVITE_TOPUPS sets the count
 * (default 2; 0 turns the invite off). Gift card purchases and refunded or charged-back top-ups don't count.
 */
export const inviteTopups = (env: NodeJS.ProcessEnv = process.env) => {
  const n = Number(env.SITE_PASS_INVITE_TOPUPS ?? 2);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

export type PassInvite = { pct: number; topups: number; need: number; bonus: Record<string, number> } | null;

export async function passInvite(db: Db, customerId: string, env: NodeJS.ProcessEnv = process.env): Promise<PassInvite> {
  const need = inviteTopups(env), pct = firstMonthPct(env);
  if (!need || !pct || !subscriptionsOn(env)) return null;
  const topups = await db.siteTopup.count({ where: { customerId, kind: "CARDBITS", status: { in: ["CREDITED", "CHARGEBACK_WON"] } } });
  // One short of the count still gets the offer, so the "Cardbits Added" screen can show it right after the top-up
  // that reaches the count (the client checks topups + 1 >= need there, and topups >= need in the Buy window).
  if (topups < need - 1) return null;
  if (await activeTier(db, customerId)) return null;
  if (!(await firstMonthEligible(db, customerId))) return null;
  return { pct, topups, need, bonus: Object.fromEntries(TIERS.map((t) => [t.id, firstMonthBonus(t, env)])) };
}
