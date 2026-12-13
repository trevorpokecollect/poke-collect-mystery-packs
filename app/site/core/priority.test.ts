import { describe, expect, it } from "vitest";
import { evBand, evPct, planTierFill, type PoolState } from "./restock.server";
import { isPriority, planPrioritySwaps, priorityWhere, type SwapCard } from "./priority.server";
import { DEFAULT_MIX, floorLadder, floorTier, tierMix } from "../store/tiers";

// Priority sets (Trevor, Dec 10 2026): Aura Seeker cards into pools ASAP, replacing current cards if there's no room.
const mixWith = (mins: number[]) => DEFAULT_MIX.map((m, i) => (i > 0 && i < 4 ? { ...m, min: mins[i - 1] } : { ...m }));
const pack = (id: string, priceBits: number, mins: number[], top: number, extra = {}) =>
  ({
    id, title: id, kind: "pack", priceBits, cardsPerPack: 1, active: true, autoDrafts: true, sortOrder: 0, tierRules: null,
    targetEvPct: 98, evBandPct: 3, minTopPer100: null, languages: null, eras: null, conditions: null, limitedUntil: null, limitedEnds: false,
    minValueBits: null as number | null, maxValueBits: null as number | null, typeCaps: null as unknown, tierMix: mixWith(mins), topTierMin: top, ...extra,
  }) as unknown as PoolState["pack"];
const card = (id: string, setName: string, printingKey = id, language = "English") =>
  ({ id, printingKey, language, era: null, setName, condition: "Near Mint", kind: "card" }) as SwapCard;

function world() {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const vals: number[] = [];
  const add = (n: number, lo: number, hi: number) => { for (let i = 0; i < n; i++) vals.push(Math.round(lo + rnd() * (hi - lo))); };
  add(300, 100, 350); add(150, 350, 700); add(100, 700, 1500); add(60, 1500, 3500); add(20, 3500, 9000);
  const p = pack("jp", 1000, [350, 700, 1500], 3500, { languages: ["japanese", "english"] });
  const st: PoolState = { pack: p, cards: 0, retail: 0, top: 0, topTier: "Legendary", opensPerHour: 2 };
  const cards = vals.map((v, i) => ({ c: card(`c${i}`, "SV: Old Set", `p${i}`), v }));
  const plan = planTierFill([st], cards);
  const ids = new Set(plan.get("jp")!.map((c) => c.id));
  const pooled = cards.filter((x) => ids.has(x.c.id));
  return { p, st, pooled };
}

