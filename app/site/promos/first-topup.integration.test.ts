// First Top-Up Bonus (Dec 5 2026): +20% (max 1,000) on the first purchase started within 24h of the first opening.
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { balanceOf } from "../core/ledger.server";
import { handleCoinflowEvent, topupPackage } from "../payments/coinflow.server";
import { FIRST_TOPUP_KEY, firstTopupAmount, firstTopupConfig, firstTopupOffer } from "./first-topup.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });

describe("firstTopupAmount", () => {
  it("defaults: 20% rounded down, no cap, no deadline; off by default", () => {
    const cfg = firstTopupConfig({ SITE_FIRST_TOPUP_BONUS: "on" });
    expect(cfg.capBits).toBe(0);
    expect(cfg.hours).toBe(0);
    expect(firstTopupAmount(1000, cfg)).toBe(200);
    expect(firstTopupAmount(50000, cfg)).toBe(10000);
    expect(firstTopupConfig({ SITE_FIRST_TOPUP_CAP: "0", SITE_FIRST_TOPUP_HOURS: "0" }).capBits).toBe(0);
  });
  it("20% rounded down, capped at 1,000 when a cap is set", () => {
    const cfg = firstTopupConfig({ SITE_FIRST_TOPUP_BONUS: "on", SITE_FIRST_TOPUP_CAP: "1000", SITE_FIRST_TOPUP_HOURS: "24" });
    expect(firstTopupAmount(1000, cfg)).toBe(200);
    expect(firstTopupAmount(1234, cfg)).toBe(246);
    expect(firstTopupAmount(50000, cfg)).toBe(1000);
    expect(firstTopupAmount(0, cfg)).toBe(0);
    expect(firstTopupConfig({}).on).toBe(false);
  });
});

