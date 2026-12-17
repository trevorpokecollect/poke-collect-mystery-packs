import { afterEach, describe, expect, it } from "vitest";
import { ceilingFor, evBand, setEvBoostForTest } from "./restock.server";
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
