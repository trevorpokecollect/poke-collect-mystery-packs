// The free pack page's staff numbers: a first purchase counts for the first screen the ad opened, also when it comes on a later visit.
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { adPackLanding, type AdPackArm } from "./ad-pack";
import { adPackStats } from "./ad-pack.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const ago = (hours: number) => new Date(Date.now() - hours * 3600_000);

describe.skipIf(!url)("sales per first screen", () => {
  const wipe = async () => {
    const customers = { email: { endsWith: "@adpack.test" } };
    const mine = { customerId: { in: (await db.siteCustomer.findMany({ where: customers, select: { id: true } })).map((c) => c.id) } };
    await db.siteVisit.deleteMany({ where: { visitorId: { startsWith: "adpack-" } } });
    await db.siteSubscriptionPayment.deleteMany({ where: mine });
    await db.siteSubscription.deleteMany({ where: mine });
    await db.siteTopup.deleteMany({ where: mine });
    await db.siteCustomer.deleteMany({ where: customers });
  };
  beforeEach(wipe);
  afterAll(async () => { await wipe(); await db.$disconnect(); });

  let n = 0;
  const visit = (landingPath: string, customerId?: string) => db.siteVisit.create({ data: { visitorId: `adpack-${++n}`, customerId, landingPath, exitPath: "/", source: "paid", device: "mobile", startedAt: ago(10) } });
  /** Came from an ad 10 hours ago and signed in: right there, or in Chrome after leaving the app. */
  const person = async (arm: AdPackArm, inChrome = false) => {
    const { id } = await db.siteCustomer.create({ data: { email: `p${++n}-${Date.now()}@adpack.test` } }), land = adPackLanding(arm);
    if (inChrome) await visit(land.click);
    await visit(inChrome ? land.again[0] : land.click, id);
    return id;
  };
  const topup = (customerId: string, cents: number, hours: number, status = "CREDITED") => db.siteTopup.create({ data: { customerId, baseBits: cents, bonusBits: 0, cents, status, billingState: "TX", billingZip: "75001", createdAt: ago(hours) } });

  it("counts first purchases after the ad, and nobody who bought before or only looked", async () => {
    const before = await adPackStats(db);
    const buyer = await person("page"), chrome = await person("page", true), pass = await person("home"), past = await person("home"), looked = await person("home");
    await topup(buyer, 1000, 9);
    await topup(buyer, 2500, 1);
    await topup(chrome, 5000, 2, "REFUNDED"); // still a first purchase
    await topup(past, 1000, 50);
    await topup(past, 10000, 1);
    await topup(looked, 1000, 3, "PENDING"); // opened the Buy window only
    const plan = await db.siteSubscription.create({ data: { customerId: pass, tier: "plus", providerRef: `adpack-${Date.now()}`, status: "ACTIVE" } });
    await db.siteSubscriptionPayment.create({ data: { subscriptionId: plan.id, customerId: pass, paymentId: `adpack-${Date.now()}`, cents: 2499, paidBits: 2500, bonusBits: 375, periodStart: ago(4), periodEnd: ago(-700), createdAt: ago(4) } });
    const after = await adPackStats(db);
    const added = (arm: AdPackArm) => [after[arm].clicks - before[arm].clicks, after[arm].signedIn - before[arm].signedIn, after[arm].bought - before[arm].bought, after[arm].cents - before[arm].cents];
    expect(added("page")).toEqual([2, 2, 2, 8500]);
    expect(added("home")).toEqual([3, 3, 1, 2499]);
  });
});
