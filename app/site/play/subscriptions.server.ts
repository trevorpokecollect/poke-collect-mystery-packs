// Cardbit Club subscriptions (standalone site). Trevor, Nov 24 2026: Boxed.gg-style monthly plans that
// give guaranteed Cardbits + a bonus each month, faster XP, bonus Sparks, portrait frames (all tiers), every emote unlocked for chat and pack reactions (Pro+; Legendary on Ultimate) and a chat perk.
//
// Guardrails:
// - OFF unless SITE_SUBSCRIPTIONS=on. Sign-ups go through Stripe Billing when SITE_PASS_PROVIDER=stripe
//   (payments/stripe-subscriptions.server.ts), otherwise Coinflow plans (SITE_COINFLOW_PLAN_<TIER>).
// - A subscription never adds Daily Spins, giveaway entries or leaderboard points. Sweepstakes stay
//   free to enter on equal terms.
// - Each paid month credits the wallet once per processor payment id: SUBSCRIPTION (paid part) and
//   BONUS (promotional part) as separate ledger rows. Refunds/chargebacks claw back like top-ups.
// - A cool-off or self-exclusion cancels renewal at the processor and pauses perks' purchases.
import { clawUnlocks, settlePassUnlocks } from "../promos/unlock.server";
import type { Prisma, PrismaClient, SiteSubscription } from "@prisma/client";
import { applyLedger, balanceOf } from "../core/ledger.server";
import { reclaimVaultCards } from "../payments/reclaim.server";
import { clawMilestones } from "../promos/milestones.server";
import { PLAN } from "./plan-brand";
import { advisoryLock } from "../core/lock-wait.server";

type Db = PrismaClient | Prisma.TransactionClient;
type Tx = Prisma.TransactionClient;

export type TierId = "plus" | "pro" | "ultimate";
export type Tier = {
  id: TierId;
  name: string;
  cents: number;
  /** Marketing amount (e.g. 2,500 + 375). Paid part = cents; the rest is recorded as BONUS. */
  monthlyBits: number;
  bonusBits: number;
  xpBonusPct: number;
  sparksBonusPct: number;
};

// Monthly bonus Cardbits: Plus 15%, Pro 20%, Ultimate 25% of the plan's monthly Cardbits (Trevor, Dec 21 2026;
// was 2% / 3% / 5% from Dec 1 2026). Renewals credit whatever TIERS says when the invoice is paid.
export const TIERS: Tier[] = [
  { id: "plus", name: "Plus", cents: 2499, monthlyBits: 2500, bonusBits: 375, xpBonusPct: 15, sparksBonusPct: 5 },
  { id: "pro", name: "Pro", cents: 4999, monthlyBits: 5000, bonusBits: 1000, xpBonusPct: 25, sparksBonusPct: 10 },
  { id: "ultimate", name: "Ultimate", cents: 19999, monthlyBits: 20000, bonusBits: 5000, xpBonusPct: 50, sparksBonusPct: 15 },
];
export const tierById = (id: unknown) => TIERS.find((t) => t.id === id) ?? null;
/** Ledger split for one paid month: paid Cardbits = dollars paid (100/$1); everything above is bonus. */
export const monthlyCredit = (t: Tier) => ({ paid: t.cents, bonus: t.monthlyBits + t.bonusBits - t.cents });
/**
 * First-month bonus (Trevor, Dec 6 2026): an account's first paid Pack Pass month adds +20% of the plan's monthly
 * Cardbits as bonus Cardbits (Plus +500, Pro +1,000, Ultimate +4,000). Once per account, no cap. It rides in the
 * payment's bonusBits, so a refund or chargeback takes it back with the rest. Retired Dec 21 2026 (Trevor: no first-month bonus; the first-month offer is the pass_discount event, bonus tiers are 15/20/25% every month). Default 0; SITE_PASS_FIRST_MONTH_PCT=N turns it back on.
 */
