import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { webcrypto } from "node:crypto";
import { distinctOdds, printingGroups } from "./fair.server";

// Demo Openings follow the live draw (Trevor, Dec 9 2026): the browser's pickSeriesSample must give every copy the
// same chance as the server's rule 2 / rule 3 draw (distinctOdds is the exact count the pack page shows).
const src = readFileSync(new URL("../../../public/site/assets/cardbit-storefront.js", import.meta.url), "utf8");
const body = src.slice(src.indexOf("  function pickSeriesSample("), src.indexOf("  // Keep read-only pool views current."));
(globalThis as unknown as { window: unknown }).window = { crypto: webcrypto };
type C = { id: string; sameCard: string; printingKey: string; language: string; remaining: number };
const pick = new Function(`${body};return pickSeriesSample;`)() as (cards: C[], size: number, max?: number | null) => C[];

const defs: [string, number, boolean][] = [["A", 3, true], ["B", 1, true], ["C", 2, true], ["D", 1, false], ["E", 2, false], ["F", 1, false]];
const pool: C[] = defs.flatMap(([k, n, jp], g) => Array.from({ length: n }, (_, i) => ({ id: `c${g}${i}`, sameCard: k, printingKey: k, language: jp ? "Japanese" : "English", remaining: 1 })));

describe("demo opening draw", () => {
  for (const [size, max] of [[1, null], [3, null], [3, 1], [4, 2], [5, 3]] as const) {
    it(`matches the server's chances (${size} cards, Japanese cap ${max ?? "none"})`, () => {
      const exact = distinctOdds(printingGroups(pool), size, () => "Common", new Set(), max == null ? null : { flags: pool.map((c) => c.language === "Japanese"), max }).copy;
      const N = 40_000, seen = new Map<string, number>();
      for (let n = 0; n < N; n++) {
        const out = pick(pool, size, max);
        expect(out).toHaveLength(size);
        expect(new Set(out.map((c) => c.sameCard)).size).toBe(size);
        if (max != null) expect(out.filter((c) => c.language === "Japanese").length).toBeLessThanOrEqual(max);
        for (const c of out) seen.set(c.id, (seen.get(c.id) ?? 0) + 1);
      }
      pool.forEach((c, i) => expect(Math.abs((seen.get(c.id) ?? 0) / N - exact[i])).toBeLessThan(0.012));
    });
  }
  it("returns no pack when no pack fits the rules", () => {
    expect(pick(pool, 5, 1)).toEqual([]);
    expect(pick(pool, 7, null)).toEqual([]);
  });
});
