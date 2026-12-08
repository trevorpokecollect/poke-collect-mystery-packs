import { describe, expect, it } from "vitest";
import { EV_CEILING, ceilingFor, evPct, planTierFill, routeCard, routeRefusal, tierCheck, type PoolState } from "./restock.server";
import { floorLadder, floorTier, tierNeed, DEFAULT_MIX } from "../store/tiers";

// Tier-aware filling (Trevor, Dec 3 2026): a rebuild must leave every pack near its 50/25/15/8/2 tier mix.
const mixWith = (mins: number[]) => DEFAULT_MIX.map((m, i) => (i > 0 && i < 4 ? { ...m, min: mins[i - 1] } : { ...m }));
const pack = (id: string, priceBits: number, mins: number[], top: number, extra = {}) =>
  ({
    id, title: id, kind: "pack", priceBits, cardsPerPack: 1, active: true, sortOrder: 0, tierRules: null, createdAt: new Date(), updatedAt: new Date(),
    targetEvPct: 98, evBandPct: 3, minTopPer100: null, languages: null, eras: null, conditions: null, limitedUntil: null, limitedEnds: false,
    minValueBits: null as number | null, maxValueBits: null as number | null, typeCaps: null as unknown, tierMix: mixWith(mins), topTierMin: top, tiersAt: null, ...extra,
  }) as unknown as PoolState["pack"];
const st = (p: PoolState["pack"]): PoolState => ({ pack: p, cards: 0, retail: 0, top: 0, topTier: "Legendary" });
const en = { language: "English", era: null, setName: "Modern Set", condition: "Near Mint" };

describe("tier floors", () => {
  it("builds a rising ladder, or none when a tier has no floor", () => {
    expect(floorLadder(mixWith([200, 300, 500]), 1000)).toEqual([0, 200, 300, 500, 1000]);
    expect(floorLadder(mixWith([300, 300, 200]), 100)).toEqual([0, 300, 301, 302, 303]);
    expect(floorLadder(DEFAULT_MIX, 1000)).toBeNull();
    expect(floorLadder(mixWith([200, 300, 500]), null)).toBeNull();
    expect(floorTier(250, [0, 200, 300, 500, 1000])).toBe(1);
    expect(floorTier(5000, [0, 200, 300, 500, 1000])).toBe(4);
  });
  it("calls a tier full once it is more than one card over its share", () => {
    const mix = mixWith([200, 300, 500]);
    const f = [0, 200, 300, 500, 1000];
    expect(tierNeed(2000, mix, f, [0, 0, 0, 0, 0], 0).full).toBe(false); // first Legendary may seed an empty pool
    expect(tierNeed(2000, mix, f, [0, 0, 0, 0, 1], 1).full).toBe(false);
    expect(tierNeed(2000, mix, f, [0, 0, 0, 0, 2], 2).full).toBe(true);
    expect(tierNeed(2000, mix, f, [49, 25, 15, 8, 2], 99).full).toBe(false); // 2% of 100 = 2, +1 slack
  });
  it("leaves packs without a full set of floors unchecked", () => {
    const p = pack("plain", 1000, [0, 0, 0], 0, { tierMix: null, topTierMin: null });
    expect(tierCheck(5000, st(p))).toBeNull();
  });
});