export const firstMonthPct = (env: NodeJS.ProcessEnv = process.env) => {
  const n = Number(env.SITE_PASS_FIRST_MONTH_PCT ?? 0);
  return Number.isFinite(n) && n > 0 ? Math.min(100, Math.floor(n)) : 0;
};
export const firstMonthBonus = (t: Tier, env: NodeJS.ProcessEnv = process.env) => Math.floor((t.monthlyBits * firstMonthPct(env)) / 100);
/** Whether this account's next paid month would be its first (no Pack Pass payment ever, refunded ones included). */
/** A plan price after a first-month percent-off coupon (Stripe rounds the discount to the nearest cent). */
export const discountedCents = (cents: number, pct: number) => cents - Math.round((cents * pct) / 100);

export async function firstMonthEligible(db: Db, customerId: string) {
  return (await db.siteSubscriptionPayment.count({ where: { customerId } })) === 0;
}

export const subscriptionsOn = (env: NodeJS.ProcessEnv = process.env) => env.SITE_SUBSCRIPTIONS === "on";
export const ACTIVE_STATUSES = ["ACTIVE", "PAST_DUE"] as const;
/**
 * Staff test passes (Trevor, Nov 30 2026: "my account needs Ultimate to test features"). A row with this
 * provider is a comp: no processor, no payment row (so never revenue), no monthly Cardbits. Its perks apply
 * even while SITE_SUBSCRIPTIONS is off, so staff can test before plans open. Granted on /staff/stock.
 */
export const COMP_PROVIDER = "comp";
/** Which rows can give perks right now: every plan when plans are on, otherwise staff test passes only. */
const perkRows = () => (subscriptionsOn() ? {} : { provider: COMP_PROVIDER });
/** Perks continue this long after a missed renewal while the processor retries. */
const GRACE_MS = 3 * 86_400_000;

export class SubscriptionError extends Error {
  constructor(readonly code: string, message: string, readonly status = 409) {
    super(message);
    this.name = "SubscriptionError";
  }
}

/** The customer's current subscription row (active, past due or pending), if any. */
export async function currentSubscription(db: Db, customerId: string) {
  return db.siteSubscription.findFirst({
    where: { customerId, status: { in: ["PENDING", "ACTIVE", "PAST_DUE"] } },
    orderBy: { createdAt: "desc" },
  });
}

/**
 * When a plan's perks stop. A renewing plan keeps them for GRACE_MS past its paid month: the processor collects a renewal
 * some time after the month ends, and until that payment arrives the row still shows the old end date (Jan 1 2027, before
 * the first renewals: perks would have switched off in between). A canceled plan and a staff test pass end on their date.
 */
const perksUntil = (s: { status: string; provider: string; currentPeriodEnd: Date | null }) =>
  (s.currentPeriodEnd?.getTime() ?? 0) + (s.status === "PAST_DUE" || (s.status === "ACTIVE" && s.provider !== COMP_PROVIDER) ? GRACE_MS : 0);

/**
 * Tier whose perks apply right now: paid through the current month (also after a cancel, until the
 * month ends), plus a short grace while a failed renewal is retried.
 */
export async function activeTier(db: Db, customerId: string, now = new Date()): Promise<Tier | null> {
  const s = await db.siteSubscription.findFirst({
    where: { customerId, ...perkRows(), status: { in: ["ACTIVE", "PAST_DUE", "CANCELED"] }, currentPeriodEnd: { gt: new Date(now.getTime() - GRACE_MS) } },
    orderBy: { currentPeriodEnd: "desc" },
  });
  if (!s?.currentPeriodEnd) return null;
  const until = perksUntil(s);
  return until > now.getTime() ? tierById(s.tier) : null;
}

/** activeTier for many customers at once (leaderboard): customerId -> tier, only for those with perks now. */
export async function activeTiers(db: Db, customerIds: string[], now = new Date()): Promise<Map<string, Tier>> {
  const out = new Map<string, Tier>();
  if (!customerIds.length) return out;
  const rows = await db.siteSubscription.findMany({
    where: { customerId: { in: customerIds }, ...perkRows(), status: { in: ["ACTIVE", "PAST_DUE", "CANCELED"] }, currentPeriodEnd: { gt: new Date(now.getTime() - GRACE_MS) } },
    orderBy: { currentPeriodEnd: "desc" },
  });
  for (const s of rows) {
    if (out.has(s.customerId) || !s.currentPeriodEnd) continue;
    const until = perksUntil(s);
    const tier = until > now.getTime() ? tierById(s.tier) : null;
    if (tier) out.set(s.customerId, tier);
  }
  return out;
}

