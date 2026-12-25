import { describe, expect, it } from "vitest";
import { bandOf, fateOf, fateRows, type CopyEvent } from "./pull-fates.reference";

const t = (h: number) => new Date(Date.UTC(2026, 11, 5, h));
const ev = (copyId: string, h: number, fromStatus: string | null, toStatus: string, reason = ""): CopyEvent => ({ copyId, at: t(h), fromStatus, toStatus, reason });

describe("pull fates", () => {
  it("bands by shelf value", () => {
    expect([0, 199, 200, 499, 500, 999, 1000, 2499, 2500, 9999, 10000, 99999].map(bandOf)).toEqual(["u2", "u2", "2-5", "2-5", "5-10", "5-10", "10-25", "10-25", "25-100", "25-100", "100", "100"]);
  });

  it("follows a pull to sold back, shipped, shipping or held, and drops reversals", () => {
    expect(fateOf([])).toEqual({ fate: "held", bits: 0 });
    expect(fateOf([ev("a", 2, "VAULTED", "DRAFT", "buyback 85 Cardbits")])).toEqual({ fate: "soldBack", bits: 85 });
    expect(fateOf([ev("a", 2, "VAULTED", "SHIP_LOCKED", "shipment s"), ev("a", 3, "SHIP_LOCKED", "SHIPPED", "shipment s")])).toEqual({ fate: "shipped", bits: 0 });
    expect(fateOf([ev("a", 2, "VAULTED", "SHIP_LOCKED", "shipment s")])).toEqual({ fate: "shipping", bits: 0 });
    // Canceled shipment, then sold back.
    expect(fateOf([ev("a", 2, "VAULTED", "SHIP_LOCKED"), ev("a", 3, "SHIP_LOCKED", "VAULTED", "released"), ev("a", 4, "VAULTED", "DRAFT", "buyback 90 Cardbits")])).toEqual({ fate: "soldBack", bits: 90 });
    // Swapped out of a shipment for an equal copy: the member still got that card shipped.
    expect(fateOf([ev("a", 2, "VAULTED", "SHIP_LOCKED"), ev("a", 3, "SHIP_LOCKED", "DRAFT", "swapped out of shipment s")])).toEqual({ fate: "shipped", bits: 0 });
    expect(fateOf([ev("a", 2, "VAULTED", "DRAFT", "pack o1 reversed by staff")])).toBeNull();
    // A trade keeps it held (by the partner).
    expect(fateOf([ev("a", 2, "VAULTED", "VAULTED", "trade t1")])).toEqual({ fate: "held", bits: 0 });
  });

  it("counts each pull once, ending at the copy's next delivery, split paid / free", () => {
    const events = [
      ev("a", 1, "POOLED", "VAULTED", "pack opening o1"),
      ev("a", 2, "VAULTED", "DRAFT", "buyback 85 Cardbits"),
      ev("a", 3, "DRAFT", "POOLED", "restock"),
      ev("a", 4, "POOLED", "VAULTED", "pack opening o2"),
      ev("b", 1, "POOLED", "VAULTED", "pack opening o1"),
      ev("b", 5, "VAULTED", "SHIP_LOCKED", "shipment s"),
      ev("b", 6, "SHIP_LOCKED", "SHIPPED", "shipment s"),
      ev("c", 1, "POOLED", "VAULTED", "pack opening o3"),
    ];
    const rows = fateRows(
      [
        { copyId: "a", at: t(1), free: false },
        { copyId: "a", at: t(4), free: false },
        { copyId: "b", at: t(1), free: false },
        { copyId: "c", at: t(1), free: true },
      ],
      events,
      new Map([["a", 100], ["b", 12000], ["c", 150]]),
    );
    const u2 = rows.find((r) => r.band === "u2")!;
    expect(u2.paid).toMatchObject({ pulls: 2, soldBack: 1, held: 1, valueBits: 200, soldBackBits: 85 });
    expect(u2.free).toMatchObject({ pulls: 1, held: 1 });
    expect(rows.find((r) => r.band === "100")!.paid).toMatchObject({ pulls: 1, shipped: 1 });
    expect(rows.map((r) => r.label)).toEqual(["Under $2", "$2–$5", "$5–$10", "$10–$25", "$25–$100", "$100+"]);
  });
});
