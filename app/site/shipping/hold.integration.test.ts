import { PrismaClient } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { BIG_SHIPMENT_BITS, holdBlocker, shipHoldFor } from "./hold.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const NOW = new Date("2026-12-10T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);
const daysAgo = (d: number) => hoursAgo(d * 24);

describe.skipIf(!url)("targeted shipping hold", () => {
  const wipe = async () => {
    const ids = (await db.siteCustomer.findMany({ where: { email: { endsWith: "@shiphold.test" } }, select: { id: true } })).map((c) => c.id);
    await db.siteTopup.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@shiphold.test" } } });
  };
  beforeEach(wipe);
  afterAll(async () => {
    await wipe();
    await db.$disconnect();
  });

  const customer = (name: string, createdAt: Date, riskStatus?: string) =>
    db.siteCustomer.create({ data: { email: `${name}@shiphold.test`, createdAt, ...(riskStatus ? { riskStatus } : {}) } });
  const topup = (customerId: string, createdAt: Date, status = "CREDITED") =>
    db.siteTopup.create({ data: { customerId, cents: 1000, baseBits: 1000, bonusBits: 0, provider: "stripe", status, createdAt, billingState: "TN", billingZip: "37402" } });

  it("holds a new account's shipment until 72h after its latest payment", async () => {
    const c = await customer("new", daysAgo(3));
    await topup(c.id, hoursAgo(10));
    const h = await shipHoldFor(db, { customerId: c.id, valueBits: 1000 }, NOW);
    expect(h.reasons).toEqual(["new_money"]);
    expect(h.holdUntil?.toISOString()).toBe(new Date(hoursAgo(10).getTime() + 72 * 3_600_000).toISOString());
    expect(h.approvalNeeded).toBe(false);
  });

  it("no hold once 72h have passed, for trusted/staff, or for clean 30+ day accounts", async () => {
    const a = await customer("old-pay", daysAgo(5));
    await topup(a.id, hoursAgo(80));
    expect((await shipHoldFor(db, { customerId: a.id, valueBits: 1000 }, NOW)).holdUntil).toBeNull();

    const clean = await customer("clean", daysAgo(60));
    await topup(clean.id, hoursAgo(2));
    expect(await shipHoldFor(db, { customerId: clean.id, valueBits: BIG_SHIPMENT_BITS + 1 }, NOW)).toMatchObject({ holdUntil: null, approvalNeeded: false });

    const trusted = await customer("trusted", daysAgo(1), "trusted");
    await topup(trusted.id, hoursAgo(1));
    expect((await shipHoldFor(db, { customerId: trusted.id, valueBits: 99_999 }, NOW)).reasons).toEqual([]);

    const staffer = await customer("staff", daysAgo(1));
    await topup(staffer.id, hoursAgo(1));
    expect((await shipHoldFor(db, { customerId: staffer.id, valueBits: 99_999, staff: true }, NOW)).reasons).toEqual([]);
  });

  it("an old account with a disputed payment still gets the new-money hold", async () => {
    const c = await customer("disputed", daysAgo(90));
    await topup(c.id, daysAgo(40), "CHARGEBACK");
    await topup(c.id, hoursAgo(5));
    expect((await shipHoldFor(db, { customerId: c.id, valueBits: 1000 }, NOW)).reasons).toEqual(["new_money"]);
  });

  it("big shipments from accounts under 30 days need a staff OK", async () => {
    const c = await customer("big", daysAgo(10));
    expect(await shipHoldFor(db, { customerId: c.id, valueBits: BIG_SHIPMENT_BITS }, NOW)).toMatchObject({ approvalNeeded: false });
    expect(await shipHoldFor(db, { customerId: c.id, valueBits: BIG_SHIPMENT_BITS + 1 }, NOW)).toMatchObject({ approvalNeeded: true, reasons: ["big_shipment"] });
  });

  it("holdBlocker: release (approvedAt) clears both kinds", () => {
    const later = new Date(NOW.getTime() + 3_600_000);
    expect(holdBlocker({ holdUntil: later, approvalNeeded: false, approvedAt: null }, NOW)).toMatch(/new-payment hold/);
    expect(holdBlocker({ holdUntil: null, approvalNeeded: true, approvedAt: null }, NOW)).toMatch(/staff OK/);
    expect(holdBlocker({ holdUntil: later, approvalNeeded: true, approvedAt: NOW }, NOW)).toBeNull();
    expect(holdBlocker({ holdUntil: NOW, approvalNeeded: false, approvedAt: null }, later)).toBeNull();
  });
});
