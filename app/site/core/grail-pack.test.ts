import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { floorLadder, tierMix } from "../store/tiers";

// Grail Pack (Trevor, Dec 10 2026): limited 6,500 Cardbit pack that replaces the Chase Pack Dec 11-25.
const sql = readFileSync(new URL("../../../prisma/migrations/20261211000000_site_grail_pack/migration.sql", import.meta.url), "utf8");

describe("Grail Pack seed", () => {
  it("seeds the pack inactive, limited to the end of Dec 25 CT, and set to end", () => {
    expect(sql).toMatch(/'grail','Grail Pack',6500,1,false/);
    expect(sql).toMatch(/TIMESTAMP '2026-12-26 06:00:00','Limited',true/);
    expect(sql).toMatch(/2600,97500,NULL/);
  });
  it("tier shares add to 100 and the floors rise", () => {
    const m = sql.match(/'(\[\{"name":"Common".*?\])'::jsonb,\s*(\d+),/s)!;
    const mix = JSON.parse(m[1]);
    expect(mix.reduce((s: number, t: { pct: number }) => s + t.pct, 0)).toBeCloseTo(100, 6);
    const ladder = floorLadder(tierMix(mix), Number(m[2]));
    expect(ladder).not.toBeNull();
    expect(ladder!.every((v, i) => i === 0 || v > ladder![i - 1])).toBe(true);
  });
});
