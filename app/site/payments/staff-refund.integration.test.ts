import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { orderDetail } from "../core/admin-desk.server";
import { listOrders } from "../core/orders-desk.server";
import { refundPayment, type RefundStripe } from "./staff-refund.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });

const wipe = async () => {
  await db.siteStaffAction.deleteMany({ where: { action: "refund_payment" } });
  await db.siteSubscriptionPayment.deleteMany({ where: { paymentId: { startsWith: "stripe:pi_refundtest" } } });
  await db.siteSubscription.deleteMany({ where: { providerRef: { startsWith: "sub_refundtest" } } });
  await db.siteTopup.deleteMany({ where: { billingZip: "00001" } });
  await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@refund.test" } } });
};

function fakeStripe() {
  const calls: { params: Record<string, unknown>; key?: string }[] = [];
  const seen = new Map<string, { id: string; status: string }>();
  const stripe = {
    refunds: {
      create: async (params: Record<string, unknown>, opts?: { idempotencyKey?: string }) => {
        calls.push({ params, key: opts?.idempotencyKey });
        if (opts?.idempotencyKey && seen.has(opts.idempotencyKey)) return seen.get(opts.idempotencyKey);
        if (params.payment_intent === "pi_refundtest_hold") throw Object.assign(new Error("This action requires human approval before it can be completed."), { type: "StripeInvalidRequestError", code: "approval_required" });
        if (params.payment_intent === "pi_refundtest_bad") throw Object.assign(new Error("Charge has already been refunded."), { type: "StripeInvalidRequestError" });
        const r = { id: `re_${calls.length}`, status: "succeeded" };
        if (opts?.idempotencyKey) seen.set(opts.idempotencyKey, r);
        return r;
      },
    },
  } as unknown as RefundStripe;
  return { stripe, calls };
}

