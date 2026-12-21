import { describe, expect, it } from "vitest";
import { pullReactFor, pullReactOn, withPullReactCopy } from "./pull-react.server";

const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;
const staff = "someone@cardbit.com", shopper = "someone@example.com";

describe("React button switch (Dec 21 2026)", () => {
  it("defaults to staff only", () => {
    expect(pullReactOn(env({}))).toBe(false);
    expect([pullReactFor(staff, env({})), pullReactFor(shopper, env({})), pullReactFor(null, env({}))]).toEqual([true, false, false]);
    expect(pullReactFor(staff, env({ SITE_STAFF_PREVIEW: "off" }))).toBe(false);
  });
  it("on = everyone, signed out too; off = nobody", () => {
    expect([pullReactFor(null, env({ SITE_PULL_REACT: "on" })), pullReactFor(shopper, env({ SITE_PULL_REACT: "on" }))]).toEqual([true, true]);
    expect(pullReactFor(staff, env({ SITE_PULL_REACT: "off" }))).toBe(false);
  });
  it("hides its How It Works and Policies copy until it is on", () => {
    const html = "a<!--pullreact:start-->b<!--pullreact:end-->c";
    expect([withPullReactCopy(html, false), withPullReactCopy(html, true)]).toEqual(["ac", "abc"]);
  });
});