describe("tier-aware routing", () => {
  it("refuses a card whose tier is already over its share and says why", () => {
    const p = st(pack("b", 240, [200, 300, 500], 1000));
    Object.assign(p, { cards: 10, retail: 2350, tiers: [10, 0, 0, 0, 0] });
    expect(routeCard(150, en, [p], { build: true })).toBeNull();
    expect(routeRefusal(150, en, p, { build: true })).toBe("The Common tier is full");
    expect(routeCard(250, en, [p], { build: true })?.pack.id).toBe("b");
  });

  it("planTierFill: a rebuild from banded stock gives each pack its pyramid near target EV, under the loop ceiling", () => {
    // Stock shaped like Dec 3: lots of $1–3 cards, a middle, and fewer big cards.
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const stock: number[] = [];
    const add = (n: number, lo: number, hi: number) => { for (let i = 0; i < n; i++) stock.push(Math.round(lo + rnd() * (hi - lo))); };
    add(1100, 100, 300); add(500, 300, 700); add(450, 700, 1500); add(300, 1500, 3500); add(150, 3500, 10000); add(40, 10000, 25000);
    const packs = [
      // Booster price per card set so the ~98.9% ceiling (90% buyback, Dec 5 2026) still affords these tier floors.
      st(pack("booster", 256, [200, 300, 500], 1000, { minValueBits: 100, maxValueBits: 3000 })),
      st(pack("wildcard", 500, [350, 500, 1000], 2500, { minValueBits: 100, maxValueBits: 10000 })),
      st(pack("mystery", 1000, [700, 1000, 2000], 3000, { minValueBits: 400, maxValueBits: 10000 })),
      st(pack("gold", 3500, [2500, 3500, 5000], 7000, { minValueBits: 1500, maxValueBits: 25000 })),
    ];
    const cards = stock.map((v, i) => ({ c: { ...en, id: `c${i}` }, v }));
    const plan = planTierFill(packs, cards);
    const ids = [...plan.values()].flat().map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length); // one pool per card
    for (const s of packs) {
      expect(s.cards).toBeGreaterThan(100);
      const shares = s.tiers!.map((n) => (n / s.cards) * 100);
      [50, 25, 15, 8, 2].forEach((want, i) => expect(Math.abs(shares[i] - want)).toBeLessThanOrEqual(3.5));
      const ev = evPct(s.retail, s.cards, s.pack)!;
      expect(ev).toBeLessThanOrEqual(EV_CEILING + 0.01);
      expect(ev).toBeGreaterThan(95);
    }
  });

  it("planTierFill leaves room for hits far above the pack's average (Booster with $25–$100 Legendaries)", () => {
    // Per-card price set so the ~98.9% ceiling affords what 105% EV on 240 did before (Dec 5 2026: 90% buyback).
    const booster = st(pack("booster", 256, [200, 300, 500], 2500, { minValueBits: 100, maxValueBits: 10000, cardsPerPack: 1, targetEvPct: 98 }));
    const stock: number[] = [];
    for (let i = 0; i < 600; i++) stock.push(100 + (i % 20));
    for (let i = 0; i < 200; i++) stock.push(200 + (i % 30));
    for (let i = 0; i < 150; i++) stock.push(300 + (i % 40));
    for (let i = 0; i < 100; i++) stock.push(500 + (i % 100));
    for (let i = 0; i < 40; i++) stock.push(2500 + i * 150);
    planTierFill([booster], stock.map((v, i) => ({ c: { ...en, id: `b${i}` }, v })));
    expect(booster.cards).toBeGreaterThan(200);
    const top = booster.tiers![4];
    expect(top).toBeGreaterThanOrEqual(Math.floor(booster.cards * 0.02 * 0.6));
    expect(top).toBeGreaterThan(0);
    const ev = evPct(booster.retail, booster.cards, booster.pack)!;
    expect(ev).toBeLessThanOrEqual(ceilingFor(booster.pack) + 0.1);
    expect(ev).toBeGreaterThan(93);
  });
});

// Low packs first (Trevor, Dec 8 2026): one customer ripped 19 Boosters and sold the cards back; Booster's Common tier
// counted as full, so the sold-back commons went to Bit and Booster dropped to ~27 packs.
describe("low packs first", () => {
  const mix5 = [200, 300, 500];
  it("lets a low pack's Common tier run about 6% of the pool over its share", () => {
    const mix = mixWith(mix5);
    const f = [0, 200, 300, 500, 1000];
    // 140 cards, Common share 50% = 70.5 of 141; holding 78 is 7.5 over.
    expect(tierNeed(150, mix, f, [78, 35, 15, 9, 3], 140).full).toBe(true);
    expect(tierNeed(150, mix, f, [78, 35, 15, 9, 3], 140, true).full).toBe(false);
    expect(tierNeed(150, mix, f, [80, 35, 15, 9, 3], 140, true).full).toBe(true); // 9.5 over > 8.5 slack
    expect(tierNeed(250, mix, f, [70, 40, 15, 9, 3], 140, true).full).toBe(true); // only Common gets the extra room
  });

  it("routeCard sends a card that fits two packs to the one with fewer packs left", () => {
    const booster = st(pack("booster", 1200, mix5, 1000, { cardsPerPack: 5 }));
    const bit = st(pack("bit", 250, mix5, 1000));
    // Same per-card price (240 vs 250) and both right at target, so EV alone barely separates them.
    Object.assign(booster, { cards: 135, retail: 135 * 235, tiers: [68, 34, 20, 10, 3] }); // 27 packs: low
    Object.assign(bit, { cards: 150, retail: 150 * 245, tiers: [75, 38, 22, 12, 3] }); // 150 packs
    expect(routeCard(150, en, [bit, booster])?.pack.id).toBe("booster");
  });

  it("planTierFill still refills a low pack whose Common tier sits over its share", () => {
    const booster = st(pack("booster", 1200, mix5, 1000, { cardsPerPack: 5, minValueBits: 100, maxValueBits: 3000 }));
    // 27 packs, Common 56% against a 50% share: a full tier under the old 1-card slack.
    Object.assign(booster, { cards: 135, retail: 135 * 233, tiers: [76, 30, 17, 9, 3] });
    const commons = Array.from({ length: 6 }, (_, i) => ({ c: { ...en, id: `c${i}` }, v: 150 }));
    const plan = planTierFill([booster], commons);
    expect(plan.get("booster")?.length ?? 0).toBeGreaterThan(0);
  });
});
