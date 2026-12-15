import { describe, expect, it } from "vitest";
import { chaseAppeal, isLegendHalf } from "./chase-appeal";
import { fillsChase, noteChase, pickMythicRefill, type PoolState } from "./restock.server";
import { DEFAULT_MIX } from "../store/tiers";

// Chase appeal (Trevor, Dec 14 2026): LEGEND halves are never a top chase Mythic; desirable cards headline packs.
describe("chase appeal", () => {
  it("grades LEGEND halves, BREAK and Energy cards Low", () => {
    for (const name of ["Raikou & Suicune Legend (Top)", "Entei & Raikou Legend (bottom)", "Darkrai & Cresselia Legend (Top) 99/102", "Greninja BREAK", "Double Colorless Energy"])
      expect(chaseAppeal({ name, kind: "card" })).toBe(0);
    expect(isLegendHalf("Legendary Collection Charizard")).toBe(false);
  });
  it("grades fan favorites and classic chase printings Hot, the rest Normal", () => {
    expect(chaseAppeal({ name: "Umbreon GX SV69/SV94" })).toBe(2);
    expect(chaseAppeal({ name: "Mega Rayquaza ex - 138/103" })).toBe(2);
    expect(chaseAppeal({ name: "Mewtwo ex - 151/128" })).toBe(2);
    expect(chaseAppeal({ name: "Shining Celebi" })).toBe(2);
    expect(chaseAppeal({ name: "Magneton", finish: "1st Edition Holofoil" })).toBe(2);
    expect(chaseAppeal({ name: "Seismitoad - 109/086" })).toBe(1);
    expect(chaseAppeal({ name: "Swablu - 202/172" })).toBe(1);
    // Mew matches only the whole word, not Mewtwo's start (Mewtwo is its own favorite) or "Mewstery".
    expect(chaseAppeal({ name: "Mewstery Card" })).toBe(1);
  });
  it("leaves slabs and sealed product at Normal", () => {
    expect(chaseAppeal({ name: "Raikou & Suicune Legend (Top)", kind: "slab" })).toBe(1);
    expect(chaseAppeal({ name: "Team Rocket Booster Pack", kind: "sealed" })).toBe(1);
  });
  it("takes extra favorites and Low words from env", () => {
    const env = { SITE_CHASE_FAVORITES: "Seismitoad", SITE_CHASE_LOW: "Prime" } as NodeJS.ProcessEnv;
    expect(chaseAppeal({ name: "Seismitoad - 109/086" }, env)).toBe(2);
    expect(chaseAppeal({ name: "Houndoom (Prime)" }, env)).toBe(0);
  });
});

const pack = (extra = {}) =>
  ({
    id: "collector", title: "Collector", kind: "pack", priceBits: 1500, cardsPerPack: 1, active: true, sortOrder: 0, tierRules: null, createdAt: new Date(), updatedAt: new Date(),
    targetEvPct: 98, evBandPct: 3, minTopPer100: null, languages: null, eras: null, conditions: null, limitedUntil: null, limitedEnds: false,
    minValueBits: null, maxValueBits: null, typeCaps: null, tierMix: DEFAULT_MIX, topTierMin: 4000, tiersAt: null, ...extra,
  }) as unknown as PoolState["pack"];
const copy = (id: string, name: string) =>
  ({ id, name, printingKey: id, condition: "Near Mint", language: "English", era: "Modern", setName: "Modern Set", finish: "Holofoil", kind: "card" }) as never;

describe("Mythic refill and Top Chases use chase appeal", () => {
  it("never picks a LEGEND half and prefers a favorite over a cheaper plain card", () => {
    const st = { pack: pack(), cards: 400, retail: 400 * 1400, mix: undefined };
    const pick = pickMythicRefill(st, [
      { c: copy("legend", "Raikou & Suicune Legend (Top)"), v: 15500 },
      { c: copy("toad", "Seismitoad - 109/086"), v: 16000 },
      { c: copy("umb", "Umbreon GX SV69/SV94"), v: 22950 },
    ]);
    expect(pick?.c.id).toBe("umb");
    const none = pickMythicRefill(st, [{ c: copy("legend", "Raikou & Suicune Legend (Top)"), v: 15500 }]);
    expect(none).toBeNull();
  });
  it("doesn't count a LEGEND half as one of the pack's chases", () => {
    const p = pack();
    const st: PoolState = { pack: p, cards: 0, retail: 0, top: 0, topTier: "Legendary" };
    noteChase(st, copy("legend", "Raikou & Suicune Legend (Top)"), 17900);
    expect(st.chases?.size ?? 0).toBe(0);
    expect(fillsChase(st, copy("legend2", "Entei & Raikou Legend (bottom)"), 15000)).toBe(false);
    expect(fillsChase(st, copy("umb", "Umbreon GX SV69/SV94"), 15000)).toBe(true);
  });
});
