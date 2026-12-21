import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { applyLedger, balanceOf } from "../core/ledger.server";
import { activeTier, requestCancel, tierById } from "../play/subscriptions.server";
import { handleSiteStripeEvent } from "./stripe-site.server";
import {
  createPortalLink,
  createStripePassCheckout,
  ensurePassPrice,
  handleStripePassEvent,
  passProvider,
  passReady,
  reverseStripePassPayment,
} from "./stripe-subscriptions.server";
import { changePlanAtRenewal, finishCardUpdate, resumeRenewal } from "./stripe-billing.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const config = { secretKey: "sk_test_x", webhookSecret: "whsec_x", live: false };
const stripeEnv = { SITE_STRIPE_SECRET_KEY: "sk_test_x", SITE_STRIPE_WEBHOOK_SECRET: "whsec_x" };

describe("pack pass provider", () => {
  it("uses Stripe only when asked and configured, and opens only with SITE_SUBSCRIPTIONS=on", () => {
    expect(passProvider({} as never)).toBe("coinflow");
    expect(passProvider({ SITE_PASS_PROVIDER: "stripe" } as never)).toBe("coinflow");
    expect(passProvider({ SITE_PASS_PROVIDER: "stripe", ...stripeEnv } as never)).toBe("stripe");
    expect(passReady({ SITE_PASS_PROVIDER: "stripe", ...stripeEnv } as never)).toBe(false);
    expect(passReady({ SITE_SUBSCRIPTIONS: "on", SITE_PASS_PROVIDER: "stripe", ...stripeEnv } as never)).toBe(true);
    expect(passReady({ SITE_SUBSCRIPTIONS: "on" } as never)).toBe(false); // Coinflow plans not set up
    // Live keys still need the written-approval switch.
    expect(passProvider({ SITE_PASS_PROVIDER: "stripe", SITE_STRIPE_SECRET_KEY: "sk_live_x", SITE_STRIPE_WEBHOOK_SECRET: "whsec_x" } as never)).toBe("coinflow");
  });
});

