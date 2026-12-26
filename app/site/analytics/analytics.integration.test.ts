import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { classifySource, cleanPath, parseUserAgent, recordPulse } from "./track.server";
import { compareRange, customers, funnel, live, marketing, metrics, overview, parseRange, sales, traffic, zonedMidnight } from "./report.server";
import { assertAllowedRegion, geoLookupFor, isAnonymous } from "../region.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

describe("staff IP check", () => {
  it("skips only the connection lookup for staff test accounts", () => {
    const env = { CARDBIT_SITE_IPINFO_TOKEN: "t", SITE_STAFF_EMAILS: "trevor@cardbit.com" } as NodeJS.ProcessEnv;
    expect(geoLookupFor("Trevor@Cardbit.com", env)).toBeNull();
    expect(geoLookupFor("someone@example.com", env)).toBeTypeOf("function");
    expect(geoLookupFor("someone@example.com", {} as NodeJS.ProcessEnv)).toBeNull();
  });
});

describe("VPN block on top-ups and Club", () => {
  const billing = { country: "US", state: "TX" };
  it("reads ipinfo's anonymity flags", () => {
    expect(isAnonymous({ is_anonymous: true })).toBe(true);
    expect(isAnonymous({ is_anonymous: false })).toBe(false);
    expect(isAnonymous({})).toBe(false);
    expect(isAnonymous({ is_anonymous: true, anonymous: { is_vpn: false, is_proxy: false, is_tor: false, is_relay: true } })).toBe(false); // relay only
    expect(isAnonymous({ privacy: { vpn: true } })).toBe(true);
  });
  it("refuses a VPN on top-ups only, and staff skip the check", async () => {
    const vpn = async () => ({ country: "US", region: "TX", anonymous: true });
    await expect(assertAllowedRegion({ action: "topup", billing, ip: "8.8.8.8" }, vpn)).rejects.toMatchObject({ code: "IP_ANONYMOUS" });
    await expect(assertAllowedRegion({ action: "shipping", billing, shipping: billing, ip: "8.8.8.8" }, vpn)).resolves.toMatchObject({ ipChecked: true });
    await expect(assertAllowedRegion({ action: "topup", billing, ip: "8.8.8.8" }, async () => ({ country: "US", region: "TX" }))).resolves.toMatchObject({ ipRegion: "TX" });
    const env = { CARDBIT_SITE_IPINFO_TOKEN: "t", SITE_STAFF_EMAILS: "trevor@cardbit.com" } as unknown as NodeJS.ProcessEnv;
    await expect(assertAllowedRegion({ action: "topup", billing, ip: "8.8.8.8" }, geoLookupFor("trevor@cardbit.com", env))).resolves.toMatchObject({ ipChecked: false });
  });
});

describe("classification", () => {
  it("names channels from UTM tags, referrers and ad click ids", () => {
    expect(classifySource("https://www.google.com/", "", "cardbit.com")).toMatchObject({ source: "search", sourceName: "Google" });
    expect(classifySource("https://l.instagram.com/", "", "cardbit.com")).toMatchObject({ source: "social", sourceName: "Instagram" });
    expect(classifySource("https://discord.com/channels/1", "", "cardbit.com")).toMatchObject({ source: "discord" });
    expect(classifySource("", "?utm_source=klaviyo&utm_medium=email&utm_campaign=welcome", "cardbit.com")).toMatchObject({ source: "email", utmCampaign: "welcome" });
    expect(classifySource("", "?utm_source=ig&utm_medium=paid_social", "cardbit.com")).toMatchObject({ source: "paid" });
    expect(classifySource("", "?gclid=abc", "cardbit.com")).toMatchObject({ source: "paid", sourceName: "Google Ads" });
    expect(classifySource("https://cardbit.com/packs", "", "cardbit.com")).toMatchObject({ source: "direct", referrerHost: null });
    expect(classifySource("https://pokebeach.com/x", "", "cardbit.com")).toMatchObject({ source: "referral", sourceName: "pokebeach.com" });
    expect(classifySource("", "", "cardbit.com")).toMatchObject({ source: "direct" });
  });
  it("reads devices and keeps paths only", () => {
    expect(parseUserAgent(IPHONE)).toEqual({ device: "mobile", browser: "Safari", os: "iOS" });
    expect(parseUserAgent(MAC)).toEqual({ device: "desktop", browser: "Chrome", os: "macOS" });
    expect(cleanPath("/packs/gold?utm_source=x")).toEqual({ path: "/packs/gold", search: "?utm_source=x" });
    expect(cleanPath("https://evil.example/")).toBeNull();
    expect(cleanPath("//evil.example/")).toBeNull();
  });
  it("turns local days into Central time instants", () => {
    expect(zonedMidnight("2026-11-25").toISOString()).toBe("2026-11-25T06:00:00.000Z");
    expect(zonedMidnight("2026-07-04").toISOString()).toBe("2026-07-04T05:00:00.000Z");
    const r = parseRange("2026-11-20", "2026-11-25", new Date("2026-11-25T18:00:00Z"));
    expect(r.days).toBe(6);
    expect(r.end.toISOString()).toBe("2026-11-26T06:00:00.000Z");
  });
});

