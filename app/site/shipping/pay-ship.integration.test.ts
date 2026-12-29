// Pay to Ship against a real Postgres: live quote, one card payment, one shipment, and the money back when it can't ship.
// Run with TEST_DATABASE_URL (a throwaway database) set.
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import type Stripe from "stripe";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SiteStripeConfig } from "../payments/stripe-site.server";
import { MAX_UNPAID_A_DAY, checkPostagePayment, handlePostageEvent, postagePaid, postageRate, quotePostage, refundPostageFor, settlePostage, startPostagePayment, sweepPostage } from "./pay-ship.server";
import { cancelShipment, createShipment, restoreShipment, type ShippingDeps } from "./service.server";
import type { Address, AddressCheck, Label, Rate, ShippingProvider, Tracking } from "./shippo.server";
import { sqlCopyStore } from "./sql-copy-store";
import { FeePaymentError, type FeePayer } from "./types";
import type { Parcel } from "./policy";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient(url ? { datasources: { db: { url } } } : undefined);
const NOW = new Date("2026-12-23T18:00:00Z");
const config: SiteStripeConfig = { secretKey: "sk_test_x", webhookSecret: "whsec_x", live: false, publishableKey: "pk_test_x" };
const from: Address = { name: "Cardbit", street1: "181 Hughes Rd", city: "Madison", state: "AL", zip: "35758", country: "US" };
const to: Address = { name: "Ash K", street1: "1 Main St", city: "Dallas", state: "TX", zip: "75201", country: "US" };

const rate = (serviceToken: string, amountCents: number, days = 3): Rate => ({ rateId: `r_${serviceToken}`, shipmentId: "s1", carrier: "USPS", service: serviceToken, serviceToken, amountCents, currency: "USD", days, attributes: [] });

class Carrier implements ShippingProvider {
  list = [rate("usps_priority", 912, 2), rate("usps_ground_advantage", 463), rate("usps_media_mail", 380, 6)];
  asked: { to: Address; parcel: Parcel }[] = [];
  valid = true;
  async validateAddress(a: Address): Promise<AddressCheck> {
    return { valid: this.valid, address: { ...a, street1: a.street1.toUpperCase() }, residential: true, messages: this.valid ? [] : ["Address not found."] };
  }
  async rates(_f: Address, t: Address, parcel: Parcel) {
    this.asked.push({ to: t, parcel });
    return this.list;
  }
  async buyLabel(): Promise<Label> { throw new Error("not here"); }
  async track(): Promise<Tracking> { throw new Error("not here"); }
}

class FakeStripe {
  sessions = new Map<string, Record<string, unknown>>();
  created: Stripe.Checkout.SessionCreateParams[] = [];
  refunded: { params: Stripe.RefundCreateParams; key?: string }[] = [];
  refundFails = false;
  client = {
    checkout: {
      sessions: {
        create: async (params: Stripe.Checkout.SessionCreateParams, opts?: { idempotencyKey?: string }) => {
          const id = `cs_test_${(opts?.idempotencyKey ?? "").replace(/\W/g, "")}`;
          if (!this.sessions.has(id)) {
            this.created.push(params);
            this.sessions.set(id, { id, livemode: false, mode: "payment", currency: "usd", status: "open", payment_status: "unpaid", metadata: params.metadata, amount_total: (params.line_items![0].price_data as { unit_amount: number }).unit_amount, payment_intent: null, client_secret: `${id}_secret` });
          }
          return this.sessions.get(id);
        },
        retrieve: async (id: string) => this.sessions.get(id),
      },
    },
    refunds: {
      create: async (params: Stripe.RefundCreateParams, opts?: { idempotencyKey?: string }) => {
        if (this.refundFails) throw new Error("stripe down");
        this.refunded.push({ params, key: opts?.idempotencyKey });
        return { id: `re_${this.refunded.length}` };
      },
    },
  } as unknown as Pick<Stripe, "checkout" | "refunds">;
  pay(payId: string, over: Record<string, unknown> = {}) {
    const s = [...this.sessions.values()].find((x) => (x.metadata as { shipPayId: string }).shipPayId === payId)!;
    Object.assign(s, { status: "complete", payment_status: "paid", payment_intent: `pi_${payId}`, ...over });
    return { type: "checkout.session.completed", livemode: false, data: { object: { id: s.id, metadata: s.metadata } } } as unknown as Stripe.Event;
  }
}

