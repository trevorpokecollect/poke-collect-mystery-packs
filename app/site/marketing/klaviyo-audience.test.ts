import { beforeEach, describe, expect, it } from "vitest";
import { klaviyoAudience, resetKlaviyoAccountCheck, resetKlaviyoAudience } from "./klaviyo.server";

const env = { KLAVIYO_PRIVATE_KEY: "pk_test_audience" } as NodeJS.ProcessEnv;
function fakeFetch(org: string, counts: Record<string, number | "fail" | "throttle">) {
  const paths: string[] = [];
  const f = (async (url: string) => {
    const path = String(url).replace("https://a.klaviyo.com/api", "");
    paths.push(path);
    if (path === "/accounts") return new Response(JSON.stringify({ data: [{ attributes: { contact_information: { organization_name: org } } }] }));
    const id = path.match(/^\/segments\/(\w+)\?additional-fields%5Bsegment%5D=profile_count$/)?.[1];
    const v = id ? counts[id] : undefined;
    if (v === "throttle") {
      counts[id!] = 7;
      return new Response("{}", { status: 429 });
    }
    if (v === undefined || v === "fail") return new Response("{}", { status: 403 });
    return new Response(JSON.stringify({ data: { attributes: { profile_count: v } } }));
  }) as unknown as typeof fetch;
  return { f, paths };
}

describe("klaviyoAudience (Card Broker active subscribers)", () => {
  beforeEach(() => {
    resetKlaviyoAccountCheck();
    resetKlaviyoAudience();
  });
  it("reads both segment counts and caches them for 10 minutes", async () => {
    const { f, paths } = fakeFetch("Cardbit", { Xf9S3u: 1908, UF6CbC: 0 });
    const t0 = new Date("2026-12-05T20:00:00Z");
    expect(await klaviyoAudience({ env, fetch: f, now: () => t0 })).toEqual({ email: 1908, sms: 0, at: t0.toISOString() });
    const n = paths.length;
    await klaviyoAudience({ env, fetch: f, now: () => new Date(t0.getTime() + 5 * 60_000) });
    expect(paths.length).toBe(n);
    await klaviyoAudience({ env, fetch: f, now: () => new Date(t0.getTime() + 11 * 60_000) });
    expect(paths.length).toBeGreaterThan(n);
  });
  it("is off without a key, refuses a non-Cardbit account, and survives a failed count", async () => {
    expect(await klaviyoAudience({ env: {} as NodeJS.ProcessEnv })).toBeNull();
    expect(await klaviyoAudience({ env, fetch: fakeFetch("Poke-Collect", { Xf9S3u: 5 }).f })).toBeNull();
    resetKlaviyoAccountCheck();
    const r = await klaviyoAudience({ env, fetch: fakeFetch("Cardbit", { Xf9S3u: 12, UF6CbC: "fail" }).f });
    expect(r).toMatchObject({ email: 12, sms: null });
  });
  it("waits out a throttled count and retries", async () => {
    const r = await klaviyoAudience({ env, fetch: fakeFetch("Cardbit", { Xf9S3u: 30, UF6CbC: "throttle" }).f, sleep: async () => {} });
    expect(r).toMatchObject({ email: 30, sms: 7 });
  });
});
