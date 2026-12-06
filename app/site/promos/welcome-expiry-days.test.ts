import { describe, expect, it } from "vitest";
import { WELCOME_EXPIRY_CUTOFF, welcomeExpiryDays, welcomeReminderLead } from "./welcome-expiry.server";

describe("welcome expiry window (Trevor, Dec 6 2026: 7 days, reminder at day 5)", () => {
  const before = new Date(WELCOME_EXPIRY_CUTOFF.getTime() - 1);
  const after = new Date(WELCOME_EXPIRY_CUTOFF.getTime());
  it("claims before the cutoff keep 30 days with a reminder 7 days before", () => {
    expect(welcomeExpiryDays({}, before)).toBe(30);
    expect(welcomeReminderLead(30)).toBe(7);
  });
  it("claims from the cutoff on get 7 days with a reminder 2 days before (day 5)", () => {
    expect(welcomeExpiryDays({}, after)).toBe(7);
    expect(7 - welcomeReminderLead(7)).toBe(5);
  });
  it("env overrides stay in range", () => {
    expect(welcomeExpiryDays({ SITE_WELCOME_EXPIRY_DAYS: "10" }, after)).toBe(10);
    expect(welcomeExpiryDays({ SITE_WELCOME_EXPIRY_DAYS: "1" }, after)).toBe(7);
    expect(welcomeExpiryDays({ SITE_WELCOME_EXPIRY_LEGACY_DAYS: "45" }, before)).toBe(45);
    expect(welcomeExpiryDays({ SITE_WELCOME_EXPIRY_CUTOFF: "2000-01-01T00:00:00Z" }, before)).toBe(7);
  });
});
