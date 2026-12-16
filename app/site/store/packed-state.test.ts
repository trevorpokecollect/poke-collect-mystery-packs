import { describe, expect, it } from "vitest";
import { heldPools, packCards, packFor, packState, unpackCards } from "./packed-state";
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

  it("unchanged pools come back as {same: 1}; changed or unknown ones in full", () => {
    const other = [card("d1", "Other", 1)];
    const state = { site: true, packs: [{ id: "box", cards }, { id: "two", cards: other }] };
    const first = packState(state) as unknown as { packs: { cardsPacked: { t: string } }[] };
    const t = first.packs[0].cardsPacked.t;
    expect(t).toMatch(/^[A-Za-z0-9_-]{16}$/);
    const req = (have: string) => new Request("https://x/api/store/state?packed=1", { headers: { "X-Cb-Have": have } });
    const out = packFor(req(`box:${t},two:AAAAAAAAAAAAAAAA`), state) as unknown as { packs: { cardsPacked: Record<string, unknown> }[] };
    expect(out.packs[0].cardsPacked).toEqual({ v: 1, t, same: 1 });
    expect(out.packs[1].cardsPacked.groups).toBeDefined();
    // a changed pool gets a new tag and is sent in full
    const changed = packState({ packs: [{ id: "box", cards: [...cards, card("c5", "Box C", 0.5)] }] }, heldPools(req(`box:${t}`))) as unknown as { packs: { cardsPacked: Record<string, unknown> }[] };
    expect(changed.packs[0].cardsPacked.same).toBeUndefined();
    expect(changed.packs[0].cardsPacked.t).not.toBe(t);
    // without ?packed=1 nothing changes; junk headers are ignored
    expect(packFor(new Request("https://x/api/store/state", { headers: { "X-Cb-Have": `box:${t}` } }), state)).toBe(state);
    expect(heldPools(req("nonsense, :x, box:short"))).toBeNull();
  });

  it("the storefront fills {same: 1} pools back from what it holds (cardbit-site-store.js)", () => {
    const src = readFileSync("public/site/js/cardbit-site-store.js", "utf8");
    const body = src.slice(src.indexOf("function unpackCards(p)"), src.indexOf("  async function call("));
    const shapeAt = body.indexOf("  function shape(state)");
    const fns = new Function(body.slice(0, shapeAt) + "; return { unpackCards, rememberPools, fillPools, haveHeader, heldPools };")() as Record<string, (...a: unknown[]) => unknown> & { heldPools: Map<string, unknown> };
    const pack = { id: "box", title: "Box", cards, cardIds: cards.map((c) => c.id), remaining: 3 };
    const full = packState({ packs: [pack] }) as unknown as { packs: { cardsPacked: { t: string } }[] };
    fns.rememberPools(JSON.parse(JSON.stringify(full)));
    const t = full.packs[0].cardsPacked.t;
    expect(fns.haveHeader()).toBe(`box:${t}`);
    const reply = packFor(new Request("https://x/s?packed=1", { headers: { "X-Cb-Have": fns.haveHeader() as string } }), { packs: [pack] }) as unknown as { packs: unknown[] };
    const parsed = JSON.parse(JSON.stringify(reply));
    expect(JSON.stringify(parsed).length).toBeLessThan(200);
    expect(fns.fillPools(parsed)).toBe(true);
    expect(fns.unpackCards(parsed.packs[0])).toEqual(pack);
    // a pool it doesn't hold can't be filled
    expect(fns.fillPools({ packs: [{ id: "nope", cardsPacked: { v: 1, t, same: 1 } }] })).toBe(false);
  });
});
