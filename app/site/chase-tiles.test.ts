import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

// Top Chases on the pack tiles (Trevor, Dec 23 2026: "Some of the packs aren't showing their real top chases in the top 3").
const read = (file: string) => readFileSync(new URL(`../../public/site/assets/${file}`, import.meta.url), "utf8");
type Card = Record<string, unknown>;
const card = (name: string, priceBits: number, extra: Card = {}): Card =>
  ({ id: name, name, number: name, set: "Test", printing: "Holofoil", language: "English", kind: "card", appeal: 1, tier: "Legendary", remaining: 1, retailBits: priceBits, priceBits, ...extra });
const pack = (id: string, priceBits: number, cards: Card[], extra: Card = {}): Card => ({ id, priceBits, remaining: cards.length, cards, ...extra });

function tiles(packs: Card[]) {
  const src = read("cardbit-storefront.js");
  const window: Record<string, unknown> = {};
  const ctx = createContext({ window, globalThis: window, state: { packs } }) as Record<string, unknown>;
  runInContext(read("cardbit-collector-rules.js"), ctx);
  runInContext(`const site=()=>true, retailAmount=c=>c.retailBits, poolValue=c=>c.priceBits;
    ${src.slice(src.indexOf("  function ownChases("), src.indexOf("  function shortName("))}
    this.names=p=>chaseCards(p).map(x=>x.card.name);`, ctx);
  return packs.map((p) => (ctx.names as (p: Card) => string[])(p));
}

describe("top chases on pack tiles", () => {
  it("shows the highest-value cards first, ahead of cheaper fan favorites and Mythic or Legendary tiers", () => {
    const [pixel] = tiles([pack("pixel", 400, [
      card("Pikachu & Zekrom GX", 1875, { appeal: 2 }), card("Arceus V", 1868, { appeal: 2 }), card("Maushold", 3175), card("Luxio", 3366, { tier: "Epic" }), card("Reshiram", 11350, { tier: "Mythic", appeal: 2 }),
    ])]);
    expect(pixel).toEqual(["Reshiram", "Luxio", "Maushold"]);
  });

  it("ranks slabs by value like any card, during a Slab Invasion too", () => {
    const cards = [card("Big Single", 9000), card("Small Slab", 3000, { kind: "slab", tier: "Mythic", appeal: 2 }), card("Mid Single", 5000), card("Next Single", 4000)];
    for (const slabInvasion of [null, { slabs: 1, chance: 0.1 }]) expect(tiles([pack("gold", 3500, cards, { slabInvasion })])[0]).toEqual(["Big Single", "Mid Single", "Next Single"]);
  });

  it("keeps LEGEND halves, BREAK and Energy cards out until nothing else is left, and shows one copy per printing", () => {
    const low = card("Raichu BREAK", 8000, { appeal: 0 });
    expect(tiles([pack("mystery", 1000, [low, card("A", 3000), card("A", 2500, { id: "a2" }), card("B", 2000), card("C", 1000)])])[0]).toEqual(["A", "B", "C"]);
    expect(tiles([pack("mystery", 1000, [low, card("A", 3000)])])[0]).toEqual(["A", "Raichu BREAK"]);
  });
});
