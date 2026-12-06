import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { customerRecord, emailStatus, listCustomerRecords, normalizeTags, smsStatus, updateCustomerRecord } from "./customer-records.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const d = (s: string) => new Date(s);

describe("consent status", () => {
  const none = { emailOptInAt: null, emailOptOutAt: null, smsRequestedAt: null, smsConfirmedAt: null, smsOptOutAt: null };
  it("reads email and SMS status like Shopify", () => {
    expect(emailStatus(null)).toBe("never");
    expect(emailStatus({ ...none, emailOptInAt: d("2026-11-01") })).toBe("subscribed");
    expect(emailStatus({ ...none, emailOptInAt: d("2026-11-01"), emailOptOutAt: d("2026-11-02") })).toBe("unsubscribed");
    expect(emailStatus({ ...none, emailOptInAt: d("2026-11-03"), emailOptOutAt: d("2026-11-02") })).toBe("subscribed");
    expect(smsStatus({ ...none, smsRequestedAt: d("2026-11-01") })).toBe("pending");
    expect(smsStatus({ ...none, smsRequestedAt: d("2026-11-01"), smsConfirmedAt: d("2026-11-01") })).toBe("subscribed");
    expect(smsStatus({ ...none, smsRequestedAt: d("2026-11-01"), smsConfirmedAt: d("2026-11-01"), smsOptOutAt: d("2026-11-05") })).toBe("unsubscribed");
  });
  it("normalizes tags", () => {
    expect(normalizeTags(" VIP, whale ,vip,,  Big   Spender ")).toEqual(["vip", "whale", "big spender"]);
  });
});

