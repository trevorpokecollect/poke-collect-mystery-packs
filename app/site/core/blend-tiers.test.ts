// Shared-pool packs refill their short tiers first (Trevor, Dec 20 2026: "There are too few legendaries in sapphire,
// pixel, and mystery"). The Dec 19 borrow always took the cheapest qualifying card, an Epic.
import { describe, expect, it } from "vitest";
import { blendReshufflePlan, planBlendBorrow, type BlendBorrowCand } from "./restock.server";

const rules = [
  { name: "Common", min: 0 },
  { name: "Uncommon", min: 150 },
  { name: "Rare", min: 350 },
  { name: "Epic", min: 1000 },
  { name: "Legendary", min: 2500 },
  { name: "Mythic", min: 8000 },
];
const mix = [
  { name: "Common", pct: 40 },
  { name: "Uncommon", pct: 33 },
  { name: "Rare", pct: 21 },
  { name: "Epic", pct: 4 },
  { name: "Legendary", pct: 1.8 },
  { name: "Mythic", pct: 0.2 },
];
const pack = { cardsPerPack: 1, priceBits: 350 };
const band = { lo: 95, hi: 98.89, aim: 96.95 };
const ev = (vals: number[]) => (vals.reduce((a, v) => a + v, 0) / vals.length / 350) * 100;

function sapphireLike() {
  // 400 cheap source cards + 30 own Epics (twice the 4% share) and no Legendary.
  const src = Array.from({ length: 400 }, (_, i) => [100, 200, 400][i % 3]);
  const own = Array.from({ length: 30 }, (_, i) => ({ id: `own${i}`, v: 1500 + i * 20, printingKey: `own${i}` }));
  return { src, own };
}
const lenderCands = (n: number, base: number, retired = true, lender = "collector"): BlendBorrowCand[] =>
  Array.from({ length: n }, (_, i) => ({ id: `${lender}${base}-${i}`, v: base + i * 50, lender, key: `${lender}|p${base}-${i}|NM`, printingKey: `p${base}-${i}`, retired, appeal: 1 }));

