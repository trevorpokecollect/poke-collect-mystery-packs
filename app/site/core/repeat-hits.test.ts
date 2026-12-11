import { describe, expect, it } from "vitest";
import { copyCap, hitFloor, HIT_COPY_CAP, MAX_COPIES_PER_POOL, ruleBreak, SOLD_BACK_AWAY } from "./restock.server";

// Repeat hits (Trevor, Dec 10 2026): "all the cards keep getting sold back so that lilligant and others keep showing up as hits".
const wildcard = {
  id: "amethyst",
  languages: null,
  eras: null,
  conditions: null,
  itemKinds: null,
  minValueBits: 100,
  maxValueBits: 7500,
  typeCaps: null,
  tierMix: [{ name: "Common", pct: 47.8 }, { name: "Uncommon", pct: 26.1, min: 325 }, { name: "Rare", pct: 10.1, min: 500 }, { name: "Epic", pct: 11.6, min: 850 }, { name: "Legendary", pct: 4.4 }],
  topTierMin: 1800,
};
const lilligant = { language: "Japanese", era: "Modern", setName: "SV11W: White Flare", condition: "Near Mint", kind: "card" };

describe("repeat hits", () => {
  it("the hit floor is the pack's Epic floor", () => {
    expect(hitFloor(wildcard)).toBe(850);
    expect(hitFloor({ tierMix: null, topTierMin: null })).toBeNull();
  });
  it("a card pack holds at most 2 copies of one Epic-or-better card, 5 of cheaper cards", () => {
    expect(copyCap(wildcard, 1800)).toBe(HIT_COPY_CAP);
    expect(copyCap(wildcard, 850)).toBe(HIT_COPY_CAP);
    expect(copyCap(wildcard, 849)).toBe(MAX_COPIES_PER_POOL);
    expect(copyCap({ ...wildcard, tierMix: null }, 1800)).toBe(MAX_COPIES_PER_POOL);
  });
  it("sealed-only boxes keep their own limits", () => {
    expect(copyCap({ itemKinds: ["sealed"], tierMix: wildcard.tierMix, topTierMin: 1800 }, 6000)).toBe(2);
    expect(copyCap({ itemKinds: ["sealed"], tierMix: wildcard.tierMix, topTierMin: 1800 }, 1000)).toBe(Infinity);
  });
  it("a just-sold-back hit skips the pack it was pulled from, and only that pack", () => {
    expect(ruleBreak(wildcard, { ...lilligant, avoidPackId: "amethyst" }, 1800)).toBe(SOLD_BACK_AWAY);
    expect(ruleBreak({ ...wildcard, id: "gold", minValueBits: 1500, maxValueBits: 56250 }, { ...lilligant, avoidPackId: "amethyst" }, 1800)).toBeNull();
    expect(ruleBreak(wildcard, lilligant, 1800)).toBeNull();
  });
});
