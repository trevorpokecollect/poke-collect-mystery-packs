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

describe("Vault export email", () => {
  it("attaches the CSV and tells the collector to forward it to Collectr", async () => {
    const { renderEmail } = await import("../email/templates");
    const r = renderEmail("vault_export", { cards: 3, slabs: 1, noId: 0, filename: "cardbit-vault-2026-12-12.csv", csv: "Quantity\r\n1\r\n" }, { SITE_ORIGIN: "https://cardbit.com" } as never);
    expect(r.subject).toBe("Your Vault File for Collectr (3 Cards)");
    expect(r.text).toContain("import@getcollectr.com");
    expect(r.html).toContain("1 graded slab");
    expect(r.attachments).toEqual([{ filename: "cardbit-vault-2026-12-12.csv", content: Buffer.from("Quantity\r\n1\r\n").toString("base64"), contentType: "text/csv" }]);
  });
});

describe("Shipment export email", () => {
  it("names the shipment instead of the Vault", async () => {
    const { renderEmail } = await import("../email/templates");
    const r = renderEmail("vault_export", { cards: 57, slabs: 0, noId: 0, filename: "cardbit-shipment-ABC123-2026-12-15.csv", csv: "Quantity\r\n", shipment: "Parcel · ABC123" }, { SITE_ORIGIN: "https://cardbit.com" } as never);
    expect(r.subject).toBe("Your Shipment File for Collectr (57 Cards)");
    expect(r.html).toContain("in your shipment Parcel · ABC123");
    expect(r.text).toContain("Parcel · ABC123");
  });
});

describe("Collectr checks against the TCGplayer catalog", () => {
  const row = (over: Record<string, unknown> = {}) => ({
    tcgplayerId: 716316, name: "Pikachu", setName: "30th Celebration", number: "48", finish: "Holofoil", condition: "Near Mint",
    language: "English", rarity: null, kind: "card", game: "pokemon", image: null, openingId: null, ...over,
  }) as never;
  const cat = (cards: Record<string, unknown>[]) => async () => ({ cards }) as never;

  it("takes name, set, number, rarity and language from the TCGplayer product", async () => {
    const { checkWithCatalog } = await import("./vault-export.server");
    const [c] = await checkWithCatalog([row({ tcgplayerId: 716857, setName: "MEGA Expansion", language: "English" })], cat([
      { tcgplayerId: 716857, name: "Mewtwo ex - 055/103", setName: "M6a: MEGA Expansion 30th Celebration", number: "055/103", printing: "Holofoil", language: "Japanese", rarity: "Double Rare" },
    ]));
    expect(c).toMatchObject({ name: "Mewtwo ex - 055/103", setName: "M6a: MEGA Expansion 30th Celebration", language: "Japanese", rarity: "Double Rare" });
    const out = collectrRows([c]);
    expect(out.rows[0].slice(1, 3)).toEqual(["Mewtwo ex - 055/103", "Mewtwo ex"]);
  });

  it("finds a missing ID by set and number, preferring the regular card over Pokemon Center versions", async () => {
    const { checkWithCatalog } = await import("./vault-export.server");
    const [c] = await checkWithCatalog([row({ tcgplayerId: null, name: "Grookey", setName: "ME: Mega Evolution Promo", number: "52" })], cat([
      { tcgplayerId: 699876, name: "Grookey - 052", setName: "ME: Mega Evolution Promo", number: "052", printing: "Holofoil", language: "English", rarity: "Promo" },
      { tcgplayerId: 699877, name: "Grookey - 052 (Pokemon Center Exclusive)", setName: "ME: Mega Evolution Promo", number: "052", printing: "Holofoil", language: "English", rarity: "Promo" },
      { tcgplayerId: 1, name: "Grookey - 052", setName: "Other Set", number: "052", printing: "Holofoil", language: "English", rarity: "Promo" },
    ]));
    expect(c).toMatchObject({ tcgplayerId: 699876 });
  });

  it("leaves a card out when two different products match, and keeps the copy's own data when the catalog is down", async () => {
    const { checkWithCatalog } = await import("./vault-export.server");
    const [a] = await checkWithCatalog([row({ tcgplayerId: null, setName: "S", number: "9" })], cat([
      { tcgplayerId: 5, name: "A", setName: "S", number: "009", printing: "Holofoil", language: "English", rarity: null },
      { tcgplayerId: 6, name: "B", setName: "S", number: "009", printing: "Holofoil", language: "English", rarity: null },
    ]));
    expect(a).toMatchObject({ tcgplayerId: null });
    const [b] = await checkWithCatalog([row({ tcgplayerId: 4242 })], async () => { throw new Error("down"); });
    expect(b).toMatchObject({ tcgplayerId: 4242, name: "Pikachu" });
  });
});
