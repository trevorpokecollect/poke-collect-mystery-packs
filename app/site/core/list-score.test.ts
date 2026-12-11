import { describe, expect, it } from "vitest";
import { packScore, type PackNeeds } from "./listing-guide.server";

const needs = (over: Partial<PackNeeds> = {}): PackNeeds => ({
  packId: "p", title: "P", status: "ok", languages: [], eras: [], minValueBits: null, maxValueBits: null, cards: 100,
  evPct: 100, band: { lo: 95, hi: 105, aim: 100 }, avgTargetBits: 300, avgNowBits: 300, fitNow: { minBits: 100, maxBits: 900 },
  suggest: null, tiers: [{ name: "Common", minBits: 0, maxBits: 499, have: 40, want: 50 }, { name: "Rare", minBits: 500, maxBits: null, have: 30, want: 10 }],
  topShort: false, capsFull: [], lines: [], ...over,
});

describe("List Score per pack", () => {
  it("is highest for a card that fits now, fills a short tier, in a nearly empty pack", () => {
    const low = packScore(300, { needs: needs({ cards: 20 }), cardsPerPack: 1, free: 5 });
    expect(low).toBe(100);
  });
  it("drops when the card is outside the fit window, its tier is over, or the pack is well stocked", () => {
    const base = packScore(300, { needs: needs(), cardsPerPack: 1, free: 5 });
    expect(packScore(950, { needs: needs(), cardsPerPack: 1, free: 5 })).toBeLessThan(base); // out of window + over tier
    expect(packScore(300, { needs: needs({ cards: 1000 }), cardsPerPack: 1, free: 5 })).toBeLessThan(base);
    expect(packScore(300, { needs: needs(), cardsPerPack: 1, free: 1 })).toBeLessThan(base);
  });
  it("is 0 with no room, and low for a pack with no Target EV", () => {
    expect(packScore(300, { needs: needs(), cardsPerPack: 1, free: 0 })).toBe(0);
    expect(packScore(300, { needs: needs({ status: "no-target" }), cardsPerPack: 1, free: 5 })).toBeLessThan(60);
  });
});
