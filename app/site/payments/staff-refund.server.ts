// Refund Payment from Card Broker → Orders (Trevor, Dec 2 2026; Managers and Owners — Card Broker enforces roles).
//
// Staff refund a Stripe top-up or Pack Pass payment without opening the Stripe dashboard. This only asks
// Stripe for the refund. Taking the Cardbits back (and returning vault cards when they were spent) happens
// when Stripe's signed charge.refunded webhook arrives, through the same path as a dashboard refund, so
// both ways behave exactly alike.
// - Top-ups: full or partial (whole cents). Pack Pass: full only (a month's Cardbits come back in full).
// - Keyed by Card Broker's requestId (staff action + Stripe idempotency key): a retried click refunds once.
// - Refused for Coinflow payments (refund in Coinflow), unpaid checkouts and payments with a chargeback.
import type Stripe from "stripe";
import type { PrismaClient } from "@prisma/client";
import { AdminError } from "../core/admin-desk.server";

export type RefundStripe = { refunds: Pick<Stripe["refunds"], "create"> };
type RefundTarget = { type: "TOPUP" | "PASS"; id: string; customerId: string; cents: number; paymentId: string | null; provider: string; status: string };

const reasonOf = (raw: unknown) => {
  const r = String(raw ?? "").trim().replace(/\s+/g, " ").slice(0, 300);
  if (r.length < 3) throw new AdminError("Add a reason (at least 3 characters).");
  return r;
};
const requestOf = (raw: unknown) => {
  const r = String(raw ?? "").trim();
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(r)) throw new AdminError("Missing request id.");
  return r;
};

async function targetOf(db: PrismaClient, type: unknown, id: string): Promise<RefundTarget> {
  if (type === "TOPUP") {
    const t = await db.siteTopup.findUnique({ where: { id } });
    if (!t) throw new AdminError("No such order.", 404);
    // What the buyer paid: package price plus any sales tax on top (a full refund gives the tax back too).
    return { type, id, customerId: t.customerId, cents: t.cents + t.taxCents, paymentId: t.paymentId, provider: t.provider, status: t.status };
  }
  if (type === "PASS") {
    const p = await db.siteSubscriptionPayment.findUnique({ where: { id }, include: { subscription: { select: { provider: true } } } });
    if (!p) throw new AdminError("No such order.", 404);
    return { type, id, customerId: p.customerId, cents: p.cents, paymentId: p.paymentId, provider: p.subscription.provider, status: p.status };
  }
  throw new AdminError("Only top-ups and Pack Pass payments can be refunded here.");
}

/** Cents already refunded from Card Broker for this order (dashboard refunds aren't counted; Stripe refuses an over-refund). */
async function staffRefundedCents(db: PrismaClient, type: string, id: string) {
  const rows = await db.siteStaffAction.findMany({ where: { action: "refund_payment", orderType: type, orderRef: id } });
  return rows.reduce((sum, r) => sum + (((r.detail ?? {}) as { cents?: number }).cents ?? 0), 0);
}

/** What the order page shows next to the button. */
export async function refundState(db: PrismaClient, type: "TOPUP" | "PASS", id: string) {
  const t = await targetOf(db, type, id);
  const refunded = await staffRefundedCents(db, type, id);
  const left = Math.max(0, t.cents - refunded);
  const blocked =
    t.provider !== "stripe"
      ? t.provider === "comp" ? "Staff test passes have no payment" : "Refund this one in the Coinflow dashboard"
      : !t.paymentId?.startsWith("stripe:") || t.status === "PENDING"
        ? "Not paid"
        : t.status.startsWith("CHARGEBACK")
          ? "This payment has a chargeback; the bank handles it"
          : type === "PASS" && t.status === "REFUNDED"
            ? "Already refunded"
            : left <= 0
              ? "Already refunded in full"
              : null;
  return { canRefund: !blocked, refundBlockedReason: blocked, refundableCents: blocked ? 0 : left, refundPartial: type === "TOPUP", refundedCents: refunded };
}

export async function refundPayment(
  db: PrismaClient,
  stripe: RefundStripe | null,
  actor: string,
  input: { type: unknown; id: unknown; cents?: unknown; reason: unknown; requestId: unknown },
) {
  const requestId = requestOf(input.requestId);
  const reason = reasonOf(input.reason);
  const prior = await db.siteStaffAction.findUnique({ where: { requestId } });
  if (prior) return { replay: true, ...((prior.detail ?? {}) as Record<string, unknown>) };
  if (!stripe) throw new AdminError("Stripe isn't set up on the site.", 503);
  const id = String(input.id ?? "").slice(0, 64);
  const t = await targetOf(db, input.type, id);
  const state = await refundState(db, t.type, id);
  if (!state.canRefund) throw new AdminError(state.refundBlockedReason ?? "This payment can't be refunded.");
  let cents = state.refundableCents;
  if (input.cents !== undefined && input.cents !== null && input.cents !== "") {
    const want = Number(input.cents);
    if (!Number.isSafeInteger(want) || want <= 0) throw new AdminError("Enter the refund in whole cents.");
    if (want > state.refundableCents) throw new AdminError(`At most $${(state.refundableCents / 100).toFixed(2)} can be refunded.`);
    if (t.type === "PASS" && want !== state.refundableCents) throw new AdminError("Pack Pass payments are refunded in full.");
    cents = want;
  }
  const paymentIntent = t.paymentId!.slice("stripe:".length);
  let refund: Stripe.Refund;
  try {
    refund = await stripe.refunds.create(
      {
        payment_intent: paymentIntent,
        amount: cents,
        reason: "requested_by_customer",
        metadata: { site: "cardbit", orderType: t.type, orderRef: t.id, customerId: t.customerId, actor: actor.slice(0, 200), staffReason: reason.slice(0, 200) },
      },
      { idempotencyKey: `cardbit-staff-refund:${requestId}` },
    );
  } catch (e) {
    const err = e as { message?: string; code?: string; type?: string; raw?: { code?: string; message?: string } };
    const code = err.code ?? err.raw?.code;
    const msg = err.message ?? err.raw?.message ?? "Stripe refused the refund.";
    console.error("[staff-refund] Stripe refused", { type: err.type, code, msg: msg.slice(0, 300), orderType: t.type, orderRef: t.id });
    // Stripe's "Agent" keys hold refunds for a person to approve in the Stripe dashboard. Nothing is refunded
    // until then; once approved Stripe runs it and the charge.refunded webhook takes the Cardbits back as usual.
    if (code === "approval_required" || /approval request waiting/i.test(msg))
      throw new AdminError(
        "Stripe is holding this refund for an account admin to approve in the Stripe dashboard. Nothing has been refunded yet. Once it's approved there, the refund goes through and the Cardbits come back automatically. Don't press Refund again.",
        409,
      );
    // 4xx so Card Broker shows Stripe's reason instead of "cardbit.com is unavailable".
    throw new AdminError(`Stripe refused the refund: ${msg}`.slice(0, 300), 422);
  }
  const detail = { refundId: refund.id, cents, status: refund.status, paymentIntent };
  await db.siteStaffAction.create({
    data: { action: "refund_payment", actor, customerId: t.customerId, orderType: t.type, orderRef: t.id, reason, requestId, detail },
  });
  return { replay: false, ...detail };
}
