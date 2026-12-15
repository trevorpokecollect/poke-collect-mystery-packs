import { describe, expect, it } from "vitest";
import { packCards, packState, unpackCards } from "./packed-state";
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
