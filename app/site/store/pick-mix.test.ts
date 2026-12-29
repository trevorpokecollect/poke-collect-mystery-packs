import { describe, expect, it } from "vitest";
import { exactEvPct } from "../core/restock.server";
import { MADNESS_ID } from "../core/madness";
import { LIST_RULES } from "./pick-list";
import { mixEvPct, mixOdds, pickMix, shareOver, type MixCard } from "./pick-mix";

const rule = LIST_RULES[MADNESS_ID] as Parameters<typeof pickMix>[0]["rule"];
let seed = 7;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
let n = 0;
const make = (count: number, products: number, lo: number, hi: number, kind: MixCard["kind"], jp = false): MixCard[] =>
  Array.from({ length: count }, (_, i) => { const p = i % products; return { id: `c${String(++n).padStart(5, "0")}`, key: `${kind}-${jp}-${lo}-${p}`, v: Math.round(lo + ((hi - lo) * p) / products), jp, kind }; });
/** About what the site had on the afternoon of Dec 27 2026, with three quarters of that day's Slab Invasion slabs left. */
const stock = () => [
  ...make(1150, 8, 312, 390, "sealed", true), ...make(150, 1, 550, 551, "sealed", true), ...make(920, 5, 500, 769, "sealed"), ...make(160, 4, 770, 999, "sealed"), ...make(300, 11, 1000, 1499, "sealed"), ...make(60, 14, 1500, 4900, "sealed"),
  ...make(400, 240, 20, 299, "card").map((c) => ({ ...c, home: "cobalt" })), ...make(60, 50, 20, 299, "card", true).map((c) => ({ ...c, home: "ember" })),
  ...make(200, 124, 300, 499, "card"), ...make(300, 180, 500, 769, "card"), ...make(390, 220, 770, 1499, "card"), ...make(200, 108, 1500, 2309, "card"), ...make(330, 230, 2310, 30_000, "card"),
  ...make(50, 36, 300, 499, "card", true), ...make(137, 62, 500, 769, "card", true), ...make(270, 107, 770, 1499, "card", true), ...make(177, 60, 1500, 2309, "card", true),
  ...make(35, 35, 1500, 4999, "slab"), ...make(49, 49, 1500, 4999, "slab", true), ...make(24, 24, 5000, 9999, "slab"), ...make(12, 12, 5000, 9999, "slab", true), ...make(9, 9, 10_000, 19_000, "slab"), ...make(10, 10, 21_000, 40_500, "slab"), ...make(1, 1, 60_000, 60_001, "slab"),
];
const pick = (cards: MixCard[], current: string[] = [], dial?: number | null) => pickMix({ rule, priceBits: 3500, cards, current, dial, rand });
const rows = (cards: MixCard[], ids: string[]) => { const m = new Map(cards.map((c) => [c.id, c])); return ids.map((id) => m.get(id)!); };
const exact = (list: MixCard[]) => exactEvPct({ cardsPerPack: 5, priceBits: 3500, maxJapanese: 3, minBoxBits: 1225 }, list.map((c) => ({ id: c.id, printingKey: c.key, language: c.jp ? "Japanese" : "English" })), list.map((c) => c.v))!;

