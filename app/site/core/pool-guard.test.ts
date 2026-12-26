import { describe, expect, it } from "vitest";
import { evaluatePoolWrite, guardEventSlack, guardMode, guardSlack, mythicCapFor, mythicRuleFor } from "./pool-guard";
import { packLines, payoutLine } from "./money-watch.server";

const base = { packName: "Booster Mystery Box", band: { lo: 101, hi: 103 }, loopShare: 0.93, mythicRule: { perPacks: null, cap: 1, sharePct: null }, slack: 0.5 };

describe("pool safety check (Dec 16 2026)", () => {
  it("refuses the 9:38 AM Legendary Treasures add: 102.5% -> 105.1% over a 103% top", () => {
    const v = evaluatePoolWrite({ ...base, before: { ev: 102.5, mythics: 1 }, after: { ev: 105.1, mythics: 1 } });
    expect(v.map((x) => x.rule)).toEqual(["ev"]);
  });
  it("refuses the overnight strip: Reshuffle taking 103% to 183%, and flags the loop", () => {
    const v = evaluatePoolWrite({ ...base, before: { ev: 103, mythics: 1 }, after: { ev: 183, mythics: 1 } });
    expect(v.map((x) => x.rule).sort()).toEqual(["ev", "loop"]);
  });
  it("allows a change inside the range, and within the slack", () => {
    expect(evaluatePoolWrite({ ...base, before: { ev: 101, mythics: 1 }, after: { ev: 102.9, mythics: 1 } })).toEqual([]);
    expect(evaluatePoolWrite({ ...base, before: { ev: 102, mythics: 1 }, after: { ev: 103.4, mythics: 1 } })).toEqual([]);
  });
  it("always allows a change that brings a high pool down, even if it's still high", () => {
    expect(evaluatePoolWrite({ ...base, before: { ev: 140, mythics: 1 }, after: { ev: 120, mythics: 1 } })).toEqual([]);
  });
  it("refuses a removal that raises EV (cheap cards out)", () => {
    expect(evaluatePoolWrite({ ...base, before: { ev: 102, mythics: 0 }, after: { ev: 104, mythics: 0 } }).map((x) => x.rule)).toEqual(["ev"]);
  });
  it("loop rule applies even without a band (no Target EV)", () => {
    expect(evaluatePoolWrite({ ...base, band: null, before: { ev: 100, mythics: 0 }, after: { ev: 108, mythics: 0 } }).map((x) => x.rule)).toEqual(["loop"]);
    expect(evaluatePoolWrite({ ...base, band: null, before: { ev: 100, mythics: 0 }, after: { ev: 106, mythics: 0 } })).toEqual([]);
  });
  it("refuses a second Mythic, allows the first, ignores packs without a Mythic tier", () => {
    expect(evaluatePoolWrite({ ...base, before: { ev: 102, mythics: 1 }, after: { ev: 102, mythics: 2 } }).map((x) => x.rule)).toEqual(["mythic"]);
    expect(evaluatePoolWrite({ ...base, before: { ev: 102, mythics: 0 }, after: { ev: 102, mythics: 1 } })).toEqual([]);
    expect(evaluatePoolWrite({ ...base, mythicRule: null, before: { ev: 102, mythics: 1 }, after: { ev: 102, mythics: 3 } })).toEqual([]);
    // Value share: Gold rule, 588 packs left -> 2 allowed, but not over 5% of the value.
    const g = { ...base, packName: "Gold Pack", mythicRule: { perPacks: 200, cap: 1, sharePct: 5 } };
    expect(evaluatePoolWrite({ ...g, before: { ev: 102, mythics: 1, mythicPct: 1.7, packsLeft: 588 }, after: { ev: 102, mythics: 2, mythicPct: 4.9, packsLeft: 588 } })).toEqual([]);
    expect(evaluatePoolWrite({ ...g, before: { ev: 102, mythics: 1, mythicPct: 1.7, packsLeft: 588 }, after: { ev: 102, mythics: 2, mythicPct: 5.2, packsLeft: 588 } }).map((x) => x.rule)).toEqual(["mythic"]);
    expect(evaluatePoolWrite({ ...g, before: { ev: 102, mythics: 2, mythicPct: 4, packsLeft: 588 }, after: { ev: 102, mythics: 3, mythicPct: 4.5, packsLeft: 588 } }).map((x) => x.rule)).toEqual(["mythic"]);
    // Bit today: 2 Mythics at 5.9% stay; a non-Mythic restock is fine, a third Mythic is not.
    const bit = { ...base, packName: "Bit Pack", mythicRule: { perPacks: null, cap: 1, sharePct: 3 } };
    expect(evaluatePoolWrite({ ...bit, before: { ev: 96, mythics: 2, mythicPct: 5.9, packsLeft: 429 }, after: { ev: 96, mythics: 2, mythicPct: 5.5, packsLeft: 460 } })).toEqual([]);
    expect(evaluatePoolWrite({ ...bit, before: { ev: 96, mythics: 2, mythicPct: 5.9, packsLeft: 429 }, after: { ev: 96, mythics: 3, mythicPct: 7, packsLeft: 430 } }).map((x) => x.rule)).toEqual(["mythic"]);
    // Already over the cap (e.g. set before the guard): taking one out is fine.
    expect(evaluatePoolWrite({ ...base, before: { ev: 102, mythics: 3 }, after: { ev: 102, mythics: 2 } })).toEqual([]);
  });
  it("env switches", () => {
    expect(guardMode({})).toBe("on");
    expect(guardMode({ SITE_POOL_GUARD: "alert" })).toBe("alert");
    expect(guardMode({ SITE_POOL_GUARD: "OFF" })).toBe("off");
    expect(guardSlack({})).toBe(0.5);
    expect(guardEventSlack({})).toBe(5);
    const gold = mythicRuleFor("gold", {});
    expect(gold).toEqual({ perPacks: 200, cap: 1, sharePct: 5 });
    expect(mythicRuleFor("bit", {})).toEqual({ perPacks: null, cap: 1, sharePct: 3 });
    expect(mythicRuleFor("booster-box", {}).perPacks).toBe(200);
    expect(mythicCapFor(gold, 0)).toBe(1);
    expect(mythicCapFor(gold, 199)).toBe(1);
    expect(mythicCapFor(gold, 588)).toBe(2);
    expect(mythicCapFor(mythicRuleFor("bit", {}), 5000)).toBe(1);
    expect(mythicRuleFor("bit", { SITE_MYTHIC_RULES: '{"bit":{"cap":2,"sharePct":null}}' })).toEqual({ perPacks: null, cap: 2, sharePct: null });
    expect(mythicRuleFor("gold", { SITE_MYTHIC_RULES: '{"default":{"sharePct":4},"gold":{"perPacks":300}}' })).toEqual({ perPacks: 300, cap: 1, sharePct: 4 });
    expect(mythicRuleFor("gold", { SITE_MYTHIC_RULES: "not json" })).toEqual(gold);
  });
});

