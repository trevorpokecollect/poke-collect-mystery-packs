import { describe, expect, it } from "vitest";
import { passInvite } from "./pass-invite.server";

const env = { SITE_SUBSCRIPTIONS: "on", SITE_PASS_FIRST_MONTH_PCT: "20" } as unknown as NodeJS.ProcessEnv;
const fake = (o: { topups: number; sub?: object | null; payments?: number }) => ({
  siteTopup: { count: async () => o.topups },
  siteSubscription: { findFirst: async () => o.sub ?? null },
  siteSubscriptionPayment: { count: async () => o.payments ?? 0 },
}) as never;

describe("Pack Pass invite for repeat buyers", () => {
  it("offers the first-month bonus after 2 paid top-ups", async () => {
    const inv = await passInvite(fake({ topups: 2 }), "c1", env);
    expect(inv).toEqual({ pct: 20, topups: 2, need: 2, bonus: { plus: 500, pro: 1000, ultimate: 4000 } });
  });
  it("sends one-time buyers the offer for their Cardbits Added screen only (topups 1 of 2)", async () => {
    expect(await passInvite(fake({ topups: 1 }), "c1", env)).toMatchObject({ topups: 1, need: 2 });
  });
  it("skips accounts with no paid top-up", async () => {
    expect(await passInvite(fake({ topups: 0 }), "c1", env)).toBeNull();
  });
  it("skips live members", async () => {
    const sub = { tier: "plus", status: "ACTIVE", currentPeriodEnd: new Date(Date.now() + 86_400_000) };
    expect(await passInvite(fake({ topups: 5, sub }), "c1", env)).toBeNull();
  });
  it("skips anyone who already paid for a Pass month (no first-month bonus left)", async () => {
    expect(await passInvite(fake({ topups: 5, payments: 1 }), "c1", env)).toBeNull();
  });
  it("is off when plans are off, the bonus is 0, or the count is 0", async () => {
    expect(await passInvite(fake({ topups: 5 }), "c1", { ...env, SITE_SUBSCRIPTIONS: "off" })).toBeNull();
    expect(await passInvite(fake({ topups: 5 }), "c1", { ...env, SITE_PASS_FIRST_MONTH_PCT: "0" })).toBeNull();
    expect(await passInvite(fake({ topups: 5 }), "c1", { ...env, SITE_PASS_INVITE_TOPUPS: "0" })).toBeNull();
  });
});
