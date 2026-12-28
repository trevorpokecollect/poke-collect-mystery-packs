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

  it("Monday Madness: nothing before its first Monday opens, also after a staff opening; its name between Mondays", async () => {
    const env = { SITE_MADNESS: process.env.SITE_MADNESS, SITE_MADNESS_FROM: process.env.SITE_MADNESS_FROM };
    Object.assign(process.env, { SITE_MADNESS: "on", SITE_MADNESS_FROM: "2026-12-28T16:00:00-06:00" });
    const before = await db.sitePack.findUnique({ where: { id: "madness-box" }, select: { active: true, limitedUntil: true } });
    try {
      const data = { active: false, staffTest: false, limitedUntil: new Date("2026-12-29T06:00:00Z") };
      await db.sitePack.upsert({ where: { id: "madness-box" }, create: { id: "madness-box", title: "Monday Madness", priceBits: 3500, ...data }, update: data });
      await db.siteOpening.create({ data: { customerId: "ep-c1", packId: "madness-box", priceBits: 3500 } });
      expect(await endedPackTitle(db, "madness-box", new Date("2026-12-28T18:30:00Z"))).toBeNull();
      await db.sitePack.update({ where: { id: "madness-box" }, data: { active: true } });
      expect(await endedPackTitle(db, "madness-box", new Date("2026-12-28T22:30:00Z"))).toBeNull(); // on sale
      expect(await endedPackTitle(db, "madness-box", new Date("2026-12-29T06:00:05Z"))).toBe("Monday Madness"); // just over, not switched off yet
      await db.sitePack.update({ where: { id: "madness-box" }, data: { active: false } });
      expect(await endedPackTitle(db, "madness-box", new Date("2026-12-30T18:00:00Z"))).toBe("Monday Madness");
    } finally {
      await db.siteOpening.deleteMany({ where: { packId: "madness-box", customerId: "ep-c1" } });
      if (before) await db.sitePack.update({ where: { id: "madness-box" }, data: before });
      for (const [k, v] of Object.entries(env)) if (v == null) delete process.env[k]; else process.env[k] = v;
    }
  });
});
