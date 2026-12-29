// SITE_BANK_CHECK (Dec 29 2026): who still gets the forced bank check (3D Secure), and the results on the staff page.
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { bankCheckFrom, inOfferHalf } from "../promos/buyer-offers";
import { bankCheckHalf, bankCheckStats, bankCheckStatsHtml } from "../promos/tour-stats.server";
import { threeDSecureFor } from "./guard.server";

const url = process.env.TEST_DATABASE_URL;
const clear = () => { delete process.env.SITE_BANK_CHECK; delete process.env.SITE_BANK_CHECK_FROM; };

describe.skipIf(!url)("the forced bank check", () => {
  const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
  const day = 86_400_000, now = new Date();
  type C = { id: string; email: string; createdAt: Date; riskStatus: string };
  let inHalf: C, outHalf: C, old: C, staff: C;
  const make = async (id: string, email: string, ageDays: number) => (await db.siteCustomer.create({ data: { id, email, createdAt: new Date(now.getTime() - ageDays * day) } })) as C;
  const topup = (customerId: string, data: object) => db.siteTopup.create({ data: { customerId, baseBits: 1000, bonusBits: 0, cents: 1000, billingState: "TX", billingZip: "75001", provider: "stripe", ...data } });
  const check = (c: C, cents: number) => threeDSecureFor(db, c, cents, now);

  beforeAll(async () => {
    const ids = Array.from({ length: 100 }, (_, i) => `bank-${i}`);
    inHalf = await make(ids.find((i) => inOfferHalf("bank-check", i))!, "in@gmail.test", 1);
    outHalf = await make(ids.find((i) => !inOfferHalf("bank-check", i))!, "out@gmail.test", 1);
    old = await make(ids.filter((i) => !inOfferHalf("bank-check", i))[1], "old@gmail.test", 30);
    await topup(old.id, { status: "CREDITED", createdAt: new Date(now.getTime() - 20 * day) });
    staff = await make("bank-staff", "someone@cardbit.com", 1);
  });
  afterEach(clear);
  afterAll(async () => {
    const ids = [inHalf, outHalf, old, staff].map((c) => c.id);
    await db.siteTopup.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteCustomer.deleteMany({ where: { id: { in: ids } } });
    await db.$disconnect();
  });

  it("changes nothing for customers until it is switched on, and nothing at all when off", async () => {
    for (const c of [inHalf, outHalf]) expect(await check(c, 1000)).toBe("any");
    expect(await check(old, 1000)).toBe("automatic");
    expect(await check(staff, 1000)).toBe("automatic");
    process.env.SITE_BANK_CHECK = "off";
    expect(await check(staff, 1000)).toBe("any");
  });

  it("half: drops it under $100 for that half only, and the other half and past buyers stay as they were", async () => {
    process.env.SITE_BANK_CHECK = "half";
    expect(await check(inHalf, 1000)).toBe("automatic");
    expect(await check(inHalf, 9_999)).toBe("automatic");
    expect(await check(outHalf, 1000)).toBe("any");
    expect(await check(old, 1000)).toBe("automatic");
  });

  it("$100 and up and accounts under review always keep it", async () => {
    for (const mode of ["half", "on"]) {
      process.env.SITE_BANK_CHECK = mode;
      for (const c of [inHalf, outHalf, old, staff]) expect(await check(c, 10_000)).toBe("any");
      expect(await check({ ...inHalf, riskStatus: "review" }, 1000)).toBe("any");
    }
  });

  it("counts both halves for the staff page from the start of the test", async () => {
    expect(await bankCheckStats(db)).toBeNull();
    process.env.SITE_BANK_CHECK = "half";
    expect(await bankCheckStats(db)).toBeNull(); // no start yet
    expect(bankCheckFrom({ SITE_BANK_CHECK_FROM: "2026-12-29T12:00" })).toBeNull(); // no time zone
    process.env.SITE_BANK_CHECK_FROM = new Date(now.getTime() - day).toISOString();
    const at = now.toISOString(), bankErr = { at, msg: "We are unable to authenticate your payment method. Please choose a different payment method and try again." };
    await topup(inHalf.id, { checkoutSteps: { tap: at }, status: "CREDITED" });
    await topup(outHalf.id, { checkoutSteps: { tap: at, error: bankErr } });
    await topup(old.id, { checkoutSteps: { tap: at }, status: "CREDITED" }); // bought before the test: left out
    await topup(staff.id, { checkoutSteps: { tap: at }, status: "CREDITED" }); // staff: left out
    const s = await bankCheckStats(db);
    expect(s).toEqual({ without: { tried: 1, bankFailed: 0, paid: 1, chargebacks: 0 }, forced: { tried: 1, bankFailed: 1, paid: 0, chargebacks: 0 } });
    expect(bankCheckStatsHtml(s)).toBe("<p><b>No Forced Check:</b> 1 person tapped Pay, 0 (0%) failed the bank check, 1 (100%) paid, 0 chargebacks.<br><b>Forced Check:</b> 1 person tapped Pay, 1 (100%) failed the bank check, 0 (0%) paid, 0 chargebacks.</p>");
  });

  it("leaves out people who only looked and payments of $100 or more", () => {
    const row = (cents: number, status: string, checkoutSteps: object) => ({ cents, status, createdAt: now, checkoutSteps });
    expect(bankCheckHalf([[row(1000, "PENDING", { card: "x" })], [row(10_000, "CREDITED", { tap: "x" })], [row(2500, "CHARGEBACK", { tap: "x" })]])).toEqual({ tried: 1, bankFailed: 0, paid: 1, chargebacks: 1 });
  });
});
