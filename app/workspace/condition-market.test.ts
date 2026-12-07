import { expect, it } from "vitest";
import { conditionShare, scaleHistory } from "./condition-market";

const now = Date.parse("2026-12-07T12:00:00Z");
const fresh = "2026-12-06T00:00:00Z";
const row = (condition: string, medianShipped: number, sampleCount = 5, fetchedAt = fresh) => ({ condition, medianShipped, sampleCount, fetchedAt });

it("keeps Near Mint and unknown conditions at the printing market", () => {
  expect(conditionShare("Near Mint", "pokemon", [], now)).toBe(1);
  expect(conditionShare("Sealed", "pokemon", [], now)).toBe(1);
});

it("uses the default shares when a card has no listing data", () => {
  expect(conditionShare("Lightly Played", "pokemon", [], now)).toBe(0.7);
  expect(conditionShare("Moderately Played", "pokemon", null, now)).toBe(0.5);
  expect(conditionShare("Heavily Played", "pokemon", [], now)).toBe(0.35);
  expect(conditionShare("Damaged", "pokemon", [], now)).toBe(0.25);
  expect(conditionShare("LP", "pokemon", [], now)).toBe(0.7);
});

it("uses the card's own listing gap, capped at 80% for LP and at the better condition", () => {
  const rows = [row("Near Mint", 10), row("Lightly Played", 7.5), row("Moderately Played", 8), row("Heavily Played", 2)];
  expect(conditionShare("Lightly Played", "pokemon", rows, now)).toBe(0.75);
  expect(conditionShare("Moderately Played", "pokemon", rows, now)).toBe(0.75);
  expect(conditionShare("Heavily Played", "pokemon", rows, now)).toBe(0.2);
  expect(conditionShare("Lightly Played", "pokemon", [row("Near Mint", 10), row("Lightly Played", 9.5)], now)).toBe(0.8);
});

it("ignores thin or stale listing rows", () => {
  expect(conditionShare("Lightly Played", "pokemon", [row("Near Mint", 10), row("Lightly Played", 4, 2)], now)).toBe(0.7);
  expect(conditionShare("Lightly Played", "pokemon", [row("Near Mint", 10, 5, "2026-11-20T00:00:00Z"), row("Lightly Played", 4)], now)).toBe(0.7);
});

it("prices Japanese Lightly Played at 80% of Near Mint", () => {
  expect(conditionShare("Lightly Played", "pokemon-japan", [row("Near Mint", 10), row("Lightly Played", 3)], now)).toBe(0.8);
  expect(conditionShare("Moderately Played", "pokemon-japan", [], now)).toBe(0.5);
});

it("scales history to cents", () => {
  expect(scaleHistory([["2026-12-06", 1001], ["2026-12-07", 999]], 0.7)).toEqual([["2026-12-06", 701], ["2026-12-07", 699]]);
});
