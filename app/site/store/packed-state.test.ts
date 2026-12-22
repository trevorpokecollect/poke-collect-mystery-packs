import { describe, expect, it } from "vitest";
import { keepsCatalog, packCards, packState, packStateShared, packedVersion, stateFor, unpackCards, unpackShared, withoutCatalog } from "./packed-state";
import { readFileSync } from "node:fs";

const card = (id: string, name: string, chance: number, extra: Record<string, unknown> = {}) => ({ id, name, set: "S", photos: ["a", "b"], remaining: 1, chanceInPack: chance, sameCard: name.slice(0, 3), ...extra });

describe("packed pack cards", () => {
  const cards = [card("c1", "Box A", 0.1), card("c2", "Box B", 0.2), card("c3", "Box A", 0.3), card("c4", "Box A", 0.4, { tier: "Rare" })];

  it("sends each distinct body once and round-trips exactly, in order", () => {
    const p = packCards(cards);
    expect(p.groups).toHaveLength(3);
    expect(p.order).toEqual([0, 1, 0, 2]);
    expect(unpackCards(p)).toEqual(cards);
  });

  it("drops cardIds only when it is the cards' ids, never changes the shared input", () => {
    const state = { site: true, packs: [{ id: "box", cards, cardIds: cards.map((c) => c.id) }, { id: "odd", cards: cards.slice(0, 1), cardIds: ["x"] }, { id: "none" }] };
    const before = JSON.stringify(state);
    const out = packState(state) as unknown as { packs: Record<string, unknown>[] };
    expect(JSON.stringify(state)).toBe(before);
    expect(out.packs[0].cards).toBeUndefined();
    expect(out.packs[0].cardIds).toBeUndefined();
    expect(out.packs[0].cardIdsFromCards).toBe(true);
    expect(out.packs[1].cardIds).toEqual(["x"]);
    expect(out.packs[1].cardIdsFromCards).toBe(false);
    expect(out.packs[2]).toEqual({ id: "none" });
  });

  it("the storefront's expansion (cardbit-site-store.js) gives back the same packs", () => {
    const src = readFileSync("public/site/js/cardbit-site-store.js", "utf8");
    const body = src.slice(src.indexOf("function unpackCards(p)"), src.indexOf("const stateEndpoint"));
    const unpack = new Function(body + "; return unpackCards;")() as (p: unknown) => Record<string, unknown>;
    const pack = { id: "box", title: "Box", cards, cardIds: cards.map((c) => c.id), remaining: 3 };
    const packed = (packState({ packs: [pack] }) as unknown as { packs: unknown[] }).packs[0];
    expect(unpack(packed)).toEqual(pack);
    expect(JSON.stringify(packed).length).toBeLessThan(JSON.stringify(pack).length);
  });
});

describe("shared card bodies across packs (v2, Dec 18 2026: Crown + Sapphire page weight)", () => {
  // Gold and Crown list the same copy g1 with different tiers (each pack's own cutoffs); w1 only in Wildcard.
  const gold = [card("g1", "Umbreon", 0.5, { tier: "Legendary" }), card("g2", "Pikachu", 0.5, { tier: "Rare" })];
  const crown = [card("g1", "Umbreon", 0.3, { tier: "Epic" }), card("c1", "Mew", 0.7, { tier: "Mythic" })];
  const wild = [card("w1", "Eevee", 1)];
  const state = { site: true, packs: [{ id: "gold", cards: gold, cardIds: gold.map((c) => c.id) }, { id: "crown", cards: crown, cardIds: crown.map((c) => c.id) }, { id: "wildcard", cards: wild }, { id: "none" }] };

  it("sends each body once for all packs and keeps each pack's own tier", () => {
    const before = JSON.stringify(state);
    const out = packStateShared(state) as unknown as { packs: Record<string, unknown>[]; cardBodies: unknown[] };
    expect(JSON.stringify(state)).toBe(before);
    expect(out.cardBodies).toHaveLength(4); // Umbreon once, not twice
    expect(unpackShared(out.cardBodies as never, out.packs[0].cardsShared as never)).toEqual(gold);
    expect(unpackShared(out.cardBodies as never, out.packs[1].cardsShared as never)).toEqual(crown);
    expect(unpackShared(out.cardBodies as never, out.packs[2].cardsShared as never)).toEqual(wild);
    expect(out.packs[3]).toEqual({ id: "none" });
  });

  it("the storefront's v2 expansion (cardbit-site-store.js) gives back the same packs, and is smaller than v1", () => {
    const src = readFileSync("public/site/js/cardbit-site-store.js", "utf8");
    const body = src.slice(src.indexOf("function unpackShared(bodies, p)"), src.indexOf("const stateEndpoint"));
    const unpack = new Function(body + "; return unpackShared;")() as (b: unknown, p: unknown) => Record<string, unknown>;
    const out = packStateShared(state) as unknown as { packs: unknown[]; cardBodies: unknown[] };
    expect(out.packs.map((p) => unpack(out.cardBodies, p))).toEqual(state.packs);
    // A blend pack listing a source's whole pool: v2 adds only ids/chances/tiers for it.
    const big = Array.from({ length: 200 }, (_, i) => card("x" + i, "Card " + i, 0.005, { tier: "Rare", image: "https://img.example/" + i + ".webp" }));
    const two = { packs: [{ id: "src", cards: big }, { id: "blend", cards: big.map((c) => ({ ...c, tier: "Common" })) }] };
    expect(JSON.stringify(packStateShared(two)).length).toBeLessThan(JSON.stringify(packState(two)).length * 0.65);
  });

  it("?packed=2 gets v2, ?packed=1 keeps v1 for pages open from before the deploy", () => {
    const r = (q: string) => new Request("https://cardbit.com/api/store/state" + q);
    expect(packedVersion(r("?packed=2"))).toBe(2);
    expect(packedVersion(r("?packed=1"))).toBe(1);
    expect(packedVersion(r(""))).toBe(0);
    expect((stateFor(r("?packed=1"), state) as unknown as { packs: Record<string, unknown>[] }).packs[0].cardsPacked).toBeTruthy();
    expect((stateFor(r(""), state))).toBe(state);
  });

  it("?packed=3 leaves the shop out only for actions that never change Card Shop singles", () => {
    const r = (q: string) => new Request("https://cardbit.com/api/store/action" + q);
    for (const a of ["open", "open-many", "reveal", "welcome-open", "buyback", "buyback-many"]) expect(keepsCatalog(r("?packed=3"), a, {})).toBe(true);
    for (const a of ["buy", "exchange", "ship", "ship-group", undefined]) expect(keepsCatalog(r("?packed=3"), a, {})).toBe(false);
    expect(keepsCatalog(r("?packed=2"), "open", {})).toBe(false);
    expect(keepsCatalog(r("?packed=3"), "open", { SITE_KEEP_CATALOG: "off" })).toBe(false);
    expect(packedVersion(r("?packed=3"))).toBe(2); // everything else on a new page still gets the shared-body shape
    expect(withoutCatalog({ site: true, account: { id: "a" }, packs: [1], singles: [2] })).toEqual({ site: true, account: { id: "a" }, packs: null, singles: null, catalogKept: true });
  });
});