describe("Monday Madness box picker", () => {
  it("lists all three kinds, nothing under $1, at the exact value it aims for", () => {
    const cards = stock(), r = pick(cards), list = rows(cards, r.ids);
    expect(Math.abs(r.evPct! - 102)).toBeLessThan(1.1);
    expect(exact(list)).toBeCloseTo(r.evPct!, 1); // the same number the draw's own odds give
    expect(Math.min(...list.map((c) => c.v))).toBeGreaterThanOrEqual(100);
    expect(Math.max(...list.filter((c) => c.kind !== "slab").map((c) => c.v))).toBeLessThanOrEqual(15_000);
    expect(Math.max(...list.map((c) => c.v))).toBeLessThanOrEqual(15_000);
    expect(r.kinds.card).toBeGreaterThan(400);
    expect(r.kinds.sealed).toBeGreaterThan(100);
    expect(r.kinds.slab).toBeGreaterThan(35);
    expect(new Set(list.map((c) => c.key)).size).toBeGreaterThan(400);
    expect(new Set(r.ids).size).toBe(r.ids.length);
    // What the wins leave goes to Mythics: one over $100, and several in all (Trevor, Dec 28 2026: "more mythics at lower price points").
    expect(list.filter((c) => c.v >= 10_000).length).toBeGreaterThanOrEqual(1);
    expect(list.filter((c) => c.v >= 7000).length).toBeGreaterThanOrEqual(4);
    // Nearly every box is over the minimum the first time it's picked.
    expect(mixOdds(list, 3500, 5, 3, 1225)!.pass).toBeGreaterThan(0.95);
  });

  // Trevor, Dec 27 2026: "I do want more slabs in the box overall, and more booster packs", "break even or better to be 1/4
  // or 1/5 at the most". Dec 28 2026: "there are a lot of slabs but not a lot of higher end singles".
  it("a slab in about 1 box in 5, a single worth 1,750 or more in 1 in 7, two booster packs in the average box, 1 box in 4 or better worth the price, counted right", () => {
    const cards = stock(), r = pick(cards), list = rows(cards, r.ids);
    expect(r.evenPct!).toBeGreaterThan(0.27);
    expect(r.evenPct!).toBeLessThan(0.38);
    let slabs = 0, packs = 0, singles = 0;
    // The same share by drawing boxes from the list.
    let over = 0, boxes = 0;
    while (boxes < 20_000) {
      const box: MixCard[] = [];
      while (box.length < 5) { const c = list[Math.floor(rand() * list.length)]; if (!box.includes(c)) box.push(c); }
      const total = box.reduce((t, c) => t + c.v, 0);
      if (new Set(box.map((c) => c.key)).size < 5 || box.filter((c) => c.jp).length > 3 || total < 1225) continue;
      boxes++;
      if (total >= 3500) over++;
      if (box.some((c) => c.kind === "slab")) slabs++;
      if (box.some((c) => c.kind === "card" && c.v >= 1750)) singles++;
      packs += box.filter((c) => c.kind === "sealed").length;
    }
    expect(slabs / boxes).toBeGreaterThan(0.16);
    expect(slabs / boxes).toBeLessThan(0.28);
    expect(singles / boxes).toBeGreaterThan(0.1);
    expect(singles / boxes).toBeLessThan(0.2);
    // Singles of every size up to 7,000, never the same copy twice (the hits may take one from 5,000 up too).
    const big = list.filter((c) => c.kind === "card" && c.v >= 1750);
    expect(new Set(big.map((c) => c.key)).size).toBe(big.length);
    expect(big.some((c) => c.v >= 3500)).toBe(true);
    expect(new Set(r.ids).size).toBe(r.ids.length);
    expect(packs / boxes).toBeGreaterThan(1.8);
    expect(Math.abs(over / boxes - r.evenPct!)).toBeLessThan(0.02);
    expect(shareOver(list, 5, 3, 1225, 1225)).toBeCloseTo(1, 9);
  });

  it("borrows at most its share of a pack's cheap singles", () => {
    const cards = stock(), list = rows(cards, pick(cards).ids), cheap = (c: MixCard) => c.kind === "card" && c.v < 300;
    const there = cards.filter((c) => cheap(c) && c.v >= 100).length;
    expect(list.filter(cheap).length).toBeGreaterThan(there * 0.1);
    expect(list.filter(cheap).length).toBeLessThanOrEqual(there * rule.mix.spare.share);
  });

  it("borrows at most the same share of all singles from a small pack that shares its pool", () => {
    const small = [...make(200, 180, 100, 299, "card"), ...make(60, 60, 300, 2300, "card")].map((c) => ({ ...c, home: "pixel", small: true }));
    const cards = [...stock(), ...small], r = pick(cards), lent = rows(cards, r.ids).filter((c) => c.home === "pixel");
    expect(lent.length).toBeGreaterThan(small.length * 0.1);
    expect(lent.length).toBeLessThanOrEqual(small.length * rule.mix.spare.share);
    expect(lent.some((c) => c.v < 300)).toBe(true);
    expect(Math.abs(r.evPct! - 102)).toBeLessThan(0.5);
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
    expect(Math.abs(next.evPct! - 102)).toBeLessThan(1.6);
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
    for (const e of evs) { expect(e).toBeGreaterThan(100); expect(e).toBeLessThan(104); }
  });

  it("slabs that come in after the first list take the top places; hits already on it stay after that", () => {
    const cards = stock(), first = pick(cards.filter((c) => c.kind !== "slab")), next = pick(cards, first.ids, first.dial);
    const top = (r: typeof next) => rows(cards, r.ids).filter((c) => c.v >= 10_000);
    expect(top(next).length).toBeGreaterThan(0);
    expect(top(next).every((c) => c.kind === "slab")).toBe(true);
    expect(top(pick(cards, next.ids, next.dial)).map((c) => c.id)).toEqual(top(next).map((c) => c.id));
  });

  it("lands on the aim on thin stock with no big hits, where one whole round of fillers would step over it", () => {
    for (let i = 0; i < 12; i++) {
      const cards = [
        ...make(500, 8, 312, 390, "sealed", true), ...make(300, 5, 695, 1200, "sealed"), ...make(180, 150, 300, 499, "card"), ...make(200, 190, 500, 1249, "card"),
        ...make(40, 40, 1300, 7900, "card"), ...make(100, 90, 40, 290, "card"), ...make(60, 60, 105, 106, "card"),
      ];
      const r = pick(cards, cards.slice(-60 + i * 5).map((c) => c.id));
      expect(Math.abs(r.evPct! - 102)).toBeLessThan(0.5);
    }
  });

  // Trevor, Dec 28 2026: "other sealed products etc", "we can set it up for next week".
  it("takes tins, blisters, bundles and Elite Trainer Boxes: about 1 box in 7 has one, the value stays, slabs and singles keep their part", () => {
    const product = (count: number, products: number, lo: number, hi: number) => make(count, products, lo, hi, "sealed").map((c) => ({ ...c, key: `product-${c.key}`, product: true }));
    const cards = [...stock(), ...product(40, 8, 800, 1500), ...product(60, 12, 1600, 6500), ...product(12, 4, 7200, 12_000)], r = pick(cards), list = rows(cards, r.ids), products = list.filter((c) => c.product);
    expect(Math.abs(r.evPct! - 102)).toBeLessThan(1.1);
    expect(r.evenPct!).toBeGreaterThan(0.27); expect(r.evenPct!).toBeLessThan(0.38);
    expect(products.filter((c) => c.v < 1500).length).toBe(rule.mix.products!.small.count);
    const wins = products.filter((c) => c.v >= 1500 && c.v < 7000);
    expect(wins.length).toBeGreaterThan(6); expect(wins.length).toBeLessThanOrEqual(rule.mix.wins.sealed!.count);
    expect(new Set(wins.map((c) => c.key)).size).toBeGreaterThan(6); // one of each before a second one
    expect(list.filter((c) => c.kind === "slab").length).toBeGreaterThan(25);
    expect(list.filter((c) => c.kind === "card" && c.v >= 1750).length).toBeGreaterThan(15);
    // The big hits: one or two of them are products although there are slabs enough for every place, and the slabs keep most.
    const hits = list.filter((c) => c.v >= 7000), bigSealed = hits.filter((c) => c.product).length;
    expect(bigSealed).toBeGreaterThanOrEqual(1); expect(bigSealed).toBeLessThanOrEqual(2);
    expect(hits.filter((c) => c.kind === "slab").length).toBeGreaterThan(bigSealed);
    // One product with many copies: a few of it, never all of them.
    const one = [...stock(), ...product(50, 1, 4595, 4596)], few = rows(one, pick(one).ids).filter((c) => c.product);
    expect(few.length).toBeGreaterThan(1); expect(few.length).toBeLessThanOrEqual(rule.mix.wins.sealed!.each);
  });

  it("without slabs it still works", () => {
    const r = pick(stock().filter((c) => c.kind !== "slab"));
    expect(r.kinds.slab).toBe(0);
    expect(Math.abs(r.evPct! - 102)).toBeLessThan(1.5);
    expect(r.evenPct!).toBeGreaterThan(0.27);
  });

  it("has no value when a box can't be filled", () => {
    expect(mixEvPct(make(50, 4, 300, 400, "card"), 3500, 5, 3)).toBeNull();
    expect(mixEvPct(make(50, 10, 300, 400, "card", true), 3500, 5, 3)).toBeNull(); // Japanese only: over the limit of 3
  });
});
