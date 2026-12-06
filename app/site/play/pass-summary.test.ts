import { describe, expect, it } from "vitest";
import { summarizePass, type PassRow } from "./pass-summary.server";

const now = new Date("2026-12-06T18:00:00Z");
const later = new Date("2026-12-20T00:00:00Z");
const past = new Date("2026-12-01T00:00:00Z");
const row = (customerId: string, tier: string, status: string, extra: Partial<PassRow> = {}): PassRow => ({ customerId, tier, status, provider: "stripe", currentPeriodEnd: later, ...extra });

describe("Pack Pass summary", () => {
  it("counts subscribers per tier and estimates monthly revenue from renewing plans", () => {
    const s = summarizePass(
      [
        row("a", "plus", "ACTIVE"),
        row("b", "plus", "ACTIVE"),
        row("c", "pro", "PAST_DUE"),
        row("d", "ultimate", "CANCELED"),
        row("e", "ultimate", "ACTIVE"),
        row("f", "ultimate", "ACTIVE", { provider: "comp" }), // staff test pass
        row("g", "pro", "CANCELED", { currentPeriodEnd: past }), // month over
        row("h", "pro", "EXPIRED"),
      ],
      now,
      12345,
    );
    expect(s.subscribers).toBe(5);
    expect(s.renewing).toBe(3);
    expect(s.pastDue).toBe(1);
    expect(s.canceling).toBe(1);
    expect(s.mrrCents).toBe(2499 * 2 + 19999);
    expect(s.atRiskCents).toBe(4999);
    expect(s.collected30dCents).toBe(12345);
    expect(s.tiers.map((t) => [t.tier, t.subscribers, t.renewing])).toEqual([["plus", 2, 2], ["pro", 1, 0], ["ultimate", 2, 1]]);
  });
  it("counts one plan per customer, preferring the active one", () => {
    const s = summarizePass([row("a", "plus", "CANCELED"), row("a", "pro", "ACTIVE")], now);
    expect(s.subscribers).toBe(1);
    expect(s.mrrCents).toBe(4999);
  });
  it("is all zeros with no plans", () => {
    const s = summarizePass([], now);
    expect([s.subscribers, s.mrrCents, s.tiers.length]).toEqual([0, 0, 3]);
  });
});
