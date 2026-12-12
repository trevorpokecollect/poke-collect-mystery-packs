import { describe, expect, it } from "vitest";
import { MIN_NOTICE, WELCOME_EXPIRY_CUTOFF, ctWhen, welcomeDeadline, welcomeExpiryDays, welcomeReminderLead } from "./welcome-buyback.server";

describe("welcome expiry window (Trevor, Dec 6 2026: 7 days, reminder at day 5)", () => {
  const before = new Date(WELCOME_EXPIRY_CUTOFF.getTime() - 1);
  const after = new Date(WELCOME_EXPIRY_CUTOFF.getTime());
  it("claims before the cutoff also get 7 days since Dec 11 2026 (were 30, reminder 7 days before)", () => {
    expect(welcomeExpiryDays({}, before)).toBe(7);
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

describe("welcomeDeadline (Dec 9 2026: from the claim, never sooner than 2 days after the reminder)", () => {
  const day = 864e5;
  const claim = new Date("2026-12-06T18:00:00Z");
  it("is claim + days when the reminder went out on time", () => {
    const reminded = new Date(claim.getTime() + 5 * day);
    expect(welcomeDeadline(claim, 7, reminded).toISOString()).toBe("2026-12-13T18:00:00.000Z");
  });
  it("moves out to 2 days after a late reminder", () => {
    const reminded = new Date(claim.getTime() + 6.5 * day);
    expect(welcomeDeadline(claim, 7, reminded).getTime()).toBe(reminded.getTime() + MIN_NOTICE);
  });
  it("before any reminder, is never sooner than 2 days from now", () => {
    const now = new Date(claim.getTime() + 10 * day);
    expect(welcomeDeadline(claim, 7, null, now).getTime()).toBe(now.getTime() + MIN_NOTICE);
    expect(welcomeDeadline(claim, 7, null, claim).toISOString()).toBe("2026-12-13T18:00:00.000Z");
  });
  it("formats in Central time", () => {
    expect(ctWhen(new Date("2026-12-13T17:00:00Z"))).toBe("Sun, Dec 13 at 11:00 AM CT");
  });
});