describe("postageRate", () => {
  it("takes the cheapest tracked rate and never media, library or letter mail", () => {
    expect(postageRate([rate("usps_priority", 900), rate("usps_ground_advantage", 463), rate("usps_media_mail", 200), rate("usps_library_mail", 150)])?.serviceToken).toBe("usps_ground_advantage");
    expect(postageRate([rate("usps_media_mail", 200)])).toBeNull();
    expect(postageRate([rate("ups_ground", 700), rate("usps_ground_advantage", 463)], ["ups_ground"])?.serviceToken).toBe("ups_ground");
    expect(postageRate([rate("ups_ground", 25_000)])).toBeNull();
  });
});

describe.skipIf(!url)("Pay to Ship (integration)", () => {
  let carrier: Carrier, stripe: FakeStripe, deps: ShippingDeps, bits: number;
  const u1 = { id: "ps-u1", email: "ash@example.com", createdAt: new Date("2026-12-20T00:00:00Z"), frozenAt: null as Date | null, closedAt: null as Date | null, riskStatus: "ok" };

  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  afterAll(async () => { await db.$disconnect(); });
  beforeEach(async () => {
    await db.siteShipPayment.deleteMany();
    await db.siteShipment.deleteMany();
    await db.siteShipPackage.deleteMany();
    await db.siteCopyEvent.deleteMany();
    await db.siteRestock.deleteMany();
    await db.siteCopy.deleteMany();
    await db.siteNotice.deleteMany();
    await db.siteRateHit.deleteMany();
    await db.siteTopup.deleteMany({ where: { customerId: { in: ["ps-u1", "ps-u2"] } } });
    await db.siteCustomer.deleteMany({ where: { id: { in: ["ps-u1", "ps-u2"] } } });
    await db.siteCustomer.create({ data: { id: u1.id, email: u1.email, createdAt: u1.createdAt } });
    await db.siteCustomer.create({ data: { id: "ps-u2", email: "misty@example.com" } });
    for (let i = 1; i <= 34; i++)
      await db.siteCopy.create({
        data: { id: `c${i}`, receiptKey: `rk-${i}`, printingKey: `p${i}`, title: `Card ${i}`, game: "pokemon", setName: "Test", number: `${i}`, name: `Card ${i}`, finish: "normal", language: "en", condition: "NM", lookKey: `l${i}`, faceKey: `f${i}`, status: "VAULTED", ownerId: i <= 32 ? "ps-u1" : "ps-u2" },
      });
    carrier = new Carrier();
    stripe = new FakeStripe();
    bits = 1000;
    const fees: FeePayer = {
      async debitBits(_t, _c, n, key) { if (bits < n) throw new FeePaymentError("Not enough Cardbits.", "INSUFFICIENT_BITS"); bits -= n; return { ledgerId: key }; },
      async refundBits(_t, _c, n, key) { bits += n; return { ledgerId: key }; },
      verifyUsd: (ref, cents, customerId) => postagePaid(db, ref, cents, customerId),
    };
    deps = { db, copies: sqlCopyStore(), fees, provider: carrier, from, now: () => NOW, refundPostage: (id) => refundPostageFor({ db, now: () => NOW }, stripe.client, id) };
  });

  const quote = async (copyIds = ["c1", "c2"], over: Partial<typeof u1> = {}) => {
    const q = await quotePostage(deps, { ...u1, ...over }, { copyIds, address: to, ip: null, staffTest: false });
    if ("free" in q) throw new Error("free");
    return q;
  };
  const open = async (payId: string) => startPostagePayment(deps, stripe.client, u1, payId, "https://x.test/vault");
  const send = (event: Stripe.Event) => handlePostageEvent(() => deps, db, stripe.client, config, event);
  const status = async (id: string) => (await db.siteCopy.findUniqueOrThrow({ where: { id } })).status;

  it("quotes the carrier's rate for this parcel and address, charges exactly that, and ships once", async () => {
    const q = await quote();
    expect(q).toMatchObject({ cents: 463, carrier: "USPS", service: "usps_ground_advantage", days: 3 });
    expect(carrier.asked[0].to.street1).toBe("1 MAIN ST");
    expect(carrier.asked[0].parcel.weightOz).toBeGreaterThan(0);
    expect(await status("c1")).toBe("VAULTED"); // a quote holds nothing
    const s = await open(q.payId);
    expect(s).toMatchObject({ cents: 463 });
    expect(stripe.created[0].line_items![0].price_data).toMatchObject({ unit_amount: 463, currency: "usd" });
    expect(stripe.created[0].metadata).not.toHaveProperty("topupId");
    expect(await checkPostagePayment(deps, stripe.client, config, u1.id, q.payId)).toEqual({ status: "waiting" });
    const event = stripe.pay(q.payId);
    // The page's own check and the webhook land together, then both are replayed.
    const [a, b] = await Promise.all([checkPostagePayment(deps, stripe.client, config, u1.id, q.payId), send(event)]);
    expect(a.status).toBe("shipped");
    expect(b).toBe("postage:shipped");
    expect(await send(event)).toBe("postage:shipped");
    const ships = await db.siteShipment.findMany({ include: { items: true } });
    expect(ships).toHaveLength(1);
    expect(ships[0]).toMatchObject({ status: "PAID", feeKind: "USD", feeCents: 463, feeBits: 0, cardCount: 2, addressValidated: true, paymentRef: `stripe:pi_${q.payId}` });
    expect(await status("c1")).toBe("SHIP_LOCKED");
    expect(bits).toBe(1000);
    expect(stripe.refunded).toHaveLength(0);
    expect(await db.siteTopup.count({ where: { customerId: u1.id } })).toBe(0); // never a top-up
  });

  it("refunds the card when the cards are gone by the time the payment lands", async () => {
    const q = await quote();
    await open(q.payId);
    await createShipment(deps, { customerId: u1.id, customerEmail: u1.email, copyIds: ["c2"], address: to, ip: null, method: "CARDBITS", idempotencyKey: "other-tab" });
    expect(await send(stripe.pay(q.payId))).toBe("postage:refunded");
    expect(stripe.refunded).toMatchObject([{ params: { payment_intent: `pi_${q.payId}` }, key: `site-ship-pay-refund:${q.payId}` }]);
    expect(await db.siteShipment.count()).toBe(1);
    expect(await status("c1")).toBe("VAULTED");
    expect(await db.siteNotice.findFirst({ where: { customerId: u1.id, dedupeKey: { contains: "postage-refund" } } })).toMatchObject({ title: "Your Postage Was Refunded" });
    expect(await checkPostagePayment(deps, stripe.client, config, u1.id, q.payId)).toEqual({ status: "refunded" });
  });

  it("gives the postage back when the shipment is canceled, and the sweep finishes a refund Stripe missed", async () => {
    const q = await quote();
    await open(q.payId);
    await send(stripe.pay(q.payId));
    const s = await db.siteShipment.findFirstOrThrow();
    stripe.refundFails = true;
    await cancelShipment(deps, s.id, "staff:x", "asked");
    expect(await status("c1")).toBe("VAULTED");
    expect((await db.siteShipPayment.findUniqueOrThrow({ where: { id: q.payId } })).status).toBe("REFUND_DUE");
    stripe.refundFails = false;
    await db.$executeRaw`UPDATE "SiteShipPayment" SET "updatedAt" = now() - interval '10 minutes'`;
    expect(await sweepPostage(deps, stripe.client)).toMatchObject({ done: 1 });
    expect(stripe.refunded).toHaveLength(1);
    expect(await sweepPostage(deps, stripe.client)).toMatchObject({ stuck: 0 });
    expect(bits).toBe(1000);
    await expect(restoreShipment(deps, s.id, "staff:x")).rejects.toThrow(/refunded/);
  });

  it("a crash between the payment and the shipment is finished by the sweep, and a passing error never refunds", async () => {
    const q = await quote();
    await open(q.payId);
    const copies = deps.copies;
    deps.copies = { ...copies, lockForShipment: async () => { throw new Error("database hiccup"); } };
    await expect(send(stripe.pay(q.payId))).rejects.toThrow("database hiccup"); // Stripe gets a 500 and retries
    expect(stripe.refunded).toHaveLength(0);
    deps.copies = copies;
    await db.$executeRaw`UPDATE "SiteShipPayment" SET "updatedAt" = now() - interval '10 minutes'`;
    expect(await sweepPostage(deps, stripe.client)).toMatchObject({ done: 1 });
    expect((await db.siteShipment.findFirstOrThrow()).feeCents).toBe(463);
  });

  it("only this customer's held cards, only their own quote, and only the quoted amount", async () => {
    await expect(quote(["c1", "c33"])).rejects.toThrow("no longer in your vault");
    await expect(quote(["c1", "c1"])).rejects.toThrow();
    const q = await quote();
    await expect(startPostagePayment(deps, stripe.client, { ...u1, id: "ps-u2" }, q.payId, "x")).rejects.toThrow(/isn't available/);
    await expect(checkPostagePayment(deps, stripe.client, config, "ps-u2", q.payId)).rejects.toThrow();
    await open(q.payId);
    expect(await send(stripe.pay(q.payId, { amount_total: 100 }))).toBe("postage:refunded");
    expect(await db.siteShipment.count()).toBe(0);
    // An unpaid or someone else's reference can't be used to ship.
    await expect(createShipment(deps, { customerId: u1.id, customerEmail: u1.email, copyIds: ["c1"], address: to, ip: null, method: "USD", paymentRef: "stripe:pi_made_up", postage: { cents: 463, carrier: "USPS", service: "x" }, idempotencyKey: "fake" })).rejects.toThrow(/couldn't confirm/);
    await expect(createShipment(deps, { customerId: u1.id, customerEmail: u1.email, copyIds: ["c1"], address: to, ip: null, method: "USD", idempotencyKey: "fake2" })).rejects.toThrow(/couldn't confirm/);
  });

  it("blocked states, bad addresses, frozen accounts, expired quotes and free shipments", async () => {
    await expect(quotePostage(deps, u1, { copyIds: ["c1"], address: { ...to, state: "WA", city: "Seattle", zip: "98101" }, ip: null, staffTest: false })).rejects.toThrow();
    await expect(quote(["c1"], { frozenAt: NOW })).rejects.toThrow(/on hold/);
    carrier.valid = false;
    await expect(quote()).rejects.toMatchObject({ code: "ADDRESS_INVALID", details: ["Address not found."] });
    carrier.valid = true;
    expect(await quotePostage(deps, u1, { copyIds: Array.from({ length: 30 }, (_, i) => `c${i + 1}`), address: to, ip: null, staffTest: false })).toEqual({ free: true });
    // Staff can look at the price of a free shipment. Nothing is saved, and a customer asking the same way still ships free.
    const thirty = { copyIds: Array.from({ length: 30 }, (_, i) => `c${i + 1}`), address: to, ip: null, look: true }, saved = await db.siteShipPayment.count();
    expect(await quotePostage(deps, u1, { ...thirty, staffTest: false })).toEqual({ free: true });
    expect(await quotePostage(deps, u1, { ...thirty, staffTest: true })).toMatchObject({ payId: "", carrier: "USPS", cents: expect.any(Number) });
    expect(await db.siteShipPayment.count()).toBe(saved);
    const q = await quote();
    await expect(startPostagePayment({ ...deps, now: () => new Date(NOW.getTime() + 31 * 60_000) }, stripe.client, u1, q.payId, "x")).rejects.toThrow(/expired/);
    carrier.list = [];
    await expect(quote()).rejects.toMatchObject({ code: "NO_RATE" });
    deps.provider = null;
    await expect(quote()).rejects.toMatchObject({ code: "PROVIDER_MISSING" });
  });

  it("stops after too many unpaid card forms in a day", async () => {
    const q = await quote();
    const row = await db.siteShipPayment.findUniqueOrThrow({ where: { id: q.payId } });
    for (let i = 0; i < MAX_UNPAID_A_DAY; i++)
      await db.siteShipPayment.create({ data: { ...row, id: `old${i}`, status: "PENDING", copyIds: ["c1"], address: {}, parcel: {}, sessionId: null } });
    await expect(open(q.payId)).rejects.toThrow(/Too many tries/);
  });

  it("a dispute freezes the account and stops a shipment that hasn't left; other payments are left alone", async () => {
    const q = await quote();
    await open(q.payId);
    await send(stripe.pay(q.payId));
    const ev = (type: string, pi: string) => ({ type, livemode: false, data: { object: { payment_intent: pi } } }) as unknown as Stripe.Event;
    expect(await send(ev("charge.dispute.created", "pi_topup"))).toBeNull();
    expect(await send({ type: "checkout.session.completed", livemode: false, data: { object: { id: "cs_x", metadata: { topupId: "t1" } } } } as unknown as Stripe.Event)).toBeNull();
    expect(await send(ev("charge.dispute.created", `pi_${q.payId}`))).toBe("postage:chargeback");
    expect((await db.siteCustomer.findUniqueOrThrow({ where: { id: u1.id } })).frozenAt).not.toBeNull();
    expect(await db.siteShipment.findFirstOrThrow()).toMatchObject({ approvalNeeded: true, holdReason: "chargeback" });
  });

  it("replaying a settled payment changes nothing", async () => {
    const q = await quote();
    await open(q.payId);
    await send(stripe.pay(q.payId));
    const a = await settlePostage(deps, stripe.client, q.payId);
    expect(a.status).toBe("shipped");
    expect(await db.siteShipment.count()).toBe(1);
  });
});