describe("planBlendBorrow (Dec 20 2026)", () => {
  it("in band but short of Legendaries: swaps Legendaries in for over-share own Epics and keeps EV in band", () => {
    const { src, own } = sapphireLike();
    const cands = [...lenderCands(10, 1100), ...lenderCands(10, 2600)];
    const count = new Map(cands.map((c) => [c.key, 1]));
    const unionVals = [...src, ...own.map((c) => c.v)];
    const plan = planBlendBorrow({ pack, band, rules, mix, unionVals, own, cands, count, lenderOk: () => true, take: () => {}, max: 12 });
    expect(plan.gap).toBe(true);
    expect(plan.adds.length).toBeGreaterThan(0);
    expect(plan.adds.every((a) => a.v >= 2500)).toBe(true); // Legendaries, never the cheaper Epics
    expect(plan.removes.length).toBeGreaterThan(0);
    expect(plan.removes.every((r) => r.v < 2500)).toBe(true);
    const after = [...src, ...own.filter((o) => !plan.removes.some((r) => r.id === o.id)).map((o) => o.v), ...plan.adds.map((a) => a.v)];
    expect(ev(after)).toBeLessThanOrEqual(band.hi);
    expect(ev(after)).toBeGreaterThanOrEqual(band.lo);
    expect(plan.evAfter).toBeCloseTo(ev(after), 1);
  });

  it("below the band with Legendaries at their share: borrows to the aim as before (cheapest first)", () => {
    const src = Array.from({ length: 300 }, () => 250);
    const own = [...Array.from({ length: 6 }, (_, i) => ({ id: `L${i}`, v: 3000, printingKey: `L${i}` }))];
    const cands = lenderCands(12, 1100, false, "gold");
    const count = new Map(cands.map((c) => [c.key, 2]));
    const plan = planBlendBorrow({ pack, band, rules, mix, unionVals: [...src, ...own.map((o) => o.v)], own, cands, count, lenderOk: () => true, take: () => {}, max: 12 });
    expect(plan.gap).toBe(false);
    expect(plan.adds.length).toBeGreaterThan(0);
    expect(plan.removes.length).toBe(0);
    expect(plan.adds[0].v).toBe(1100);
  });

  it("an active lender keeps its last copy; a retired lender may lend a single copy", () => {
    const { src, own } = sapphireLike();
    const active = lenderCands(3, 2600, false, "gold");
    const retired = lenderCands(3, 2700, true, "collector");
    const cands = [...active, ...retired];
    const count = new Map(cands.map((c) => [c.key, 1]));
    const plan = planBlendBorrow({ pack, band, rules, mix, unionVals: [...src, ...own.map((o) => o.v)], own, cands, count, lenderOk: () => true, take: () => {}, max: 12 });
    expect(plan.adds.length).toBeGreaterThan(0);
    expect(plan.adds.every((a) => a.lender === "collector")).toBe(true);
  });

  it("does nothing when in band and the Legendary tier is at its share", () => {
    const src = Array.from({ length: 400 }, () => 330);
    const own = Array.from({ length: 8 }, (_, i) => ({ id: `L${i}`, v: 2600, printingKey: `L${i}` }));
    const cands = lenderCands(5, 2600);
    const plan = planBlendBorrow({ pack, band, rules, mix, unionVals: [...src, ...own.map((o) => o.v)], own, cands, count: new Map(cands.map((c) => [c.key, 1])), lenderOk: () => true, take: () => {}, max: 12 });
    expect(plan.adds.length).toBe(0);
  });

  // Dec 28 2026 (Trevor: "What happened to sapphire? It has only one legendary"): fill cards held the EV just over the aim,
  // so nothing bigger could come in. They step aside now, for Legendaries first and then Epics, never past the shares.
  it("a pack padded with fill cards: Legendaries, then Epics, come in and the fill cards step aside", () => {
    const base = Array.from({ length: 280 }, (_, i) => [120, 200, 280][i % 3]);
    const fillers = Array.from({ length: 235 }, (_, i) => [400, 510, 620][i % 3]);
    const own = [{ id: "L0", v: 2600, printingKey: "L0" }];
    const cands = [...lenderCands(20, 1000, true), ...lenderCands(20, 2500, true)];
    const run = (max: number, fill?: number[]) => planBlendBorrow({ pack, band, rules, mix, unionVals: [...base, ...fillers, ...own.map((o) => o.v)], own, cands, count: new Map(cands.map((c) => [c.key, 1])), lenderOk: () => true, take: () => {}, max, fillers: fill });
    expect(ev([...base, ...fillers, 2600])).toBeGreaterThan(band.aim);
    expect(run(12).adds.length).toBe(0); // as it was
    const plan = run(60, fillers);
    const L = plan.adds.filter((a) => a.v >= 2500).length, E = plan.adds.length - L;
    expect(plan.adds[0].v).toBeGreaterThanOrEqual(2500);
    expect(L).toBeGreaterThanOrEqual(5);
    expect(L + 1).toBeLessThanOrEqual(10); // 1.8% of the pack
    expect(E).toBeGreaterThanOrEqual(12);
    expect(E).toBeLessThanOrEqual(21); // 4%
    expect(plan.removes.length).toBe(0);
    expect(plan.evAfter!).toBeGreaterThanOrEqual(band.lo);
    expect(plan.evAfter!).toBeLessThanOrEqual(band.hi);
  });
});

describe("blendReshufflePlan (Dec 20 2026)", () => {
  const planPack = { id: "sapphire", priceBits: 350, cardsPerPack: 1, targetEvPct: 96.95, evBandPct: 1.95, tierRules: rules, tierMix: mix } as never;
  const card = (id: string, v: number) => ({ id, v, key: id, printingKey: id, condition: "Near Mint", language: "English", setName: "Test Set", era: "Modern" }) as never;
  it("EV high: takes Epics out before the pack's own Legendaries while Legendaries are under their share", () => {
    const src = Array.from({ length: 400 }, (_, i) => card(`s${i}`, 300));
    const ownL = [card("L1", 4000), card("L2", 3800)];
    const ownE = Array.from({ length: 20 }, (_, i) => card(`E${i}`, 1600));
    const pool = [...ownL, ...ownE].map((c: { id: string }) => ({ id: c.id, status: "POOLED", restockId: null }));
    const poolVals = [4000, 3800, ...ownE.map(() => 1600)];
    const keep = new Set(src.map((c: { id: string }) => c.id));
    const cards = [...ownL, ...ownE, ...src];
    const plan = blendReshufflePlan({ tierRules: rules, tierMix: mix }, planPack, pool, poolVals, cards, [], keep);
    expect(plan.removes.length).toBeGreaterThan(0);
    expect(plan.removes.some((r: { id: string }) => r.id === "L1" || r.id === "L2")).toBe(false);
  });
});
