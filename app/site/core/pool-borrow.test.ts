import { describe, expect, it } from "vitest";
import type { SiteCopy } from "@prisma/client";
import { borrowNeeds, offSaleNoBorrow, planPoolBorrow, type PoolState } from "./restock.server";
import { DEFAULT_MIX, floorLadder, floorTier } from "../store/tiers";

// Pools borrow from pools (Trevor, Dec 17 2026: "any pool can pull from other pools to fill gaps any time necessary").
const mixWith = (mins: number[]) => DEFAULT_MIX.map((m, i) => (i > 0 && i < 4 ? { ...m, min: mins[i - 1] } : { ...m }));
const pack = (id: string, priceBits: number, mins: number[], top: number, extra = {}) =>
  ({
    id, title: id, kind: "pack", priceBits, cardsPerPack: 1, active: true, sortOrder: 0, tierRules: null, autoDrafts: true,
    targetEvPct: 98, evBandPct: 3, languages: null, eras: null, conditions: null, limitedUntil: null, limitedEnds: false, maxJapanese: null,
    minValueBits: null as number | null, maxValueBits: null as number | null, typeCaps: null as unknown, tierMix: mixWith(mins), topTierMin: top, ...extra,
  }) as unknown as PoolState["pack"];
let n = 0;
const card = (v: number, from: string, extra: Partial<SiteCopy> = {}) => ({
  c: { id: `c${++n}`, printingKey: `p${n}`, condition: "Near Mint", language: "English", era: null, setName: "Modern Set", name: `Card ${n}`, kind: "card", ...extra } as unknown as SiteCopy,
  v,
  from,
});
/** Pool state from a list of card values (tiers counted by the pack's floors). */
function state(p: PoolState["pack"], cards: { c: SiteCopy; v: number }[]): PoolState {
  const floors = floorLadder(p.tierMix as never, p.topTierMin)!;
  const tiers = floors.map(() => 0);
  const mix = { English: 0, Japanese: 0, Modern: 0, Vintage: 0 } as Record<string, number>;
  for (const x of cards) {
    tiers[floorTier(x.v, floors)]++;
    mix[x.c.language === "Japanese" ? "Japanese" : "English"]++;
    mix.Modern++;
  }
  return { pack: p, cards: cards.length, retail: cards.reduce((a, x) => a + x.v, 0), top: tiers[tiers.length - 1], topTier: "Legendary", tiers, mix };
}
const copies = (cs: { c: SiteCopy; from: string }[]) => {
  const m = new Map<string, Map<string, number>>();
  for (const x of cs) {
    const k = m.get(x.from) ?? new Map<string, number>();
    k.set(x.c.printingKey, (k.get(x.c.printingKey) ?? 0) + 1);
    m.set(x.from, k);
  }
  return m;
};

