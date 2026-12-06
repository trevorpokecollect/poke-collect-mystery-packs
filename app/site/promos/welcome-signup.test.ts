import { describe, expect, it } from "vitest";
import { welcomeBlock, welcomeNeeds, welcomeSignupOn } from "./welcome-pack.server";

// Minimal fake: only what welcomeNeeds/welcomeBlock read.
const fake = (m: Record<string, unknown> | null, opened = 0) =>
  ({
    siteMarketing: { findUnique: async () => m },
    siteOpening: { findMany: async () => Array.from({ length: opened }, (_, i) => ({ id: "o" + i })), count: async () => 0 },
    siteSession: { findMany: async () => [] },
    siteCustomer: { findUnique: async () => ({ email: "shopper@example.com" }), findMany: async () => [] },
  }) as never;
const on = { SITE_WELCOME_PACK: "on" };
const t = (s: string) => new Date(s);

describe("free Welcome Pack sign-up lock (Trevor, Dec 5 2026)", () => {
  it("is on unless SITE_WELCOME_SIGNUP=off", () => {
    expect(welcomeSignupOn({})).toBe(true);
    expect(welcomeSignupOn({ SITE_WELCOME_SIGNUP: "off" })).toBe(false);
  });
  it("needs both email news and a text alerts number", async () => {
    expect(await welcomeNeeds(fake(null), "c", on)).toEqual({ email: true, sms: true });
    expect(await welcomeNeeds(fake({ emailOptInAt: t("2026-12-05") }), "c", on)).toEqual({ email: false, sms: true });
    const both = { emailOptInAt: t("2026-12-05"), smsPhone: "+12565550123", smsRequestedAt: t("2026-12-05") };
    expect(await welcomeNeeds(fake(both), "c", on)).toEqual({ email: false, sms: false });
    expect(await welcomeNeeds(fake({ ...both, emailOptOutAt: t("2026-12-06") }), "c", on)).toEqual({ email: true, sms: false });
    expect(await welcomeNeeds(fake({ ...both, smsOptOutAt: t("2026-12-06") }), "c", on)).toEqual({ email: false, sms: true });
    expect(await welcomeNeeds(fake(null), "c", { ...on, SITE_WELCOME_SIGNUP: "off" })).toEqual({ email: false, sms: false });
  });
  it("blocks the spin until signed up, then allows it once", async () => {
    expect(await welcomeBlock(fake(null), "c", on)).toBe("signup");
    expect(await welcomeBlock(fake(null, 1), "c", on)).toBe("used");
    const both = { emailOptInAt: t("2026-12-05"), smsPhone: "+12565550123", smsRequestedAt: t("2026-12-05") };
    expect(await welcomeBlock(fake(both), "c", on)).toBeNull();
    expect(await welcomeBlock(fake(both, 1), "c", on)).toBe("used");
    expect(await welcomeBlock(fake(null), "c", {})).toBe("off");
  });
});
