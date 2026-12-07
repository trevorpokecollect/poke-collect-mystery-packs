import { describe, expect, it } from "vitest";
import { mergeStep } from "./checkout-steps.server";

const t1 = new Date("2026-12-07T02:00:00Z");
const t2 = new Date("2026-12-07T02:01:00Z");

describe("Buy window checkout steps", () => {
  it("keeps the first time of each step and counts Pay taps", () => {
    let s = mergeStep(null, "card", "", t1)!;
    s = mergeStep(s, "card", "", t2)!;
    expect(s.card).toBe(t1.toISOString());
    s = mergeStep(s, "tap", "card", t1)!;
    s = mergeStep(s, "tap", "wallet", t2)!;
    expect(s).toMatchObject({ tap: t1.toISOString(), taps: 2 });
  });
  it("keeps only known wallets, and the latest error", () => {
    expect(mergeStep(null, "wallets", "applePay,link,evil", t1)!.wallets).toBe("applePay,link");
    expect(mergeStep(null, "wallets", "", t1)!.wallets).toBe("none");
    expect(mergeStep(null, "wallets", "timeout", t1)!.wallets).toBe("timeout");
    const s = mergeStep(mergeStep(null, "error", "Your card was declined.", t1), "error", "Try\nagain " + "x".repeat(300), t2)!;
    expect(s.error!.at).toBe(t2.toISOString());
    expect(s.error!.msg.length).toBe(160);
    expect(s.error!.msg.startsWith("Try again")).toBe(true);
  });
  it("ignores unknown steps and empty errors", () => {
    expect(mergeStep(null, "paid", "", t1)).toBeNull();
    expect(mergeStep(null, "error", "  ", t1)).toBeNull();
  });
});

const url = process.env.TEST_DATABASE_URL;
describe.skipIf(!url)("saving checkout steps", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const { recordCheckoutStep } = await import("./checkout-steps.server");
  const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
  it("updates only the owner's own pending top-up, without moving updatedAt", async () => {
    await db.siteTopup.deleteMany({ where: { paymentId: { startsWith: "cs-step:" } } });
    await db.siteCustomer.deleteMany({ where: { email: { endsWith: "-step@example.com" } } });
    const me = (await db.siteCustomer.create({ data: { email: "me-step@example.com" } })).id;
    const other = (await db.siteCustomer.create({ data: { email: "other-step@example.com" } })).id;
    const base = { baseBits: 1000, bonusBits: 0, cents: 1000, billingState: "TX", billingZip: "75001" };
    const open = await db.siteTopup.create({ data: { ...base, customerId: me, paymentId: "cs-step:1" } });
    const paid = await db.siteTopup.create({ data: { ...base, customerId: me, paymentId: "cs-step:2", status: "CREDITED" } });
    expect(await recordCheckoutStep(db, me, open.id, "tap", "card", t1)).toBe(true);
    expect(await recordCheckoutStep(db, me, open.id, "closed", "", t2)).toBe(true);
    expect(await recordCheckoutStep(db, other, open.id, "error", "nope", t2)).toBe(false); // not theirs
    expect(await recordCheckoutStep(db, me, paid.id, "tap", "card", t2)).toBe(false); // already paid
    expect(await recordCheckoutStep(db, me, open.id, "hack", "", t2)).toBe(false);
    const row = await db.siteTopup.findUniqueOrThrow({ where: { id: open.id } });
    expect(row.checkoutSteps).toEqual({ tap: t1.toISOString(), taps: 1, closed: t2.toISOString() });
    expect(row.updatedAt.getTime()).toBe(open.updatedAt.getTime());
    expect((await db.siteTopup.findUniqueOrThrow({ where: { id: paid.id } })).checkoutSteps).toBeNull();
    await db.$disconnect();
  });
});
