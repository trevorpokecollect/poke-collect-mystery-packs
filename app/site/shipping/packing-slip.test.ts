import { describe, expect, it } from "vitest";
import { packingSlipHtml, slipLocation, slipOrderNumber, splitTitle } from "./packing-slip";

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
    expect(html).toContain("Hosted by Poke-Collect.");
    expect(html.match(/Hosted by Poke-Collect/g)).toHaveLength(1);
    expect(html.indexOf("Charizard ex")).toBeLessThan(html.indexOf("Pikachu"));
    expect(html).toContain("Jordan &lt;Rivera&gt;");
    expect(html).not.toContain("<Rivera>");
    expect(html).toContain("600 Cardbits");
    expect(html).toContain("USPS Ground Advantage");
    expect(html).toContain("data:image/png;base64,"); // logo inlined (blob page has no cardbit.com origin)
    expect(packingSlipHtml({ ...base, feeKind: "FREE" }, new Date())).toContain(">Free<");
    expect(packingSlipHtml({ ...base, feeKind: "USD", feeCents: 600 }, new Date())).toContain("$6.00");
  });
});