/** Record a sign-up started with the processor (first payment then confirms it via webhook). */
export async function startSubscription(db: PrismaClient, input: { customerId: string; tier: TierId; provider: string; providerRef: string }) {
  const tier = tierById(input.tier);
  if (!tier) throw new SubscriptionError("invalid", "Choose a plan.", 400);
  return db.$transaction(async (tx) => {
    await advisoryLock(tx, `site-customer:${input.customerId}`);
    const cur = await currentSubscription(tx, input.customerId);
    if (cur && cur.providerRef !== input.providerRef) throw new SubscriptionError("exists", `You already have a ${PLAN.name} plan. Cancel it before switching.`);
    if (cur) return cur;
    return tx.siteSubscription.create({ data: { customerId: input.customerId, tier: tier.id, provider: input.provider, providerRef: input.providerRef, status: "PENDING" } });
  });
}

async function lockSub(tx: Tx, providerRef: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "SiteSubscription" WHERE "providerRef" = ${providerRef} FOR UPDATE`;
  return rows.length ? tx.siteSubscription.findUniqueOrThrow({ where: { id: rows[0].id } }) : null;
}

const addMonth = (d: Date) => {
  const x = new Date(d);
  x.setUTCMonth(x.getUTCMonth() + 1);
  return x;
};

/**
 * One paid month (first payment or renewal). Idempotent per processor payment id. The amount must
 * match the plan exactly. Returns "credited", "replay" or an "ignored:"/"rejected:" reason.
 */
export async function creditSubscriptionPayment(
  db: PrismaClient,
  input: { providerRef: string; paymentId: string; cents: number; currency?: string; paidAt?: Date; tier?: string | null; firstMonthOffPct?: number | null },
): Promise<string> {
  return db.$transaction(async (tx) => {
    const s = await lockSub(tx, input.providerRef);
    if (!s) return "ignored:unknown_subscription";
    // A plan switch scheduled on Manage Pack Pass takes effect with the first payment at the new price.
    const switched = tierById(input.tier);
    const tier = switched && switched.id !== s.tier && switched.cents === input.cents ? switched : tierById(s.tier);
    if (!tier) return "rejected:unknown_tier";
    const prior = await tx.siteSubscriptionPayment.findUnique({ where: { paymentId: input.paymentId } });
    if (prior) return "replay";
    // First month off (pass_discount event, Dec 21 2026): only an account's first paid month, at exactly the
    // coupon's price (Stripe rounds the discount to the cent, so allow 1 cent either way).
    const firstEligible = await firstMonthEligible(tx, s.customerId);
    const offPct = firstEligible && input.firstMonthOffPct && input.firstMonthOffPct >= 5 && input.firstMonthOffPct <= 50 ? input.firstMonthOffPct : 0;
    const discounted = offPct > 0 && Math.abs(input.cents - discountedCents(tier.cents, offPct)) <= 1;
    if ((input.cents !== tier.cents && !discounted) || (input.currency || "USD").toUpperCase() !== "USD") {
      console.error("[site] subscription amount mismatch", s.id, input.cents, input.currency);
      return "rejected:amount_mismatch";
    }
    const paidAt = input.paidAt ?? new Date();
    const start = s.currentPeriodEnd && s.currentPeriodEnd > paidAt ? s.currentPeriodEnd : paidAt;
    const end = addMonth(start);
    const full = monthlyCredit(tier);
    // A discounted first month still adds the plan's full monthly Cardbits, but only the Cardbits actually
    // paid for count as purchased; the discount part is promotional (Bonus) so the ledger stays honest.
    const paid = discounted ? input.cents : full.paid;
    const monthBonus = full.bonus + (discounted ? full.paid - input.cents : 0);
    // The discounted first month replaces the first-month bonus Cardbits (Dec 21 2026).
    const first = firstEligible && !discounted ? firstMonthBonus(tier) : 0;
    const bonus = monthBonus + first;
    const pay = await tx.siteSubscriptionPayment.create({
      data: { subscriptionId: s.id, customerId: s.customerId, paymentId: input.paymentId, cents: discounted ? input.cents : tier.cents, paidBits: paid, bonusBits: bonus, periodStart: start, periodEnd: end },
    });
    await applyLedger(tx, { customerId: s.customerId, delta: paid, kind: "SUBSCRIPTION", idempotencyKey: `sub:${pay.id}:paid`, ref: input.paymentId, note: `${PLAN.name} ${tier.name} monthly Cardbits` });
    if (monthBonus > 0)
      await applyLedger(tx, { customerId: s.customerId, delta: monthBonus, kind: "BONUS", idempotencyKey: `sub:${pay.id}:bonus`, ref: input.paymentId, note: `${PLAN.name} ${tier.name} bonus` });
    if (first > 0)
      await applyLedger(tx, { customerId: s.customerId, delta: first, kind: "BONUS", idempotencyKey: `sub:${pay.id}:first`, ref: input.paymentId, note: `${PLAN.name} first month +${firstMonthPct()}% bonus` });
    await tx.siteSubscription.update({ where: { id: s.id }, data: { status: s.status === "CANCELED" ? "CANCELED" : "ACTIVE", currentPeriodEnd: end, ...(tier.id !== s.tier ? { tier: tier.id } : {}) } });
    await settlePassUnlocks(tx, s.customerId, pay.id); // a first Pack Pass month acts as the first top-up (Dec 6 2026)
    return "credited";
  });
}

/** Processor says the subscription ended (canceled, expired) or a renewal failed. */
export async function markSubscription(db: PrismaClient, providerRef: string, status: "CANCELED" | "EXPIRED" | "PAST_DUE", reason?: string) {
  return db.$transaction(async (tx) => {
    const s = await lockSub(tx, providerRef);
    if (!s) return "ignored:unknown_subscription";
    if (s.status === status || s.status === "EXPIRED") return "replay";
    await tx.siteSubscription.update({
      where: { id: s.id },
      data: { status, canceledAt: status === "PAST_DUE" ? s.canceledAt : (s.canceledAt ?? new Date()), cancelReason: reason?.slice(0, 200) ?? s.cancelReason },
    });
    return status.toLowerCase();
  });
}

/** Refund or chargeback of one subscription payment: take back what's left, record the rest as owed. */
export async function reverseSubscriptionPayment(db: PrismaClient, paymentId: string, kind: "REFUND" | "CHARGEBACK") {
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "SiteSubscriptionPayment" WHERE "paymentId" = ${paymentId} FOR UPDATE`;
    if (!rows.length) return "ignored:unknown_payment";
    const p = await tx.siteSubscriptionPayment.findUniqueOrThrow({ where: { id: rows[0].id } });
    const key = `${kind.toLowerCase()}:sub:${p.id}`;
    if (await tx.siteLedger.findUnique({ where: { idempotencyKey: key } })) return "replay";
    const want = p.paidBits + p.bonusBits - p.clawedBits;
    const balance = await balanceOf(tx, p.customerId);
    const taken = Math.max(0, Math.min(balance, want));
    if (taken > 0) await applyLedger(tx, { customerId: p.customerId, delta: -taken, kind, idempotencyKey: key, ref: p.id, note: `${PLAN.name} ${kind.toLowerCase()}` });
    // Spent already: take unshipped vault cards back to cover what's owed (Trevor, Dec 2).
    const back = want - taken > 0 ? await reclaimVaultCards(tx, { customerId: p.customerId, owedBits: want - taken, key, kind, ref: p.id, label: `${PLAN.name} ${kind === "REFUND" ? "refund" : "chargeback"}` }) : null;
    const recovered = back?.recoveredBits ?? 0;
    const owed = want - taken - recovered;
    await tx.siteSubscriptionPayment.update({ where: { id: p.id }, data: { status: kind === "REFUND" ? "REFUNDED" : "CHARGEBACK", clawedBits: { increment: taken + recovered }, owedBits: { increment: owed } } });
    await clawUnlocks(tx, { id: p.id, customerId: p.customerId }, kind); // what this month released as the first purchase
    await clawMilestones(tx, p.customerId, p.id, kind); // Collector Milestones lifetime paid dropped (Dec 6 2026)
    if (kind === "CHARGEBACK") {
      await tx.siteCustomer.update({ where: { id: p.customerId }, data: { frozenAt: new Date() } });
      await tx.siteSubscription.update({ where: { id: p.subscriptionId }, data: { status: "CANCELED", canceledAt: new Date(), cancelReason: "chargeback" } });
    }
    const tail = back?.cards ? `:cards_${back.cards}` : "";
    return owed ? `${kind.toLowerCase()}:owed_${owed}${tail}` : `${kind.toLowerCase()}${tail}`;
  });
}