describe.skipIf(!url)("first top-up bonus", () => {
  let customerId = "";
  const prev = { ...process.env };
  const wipe = async () => {
    await db.siteWebhookEvent.deleteMany();
    await db.siteOpening.deleteMany();
    await db.siteTopup.deleteMany();
    await db.siteLedger.deleteMany();
    await db.siteWallet.deleteMany();
    await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@ftb.test" } } });
  };
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    // Most cases below test the optional deadline + cap (SITE_FIRST_TOPUP_HOURS / _CAP); the defaults have neither.
    process.env = { ...prev, SITE_FIRST_TOPUP_BONUS: "on", SITE_FIRST_TOPUP_CAP: "1000", SITE_FIRST_TOPUP_HOURS: "24" };
    delete process.env.SITE_FIRST_TOPUP_FROM;
    await wipe();
    customerId = (await db.siteCustomer.create({ data: { email: `a${Date.now()}@ftb.test` } })).id;
  });
  afterAll(async () => {
    process.env = prev;
    await wipe();
    await db.$disconnect();
  });
  const opened = (cid: string, at = new Date()) => db.siteOpening.create({ data: { customerId: cid, packId: "p", priceBits: 250, createdAt: at } });
  const topup = (cid: string, bits = 1000, extra: Record<string, unknown> = {}) =>
    db.siteTopup.create({ data: { customerId: cid, ...topupPackage(bits)!, billingState: "TX", billingZip: "75001", ...extra } });
  const settle = (t: { id: string; customerId: string; cents: number }, id: string) =>
    handleCoinflowEvent({ db }, { eventType: "Settled", data: { id, subtotal: { cents: t.cents, currency: "USD" }, webhookInfo: { topupId: t.id, customerId: t.customerId } } });

  it("no offer before the first opening; offer with a 24h window after it", async () => {
    expect(await firstTopupOffer(db, customerId)).toBeNull();
    const o = await opened(customerId, new Date(Date.now() - 3600_000));
    const offer = await firstTopupOffer(db, customerId);
    expect(offer?.pct).toBe(20);
    expect(Date.parse(offer!.endsAt!)).toBe(o.createdAt.getTime() + 24 * 3600_000);
  });

  it("defaults (Dec 6 2026): offer before any opening, no deadline, no cap", async () => {
    delete process.env.SITE_FIRST_TOPUP_CAP;
    delete process.env.SITE_FIRST_TOPUP_HOURS;
    const offer = await firstTopupOffer(db, customerId);
    expect(offer).toEqual({ pct: 20, capBits: null, endsAt: null });
    const t = await topup(customerId, 50000, { createdAt: new Date(Date.now() - 30 * 24 * 3600_000) });
    await settle(t, "pay_nocap");
    expect(await balanceOf(db, customerId)).toBe(50000 + 2500 + 10000);
    expect(await firstTopupOffer(db, customerId)).toBeNull();
  });

  it("doesn't stack with a 20% Top-Up Bonus event (Dec 22 2026), still stacks with a 10% one", async () => {
    delete process.env.SITE_FIRST_TOPUP_CAP;
    delete process.env.SITE_FIRST_TOPUP_HOURS;
    const t = await topup(customerId, 50000, { bonusBits: 2500 + 10000, eventBits: 10000 });
    await settle(t, "pay_ev20");
    expect(await balanceOf(db, customerId)).toBe(50000 + 2500 + 10000);
    const other = (await db.siteCustomer.create({ data: { email: `b${Date.now()}@ftb.test` } })).id;
    const t2 = await topup(other, 50000, { bonusBits: 2500 + 5000, eventBits: 5000 });
    await settle(t2, "pay_ev10");
    expect(await balanceOf(db, other)).toBe(50000 + 2500 + 5000 + 10000);
  });

  it("pays +20% once on the first credited top-up, never on a replay or a second purchase", async () => {
    await opened(customerId);
    const t = await topup(customerId, 1000);
    expect(await settle(t, "pay_1")).toBe("credited");
    expect(await settle(t, "pay_1")).toBe("replay");
    expect(await balanceOf(db, customerId)).toBe(1200);
    expect(await firstTopupOffer(db, customerId)).toBeNull();
    const t2 = await topup(customerId, 1000);
    await settle(t2, "pay_2");
    expect(await balanceOf(db, customerId)).toBe(2200);
    expect(await db.siteLedger.count({ where: { idempotencyKey: FIRST_TOPUP_KEY + customerId } })).toBe(1);
  });

  it("caps at 1,000 and stacks with the $500 package bonus", async () => {
    await opened(customerId);
    const t = await topup(customerId, 50000);
    await settle(t, "pay_big");
    expect(await balanceOf(db, customerId)).toBe(50000 + 2500 + 1000);
  });

  it("not paid after the window; SITE_FIRST_TOPUP_FROM restarts it for earlier openers", async () => {
    await opened(customerId, new Date(Date.now() - 48 * 3600_000));
    expect(await firstTopupOffer(db, customerId)).toBeNull();
    const late = await topup(customerId, 1000);
    await settle(late, "pay_late");
    expect(await balanceOf(db, customerId)).toBe(1000);

    const c2 = (await db.siteCustomer.create({ data: { email: `b${Date.now()}@ftb.test` } })).id;
    await opened(c2, new Date(Date.now() - 48 * 3600_000));
    process.env.SITE_FIRST_TOPUP_FROM = new Date(Date.now() - 3600_000).toISOString();
    expect(await firstTopupOffer(db, c2)).not.toBeNull();
    const t = await topup(c2, 1000);
    await settle(t, "pay_from");
    expect(await balanceOf(db, c2)).toBe(1200);
  });

  it("checkout started inside the window still earns it when credited after", async () => {
    await opened(customerId, new Date(Date.now() - 25 * 3600_000));
    const t = await topup(customerId, 1000, { createdAt: new Date(Date.now() - 1.5 * 3600_000) });
    await settle(t, "pay_edge");
    expect(await balanceOf(db, customerId)).toBe(1200);
  });

  it("one per person: same card on a second account gets no bonus", async () => {
    await opened(customerId);
    const t = await topup(customerId, 1000);
    await db.siteTopup.update({ where: { id: t.id }, data: { cardFingerprint: "fp_same" } });
    await settle(t, "pay_a");
    const c2 = (await db.siteCustomer.create({ data: { email: `c${Date.now()}@ftb.test` } })).id;
    await opened(c2);
    const t2 = await topup(c2, 1000, { cardFingerprint: "fp_same" });
    await settle(t2, "pay_b");
    expect(await balanceOf(db, c2)).toBe(1000);
  });

  it("refund takes the bonus back with the purchase", async () => {
    await opened(customerId);
    const t = await topup(customerId, 1000);
    await settle(t, "pay_r");
    expect(await balanceOf(db, customerId)).toBe(1200);
    await handleCoinflowEvent({ db }, { eventType: "Refund", data: { refundId: "ref_1", paymentId: "pay_r", totals: { subtotal: { cents: 1000 } } } });
    expect(await balanceOf(db, customerId)).toBe(0);
  });

  it("switch off: nothing paid", async () => {
    process.env.SITE_FIRST_TOPUP_BONUS = "off";
    await opened(customerId);
    const t = await topup(customerId, 1000);
    await settle(t, "pay_off");
    expect(await balanceOf(db, customerId)).toBe(1000);
  });
});
