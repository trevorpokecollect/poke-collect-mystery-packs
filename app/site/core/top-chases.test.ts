import { describe, expect, it } from "vitest";
import { MIN_CHASES, chaseKey, fillsChase, isChase, noteChase, planRebalance, planTierFill, routeCard, routeRefusal, type PoolState } from "./restock.server";
import { DEFAULT_MIX } from "../store/tiers";

// Top Chases (Trevor, Dec 12 2026): every pack keeps at least MIN_CHASES different Legendary-or-better cards, so the
// pack page's top three are never Epics. EV ceiling and Pool Rules still win.
// Shares must total 100 (tierMix), so a smaller Legendary share goes to Common.
const mixWith = (mins: number[], legPct = 2) =>
  DEFAULT_MIX.map((m, i) => (i > 0 && i < 4 ? { ...m, min: mins[i - 1] } : i === 4 ? { ...m, pct: legPct } : { ...m, pct: m.pct + (DEFAULT_MIX[4].pct - legPct) }));
const pack = (extra = {}) =>
  ({
    id: "mystery", title: "Mystery", kind: "pack", priceBits: 1000, cardsPerPack: 1, active: true, sortOrder: 0, tierRules: null, createdAt: new Date(), updatedAt: new Date(),
    targetEvPct: 98, evBandPct: 3, minTopPer100: null, languages: null, eras: null, conditions: null, limitedUntil: null, limitedEnds: false,
    minValueBits: null, maxValueBits: null, typeCaps: null, tierMix: mixWith([650, 1000, 1700]), topTierMin: 3600, tiersAt: null, ...extra,
  }) as unknown as PoolState["pack"];
const card = (printingKey: string, condition = "Near Mint") => ({ printingKey, condition, language: "English", era: null, setName: "Modern Set" });

/** A pool state built from values (each its own card) the way poolStates counts it. */
function stateOf(p: PoolState["pack"], values: [string, number][]) {
  const st: PoolState = { pack: p, cards: 0, retail: 0, top: 0, topTier: "Legendary", tiers: [0, 0, 0, 0, 0] };
  const floors = [0, 650, 1000, 1700, 3600];
  for (const [k, v] of values) {
    st.cards++;
    st.retail += v;
    let t = 0;
    for (let i = 1; i < floors.length; i++) if (v >= floors[i]) t = i;
    st.tiers![t]++;
    noteChase(st, card(k), v);
  }
  return st;
}

describe("top chases", () => {
  it("counts Legendary-or-better cards by card + condition, once each", () => {
    const p = pack();
    expect(isChase(3600, p)).toBe(true);
    expect(isChase(3599, p)).toBe(false);
    const st = stateOf(p, [["char", 10700], ["char", 10700], ["ala", 9200], ["esp", 2900]]);
    expect(st.chases?.size).toBe(2);
    noteChase(st, card("char", "Lightly Played"), 9000);
    expect(st.chases?.size).toBe(3);
    expect(chaseKey(card("x", "NM"))).toBe(chaseKey(card("x", "Near Mint")));
    expect(MIN_CHASES).toBe(3);
  });

  it("lets a new Legendary into a short pack even when the Legendary tier looks full; never a repeat or an Epic", () => {
    // 50 cards, 2 Legendaries at a 1% share: the tier reads as full (2 vs 0.51 + 1 slack).
    const vals: [string, number][] = [["char", 10700], ["ala", 9200], ...Array.from({ length: 48 }, (_, i) => [`c${i}`, 400] as [string, number])]; // EV ≈ 78%
    const st = stateOf(pack({ tierMix: mixWith([650, 1000, 1700], 1) }), vals);
    expect(fillsChase(st, card("gengar"), 4000)).toBe(true);
    expect(fillsChase(st, card("char"), 10700)).toBe(false);
    expect(fillsChase(st, card("esp"), 2900)).toBe(false);
    expect(routeRefusal(4000, card("gengar"), st, { build: true })).toBeNull();
    expect(routeRefusal(4000, card("char"), st, { build: true })).toBe("The Legendary tier is full");
    expect(routeCard(4000, card("gengar"), [st], { build: true })?.pack.id).toBe("mystery");
    // Once the pack has three, the old tier check applies again.
    noteChase(st, card("gengar"), 4000);
    expect(fillsChase(st, card("mew"), 5000)).toBe(false);
  });

  it("tier fill picks the cheapest new Legendary first while a pack is short, inside the EV ceiling", () => {
    const vals: [string, number][] = [["char", 10700], ["ala", 9200], ...Array.from({ length: 98 }, (_, i) => [`c${i}`, 750] as [string, number])];
    const st = stateOf(pack(), vals); // EV ≈ 93.4%
    const stock = [
      { c: card("big"), v: 30000 }, // would break the ceiling
      { c: card("gengar"), v: 3700 },
      { c: card("mew"), v: 3900 },
      { c: card("char"), v: 10700 }, // a repeat of an existing chase
      ...Array.from({ length: 20 }, (_, i) => ({ c: card(`f${i}`), v: 300 })),
    ];
    const plan = planTierFill([st], stock).get("mystery") ?? [];
    expect(plan[0]?.printingKey).toBe("gengar");
    expect(plan.map((c) => c.printingKey)).not.toContain("big");
    expect(st.chases?.size).toBeGreaterThanOrEqual(3);
  });

  it("the hourly EV fix takes out a non-chase card before one of the last three chases", () => {
    const rc = (id: string, v: number) => ({ id, v, key: id, language: "English", era: null, setName: "Modern Set", condition: "Near Mint" });
    const p = { ...(pack() as object), id: "p", tierMix: mixWith([650, 1000, 1700]), topTierMin: 3600 } as unknown as Parameters<typeof planRebalance>[0];
    // EV ≈ 101%: three chases plus Epics worth taking out.
    const pool = [rc("l1", 5000), rc("l2", 4500), rc("l3", 4000), rc("e1", 3000), rc("e2", 3000), ...Array.from({ length: 15 }, (_, i) => rc(`c${i}`, 300))];
    const out = planRebalance(p, pool, [], { allowRemove: true });
    const ids = out.removes.map((c) => c.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.some((id) => id.startsWith("l"))).toBe(false);
  });
});

describe("tier floors are the cutoffs (Dec 12 2026)", () => {
  it("copies of one big card can't push a smaller card over the floor down a tier", async () => {
    const { autoTierRules, tierFor } = await import("../store/tiers");
    // Collector on Dec 12: Mythic share 0.35%, Legendary 1.9% with a 4,000 floor; five copies of a 9,025 card.
    const mix = [
      { name: "Common", pct: 37.4 }, { name: "Uncommon", pct: 39, min: 1075 }, { name: "Rare", pct: 12.6, min: 1500 },
      { name: "Epic", pct: 8.8, min: 2325 }, { name: "Legendary", pct: 1.9, min: 4000 }, { name: "Mythic", pct: 0.3 },
    ];
    const values = [15050, 9025, 9025, 9025, 9025, 9025, 4925, ...Array.from({ length: 278 }, () => 900)];
    const { rules } = autoTierRules(values, mix, 15000);
    expect(tierFor(4925, rules)).toBe("Legendary");
    expect(tierFor(3999, rules)).not.toBe("Legendary");
    expect(tierFor(15050, rules)).toBe("Mythic");
  });
});
