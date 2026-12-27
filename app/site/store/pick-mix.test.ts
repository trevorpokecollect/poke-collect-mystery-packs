import { describe, expect, it } from "vitest";
import { exactEvPct } from "../core/restock.server";
import { MADNESS_ID } from "../core/madness";
import { LIST_RULES } from "./pick-list";
import { mixEvPct, mixOdds, pickMix, type MixCard } from "./pick-mix";

const rule = LIST_RULES[MADNESS_ID] as Parameters<typeof pickMix>[0]["rule"];
let seed = 7;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
let n = 0;
const make = (count: number, products: number, lo: number, hi: number, kind: MixCard["kind"], jp = false): MixCard[] =>
  Array.from({ length: count }, (_, i) => { const p = i % products; return { id: `c${String(++n).padStart(5, "0")}`, key: `${kind}-${jp}-${lo}-${p}`, v: Math.round(lo + ((hi - lo) * p) / products), jp, kind }; });
/** About what the site had on Dec 27 2026. */
const stock = () => [
  ...make(1150, 8, 312, 390, "sealed", true), ...make(900, 5, 695, 1200, "sealed"), ...make(60, 30, 1300, 4900, "sealed"),
  ...make(220, 160, 300, 499, "card"), ...make(280, 260, 500, 749, "card"), ...make(290, 270, 750, 1249, "card"), ...make(120, 110, 1250, 2999, "card"), ...make(160, 150, 3000, 30_000, "card"),
  ...make(180, 170, 500, 1249, "card", true), ...make(400, 300, 20, 299, "card").map((c) => ({ ...c, home: "prism" })),
  ...make(26, 26, 1250, 2000, "slab"), ...make(8, 8, 2000, 5000, "slab"), ...make(8, 8, 6000, 19_000, "slab"), ...make(5, 5, 21_000, 40_500, "slab"), ...make(1, 1, 60_000, 60_001, "slab"),
];
const pick = (cards: MixCard[], current: string[] = [], dial?: number | null) => pickMix({ rule, priceBits: 2500, cards, current, dial, rand });
const rows = (cards: MixCard[], ids: string[]) => { const m = new Map(cards.map((c) => [c.id, c])); return ids.map((id) => m.get(id)!); };
const exact = (list: MixCard[]) => exactEvPct({ cardsPerPack: 5, priceBits: 2500, maxJapanese: 3, minBoxBits: 1100 }, list.map((c) => ({ id: c.id, printingKey: c.key, language: c.jp ? "Japanese" : "English" })), list.map((c) => c.v))!;

describe("Madness Box picker", () => {
  it("lists all three kinds, nothing under $1, at the exact value it aims for", () => {
    const cards = stock(), r = pick(cards), list = rows(cards, r.ids);
    expect(r.evPct!).toBeGreaterThan(95.9);
    expect(r.evPct!).toBeLessThan(98.1);
    expect(exact(list)).toBeCloseTo(r.evPct!, 1); // the same number the draw's own odds give
    expect(Math.min(...list.map((c) => c.v))).toBeGreaterThanOrEqual(100);
    expect(Math.max(...list.filter((c) => c.kind !== "slab").map((c) => c.v))).toBeLessThanOrEqual(15_000);
    expect(Math.max(...list.map((c) => c.v))).toBeLessThanOrEqual(41_000);
    expect(r.kinds.card).toBeGreaterThan(150);
    expect(r.kinds.sealed).toBeGreaterThan(400);
    expect(r.kinds.slab).toBeGreaterThan(8);
    expect(new Set(r.ids).size).toBe(r.ids.length);
    // The room goes to big hits: one from the top range, more than one in all over $50.
    expect(list.filter((c) => c.v >= 20_000).length).toBeGreaterThanOrEqual(1);
    expect(list.filter((c) => c.v >= 5000).length).toBeGreaterThanOrEqual(3);
    // Nearly every box is over the minimum the first time it's picked.
    expect(mixOdds(list, 2500, 5, 3, 1100)!.pass).toBeGreaterThan(0.95);
  });

  it("borrows at most its share of a pack's cheap singles", () => {
    const cards = stock(), list = rows(cards, pick(cards).ids), cheap = (c: MixCard) => c.kind === "card" && c.v < 300;
    const there = cards.filter((c) => cheap(c) && c.v >= 100).length;
    expect(list.filter(cheap).length).toBeGreaterThan(there * 0.1);
    expect(list.filter(cheap).length).toBeLessThanOrEqual(there * rule.mix.spare.share);
  });

  it("the minimum counts in the value: the same as every possible box, one by one", () => {
    const list: MixCard[] = [["a", 100], ["a", 120], ["b", 200], ["c", 150], ["d", 700], ["e", 340, true], ["e", 340, true], ["f", 312, true], ["g", 5000]].map(([key, v, jp], i) => ({ id: String(i), key: key as string, v: v as number, jp: !!jp, kind: "card" }));
    const boxes: number[] = [], every: number[] = [];
    const walk = (from: number, set: MixCard[]) => {
      if (set.length === 3) { if (set.filter((c) => c.jp).length > 1) return; const t = set.reduce((a, c) => a + c.v, 0); every.push(t); if (t >= 600) boxes.push(t); return; }
      for (let i = from; i < list.length; i++) if (!set.some((c) => c.key === list[i].key)) walk(i + 1, [...set, list[i]]);
    };
    walk(0, []);
    const o = mixOdds(list, 1000, 3, 1, 600)!;
    expect(o.pass).toBeCloseTo(boxes.length / every.length, 9);
    expect(o.evPct).toBeCloseTo(boxes.reduce((a, x) => a + x, 0) / boxes.length / 10, 6);
    expect(mixOdds(list, 1000, 3, 1, 9000)).toBeNull();
  });

  it("keeps the cards it has while the value holds, and only fills what was pulled", () => {
    const cards = stock(), first = pick(cards);
    const gone = new Set(first.ids.filter((_, i) => i % 40 === 0)), left = cards.filter((c) => !gone.has(c.id));
    const next = pick(left, first.ids.filter((id) => !gone.has(id)), first.dial);
    expect(next.added.length).toBeLessThan(gone.size * 2 + 20);
    expect(next.removed.length).toBeLessThan(20);
    expect(Math.abs(next.evPct! - 97)).toBeLessThan(1.6);
  });

  it("stays in range as the cheap items run out: pricier fillers come in, the hits get smaller", () => {
    let cards = stock(), current: string[] = [], dial: number | null = null;
    const evs: number[] = [];
    for (let round = 0; round < 6; round++) {
      const r = pick(cards, current, dial);
      evs.push(r.evPct!);
      // 40 boxes gone, five random items each
      const gone = new Set([...r.ids].sort(() => rand() - 0.5).slice(0, 200));
      cards = cards.filter((c) => !gone.has(c.id));
      current = r.ids.filter((id) => !gone.has(id));
      dial = r.dial;
    }
    for (const e of evs) { expect(e).toBeGreaterThan(95); expect(e).toBeLessThan(98.9); }
  });

  it("without slabs it still works", () => {
    const r = pick(stock().filter((c) => c.kind !== "slab"));
    expect(r.kinds.slab).toBe(0);
    expect(Math.abs(r.evPct! - 97)).toBeLessThan(1.5);
  });

  it("has no value when a box can't be filled", () => {
    expect(mixEvPct(make(50, 4, 300, 400, "card"), 2500, 5, 3)).toBeNull();
    expect(mixEvPct(make(50, 10, 300, 400, "card", true), 2500, 5, 3)).toBeNull(); // Japanese only: over the limit of 3
  });
});
