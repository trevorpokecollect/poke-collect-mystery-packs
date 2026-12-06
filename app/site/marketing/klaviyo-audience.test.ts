import { beforeEach, describe, expect, it } from "vitest";
import { klaviyoAudience, resetKlaviyoAccountCheck, resetKlaviyoAudience } from "./klaviyo.server";

const env = { KLAVIYO_PRIVATE_KEY: "pk_test_audience" } as NodeJS.ProcessEnv;
const API = "https://a.klaviyo.com/api";
const prof = (email: boolean, sms = false) => ({ attributes: { subscriptions: { email: { marketing: { can_receive_email_marketing: email } }, sms: { marketing: { can_receive_sms_marketing: sms } } } } });

function fakeFetch(org: string, opts: { throttleOnce?: boolean; fail?: boolean } = {}) {
  const paths: string[] = [];
  let throttled = false;
  const f = (async (url: string) => {
    const path = String(url).replace(API, "");
    paths.push(path);
    if (path === "/accounts") return new Response(JSON.stringify({ data: [{ attributes: { contact_information: { organization_name: org } } }] }));
    if (opts.fail) return new Response("{}", { status: 403 });
    if (path.startsWith("/profiles?page%5Bsize%5D=100")) {
      return new Response(JSON.stringify({ data: [prof(true, true), prof(true), prof(false)], links: { next: `${API}/profiles?page%5Bcursor%5D=abc` } }));
    }
    if (path === "/profiles?page%5Bcursor%5D=abc") {
      if (opts.throttleOnce && !throttled) {
        throttled = true;
        return new Response("{}", { status: 429 });
      }
      return new Response(JSON.stringify({ data: [prof(true), prof(false, true)], links: { next: null } }));
    }
    return new Response("{}", { status: 404 });
  }) as unknown as typeof fetch;
  return { f, paths };
}

describe("klaviyoAudience (Card Broker active subscribers)", () => {
  beforeEach(() => {
    resetKlaviyoAccountCheck();
    resetKlaviyoAudience();
  });
  it("pages through profiles, counts who can receive email / texts, and caches 10 minutes", async () => {
    const { f, paths } = fakeFetch("Cardbit");
    const t0 = new Date("2026-12-05T20:00:00Z");
    expect(await klaviyoAudience({ env, fetch: f, now: () => t0 })).toEqual({ email: 3, sms: 2, at: t0.toISOString() });
    const n = paths.length;
    await klaviyoAudience({ env, fetch: f, now: () => new Date(t0.getTime() + 5 * 60_000) });
    expect(paths.length).toBe(n);
    // Stale: answers with the last count right away and recounts in the background.
    const t1 = new Date(t0.getTime() + 11 * 60_000);
    expect(await klaviyoAudience({ env, fetch: f, now: () => t1 })).toEqual({ email: 3, sms: 2, at: t0.toISOString() });
    await new Promise((r) => setTimeout(r, 10));
    expect(paths.length).toBeGreaterThan(n);
    expect(await klaviyoAudience({ env, fetch: f, now: () => t1 })).toEqual({ email: 3, sms: 2, at: t1.toISOString() });
  });
  it("does not hold the first ask longer than waitMs", async () => {
    const slow = (async () => new Promise(() => {})) as unknown as typeof fetch;
    expect(await klaviyoAudience({ env, fetch: slow, waitMs: 20 })).toBeNull();
  });
  it("waits out a throttled page", async () => {
    expect(await klaviyoAudience({ env, fetch: fakeFetch("Cardbit", { throttleOnce: true }).f, sleep: async () => {} })).toMatchObject({ email: 3, sms: 2 });
  });
  it("is off without a key, refuses a non-Cardbit account, and returns null when Klaviyo refuses", async () => {
    expect(await klaviyoAudience({ env: {} as NodeJS.ProcessEnv })).toBeNull();
    expect(await klaviyoAudience({ env, fetch: fakeFetch("Poke-Collect").f })).toBeNull();
    resetKlaviyoAccountCheck();
    expect(await klaviyoAudience({ env, fetch: fakeFetch("Cardbit", { fail: true }).f })).toBeNull();
  });
});
