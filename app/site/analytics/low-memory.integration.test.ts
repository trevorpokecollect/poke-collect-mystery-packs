import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";
import { lowMemory } from "./low-memory.server";
import { overview } from "./report.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const setting = (c: PrismaClient) => c.$queryRaw<{ v: string }[]>`SELECT current_setting('enable_parallel_hash') v`;

describe.skipIf(!url)("low-memory report client", () => {
  afterAll(() => db.$disconnect());

  it("turns shared hash tables off for its own queries only", async () => {
    expect((await setting(lowMemory(db)))[0].v).toBe("off");
    const after = await Promise.all(Array.from({ length: 12 }, () => setting(db)));
    expect(after.every((r) => r[0].v === "on")).toBe(true);
  });

  it("passes values through, keeps other calls working and reports errors", async () => {
    const low = lowMemory(db);
    expect(await low.$queryRaw<{ n: number }[]>`SELECT ${7}::int n`).toEqual([{ n: 7 }]);
    expect(await low.siteVisit.count()).toBe(0);
    await expect(low.$queryRaw`SELECT 1/0`).rejects.toThrow(/division by zero/);
  });

  it("gives the same overview", async () => {
    const deps = { now: new Date("2026-12-30T13:00:00Z"), env: {} as NodeJS.ProcessEnv };
    expect(await overview(lowMemory(db), {}, deps)).toEqual(await overview(db, {}, deps));
  });
});
