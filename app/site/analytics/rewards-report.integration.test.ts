import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { missionBase, rewardsReport } from "./rewards-report.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const SHOP = "cardbit-site";

describe("missionBase", () => {
  it("drops the day or week from daily and weekly claims", () => {
    expect(missionBase("daily-pack:2026-12-06")).toBe("daily-pack");
    expect(missionBase("first-pack")).toBe("first-pack");
  });
});

describe.skipIf(!url)("Rewards report", () => {
  const ids: string[] = [];
  beforeAll(async () => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  afterAll(async () => {
    await db.sitePageView.deleteMany({ where: { visitId: { startsWith: "rr-" } } });
    await db.siteVisit.deleteMany({ where: { id: { startsWith: "rr-" } } });
    await db.siteTopup.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteMissionClaim.deleteMany({ where: { customerId: { in: ids } } });
    await db.cardbitSpin.deleteMany({ where: { customerId: { in: ids } } });
    await db.cardbitProfile.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteCustomer.deleteMany({ where: { id: { in: ids } } });
    await db.$disconnect();
  });

  it("compares Rewards visitors with everyone else and counts claims, spins and levels", async () => {
    const now = new Date();
    const mk = async (email: string) => (await db.siteCustomer.create({ data: { email } })).id;
    const a = await mk("rr-a@example.com"), b = await mk("rr-b@example.com"), c = await mk("rr-c@example.com");
    ids.push(a, b, c);
    const visit = async (id: string, customerId: string, paths: string[]) => {
      await db.siteVisit.create({ data: { id, visitorId: id, customerId, landingPath: "/", exitPath: "/", source: "direct", device: "mobile", startedAt: new Date(now.getTime() - 30 * 60_000), lastSeenAt: now } });
      await db.sitePageView.createMany({ data: paths.map((path) => ({ visitId: id, path })) });
    };
    await visit("rr-1", a, ["/", "/rewards"]);
    await visit("rr-2", b, ["/rewards"]);
    await visit("rr-3", c, ["/packs/bit"]);
    await db.siteTopup.create({ data: { customerId: a, baseBits: 1000, bonusBits: 0, cents: 1000, status: "CREDITED", paymentId: "rr:1", billingState: "TX", billingZip: "75001" } });
    await db.siteMissionClaim.createMany({ data: [{ customerId: a, missionId: "first-pack", xp: 10, sparks: 100 }, { customerId: b, missionId: "daily-checkin:2026-12-06", xp: 5 }] });
    await db.cardbitSpin.create({ data: { shop: SHOP, customerId: b, day: "2026-12-06", tier: "basic", prizeKind: "sparks", amount: 25 } });
    await db.cardbitProfile.createMany({ data: [{ shop: SHOP, customerId: a, xp: 120 }, { shop: SHOP, customerId: b, xp: 5 }] });

    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(now);
    const rep = await rewardsReport(db, { from: today, to: today, compare: "none" }, { env: {} as NodeJS.ProcessEnv, now });
    expect(rep.visitors.rewards).toMatchObject({ customers: 2, paid: 1, paidRate: 0.5 });
    expect(rep.visitors.others).toMatchObject({ customers: 1, paid: 0 });
    expect(rep.claims).toMatchObject({ n: 2, claimers: 2, xp: 15, sparks: 100 });
    expect(rep.topClaims.map((x) => x.id).sort()).toEqual(["daily-checkin", "first-pack"]);
    expect(rep.spins).toEqual([{ tier: "basic", spins: 1, accounts: 1, cards: 0, cardBits: 0 }]);
    expect(rep.levels.find((x) => x.band === "Levels 5–9")?.n).toBeGreaterThanOrEqual(1);
    expect(rep.previous).toBeNull();
  });
});