describe("pool borrowing", () => {
  it("a pack short in a tier borrows that tier's cards from a pool over share in it, both EVs stay in band", () => {
    // Mystery-like (1,000): 100 cards, Epic (8%) has 2 -> short 6. Gold-like lender holds lots of 1,700-3,000 cards.
    const mysteryCards = [...Array(55)].map(() => card(400, "m")).concat([...Array(25)].map(() => card(800, "m")), [...Array(16)].map(() => card(1300, "m")), [...Array(2)].map(() => card(2200, "m")), [...Array(2)].map(() => card(5000, "m")));
    const m = state(pack("m", 1000, [700, 1000, 1700], 3600), mysteryCards);
    // Tune Mystery's EV to ~95.5 so a few Epics fit under 98.89.
    const goldCards = [...Array(40)].map(() => card(2500, "g")).concat([...Array(25)].map(() => card(3000, "g")), [...Array(30)].map(() => card(3600, "g")), [...Array(8)].map(() => card(6000, "g")), [...Array(2)].map(() => card(13000, "g")));
    const g = state(pack("g", 3500, [2100, 3500, 5950], 12600, { targetEvPct: 95 }), goldCards);
    const needs = borrowNeeds(m);
    expect(needs.some((x) => x.why.startsWith("Epic"))).toBe(true);
    const moves = planPoolBorrow([m, g], [...goldCards, ...mysteryCards], copies([...goldCards, ...mysteryCards]));
    expect(moves.length).toBeGreaterThan(0);
    const toM = moves.filter((x) => x.to === "m");
    expect(toM.length).toBeGreaterThan(0);
    expect(toM.every((x) => x.from === "g" && x.v >= 1700 && x.v < 3600)).toBe(true);
    expect((m.retail / m.cards / 1000) * 100).toBeLessThanOrEqual(98.9);
  });

  it("never lends a lender's only Mythic or a card from a tier at its share", () => {
    const lender = [...Array(50)].map(() => card(400, "l")).concat([...Array(25)].map(() => card(800, "l")), [...Array(15)].map(() => card(1300, "l")), [...Array(8)].map(() => card(2000, "l")), [...Array(2)].map(() => card(4000, "l")));
    const l = state(pack("l", 1000, [700, 1000, 1700], 3600), lender);
    const short = [...Array(60)].map(() => card(400, "b")).concat([...Array(25)].map(() => card(800, "b")), [...Array(15)].map(() => card(1300, "b")));
    const b = state(pack("b", 1000, [700, 1000, 1700], 3600), short);
    const moves = planPoolBorrow([b, l], [...lender, ...short], copies([...lender, ...short]));
    expect(moves.filter((x) => x.from === "l")).toEqual([]); // l's Epic (8 of 100) and Legendary (2) are at share
  });

  it("a pack over its Japanese cap borrows English cards near its average", () => {
    const jpHeavy = [...Array(60)].map(() => card(1000, "c", { language: "Japanese" })).concat([...Array(40)].map(() => card(1000, "c")));
    const c = { pack: pack("c", 1020, [700, 1000, 1700], 3600, { maxJapanese: 50, tierMix: null, topTierMin: null }), top: 0, topTier: "Legendary" } as unknown as PoolState;
    Object.assign(c, { cards: 100, retail: 100_000, mix: { English: 40, Japanese: 60, Modern: 100, Vintage: 0 }, tiers: undefined });
    const enPool = [...Array(150)].map(() => card(1000, "e")).concat([...Array(150)].map((_, i) => card(1000, "e", { printingKey: `dup${i % 75}` })));
    const e = { pack: pack("e", 1020, [700, 1000, 1700], 3600, { tierMix: null, topTierMin: null }), topTier: "Legendary" } as unknown as PoolState;
    Object.assign(e, { cards: 300, retail: 300_000, mix: { English: 300, Japanese: 0, Modern: 300, Vintage: 0 }, tiers: undefined, top: 0 });
    expect(borrowNeeds(c).map((x) => x.lang)).toEqual(["English"]);
    const moves = planPoolBorrow([c, e], [...jpHeavy, ...enPool], copies([...jpHeavy, ...enPool]));
    expect(moves.length).toBe(10);
    expect(moves.every((x) => x.from === "e" && x.c.language === "English" && x.c.printingKey.startsWith("dup"))).toBe(true);
  });
});

