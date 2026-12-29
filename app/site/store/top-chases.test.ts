import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { chaseName, chasePicture, topChases, type ChaseCard, type ChasePack } from "./top-chases";

// The pack tiles' own code (public/site/assets/cardbit-storefront.js), run on the same packs.
const read = (file: string) => readFileSync(new URL(`../../../public/site/assets/${file}`, import.meta.url), "utf8");
function tiles(packs: ChasePack[]) {
  const src = read("cardbit-storefront.js"), window: Record<string, unknown> = {};
  const ctx = createContext({ window, globalThis: window, state: { packs } }) as Record<string, unknown>;
  runInContext(read("cardbit-collector-rules.js"), ctx);
  runInContext(`const MADNESS="madness-box", site=()=>true, retailAmount=c=>c.retailBits, poolValue=c=>c.priceBits;
    ${src.slice(src.indexOf("  function ownChases("), src.indexOf("  function shortName("))}
    this.ids=p=>chaseCards(p).map(x=>x.card.id);`, ctx);
  return packs.map((p) => (ctx.ids as (p: ChasePack) => string[])(p));
}
let seed = 7;
const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
function card(id: string, printing: number, bits: number, extra: Partial<ChaseCard> = {}) {
  // printingKey and sameCard name the same printing here, so both sides group the same way.
  const key = JSON.stringify(["english", "test", String(printing), "holofoil"]);
  return { id, name: `Card ${printing}`, number: String(printing), set: "Test", printing: "Holofoil", language: "English", kind: "card", image: "x", appeal: 1, remaining: 1, priceBits: bits, retailBits: bits, sameCard: key, ...extra };
}

describe("top chases outside the storefront", () => {
  it("are the ones on the pack tiles, for any pools", () => {
    for (let round = 0; round < 60; round++) {
      const packs: ChasePack[] = Array.from({ length: 6 }, (_, p) => ({
        id: p === 5 ? "madness-box" : `p${p}`, priceBits: [350, 1000, 2500, 3500, 6500][rnd(5)], remaining: rnd(9) ? 5 : 0,
        blend: p === 4 ? { sources: ["p0", "p1"] } : p === 3 ? { sources: ["p2", "p4"] } : p === 2 ? { sources: ["p3"] } : p === 5 ? { sources: ["p0", "p1", "p2", "p3", "p4"] } : null,
        cards: Array.from({ length: 2 + rnd(12) }, (_, i) => { const n = rnd(18); return card(`${p}-${i}`, n, 200 + n * 250 + rnd(3) * 100, { appeal: n % 7 === 0 ? 0 : 1 + (n % 2), tier: ["Epic", "Legendary", "Mythic"][rnd(3)], kind: n % 5 === 0 ? "slab" : "card", remaining: rnd(10) ? 1 : 0 }); }),
      }));
      const mine = topChases(packs);
      expect(packs.map((p) => mine.get(p.id)!.map((c) => c.id))).toEqual(tiles(packs));
    }
  });
  it("reads the name without its number, and asks our own route for a sharp picture", () => {
    expect(["Sylveon - 070/SV-P", "Blaziken - 192/182", "Lucario & Melmetal GX (Secret)", "Espeon V (Alternate Full Art)", "Shining Celebi", "Piplup - 042", "Charizard V - SWSH050", "Ho-Oh ex", "Pikachu & Zekrom GX - SM248", "Garchomp C LV.X"].map(chaseName))
      .toEqual(["Sylveon", "Blaziken", "Lucario & Melmetal GX", "Espeon V", "Shining Celebi", "Piplup", "Charizard V", "Ho-Oh ex", "Pikachu & Zekrom GX", "Garchomp C LV.X"]);
    expect(chasePicture("https://product-images.tcgplayer.com/fit-in/400x400/246689.jpg")).toBe("/api/card-image?w=400&u=https%3A%2F%2Fproduct-images.tcgplayer.com%2Ffit-in%2F1000x1000%2F246689.jpg");
    expect(chasePicture("/media/slab/x/v1/still.webp")).toBe("/media/slab/x/v1/still.webp");
  });
});