describe.skipIf(!url)("customer records", () => {
  const ids: string[] = [];
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  const clean = async () => {
    const old = (await db.siteCustomer.findMany({ where: { email: { startsWith: "cr-" } }, select: { id: true } })).map((c) => c.id);
    await db.siteSubscriptionPayment.deleteMany({ where: { customerId: { in: old } } });
    await db.siteSubscription.deleteMany({ where: { customerId: { in: old } } });
    await db.siteTopup.deleteMany({ where: { customerId: { in: old } } });
    await db.siteLedger.deleteMany({ where: { customerId: { in: old } } });
    await db.siteShipment.deleteMany({ where: { customerId: { in: old } } });
    await db.siteMarketing.deleteMany({ where: { customerId: { in: old } } });
    await db.siteCustomer.deleteMany({ where: { id: { in: old } } });
    await db.siteWaitlist.deleteMany({ where: { email: { startsWith: "cr-" } } });
  };
  beforeEach(async () => {
    await clean();
    ids.length = 0;
    const a = await db.siteCustomer.create({ data: { email: "cr-a@example.com", name: "Ash", signupMethod: "google", tags: ["vip"], createdAt: d("2026-11-20T12:00:00Z") } });
    const b = await db.siteCustomer.create({ data: { email: "cr-b@example.com", signupMethod: "email", createdAt: d("2026-11-21T12:00:00Z") } });
    ids.push(a.id, b.id);
    await db.siteMarketing.create({ data: { customerId: a.id, emailOptInAt: d("2026-11-20T12:00:00Z"), emailSource: "welcome-rewards", smsPhone: "+12565550100", smsRequestedAt: d("2026-11-20T12:01:00Z") } });
    await db.siteTopup.create({ data: { customerId: a.id, baseBits: 5000, bonusBits: 0, cents: 5000, status: "CREDITED", billingState: "TX", billingZip: "75001", createdAt: d("2026-11-22T12:00:00Z") } });
    await db.siteTopup.create({ data: { customerId: a.id, baseBits: 1000, bonusBits: 0, cents: 1000, status: "PENDING", billingState: "TX", billingZip: "75001" } });
    await db.siteLedger.create({ data: { customerId: a.id, delta: 5000, balanceAfter: 5000, kind: "TOPUP", idempotencyKey: `cr-top-${a.id}` } });
    await db.siteLedger.create({ data: { customerId: a.id, delta: -1200, balanceAfter: 3800, kind: "SINGLE", idempotencyKey: `cr-single-${a.id}`, createdAt: d("2026-11-23T12:00:00Z") } });
    const addr = { name: "Ash K", street1: "1 Main St", city: "Austin", state: "TX", zip: "78701", country: "US" };
    for (const k of ["1", "2"])
      await db.siteShipment.create({ data: { customerId: a.id, toName: "Ash K", toAddress: addr, cardCount: 1, feeKind: "USD", idempotencyKey: `cr-ship-${k}-${a.id}`, processBy: new Date() } });
  });
  afterAll(async () => {
    await clean();
    await db.$disconnect();
  });

  it("lists with consent, tags, orders and amount spent, and filters", async () => {
    const all = await listCustomerRecords(db, { q: "cr-" });
    const a = all.customers.find((c) => c.email === "cr-a@example.com")!;
    expect(a).toMatchObject({ emailStatus: "subscribed", smsStatus: "pending", tags: ["vip"], orders: 2, spentCents: 5000, lastOrderAt: "2026-11-23T12:00:00.000Z" });
    expect(all.tags).toContainEqual({ tag: "vip", count: expect.any(Number) });
    const ids2 = (r: Awaited<ReturnType<typeof listCustomerRecords>>) => r.customers.map((c) => c.email);
    expect(ids2(await listCustomerRecords(db, { q: "cr-", email: "subscribed" }))).toEqual(["cr-a@example.com"]);
    expect(ids2(await listCustomerRecords(db, { q: "cr-", email: "never" }))).toEqual(["cr-b@example.com"]);
    expect(ids2(await listCustomerRecords(db, { q: "cr-", buyer: "no" }))).toEqual(["cr-b@example.com"]);
    expect(ids2(await listCustomerRecords(db, { tag: "VIP" }))).toContain("cr-a@example.com");
    expect(ids2(await listCustomerRecords(db, { q: "cr-", sort: "spent" }))[0]).toBe("cr-a@example.com");
    const page = await listCustomerRecords(db, { q: "cr-", limit: 1 });
    expect(page).toMatchObject({ matched: 2, next: 1 });
  });

  it("adds Pack Pass subscribers and estimated monthly revenue", async () => {
    const before = (await listCustomerRecords(db, { q: "cr-", audience: false })).packPass!;
    const end = new Date(Date.now() + 10 * 86_400_000);
    const s = await db.siteSubscription.create({ data: { customerId: ids[0], tier: "pro", provider: "stripe", providerRef: `cr-sub-${ids[0]}`, status: "ACTIVE", currentPeriodEnd: end } });
    await db.siteSubscription.create({ data: { customerId: ids[1], tier: "ultimate", provider: "comp", providerRef: `cr-comp-${ids[1]}`, status: "ACTIVE", currentPeriodEnd: end } });
    await db.siteSubscriptionPayment.create({ data: { subscriptionId: s.id, customerId: ids[0], paymentId: `cr-pay-${ids[0]}`, cents: 4999, paidBits: 4999, bonusBits: 151, periodStart: new Date(), periodEnd: end } });
    const p = (await listCustomerRecords(db, { q: "cr-", audience: false })).packPass!;
    expect(p.subscribers - before.subscribers).toBe(1); // the staff test pass is left out
    expect(p.mrrCents - before.mrrCents).toBe(4999);
    expect(p.collected30dCents - before.collected30dCents).toBe(4999);
  });

  it("returns the full record and applies staff edits", async () => {
    const r = (await customerRecord(db, ids[0]))!;
    expect(r.consent.email).toMatchObject({ status: "subscribed", source: "welcome-rewards" });
    expect(r.consent.sms).toMatchObject({ status: "pending", phone: "+12565550100" });
    expect(r.stats).toMatchObject({ orders: 2, topups: 1, singlesBought: 1, spentCents: 5000, paidBits: 5000, singleBits: 1200, shipments: 2 });
    expect(r.addresses).toHaveLength(1); // same address twice
    expect(r.addresses[0]).toMatchObject({ line1: "1 Main St", city: "Austin", zip: "78701" });
    expect(r.orders.length).toBeGreaterThan(0);

    const u = (await updateCustomerRecord(db, ids[0], { tags: "VIP, Discord", note: " Prefers texts ", unsubscribe: "email" }))!;
    expect(u.tags).toEqual(["vip", "discord"]);
    expect(u.note).toBe("Prefers texts");
    expect(u.consent.email).toMatchObject({ status: "unsubscribed", source: "staff" });
    expect(u.consent.syncedAt).toBeNull(); // Klaviyo sync picks it up
    await expect(updateCustomerRecord(db, ids[0], { unsubscribe: "push" })).rejects.toThrow("Choose email or SMS");
    expect(await customerRecord(db, "nope")).toBeNull();
  });
  it("merges waitlist-only signups into the list and totals (Dec 5 2026)", async () => {
    const base = { termsVersion: "t", emailConsentAt: d("2026-11-25T12:00:00Z") };
    // Only on the waitlist, with a phone: a customer row with Account "Waitlist" and text pending.
    await db.siteWaitlist.create({ data: { ...base, emailKey: "cr-w1@example.com", email: "cr-w1@example.com", phone: "+12565550111", smsConsentAt: base.emailConsentAt, createdAt: d("2026-11-25T12:00:00Z") } });
    // Claimed by an account, or same email as an account: counted once, as the account.
    await db.siteWaitlist.create({ data: { ...base, emailKey: "cr-a@example.com", email: "cr-a@example.com", customerId: ids[0] } });
    await db.siteWaitlist.create({ data: { ...base, emailKey: "crb@example.com", email: "cr-b@example.com" } });
    const all = await listCustomerRecords(db, { q: "cr-", audience: false });
    expect(all.customers.map((c) => c.email)).toEqual(["cr-w1@example.com", "cr-b@example.com", "cr-a@example.com"]); // newest first
    const w = all.customers[0];
    expect(w).toMatchObject({ id: expect.stringMatching(/^waitlist:/), status: "Waitlist", emailStatus: "subscribed", smsStatus: "pending", orders: 0, waitlist: true });
    expect(all.counts).toMatchObject({ emailSubscribed: 2, smsPending: 2 });
    expect(all.total).toBe(all.accounts + all.waitlistOnly);
    expect(all.audience).toBeNull(); // no Klaviyo key in tests
    const only = await listCustomerRecords(db, { q: "cr-", status: "waitlist", audience: false });
    expect(only.customers.map((c) => c.email)).toEqual(["cr-w1@example.com"]);
    expect((await listCustomerRecords(db, { q: "cr-", status: "active", audience: false })).customers.map((c) => c.email)).not.toContain("cr-w1@example.com");
    expect((await listCustomerRecords(db, { q: "cr-", buyer: "yes", audience: false })).customers.map((c) => c.email)).toEqual(["cr-a@example.com"]);
    expect(await customerRecord(db, w.id)).toBeNull();
  });
});
