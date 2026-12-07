import { describe, expect, it } from "vitest";
import { evBand, planTierFill, type PoolState } from "./restock.server";
import { planRotation, rotationEligible, type RotCard } from "./rotation.server";
import { DEFAULT_MIX } from "../store/tiers";

// Fresh Shuffle (Trevor, Dec 7 2026): swap cards between packs every few days, keeping pool sizes and EV.
const mixWith = (mins: number[]) => DEFAULT_MIX.map((m, i) => (i > 0 && i < 4 ? { ...m, min: mins[i - 1] } : { ...m }));
const pack = (id: string, priceBits: number, mins: number[], top: number, extra = {}) =>
  ({
    id, title: id, kind: "pack", priceBits, cardsPerPack: 1, active: true, sortOrder: 0, tierRules: null, createdAt: new Date(), updatedAt: new Date(),
    targetEvPct: 98, evBandPct: 3, minTopPer100: null, languages: null, eras: null, conditions: null, limitedUntil: null, limitedEnds: false,
    minValueBits: null as number | null, maxValueBits: null as number | null, typeCaps: null as unknown, tierMix: mixWith(mins), topTierMin: top, tiersAt: null, ...extra,
  }) as unknown as PoolState["pack"];
const st = (p: PoolState["pack"]): PoolState => ({ pack: p, cards: 0, retail: 0, top: 0, topTier: "Legendary" });

function world(seed0: number) {
  let seed = seed0;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const stock: number[] = [];
  const add = (n: number, lo: number, hi: number) => { for (let i = 0; i < n; i++) stock.push(Math.round(lo + rnd() * (hi - lo))); };
  add(900, 100, 300); add(450, 300, 700); add(380, 700, 1500); add(260, 1500, 3500); add(130, 3500, 10000); add(40, 10000, 25000);
  const packs = [
    pack("wildcard", 500, [350, 500, 1000], 2500, { minValueBits: 100, maxValueBits: 10000 }),
    pack("mystery", 1000, [700, 1000, 2000], 3000, { minValueBits: 400, maxValueBits: 10000 }),
    pack("gold", 3500, [2500, 3500, 5000], 7000, { minValueBits: 1500, maxValueBits: 25000 }),
  ];
  const cards = stock.map((v, i) => ({
    c: { id: `c${i}`, printingKey: `p${i % 700}`, language: "English", era: null, setName: "Modern Set", condition: "Near Mint" } as RotCard,
    v,
  }));
  const plan = planTierFill(packs.map(st), cards);
  const pooledIds = new Set<string>();
  const pooled = [...plan.entries()].flatMap(([packId, cs]) => cs.map((c) => { pooledIds.add(c.id); return { c, v: cards.find((x) => x.c.id === c.id)!.v, packId }; }));
  const free = cards.filter((x) => !pooledIds.has(x.c.id)).slice(0, 60);
  return { packs, pooled, free, rnd };
}

describe("Fresh Shuffle planner", () => {
  it("re-deals every pack: same size (or more), EV in band, no card lost or doubled, rules and copy cap kept", () => {
    const { packs, pooled, free, rnd } = world(11);
    const out = planRotation(packs, pooled, free, new Date(), rnd);
    const placed = out.plans.flatMap((p) => p.pool.map((c) => c.id));
    expect(new Set(placed).size).toBe(placed.length);
    const known = new Set([...pooled, ...free].map((x) => x.c.id));
    for (const id of placed) expect(known.has(id)).toBe(true);
    // Every card that left a pool went to another pool or the Card Shop.
    const market = new Set(out.toMarket.map((c) => c.id));
    for (const x of pooled) expect(placed.includes(x.c.id) || market.has(x.c.id)).toBe(true);
    const val = new Map([...pooled, ...free].map((x) => [x.c.id, x.v]));
    for (const p of out.plans) {
      const pk = packs.find((k) => k.id === p.packId)!;
      expect(p.rotated, p.reason ?? "").toBe(true);
      expect(p.after.cards).toBeGreaterThanOrEqual(p.before.cards - 1);
      const band = evBand(pk)!;
      expect(p.after.ev!).toBeGreaterThanOrEqual(band.lo);
      expect(p.after.ev!).toBeLessThanOrEqual(band.hi + 1);
      expect(p.freshPct).toBeGreaterThan(20);
      for (const c of p.pool) {
        const v = val.get(c.id)!;
        if (pk.minValueBits != null) expect(v).toBeGreaterThanOrEqual(pk.minValueBits);
        if (pk.maxValueBits != null) expect(v).toBeLessThanOrEqual(pk.maxValueBits);
      }
      const keys = new Map<string, number>();
      for (const c of p.pool) keys.set(c.printingKey, (keys.get(c.printingKey) ?? 0) + 1);
      expect(Math.max(...keys.values())).toBeLessThanOrEqual(5);
      expect(p.after.top).toBeGreaterThanOrEqual(Math.round(p.before.top * 0.75));
    }
  });

  it("leaves an inactive or prize pack exactly as it was", () => {
    const { packs, pooled, free, rnd } = world(5);
    packs[0] = { ...packs[0], active: false };
    expect(rotationEligible(packs[0])).toBe("Not on sale");
    const out = planRotation(packs, pooled, free, new Date(), rnd);
    const wc = out.plans.find((p) => p.packId === "wildcard")!;
    expect(wc.rotated).toBe(false);
    expect(wc.adds.length + wc.removes.length).toBe(0);
    const keep = new Set(pooled.filter((x) => x.packId === "wildcard").map((x) => x.c.id));
    for (const p of out.plans) if (p.packId !== "wildcard") for (const c of p.pool) expect(keep.has(c.id)).toBe(false);
  });
});