/** A tiny in-memory Stripe: enough for prices, customers, checkout, subscriptions, invoices and refunds. */
function fakeStripe() {
  const prices: { id: string; lookup_key: string; unit_amount: number; currency: string; recurring: { interval: string; interval_count: number }; active: boolean }[] = [];
  const products = new Set<string>();
  const customers: { id: string; email: string; metadata: Record<string, string> }[] = [];
  const sessions = new Map<string, Record<string, unknown>>();
  const subs = new Map<string, Record<string, unknown> & { id: string; metadata: Record<string, string> }>();
  const invoices = new Map<string, Record<string, unknown>>();
  const refunds: Record<string, unknown>[] = [];
  const canceled: string[] = [];
  const created: Record<string, unknown>[] = [];
  let n = 0;
  const stripe = {
    prices: {
      list: async ({ lookup_keys }: { lookup_keys: string[] }) => ({ data: prices.filter((p) => p.active && lookup_keys.includes(p.lookup_key)) }),
      create: async (p: { lookup_key: string; unit_amount: number; currency: string; recurring: { interval: string; interval_count: number } }) => {
        prices.forEach((x) => x.lookup_key === p.lookup_key && (x.lookup_key = ""));
        const price = { id: `price_${++n}`, active: true, ...p };
        prices.push(price);
        return price;
      },
    },
    products: {
      retrieve: async (id: string) => {
        if (!products.has(id)) throw new Error("No such product");
        return { id };
      },
      create: async (p: { id: string }) => (products.add(p.id), p),
    },
    customers: {
      list: async ({ email }: { email: string }) => ({ data: customers.filter((c) => c.email === email) }),
      create: async (c: { email: string; metadata: Record<string, string> }) => {
        const x = { id: `cus_${++n}`, ...c };
        customers.push(x);
        return x;
      },
    },
    checkout: {
      sessions: {
        create: async (s: Record<string, unknown>) => {
          created.push(s);
          const id = `cs_${++n}`;
          sessions.set(id, { id, ...s, status: "open" });
          return s.ui_mode === "elements" ? { id, client_secret: `${id}_secret_x` } : { id, url: `https://checkout.stripe.test/${id}` };
        },
        retrieve: async (id: string) => sessions.get(id)!,
      },
    },
    subscriptions: {
      retrieve: async (id: string) => subs.get(id)!,
      update: async (id: string, p: Record<string, unknown>) => Object.assign(subs.get(id)!, p),
      cancel: async (id: string) => (canceled.push(id), Object.assign(subs.get(id)!, { status: "canceled" })),
    },
    invoices: { retrieve: async (id: string) => invoices.get(id)! },
    invoicePayments: {
      list: async ({ invoice }: { invoice: string }) => ({ data: [{ status: "paid", payment: { type: "payment_intent", payment_intent: invoices.get(invoice)!.pi } }] }),
    },
    refunds: { create: async (r: Record<string, unknown>) => (refunds.push(r), r) },
    billingPortal: {
      configurations: { list: async () => ({ data: [] }), create: async () => ({ id: "bpc_1" }) },
      sessions: { create: async (p: { customer: string }) => ({ url: `https://billing.stripe.test/${p.customer}` }) },
    },
  };
  /** Customer finishes checkout: Stripe makes the subscription and its first paid invoice. */
  const complete = (sessionId: string, cents?: number) => {
    const s = sessions.get(sessionId)!;
    const subId = `sub_${++n}`;
    const meta = (s.subscription_data as { metadata: Record<string, string> }).metadata;
    const inv = `in_${++n}`;
    subs.set(subId, { id: subId, metadata: meta, status: "active", customer: s.customer, cancel_at_period_end: false, cancel_at: null, latest_invoice: inv });
    const tier = tierById(meta.tier)!;
    invoices.set(inv, { id: inv, billing_reason: "subscription_create", status: "paid", currency: "usd", amount_paid: cents ?? tier.cents, pi: `pi_${n}`, parent: { subscription_details: { subscription: subId } }, status_transitions: { paid_at: Math.floor(Date.now() / 1000) } });
    Object.assign(s, { status: "complete", subscription: subId });
    return { subId, inv, pi: `pi_${n}` };
  };
  const renew = (subId: string, cents?: number) => {
    const inv = `in_${++n}`;
    const tier = tierById(subs.get(subId)!.metadata.tier)!;
    invoices.set(inv, { id: inv, billing_reason: "subscription_cycle", status: "paid", currency: "usd", amount_paid: cents ?? tier.cents, pi: `pi_${n}`, parent: { subscription_details: { subscription: subId } }, status_transitions: { paid_at: Math.floor(Date.now() / 1000) + 31 * 86400 } });
    subs.get(subId)!.latest_invoice = inv;
    return { inv, pi: `pi_${n}` };
  };
  return { stripe, complete, renew, subs, refunds, canceled, created, prices };
}

