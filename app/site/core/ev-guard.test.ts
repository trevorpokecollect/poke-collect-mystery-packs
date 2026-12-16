import { describe, expect, it } from "vitest";
import { AUTO_REMOVE_SHARE, evHardStop, exactEvCards, exactEvPct, overHardStop, planRebalance, safestPlan, verifiedRebalance, type RebalanceCard } from "./restock.server";

// EV guard (Dec 16 2026, Box Hunt night): the automatic Reshuffle stripped the Booster Mystery Box from ~40 products to 13
// while its stored draw factor kept reporting ~103%; the real EV went to 1,282% and a few openings took most of the boxes.
const box = (extra = {}) =>
  ({
    id: "booster-box", title: "Booster Mystery Box", kind: "pack", priceBits: 3750, cardsPerPack: 5, maxJapanese: 3, active: true, sortOrder: 0,
    tierRules: null, targetEvPct: 102, evBandPct: 1, minTopPer100: null, languages: null, eras: null, conditions: null, limitedUntil: null,
    limitedEnds: false, minValueBits: null, maxValueBits: null, typeCaps: null, tierMix: null, topTierMin: null, itemKinds: ["sealed"], ...extra,
  }) as unknown as Parameters<typeof planRebalance>[0];

let seq = 0;
const copies = (key: string, n: number, v: number, language = "Japanese"): RebalanceCard[] =>
  Array.from({ length: n }, () => ({ id: `c${String(++seq).padStart(6, "0")}`, v, key, language, era: null, setName: key, kind: "sealed", sealedType: "Booster Pack" }));

/** A box pool shaped like the live one: many deep Japanese printings, fewer English, a few single booster boxes. */
function livePool() {
  seq = 0;
  const pool: RebalanceCard[] = [];
  for (let i = 0; i < 24; i++) pool.push(...copies(`jp${i}`, 40 + (i % 5) * 20, 520 + i * 15));
  for (let i = 0; i < 14; i++) pool.push(...copies(`en${i}`, 4 + (i % 4) * 3, 700 + i * 40, "English"));
  pool.push(...copies("box-pitch", 1, 18495, "English"), ...copies("box-delta", 1, 18395, "English"), ...copies("box-dr", 1, 39195, "English"));
  return pool;
}
const printings = (cards: RebalanceCard[]) => new Set(cards.map((c) => c.key)).size;

describe("exact EV", () => {
  it("equals the plain average for single-card packs and a pool of equal printings", () => {
    const one = { cardsPerPack: 1, priceBits: 1000 };
    expect(exactEvPct(one, [{ id: "a", printingKey: "x" }, { id: "b", printingKey: "y" }], [900, 1100])).toBe(100);
    seq = 0;
    const even = [...copies("a", 10, 1000), ...copies("b", 10, 1000), ...copies("c", 10, 1000), ...copies("d", 10, 1000), ...copies("e", 10, 1000)];
    expect(exactEvCards({ cardsPerPack: 5, priceBits: 5000 }, even)).toBe(100);
  });

  it("goes far above the plain average when a box pool is stripped to a few deep printings plus booster boxes", () => {
    seq = 0;
    const stripped = [...copies("jp0", 400, 520), ...copies("jp1", 300, 540), ...copies("jp2", 200, 560), ...copies("box-a", 1, 18495, "English"), ...copies("box-b", 1, 18395, "English")];
    const naive = (stripped.reduce((a, c) => a + c.v, 0) * 5) / stripped.length / 3750 * 100;
    const exact = exactEvCards(box(), stripped)!;
    expect(naive).toBeLessThan(80);
    // 3 Japanese max per box: the last 2 items must be English = both booster boxes, every opening.
    expect(exact).toBeGreaterThan(1000);
  });
});

