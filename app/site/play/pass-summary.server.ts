// Pack Pass subscriber numbers for Card Broker → Customers (Trevor, Dec 6 2026: "let's have our current
// subscriber numbers and estimated monthly subscriber revenue displayed").
//
// - A subscriber is a paying plan whose month has not run out: ACTIVE, PAST_DUE (card failed, the processor is
//   retrying) or CANCELED (keeps perks until the paid month ends). One plan per customer is counted.
// - Left out: staff test passes (provider "comp", never charged) and staff + test accounts.
// - Estimated monthly revenue = list price of every plan that will renew (ACTIVE, not canceled), before
//   processor fees and refunds. Past-due plans are shown on their own as revenue at risk.
// - Collected (30 days) = Pack Pass payments actually credited in the last 30 days, minus refunds/chargebacks.
import type { PrismaClient } from "@prisma/client";
import { testCustomerIds } from "../core/test-accounts.server";
import { COMP_PROVIDER, TIERS } from "./subscriptions.server";

export type PassRow = { customerId: string; tier: string; status: string; provider: string; currentPeriodEnd: Date | null };
export type PassTier = { tier: string; name: string; priceCents: number; subscribers: number; renewing: number; mrrCents: number };
export type PassSummary = {
  subscribers: number;
  renewing: number;
  pastDue: number;
  canceling: number;
  mrrCents: number;
  atRiskCents: number;
  collected30dCents: number;
  tiers: PassTier[];
  at: string;
};

const RANK: Record<string, number> = { ACTIVE: 3, PAST_DUE: 2, CANCELED: 1 };

/** Pure: summarize plan rows (already filtered to paying, non-test customers). */
export function summarizePass(rows: PassRow[], now: Date, collected30dCents = 0): PassSummary {
  const best = new Map<string, PassRow>();
  for (const r of rows) {
    if (r.provider === COMP_PROVIDER || !RANK[r.status]) continue;
    if (!r.currentPeriodEnd) continue;
    // CANCELED counts only until its paid month ends; PAST_DUE stays while the processor retries.
    if (r.status === "CANCELED" && r.currentPeriodEnd <= now) continue;
    const cur = best.get(r.customerId);
    if (!cur || RANK[r.status] > RANK[cur.status]) best.set(r.customerId, r);
  }
  const tiers: PassTier[] = TIERS.map((t) => ({ tier: t.id, name: t.name, priceCents: t.cents, subscribers: 0, renewing: 0, mrrCents: 0 }));
  let pastDue = 0, canceling = 0, atRiskCents = 0;
  for (const r of best.values()) {
    const t = tiers.find((x) => x.tier === r.tier);
    if (!t) continue;
    t.subscribers++;
    if (r.status === "ACTIVE") {
      t.renewing++;
      t.mrrCents += t.priceCents;
    } else if (r.status === "PAST_DUE") {
      pastDue++;
      atRiskCents += t.priceCents;
    } else canceling++;
  }
  return {
    subscribers: tiers.reduce((s, t) => s + t.subscribers, 0),
    renewing: tiers.reduce((s, t) => s + t.renewing, 0),
    pastDue,
    canceling,
    mrrCents: tiers.reduce((s, t) => s + t.mrrCents, 0),
    atRiskCents,
    collected30dCents,
    tiers,
    at: now.toISOString(),
  };
}

export async function passSummary(db: PrismaClient, env: NodeJS.ProcessEnv = process.env, now = new Date()): Promise<PassSummary> {
  const test = await testCustomerIds(db, env);
  const notTest = test.length ? { customerId: { notIn: test } } : {};
  const since = new Date(now.getTime() - 30 * 86_400_000);
  const [rows, paid] = await Promise.all([
    db.siteSubscription.findMany({
      where: { ...notTest, provider: { not: COMP_PROVIDER }, status: { in: ["ACTIVE", "PAST_DUE", "CANCELED"] } },
      select: { customerId: true, tier: true, status: true, provider: true, currentPeriodEnd: true },
    }),
    db.siteSubscriptionPayment.aggregate({ where: { ...notTest, status: "CREDITED", createdAt: { gte: since } }, _sum: { cents: true } }),
  ]);
  return summarizePass(rows, now, paid._sum.cents ?? 0);
}
