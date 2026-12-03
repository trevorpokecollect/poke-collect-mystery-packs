import { describe, expect, it } from "vitest";
import { packEnded, routeCard, type PoolState } from "./restock.server";

// Limited Chase Pack (Trevor, Dec 3 2026): a limited pack set to end stops selling and stops taking restocks.
describe("limited packs that end", () => {
  const now = new Date("2026-12-10T12:00:00Z");
  it("ends only when limitedEnds is on and the end time has passed", () => {
    expect(packEnded({ limitedEnds: true, limitedUntil: new Date("2026-12-10T11:59:00Z") }, now)).toBe(true);
    expect(packEnded({ limitedEnds: true, limitedUntil: new Date("2026-12-10T12:01:00Z") }, now)).toBe(false);
    expect(packEnded({ limitedEnds: false, limitedUntil: new Date("2026-12-01T00:00:00Z") }, now)).toBe(false);
    expect(packEnded({ limitedEnds: true, limitedUntil: null }, now)).toBe(false);
  });
  it("routing skips an ended pack", () => {
    const pack = {
      id: "chase", kind: "pack", priceBits: 9500, cardsPerPack: 1, targetEvPct: 100, evBandPct: 3, languages: null, eras: null, conditions: null,
      minValueBits: 3800, maxValueBits: 60000, typeCaps: null, limitedEnds: true, limitedUntil: new Date(Date.now() - 60_000),
    } as unknown as PoolState["pack"];
    const st: PoolState = { pack, cards: 0, retail: 0, top: 0, topTier: "Legendary" };
    const card = { language: "English", era: "Modern", setName: "Set", condition: "Near Mint" } as never;
    expect(routeCard(9000, card, [st], { build: true })).toBeNull();
    expect(routeCard(9000, card, [{ ...st, pack: { ...pack, limitedUntil: new Date(Date.now() + 86_400_000) } }], { build: true })).not.toBeNull();
  });
});