describe.skipIf(!url)("Refund Payment from Card Broker", () => {
  let customerId = "";
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await wipe();
    customerId = (await db.siteCustomer.create({ data: { email: "buyer@refund.test" } })).id;
  });
  afterAll(async () => {
    await wipe();
    await db.$disconnect();
  });
  const topup = (data: Record<string, unknown> = {}) =>
    db.siteTopup.create({ data: { customerId, baseBits: 5000, bonusBits: 0, cents: 5000, provider: "stripe", status: "CREDITED", paymentId: "stripe:pi_refundtest_1", billingState: "TX", billingZip: "00001", ...data } });

  it("refunds a Stripe top-up in part, then the rest, once per click, and never more than was paid", async () => {
    const t = await topup();
    const { stripe, calls } = fakeStripe();
    const before = await orderDetail(db, "TOPUP", t.id);
    expect(before.actions).toMatchObject({ canRefund: true, refundableCents: 5000, refundPartial: true });

    const r1 = await refundPayment(db, stripe, "cardbroker:mgr@x", { type: "TOPUP", id: t.id, cents: 2000, reason: "customer asked", requestId: "req-refund-0001" });
    expect(r1).toMatchObject({ replay: false, cents: 2000, refundId: "re_1" });
    expect(calls[0]).toMatchObject({ params: { payment_intent: "pi_refundtest_1", amount: 2000 }, key: "cardbit-staff-refund:req-refund-0001" });
    expect(await refundPayment(db, stripe, "cardbroker:mgr@x", { type: "TOPUP", id: t.id, cents: 2000, reason: "customer asked", requestId: "req-refund-0001" })).toMatchObject({ replay: true, cents: 2000 });
    expect(calls).toHaveLength(1);

    await expect(refundPayment(db, stripe, "cardbroker:mgr@x", { type: "TOPUP", id: t.id, cents: 3001, reason: "too much", requestId: "req-refund-0002" })).rejects.toThrow(/At most \$30\.00/);
    const r2 = await refundPayment(db, stripe, "cardbroker:mgr@x", { type: "TOPUP", id: t.id, reason: "rest", requestId: "req-refund-0003" });
    expect(r2).toMatchObject({ cents: 3000 });
    const after = await orderDetail(db, "TOPUP", t.id);
    expect(after.actions).toMatchObject({ canRefund: false, refundBlockedReason: "Already refunded in full", refundedCents: 5000 });
    expect(after.timeline.some((e) => e.kind === "staff" && e.text.startsWith("refund payment"))).toBe(true);
  });

  it("refuses Coinflow, unpaid, disputed payments, a missing reason and a Stripe error, and records nothing", async () => {
    const { stripe } = fakeStripe();
    const cf = await topup({ provider: "coinflow", paymentId: "cf_1" });
    await expect(refundPayment(db, stripe, "a", { type: "TOPUP", id: cf.id, reason: "x reason", requestId: "req-refund-0101" })).rejects.toThrow(/Coinflow/);
    const pending = await topup({ status: "PENDING", paymentId: null });
    await expect(refundPayment(db, stripe, "a", { type: "TOPUP", id: pending.id, reason: "x reason", requestId: "req-refund-0102" })).rejects.toThrow(/Not paid/);
    const disputed = await topup({ status: "CHARGEBACK", paymentId: "stripe:pi_refundtest_2" });
    await expect(refundPayment(db, stripe, "a", { type: "TOPUP", id: disputed.id, reason: "x reason", requestId: "req-refund-0103" })).rejects.toThrow(/chargeback/);
    const ok = await topup({ paymentId: "stripe:pi_refundtest_bad" });
    await expect(refundPayment(db, stripe, "a", { type: "TOPUP", id: ok.id, reason: "no", requestId: "req-refund-0104" })).rejects.toThrow(/reason/);
    await expect(refundPayment(db, stripe, "a", { type: "TOPUP", id: ok.id, reason: "stripe says no", requestId: "req-refund-0105" })).rejects.toThrow(/Stripe refused the refund: Charge has already been refunded/);
    await expect(refundPayment(db, null, "a", { type: "TOPUP", id: ok.id, reason: "no stripe", requestId: "req-refund-0106" })).rejects.toThrow(/Stripe isn't set up/);
    await expect(refundPayment(db, stripe, "a", { type: "PACK", id: ok.id, reason: "wrong type", requestId: "req-refund-0107" })).rejects.toThrow(/Only top-ups and Pack Pass/);
    const held = await topup({ paymentId: "stripe:pi_refundtest_hold" });
    const hold = refundPayment(db, stripe, "a", { type: "TOPUP", id: held.id, reason: "agent key", requestId: "req-refund-0108" });
    await expect(hold).rejects.toThrow(/holding this refund for an account admin to approve/);
    await expect(refundPayment(db, stripe, "a", { type: "TOPUP", id: ok.id, reason: "status", requestId: "req-refund-0109" })).rejects.toMatchObject({ status: 422 });
    expect(await db.siteStaffAction.count({ where: { action: "refund_payment" } })).toBe(0);
  });

  it("Pack Pass payments show as orders and refund in full only", async () => {
    const sub = await db.siteSubscription.create({ data: { customerId, tier: "plus", provider: "stripe", providerRef: "sub_refundtest_1", status: "ACTIVE" } });
    const p = await db.siteSubscriptionPayment.create({
      data: { subscriptionId: sub.id, customerId, paymentId: "stripe:pi_refundtest_pass", cents: 2499, paidBits: 2500, bonusBits: 50, periodStart: new Date(), periodEnd: new Date(Date.now() + 30 * 864e5) },
    });
    const list = await listOrders(db, { type: "PASS", q: "buyer@refund.test" });
    expect(list.orders).toEqual([expect.objectContaining({ id: p.id, type: "PASS", title: "Pack Pass Plus", cents: 2499, bits: 2550, status: "CREDITED" })]);
    const d = await orderDetail(db, "PASS", p.id);
    expect(d.summary).toMatchObject({ title: "Pack Pass Plus", cents: 2499 });
    expect(d.actions).toMatchObject({ canRefund: true, refundableCents: 2499, refundPartial: false });
    const { stripe } = fakeStripe();
    await expect(refundPayment(db, stripe, "a", { type: "PASS", id: p.id, cents: 1000, reason: "partial", requestId: "req-refund-0201" })).rejects.toThrow(/in full/);
    expect(await refundPayment(db, stripe, "a", { type: "PASS", id: p.id, reason: "charged after cancel", requestId: "req-refund-0202" })).toMatchObject({ cents: 2499 });
    expect((await orderDetail(db, "PASS", p.id)).actions).toMatchObject({ canRefund: false });
  });
});
