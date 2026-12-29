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
  runInContext(`const MADNESS="madness-box", site=()=>true, retailAmount=c=>c.retailBits, poolValue=c=>c.priceBits;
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

  it("shows a shared card on the pack where it is the higher tier, even when it lives in the other pack (Crown and Chase, Dec 29 2026)", () => {
    const own = (id: string, bits: number, tier: string) => card(id, bits, { tier });
    const chase = pack("chase", 6000, [own("Gastly", 50000, "Mythic"), own("Pikachu ex", 30925, "Legendary"), own("Charizard EX", 25050, "Legendary"), own("Leafeon ex", 23550, "Legendary"), own("Charizard V", 23200, "Legendary")], { blend: { sources: ["gold"] } });
    const gold = pack("gold", 3500, [own("Umbreon ex", 40500, "Mythic"), own("Magmortar", 17886, "Legendary"), own("Eevee ex", 14500, "Legendary"), own("Gardevoir", 13925, "Legendary")]);
    const crown = pack("crown", 2500, [own("Umbreon ex", 40500, "Mythic"), own("Pikachu ex", 30925, "Mythic"), own("Charizard EX", 25050, "Mythic"), own("Magmortar", 17886, "Legendary"), own("Snorlax", 13750, "Legendary")], { blend: { sources: ["chase", "gold"] } });
    for (const order of [[chase, gold, crown], [crown, gold, chase]]) {
      const shown = Object.fromEntries(tiles(order).map((names, i) => [order[i].id, names]));
      expect(shown).toEqual({ chase: ["Gastly", "Leafeon ex", "Charizard V"], gold: ["Umbreon ex", "Magmortar", "Eevee ex"], crown: ["Pikachu ex", "Charizard EX", "Snorlax"] });
    }
  });

  it("shows two sealed boxes from one set, and a box next to its own packs (Box Hunt, Dec 29 2026)", () => {
    const sealed = (name: string, bits: number, catalogId: string, set: string) => card(name, bits, { kind: "sealed", number: "Sealed", printing: "Sealed", set, catalogId });
    expect(tiles([pack("booster-box", 3750, [
      sealed("30th Celebration Ultra-Premium Collection [Day]", 33795, "704190", "ME: 30th Celebration"), sealed("30th Celebration Ultra-Premium Collection [Night]", 37795, "704191", "ME: 30th Celebration"),
      sealed("Aura Seeker Booster Box", 7395, "735156", "M7: Aura Seeker"), sealed("Aura Seeker Booster Pack", 695, "735157", "M7: Aura Seeker"),
    ])])[0]).toEqual(["30th Celebration Ultra-Premium Collection [Night]", "30th Celebration Ultra-Premium Collection [Day]", "Aura Seeker Booster Box"]);
  });
});

// Slab photos on small tiles (Trevor, Dec 24 2026: "its loading images slowly" while scrolling).
describe("slab photo sizes on tiles", () => {
  const src = read("cardbit-storefront.js");
  const ctx = createContext({}) as Record<string, unknown>;
  runInContext(`const esc=s=>String(s), icon=()=>'', safeImage=u=>u||'', artURL=c=>c.image;
    ${src.slice(src.indexOf("  function smallArt("), src.indexOf("  function cardBuyback("))}
    ${src.slice(src.indexOf("  function scanError("), src.indexOf("  function scanError(") + src.slice(src.indexOf("  function scanError(")).indexOf("\n  }\n") + 4)}
    this.tile=image=>miniature({image}, CHASE_TILE); this.scanError=scanError;`, ctx);
  const tile = ctx.tile as (image: string) => string;

  it("offers the 220 px photo next to the full one, which stays the picture's own address", () => {
    const html = tile("/media/slab/cmabc123def456/v3/still.webp");
    expect(html).toContain('srcset="/media/slab/cmabc123def456/v3/still-220.webp 220w, /media/slab/cmabc123def456/v3/still.webp 411w"');
    expect(html).toContain(' src="/media/slab/cmabc123def456/v3/still.webp"');
    expect(html).toContain('sizes="(max-width:440px) 73px');
  });

  it("leaves every other picture as it was", () => {
    for (const image of ["https://product-images.tcgplayer.com/fit-in/1000x1000/123.jpg", "/media/slab/cmabc123def456/v3/still.png", "/media/slab/cmabc123def456/v3/front.jpg", "https://cards.example/a.webp"])
      expect(tile(image)).not.toContain("srcset");
  });

  it("goes back to the full photo when the small one can't load, and removes the picture only after that fails too", () => {
    const attrs = new Set(["srcset"]);
    let removed = false;
    const image = { dataset: {}, matches: (s: string) => s.split(",").some((x) => x.trim() === ".cb-mini-scan img" || (x.trim() === ".cb-mini-scan img[srcset]" && attrs.has("srcset"))),
      removeAttribute: (n: string) => attrs.delete(n), remove: () => { removed = true; } };
    const fail = () => (ctx.scanError as (e: unknown) => void)({ target: image });
    fail();
    expect([attrs.has("srcset"), removed]).toEqual([false, false]);
    fail();
    expect(removed).toBe(true);
  });

  // The timed chases' bar (Dec 26 2026): seven slabs loaded in full on Home and Shop Packs.
  it("does the same for both kinds of picture in the chase bar", () => {
    const bar = src.slice(src.indexOf("const cycle=pics.length===2"), src.indexOf('<section class="cbi-bar cbi-topup cbi-frenzy"'));
    expect(bar).toContain("slabSizes(u,BAR_ART)");
    expect(bar).toContain("slabSizes(safeImage(c.image),BAR_TILE)");
    expect(src).toContain(".cbi-frenzy img[srcset]'");
  });

  // Monday Madness (Trevor, Dec 28 2026) draws from every pack: its banner showed a 10,697 card first while the box held
  // Gold's 40,500 slab. It shows its own biggest hits, and the packs keep theirs.
  it("Monday Madness shows its real biggest hits, and takes none off the packs", () => {
    const umbreon = card("Umbreon ex", 40500, { kind: "slab" }), abra = card("Abra", 10697, { kind: "slab" });
    const [gold, crown, box] = tiles([
      pack("gold", 3500, [umbreon, card("Charmander", 18250)]),
      pack("crown", 2500, [abra, card("Espeon V", 22275)]),
      pack("madness-box", 3500, [umbreon, abra, card("Gumshoos", 6500)], { blend: { sources: ["gold", "crown"] } }),
    ]);
    expect(box).toEqual(["Umbreon ex", "Abra", "Gumshoos"]);
    expect(gold).toEqual(["Umbreon ex", "Charmander"]);
    expect(crown).toEqual(["Espeon V", "Abra"]);
  });
});
