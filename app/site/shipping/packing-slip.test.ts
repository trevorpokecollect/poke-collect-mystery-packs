import { describe, expect, it } from "vitest";
import { packingSlipHtml, qrSvg, slipDetail, slipLocation, slipOrderNumber, splitTitle } from "./packing-slip";

const base = {
  id: "cmiv8x2k10000abcd9f3k7q2p", customerId: "c", status: "LABEL_PURCHASED", toName: "Jordan <Rivera>", toEmail: null,
  toAddress: { name: "Jordan <Rivera>", street1: "1 Main St", city: "Huntsville", state: "AL", zip: "35801", country: "US" },
  cardCount: 2, feeKind: "CARDBITS", feeBits: 600, feeCents: 0, carrier: "usps", service: "Ground Advantage", trackingNumber: "9400111",
  processBy: new Date(), createdAt: new Date("2026-12-06T18:00:00Z"), shippedAt: null,
  items: [
    { id: "a", shipmentId: "s", copyId: "c2", title: "Pikachu - 173/165 - Holofoil", image: null, slot: 10032, pocket: 4 },
    { id: "b", shipmentId: "s", copyId: "c1", title: "Charizard ex - 199/165 - Holofoil", image: "https://x/y.jpg", slot: 10001, pocket: 1 },
  ],
} as unknown as Parameters<typeof packingSlipHtml>[0];

describe("packing slip", () => {
  it("uses the sleeve-label location code and a short order number", () => {
    expect(slipLocation(10001, 1)).toBe("B1-R1-S1-C1");
    expect(slipLocation(10032, 4)).toBe("B1-R2-S2-C4");
    expect(slipLocation(null, null)).toBe("—");
    expect(slipOrderNumber(base.id)).toBe("CB-9F3K7Q2P");
  });

  it("prints a slab's spot on the slab shelf, not a singles box (Trevor, Dec 26 2026)", () => {
    expect(slipLocation(200001, 15)).toBe("SB1-R1-S15");
    expect(slipLocation(200004, 21)).toBe("SB2-R2-S21"); // was printed as B1267-R4-S14-C21
    expect(slipLocation(200006, null)).toBe("SB3-R2");
    const slab = { ...base.items[0], id: "c", copyId: "c3", title: "Eevee 11/53 · Holofoil (WoTC Promo) PSA 8", slot: 200004, pocket: 21 };
    const html = packingSlipHtml({ ...base, items: [slab, ...base.items] });
    expect(html).toContain("<em>SB2-R2-S21</em>");
    expect(html).toContain("<em>B1-R1-S1-C1</em>");
    expect(html).not.toContain("B1267");
  });

  it("splits card names from number and finish", () => {
    expect(splitTitle("Dhelmise - 091/084 - Holofoil (ME05: Pitch Black)")).toEqual({ name: "Dhelmise", detail: "091/084 · Holofoil (ME05: Pitch Black)" });
    expect(splitTitle("Surfing Pikachu V 008/025 - Holofoil (Celebrations)")).toEqual({ name: "Surfing Pikachu V", detail: "008/025 · Holofoil (Celebrations)" });
    expect(splitTitle("Rapid Strike Style Mustard TG27/TG30 - Holofoil")).toEqual({ name: "Rapid Strike Style Mustard", detail: "TG27/TG30 · Holofoil" });
    expect(splitTitle("Delcatty 5/109 - Holofoil")).toEqual({ name: "Delcatty", detail: "5/109 · Holofoil" });
    expect(splitTitle("Dhelmise - 091/084 · Holofoil (ME05: Pitch Black)")).toEqual({ name: "Dhelmise", detail: "091/084 · Holofoil (ME05: Pitch Black)" });
    expect(splitTitle("Surfing Pikachu V 008/025 · Holofoil (Celebrations)")).toEqual({ name: "Surfing Pikachu V", detail: "008/025 · Holofoil (Celebrations)" });
    expect(splitTitle("Bulbasaur - 046 (Cosmos Holo) · Holofoil (SV: Scarlet & Violet Promo Cards)").name).toBe("Bulbasaur");
    expect(splitTitle("Mew")).toEqual({ name: "Mew", detail: "" });
  });

  it("lists cards in pick order, escapes customer text and shows the real fee", () => {
    const html = packingSlipHtml(base, new Date("2026-12-07T16:00:00Z"));
    expect(html).toContain("Packing Slip");
    expect(html).not.toContain("Poke-Collect");
    expect(html.indexOf("Charizard ex")).toBeLessThan(html.indexOf("Pikachu"));
    expect(html).toContain("Jordan &lt;Rivera&gt;");
    expect(html).not.toContain("<Rivera>");
    expect(html).toContain("600 Cardbits");
    expect(html).toContain('aria-label="cardbit"'); // vector logo inlined (blob page has no cardbit.com origin)
    expect(packingSlipHtml({ ...base, feeKind: "FREE" }, new Date())).toContain(">Free<");
    expect(packingSlipHtml({ ...base, feeKind: "USD", feeCents: 600 }, new Date())).toContain("$6.00");
  });

  it("prints 4x6 thermal: pure black, no photos, QR to the shipment", () => {
    const html = packingSlipHtml(base, new Date("2026-12-07T16:00:00Z"));
    expect(html).toContain("size:4in 6in");
    expect(html).not.toContain("https://x/y.jpg"); // no card photos on thermal
    expect(html).not.toMatch(/#(?!000\b|fff\b|d9dce1)[0-9a-fA-F]{3,6}\b/); // only black/white (screen preview backdrop aside)
    expect(html).toContain('aria-label="QR code"');
    expect(qrSvg("https://cardbit.com/shipments/abc")).toMatch(/^<svg[^>]+crispEdges/);
  });

  it("shows set, number, finish and condition from the shipped copy", () => {
    const cards = new Map([["c1", { name: "Charizard ex", setName: "SV: Obsidian Flames", number: "199/197", finish: "Holofoil", language: "English", condition: "Lightly Played" }]]);
    const html = packingSlipHtml(base, new Date(), cards);
    expect(html).toContain("SV: Obsidian Flames · #199/197 · Holofoil · Lightly Played");
    expect(slipDetail({ name: "Pikachu", setName: "SV2a", number: "025/165", finish: "Normal", language: "Japanese", condition: "Near Mint" })).toBe("SV2a · #025/165 · Japanese · Near Mint");
    expect(slipDetail({ name: "Mew", setName: "151", number: "205", finish: "Holofoil", language: "English", condition: "", kind: "slab", grader: "PSA", grade: "10" })).toBe("151 · #205 · Holofoil · PSA 10");
    expect(html).toContain("Pikachu"); // copy missing → title fallback
  });
});
