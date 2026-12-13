import { describe, expect, it } from "vitest";
import { smsJoined } from "./sms-consent";

const d = (s: string) => new Date("2026-12-12T08:" + s + "Z");
const base = { smsPhone: "+15555550100", smsRequestedAt: null, smsConfirmedAt: null, smsOptOutAt: null };

describe("smsJoined", () => {
  it("needs a number and a join", () => {
    expect(smsJoined(null)).toBe(false);
    expect(smsJoined(base)).toBe(false);
    expect(smsJoined({ ...base, smsPhone: null, smsRequestedAt: d("39:05") })).toBe(false);
  });
  it("counts a request or a confirmation", () => {
    expect(smsJoined({ ...base, smsRequestedAt: d("39:05") })).toBe(true);
    expect(smsJoined({ ...base, smsConfirmedAt: d("39:05") })).toBe(true);
  });
  it("an opt-out after every join ends it", () => {
    expect(smsJoined({ ...base, smsRequestedAt: d("30:00"), smsConfirmedAt: d("31:00"), smsOptOutAt: d("38:58") })).toBe(false);
  });
  it("rejoining after an opt-out counts (confirmed, stopped, joined again)", () => {
    expect(smsJoined({ ...base, smsConfirmedAt: d("38:35"), smsOptOutAt: d("38:58"), smsRequestedAt: d("39:05") })).toBe(true);
  });
});