describe("money watch lines", () => {
  const p = { id: "booster-box", title: "Booster Mystery Box" };
  it("flags over-range, loop, and sale-made loop", () => {
    expect(packLines(p, 102, { hi: 103 }, 1, null)).toEqual([]);
    expect(packLines(p, 104.5, { hi: 103 }, 1, null).map((l) => l.key)).toEqual(["ev:booster-box"]);
    expect(packLines(p, 183, { hi: 103 }, 1, null).map((l) => l.level)).toEqual(["critical"]);
    expect(packLines(p, 103, { hi: 103 }, 1, 5).map((l) => l.key)).toEqual(["sale:booster-box"]);
  });
  it("flags an hour paying out over 150% with 10+ paid openings", () => {
    expect(payoutLine(p, 8, 30000, 172268)).toBeNull();
    expect(payoutLine(p, 10, 37500, 180868)?.level).toBe("critical");
    expect(payoutLine(p, 40, 150000, 160000)).toBeNull();
  });
});

describe("one Mythic up to 1.5x the Mythic floor (Dec 17 2026)", () => {
  const rule = { perPacks: null, cap: 1, sharePct: 3 };
  const base = { packName: "Wildcard Pack", band: { lo: 95, hi: 98.89 }, loopShare: 0.93, slack: 0.5, mythicRule: rule };
  it("allows a single Mythic over 3% when it is within 1.5x the floor, refuses one past that", () => {
    const before = { ev: 97, mythics: 0, mythicPct: 0, packsLeft: 213, mythicFloorPct: 7 };
    expect(evaluatePoolWrite({ ...base, before, after: { ev: 97.5, mythics: 1, mythicPct: 4.8, packsLeft: 213, mythicFloorPct: 7 } })).toEqual([]);
    expect(evaluatePoolWrite({ ...base, before, after: { ev: 97.5, mythics: 1, mythicPct: 7.5, packsLeft: 213, mythicFloorPct: 7 } }).map((v) => v.rule)).toEqual(["mythic"]);
  });
  it("keeps the 3% share for packs allowed more than one Mythic", () => {
    const r2 = { ...base, mythicRule: { perPacks: null, cap: 2, sharePct: 3 } };
    const before = { ev: 97, mythics: 1, mythicPct: 2, packsLeft: 213, mythicFloorPct: 7 };
    expect(evaluatePoolWrite({ ...r2, before, after: { ev: 97.5, mythics: 2, mythicPct: 5, packsLeft: 213, mythicFloorPct: 7 } }).map((v) => v.rule)).toEqual(["mythic"]);
  });
});
