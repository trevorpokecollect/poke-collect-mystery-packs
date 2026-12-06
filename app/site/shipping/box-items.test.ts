import { describe, expect, it } from "vitest";
import { parcelFor, shipExtras } from "./policy";
import { shippoExtra } from "./shippo.server";

// Holiday Mystery Box (Trevor, Dec 6 2026): slabs and sealed ship in a slab mailer or box, never a card bubble;
// insurance over $250, adult signature over $750.
describe("Mystery Box shipping", () => {
  it("sizes slab and sealed parcels and adds their weight", () => {
    expect(parcelFor(3).template).toBe("mailer-small");
    const slab = parcelFor(0, {}, { slabs: 1, sealed: 0, itemOz: 4 });
    expect(slab.template).toBe("slab-mailer");
    expect(slab.weightOz).toBe(7);
    expect(parcelFor(2, {}, { slabs: 0, sealed: 1, itemOz: 16 }).template).toBe("box-small");
    expect(parcelFor(0, {}, { slabs: 0, sealed: 2, itemOz: 32 }).template).toBe("box-medium");
  });

  it("insures over $250 and asks for an adult signature over $750", () => {
    expect(shipExtras(25_000)).toEqual({ insuranceCents: null, adultSignature: false });
    expect(shipExtras(25_001)).toEqual({ insuranceCents: 25_001, adultSignature: false });
    expect(shipExtras(80_000)).toEqual({ insuranceCents: 80_000, adultSignature: true });
    expect(shippoExtra({ insuranceCents: 80_000, adultSignature: true })).toEqual({
      insurance: { amount: "800.00", currency: "USD", content: "Collectible trading cards" },
      signature_confirmation: "ADULT",
    });
    expect(shippoExtra({ insuranceCents: null, adultSignature: false })).toEqual({});
  });
});
