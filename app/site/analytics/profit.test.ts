import { describe, expect, it } from "vitest";
import { cardMoves } from "./profit.server";

const at = (iso: string) => new Date(iso);
const base = { start: at("2026-12-01T06:00:00Z"), end: at("2026-12-02T06:00:00Z"), staff: new Set(["staff1"]), demo: new Set(["d1"]), openingPack: new Map([["o1", "cobalt"], ["o2", "gold"]]), retail: new Map([["c1", 500]]) };
const ev = (copyId: string, fromStatus: string, toStatus: string, actor: string, reason: string, iso: string) => ({ copyId, fromStatus, toStatus, actor, reason, at: at(iso) });

describe("profit card moves", () => {
  it("counts a pull out and its sell-back in, tied to the pack it came from", () => {
    const m = cardMoves(
      [
        ev("c1", "VAULTED", "DRAFT", "customer:a", "buyback 400 Cardbits", "2026-12-01T20:00:00Z"),
        ev("c1", "POOLED", "VAULTED", "customer:a", "pack opening o1", "2026-12-01T18:00:00Z"),
      ],
      base,
    );
    expect(m).toEqual([
      { copyId: "c1", day: "2026-12-01", dir: 1, kind: "pack", source: "cobalt", bits: 0, retailBits: 500 },
      { copyId: "c1", day: "2026-12-01", dir: -1, kind: "sellback", source: "cobalt", bits: 400, retailBits: 500 },
    ]);
  });
  it("skips staff holders, demo copies and demo openings, and keeps history from before the range", () => {
    const m = cardMoves(
      [
        ev("c2", "POOLED", "VAULTED", "customer:staff1", "pack opening o2", "2026-12-01T18:00:00Z"),
        ev("c2", "VAULTED", "DRAFT", "customer:staff1", "buyback 100 Cardbits", "2026-12-01T19:00:00Z"),
        ev("d1", "POOLED", "VAULTED", "customer:a", "pack opening o1", "2026-12-01T18:00:00Z"),
        ev("c3", "POOLED", "VAULTED", "staff:x", "demo pack o9", "2026-12-01T18:00:00Z"),
        ev("c3", "VAULTED", "DRAFT", "customer:a", "buyback 100 Cardbits", "2026-12-01T19:00:00Z"),
        ev("c4", "FOR_SALE", "VAULTED", "customer:b", "bought for 900 Cardbits", "2026-11-20T18:00:00Z"),
        ev("c4", "SHIP_LOCKED", "VAULTED", "customer:b", "ship canceled", "2026-12-01T17:00:00Z"),
        ev("c4", "VAULTED", "DRAFT", "staff:x", "single s1 reversed: wrong card", "2026-12-01T19:00:00Z"),
      ],
      base,
    );
    expect(m).toEqual([{ copyId: "c4", day: "2026-12-01", dir: -1, kind: "reversal", source: "single", bits: 900, retailBits: 0 }]);
  });
  it("names spin and Spark Shop prizes", () => {
    const m = cardMoves([ev("c5", "POOLED", "VAULTED", "customer:a", "daily spin gold s1", "2026-12-01T18:00:00Z"), ev("c6", "POOLED", "VAULTED", "customer:a", "spark shop 50 Sparks", "2026-12-01T18:00:00Z")], base);
    expect(m.map((x) => x.kind)).toEqual(["spin", "sparks"]);
  });
});
