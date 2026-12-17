import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";
import { BARS_PAUSED_KEY, barsPaused, barsStaffView, setBarsPaused } from "./bars-pause.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });

describe.skipIf(!url)("Pause Bars staff switch (Dec 17 2026)", () => {
  afterAll(async () => { await db.appValue.deleteMany({ where: { key: BARS_PAUSED_KEY } }); await db.$disconnect(); });

  it("is off until staff pause it, then off again after resume", async () => {
    await db.appValue.deleteMany({ where: { key: BARS_PAUSED_KEY } });
    expect(await barsPaused(db)).toBe(false);
    expect((await setBarsPaused(db, "staff@test", true)).paused).toBe(true);
    expect(await barsPaused(db)).toBe(true);
    expect((await barsStaffView(db)).paused).toBe(true);
    expect((await setBarsPaused(db, "staff@test", false)).paused).toBe(false);
    expect(await barsPaused(db)).toBe(false);
  });

  it("refuses anything but true or false", async () => {
    await expect(setBarsPaused(db, "staff@test", "yes")).rejects.toThrow(/true or false/);
  });
});