describe("pool borrowing never churns (Dec 17 2026)", () => {
  it("a pack that lends in a run doesn't borrow in it, and a recent lender doesn't borrow at all", () => {
    // Two packs each short in one tier and over in another: only one direction happens per run.
    const a = [...Array(55)].map(() => card(400, "a")).concat([...Array(20)].map(() => card(800, "a")), [...Array(20)].map(() => card(1300, "a")), [...Array(3)].map(() => card(2000, "a")), [...Array(2)].map(() => card(4000, "a")));
    const b = [...Array(45)].map(() => card(400, "b")).concat([...Array(30)].map(() => card(800, "b")), [...Array(10)].map(() => card(1300, "b")), [...Array(13)].map(() => card(2000, "b")), [...Array(2)].map(() => card(4000, "b")));
    const A = state(pack("a", 1000, [700, 1000, 1700], 3600), a);
    const B = state(pack("b", 1000, [700, 1000, 1700], 3600), b);
    const moves = planPoolBorrow([A, B], [...a, ...b], copies([...a, ...b]));
    const dirs = new Set(moves.map((m) => `${m.from}>${m.to}`));
    expect(dirs.size).toBeLessThanOrEqual(1);
    const A2 = state(pack("a", 1000, [700, 1000, 1700], 3600), a);
    const B2 = state(pack("b", 1000, [700, 1000, 1700], 3600), b);
    const moves2 = planPoolBorrow([A2, B2], [...a, ...b], copies([...a, ...b]), 40, { lent: new Set(["a", "b"]), borrowed: new Set() });
    expect(moves2).toEqual([]);
  });

  it("a spare copy never leaves the lender short in that tier", () => {
    // Lender's Epic tier sits exactly at share (8 of 100) with duplicate copies: none lent.
    const l = [...Array(50)].map(() => card(400, "l")).concat([...Array(25)].map(() => card(800, "l")), [...Array(15)].map(() => card(1300, "l")), [...Array(8)].map((_, i) => card(2000, "l", { printingKey: `ep${i % 4}` })), [...Array(2)].map(() => card(4000, "l")));
    const L = state(pack("l", 1000, [700, 1000, 1700], 3600), l);
    const bc = [...Array(60)].map(() => card(400, "b")).concat([...Array(25)].map(() => card(800, "b")), [...Array(15)].map(() => card(1300, "b")));
    const B = state(pack("b", 1000, [700, 1000, 1700], 3600), bc);
    expect(planPoolBorrow([B, L], [...l, ...bc], copies([...l, ...bc])).filter((m) => m.from === "l")).toEqual([]);
  });
});

describe("off-sale packs don't borrow (Dec 26 2026)", () => {
  const on = { SITE_LINEUP: "on" } as NodeJS.ProcessEnv;
  const pools = [{ pack: pack("grail", 6500, [700, 1000, 1700], 3600, { active: false }) }, { pack: pack("gold", 3500, [700, 1000, 1700], 3600) }, { pack: pack("amethyst", 500, [700, 1000, 1700], 3600, { active: false }) }];
  it("Grail and Wildcard, switched off, are left out as borrowers; Gold still borrows", () => {
    expect([...offSaleNoBorrow(pools, new Date("2026-12-26T14:00:00Z"), on)].sort()).toEqual(["amethyst", "grail"]);
  });
  it("Grail may borrow again in the 24 hours before the Jan 2 step puts it back on sale", () => {
    expect([...offSaleNoBorrow(pools, new Date("2027-01-01T07:00:00Z"), on)]).toEqual(["amethyst"]);
  });
  it("a switched-off pack still lends: it is only kept from borrowing", () => {
    const short = [...Array(55)].map(() => card(400, "m")).concat([...Array(25)].map(() => card(800, "m")), [...Array(16)].map(() => card(1300, "m")), [...Array(2)].map(() => card(2200, "m")), [...Array(2)].map(() => card(5000, "m")));
    const m = state(pack("m", 1000, [700, 1000, 1700], 3600), short);
    const offCards = [...Array(40)].map(() => card(2500, "g")).concat([...Array(25)].map(() => card(3000, "g")), [...Array(30)].map(() => card(3600, "g")), [...Array(8)].map(() => card(6000, "g")), [...Array(2)].map(() => card(13000, "g")));
    const g = state(pack("g", 3500, [2100, 3500, 5950], 12600, { targetEvPct: 95, active: false }), offCards);
    const no = offSaleNoBorrow([m, g], new Date("2026-12-26T14:00:00Z"), on);
    expect(no.has("g")).toBe(true);
    const moves = planPoolBorrow([m, g], [...offCards, ...short], copies([...offCards, ...short]), 40, { lent: new Set(no), borrowed: new Set() });
    expect(moves.length).toBeGreaterThan(0);
    expect(moves.every((x) => x.from === "g" && x.to === "m")).toBe(true);
  });
});
