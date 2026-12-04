import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { floorLadder, tierMix } from "../store/tiers";

// Collector Pack + Bit Pack (Trevor, Dec 3 2026): the seeded tier mixes must give tier-aware filling a full floor ladder.
const sql = readFileSync(new URL("../../../prisma/migrations/20261204060000_site_collector_bit_packs/migration.sql", import.meta.url), "utf8");
const mixes = [...sql.matchAll(/'(\[\{"name":"Common".*?\])'::jsonb,\s*(\d+),/gs)].map((m) => ({ mix: JSON.parse(m[1]), top: Number(m[2]) }));

describe("Collector and Bit pack seeds", () => {
  it("seeds both packs inactive", () => {
    expect(sql).toMatch(/'collector','Collector Pack',1500,1,false/);
    expect(sql).toMatch(/'bit','Bit Pack',250,1,false/);
    expect(mixes).toHaveLength(2);
  });
  it("tier shares add to 100 and the floors rise", () => {
    for (const { mix, top } of mixes) {
      expect(mix.reduce((s: number, t: { pct: number }) => s + t.pct, 0)).toBe(100);
      const ladder = floorLadder(tierMix(mix), top);
      expect(ladder).not.toBeNull();
      expect(ladder!.every((v, i) => i === 0 || v > ladder![i - 1])).toBe(true);
    }
  });
});
