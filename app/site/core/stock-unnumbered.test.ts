import { describe, expect, it } from "vitest";
import { printingKey, validateIntake } from "./stock.server";

// Japanese vintage cards have no collector number on TCGplayer (Trevor, Dec 9 2026).
const base = { eventKey: "site:abc", quantity: 1, title: "Charizard · Holofoil (Expansion Pack)", game: "pokemon-japan", setName: "Expansion Pack", number: "", name: "Charizard", finish: "Holofoil", language: "Japanese", condition: "Near Mint", tcgplayerId: 109000 };

describe("unnumbered Japanese cards", () => {
  it("accepts an empty number for a Japanese card with a TCGplayer product id", () => {
    expect(validateIntake(base).number).toBe("");
  });
  it("still needs a number without a product id, or for English cards", () => {
    expect(() => validateIntake({ ...base, tcgplayerId: null })).toThrow(/number/);
    expect(() => validateIntake({ ...base, game: "pokemon", language: "English" })).toThrow(/number/);
    expect(() => validateIntake({ ...base, number: undefined })).toThrow(/number/);
  });
  it("keeps two unnumbered cards from the same set apart", () => {
    const a = validateIntake(base), b = validateIntake({ ...base, name: "Blastoise", tcgplayerId: 109001 });
    expect(printingKey(a)).not.toBe(printingKey(b));
  });
});
