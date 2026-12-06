import { describe, expect, it } from "vitest";
import { combineNeeds, packNeeds, type GuidePack } from "./listing-guide.server";

const pack = (o: Partial<GuidePack> = {}): GuidePack => ({
  id: "mystery",
  title: "Mystery",
  kind: "pack",
  priceBits: 1000,
  cardsPerPack: 1,
  targetEvPct: 98,
  evBandPct: 5,
  minTopPer100: null,
  tierMix: null,
  topTierMin: null,
  languages: null,
  eras: null,
  minValueBits: null,
  maxValueBits: null,
  typeCaps: null,
  ...o,
});
const en = { language: "English", era: "Modern", setName: "Surging Sparks" };
const jp = { language: "Japanese", era: "Modern", setName: "Terastal Festival" };

describe("packNeeds", () => {
  it("empty pool: first card must land in the band", () => {
    const n = packNeeds(pack(), [], []);
    expect(n.status).toBe("empty");
    expect(n.avgTargetBits).toBe(980);
    expect(n.fitNow).toEqual({ minBits: 930, maxBits: 988 });
  });

  it("Build Mode empty pool: anything up to the ~98.9% loop ceiling", () => {
    expect(packNeeds(pack({ minValueBits: 100 }), [], [], { build: true }).fitNow).toEqual({ minBits: 100, maxBits: 988 });
  });

  it("EV too low: asks for higher-value cards with a count", () => {
    // 10 cards averaging 500 → EV 50%; aim 980 a card (98%).
    const n = packNeeds(pack(), Array(10).fill(en), Array(10).fill(500));
    expect(n.status).toBe("low");
    expect(n.evPct).toBe(50);
    // Around 1,960 each: (980*10 − 5000) / (1960 − 980) ≈ 4.9 → 5.
    expect(n.suggest).toEqual({ count: 5, aroundBits: 1960 });
    expect(n.fitNow!.minBits).toBeGreaterThan(500);
    expect(n.lines.join(" ")).toMatch(/higher-value cards/);
  });

  it("EV too high respects the pack's minimum value", () => {
    const n = packNeeds(pack({ minValueBits: 300 }), Array(4).fill(en), Array(4).fill(3000));
    expect(n.status).toBe("high");
    expect(n.suggest!.aroundBits).toBe(490);
    expect(n.fitNow!.minBits).toBe(300);
    expect(n.fitNow!.maxBits).toBeLessThan(3000);
  });

  it("max value below what's needed: nothing fits", () => {
    const n = packNeeds(pack({ maxValueBits: 400 }), [], []);
    expect(n.fitNow).toBeNull();
    expect(n.lines.join(" ")).toMatch(/more than this pack's max value allows/);
  });

  it("lists language/era rules, no-target packs and full caps", () => {
    expect(packNeeds(pack({ languages: ["Japanese"] }), [], []).languages).toEqual(["Japanese"]);
    expect(packNeeds(pack({ targetEvPct: null }), [], []).status).toBe("no-target");
    const cards = [...Array(40).fill(jp), ...Array(10).fill(en)];
    const n = packNeeds(pack({ typeCaps: { Japanese: 70 } }), cards, Array(50).fill(980));
    expect(n.capsFull).toEqual(["Japanese"]);
    expect(n.status).toBe("ok");
  });

  it("flags a missing top-tier card", () => {
    const n = packNeeds(pack({ topTierMin: 5000 }), Array(5).fill(en), Array(5).fill(1000));
    expect(n.topShort).toBe(true);
    expect(n.lines.join(" ")).toMatch(/top-tier minimum \(5,000/);
  });
});

describe("combineNeeds", () => {
  it("per type ranges and leftover Drafts by reason", () => {
    const packs = [pack(), pack({ id: "jp", title: "Japanese", languages: ["Japanese"], minValueBits: 500, priceBits: 1000 })];
    const needs = packs.map((p) => packNeeds(p, [], []));
    const out = combineNeeds(packs, needs, [
      { card: jp, value: 1100 },
      { card: { ...en, era: "Vintage", setName: "Base Set" }, value: 2000 },
    ]);
    const jpm = out.types.find((t) => t.type === "Japanese Modern")!;
    expect(jpm.packs.map((p) => p.packId)).toEqual(["mystery", "jp"]);
    expect(jpm.range).toEqual({ minBits: 930, maxBits: 988 });
    expect(out.draftsFitRules).toBe(2);
    const strict = [pack({ minValueBits: 100, eras: ["Modern"] })];
    const o2 = combineNeeds(strict, strict.map((p) => packNeeds(p, [], [])), [
      { card: jp, value: 60 },
      { card: jp, value: 80 },
      { card: { ...en, era: "Vintage", setName: "Base Set" }, value: 900 },
    ]);
    expect(o2.leftover).toEqual([
      { type: "Japanese Modern", reason: "Worth less than every pack's minimum", count: 2, minBits: 60, maxBits: 80 },
      { type: "English Vintage", reason: "No pack takes this language or era", count: 1, minBits: 900, maxBits: 900 },
    ]);
    expect(o2.lines.join(" ")).toMatch(/English Vintage: no pack takes these/);
  });
});