describe("compare to (like Shopify)", () => {
  const now = new Date("2026-12-05T15:18:00Z"); // Dec 5, 9:18 AM Central
  const days = (c: ReturnType<typeof compareRange>) => c && [c.from, c.to];
  it("compares today so far with yesterday until the same time", () => {
    const r = parseRange("2026-12-05", "2026-12-05", now);
    const c = compareRange(r, {}, now)!;
    expect(days(c)).toEqual(["2026-12-04", "2026-12-04"]);
    expect(c.cut).toBe(true);
    expect(c.end.toISOString()).toBe("2026-12-04T15:18:00.000Z");
    // A finished day is compared whole.
    const y = compareRange(parseRange("2026-12-04", "2026-12-04", now), {}, now)!;
    expect(y.cut).toBe(false);
    expect(y.end.toISOString()).toBe("2026-12-04T06:00:00.000Z");
  });
  it("lines calendar ranges up with the same days earlier", () => {
    const mtd = compareRange(parseRange("2026-12-01", "2026-12-05", now), {}, now)!;
    expect(days(mtd)).toEqual(["2026-11-01", "2026-11-05"]);
    expect(mtd.end.toISOString()).toBe("2026-11-05T15:18:00.000Z");
    expect(days(compareRange(parseRange("2026-11-01", "2026-11-30", now), {}, now))).toEqual(["2026-10-01", "2026-10-31"]);
    expect(days(compareRange(parseRange("2026-10-01", "2026-12-05", now), {}, now))).toEqual(["2026-07-01", "2026-09-05"]);
    expect(days(compareRange(parseRange("2025-01-01", "2025-12-31", now), {}, now))).toEqual(["2024-01-01", "2024-12-31"]);
    expect(days(compareRange(parseRange("2026-03-01", "2026-03-31", now), {}, now))).toEqual(["2026-02-01", "2026-02-28"]);
    const last7 = compareRange(parseRange("2026-11-29", "2026-12-05", now), {}, now)!;
    expect(days(last7)).toEqual(["2026-11-22", "2026-11-28"]);
    expect(last7.end.toISOString()).toBe("2026-11-28T15:18:00.000Z");
  });
  it("compares with last year, weekday-matched, a custom range, or nothing", () => {
    const r = parseRange("2026-12-01", "2026-12-05", now);
    expect(days(compareRange(r, { compare: "year" }, now))).toEqual(["2025-12-01", "2025-12-05"]);
    expect(days(compareRange(r, { compare: "year_weekday" }, now))).toEqual(["2025-12-02", "2025-12-06"]);
    expect(compareRange(r, { compare: "none" }, now)).toBeNull();
    const whole = compareRange(r, { compare: "custom", compareFrom: "2026-11-01", compareTo: "2026-11-30" }, now)!;
    expect(days(whole)).toEqual(["2026-11-01", "2026-11-30"]);
    expect(whole.cut).toBe(false); // a different length is compared whole
    const same = compareRange(r, { compare: "custom", compareFrom: "2026-11-24", compareTo: "2026-11-28" }, now)!;
    expect(same.cut).toBe(true);
    expect(same.end.toISOString()).toBe("2026-11-28T15:18:00.000Z");
    expect(days(compareRange(r, { compare: "custom", compareFrom: "nope" }, now))).toEqual(["2026-11-01", "2026-11-05"]); // falls back to period
  });
});