const ev = (type: string, object: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  ({ id: `evt_${Math.random()}`, livemode: false, type, data: { object, ...extra } }) as never;

describe.skipIf(!url)("Pack Pass on Stripe", () => {
  let customerId = "";
  const prev = process.env.SITE_SUBSCRIPTIONS;
  const wipe = async () => {
    await db.siteEmail.deleteMany({ where: { to: { endsWith: "@stripepass.test" } } });
    await db.siteSubscriptionPayment.deleteMany();
    await db.siteSubscription.deleteMany();
    await db.siteTopup.deleteMany();
    const ids = (await db.siteCustomer.findMany({ where: { email: { endsWith: "@stripepass.test" } }, select: { id: true } })).map((c) => c.id);
    await db.siteLedger.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteWallet.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@stripepass.test" } } });
  };
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
    process.env.SITE_SUBSCRIPTIONS = "on";
  });
  beforeEach(async () => {
    await wipe();
    customerId = (await db.siteCustomer.create({ data: { email: "p@stripepass.test" } })).id;
  });
  afterAll(async () => {
    await wipe();
    process.env.SITE_SUBSCRIPTIONS = prev;
    await db.$disconnect();
  });

  const join = async (f: ReturnType<typeof fakeStripe>, tier = "pro") => {
    const link = await createStripePassCheckout(f.stripe as never, config, {
      customer: { id: customerId, email: "p@stripepass.test" },
      tier: tierById(tier)!,
      successUrl: "https://cardbit.test/pass?joined=1",
      cancelUrl: "https://cardbit.test/pass",
    });
    return link.url!.split("/").pop()!;
  };

  it("creates one monthly price per plan and reuses it", async () => {
    const f = fakeStripe();
    const a = await ensurePassPrice(f.stripe as never, tierById("plus")!, false);
    const b = await ensurePassPrice(f.stripe as never, tierById("plus")!, false);
    expect(a).toBe(b);
    expect(f.prices).toHaveLength(1);
    expect(f.prices[0]).toMatchObject({ unit_amount: 2499, currency: "usd", recurring: { interval: "month", interval_count: 1 }, lookup_key: "cardbit_pass_plus" });
  });

  it("checkout -> first invoice credits the month once; renewal credits again; replay is safe", async () => {
    const f = fakeStripe();
    const cs = await join(f);
    expect(f.created[0]).toMatchObject({ mode: "subscription", client_reference_id: customerId, billing_address_collection: "required" });
    const { subId, inv } = f.complete(cs);
    // invoice.paid can land before checkout.session.completed: the row is made from the subscription.
    const paid = ev("invoice.paid", { id: inv });
    expect(await handleStripePassEvent(db, f.stripe as never, config, paid)).toBe("credited");
    expect(await handleStripePassEvent(db, f.stripe as never, config, paid)).toBe("replay");
    expect(await handleStripePassEvent(db, f.stripe as never, config, ev("checkout.session.completed", { id: cs, mode: "subscription" }))).toBe("subscription_created");
    expect(await balanceOf(db, customerId)).toBe(6000); // 4,999 paid + 1,001 bonus
    expect((await activeTier(db, customerId))?.id).toBe("pro");
    const ledger = await db.siteLedger.findMany({ where: { customerId }, orderBy: { createdAt: "asc" } });
    expect(ledger.map((l) => [l.kind, l.delta])).toEqual([["SUBSCRIPTION", 4999], ["BONUS", 1001]]);
    const r = f.renew(subId);
    expect(await handleStripePassEvent(db, f.stripe as never, config, ev("invoice.paid", { id: r.inv }))).toBe("credited");
    expect(await balanceOf(db, customerId)).toBe(12000);
  });

  it("only the first paid month goes to Meta, with its value and the consenting buyer's ad cookies", async () => {
    const f = fakeStripe();
    const link = await createStripePassCheckout(f.stripe as never, config, {
      customer: { id: customerId, email: "p@stripepass.test" },
      tier: tierById("plus")!,
      successUrl: "https://cardbit.test/pass?joined=1",
      cancelUrl: "https://cardbit.test/pass",
      adMeta: { ad_ok: "1", ad_fbp: "fb.1.1733300000000.123456789", ad_ip: "1.2.3.4" },
    });
    const { subId, inv, pi } = f.complete(link.url!.split("/").pop()!);
    const sent: { paymentId: string; cents: number; plan: string; metadata: Record<string, string | undefined> | null | undefined }[] = [];
    const hooks = { adPurchase: async (p: (typeof sent)[number]) => (sent.push(p), "sent") };
    expect(await handleStripePassEvent(db, f.stripe as never, config, ev("invoice.paid", { id: inv }), hooks as never)).toBe("credited");
    expect(await handleStripePassEvent(db, f.stripe as never, config, ev("invoice.paid", { id: inv }), hooks as never)).toBe("replay");
    const r = f.renew(subId);
    expect(await handleStripePassEvent(db, f.stripe as never, config, ev("invoice.paid", { id: r.inv }), hooks as never)).toBe("credited");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ paymentId: `stripe:${pi}`, cents: 2499, plan: "Plus" });
    expect(sent[0].metadata).toMatchObject({ ad_ok: "1", ad_fbp: "fb.1.1733300000000.123456789", customerId });
  });

  it("rejects an invoice that doesn't match the plan price", async () => {
    const f = fakeStripe();
    const { inv } = f.complete(await join(f), 100);
    expect(await handleStripePassEvent(db, f.stripe as never, config, ev("invoice.paid", { id: inv }))).toBe("rejected:amount_mismatch");
    expect(await balanceOf(db, customerId)).toBe(0);
  });

  it("failed renewal marks past due; portal cancel keeps perks to period end; undo reactivates; end expires", async () => {
    const f = fakeStripe();
    const { subId, inv } = f.complete(await join(f, "plus"));
    await handleStripePassEvent(db, f.stripe as never, config, ev("invoice.paid", { id: inv }));
    expect(await handleStripePassEvent(db, f.stripe as never, config, ev("invoice.payment_failed", { parent: { subscription_details: { subscription: subId } } }))).toBe("past_due");
    f.subs.get(subId)!.status = "active";
    f.subs.get(subId)!.cancel_at_period_end = true;
    const upd = ev("customer.subscription.updated", { id: subId, metadata: f.subs.get(subId)!.metadata });
    expect(await handleStripePassEvent(db, f.stripe as never, config, upd)).toBe("canceled");
    expect((await activeTier(db, customerId))?.id).toBe("plus");
    f.subs.get(subId)!.cancel_at_period_end = false;
    expect(await handleStripePassEvent(db, f.stripe as never, config, upd)).toBe("reactivated");
    expect(await handleStripePassEvent(db, f.stripe as never, config, ev("customer.subscription.deleted", { id: subId, metadata: f.subs.get(subId)!.metadata }))).toBe("expired");
    expect(await activeTier(db, customerId)).toBeNull();
  });

  it("Cancel Renewal on the site sets cancel_at_period_end at Stripe", async () => {
    const f = fakeStripe();
    const { subId, inv } = f.complete(await join(f));
    await handleStripePassEvent(db, f.stripe as never, config, ev("invoice.paid", { id: inv }));
    await requestCancel(db, customerId, async (s) => {
      await f.stripe.subscriptions.update(s.providerRef, { cancel_at_period_end: true });
    });
    expect(f.subs.get(subId)!.cancel_at_period_end).toBe(true);
    // Stripe's echo of our own cancel is a no-op (no second email).
    expect(await handleStripePassEvent(db, f.stripe as never, config, ev("customer.subscription.updated", { id: subId, metadata: f.subs.get(subId)!.metadata }))).toBe("replay");
    const s = await db.siteSubscription.findFirstOrThrow({ where: { customerId } });
    expect(await createPortalLink(f.stripe as never, config, s, "https://cardbit.test")).toMatch(/^https:\/\/billing\.stripe\.test\/cus_/);
  });

  it("refund and dispute of a plan payment go through the shared route order", async () => {
    const f = fakeStripe();
    const { subId, inv, pi } = f.complete(await join(f));
    await handleStripePassEvent(db, f.stripe as never, config, ev("invoice.paid", { id: inv }));
    // Route order: Pack Pass handler (null) -> top-up handler (unknown payment) -> Pack Pass reversal.
    const dispute = ev("charge.dispute.created", { payment_intent: pi });
    expect(await handleStripePassEvent(db, f.stripe as never, config, dispute)).toBeNull();
    expect(await handleSiteStripeEvent({ db }, f.stripe as never, config, dispute)).toBe("ignored:unknown_payment");
    expect(await reverseStripePassPayment(db, f.stripe as never, dispute)).toBe("chargeback");
    expect(await balanceOf(db, customerId)).toBe(0);
    expect((await db.siteCustomer.findUniqueOrThrow({ where: { id: customerId } })).frozenAt).not.toBeNull();
    expect(f.canceled).toContain(subId);
    expect(await reverseStripePassPayment(db, f.stripe as never, dispute)).toBe("replay");
  });

  it("refund after spending records owed Cardbits", async () => {
    const f = fakeStripe();
    const { inv, pi } = f.complete(await join(f, "plus"));
    await handleStripePassEvent(db, f.stripe as never, config, ev("invoice.paid", { id: inv }));
    await db.$transaction((tx) => applyLedger(tx, { customerId, delta: -2000, kind: "PACK", idempotencyKey: `spend:${customerId}` }));
    expect(await balanceOf(db, customerId)).toBe(875);
    const r = await reverseStripePassPayment(db, f.stripe as never, ev("charge.refunded", { payment_intent: pi, amount_refunded: 2499 }));
    expect(r).toBe("refund:owed_2000");
    expect(await balanceOf(db, customerId)).toBe(0);
  });

  it("a second plan paid in another tab is canceled and refunded", async () => {
    const f = fakeStripe();
    const first = f.complete(await join(f, "plus"));
    await handleStripePassEvent(db, f.stripe as never, config, ev("invoice.paid", { id: first.inv }));
    const second = f.complete(await join(f, "ultimate"));
    expect(await handleStripePassEvent(db, f.stripe as never, config, ev("invoice.paid", { id: second.inv }))).toBe("duplicate");
    expect(f.canceled).toContain(second.subId);
    expect(f.refunds[0]).toMatchObject({ payment_intent: second.pi, reason: "duplicate" });
    expect(await balanceOf(db, customerId)).toBe(2875);
  });

  it("ignores top-up checkouts, other sites and the other mode", async () => {
    const f = fakeStripe();
    expect(await handleStripePassEvent(db, f.stripe as never, config, ev("checkout.session.completed", { id: "cs_x", mode: "payment" }))).toBeNull();
    expect(await handleStripePassEvent(db, f.stripe as never, config, ev("customer.subscription.updated", { id: "sub_x", metadata: { site: "other" } }))).toBeNull();
    expect(await handleStripePassEvent(db, f.stripe as never, { ...config, live: true }, ev("invoice.paid", { id: "in_x" }))).toBeNull();
  });
  it("in-page checkout (Stripe Elements) returns a client secret, card + Link only, no hosted-only fields", async () => {
    const f = fakeStripe();
    const start = await createStripePassCheckout(f.stripe as never, config, {
      customer: { id: customerId, email: "p@stripepass.test" },
      tier: tierById("plus")!,
      successUrl: "https://cardbit.test/pass?joined=1",
      cancelUrl: "https://cardbit.test/pass",
      ui: "elements",
    });
    expect(start.clientSecret).toMatch(/^cs_\d+_secret_x$/);
    expect(start.url).toBeUndefined();
    expect(f.created[0]).toMatchObject({ mode: "subscription", ui_mode: "elements", return_url: "https://cardbit.test/pass?joined=1", allowed_payment_method_types: ["card", "link", "cashapp"] });
    expect(f.created[0]).not.toHaveProperty("cancel_url");
    expect(f.created[0]).not.toHaveProperty("custom_text");
    expect(f.created[0]).not.toHaveProperty("success_url");
  });
  it("Manage Pack Pass: switch at renewal credits the new plan once paid; resume undoes cancel; new card becomes default", async () => {
    const f = fakeStripe();
    const { subId, inv } = f.complete(await join(f, "plus"));
    await handleStripePassEvent(db, f.stripe as never, config, ev("invoice.paid", { id: inv }));
    const sub = f.subs.get(subId)!;
    sub.items = { data: [{ id: "si_1", price: { lookup_key: "cardbit_pass_plus", unit_amount: 2499 }, current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400 }] };
    let row = (await db.siteSubscription.findFirstOrThrow({ where: { providerRef: subId } }));
    // Not someone else's plan.
    await expect(changePlanAtRenewal(f.stripe as never, config, { ...row, customerId: "someone-else" }, tierById("pro")!)).rejects.toThrow(/isn't on your account/);
    expect(await changePlanAtRenewal(f.stripe as never, config, row, tierById("pro")!)).toBe("scheduled");
    expect(sub).toMatchObject({ proration_behavior: "none", metadata: { tier: "pro" } });
    expect(sub.items).toEqual([{ id: "si_1", price: expect.stringMatching(/^price_/) }]);
    // Nothing changes locally until the renewal is paid at the new price.
    expect((await activeTier(db, customerId))?.id).toBe("plus");
    expect(await balanceOf(db, customerId)).toBe(2875);
    const r = f.renew(subId, 4999);
    expect(await handleStripePassEvent(db, f.stripe as never, config, ev("invoice.paid", { id: r.inv }))).toBe("credited");
    expect(await balanceOf(db, customerId)).toBe(2875 + 6000);
    expect((await activeTier(db, customerId))?.id).toBe("pro");
    // Cancel then resume.
    await requestCancel(db, customerId, async () => {});
    row = await db.siteSubscription.findFirstOrThrow({ where: { providerRef: subId } });
    expect(row.status).toBe("CANCELED");
    await expect(changePlanAtRenewal(f.stripe as never, config, row, tierById("ultimate")!)).rejects.toThrow(/Turn renewal back on/);
    await resumeRenewal(db, f.stripe as never, row);
    expect(sub.cancel_at_period_end).toBe(false);
    expect((await db.siteSubscription.findFirstOrThrow({ where: { providerRef: subId } })).status).toBe("ACTIVE");
    // New card: setup session completes -> default on the subscription and the customer.
    const updates: Record<string, unknown>[] = [];
    const stripe = {
      ...f.stripe,
      customers: { ...f.stripe.customers, update: async (_id: string, p: Record<string, unknown>) => (updates.push(p), p) },
      checkout: { sessions: { retrieve: async () => ({ id: "cs_setup", mode: "setup", status: "complete", livemode: false, metadata: { site: "cardbit-site", kind: "pack_pass_card", customerId, subscription: subId }, setup_intent: { status: "succeeded", payment_method: "pm_new" } }) } },
    };
    expect(await finishCardUpdate(stripe as never, config, "cs_setup", "someone-else")).toBe("ignored:not_yours");
    expect(await finishCardUpdate(stripe as never, config, "cs_setup", customerId)).toBe("card_updated");
    expect(sub.default_payment_method).toBe("pm_new");
    expect(updates[0]).toEqual({ invoice_settings: { default_payment_method: "pm_new" } });
    // The webhook path does the same (tab closed before the page confirmed).
    expect(await handleStripePassEvent(db, stripe as never, config, ev("checkout.session.completed", { id: "cs_setup", mode: "setup", metadata: { kind: "pack_pass_card" } }))).toBe("card_updated");
  });

  it("an old-price retry after a switch credits the old plan, not the new one", async () => {
    const f = fakeStripe();
    const { subId, inv } = f.complete(await join(f, "plus"));
    await handleStripePassEvent(db, f.stripe as never, config, ev("invoice.paid", { id: inv }));
    f.subs.get(subId)!.metadata.tier = "pro"; // switch scheduled
    const r = f.renew(subId, 2499); // but a Plus-priced invoice gets paid
    expect(await handleStripePassEvent(db, f.stripe as never, config, ev("invoice.paid", { id: r.inv }))).toBe("credited");
    expect(await balanceOf(db, customerId)).toBe(5750);
    expect((await activeTier(db, customerId))?.id).toBe("plus");
  });
});
