import { describe, expect, it } from "vitest";
import { gradeText, pickNew, shortName } from "./big-restock.server";

const card = (id: string, name: string, priceBits: number, o = {}) => ({ id, name, priceBits, image: `/${id}.webp`, kind: "card", ...o });
const pack = (id: string, cards: ReturnType<typeof card>[], o = {}) => ({ id, remaining: 10, cards, ...o });

describe("Massive Restock banner", () => {
  it("says names and grades the way people do", () => {
    expect(shortName("Zapdos ex - 202/165")).toBe("Zapdos ex");
    expect(shortName("Mewtwo & Mew GX - SM191")).toBe("Mewtwo & Mew GX");
    expect(shortName("Blastoise & Piplup GX (Alternate Full Art)")).toBe("Blastoise & Piplup GX");
    expect(shortName("Ho-Oh - Legendary")).toBe("Ho-Oh - Legendary");
    expect(gradeText("CGC", "10 Pristine")).toBe("CGC Pristine 10");
    expect(gradeText("PSA", "10")).toBe("PSA 10");
  });
  it("shows only new cards that are in a pack on sale, dearest first", () => {
    const packs = [pack("chase", [card("a", "A", 500), card("old", "Old", 9000)]), pack("gold", [card("b", "B", 700, { kind: "slab", grader: "PSA", grade: "10" })]), pack("empty", [card("c", "C", 999)], { remaining: 0 }), pack("test", [card("d", "D", 999)], { staffTest: true }), pack("box", [card("e", "E", 999, { kind: "sealed" })])];
    const out = pickNew(packs, new Set(["a", "b", "c", "d", "e"]));
    expect(out.map((c) => c.id)).toEqual(["b", "a"]);
    expect(out[0]).toMatchObject({ slab: true, grade: "PSA 10", packId: "gold" });
  });
  it("drops a pulled card and brings in the next one", () => {
    const all = Array.from({ length: 8 }, (_, i) => card(`c${i}`, `Card ${"abcdefgh"[i]}`, 800 - i));
    const ids = new Set(all.map((c) => c.id));
    expect(pickNew([pack("p", all)], ids).map((c) => c.id)).toEqual(["c0", "c1", "c2", "c3", "c4", "c5"]);
    expect(pickNew([pack("p", all.slice(1))], ids).map((c) => c.id)).toEqual(["c1", "c2", "c3", "c4", "c5", "c6"]);
  });
  it("shows a shared or repeated card once, linked to its own pack", () => {
    const x = card("x", "X", 900, { editionId: "gold" });
    const out = pickNew([pack("chase", [x]), pack("gold", [x, card("y", "X (Secret)", 800)])], new Set(["x", "y"]));
    expect(out).toHaveLength(1);
    expect(out[0].packId).toBe("gold");
  });
});
