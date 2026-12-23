import { describe, expect, it } from "vitest";
import { evBand, planTierFill, PoolGuardRefused, RestockError, routeFloors, SLAB_ALWAYS, type PoolState } from "./restock.server";
import { GUARD_SKIP_MAX, planRotation, rotationEligible, skipRefusedPacks, SWAP_EV_ROOM, swapFresh, type RotCard, type SharedPool } from "./rotation.server";
import { DEFAULT_MIX, floorTier } from "../store/tiers";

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

// Dec 23 2026 (Trevor: "some packs are just staying really stale"): with no spare cards the re-deal left Gold, Grail and
// Mystery out morning after morning, so their pools never changed.
describe("Fresh Shuffle swaps", () => {
  const floorsOf = (p: PoolState["pack"]) => routeFloors(p)!;
  const check = (packs: PoolState["pack"][], pooled: { c: RotCard; v: number; packId: string }[], out: ReturnType<typeof planRotation<RotCard>>, evRoom = SWAP_EV_ROOM + 0.02) => {
    const val = new Map(pooled.map((x) => [x.c.id, x.v]));
    const placed = out.plans.flatMap((p) => p.pool.map((c) => c.id));
    expect(placed.length + out.toMarket.length).toBe(pooled.length);
    expect(new Set(placed).size).toBe(placed.length);
    for (const p of out.plans) {
      const pk = packs.find((k) => k.id === p.packId)!;
      expect(Math.abs(p.after.ev! - p.before.ev!)).toBeLessThanOrEqual(evRoom);
      expect(p.after.ev!).toBeLessThanOrEqual(evBand(pk)!.hi + 0.02);
      for (const c of p.pool) {
        if (pk.minValueBits != null) expect(val.get(c.id)!).toBeGreaterThanOrEqual(pk.minValueBits);
        if (pk.maxValueBits != null) expect(val.get(c.id)!).toBeLessThanOrEqual(pk.maxValueBits);
      }
    }
  };

  it("give every pack new cards when the re-deal has to leave packs out, one for one and tier for tier", () => {
    const { packs, pooled, rnd } = world(17); // before the swaps this world left every pack as it was
    const out = planRotation(packs, pooled, [], new Date(), rnd);
    check(packs, pooled, out);
    for (const p of out.plans) {
      expect(p.rotated, p.reason ?? "").toBe(true);
      expect(p.reason).toBeNull();
      expect(p.freshPct).toBeGreaterThan(8);
      expect(p.after.cards).toBe(p.before.cards);
      expect(p.after.tiers).toEqual(p.before.tiers);
      expect(p.adds.length).toBe(p.removes.length);
    }
  });

  it("only hand a pack a card it didn't already have a copy of", () => {
    const { packs, pooled, rnd } = world(17);
    const assign = new Map(packs.map((p) => [p.id, pooled.filter((x) => x.packId === p.id).map((x) => x.c)]));
    const had = new Map([...assign].map(([id, cs]) => [id, new Set(cs.map((c) => c.printingKey))]));
    const prevPack = new Map(pooled.map((x) => [x.c.id, x.packId]));
    swapFresh(packs, assign, [], new Map(pooled.map((x) => [x.c.id, x.v])), { prevPack, had, rng: rnd });
    let moved = 0;
    for (const p of packs) {
      expect(assign.get(p.id)!).toHaveLength(pooled.filter((x) => x.packId === p.id).length);
      const tiers = (cs: RotCard[]) => floorsOf(p).map((_, t) => cs.filter((c) => floorTier(pooled.find((x) => x.c.id === c.id)!.v, floorsOf(p)) === t).length);
      expect(tiers(assign.get(p.id)!)).toEqual(tiers(pooled.filter((x) => x.packId === p.id).map((x) => x.c)));
      for (const c of assign.get(p.id)!)
        if (prevPack.get(c.id) !== p.id) {
          moved++;
          expect(had.get(p.id)!.has(c.printingKey)).toBe(false);
        }
    }
    expect(moved).toBeGreaterThan(100);
  });

  it("include an off-shelf pool that still lends to a shared-pool pack; any other pack off sale stays as it is", () => {
    const { packs, pooled, rnd } = world(5);
    packs[1] = { ...packs[1], active: false, limitedEnds: true, limitedUntil: new Date(0) };
    expect(rotationEligible(packs[1], new Date(), true)).toBeNull();
    const lent = planRotation(packs, pooled, [], new Date(), rnd, { lenders: new Set(["mystery"]) });
    check(packs, pooled, lent, 1.5); // the packs on sale are re-dealt first, which may move their EV a little more
    const m = lent.plans.find((p) => p.packId === "mystery")!;
    expect(Math.abs(m.after.ev! - m.before.ev!)).toBeLessThanOrEqual(SWAP_EV_ROOM + 0.02);
    expect(m.freshPct).toBeGreaterThan(20);
    expect(m.after.cards).toBe(m.before.cards);
    expect(m.after.tiers).toEqual(m.before.tiers);
    const off = planRotation(packs, pooled, [], new Date(), rnd).plans.find((p) => p.packId === "mystery")!;
    expect(off).toMatchObject({ rotated: false, reason: "Not on sale", adds: [], removes: [] });
  });
});

