// Signup Lock + Top-Up Lock + Locked Cardbits (Trevor, Dec 6 2026).
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { balanceOf } from "../core/ledger.server";
import { handleCoinflowEvent, topupPackage } from "../payments/coinflow.server";
import { confirmSms, joinEmail, requestSms, welcomeView } from "./promos.server";
import { signupLockedBits } from "./signup-lock.server";
import { lockedBits, lockedResponse, releaseLocked, splitOffer, unlocked } from "./unlock.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });

describe("splitOffer", () => {
  it("held part rounds down, the wallet gets the rest", () => {
    expect(splitOffer(85)).toEqual({ now: 43, locked: 42 });
    expect(splitOffer(100)).toEqual({ now: 50, locked: 50 });
    expect(splitOffer(1)).toEqual({ now: 1, locked: 0 });
  });
});

describe.skipIf(!url)("top-up locks", () => {
  const prev = { ...process.env };
  let c = { id: "", email: "" };
  const wipe = async () => {
    await db.siteWebhookEvent.deleteMany();
    await db.siteLockedBits.deleteMany();
    await db.siteTopup.deleteMany();
    await db.siteLedger.deleteMany();
    await db.siteWallet.deleteMany();
    await db.siteMarketing.deleteMany();
    await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@lock.test" } } });
  };
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    process.env = { ...prev, SITE_TOPUP_LOCK: "on", SITE_SIGNUP_LOCK: "on", CARDBIT_SITE_WELCOME: "on", SITE_FIRST_TOPUP_BONUS: "on" };
    delete process.env.SITE_FIRST_TOPUP_CAP;
    delete process.env.SITE_FIRST_TOPUP_HOURS;
    delete process.env.SITE_FIRST_TOPUP_FROM;
    await wipe();
    const row = await db.siteCustomer.create({ data: { email: `a${Date.now()}@lock.test` } });
    c = { id: row.id, email: row.email };
  });
  afterAll(async () => {
    process.env = prev;
    await wipe();
    await db.$disconnect();
  });
  const topup = (bits = 1000) => db.siteTopup.create({ data: { customerId: c.id, ...topupPackage(bits)!, billingState: "TX", billingZip: "75001" } });
  const settle = (t: { id: string; customerId: string; cents: number }, id: string) =>
    handleCoinflowEvent({ db }, { eventType: "Settled", data: { id, subtotal: { cents: t.cents, currency: "USD" }, webhookInfo: { topupId: t.id, customerId: t.customerId } } });

  it("signup rewards are recorded but paid with the first top-up, stacking with +20%", async () => {
    const customer = (await db.siteCustomer.findUnique({ where: { id: c.id } }))!;
    expect(await joinEmail(db, customer, true)).toEqual({ credited: 0, locked: 200 });
    expect(await requestSms(db, customer, "2565550188", true)).toMatchObject({ credited: 0, confirmToEarn: 300 });
    expect(await confirmSms(db, c.id, "+12565550188")).toMatchObject({ credited: 0, locked: 300 }); // replied Y
    expect(await balanceOf(db, c.id)).toBe(0);
    expect((await welcomeView(db, customer)).lock).toEqual({ pending: 500 });
    expect(await signupLockedBits(db, c)).toBe(500);
    const t = await topup(1000);
    await settle(t, "pay_lock1");
    expect(await balanceOf(db, c.id)).toBe(1000 + 200 + 500);
    expect((await welcomeView(db, customer)).lock).toBeNull();
    // Replays never pay twice.
    await settle(t, "pay_lock1");
    expect(await balanceOf(db, c.id)).toBe(1700);
  });

  it("after a top-up, joining pays right away", async () => {
    await settle(await topup(1000), "pay_lock2");
    const customer = (await db.siteCustomer.findUnique({ where: { id: c.id } }))!;
    expect(await joinEmail(db, customer, true)).toEqual({ credited: 200 });
  });

  it("features refuse until the first top-up; SITE_TOPUP_LOCK=off opens them", async () => {
    expect(await unlocked(db, c)).toBe(false);
    expect((await lockedResponse(db, c, "Trades"))?.body.code).toBe("topup_required");
    process.env.SITE_TOPUP_LOCK = "off";
    expect(await unlocked(db, c)).toBe(true);
    process.env.SITE_TOPUP_LOCK = "on";
    await settle(await topup(1000), "pay_lock3");
    expect(await unlocked(db, c)).toBe(true);
    expect(await lockedResponse(db, c, "Trades")).toBeNull();
  });

  it("Locked Cardbits release once with the first top-up", async () => {
    await db.siteLockedBits.create({ data: { customerId: c.id, bits: 42, source: "buyback", ref: "copy1", idempotencyKey: "sb:1" } });
    await db.siteLockedBits.create({ data: { customerId: c.id, bits: 8, source: "buyback", ref: "copy2", idempotencyKey: "sb:2" } });
    expect(await lockedBits(db, c.id)).toBe(50);
    await settle(await topup(1000), "pay_lock4");
    expect(await balanceOf(db, c.id)).toBe(1000 + 200 + 50);
    expect(await lockedBits(db, c.id)).toBe(0);
    const again = await db.$transaction((tx) => releaseLocked(tx, c.id, "x"));
    expect(again.credited).toBe(0);
  });

  it("a refunded first top-up takes back the unlocked 500 and re-locks released Sell Back Cardbits", async () => {
    const customer = (await db.siteCustomer.findUnique({ where: { id: c.id } }))!;
    await joinEmail(db, customer, true);
    await requestSms(db, customer, "2565550189", true);
    await confirmSms(db, c.id, "+12565550189");
    await db.siteLockedBits.create({ data: { customerId: c.id, bits: 40, source: "buyback", ref: "copy9", idempotencyKey: "sb:9" } });
    const t = await topup(1000);
    await settle(t, "pay_lock5");
    expect(await balanceOf(db, c.id)).toBe(1000 + 200 + 500 + 40);
    const ev = { eventType: "Refund", data: { refundId: "ref_lock5", paymentId: "pay_lock5", totals: { subtotal: { cents: 1000 } } } };
    expect(await handleCoinflowEvent({ db }, ev)).toBe("refunded");
    expect(await balanceOf(db, c.id)).toBe(0);
    expect(await lockedBits(db, c.id)).toBe(40);
    expect(await unlocked(db, c)).toBe(false);
    // Replay changes nothing.
    expect(await handleCoinflowEvent({ db }, ev)).toBe("replay");
    expect(await balanceOf(db, c.id)).toBe(0);
    expect(await lockedBits(db, c.id)).toBe(40);
  });
});