/** Customer asks to stop renewing. Perks last until the paid month ends. */
export async function requestCancel(db: PrismaClient, customerId: string, cancelAtProcessor: (s: SiteSubscription) => Promise<void>, reason = "customer") {
  const s = await currentSubscription(db, customerId);
  if (!s) throw new SubscriptionError("not_found", "You don't have an active plan.", 404);
  if (s.provider === COMP_PROVIDER) throw new SubscriptionError("comp", "This is a staff test pass. Staff end it on the stock desk.", 409);
  await cancelAtProcessor(s);
  await db.siteSubscription.update({ where: { id: s.id }, data: { status: "CANCELED", canceledAt: new Date(), cancelReason: reason } });
  return s;
}

/** Subscriber XP and Sparks on top of a paid opening's base rewards. Idempotent per opening. */
export async function subscriberBonusForOpening(
  tx: Tx,
  shop: string,
  customerId: string,
  openingId: string,
  base: { xp: number; sparks: number },
  award: { xp: (input: { shop: string; customerId: string; eventKey: string; kind: string; xp: number; source?: string }) => Promise<unknown> },
) {
  const tier = await activeTier(tx, customerId);
  if (!tier) return { xp: 0, sparks: 0 };
  const xp = Math.floor((base.xp * tier.xpBonusPct) / 100);
  if (xp > 0) await award.xp({ shop, customerId, eventKey: `sub-xp:site-open:${openingId}`, kind: "subscriber_bonus", xp, source: openingId });
  let sparks = Math.floor((base.sparks * tier.sparksBonusPct) / 100);
  if (sparks > 0) {
    const eventKey = `sub-spark:site-open:${openingId}`;
    const existing = await tx.cardbitSparkTxn.findUnique({ where: { shop_eventKey: { shop, eventKey } } });
    if (existing) sparks = existing.delta;
    else {
      await tx.$executeRaw`INSERT INTO "CardbitSparkWallet" (shop, "customerId") VALUES (${shop}, ${customerId}) ON CONFLICT (shop, "customerId") DO NOTHING`;
      await tx.cardbitSparkTxn.create({ data: { shop, customerId, eventKey, kind: "award", delta: sparks, source: openingId, note: `${PLAN.name} ${tier.name} +${tier.sparksBonusPct}%` } });
      await tx.cardbitSparkWallet.update({ where: { shop_customerId: { shop, customerId } }, data: { balance: { increment: sparks } } });
    }
  }
  return { xp, sparks };
}

