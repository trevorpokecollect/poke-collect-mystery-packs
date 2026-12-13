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

  it("fresh: that caller waits for a new load while everyone else keeps the previous value (Dec 13 2026)", async () => {
    let t = 0, v = 1;
    const opts = { ttlMs: 100, maxStaleMs: 60_000, now: () => t };
    const gate: (() => void)[] = [];
    const load = () => new Promise<number>((r) => { const val = v; gate.push(() => r(val)); });
    const first = memo("k", opts, load); gate.shift()!(); expect(await first).toBe(1);
    v = 2; // the buyer's own write
    const fresh = memo("k", { ...opts, fresh: true }, load);
    t = 500; // another visitor while the fresh read runs: no wait, the previous catalog
    expect(await memo("k", opts, load)).toBe(1);
    gate.shift()!();
    expect(await fresh).toBe(2);
    expect(await memo("k", opts, load)).toBe(2);
  });

  it("an older load that finishes after a newer one never overwrites it", async () => {
    let t = 0;
    const opts = { ttlMs: 100, maxStaleMs: 60_000, now: () => t };
    const gate: Record<number, () => void> = {};
    const mk = (val: number) => () => new Promise<number>((r) => { gate[val] = () => r(val); });
    const a = memo("k", opts, mk(1));
    const b = memo("k", { ...opts, fresh: true }, mk(2));
    gate[2](); expect(await b).toBe(2);
    gate[1](); expect(await a).toBe(1);
    t = 50; expect(await memo("k", opts, mk(9))).toBe(2);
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
