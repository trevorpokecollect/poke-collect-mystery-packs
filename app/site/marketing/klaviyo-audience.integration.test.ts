import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { klaviyoAudience, resetKlaviyoAccountCheck, resetKlaviyoAudience } from "./klaviyo.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const env = { KLAVIYO_PRIVATE_KEY: "pk_test_audience" } as NodeJS.ProcessEnv;
const API = "https://a.klaviyo.com/api";
const prof = (email: boolean, sms = false) => ({ attributes: { subscriptions: { email: { marketing: { can_receive_email_marketing: email } }, sms: { marketing: { can_receive_sms_marketing: sms } } } } });

function fakeFetch(org: string, opts: { throttleOnce?: boolean; fail?: boolean } = {}) {
  const paths: string[] = [];
  let throttled = false;
  const f = (async (u: string) => {
    const path = String(u).replace(API, "");
    paths.push(path);
    if (path === "/accounts") return new Response(JSON.stringify({ data: [{ attributes: { contact_information: { organization_name: org } } }] }));
    if (opts.fail) return new Response("{}", { status: 403 });
    if (path.startsWith("/profiles?page%5Bsize%5D=100"))
      return new Response(JSON.stringify({ data: [prof(true, true), prof(true), prof(false)], links: { next: `${API}/profiles?page%5Bcursor%5D=abc` } }));
    if (path === "/profiles?page%5Bcursor%5D=abc") {
      if (opts.throttleOnce && !throttled) {
        throttled = true;
        return new Response("{}", { status: 429 });
      }
      return new Response(JSON.stringify({ data: [prof(true), prof(false, true)], links: { next: null } }));
    }
    return new Response("{}", { status: 404 });
  }) as unknown as typeof fetch;
  return { f, paths: () => paths.filter((p) => p.startsWith("/profiles")).length };
}
const settle = () => new Promise((r) => setTimeout(r, 30));

describe("klaviyoAudience without a key", () => {
  it("is off", async () => {
    expect(await klaviyoAudience({ env: {} as NodeJS.ProcessEnv, db })).toBeNull();
  });
});

describe.skipIf(!url)("klaviyoAudience (Card Broker active subscribers)", () => {
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    resetKlaviyoAccountCheck();
    resetKlaviyoAudience();
    await db.siteSharedValue.deleteMany({ where: { key: "klaviyo-audience" } });
  });
  afterAll(async () => {
    await db.siteSharedValue.deleteMany({ where: { key: "klaviyo-audience" } });
    await db.$disconnect();
  });

  it("counts who can receive email / texts, saves it for every copy, and recounts in the background after 10 minutes", async () => {
    const k = fakeFetch("Cardbit");
    const t0 = new Date("2026-12-05T20:00:00Z");
    expect(await klaviyoAudience({ env, db, fetch: k.f, now: () => t0 })).toEqual({ email: 3, sms: 2, at: t0.toISOString() });
    await settle();
    const row = await db.siteSharedValue.findUnique({ where: { key: "klaviyo-audience" } });
    expect(row).toMatchObject({ value: { email: 3, sms: 2 }, claimedAt: null });
    // Another copy (fresh memory) reads the saved count without asking Klaviyo.
    resetKlaviyoAudience();
    const other = fakeFetch("Cardbit");
    expect(await klaviyoAudience({ env, db, fetch: other.f, now: () => new Date(t0.getTime() + 5 * 60_000) })).toMatchObject({ email: 3 });
    expect(other.paths()).toBe(0);
    // Stale: answers right away with the saved count, recounts once in the background.
    const t1 = new Date(t0.getTime() + 11 * 60_000);
    expect(await klaviyoAudience({ env, db, fetch: other.f, now: () => t1 })).toEqual({ email: 3, sms: 2, at: t0.toISOString() });
    await settle();
    expect(other.paths()).toBe(2);
    expect(await klaviyoAudience({ env, db, fetch: other.f, now: () => t1 })).toEqual({ email: 3, sms: 2, at: t1.toISOString() });
  });

  it("lets only one copy count at a time", async () => {
    const t0 = new Date("2026-12-05T20:00:00Z");
    await db.siteSharedValue.create({ data: { key: "klaviyo-audience", claimedAt: t0 } });
    const k = fakeFetch("Cardbit");
    expect(await klaviyoAudience({ env, db, fetch: k.f, now: () => new Date(t0.getTime() + 60_000), waitMs: 20 })).toBeNull();
    expect(k.paths()).toBe(0);
    // A claim older than 3 minutes is taken over.
    expect(await klaviyoAudience({ env, db, fetch: k.f, now: () => new Date(t0.getTime() + 4 * 60_000) })).toMatchObject({ email: 3, sms: 2 });
  });

  it("waits out a throttled page, refuses a non-Cardbit account, and clears the claim when Klaviyo refuses", async () => {
    expect(await klaviyoAudience({ env, db, fetch: fakeFetch("Cardbit", { throttleOnce: true }).f, sleep: async () => {} })).toMatchObject({ email: 3, sms: 2 });
    await db.siteSharedValue.deleteMany({ where: { key: "klaviyo-audience" } });
    resetKlaviyoAccountCheck();
    expect(await klaviyoAudience({ env, db, fetch: fakeFetch("Poke-Collect").f })).toBeNull();
    await settle();
    resetKlaviyoAccountCheck();
    expect(await klaviyoAudience({ env, db, fetch: fakeFetch("Cardbit", { fail: true }).f })).toBeNull();
    await settle();
    expect(await db.siteSharedValue.findUnique({ where: { key: "klaviyo-audience" } })).toMatchObject({ value: null, claimedAt: null });
  });
});
