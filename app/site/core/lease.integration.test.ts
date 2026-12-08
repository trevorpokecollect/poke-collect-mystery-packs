import { PrismaClient } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { claimRun, onceAcrossCopies } from "./lease.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });

describe.skipIf(!url)("job leases (one runner per cycle across copies)", () => {
  beforeEach(async () => {
    await db.appValue.deleteMany({ where: { key: { startsWith: "cardbit-site:lease:test-" } } });
  });
  afterAll(async () => {
    await db.appValue.deleteMany({ where: { key: { startsWith: "cardbit-site:lease:test-" } } });
    await db.$disconnect();
  });

  it("lets exactly one of many simultaneous callers run, then the next cycle", async () => {
    const t0 = new Date("2026-12-08T12:00:00Z");
    const wins = await Promise.all(Array.from({ length: 15 }, () => claimRun(db, "test-job", 5 * 60_000, t0)));
    expect(wins.filter(Boolean)).toHaveLength(1);
    expect(await claimRun(db, "test-job", 5 * 60_000, new Date(t0.getTime() + 60_000))).toBe(false);
    // A little before the full gap, so drifting clocks on the same timer still get their turn.
    expect(await claimRun(db, "test-job", 5 * 60_000, new Date(t0.getTime() + 4.6 * 60_000))).toBe(true);
  });

  it("keeps jobs separate and can be switched off", async () => {
    const t0 = new Date();
    expect(await claimRun(db, "test-a", 60_000, t0)).toBe(true);
    expect(await claimRun(db, "test-b", 60_000, t0)).toBe(true);
    expect(await claimRun(db, "test-a", 60_000, t0, { SITE_JOB_LEASES: "off" })).toBe(true);
  });

  it("only runs the work for the winner", async () => {
    let runs = 0;
    await Promise.all(Array.from({ length: 6 }, () => onceAcrossCopies(db, "test-work", 60_000, () => runs++)));
    expect(runs).toBe(1);
  });
});