/** What the plans page and store state show. */
export async function subscriptionView(db: Db, customerId: string | null) {
  const on = subscriptionsOn();
  if (!customerId) return { enabled: on, tiers: TIERS, current: null, perksTier: null };
  const [cur, perks] = await Promise.all([
    db.siteSubscription.findFirst({ where: { customerId }, orderBy: { createdAt: "desc" } }),
    activeTier(db, customerId),
  ]);
  return {
    enabled: on,
    tiers: TIERS,
    current: cur ? { tier: cur.tier, provider: cur.provider, comp: cur.provider === COMP_PROVIDER, status: cur.status, currentPeriodEnd: cur.currentPeriodEnd?.toISOString() ?? null, canceledAt: cur.canceledAt?.toISOString() ?? null } : null,
    perksTier: perks?.id ?? null,
  };
}

// ---------- Staff test passes ----------

const COMP_MAX_DAYS = 365;

/**
 * Give one account a plan's perks for testing. No charge, no payment row, no Cardbits: only the perks.
 * Replaces any earlier test pass on the account; refuses if the account has a real (processor) plan.
 * Logged as a SiteStaffAction "comp-plan"; a retried click with the same requestId does nothing.
 */
export async function grantCompPass(
  db: PrismaClient,
  actor: string,
  input: { email: unknown; tier: unknown; days: unknown; requestId: unknown },
  now = new Date(),
) {
  const tier = tierById(input.tier);
  if (!tier) throw new SubscriptionError("tier", "Pick Plus, Pro or Ultimate.", 422);
  const days = Number(String(input.days ?? "").trim());
  if (!Number.isInteger(days) || days < 1 || days > COMP_MAX_DAYS) throw new SubscriptionError("days", `Days must be 1 to ${COMP_MAX_DAYS}.`, 422);
  const email = String(input.email ?? "").trim().toLowerCase();
  const requestId = String(input.requestId ?? "").slice(0, 100) || null;
  const c = email ? await db.siteCustomer.findFirst({ where: { email } }) : null;
  if (!c) throw new SubscriptionError("customer", "No account with that email.", 404);
  if (requestId && (await db.siteStaffAction.findUnique({ where: { requestId } }))) return { replay: true, email: c.email, tier, until: null as Date | null };
  const until = new Date(now.getTime() + days * 86_400_000);
  await db.$transaction(async (tx) => {
    const live = await tx.siteSubscription.findMany({ where: { customerId: c.id, status: { in: ["PENDING", "ACTIVE", "PAST_DUE"] } } });
    if (live.some((s) => s.provider !== COMP_PROVIDER)) throw new SubscriptionError("paid", "This account has a paid plan. Test passes are for accounts without one.", 409);
    await tx.siteSubscription.updateMany({ where: { customerId: c.id, provider: COMP_PROVIDER, status: { in: ["ACTIVE", "PAST_DUE"] } }, data: { status: "EXPIRED", canceledAt: now, cancelReason: "comp_replaced" } });
    const s = await tx.siteSubscription.create({
      data: { customerId: c.id, tier: tier.id, provider: COMP_PROVIDER, providerRef: `comp:${c.id}:${now.getTime()}`, status: "ACTIVE", currentPeriodEnd: until },
    });
    await tx.siteStaffAction.create({ data: { action: "comp-plan", actor, customerId: c.id, reason: "Staff test pass (no charge, no Cardbits)", requestId, detail: { subscriptionId: s.id, tier: tier.id, until: until.toISOString() } } });
  });
  return { replay: false, email: c.email, tier, until };
}

