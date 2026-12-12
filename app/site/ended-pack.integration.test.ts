import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { endedPackTitle } from "./ended-pack.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });

describe.skipIf(!url)("ended pack page (Dec 11 2026)", () => {
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  afterAll(async () => { await db.$disconnect(); });
  beforeEach(async () => {
    await db.siteOpening.deleteMany({ where: { packId: { startsWith: "ep-" } } });
    await db.sitePack.deleteMany({ where: { id: { startsWith: "ep-" } } });
  });

  it("names a sold pack that is now off sale or past its limited run, and nothing else", async () => {
    const now = new Date("2026-12-11T20:00:00Z");
    await db.sitePack.createMany({ data: [
      { id: "ep-chase", title: "Chase Pack", priceBits: 2500, active: false },
      { id: "ep-limited", title: "Holiday Box", priceBits: 5000, active: true, limitedUntil: new Date("2026-12-01T00:00:00Z") },
      { id: "ep-live", title: "Gold Pack", priceBits: 1000, active: true },
      { id: "ep-draft", title: "Draft Pack", priceBits: 1000, active: false },
      { id: "ep-staff", title: "Slab Pack", priceBits: 9000, active: false, staffTest: true },
    ] });
    await db.siteOpening.create({ data: { customerId: "ep-c1", packId: "ep-chase", priceBits: 2500 } });
    await db.siteOpening.create({ data: { customerId: "ep-c1", packId: "ep-staff", priceBits: 9000 } });
    await db.siteOpening.create({ data: { customerId: "ep-c1", packId: "ep-draft", priceBits: 0, demo: true } });
    expect(await endedPackTitle(db, "ep-chase", now)).toBe("Chase Pack");
    expect(await endedPackTitle(db, "ep-limited", now)).toBe("Holiday Box");
    expect(await endedPackTitle(db, "ep-live", now)).toBeNull();
    expect(await endedPackTitle(db, "ep-draft", now)).toBeNull(); // only demo openings: never sold
    expect(await endedPackTitle(db, "ep-staff", now)).toBeNull();
    expect(await endedPackTitle(db, "ep-unknown", now)).toBeNull();
    expect(await endedPackTitle(db, "../x", now)).toBeNull();
  });
});