describe.skipIf(!url)("analytics", () => {
  const env = { ...process.env, CARDBIT_SITE: "on", SITE_STAFF_EMAILS: "staff-an@example.com" };
  let staffId = "";
  let buyerId = "";

  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await db.sitePageView.deleteMany();
    await db.siteVisit.deleteMany();
    // Reports read whole tables, so start from empty ones (test files run one at a time).
    await db.siteOpeningFair.deleteMany();
    await db.siteTopup.deleteMany();
    await db.siteOpening.deleteMany();
    await db.siteLedger.deleteMany();
    await db.siteShipment.deleteMany({ where: { idempotencyKey: { startsWith: "an-" } } });
    await db.siteCopy.deleteMany({ where: { receiptKey: { startsWith: "an-" } } });
    await db.siteSession.deleteMany({ where: { id: { startsWith: "an-" } } });
    await db.siteCustomer.deleteMany({ where: { email: { endsWith: "-an@example.com" } } });
    // Accounts other test files left behind are moved out of the report window.
    await db.siteCustomer.updateMany({ data: { createdAt: new Date("2020-01-01T00:00:00Z") } });
    staffId = (await db.siteCustomer.create({ data: { email: "staff-an@example.com" } })).id;
    buyerId = (await db.siteCustomer.create({ data: { email: "buyer-an@example.com" } })).id;
  });
  afterAll(() => db.$disconnect());

  const req = (ua: string, cookies = "", ip = "203.0.113.9") =>
    new Request("https://cardbit.com/api/pulse", { method: "POST", headers: { "user-agent": ua, cookie: cookies, "x-forwarded-for": ip, "sec-fetch-site": "same-origin", host: "cardbit.com" } });
  const jar = (set: string[]) => set.map((c) => c.split(";")[0]).join("; ");

  it("records a visit, its pages and pings; skips bots and cross-site posts", async () => {
    const now = new Date();
    const a = await recordPulse(req(IPHONE), { k: "view", p: "/?utm_source=discord", r: "" }, { db, geo: async () => ({ country: "US", region: "TX" }), env, now: () => now });
    expect(a.recorded).toBe(true);
    const cookies = jar(a.cookies);
    await recordPulse(req(IPHONE, cookies), { k: "view", p: "/packs/gold", r: "" }, { db, geo: null, env, now: () => new Date(now.getTime() + 5000) });
    await recordPulse(req(IPHONE, cookies), { k: "ping", p: "/packs/gold" }, { db, geo: null, env, now: () => new Date(now.getTime() + 60000) });
    await new Promise((r) => setTimeout(r, 50));
    const visits = await db.siteVisit.findMany();
    expect(visits).toHaveLength(1);
    expect(visits[0]).toMatchObject({ source: "discord", device: "mobile", pageviews: 2, landingPath: "/", exitPath: "/packs/gold", newVisitor: true, country: "US", region: "TX" });
    expect(visits[0].lastSeenAt.getTime()).toBe(now.getTime() + 60000);
    expect(await db.sitePageView.count()).toBe(2);

    expect((await recordPulse(req("Googlebot/2.1"), { k: "view", p: "/" }, { db, env })).recorded).toBe(false);
    const cross = new Request("https://cardbit.com/api/pulse", { method: "POST", headers: { "user-agent": MAC, "sec-fetch-site": "cross-site" } });
    expect((await recordPulse(cross, { k: "view", p: "/" }, { db, env })).recorded).toBe(false);
    // A ping with no visit starts nothing.
    expect((await recordPulse(req(MAC), { k: "ping", p: "/" }, { db, env, geo: null })).recorded).toBe(false);
    expect(await db.siteVisit.count()).toBe(1);
  });

  it("starts a new visit after 30 idle minutes and marks the visitor as returning", async () => {
    const t0 = new Date();
    const a = await recordPulse(req(MAC), { k: "view", p: "/" }, { db, geo: null, env, now: () => t0 });
    await recordPulse(req(MAC, jar(a.cookies)), { k: "view", p: "/singles" }, { db, geo: null, env, now: () => new Date(t0.getTime() + 31 * 60_000) });
    const visits = await db.siteVisit.findMany({ orderBy: { startedAt: "asc" } });
    expect(visits).toHaveLength(2);
    expect(visits[1].newVisitor).toBe(false);
    expect(visits[1].visitorId).toBe(visits[0].visitorId);
  });

  it("reports sales, conversion and traffic without staff or demo activity", async () => {
    const now = new Date();
    // Buyer: a visit, a paid top-up and a pack during it, plus an abandoned checkout.
    const v = await db.siteVisit.create({ data: { visitorId: "visitor-buyer-0000001", customerId: buyerId, landingPath: "/", exitPath: "/packs", source: "social", sourceName: "Instagram", device: "mobile", pageviews: 3, startedAt: new Date(now.getTime() - 10 * 60_000), lastSeenAt: new Date(now.getTime() - 60_000), country: "US", region: "TX" } });
    await db.sitePageView.createMany({ data: ["/", "/packs", "/packs"].map((path) => ({ visitId: v.id, path, createdAt: new Date(now.getTime() - 2 * 60_000) })) });
    await db.siteVisit.create({ data: { visitorId: "visitor-anon-00000001", landingPath: "/", exitPath: "/", source: "direct", device: "desktop", pageviews: 1, startedAt: new Date(now.getTime() - 20 * 60_000), lastSeenAt: new Date(now.getTime() - 20 * 60_000) } });
    await db.siteTopup.create({ data: { customerId: buyerId, baseBits: 5000, bonusBits: 0, cents: 5000, status: "CREDITED", paymentId: "an:1", billingState: "TX", billingZip: "75001", createdAt: new Date(now.getTime() - 5 * 60_000) } });
    // Checkout steps (Dec 6 2026): the buyer tapped Pay 2 hours ago and bought 5 minutes ago, so nobody is lost there. Another
    // account tapped Pay and never paid (abandoned); a third only opened Buy Cardbits and closed it (browsed, not abandoned).
    const old = new Date("2020-01-01T00:00:00Z"); // accounts outside the New Account Journey window
    const quitter = (await db.siteCustomer.create({ data: { email: "quitter-an@example.com", createdAt: old } })).id;
    const looker = (await db.siteCustomer.create({ data: { email: "looker-an@example.com", createdAt: old } })).id;
    const ago = (m: number) => new Date(now.getTime() - m * 60_000);
    await db.siteTopup.create({ data: { customerId: quitter, baseBits: 2000, bonusBits: 0, cents: 2000, status: "PENDING", paymentId: "an:q", billingState: "TX", billingZip: "75001", createdAt: ago(100), checkoutSteps: { wallets: "googlePay", tap: ago(99).toISOString(), taps: 2, error: { at: ago(99).toISOString(), msg: "Your card was declined." } } } });
    await db.siteTopup.create({ data: { customerId: looker, baseBits: 1000, bonusBits: 0, cents: 1000, status: "PENDING", paymentId: "an:l1", billingState: "TX", billingZip: "75001", createdAt: ago(80), checkoutSteps: { wallets: "none", card: ago(80).toISOString(), closed: ago(79).toISOString() } } });
    await db.siteTopup.create({ data: { customerId: looker, baseBits: 1000, bonusBits: 0, cents: 1000, status: "PENDING", paymentId: "an:l2", billingState: "TX", billingZip: "75001", createdAt: ago(70) } });
    await db.siteTopup.create({ data: { customerId: buyerId, baseBits: 10000, bonusBits: 500, cents: 10000, status: "PENDING", paymentId: "an:2", billingState: "TX", billingZip: "75001", createdAt: new Date(now.getTime() - 2 * 3600_000), checkoutSteps: { wallets: "none", card: new Date(now.getTime() - 2 * 3600_000).toISOString(), tap: new Date(now.getTime() - 2 * 3600_000).toISOString(), taps: 1 } } });
    // Opened Buy Cardbits and closed it (no Pay tap): only "browsed", never an abandoned checkout.
    await db.siteTopup.create({ data: { customerId: buyerId, baseBits: 1000, bonusBits: 0, cents: 1000, status: "PENDING", paymentId: "an:2b", billingState: "TX", billingZip: "75001", createdAt: new Date(now.getTime() - 90 * 60_000), checkoutSteps: { wallets: "applePay", closed: new Date(now.getTime() - 89 * 60_000).toISOString() } } });
    await db.siteOpening.create({ data: { customerId: buyerId, packId: "cobalt", priceBits: 1234, createdAt: new Date(now.getTime() - 4 * 60_000) } });
    await db.siteOpening.create({ data: { customerId: buyerId, packId: "cobalt", priceBits: 1234, demo: true, createdAt: new Date(now.getTime() - 4 * 60_000) } });
    await db.siteLedger.create({ data: { customerId: buyerId, delta: 800, balanceAfter: 800, kind: "BUYBACK", idempotencyKey: "an:bb", createdAt: new Date(now.getTime() - 3 * 60_000) } });
    // Staff: everything here must be left out.
    await db.siteVisit.create({ data: { visitorId: "visitor-staff-0000001", customerId: staffId, staff: true, landingPath: "/", exitPath: "/", source: "direct", device: "desktop", startedAt: new Date(now.getTime() - 60_000), lastSeenAt: now } });
    await db.siteVisit.create({ data: { visitorId: "visitor-staff-0000001", landingPath: "/", exitPath: "/", source: "direct", device: "desktop", startedAt: new Date(now.getTime() - 90 * 60_000), lastSeenAt: new Date(now.getTime() - 90 * 60_000) } });
    await db.siteTopup.create({ data: { customerId: staffId, baseBits: 50000, bonusBits: 5000, cents: 50000, status: "CREDITED", paymentId: "an:3", billingState: "TX", billingZip: "75001" } });

    const o = await overview(db, {}, { env, now });
    expect(o.current.grossCents).toBe(5000);
    expect(o.current.topups).toMatchObject({ n: 1, paidBits: 5000, bonusBits: 0, abandoned: 1, browsed: 1 });
    expect(o.current.packs).toEqual({ n: 1, bits: 1234 });
    expect(o.current.buybacks).toEqual({ n: 1, bits: 800 });
    expect(o.current.sessions).toBe(2);
    expect(o.current.converted).toBe(1);
    expect(o.current.conversionRate).toBe(0.5);
    expect(o.current.customers.buyers).toBe(1);
    expect(o.series.reduce((s, x) => s + x.cents, 0)).toBe(5000);
    expect(o.topPacks[0]).toMatchObject({ id: "cobalt", n: 1 });

    const l = await live(db, { env, now });
    expect(l.visitors).toBe(1);
    expect(l.pages[0]).toEqual({ key: "/packs", n: 1 });
    expect(l.places[0].key).toBe("TX, US");
    expect(l.feed.map((f) => f.kind)).toEqual(expect.arrayContaining(["topup", "pack", "buyback"]));
    expect(l.feed.some((f) => f.email === "staff-an@example.com")).toBe(false);

    const t = await traffic(db, {}, { env, now });
    expect(t.current.sessions).toBe(2);
    expect(t.current.bounceRate).toBe(0.5);
    expect(t.sources.map((s) => s.key).sort()).toEqual(["direct", "social"]);
    expect(t.referrers[0]).toMatchObject({ key: "Instagram", converted: 1 });
    expect(t.pages[0]).toEqual({ key: "/packs", views: 2, visits: 1 });

    const f = await funnel(db, {}, { env, now });
    expect(f.sessions.map((x) => x.n)).toEqual([2, 1, 1, 1]);
    expect(f.accounts[0].n).toBe(1); // the buyer (staff left out)
    // One payment (the top-up); the pack was paid in Cardbits, so not "Paid Again" (Trevor Dec 6 2026).
    expect(f.accounts.map((x) => x.n)).toEqual([1, 1, 1, 0]);
    // Every checkout where Pay was tapped and nothing was paid after an hour; the buyer's is marked Bought Later.
    expect(f.abandoned.map((a) => [a.email, a.paidLater]).sort()).toEqual([["buyer-an@example.com", true], ["quitter-an@example.com", false]]);
    expect(f.sessions.map((x) => x.step)).toEqual(["Sessions", "Signed In", "Tapped Pay", "Paid"]);

    const s = await sales(db, {}, { env, now });
    expect(s.tiers).toEqual([{ cents: 5000, n: 1, paidBits: 5000, bonusBits: 0 }]);
    expect(s.states).toEqual([{ state: "TX", n: 1, cents: 5000, refundCents: 0, netCents: 5000 }]);
    expect(s.products[0]).toMatchObject({ kind: "pack", n: 1, bits: 1234 });
    expect(s.days.reduce((a, d) => a + d.topupCents, 0)).toBe(5000);
    expect(s.days.reduce((a, d) => a + d.buybackBits, 0)).toBe(800);
    expect(s.days).toHaveLength(30);

    const c = await customers(db, {}, { env, now });
    expect(c.buyers).toMatchObject({ fresh: 1, returning: 0, freshCents: 5000 });
    expect(c.top[0]).toMatchObject({ email: "buyer-an@example.com", cents: 5000, bits: 1234, orders: 1 });
    expect(c.methods).toEqual([{ key: "unknown", n: 1 }]);
    expect(c.cohorts.at(-1)).toMatchObject({ size: 1 });
    expect(c.cohorts.at(-1)!.weeks[0]).toBe(1);
  });
  it("counts likely bots on their own and keeps every real customer in", async () => {
    const now = new Date();
    const at = new Date(now.getTime() - 2 * 60_000);
    let i = 0;
    const visit = async (landingPath: string, extra: Record<string, unknown> = {}) => {
      const v = await db.siteVisit.create({ data: { visitorId: `visitor-bot-test-${String(++i).padStart(6, "0")}`, landingPath, exitPath: landingPath, source: "direct", device: "mobile", browser: "Chrome", os: "Android", country: "GB", startedAt: at, lastSeenAt: at, ...extra } });
      await db.sitePageView.create({ data: { visitId: v.id, path: landingPath, createdAt: at } });
    };
    // Bots: one private page each, never signed in, gone in the same instant.
    for (const path of ["/openings/abc123/reveal", "/vault/abc123", "/shipments/abc123", "/ship-together/select/abc123", "/rip/abc123"]) await visit(path);
    // Real people on Android behind a VPN abroad, each missing one part of the rule.
    await visit("/openings/abc123/reveal", { customerId: buyerId }); // signed in
    await visit("/openings/abc123/reveal", { pageviews: 2 }); // went on to a second page
    await visit("/openings/abc123/reveal", { lastSeenAt: new Date(at.getTime() + 20_000) }); // stayed long enough for a ping
    await visit("/openings/abc123/reveal", { newVisitor: false }); // has been here before
    await visit("/shipments/abc123", { source: "email", utmSource: "klaviyo" }); // tapped a link we sent
    await visit("/packs"); // a public page
    await visit("/vault"); // their own vault, not one card in it

    const o = await overview(db, {}, { env, now });
    expect(o.current).toMatchObject({ sessions: 7, visitors: 7, bots: 5 });
    expect(o.series.reduce((s, x) => s + x.sessions, 0)).toBe(7);
    expect(o.series.reduce((s, x) => s + x.bots, 0)).toBe(5);
    const t = await traffic(db, {}, { env, now });
    expect(t.current).toMatchObject({ sessions: 7, bots: 5 });
    expect(t.landing.reduce((s, x) => s + x.sessions, 0)).toBe(7);
    expect(t.pages.reduce((s, x) => s + x.visits, 0)).toBe(7);
    const l = await live(db, { env, now });
    expect(l).toMatchObject({ visitors: 7, bots: 5 });
    expect(l.today).toMatchObject({ sessions: 7, bots: 5 });
    expect(l.perMinute.reduce((s, x) => s + x.n, 0)).toBe(7);
    const f = await funnel(db, {}, { env, now });
    expect(f.sessions[0]).toEqual({ step: "Sessions", n: 7 });
    expect(f.bots).toBe(5);
    // The buyer signed up in this range from a direct visit; the 7th real visit came from an email.
    expect((await marketing(db, {}, { env, now })).channels.find((x) => x.key === "direct")?.sessions).toBe(6);
    expect(await db.siteVisit.count()).toBe(12); // nothing is deleted
  });

  it("reports pack return, pool health, vault, shipping and rewards cost", async () => {
    const now = new Date();
    await db.sitePack.upsert({ where: { id: "cobalt" }, create: { id: "cobalt", title: "Mystery Pack", priceBits: 1000, active: true, targetEvPct: 110 }, update: { title: "Mystery Pack", priceBits: 1000, cardsPerPack: 1, active: true, targetEvPct: 110 } });
    const card = (k: string, extra: Record<string, unknown>) => ({
      receiptKey: "an-" + k, printingKey: "an-p-" + k, title: "Card " + k, game: "Pokemon", setName: "Base", number: k, name: "Card", finish: "Holo",
      language: "English", condition: "NM", lookKey: "an-l-" + k, faceKey: "an-f-" + k, ...extra,
    });
    const o1 = await db.siteOpening.create({ data: { customerId: buyerId, packId: "cobalt", priceBits: 1000, createdAt: new Date(now.getTime() - 60_000) } });
    const o2 = await db.siteOpening.create({ data: { customerId: buyerId, packId: "cobalt", priceBits: 1000, createdAt: new Date(now.getTime() - 60_000) } });
    const oStaff = await db.siteOpening.create({ data: { customerId: staffId, packId: "cobalt", priceBits: 1000 } });
    await db.siteCopy.create({ data: card("1", { status: "VAULTED", ownerId: buyerId, openingId: o1.id, retailBits: 1500, pulledTier: "Rare" }) });
    await db.siteCopy.create({ data: card("2", { status: "VAULTED", ownerId: staffId, openingId: oStaff.id, retailBits: 90000, pulledTier: "Legendary" }) });
    await db.siteCopy.create({ data: card("3", { status: "REMOVED", openingId: o2.id, retailBits: 500, pulledTier: "Common" }) });
    for (const k of ["4", "5", "6"]) await db.siteCopy.create({ data: card(k, { status: "POOLED", packId: "cobalt", retailBits: 1100 }) });
    await db.siteLedger.create({ data: { customerId: buyerId, delta: 400, balanceAfter: 400, kind: "BUYBACK", ref: (await db.siteCopy.findFirstOrThrow({ where: { receiptKey: "an-3" } })).id, idempotencyKey: "an:bb3" } });
    await db.siteLedger.create({ data: { customerId: buyerId, delta: 200, balanceAfter: 600, kind: "REWARD", idempotencyKey: "welcome:email:" + buyerId } });
    await db.siteLedger.create({ data: { customerId: staffId, delta: 9999, balanceAfter: 9999, kind: "REWARD", idempotencyKey: "welcome:email:" + staffId } });
    const ship = { toName: "Ash", toAddress: {}, cardCount: 2, idempotencyKey: "", processBy: new Date(now.getTime() - 3600_000), customerId: buyerId };
    await db.siteShipment.create({ data: { ...ship, idempotencyKey: "an-s1", status: "PAID", feeKind: "USD", feeCents: 600 } });
    await db.siteShipment.create({ data: { ...ship, idempotencyKey: "an-s2", status: "DELIVERED", feeKind: "CARDBITS", feeBits: 600, postageCents: 450, shippedAt: new Date(now.getTime() - 1800_000), createdAt: new Date(now.getTime() - 3600_000), deliveredAt: now } });

    const m = await metrics(db, {}, { env, now });
    expect(m.packs).toMatchObject({ opened: 2, bits: 2000, cards: 2, valueBits: 2000, returnPct: 1, soldBack: 1, buybackBits: 400, buybackRate: 0.5, netBits: 1600 });
    expect(m.tiers.map((t) => t.tier).sort()).toEqual(["Common", "Rare"]);
    expect(m.pools.find((p) => p.id === "cobalt")).toMatchObject({ cards: 3, packsLeft: 3, valueBits: 3300, evPct: 1.1, targetPct: 1.1 });
    expect(m.vault).toMatchObject({ cards: 1, valueBits: 1500, holders: 1 });
    expect(m.shipping).toMatchObject({ requests: 2, cards: 4, feeCents: 600, feeBits: 600, postageCents: 450, shipped: 1, delivered: 1, avgHoursToShip: 0.5, netCents: 750, late: 1 });
    expect(m.rewards).toEqual({ bits: 200, rows: [{ kind: "REWARD", source: "welcome", n: 1, bits: 200 }] });
  });
  it("compares today with yesterday up to the same time, on every report", async () => {
    const now = new Date();
    const dayMs = 864e5;
    // Yesterday: one top-up an hour before this time of day, one two hours after it (not counted against today so far).
    await db.siteTopup.create({ data: { customerId: buyerId, baseBits: 1000, bonusBits: 0, cents: 1000, status: "CREDITED", paymentId: "an:y1", billingState: "TX", billingZip: "75001", createdAt: new Date(now.getTime() - dayMs - 3600_000) } });
    await db.siteTopup.create({ data: { customerId: buyerId, baseBits: 5000, bonusBits: 0, cents: 5000, status: "CREDITED", paymentId: "an:y2", billingState: "TX", billingZip: "75001", createdAt: new Date(now.getTime() - dayMs + 2 * 3600_000) } });
    await db.siteTopup.create({ data: { customerId: buyerId, baseBits: 2000, bonusBits: 0, cents: 2000, status: "CREDITED", paymentId: "an:t1", billingState: "TX", billingZip: "75001", createdAt: new Date(now.getTime() - 60_000) } });
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
    const midnight = zonedMidnight(day);
    // Only meaningful once yesterday's top-ups fall on yesterday (the test may run just after midnight).
    if (now.getTime() - midnight.getTime() < 3 * 3600_000 || midnight.getTime() + dayMs - now.getTime() < 3 * 3600_000) return;
    const o = await overview(db, { from: day, to: day }, { env, now });
    expect(o.current.grossCents).toBe(2000);
    expect(o.previous!.grossCents).toBe(1000);
    expect(o.previousRange!.until).toBe(new Date(now.getTime() - dayMs).toISOString());
    const whole = await overview(db, { from: day, to: day, compare: "none" }, { env, now });
    expect(whole.previous).toBeNull();
    expect(whole.previousRange).toBeNull();
    const s = await sales(db, { from: day, to: day }, { env, now });
    expect(s.previous!.days.reduce((a, d) => a + d.topupCents, 0)).toBe(1000);
    const l = await live(db, { env, now });
    expect(l.today.grossCents).toBe(2000);
    expect(l.yesterday.grossCents).toBe(1000);
  });
  it("credits signups and top-ups to the first visit's channel and reports consent", async () => {
    const now = new Date();
    await db.siteMarketing.deleteMany({ where: { customerId: { in: [buyerId, staffId] } } });
    await db.siteVisit.create({ data: { visitorId: "visitor-mk-000000001", customerId: buyerId, landingPath: "/", exitPath: "/", source: "social", sourceName: "TikTok", utmSource: "tiktok", utmCampaign: "launch", device: "mobile", startedAt: new Date(now.getTime() - 3 * 864e5), lastSeenAt: new Date(now.getTime() - 3 * 864e5) } });
    await db.siteVisit.create({ data: { visitorId: "visitor-mk-000000001", customerId: buyerId, landingPath: "/", exitPath: "/", source: "direct", device: "mobile", startedAt: new Date(now.getTime() - 864e5), lastSeenAt: new Date(now.getTime() - 864e5) } });
    await db.siteTopup.create({ data: { customerId: buyerId, baseBits: 5000, bonusBits: 0, cents: 5000, status: "CREDITED", paymentId: "an:mk1", billingState: "TX", billingZip: "75001" } });
    await db.siteTopup.create({ data: { customerId: staffId, baseBits: 5000, bonusBits: 0, cents: 5000, status: "CREDITED", paymentId: "an:mk2", billingState: "TX", billingZip: "75001" } });
    await db.siteMarketing.create({ data: { customerId: buyerId, emailOptInAt: now, smsRequestedAt: now } });
    await db.siteMarketing.create({ data: { customerId: staffId, emailOptInAt: now, smsRequestedAt: now, smsConfirmedAt: now } });
    const m = await marketing(db, {}, { env, now });
    expect(m.channels.find((c) => c.key === "social")).toMatchObject({ signups: 1, buyers: 1, cents: 5000, sessions: 1, signupRate: 1 });
    expect(m.channels.find((c) => c.key === "direct")).toBeUndefined();
    expect(m.campaigns).toEqual([{ key: "tiktok / launch", signups: 1, buyers: 1, cents: 5000 }]);
    expect(m.consent).toMatchObject({ accounts: 1, email: 1, emailRate: 1, smsAsked: 1, sms: 0, emailList: 1, smsList: 0 });
  });
  it("counts only customers who spent money as buyers, not free-Cardbit pack openers", async () => {
    const now = new Date();
    const before = { o: await overview(db, {}, { env, now }), c: await customers(db, {}, { env, now }), s: await sales(db, {}, { env, now }) };
    const freeId = (await db.siteCustomer.create({ data: { email: "free-an@example.com" } })).id;
    await db.siteLedger.create({ data: { customerId: freeId, delta: 500, balanceAfter: 500, kind: "REWARD", idempotencyKey: "an:free-reward" } });
    await db.siteOpening.create({ data: { customerId: freeId, packId: "cobalt", priceBits: 500, createdAt: new Date(now.getTime() - 60_000) } });
    const o = await overview(db, {}, { env, now });
    const c = await customers(db, {}, { env, now });
    const s = await sales(db, {}, { env, now });
    expect(o.current.packs.n).toBe(before.o.current.packs.n + 1);
    expect(o.current.customers.buyers).toBe(before.o.current.customers.buyers);
    expect(c.buyers.fresh + c.buyers.returning).toBe(before.c.buyers.fresh + before.c.buyers.returning);
    expect(c.lifetime.buyers).toBe(before.c.lifetime.buyers);
    expect(c.lifetime.customers).toBe(before.c.lifetime.customers + 1);
    expect(c.top.some((t) => t.email === "free-an@example.com")).toBe(false);
    const pack = (x: typeof s) => x.products.find((p) => p.kind === "pack" && p.key === "Mystery Pack");
    expect(pack(s)?.buyers ?? 0).toBe(pack(before.s)?.buyers ?? 0);

    // A Pack Pass payment makes them a paying customer.
    const sub = await db.siteSubscription.create({ data: { customerId: freeId, tier: "plus", status: "ACTIVE", provider: "stripe", providerRef: "an:free-sub", currentPeriodEnd: new Date(now.getTime() + 864e5) } });
    await db.siteSubscriptionPayment.create({ data: { subscriptionId: sub.id, customerId: freeId, paymentId: "an:free-pass", cents: 2499, paidBits: 2499, bonusBits: 0, periodStart: now, periodEnd: new Date(now.getTime() + 864e5), createdAt: new Date(now.getTime() - 30_000) } });
    const c2 = await customers(db, {}, { env, now });
    expect(c2.lifetime.buyers).toBe(before.c.lifetime.buyers + 1);
    expect(c2.top.find((t) => t.email === "free-an@example.com")).toMatchObject({ cents: 2499, bits: 500, orders: 1 });
  });
});
