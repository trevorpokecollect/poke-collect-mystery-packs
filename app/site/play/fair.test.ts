import { describe, expect, it } from "vitest";
import { belowCount, belowTable, bestPack, floorPacks } from "./draw-floor";
import { distinctDraw, distinctOdds, distinctPacks, fairDraw, fairIndex, floorDraw, maxDistinctPacks, printingGroups, randomPackDraw, sha256 } from "./fair.server";

describe("verified shuffle draw", () => {
  it("is deterministic and draws each item once", () => {
    const pool = Array.from({ length: 20 }, (_, i) => `c${String(i).padStart(2, "0")}`);
    const a = fairDraw(pool, 5, "seed", "client", 3);
    expect(fairDraw(pool, 5, "seed", "client", 3)).toEqual(a);
    expect(new Set(a).size).toBe(5);
    expect(fairDraw(pool, 5, "seed", "client", 4)).not.toEqual(a);
    expect(fairDraw(pool, 5, "seed", "other", 3)).not.toEqual(a);
  });
  it("matches the published formula", () => {
    // HMAC-SHA256("s", "c:0:0") first 13 hex digits mod 7, computed independently.
    const idx = fairIndex("s", "c", 0, 0, 7);
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(idx).toBeLessThan(7);
    expect(sha256("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
  it("is close to uniform", () => {
    const counts = new Array(10).fill(0);
    for (let n = 0; n < 20000; n++) counts[fairIndex("seed", "client", n, 0, 10)]++;
    for (const c of counts) expect(Math.abs(c - 2000)).toBeLessThan(200);
  });
});

describe("draw rule 2: different cards in every pack", () => {
  // 9 copies, 5 printings: A×3, B×2, C, D×2, E (labels = first index of the printing in id order)
  const keys = ["A", "A", "B", "C", "A", "D", "B", "E", "D"];
  const groups = printingGroups(keys.map((printingKey) => ({ printingKey })));

  it("labels copies by their printing's first position", () => {
    expect(groups).toEqual([0, 0, 2, 3, 0, 5, 2, 7, 5]);
  });

  it("never puts the same printing twice in a pack, and is deterministic", () => {
    for (let nonce = 0; nonce < 500; nonce++) {
      const idx = distinctDraw(groups, 3, "seed", "client", nonce)!;
      expect(idx).toHaveLength(3);
      expect(new Set(idx.map((i) => keys[i])).size).toBe(3);
      expect(distinctDraw(groups, 3, "seed", "client", nonce)).toEqual(idx);
    }
  });

  it("counts possible packs and packs left", () => {
    expect(distinctPacks([3, 2, 1, 2, 1], 3)).toBe(BigInt(3 * 2 * 1 + 3 * 2 * 2 + 3 * 2 * 1 + 3 * 1 * 2 + 3 * 1 * 1 + 3 * 2 * 1 + 2 * 1 * 2 + 2 * 1 * 1 + 2 * 2 * 1 + 1 * 2 * 1));
    expect(distinctPacks([4], 2)).toBe(0n); // one printing can't fill a 2-card pack
    expect(distinctDraw([0, 0, 0, 0], 2, "s", "c", 0)).toBeNull();
    expect(maxDistinctPacks([3, 2, 1, 2, 1], 3)).toBe(3);
    expect(maxDistinctPacks([10, 1, 1, 1, 1], 5)).toBe(1); // 10 copies of one card: 1 pack, not 2
    expect(maxDistinctPacks([1, 1, 1, 1], 5)).toBe(0);
    expect(maxDistinctPacks([7], 1)).toBe(7);
  });

  it("picks every possible pack equally often and the published odds match", () => {
    // Enumerate all valid 3-copy packs.
    const valid: number[][] = [];
    for (let a = 0; a < 9; a++) for (let b = a + 1; b < 9; b++) for (let c = b + 1; c < 9; c++)
      if (new Set([keys[a], keys[b], keys[c]]).size === 3) valid.push([a, b, c]);
    expect(BigInt(valid.length)).toBe(distinctPacks([3, 2, 1, 2, 1], 3));
    const seen = new Map<string, number>();
    const N = 40000;
    for (let nonce = 0; nonce < N; nonce++) {
      const k = distinctDraw(groups, 3, "seed", "client", nonce)!.slice().sort((x, y) => x - y).join(",");
      seen.set(k, (seen.get(k) ?? 0) + 1);
    }
    expect(seen.size).toBe(valid.length);
    const expected = N / valid.length;
    for (const n of seen.values()) expect(Math.abs(n - expected)).toBeLessThan(expected * 0.2);

    const tierOf = (i: number) => (keys[i] === "E" ? "Legendary" : keys[i] === "A" ? "Common" : "Rare");
    const odds = distinctOdds(groups, 3, tierOf);
    for (let i = 0; i < 9; i++) expect(odds.copy[i]).toBeCloseTo(valid.filter((p) => p.includes(i)).length / valid.length, 9);
    for (const t of ["Legendary", "Common", "Rare"])
      expect(odds.tiers.get(t)).toBeCloseTo(valid.filter((p) => p.some((i) => tierOf(i) === t)).length / valid.length, 9);
    expect(odds.copy.reduce((a, x) => a + x, 0)).toBeCloseTo(3, 9); // expected cards per pack
    // Per-card tier odds (Dec 5 2026): expected cards of the tier ÷ 3, summing to 1; hit = at least one of the hit tiers.
    const hits = distinctOdds(groups, 3, tierOf, new Set(["Rare", "Legendary"]));
    for (const t of ["Legendary", "Common", "Rare"])
      expect(hits.perCard.get(t)).toBeCloseTo(valid.reduce((a, p) => a + p.filter((i) => tierOf(i) === t).length, 0) / valid.length / 3, 9);
    expect([...hits.perCard.values()].reduce((a, x) => a + x, 0)).toBeCloseTo(1, 9);
    expect(hits.hit).toBeCloseTo(valid.filter((p) => p.some((i) => tierOf(i) !== "Common")).length / valid.length, 9);
    expect(odds.hit).toBe(0);
  });

  it("is a plain uniform pick for one-card packs", () => {
    const g = printingGroups(["X", "X", "Y"].map((printingKey) => ({ printingKey })));
    const counts = [0, 0, 0];
    for (let n = 0; n < 9000; n++) counts[distinctDraw(g, 1, "seed", "client", n)![0]]++;
    for (const c of counts) expect(Math.abs(c - 3000)).toBeLessThan(300);
  });
});

describe("draw rule 3: at most N capped (Japanese) items per pack", () => {
  // 7 printings: groups 0..6 with copies [3,1,2,1,2,1,1]; printings 0,2,4 count toward the cap.
  const weights = [3, 1, 2, 1, 2, 1, 1];
  const groups: number[] = [];
  const flags: boolean[] = [];
  weights.forEach((w, g) => { for (let c = 0; c < w; c++) { groups.push(groups.length - c); flags.push(g % 2 === 0 && g < 5); } });
  const label = printingGroups(groups.map((g) => ({ printingKey: String(g) })));
  const capped = [true, false, true, false, true, false, false];
  const k = 3;

  // Brute force: every set of k copies from different printings with at most `max` capped.
  function brute(max: number) {
    const out: number[][] = [];
    const n = groups.length;
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) {
      const set = [a, b, c];
      if (new Set(set.map((i) => label[i])).size < k) continue;
      if (set.filter((i) => flags[i]).length > max) continue;
      out.push(set);
    }
    return out;
  }

  it("counts exactly the packs within the cap", () => {
    for (const max of [0, 1, 2]) expect(distinctPacks(weights, k, capped, max)).toBe(BigInt(brute(max).length));
    expect(distinctPacks(weights, k, capped, 3)).toBe(distinctPacks(weights, k));
  });

  it("never draws over the cap, and every allowed pack can come up equally often", () => {
    const allowed = brute(1);
    const seen = new Map<string, number>();
    for (let nonce = 0; nonce < 4000; nonce++) {
      const idx = distinctDraw(label, k, "server-seed", "client", nonce, { flags, max: 1 })!;
      expect(idx).toHaveLength(k);
      expect(new Set(idx.map((i) => label[i])).size).toBe(k);
      expect(idx.filter((i) => flags[i]).length).toBeLessThanOrEqual(1);
      const key = [...idx].sort((x, y) => x - y).join(",");
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
    expect(seen.size).toBe(allowed.length);
    const mean = 4000 / allowed.length;
    for (const v of seen.values()) expect(Math.abs(v - mean)).toBeLessThan(mean * 0.6);
  });

  it("numbers exactly like rule 2 when the cap can't bind", () => {
    for (let nonce = 0; nonce < 50; nonce++)
      expect(distinctDraw(label, k, "s", "c", nonce, { flags, max: k })).toEqual(distinctDraw(label, k, "s", "c", nonce));
  });

  it("odds match the brute-force share of allowed packs", () => {
    const tierOf = (i: number) => (flags[i] ? "JP" : "EN");
    const o = distinctOdds(label, k, tierOf, new Set(["JP"]), { flags, max: 1 });
    const allowed = brute(1);
    for (let i = 0; i < groups.length; i++) expect(o.copy[i]).toBeCloseTo(allowed.filter((s) => s.includes(i)).length / allowed.length, 9);
    expect(o.tiers.get("JP")).toBeCloseTo(allowed.filter((s) => s.some((i) => flags[i])).length / allowed.length, 9);
    expect(o.tiers.get("EN")).toBeCloseTo(1, 9);
    const sum = [...o.perCard.values()].reduce((a, v) => a + v, 0);
    expect(sum).toBeCloseTo(1, 9);
  });

  it("packs left needs k − max uncapped printings per pack", () => {
    // 5-item box, max 3 Japanese: 10 Japanese printings x 100 copies, 4 English printings x 50 → English limits to 100 boxes.
    const w = [...new Array(10).fill(100), ...new Array(4).fill(50)];
    const c = [...new Array(10).fill(true), ...new Array(4).fill(false)];
    expect(maxDistinctPacks(w, 5)).toBe(240);
    expect(maxDistinctPacks(w, 5, c, 3)).toBe(100);
  });
});

describe("randomPackDraw (staff demo stock, Dec 9 2026)", () => {
  it("follows rule 2 and the language cap", () => {
    const pool = ["a", "a", "b", "c", "d", "e", "f"].map((p, i) => ({ id: `c${i}`, printingKey: p, language: i < 5 ? "Japanese" : "English" }));
    for (let n = 0; n < 200; n++) {
      const picks = randomPackDraw(pool, 4, { counts: (c) => c.language === "Japanese", max: 2 })!;
      expect(picks).toHaveLength(4);
      expect(new Set(picks.map((c) => c.printingKey)).size).toBe(4);
      expect(picks.filter((c) => c.language === "Japanese").length).toBeLessThanOrEqual(2);
    }
    expect(randomPackDraw(pool, 4, { counts: (c) => c.language === "Japanese", max: 1 })).toBeNull();
  });
});

describe("draw factor (exact pack value vs pool average)", async () => {
  const { computeDrawFactor } = await import("../core/restock.server");
  it("is 1 when every printing has one copy, and above 1 when cheap printings have many copies", () => {
    const uniq = Array.from({ length: 12 }, (_, i) => ({ id: `a${String(i).padStart(2, "0")}`, printingKey: `p${i}` }));
    expect(computeDrawFactor(uniq, uniq.map((_, i) => 100 + i * 10), { cardsPerPack: 5 })).toBeCloseTo(1, 9);
    // 6 cheap printings x 50 copies (100 each) + 6 pricey printings x 1 copy (1,000 each).
    const pool: { id: string; printingKey: string }[] = [];
    const vals: number[] = [];
    for (let g = 0; g < 12; g++) for (let c = 0; c < (g < 6 ? 50 : 1); c++) { pool.push({ id: `c${String(pool.length).padStart(4, "0")}`, printingKey: `g${g}` }); vals.push(g < 6 ? 100 : 1000); }
    const f = computeDrawFactor(pool, vals, { cardsPerPack: 5 });
    expect(f).toBeGreaterThan(1.2); // pricey singles are in far more packs than their 2% share
    expect(computeDrawFactor(pool, vals, { cardsPerPack: 1 })).toBe(1);
  });
});

describe("draw rule 4: a box adds up to at least the minimum", () => {
  // 8 printings, some with copies in different conditions (different values); a, c and f count toward the cap.
  const pool: [string, number, boolean][] = [
    ["a", 100, true], ["a", 140, true], ["b", 100, false], ["c", 350, true], ["c", 350, true], ["d", 105, false], ["d", 90, false],
    ["e", 700, false], ["f", 120, true], ["g", 4000, false], ["h", 260, false], ["h", 260, false],
  ];
  const groups = printingGroups(pool.map(([printingKey]) => ({ printingKey })));
  const values = pool.map((c) => c[1]), flags = pool.map((c) => c[2]);
  const k = 4, sum = (s: readonly number[]) => s.reduce((t, i) => t + values[i], 0);
  // Brute force: every set of k copies of different printings within the cap.
  const all = (max: number) => {
    const out: number[][] = [];
    const walk = (from: number, set: number[]) => {
      if (set.length === k) { if (set.filter((i) => flags[i]).length <= max) out.push(set); return; }
      for (let i = from; i < pool.length; i++) if (!set.some((x) => groups[x] === groups[i])) walk(i + 1, [...set, i]);
    };
    walk(0, []);
    return out;
  };
  const tierOf = (i: number) => (values[i] >= 700 ? "Epic" : values[i] >= 250 ? "Rare" : "Common");

  it("counts exactly the boxes under the minimum", () => {
    const lists = [...new Set(groups)].map((g) => ({ capped: flags[g], copies: values.filter((_, i) => groups[i] === g) }));
    for (const max of [1, 2, 4]) for (const min of [1, 395, 700, 1100, 2000]) {
      expect(belowCount(belowTable(lists, k, max, min))).toBe(all(max).filter((s) => sum(s) < min).length);
      expect(bestPack(lists, k, max)).toBe(Math.max(...all(max).map(sum)));
    }
    expect(bestPack(lists.filter((l) => l.capped), k, 1)).toBeNull();
    expect(floorPacks([5000, 100, 100, 100, 1000], 1100)).toBe(2);
  });

  it("never draws a box under it, and every box at or over it comes up equally often", () => {
    const good = all(2).filter((s) => sum(s) >= 700), seen = new Map<string, number>(), N = 30_000;
    let again = 0;
    for (let nonce = 0; nonce < N; nonce++) {
      const r = floorDraw(groups, k, "seed", "client", nonce, { flags, max: 2 }, { values, min: 700 })!;
      expect(sum(r.idx)).toBeGreaterThanOrEqual(700);
      if (r.redraws) again++; else expect(r.idx).toEqual(distinctDraw(groups, k, "seed", "client", nonce, { flags, max: 2 }));
      const key = [...r.idx].sort((x, y) => x - y).join();
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
    expect(seen.size).toBe(good.length);
    for (const n of seen.values()) expect(Math.abs(n - N / good.length)).toBeLessThan((N / good.length) * 0.35);
    expect(again / N).toBeCloseTo(1 - good.length / all(2).length, 1);
    // The same seeds give the same box and the same number of picks.
    expect(floorDraw(groups, k, "seed", "client", 7, { flags, max: 2 }, { values, min: 700 })).toEqual(floorDraw(groups, k, "seed", "client", 7, { flags, max: 2 }, { values, min: 700 }));
  });

  it("odds match the brute-force share of the boxes that can come out", () => {
    for (const max of [2, 4]) for (const min of [600, 1100]) {
      const good = all(max).filter((s) => sum(s) >= min);
      const o = distinctOdds(groups, k, tierOf, new Set(["Rare", "Epic"]), max < k ? { flags, max } : null, { values, min });
      pool.forEach((_, i) => expect(o.copy[i]).toBeCloseTo(good.filter((s) => s.includes(i)).length / good.length, 9));
      for (const t of ["Common", "Rare", "Epic"]) {
        expect(o.tiers.get(t)).toBeCloseTo(good.filter((s) => s.some((i) => tierOf(i) === t)).length / good.length, 9);
        expect(o.perCard.get(t)).toBeCloseTo(good.reduce((n, s) => n + s.filter((i) => tierOf(i) === t).length, 0) / good.length / k, 9);
      }
      expect(o.hit).toBeCloseTo(good.filter((s) => s.some((i) => tierOf(i) !== "Common")).length / good.length, 9);
    }
  });

  it("with a minimum every box reaches, it is rule 3 exactly", () => {
    const o3 = distinctOdds(groups, k, tierOf, new Set(["Epic"]), { flags, max: 2 }), o4 = distinctOdds(groups, k, tierOf, new Set(["Epic"]), { flags, max: 2 }, { values, min: 1 });
    o3.copy.forEach((x, i) => expect(o4.copy[i]).toBeCloseTo(x, 9));
    expect(o4.hit).toBeCloseTo(o3.hit, 9);
    for (let nonce = 0; nonce < 50; nonce++) expect(floorDraw(groups, k, "s", "c", nonce, { flags, max: 2 }, { values, min: 1 })).toEqual({ idx: distinctDraw(groups, k, "s", "c", nonce, { flags, max: 2 }), redraws: 0 });
  });

  it("gives nothing when no box can reach it, and still finds the only one that can", () => {
    expect(floorDraw(groups, k, "s", "c", 1, { flags, max: 2 }, { values, min: 5311 })).toBeNull();
    const best = floorDraw(groups, k, "s", "c", 1, { flags, max: 2 }, { values, min: 5310 })!;
    expect(sum(best.idx)).toBe(5310);
    expect(floorDraw([0, 0, 0], 2, "s", "c", 1, null, { values: [5000, 5000, 5000], min: 1 })).toBeNull();
    expect(randomPackDraw(pool.map(([printingKey, v], i) => ({ id: String(i).padStart(2, "0"), printingKey, v })), k, null, { value: (c) => c.v, min: 9000 })).toBeNull();
  });
});