describe("Fresh Shuffle and shared-pool packs", () => {
  // Sapphire counts only English cards of its sources: a re-deal that hands Booster and Wildcard each other's Japanese
  // cards can move it 4-6 EV points although both sources stay where they were.
  it("keeps the EV of a pack that draws from the shuffled pools, and the cards it can draw", () => {
    const { packs, pooled, free, rnd } = world(11);
    for (const x of [...pooled, ...free]) if (Number(x.c.id.slice(1)) % 3 === 0) x.c.language = "Japanese";
    const shared: SharedPool = { id: "sapphire", perCard: 700, draws: (id) => id === "wildcard" || id === "mystery", counts: (c) => c.language !== "Japanese", byLanguage: true };
    const val = new Map([...pooled, ...free].map((x) => [x.c.id, x.v]));
    const look = (cards: RotCard[]) => {
      const en = cards.filter((c) => c.language !== "Japanese");
      return { n: en.length, ev: (100 * en.reduce((a, c) => a + val.get(c.id)!, 0)) / (en.length * shared.perCard) };
    };
    const was = look(pooled.filter((x) => x.packId !== "gold").map((x) => x.c));
    const out = planRotation(packs, pooled, free, new Date(), rnd, { shared: [shared] });
    const is = look(out.plans.filter((p) => p.packId !== "gold").flatMap((p) => p.pool));
    expect(Math.abs(is.ev - was.ev)).toBeLessThanOrEqual(SWAP_EV_ROOM + 0.01);
    for (const p of out.plans) expect(p.adds.length).toBeGreaterThan(10); // every pack still gets new cards
  });

  it("never deals a graded slab or a pack's permanent slab", () => {
    const { packs, pooled, free, rnd } = world(17);
    for (const p of packs) (p as { itemKinds: unknown }).itemKinds = ["card", SLAB_ALWAYS];
    const mine = { c: { ...pooled[0].c, id: "slab-in", printingKey: "slab-in", kind: "slab" }, v: 5200, packId: "gold" };
    const loose = Array.from({ length: 12 }, (_, i) => ({ c: { ...pooled[0].c, id: `vault${i}`, printingKey: `vault${i}`, kind: "slab" }, v: 5000 + i * 100 }));
    const out = planRotation(packs, [...pooled, mine], [...free, ...loose], new Date(), rnd);
    const at = new Map(out.plans.flatMap((p) => p.pool.map((c) => [c.id, p.packId] as const)));
    expect(at.get("slab-in")).toBe("gold");
    for (const x of loose) expect(at.has(x.c.id)).toBe(false);
  });
});

// Dec 23 2026 nightly check: a refused Booster Mystery Box rolled back the whole Fresh Shuffle two mornings running.
describe("Fresh Shuffle leaves out a pack the pool safety check refuses", () => {
  const refuse = (id: string) => new PoolGuardRefused(id, [{ rule: "ev", message: `would take ${id} to 104.37% EV` } as never]);
  it("deals again without the refused pack, and the others still shuffle", async () => {
    const seen: string[][] = [];
    const out = await skipRefusedPacks(async (refused) => {
      seen.push([...refused.keys()]);
      if (!refused.has("booster-box")) throw refuse("booster-box");
      return "shuffled";
    });
    expect(out).toBe("shuffled");
    expect(seen).toEqual([[], ["booster-box"]]);
  });
  it("gives up after a repeat refusal, too many packs, or any other error", async () => {
    await expect(skipRefusedPacks(async () => { throw refuse("gold"); })).rejects.toBeInstanceOf(PoolGuardRefused);
    let n = 0;
    await expect(skipRefusedPacks(async () => { throw refuse(`p${n++}`); })).rejects.toBeInstanceOf(PoolGuardRefused);
    expect(n).toBe(GUARD_SKIP_MAX + 1);
    let calls = 0;
    await expect(skipRefusedPacks(async () => { calls++; throw new RestockError("A pool changed while shuffling. Try again."); })).rejects.toThrow(/pool changed/);
    expect(calls).toBe(1);
  });
  it("a left-out pack keeps its pool: the planner skips it like a pack that isn't on sale", () => {
    const packs = [pack("mystery", 1000, [700, 1000, 2000], 3000), pack("gold", 3500, [2500, 3500, 5000], 7000, { active: false })];
    const plan = planRotation(packs as never, [], [], new Date());
    expect(plan.plans.find((p) => p.packId === "gold")).toMatchObject({ rotated: false, adds: [], removes: [] });
  });
});
