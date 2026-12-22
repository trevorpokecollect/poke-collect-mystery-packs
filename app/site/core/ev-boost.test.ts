import { afterEach, describe, expect, it } from "vitest";
import { ceilingFor, chaseLift, evBand, setEvBoostForTest } from "./restock.server";
import { planRebalance } from "./restock.server";

// EV Boost event (Trevor, Dec 17 2026): +N points on listed packs' Target, band and loop ceiling while it runs.
describe("EV Boost", () => {
  afterEach(() => setEvBoostForTest(0, []));
  const gold = { id: "gold", targetEvPct: 105, evBandPct: 3 };
  const box = { id: "booster-box", targetEvPct: 102, evBandPct: 1, itemKinds: ["sealed"] };

  it("raises a listed pack's band and ceiling by the boost points", () => {
    const before = evBand(gold)!;
    expect(before.hi).toBeCloseTo(98.89, 2);
    expect(before.aim).toBe(98);
    setEvBoostForTest(2, ["gold", "cobalt"]);
    const after = evBand(gold)!;
    expect(after.aim).toBe(100);
    expect(after.hi).toBeCloseTo(100.89, 2);
    expect(after.lo).toBe(97);
    expect(ceilingFor(gold)).toBeCloseTo(100.89, 2);
  });

  it("leaves packs not listed (Booster Mystery Box) and packs without an id alone", () => {
    const before = evBand(box);
    setEvBoostForTest(2, ["gold"]);
    expect(evBand(box)).toEqual(before);
    expect(evBand({ targetEvPct: 105, evBandPct: 3 })!.aim).toBe(98);
  });

  it("Reshuffle plan moves a boosted pool up toward the new aim and back down once it ends", () => {
    const pack = { id: "cobalt", targetEvPct: 105, evBandPct: 3, cardsPerPack: 1, priceBits: 1000, minTopPer100: null, tierRules: null } as never;
    // 100 cards at 980 = 98% EV.
    const pool = Array.from({ length: 100 }, (_, i) => ({ id: `p${i}`, v: 980, key: `k${i}`, language: "English", era: "Modern", setName: "S" }));
    const drafts = Array.from({ length: 10 }, (_, i) => ({ id: `d${i}`, v: 1200 + i * 100, key: `d${i}`, language: "English", era: "Modern", setName: "S" }));
    setEvBoostForTest(2, ["cobalt"]);
    const up = planRebalance(pack, pool as never, drafts as never, { allowRemove: true });
    expect(up.after as number).toBeGreaterThan(98.9);
    expect(up.adds.length).toBeGreaterThan(0);
    // Boost over: the same pool now sits above the normal band and the plan brings it back down.
    const boosted = [...pool, ...up.adds];
    setEvBoostForTest(0, []);
    const down = planRebalance(pack, boosted as never, [] as never, { allowRemove: true });
    expect(down.before as number).toBeGreaterThan(98.89);
    expect(down.after as number).toBeLessThanOrEqual(98.89);
  });
});

// Limited Chase (Trevor, Dec 22 2026: keep the boost for the full 2 hours).
describe("Limited Chase EV room", () => {
  afterEach(() => setEvBoostForTest(0, []));
  const gold = { id: "gold", targetEvPct: 98, evBandPct: 3, cardsPerPack: 1, priceBits: 1000, minTopPer100: null, tierRules: null } as never as Parameters<typeof planRebalance>[0];

  it("counts what the chase adds, never below 0 or over 3 points", () => {
    expect(chaseLift(100.3, 98.6)).toBe(1.7);
    expect(chaseLift(107, 98)).toBe(3);
    expect(chaseLift(97, 98)).toBe(0);
    expect(chaseLift(null, 98)).toBe(0);
  });

  it("raises only the chase's pack, and stacks on EV Boost", () => {
    setEvBoostForTest(0, [], new Map([["gold", 1.7]]));
    expect(evBand(gold)!.aim).toBeCloseTo(99.7, 2);
    expect(evBand(gold)!.hi).toBeCloseTo(100.59, 2);
    expect(ceilingFor(gold)).toBeCloseTo(100.59, 2);
    expect(evBand({ ...gold, id: "grail" } as typeof gold)!.hi).toBeCloseTo(98.89, 2);
    setEvBoostForTest(2, ["gold"], new Map([["gold", 1.7]]));
    expect(evBand(gold)!.aim).toBeCloseTo(101.7, 2);
  });

  it("Reshuffle leaves the pool alone while the chase is in, and would have cut it without the room", () => {
    const card = (id: string, v: number) => ({ id, v, key: id, language: "English", era: "Modern", setName: "S" });
    const pool = [...Array.from({ length: 200 }, (_, i) => card(`p${i}`, i % 10 ? 900 : 1700)), card("chase", 4400)];
    const plan = () => planRebalance(gold, pool as never, [] as never, { allowRemove: true, keep: new Set(["chase"]) });
    expect(plan().removes.length).toBeGreaterThan(0);
    setEvBoostForTest(0, [], new Map([["gold", 1.7]]));
    expect(plan().removes).toHaveLength(0);
  });
});