describe("priority sets", () => {
  it("matches set names case-insensitively and builds a Prisma filter", () => {
    expect(isPriority({ setName: "M7: Aura Seeker" }, ["aura seeker"])).toBe(true);
    expect(isPriority({ setName: "Surging Sparks" }, ["Aura Seeker"])).toBe(false);
    expect(isPriority({ setName: null }, ["Aura Seeker"])).toBe(false);
    expect(priorityWhere([])).toBeNull();
    expect(priorityWhere(["Aura Seeker"])).toEqual({ OR: [{ setName: { contains: "Aura Seeker", mode: "insensitive" } }] });
  });

  it("swaps priority cards in for same-tier cards in a full pack, keeping size, tier counts, EV band and copy cap", () => {
    const { p, st, pooled } = world();
    const floors = floorLadder(tierMix(p.tierMix), p.topTierMin)!;
    const tiersOf = (vs: number[]) => floors.map((_, t) => vs.filter((v) => floorTier(v, floors) === t).length);
    const before = tiersOf(pooled.map((x) => x.v));
    const evBefore = evPct(st.retail, st.cards, p)!;
    const cands = [
      ...Array.from({ length: 10 }, (_, i) => ({ c: card(`absol${i}`, "M7: Aura Seeker", "absol", "Japanese"), v: 7625 })),
      ...Array.from({ length: 8 }, (_, i) => ({ c: card(`blast${i}`, "M7: Aura Seeker", "blastoise", "Japanese"), v: 3150 })),
      ...Array.from({ length: 30 }, (_, i) => ({ c: card(`com${i}`, "M7: Aura Seeker", `com${i % 15}`, "Japanese"), v: 320 + i })),
    ];
    const plan = planPrioritySwaps([st], new Map([["jp", pooled]]), cands, ["Aura Seeker"]);
    const sw = plan.get("jp")!;
    expect(sw.adds.length).toBe(sw.removes.length);
    expect(sw.adds.length).toBeGreaterThan(30);
    // Copy cap: at most 5 of one printing.
    expect(sw.adds.filter((c) => c.printingKey === "absol").length).toBeLessThanOrEqual(5);
    // Never swaps out a priority card, never the same card twice.
    expect(sw.removes.every((c) => c.setName === "SV: Old Set")).toBe(true);
    expect(new Set(sw.removes.map((c) => c.id)).size).toBe(sw.removes.length);
    // Pool after: same size, same tier counts, EV in band.
    const val = new Map([...pooled, ...cands].map((x) => [x.c.id, x.v]));
    const gone = new Set(sw.removes.map((c) => c.id));
    const after = [...pooled.filter((x) => !gone.has(x.c.id)).map((x) => x.v), ...sw.adds.map((c) => val.get(c.id)!)];
    expect(after.length).toBe(pooled.length);
    expect(tiersOf(after)).toEqual(before);
    const band = evBand(p)!;
    const ev = evPct(after.reduce((a, v) => a + v, 0), after.length, p)!;
    expect(ev <= Math.max(band.hi, 110) && (ev >= band.lo || Math.abs(ev - band.aim) <= Math.abs(evBefore - band.aim))).toBe(true);
    expect(ev).toBeCloseTo(evPct(st.retail, st.cards, p)!, 5);
  });

  it("respects Pool Rules (a pack that doesn't take the card gets no swap)", () => {
    const { st, pooled } = world();
    st.pack = { ...st.pack, languages: ["english"] } as PoolState["pack"];
    const plan = planPrioritySwaps([st], new Map([["jp", pooled]]), [{ c: card("x", "M7: Aura Seeker", "x", "Japanese"), v: 500 }], ["Aura Seeker"]);
    expect(plan.size).toBe(0);
  });

  it("new listings (not sell-backs, not demo, singles only) are priority inside the window", () => {
    const now = new Date("2026-12-10T12:00:00Z");
    const rule = { sets: [] as string[], newSince: new Date(now.getTime() - 48 * 3_600_000) };
    const at = (h: number) => new Date(now.getTime() - h * 3_600_000);
    expect(isPriority({ setName: "Surging Sparks", createdAt: at(3) }, rule)).toBe(true);
    expect(isPriority({ setName: "Surging Sparks", createdAt: at(50) }, rule)).toBe(false);
    expect(isPriority({ setName: "Surging Sparks", createdAt: at(3), autoRestock: true }, rule)).toBe(false);
    expect(isPriority({ setName: "Surging Sparks", createdAt: at(3), demo: true }, rule)).toBe(false);
    expect(isPriority({ setName: "Surging Sparks", createdAt: at(3), kind: "slab" }, rule)).toBe(false);
    expect(isPriority({ setName: "Surging Sparks", createdAt: at(3) }, { sets: [], newSince: null })).toBe(false);
    expect(isPriority({ setName: "M7: Aura Seeker", createdAt: at(300) }, { ...rule, sets: ["Aura Seeker"] })).toBe(true);
  });

  it("swaps out the stalest close-value card, and never a fresh listing", () => {
    const { st, pooled } = world();
    const now = Date.parse("2026-12-10T12:00:00Z");
    // Give every pooled card a listing date; make a few same-value cards very old and one brand new.
    const target = pooled.find((x) => x.v > 800 && x.v < 1400)!;
    const near = pooled.filter((x) => Math.abs(x.v - target.v) <= 60);
    pooled.forEach((x, i) => (x.c.createdAt = new Date(now - (i % 5) * 86_400_000)));
    // The stale card must be one whose swap doesn't pull an under-band pool further down (EV is rounded to 0.01, so a
    // slightly pricier stale card only passed by rounding luck; the Dec 12 Top Chases fill changed the fixture's EV).
    const oldest = near.filter((x) => x.v <= target.v).at(-1)!;
    oldest.c.createdAt = new Date(now - 20 * 86_400_000);
    const fresh = near[0] === oldest ? near[1] : near[0];
    fresh.c.createdAt = new Date(now - 3_600_000);
    const rule = { sets: [] as string[], newSince: new Date(now - 48 * 3_600_000) };
    const cand = { c: { ...card("new1", "Surging Sparks", "new1"), createdAt: new Date(now - 3 * 3_600_000) }, v: target.v };
    const plan = planPrioritySwaps([st], new Map([["jp", pooled]]), [cand], rule);
    const sw = plan.get("jp")!;
    expect(sw.adds.map((c) => c.id)).toEqual(["new1"]);
    expect(sw.removes[0].id).toBe(oldest.c.id);
    // A pooled card listed inside the window is protected.
    const onlyFresh = new Map([["jp", pooled.map((x) => (x.c.id === oldest.c.id ? { ...x, c: { ...x.c, createdAt: new Date(now - 3_600_000) } } : x))]]);
    const plan2 = planPrioritySwaps([st], onlyFresh, [cand], rule);
    expect(plan2.get("jp")?.removes[0].id).not.toBe(oldest.c.id);
  });
});
