// Short in-process caches for busy public reads (memo.server.ts).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { forget, memo, resetMemo, throttle } from "./memo.server";

beforeEach(() => { process.env.SITE_CACHE = "on"; });
afterEach(() => { resetMemo(); delete process.env.SITE_CACHE; });

describe("memo", () => {
  it("shares one load between callers that arrive together", async () => {
    let loads = 0;
    const load = () => new Promise<number>((r) => setTimeout(() => r(++loads), 10));
    const out = await Promise.all(Array.from({ length: 50 }, () => memo("k", { ttlMs: 1000 }, load)));
    expect(new Set(out)).toEqual(new Set([1]));
    expect(loads).toBe(1);
  });

  it("serves the cached value inside the TTL, then a stale one while it refreshes, then waits past max stale", async () => {
    let t = 0, loads = 0;
    const opts = { ttlMs: 100, maxStaleMs: 300, now: () => t };
    const load = async () => ++loads;
    expect(await memo("k", opts, load)).toBe(1);
    t = 50; expect(await memo("k", opts, load)).toBe(1);
    t = 150; expect(await memo("k", opts, load)).toBe(1); // stale served, refresh started
    await Promise.resolve(); await Promise.resolve();
    expect(await memo("k", opts, load)).toBe(2);
    t = 1000; expect(await memo("k", opts, load)).toBe(3); // too old: waits for a fresh load
  });

  it("never caches errors", async () => {
    let n = 0;
    await expect(memo("k", { ttlMs: 1000 }, async () => { n++; throw new Error("db down"); })).rejects.toThrow("db down");
    expect(await memo("k", { ttlMs: 1000 }, async () => ++n)).toBe(2);
  });

  it("forget drops entries by prefix and ignores a load that started before the forget", async () => {
    let v = 1;
    expect(await memo("store/catalog", { ttlMs: 1000 }, async () => v)).toBe(1);
    expect(await memo("events", { ttlMs: 1000 }, async () => "e")).toBe("e");
    v = 2;
    forget("store/");
    expect(await memo("store/catalog", { ttlMs: 1000 }, async () => v)).toBe(2);
    expect(await memo("events", { ttlMs: 1000 }, async () => "new")).toBe("e");

    let release!: (n: number) => void;
    const slow = memo("x", { ttlMs: 1000 }, () => new Promise<number>((r) => (release = r)));
    forget("x");
    release(1);
    expect(await slow).toBe(1); // the waiting caller still gets its answer
    expect(await memo("x", { ttlMs: 1000 }, async () => 9)).toBe(9); // but it was not kept
  });

  it("SITE_CACHE=off loads every time", async () => {
    process.env.SITE_CACHE = "off";
    let n = 0;
    await memo("k", { ttlMs: 1000 }, async () => ++n);
    expect(await memo("k", { ttlMs: 1000 }, async () => ++n)).toBe(2);
  });

  it("throttle runs a job at most once per window", async () => {
    let n = 0;
    const job = async () => { n++; };
    expect(await throttle("j", 30_000, job, 1_000_000)).toBe(true);
    expect(await throttle("j", 30_000, job, 1_010_000)).toBe(false);
    expect(await throttle("j", 30_000, job, 1_031_000)).toBe(true);
    expect(n).toBe(2);
  });
});