describe("hard stop", () => {
  it("is band top + 5 by default, configurable, and off with 'off'", () => {
    expect(evHardStop(box(), {})).toBe(108);
    expect(evHardStop(box(), { SITE_EV_HARD_STOP: "2" })).toBe(105);
    expect(evHardStop(box(), { SITE_EV_HARD_STOP: "off" })).toBeNull();
    expect(evHardStop(box({ targetEvPct: null }), {})).toBeNull();
    expect(evHardStop(box({ kind: "spin" }), {})).not.toBeNull(); // band exists, but overHardStop skips prize pools
  });

  it("pauses a stripped pool, lets a healthy one open, and ignores Grail Escape riders", () => {
    seq = 0;
    const raw = (cards: RebalanceCard[], lock: string | null = null) => cards.map((c) => ({ id: c.id, printingKey: c.key, language: c.language, restockId: lock }));
    const stripped = [...copies("jp0", 400, 520), ...copies("jp1", 300, 540), ...copies("jp2", 200, 560)];
    const boxes = [...copies("box-a", 1, 18495, "English"), ...copies("box-b", 1, 18395, "English")];
    const pool = [...raw(stripped), ...raw(boxes, "grail-escape:spotlight:hunt")];
    const vals = [...stripped, ...boxes].map((c) => c.v);
    expect(overHardStop(box(), pool, vals, {})?.ev).toBeGreaterThan(108);
    expect(overHardStop(box(), pool, vals, { SITE_EV_HARD_STOP: "off" })).toBeNull();
    // The same 2 boxes riding in as a Grail Escape (not counted in EV) don't pause it; with no English the cap leaves no pack.
    const riders = [...raw(stripped), ...raw(boxes, "grail-escape:abc")];
    expect(overHardStop(box(), riders, vals, {})).toBeNull();
    const healthy = livePool();
    const hv = healthy.map((c) => c.v);
    const ev = exactEvCards(box(), healthy)!;
    const priced = box({ priceBits: Math.round((3750 * ev) / 102) }); // reprice so the healthy pool sits at 102
    expect(overHardStop(priced, raw(healthy), hv, {})).toBeNull();
  });
});

describe("safestPlan", () => {
  it("takes the full plan when it lands in band, halves when it doesn't, and changes nothing when no size is safe", () => {
    const band = { lo: 101, hi: 103, aim: 102 };
    const mk = (m: number) => ({ adds: Array.from({ length: m }, (_, i) => ({ id: String(i) })), removes: [] as { id: string }[] });
    expect(safestPlan(band, 110, mk, (p) => 110 - p.adds.length / 10, 80).moves).toBe(80); // 102
    expect(safestPlan(band, 110, mk, (p) => (p.adds.length > 20 ? 500 : 105), 80).moves).toBe(20);
    const none = safestPlan(band, 110, mk, () => 300, 80);
    expect(none.moves).toBe(0);
    expect(none.plan.adds).toHaveLength(0);
  });
});

describe("Reshuffle on a box pool above its band", () => {
  // Price the live-shaped pool so its exact EV is ~111% (where the Dec 16 strip started).
  const pool = livePool();
  const pack = box({ priceBits: Math.round((3750 * exactEvCards(box(), pool)!) / 111) });

  it("the automatic run removes at most 10% of the pool, spreads removals over deep printings, and never strips a printing", () => {
    const r = verifiedRebalance(pack, pool, [], { allowRemove: true, auto: true });
    expect(r.exact).toBe(true);
    expect(r.before).toBeGreaterThan(110);
    expect(r.removes.length).toBeLessThanOrEqual(Math.floor(pool.length * AUTO_REMOVE_SHARE));
    const gone = new Set(r.removes.map((c) => c.id));
    const after = pool.filter((c) => !gone.has(c.id));
    expect(printings(after)).toBe(printings(pool));
    // Exact EV after = what it reports, and it only ever moves toward the target, never above where it started.
    expect(r.after).toBe(exactEvCards(pack, after));
    expect(r.after!).toBeLessThanOrEqual(r.before!);
  });

  it("with Drafts waiting, it adds new and few-copy printings and lands closer to the target", () => {
    seq = 900_000;
    const drafts = [...copies("en-new1", 20, 600, "English"), ...copies("en-new2", 20, 650, "English"), ...copies("jp-new", 30, 500)];
    const r = verifiedRebalance(pack, pool, drafts, { allowRemove: false });
    expect(r.adds.length).toBeGreaterThan(0);
    expect(Math.abs(r.after! - 102)).toBeLessThan(Math.abs(r.before! - 102));
  });

  it("the hourly add-only fix sees a stripped pool's real EV (the stored factor said 103%) and refills it", () => {
    seq = 0;
    const stripped = [...copies("jp0", 400, 520), ...copies("jp1", 300, 540), ...copies("jp2", 200, 560), ...copies("en0", 10, 700, "English"), ...copies("box-a", 1, 18495, "English"), ...copies("box-b", 1, 18395, "English")];
    const drafts = [...copies("en1", 60, 650, "English"), ...copies("en2", 60, 640, "English"), ...copies("en3", 60, 660, "English"), ...copies("jp3", 80, 520)];
    const before = exactEvCards(box(), stripped)!;
    expect(before).toBeGreaterThan(150);
    const r = verifiedRebalance(box(), stripped, drafts, { allowRemove: false });
    expect(r.adds.length).toBeGreaterThan(0);
    expect(r.after!).toBeLessThan(before);
  });
});
