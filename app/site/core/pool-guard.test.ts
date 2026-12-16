import { describe, expect, it } from "vitest";
import { evaluatePoolWrite, guardEventSlack, guardMode, guardSlack, mythicCapFor } from "./pool-guard";
import { packLines, payoutLine } from "./money-watch.server";

const base = { packId: "booster-box", band: { lo: 101, hi: 103 }, loopShare: 0.93, mythicCap: 1, slack: 0.5 };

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
    expect(evaluatePoolWrite({ ...base, mythicCap: null, before: { ev: 102, mythics: 1 }, after: { ev: 102, mythics: 3 } })).toEqual([]);
    // Already over the cap (e.g. set before the guard): taking one out is fine.
    expect(evaluatePoolWrite({ ...base, before: { ev: 102, mythics: 3 }, after: { ev: 102, mythics: 2 } })).toEqual([]);
  });
  it("env switches", () => {
    expect(guardMode({})).toBe("on");
    expect(guardMode({ SITE_POOL_GUARD: "alert" })).toBe("alert");
    expect(guardMode({ SITE_POOL_GUARD: "OFF" })).toBe("off");
    expect(guardSlack({})).toBe(0.5);
    expect(guardEventSlack({})).toBe(5);
    expect(mythicCapFor("gold", 0, {})).toBe(1);
    expect(mythicCapFor("gold", 199, {})).toBe(1);
    expect(mythicCapFor("gold", 588, {})).toBe(2);
    expect(mythicCapFor("collector", 448, {})).toBe(2);
    expect(mythicCapFor("grail", 387, {})).toBe(1);
    expect(mythicCapFor("gold", 588, { SITE_MYTHIC_PER_PACKS: "300" })).toBe(1);
    expect(mythicCapFor("gold", 588, { SITE_MYTHIC_CAPS: '{"gold":2}' })).toBe(2);
    expect(mythicCapFor("grail", 900, { SITE_MYTHIC_CAPS: "default=3,gold=2" })).toBe(3);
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
