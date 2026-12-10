import { describe, expect, it } from "vitest";
import { centralMidnight, counterOn, counterSchedule, liveCounter } from "./live-counter.server";

// Dec 9 2026 is Central Standard Time (UTC-6).
const ct = (hh: number, mm = 0) => new Date(Date.UTC(2026, 11, 10, hh + 6, mm) - 86_400_000); // Dec 9, hh:mm CT

describe("live counter schedule", () => {
  it("defaults to 4 PM through midnight Central", () => {
    const env = {} as NodeJS.ProcessEnv;
    expect(counterSchedule(env)).toEqual([16, 24]);
    expect(counterOn(ct(15, 59), env)).toBe(false);
    expect(counterOn(ct(16, 0), env)).toBe(true);
    expect(counterOn(ct(20, 30), env)).toBe(true);
    expect(counterOn(ct(23, 59), env)).toBe(true);
    expect(counterOn(ct(0, 0), env)).toBe(false);
    expect(counterOn(ct(9, 0), env)).toBe(false);
  });
  it("honors off, always, custom and wrapping ranges; bad values fall back to the default", () => {
    expect(counterOn(ct(20), { SITE_LIVE_COUNTER: "off" } as NodeJS.ProcessEnv)).toBe(false);
    expect(counterOn(ct(9), { SITE_LIVE_COUNTER: "always" } as NodeJS.ProcessEnv)).toBe(true);
    expect(counterOn(ct(9), { SITE_LIVE_COUNTER: "8-12" } as NodeJS.ProcessEnv)).toBe(true);
    const wrap = { SITE_LIVE_COUNTER: "20-2" } as NodeJS.ProcessEnv;
    expect(counterOn(ct(21), wrap)).toBe(true);
    expect(counterOn(ct(1), wrap)).toBe(true);
    expect(counterOn(ct(3), wrap)).toBe(false);
    expect(counterSchedule({ SITE_LIVE_COUNTER: "nonsense" } as NodeJS.ProcessEnv)).toEqual([16, 24]);
    expect(counterSchedule({ SITE_LIVE_COUNTER: "30-40" } as NodeJS.ProcessEnv)).toEqual([16, 24]);
  });
  it("works in daylight saving time too (UTC-5)", () => {
    const july4pm = new Date(Date.UTC(2026, 6, 4, 21, 0)); // 4:00 PM CDT
    expect(counterOn(july4pm, {} as NodeJS.ProcessEnv)).toBe(true);
    expect(counterOn(new Date(july4pm.getTime() - 60_000), {} as NodeJS.ProcessEnv)).toBe(false);
  });
});

describe("centralMidnight", () => {
  it("is the start of the Central day", () => {
    expect(centralMidnight(ct(20, 15)).toISOString()).toBe("2026-12-09T06:00:00.000Z");
    expect(centralMidnight(new Date("2026-07-04T21:00:00Z")).toISOString()).toBe("2026-07-04T05:00:00.000Z");
  });
  it("handles the DST change days", () => {
    // Mar 8 2026 (spring forward at 2 AM): midnight was still CST.
    expect(centralMidnight(new Date("2026-03-08T20:00:00Z")).toISOString()).toBe("2026-03-08T06:00:00.000Z");
    // Nov 1 2026 (fall back at 2 AM): midnight was still CDT.
    expect(centralMidnight(new Date("2026-11-01T20:00:00Z")).toISOString()).toBe("2026-11-01T05:00:00.000Z");
  });
});

describe("liveCounter", () => {
  function fakeDb(rows: { customerId: string; n: number }[], emails: Record<string, string>) {
    const seen: unknown[] = [];
    return {
      seen,
      db: {
        siteOpening: { groupBy: async (args: unknown) => { seen.push(args); return rows.map((r) => ({ customerId: r.customerId, _count: { _all: r.n } })); } },
        siteCustomer: { findMany: async () => Object.entries(emails).map(([id, email]) => ({ id, email })) },
      } as never,
    };
  }
  it("is off without reading outside the window", async () => {
    const f = fakeDb([{ customerId: "a", n: 3 }], { a: "a@example.com" });
    expect(await liveCounter(f.db, ct(10), {} as NodeJS.ProcessEnv)).toEqual({ on: false });
    expect(f.seen).toHaveLength(0);
  });
  it("counts today's real openings since Central midnight, staff left out", async () => {
    const f = fakeDb([{ customerId: "a", n: 3 }, { customerId: "b", n: 2 }, { customerId: "s", n: 50 }], { a: "a@example.com", b: "b@gmail.com", s: "trevor@cardbit.com" });
    expect(await liveCounter(f.db, ct(18), {} as NodeJS.ProcessEnv)).toEqual({ on: true, today: 5 });
    const where = (f.seen[0] as { where: Record<string, unknown> }).where;
    expect(where.demo).toBe(false);
    expect(where.reversedAt).toBe(null);
    expect((where.createdAt as { gte: Date }).gte.toISOString()).toBe("2026-12-09T06:00:00.000Z");
  });
});
