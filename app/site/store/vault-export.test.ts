import { describe, expect, it } from "vitest";
import { collectrRows, COLLECTR_COLUMNS, toCsv } from "./vault-export.server";

const copy = (over: Record<string, unknown> = {}) => ({
  tcgplayerId: 517045, name: "Umbreon VMAX", setName: "Evolving Skies", number: "215/203", finish: "Holofoil",
  condition: "Near Mint", language: "English", rarity: "Secret Rare", kind: "card", ...over,
}) as never;

describe("Vault export for Collectr", () => {
  it("groups identical copies into one row with a quantity, in TCGplayer's column order", () => {
    const out = collectrRows([copy(), copy(), copy({ condition: "LP" })]);
    expect(out.included).toBe(3);
    expect(out.rows).toEqual([
      ["2", "Umbreon VMAX", "Umbreon VMAX", "Evolving Skies", "215/203", "", "Holofoil", "Near Mint", "English", "Secret Rare", "517045"],
      ["1", "Umbreon VMAX", "Umbreon VMAX", "Evolving Skies", "215/203", "", "Holofoil", "Lightly Played", "English", "Secret Rare", "517045"],
    ]);
  });

  it("leaves out slabs and copies without a TCGplayer product ID, and counts them", () => {
    const out = collectrRows([copy({ kind: "slab", condition: "PSA 10" }), copy({ tcgplayerId: null }), copy({ language: "ja", finish: "normal" })]);
    expect(out.skipped).toEqual({ slabs: 1, noId: 1 });
    expect(out.rows).toHaveLength(1);
    expect(out.rows[0][6]).toBe("Normal");
    expect(out.rows[0][8]).toBe("Japanese");
  });

  it("writes a header row and quotes commas, quotes and formula-looking cells", () => {
    const csv = toCsv(collectrRows([copy({ name: 'Farfetch\'d, "Promo"', setName: "=HYPERLINK()" })]).rows);
    const [head, row] = csv.trimEnd().split("\r\n");
    expect(head).toBe(COLLECTR_COLUMNS.join(","));
    expect(row).toContain('"Farfetch\'d, ""Promo"""');
    expect(row).toContain("'=HYPERLINK()");
  });
});
