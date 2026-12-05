import { describe, expect, it } from "vitest";
import { topupPackage } from "./coinflow.server";
import { topupBonusFor, topupMaxBits } from "../core/ledger.server";

describe("custom top-up amounts (Dec 4 2026)", () => {
  it("keeps the four packages", () => {
    expect(topupPackage(1000)).toEqual({ baseBits: 1000, bonusBits: 0, cents: 1000 });
    expect(topupPackage(50000)).toEqual({ baseBits: 50000, bonusBits: 2500, cents: 50000 });
  });
  it("takes whole dollars from $10 to the cap", () => {
    expect(topupPackage(2300)).toEqual({ baseBits: 2300, bonusBits: 0, cents: 2300 });
    expect(topupPackage(49900)?.bonusBits).toBe(0);
    expect(topupPackage(100000)).toEqual({ baseBits: 100000, bonusBits: 5000, cents: 100000 });
    expect(topupPackage(200000, {})?.bonusBits).toBe(10000);
  });
  it("refuses cents, under $10, over the cap and junk", () => {
    for (const a of [900, 1050, 0, -1000, 200100, NaN, 1000.5]) expect(topupPackage(a, {})).toBeNull();
  });
  it("cap comes from SITE_TOPUP_MAX_CENTS (min $500), default $2,000", () => {
    expect(topupMaxBits({})).toBe(200000);
    expect(topupMaxBits({ SITE_TOPUP_MAX_CENTS: "500000" })).toBe(500000);
    expect(topupMaxBits({ SITE_TOPUP_MAX_CENTS: "100" })).toBe(200000);
    expect(topupPackage(300000, { SITE_TOPUP_MAX_CENTS: "500000" })?.bonusBits).toBe(15000);
  });
  it("bonus is 5% from $500, rounded down", () => {
    expect(topupBonusFor(50100)).toBe(2505);
    expect(topupBonusFor(49999)).toBe(0);
  });
});