/** End an account's staff test pass now. Perks stop at once (no paid month to run out). */
export async function endCompPass(db: PrismaClient, actor: string, input: { email: unknown }, now = new Date()) {
  const email = String(input.email ?? "").trim().toLowerCase();
  const c = email ? await db.siteCustomer.findFirst({ where: { email } }) : null;
  if (!c) throw new SubscriptionError("customer", "No account with that email.", 404);
  const live = await db.siteSubscription.findMany({ where: { customerId: c.id, provider: COMP_PROVIDER, status: { in: ["ACTIVE", "PAST_DUE"] } } });
  if (!live.length) throw new SubscriptionError("none", "That account has no test pass.", 404);
  await db.$transaction(async (tx) => {
    await tx.siteSubscription.updateMany({ where: { id: { in: live.map((s) => s.id) } }, data: { status: "EXPIRED", canceledAt: now, currentPeriodEnd: now, cancelReason: "comp_ended" } });
    await tx.siteStaffAction.create({ data: { action: "end-comp-plan", actor, customerId: c.id, detail: { subscriptionIds: live.map((s) => s.id) } } });
  });
  return { email: c.email, ended: live.length };
}

/** Accounts with a test pass running now, for the stock desk. */
export async function compPasses(db: Db, now = new Date()) {
  const rows = await db.siteSubscription.findMany({ where: { provider: COMP_PROVIDER, status: "ACTIVE", currentPeriodEnd: { gt: now } }, orderBy: { createdAt: "desc" }, take: 20 });
  const people = await db.siteCustomer.findMany({ where: { id: { in: rows.map((r) => r.customerId) } }, select: { id: true, email: true } });
  const emailOf = new Map(people.map((p) => [p.id, p.email]));
  return rows.map((r) => ({ email: emailOf.get(r.customerId) ?? r.customerId, tier: tierById(r.tier)?.name ?? r.tier, until: r.currentPeriodEnd! }));
}
