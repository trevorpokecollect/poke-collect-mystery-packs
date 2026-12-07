import { expect, it } from "vitest";
import { conditionPoint, isNearMint, japanesePlayed } from "./condition-market";

const now = Date.parse("2026-12-07T12:00:00Z");
const rows = [
  { condition: "Near Mint", medianShipped: "12.50", sampleCount: 9, fetchedAt: "2026-12-07T03:00:00Z" },
  { condition: "Lightly Played", medianShipped: "9.75", sampleCount: 4, fetchedAt: "2026-12-07T03:00:00Z" },
  { condition: "Damaged", medianShipped: null, sampleCount: 1, fetchedAt: "2026-12-07T03:00:00Z" },
];

it("uses the median listing with shipping in the copy's own condition", () => {
  expect(conditionPoint("Lightly Played", rows, now)).toEqual([["2026-12-07", 975]]);
  expect(conditionPoint("lp", rows, now)).toEqual([["2026-12-07", 975]]);
});

it("shows no value without listings in that condition, or with stale rows", () => {
  expect(conditionPoint("Moderately Played", rows, now)).toEqual([]);
  expect(conditionPoint("Damaged", rows, now)).toEqual([]);
  expect(conditionPoint("Lightly Played", [], now)).toEqual([]);
  expect(conditionPoint("Lightly Played", [{ ...rows[1], fetchedAt: "2026-11-01T00:00:00Z" }], now)).toEqual([]);
});

it("prices Japanese Lightly Played at 80% of Near Mint and nothing lower", () => {
  expect(japanesePlayed("Lightly Played", [["2026-12-07", 1001]])).toEqual([["2026-12-07", 801]]);
  expect(japanesePlayed("Moderately Played", [["2026-12-07", 1000]])).toEqual([]);
});

it("recognizes Near Mint", () => {
  expect(isNearMint("near mint")).toBe(true);
  expect(isNearMint("NM")).toBe(true);
  expect(isNearMint("Lightly Played")).toBe(false);
});
