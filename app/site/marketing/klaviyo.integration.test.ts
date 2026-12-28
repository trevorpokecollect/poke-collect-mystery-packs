import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { klaviyoConfig, METRICS, noteShortfall, resetKlaviyoAccountCheck, runKlaviyoSync, unsubscribeAddress, type Fetch } from "./klaviyo.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const env = { KLAVIYO_PRIVATE_KEY: "pk_test", KLAVIYO_EMAIL_LIST_ID: "LIST1", SITE_ORIGIN: "https://cardbit.com", KLAVIYO_RESTOCK_EVENTS: "on" } as NodeJS.ProcessEnv;

type Call = { method: string; path: string; body: any };
function fakeKlaviyo(org = "Cardbit", fail?: (c: Call) => number | null) {
  const calls: Call[] = [];
  const f = (async (input: string, init: RequestInit) => {
    const c = { method: init.method!, path: String(input).replace("https://a.klaviyo.com/api", ""), body: init.body ? JSON.parse(String(init.body)) : null };
    calls.push(c);
    const status = fail?.(c) ?? null;
    if (status) return new Response("nope", { status });
    if (c.path === "/accounts") return new Response(JSON.stringify({ data: [{ attributes: { contact_information: { organization_name: org } } }] }), { status: 200 });
    return new Response("", { status: 202 });
  }) as unknown as Fetch;
  return { calls, fetch: f };
}

const wipe = async () => {
  await db.siteKlaviyoEvent.deleteMany();
  await db.siteMarketing.deleteMany();
  await db.siteLedger.deleteMany({ where: { idempotencyKey: { startsWith: "welcome:sms:" } } });
  await db.siteSharedValue.deleteMany({ where: { key: { in: ["klaviyo-sms-backfill", "klaviyo-sms-poll", "klaviyo-erased-unsub"] } } });
  await db.siteTopup.deleteMany({ where: { billingZip: "00000" } });
  await db.siteWant.deleteMany();
  await db.siteCopyEvent.deleteMany({ where: { actor: "klaviyo-test" } });
  await db.siteCopy.deleteMany({ where: { receiptKey: { startsWith: "kl-test" } } });
  await db.siteOpening.deleteMany({ where: { packId: "kl-pack" } });
  await db.siteRestock.deleteMany({ where: { packId: "kl-pack" } });
  await db.sitePack.deleteMany({ where: { id: "kl-pack" } });
  await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@klaviyo.test" } } });
};

describe("klaviyoConfig", () => {
  it("is off without a key or with KLAVIYO_SYNC=off", () => {
    expect(klaviyoConfig({} as NodeJS.ProcessEnv)).toBeNull();
    expect(klaviyoConfig({ ...env, KLAVIYO_SYNC: "off" })).toBeNull();
    expect(klaviyoConfig(env)?.emailListId).toBe("LIST1");
  });
});

describe.skipIf(!url)("site Klaviyo sync", () => {
  let fan: Awaited<ReturnType<typeof db.siteCustomer.create>>, quiet: typeof fan;
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    resetKlaviyoAccountCheck();
    await wipe();
    // Older than the 30-day Created Account window, so only the event under test is queued.
    const longAgo = new Date(Date.now() - 40 * 86400_000);
    fan = await db.siteCustomer.create({ data: { email: "fan@klaviyo.test", name: "Ash Ketch", createdAt: longAgo } });
    quiet = await db.siteCustomer.create({ data: { email: "quiet@klaviyo.test", createdAt: longAgo } });
    await db.siteMarketing.create({ data: { customerId: fan.id, emailOptInAt: new Date(Date.now() - 60_000) } });
    await db.sitePack.create({ data: { id: "kl-pack", title: "Gold Pack", priceBits: 3899, active: true } });
  });
  afterAll(async () => {
    await wipe();
    await db.$disconnect();
  });

  it("does nothing without a key", async () => {
    const k = fakeKlaviyo();
    expect(await runKlaviyoSync({ db, env: {} as NodeJS.ProcessEnv, fetch: k.fetch })).toEqual({ enabled: false });
    expect(k.calls).toHaveLength(0);
  });

  it("refuses a key from another Klaviyo account (e.g. Poke-Collect)", async () => {
    const k = fakeKlaviyo("Poke-Collect");
    await db.siteTopup.create({ data: { customerId: fan.id, baseBits: 1000, bonusBits: 0, cents: 1000, billingState: "TN", billingZip: "00000" } });
    const r = await runKlaviyoSync({ db, env, fetch: k.fetch });
    expect(r).toMatchObject({ enabled: false, reason: "wrong_account" });
    expect(k.calls.map((c) => c.path)).toEqual(["/accounts"]);
    expect(await db.siteKlaviyoEvent.count()).toBe(0);
  });

  it("waits and retries a throttled account check instead of failing the sync (Dec 5 2026)", async () => {
    let throttled = 2;
    const k = fakeKlaviyo("Cardbit", (c) => (c.path === "/accounts" && throttled-- > 0 ? 429 : null));
    const waits: number[] = [];
    const r = await runKlaviyoSync({ db, env, fetch: k.fetch, sleep: async (ms) => { waits.push(ms); } });
    expect(r).toMatchObject({ enabled: true });
    expect(k.calls.filter((c) => c.path === "/accounts")).toHaveLength(3);
    expect(waits).toHaveLength(2);
  });

  it("gives up after three throttled account checks", async () => {
    const k = fakeKlaviyo("Cardbit", (c) => (c.path === "/accounts" ? 429 : null));
    await expect(runKlaviyoSync({ db, env, fetch: k.fetch, sleep: async () => {} })).rejects.toThrow(/429/);
    expect(k.calls.filter((c) => c.path === "/accounts")).toHaveLength(3);
  });

  it("subscribes opted-in customers to the Email List and marks them synced", async () => {
    await db.siteMarketing.create({ data: { customerId: quiet.id, emailOptInAt: new Date(Date.now() - 120_000), emailOptOutAt: new Date(Date.now() - 60_000) } });
    const k = fakeKlaviyo();
    await runKlaviyoSync({ db, env, fetch: k.fetch });
    const sub = k.calls.find((c) => c.path === "/profile-subscription-bulk-create-jobs")!;
    expect(sub.body.data.relationships.list.data.id).toBe("LIST1");
    expect(sub.body.data.attributes.profiles.data.map((p: any) => p.attributes.email)).toEqual(["fan@klaviyo.test"]);
    const unsub = k.calls.find((c) => c.path === "/profile-subscription-bulk-delete-jobs")!;
    expect(unsub.body.data.attributes.profiles.data[0].attributes.email).toBe("quiet@klaviyo.test");
    expect(unsub.body.data.relationships).toBeUndefined();
    expect(await db.siteMarketing.count({ where: { syncedAt: null } })).toBe(0);
    // Second pass: nothing changed, nothing re-sent.
    const k2 = fakeKlaviyo();
    await runKlaviyoSync({ db, env, fetch: k2.fetch });
    expect(k2.calls.filter((c) => c.path.startsWith("/profile-subscription"))).toHaveLength(0);
  });

  it("unsubscribes accounts closed after their last sync, 100 per call, once, and leaves open and erased ones alone", async () => {
    const smsEnv = { ...env, KLAVIYO_SMS_LIST_ID: "TEXT1" } as NodeJS.ProcessEnv;
    await db.siteSharedValue.create({ data: { key: "klaviyo-sms-backfill", value: {} } });
    const hour = (n: number) => new Date(Date.now() - n * 3600_000);
    const people = Array.from({ length: 230 }, (_, i) => ({ id: `kl-closed-${i}`, email: `closed${i}@klaviyo.test`, createdAt: hour(900), closedAt: hour(1) }));
    await db.siteCustomer.createMany({ data: people });
    await db.siteMarketing.createMany({
      data: people.map((p, i) => ({ customerId: p.id, emailOptInAt: hour(20), syncedAt: hour(20), ...(i < 120 ? { smsPhone: `+1205555${String(1000 + i)}`, smsRequestedAt: hour(20), smsConfirmedAt: hour(19) } : {}) })),
    });
    // Synced after it closed (an erased account's placeholder address must never be sent), frozen but open, and open.
    await db.siteCustomer.create({ data: { id: "kl-gone", email: "gone@klaviyo.test", createdAt: hour(900), closedAt: hour(3) } });
    await db.siteMarketing.create({ data: { customerId: "kl-gone", emailOptInAt: hour(20), emailOptOutAt: hour(2), syncedAt: hour(2) } });
    await db.siteCustomer.update({ where: { id: quiet.id }, data: { frozenAt: hour(1) } });
    await db.siteMarketing.create({ data: { customerId: quiet.id, emailOptInAt: hour(20), syncedAt: hour(20) } });
    await db.siteMarketing.update({ where: { customerId: fan.id }, data: { syncedAt: hour(20) } });

    const sent = { email: [] as string[], sms: [] as string[] };
    for (let pass = 0; pass < 3; pass++) {
      const k = fakeKlaviyo();
      await runKlaviyoSync({ db, env: smsEnv, fetch: k.fetch });
      expect(k.calls.filter((c) => c.path === "/profile-subscription-bulk-create-jobs")).toHaveLength(0);
      const unsubs = k.calls.filter((c) => c.path === "/profile-subscription-bulk-delete-jobs");
      if (pass === 2) expect(unsubs).toHaveLength(0);
      for (const u of unsubs) {
        const profiles = u.body.data.attributes.profiles.data as any[];
        expect(profiles.length).toBeLessThanOrEqual(100);
        for (const p of profiles) (p.attributes.subscriptions.sms ? sent.sms : sent.email).push(p.attributes.email);
      }
    }
    expect(new Set(sent.email)).toEqual(new Set(people.map((p) => p.email)));
    expect(sent.email).toHaveLength(230);
    expect(sent.sms).toHaveLength(120);
    // Our records say so too, so a reopened account isn't shown as subscribed. The open and erased ones are as they were.
    const row = (id: string) => db.siteMarketing.findUniqueOrThrow({ where: { customerId: id } });
    expect(await row("kl-closed-0")).toMatchObject({ emailOptOutAt: people[0].closedAt, smsOptOutAt: people[0].closedAt, emailSource: "closed", smsSource: "closed" });
    expect(await row("kl-closed-200")).toMatchObject({ emailOptOutAt: people[200].closedAt, smsOptOutAt: null, smsSource: null });
    expect(await row(quiet.id)).toMatchObject({ emailOptOutAt: null });
    expect((await row("kl-gone")).emailSource).toBeNull();
    await db.siteCustomer.update({ where: { id: "kl-closed-0" }, data: { closedAt: null } });
    const k = fakeKlaviyo();
    await runKlaviyoSync({ db, env: smsEnv, fetch: k.fetch });
    expect(k.calls.filter((c) => c.path.startsWith("/profile-subscription"))).toHaveLength(0);
  });

  it("once: finds people who deleted their account by account id and unsubscribes them, unless the address is used again", async () => {
    const ids = ["kl-erased-1", "kl-erased-2", "kl-erased-3"];
    await db.siteCustomer.deleteMany({ where: { id: { in: ids } } });
    await db.siteCustomer.createMany({ data: ids.map((id) => ({ id, email: `${id}@erased.cardbit.invalid`, closedAt: new Date() })) });
    const profiles = [
      { email: "old1@klaviyo.test", phone_number: "+12055550001" },
      { email: "FAN@klaviyo.test", phone_number: null }, // signed up again
      { email: "old3@klaviyo.test", phone_number: null },
    ];
    const run = async (status = 200) => {
      const k = fakeKlaviyo("Cardbit", (c) => (c.path.startsWith("/profiles?") && status !== 200 ? status : null));
      const f = (async (input: string, init: RequestInit) => {
        const r = await (k.fetch as unknown as typeof fetch)(input, init);
        return String(input).includes("/profiles?") && r.ok ? new Response(JSON.stringify({ data: profiles.map((attributes) => ({ attributes })) })) : r;
      }) as unknown as Fetch;
      expect(await runKlaviyoSync({ db, env, fetch: f })).toMatchObject({ enabled: true });
      return { asked: k.calls.filter((c) => c.path.startsWith("/profiles?")).map((c) => decodeURIComponent(c.path)), stops: k.calls.filter((c) => c.path === "/profile-subscription-bulk-delete-jobs").map((c) => c.body.data.attributes.profiles.data[0].attributes) };
    };
    expect((await run(500)).stops).toHaveLength(0); // Klaviyo down: the rest of the sync still ran, and it tries again
    const r = await run();
    for (const id of ids) expect(r.asked[0]).toContain(`"${id}"`);
    expect(r.stops.map((a) => [a.email, a.phone_number, Object.keys(a.subscriptions)])).toEqual([
      ["old1@klaviyo.test", undefined, ["email"]], ["old1@klaviyo.test", "+12055550001", ["sms"]], ["old3@klaviyo.test", undefined, ["email"]],
    ]);
    expect(await run()).toEqual({ asked: [], stops: [] });
    await db.siteCustomer.deleteMany({ where: { id: { in: ids } } });
  });

  it("takes one address off email, and off texts when Klaviyo knows a number (it refuses texts without one)", async () => {
    const ask = async (phone: string | null, refuseSms = false) => {
      const calls: Call[] = [];
      const f = (async (input: string, init: RequestInit) => {
        const c = { method: init.method!, path: String(input).replace("https://a.klaviyo.com/api", ""), body: init.body ? JSON.parse(String(init.body)) : null };
        calls.push(c);
        if (c.path === "/accounts") return new Response(JSON.stringify({ data: [{ attributes: { contact_information: { organization_name: "Cardbit" } } }] }));
        if (c.method === "GET") return new Response(JSON.stringify({ data: [{ attributes: { phone_number: phone } }] }));
        const a = c.body.data.attributes.profiles.data[0].attributes;
        if (a.subscriptions.sms && (refuseSms || !a.phone_number)) return new Response("'phone_number' must not be empty", { status: 400 });
        return new Response("", { status: 202 });
      }) as unknown as Fetch;
      const r = await unsubscribeAddress({ db, env, fetch: f }, "left+1@klaviyo.test").catch(() => "refused");
      return { r, find: decodeURIComponent(calls.find((c) => c.path.startsWith("/profiles"))!.path), stops: calls.filter((c) => c.path.startsWith("/profile-sub")).map((c) => c.body.data.attributes.profiles.data[0].attributes) };
    };
    const off = { marketing: { consent: "UNSUBSCRIBED" } };
    const email = { email: "left+1@klaviyo.test", subscriptions: { email: off } };
    const a = await ask(null);
    expect(a).toMatchObject({ r: { klaviyo: "unsubscribed" }, stops: [email] });
    expect(a.find).toContain('equals(email,"left+1@klaviyo.test")');
    expect((await ask("+12055551234")).stops).toEqual([email, { email: "left+1@klaviyo.test", phone_number: "+12055551234", subscriptions: { sms: off } }]);
    expect((await ask("+12055551234", true)).stops[0]).toEqual(email);
  });

  it("sends flow events only for customers with consent, once each", async () => {
    const t = await db.siteTopup.create({ data: { customerId: fan.id, baseBits: 1000, bonusBits: 0, cents: 1000, billingState: "TN", billingZip: "00000" } });
    await db.siteTopup.create({ data: { customerId: quiet.id, baseBits: 1000, bonusBits: 0, cents: 1000, billingState: "TN", billingZip: "00000" } });
    const k = fakeKlaviyo();
    await runKlaviyoSync({ db, env, fetch: k.fetch });
    const events = k.calls.filter((c) => c.path === "/events");
    expect(events).toHaveLength(1);
    const a = events[0].body.data.attributes;
    expect(a.metric.data.attributes.name).toBe(METRICS.topupStarted);
    expect(a.profile.data.attributes).toMatchObject({ email: "fan@klaviyo.test", external_id: fan.id, first_name: "Ash" });
    expect(a.properties.checkout_url).toBe("https://cardbit.com/cardbits");
    expect(a.unique_id).toBe(`topup-started:${t.id}`);

    await db.siteTopup.update({ where: { id: t.id }, data: { status: "CREDITED" } });
    const k2 = fakeKlaviyo();
    await runKlaviyoSync({ db, env, fetch: k2.fetch });
    expect(k2.calls.filter((c) => c.path === "/events").map((c) => c.body.data.attributes.metric.data.attributes.name)).toEqual([METRICS.toppedUp]);
  });

  it("sends Created Account once for accounts from the last 30 days with consent (Dec 21 2026)", async () => {
    const fresh = await db.siteCustomer.create({ data: { email: "new@klaviyo.test", signupMethod: "google", createdAt: new Date(Date.now() - 3 * 86400_000) } });
    const later = await db.siteCustomer.create({ data: { email: "later@klaviyo.test", signupMethod: "email" } });
    const demo = await db.siteCustomer.create({ data: { email: "demo@klaviyo.test", signupMethod: "demo" } });
    await db.siteMarketing.create({ data: { customerId: fresh.id, emailOptInAt: new Date() } });
    await db.siteMarketing.create({ data: { customerId: demo.id, emailOptInAt: new Date() } });
    const created = (k: ReturnType<typeof fakeKlaviyo>) => k.calls.filter((c) => c.path === "/events" && c.body.data.attributes.metric.data.attributes.name === METRICS.created).map((c) => c.body.data.attributes);
    const k = fakeKlaviyo();
    await runKlaviyoSync({ db, env, fetch: k.fetch });
    expect(created(k).map((a) => a.unique_id)).toEqual([`created:${fresh.id}`]);
    expect(created(k)[0].properties).toMatchObject({ signup_method: "google" });
    // Consent that arrives after signup still gets the event; nobody gets it twice.
    await db.siteMarketing.create({ data: { customerId: later.id, emailOptInAt: new Date() } });
    const k2 = fakeKlaviyo();
    await runKlaviyoSync({ db, env, fetch: k2.fetch });
    expect(created(k2).map((a) => a.unique_id)).toEqual([`created:${later.id}`]);
  });

  it("queues back-in-stock, restock and browse events with new-site links", async () => {
    const copy = await db.siteCopy.create({
      data: { receiptKey: "kl-test:1", printingKey: "pk-charizard", title: "Charizard ex", game: "Pokemon", setName: "Obsidian Flames", number: "125", name: "Charizard ex", finish: "Holo", language: "English", condition: "NM", lookKey: "kl1", faceKey: "kl1", status: "FOR_SALE" },
    });
    await db.siteCopyEvent.create({ data: { copyId: copy.id, fromStatus: "DRAFT", toStatus: "FOR_SALE", actor: "klaviyo-test", reason: "listed" } });
    await db.siteWant.create({ data: { customerId: fan.id, cardKey: "pk-charizard" } });
    await db.siteOpening.create({ data: { customerId: fan.id, packId: "kl-pack", priceBits: 3899, createdAt: new Date(Date.now() - 5 * 86400_000) } });
    await db.siteRestock.create({ data: { packId: "kl-pack", status: "LIVE", version: 2, poolHash: "h2", liveAt: new Date() } });
    await db.siteRestock.create({ data: { packId: "kl-pack", status: "LIVE", version: 3, poolHash: "h3", liveAt: new Date(), auto: true } });
    const visit = await db.siteVisit.create({ data: { visitorId: "v", customerId: fan.id, landingPath: "/", exitPath: "/", source: "direct", device: "desktop" } });
    await db.sitePageView.create({ data: { visitId: visit.id, path: "/packs/kl-pack" } });

    const k = fakeKlaviyo();
    await runKlaviyoSync({ db, env, fetch: k.fetch });
    const byMetric = new Map(k.calls.filter((c) => c.path === "/events").map((c) => [c.body.data.attributes.metric.data.attributes.name, c.body.data.attributes.properties]));
    expect(byMetric.get(METRICS.backInStock)).toMatchObject({ item_name: "Charizard ex", condition_display: "NM" });
    expect(byMetric.get(METRICS.backInStock).item_url).toMatch(/^https:\/\/cardbit\.com\/shop\/s_[0-9a-f]{20}$/);
    expect(byMetric.get(METRICS.restocked)).toMatchObject({ edition_name: "Gold Pack", edition_key: "gold", item_url: "https://cardbit.com/packs/kl-pack", restock_version: 2 });
    expect(byMetric.get(METRICS.viewed)).toMatchObject({ item_type: "pack", item_url: "https://cardbit.com/packs/kl-pack" });
    // The automatic hourly restock does not email anyone.
    expect(await db.siteKlaviyoEvent.count({ where: { metric: METRICS.restocked } })).toBe(1);
    await db.siteVisit.delete({ where: { id: visit.id } });
    await db.sitePageView.deleteMany({ where: { visitId: visit.id } });
  });

  it("Started Top-Up says which bonus that person can earn (Dec 6 2026)", async () => {
    // First purchase: first_topup true and no code. Repeat buyer: the COMEBACK10 code while active and unused.
    await db.sitePromoCode.deleteMany({ where: { code: "COMEBACK10" } });
    await db.sitePromoCode.create({ data: { code: "COMEBACK10", kind: "PERCENT", value: 10, maxBonusBits: 1000 } });
    const first = await db.siteTopup.create({ data: { customerId: fan.id, baseBits: 1000, bonusBits: 0, cents: 1000, billingState: "TN", billingZip: "00000" } });
    const k = fakeKlaviyo();
    await runKlaviyoSync({ db, env, fetch: k.fetch });
    const a = k.calls.find((c) => c.path === "/events" && c.body.data.attributes.unique_id === `topup-started:${first.id}`)!.body.data.attributes;
    expect(a.properties).toMatchObject({ first_topup: true, comeback_code: null });
    expect(typeof a.properties.held_cardbits).toBe("number");

    await db.siteKlaviyoEvent.deleteMany();
    await db.siteTopup.update({ where: { id: first.id }, data: { status: "CREDITED" } });
    const again = await db.siteTopup.create({ data: { customerId: fan.id, baseBits: 5000, bonusBits: 0, cents: 5000, billingState: "TN", billingZip: "00000" } });
    const k2 = fakeKlaviyo();
    await runKlaviyoSync({ db, env, fetch: k2.fetch });
    const b = k2.calls.find((c) => c.path === "/events" && c.body.data.attributes.unique_id === `topup-started:${again.id}`)!.body.data.attributes;
    expect(b.properties).toMatchObject({ first_topup: false, held_cardbits: 0, comeback_code: "COMEBACK10", comeback_url: "https://cardbit.com/cardbits?promo=COMEBACK10" });

    // Already used the code: no code offered.
    await db.siteKlaviyoEvent.deleteMany();
    await db.siteTopup.update({ where: { id: first.id }, data: { promoCode: "COMEBACK10" } });
    const third = await db.siteTopup.create({ data: { customerId: fan.id, baseBits: 1000, bonusBits: 0, cents: 1000, billingState: "TN", billingZip: "00000" } });
    const k3 = fakeKlaviyo();
    await runKlaviyoSync({ db, env, fetch: k3.fetch });
    const c3 = k3.calls.find((c) => c.path === "/events" && c.body.data.attributes.unique_id === `topup-started:${third.id}`)!.body.data.attributes;
    expect(c3.properties).toMatchObject({ first_topup: false, comeback_code: null });
    await db.siteTopup.deleteMany({ where: { billingZip: "00000" } });
    await db.sitePromoCode.deleteMany({ where: { code: "COMEBACK10" } });
  });

  it("queues retention events: low balance, hit waiting to ship, Pack Pass invite data (Dec 6 2026)", async () => {
    const h = 3600_000;
    await db.sitePack.create({ data: { id: "kl-cheap", title: "Wildcard Pack", priceBits: 500, active: true } });
    await db.sitePack.create({ data: { id: "kl-gone", title: "Old Limited Pack", priceBits: 100, active: true, limitedUntil: new Date(Date.now() - h) } });
    // Low balance: last paid opening 2h ago, 300 Cardbits left (< 500 Wildcard).
    await db.siteWallet.upsert({ where: { customerId: fan.id }, create: { customerId: fan.id, balance: 300 }, update: { balance: 300 } });
    const recent = await db.siteOpening.create({ data: { customerId: fan.id, packId: "kl-pack", priceBits: 3899, createdAt: new Date(Date.now() - 2 * h) } });
    // Hit: Legendary + Epic pulled 30h ago still in the Vault; a Rare doesn't count; a sold-back Legendary doesn't count.
    const hitOpen = await db.siteOpening.create({ data: { customerId: fan.id, packId: "kl-pack", priceBits: 3899, createdAt: new Date(Date.now() - 30 * h) } });
    const base = { game: "Pokemon", setName: "151", number: "1", finish: "Holo", language: "English", condition: "NM", lookKey: "k", faceKey: "k", ownerId: fan.id, openingId: hitOpen.id };
    await db.siteCopy.create({ data: { ...base, receiptKey: "kl-test:h1", printingKey: "pk-epic", title: "Venusaur ex", name: "Venusaur ex", status: "VAULTED", pulledTier: "Epic", retailBits: 9000 } });
    await db.siteCopy.create({ data: { ...base, receiptKey: "kl-test:h2", printingKey: "pk-leg", title: "Charizard ex", name: "Charizard ex", status: "VAULTED", pulledTier: "Legendary", retailBits: 5000, image: "https://img/x.png" } });
    await db.siteCopy.create({ data: { ...base, receiptKey: "kl-test:h3", printingKey: "pk-rare", title: "Pikachu", name: "Pikachu", status: "VAULTED", pulledTier: "Rare" } });
    await db.siteCopy.create({ data: { ...base, receiptKey: "kl-test:h4", printingKey: "pk-sold", title: "Mew ex", name: "Mew ex", status: "FOR_SALE", pulledTier: "Legendary", ownerId: null } });
    // Third credited top-up.
    for (let i = 3; i >= 1; i--)
      await db.siteTopup.create({ data: { customerId: fan.id, baseBits: 1000, bonusBits: 0, cents: 1000, status: "CREDITED", billingState: "TN", billingZip: "00000", createdAt: new Date(Date.now() - i * h) } });

    const k = fakeKlaviyo();
    await runKlaviyoSync({ db, env, fetch: k.fetch });
    const sent = k.calls.filter((c) => c.path === "/events").map((c) => c.body.data.attributes);
    const low = sent.filter((a) => a.metric.data.attributes.name === METRICS.lowBalance);
    expect(low).toHaveLength(1);
    expect(low[0].properties).toMatchObject({ balance: 300, cheapest_pack_cardbits: 500, cheapest_pack_name: "Wildcard Pack", has_topped_up: true, topup_url: "https://cardbit.com/cardbits" });
    expect(low[0].unique_id).toBe(`low-balance:${fan.id}:${recent.id}`);
    const hits = sent.filter((a) => a.metric.data.attributes.name === METRICS.hitWaiting);
    expect(hits).toHaveLength(1);
    expect(hits[0].properties).toMatchObject({ item_name: "Charizard ex", tier: "Legendary", hits_held: 2, item_image_url: "https://img/x.png", vault_url: "https://cardbit.com/vault" });
    expect(JSON.stringify(hits[0].properties)).not.toMatch(/retail|5000|9000/);
    const counts = sent.filter((a) => a.metric.data.attributes.name === METRICS.toppedUp).map((a) => a.properties.topup_count).sort();
    expect(counts).toEqual([1, 2, 3]);
    expect(sent.find((a) => a.metric.data.attributes.name === METRICS.toppedUp).properties).toMatchObject({ pack_pass_active: false, pass_url: "https://cardbit.com/pass" });

    // Mid-session (opened 10 min ago) or enough for the cheapest pack: no low balance event.
    await db.siteKlaviyoEvent.deleteMany();
    await db.siteOpening.create({ data: { customerId: fan.id, packId: "kl-pack", priceBits: 3899, createdAt: new Date(Date.now() - 10 * 60_000) } });
    const k2 = fakeKlaviyo();
    await runKlaviyoSync({ db, env, fetch: k2.fetch });
    expect(k2.calls.filter((c) => c.path === "/events" && c.body.data.attributes.metric.data.attributes.name === METRICS.lowBalance)).toHaveLength(0);

    await db.siteCopy.deleteMany({ where: { receiptKey: { startsWith: "kl-test" } } });
    await db.siteOpening.deleteMany({ where: { packId: "kl-pack" } });
    await db.siteWallet.deleteMany({ where: { customerId: fan.id } });
    await db.sitePack.deleteMany({ where: { id: { in: ["kl-cheap", "kl-gone"] } } });
  });

  it("backlog: no restock events by default, stale triggers skipped, history still sent (Dec 11 2026)", async () => {
    await db.siteOpening.create({ data: { customerId: fan.id, packId: "kl-pack", priceBits: 3899, createdAt: new Date(Date.now() - 5 * 86400_000) } });
    await db.siteRestock.create({ data: { packId: "kl-pack", status: "LIVE", version: 2, poolHash: "h2", liveAt: new Date() } });
    const old = new Date(Date.now() - 30 * 3600_000);
    const mk = (key: string, metric: string, time: Date) => db.siteKlaviyoEvent.create({ data: { dedupeKey: key, customerId: fan.id, metric, properties: {}, time } });
    await mk("bk:started-old", METRICS.topupStarted, old);
    await mk("bk:low-old", METRICS.lowBalance, old);
    await mk("bk:restock-old", METRICS.restocked, old);
    await mk("bk:topped-old", METRICS.toppedUp, old);
    await mk("bk:opened-old", METRICS.opened, old);
    await mk("bk:started-new", METRICS.topupStarted, new Date());
    const offEnv = { ...env, KLAVIYO_RESTOCK_EVENTS: undefined } as NodeJS.ProcessEnv;
    const k = fakeKlaviyo();
    const r = await runKlaviyoSync({ db, env: offEnv, fetch: k.fetch });
    expect(r).toMatchObject({ enabled: true, stale: 3 });
    const sentKeys = k.calls.filter((c) => c.path === "/events").map((c) => c.body.data.attributes.unique_id).sort();
    expect(sentKeys).toEqual(["bk:opened-old", "bk:started-new", "bk:topped-old"].concat(sentKeys.filter((x: string) => x.startsWith("opened:"))).sort());
    expect(await db.siteKlaviyoEvent.count({ where: { metric: METRICS.restocked, dedupeKey: { startsWith: "restocked:" } } })).toBe(0);
    expect(await db.siteKlaviyoEvent.count({ where: { status: "SKIPPED", error: { startsWith: "stale" } } })).toBe(3);
  });

  it("Opened Pack carries the best pull's name and picture, and flags the free Welcome Pack (Dec 11 2026)", async () => {
    const o = await db.siteOpening.create({ data: { customerId: fan.id, packId: "kl-pack", priceBits: 0 } });
    const base = { game: "Pokemon", number: "1", finish: "Holo", language: "English", condition: "NM", status: "VAULTED" as const, openingId: o.id };
    await db.siteCopy.create({ data: { ...base, receiptKey: "kl-test:p1", printingKey: "pk-a", title: "Pidgey", setName: "Base", name: "Pidgey", lookKey: "a", faceKey: "a", pulledTier: "Common", image: "https://img/pidgey.png" } });
    await db.siteCopy.create({ data: { ...base, receiptKey: "kl-test:p2", printingKey: "pk-b", title: "Charizard ex", setName: "Obsidian Flames", name: "Charizard ex", lookKey: "b", faceKey: "b", pulledTier: "Epic", image: "https://img/zard.png" } });
    const k = fakeKlaviyo();
    await runKlaviyoSync({ db, env, fetch: k.fetch });
    const ev = k.calls.find((c) => c.path === "/events" && c.body.data.attributes.unique_id === `opened:${o.id}`)!;
    expect(ev.body.data.attributes.properties).toMatchObject({ cardbits: 0, welcome: true, pulled_card_name: "Charizard ex", pulled_card_image: "https://img/zard.png", pulled_card_tier: "Epic" });
    expect(JSON.stringify(ev.body.data.attributes.properties)).not.toMatch(/retail/i);
  });

  it("Opened Pack leaves out the best pull for a saved (unrevealed) or reversed opening, and falls back to the TCGplayer image (Dec 11 2026 fix)", async () => {
    const sealed = await db.siteOpening.create({ data: { customerId: fan.id, packId: "kl-pack", priceBits: 0, sealed: true } });
    const reversed = await db.siteOpening.create({ data: { customerId: fan.id, packId: "kl-pack", priceBits: 0, reversedAt: new Date() } });
    const shown = await db.siteOpening.create({ data: { customerId: fan.id, packId: "kl-pack", priceBits: 0 } });
    const base = { game: "Pokemon", number: "1", finish: "Holo", language: "English", condition: "NM", status: "VAULTED" as const, pulledTier: "Epic", setName: "Obsidian Flames" };
    for (const [i, o] of [sealed, reversed, shown].entries())
      await db.siteCopy.create({ data: { ...base, openingId: o.id, receiptKey: "kl-test:h" + i, printingKey: "pk-h" + i, title: "Mew ex " + i, name: "Mew ex", lookKey: "h" + i, faceKey: "h" + i, image: null, tcgplayerId: 500100 + i } });
    const k = fakeKlaviyo();
    await runKlaviyoSync({ db, env, fetch: k.fetch });
    const props = (id: string) => k.calls.find((c) => c.path === "/events" && c.body.data.attributes.unique_id === `opened:${id}`)!.body.data.attributes.properties;
    expect(props(sealed.id).pulled_card_name).toBeUndefined();
    expect(props(reversed.id).pulled_card_name).toBeUndefined();
    expect(props(shown.id)).toMatchObject({ pulled_card_name: "Mew ex 2", pulled_card_image: "https://product-images.tcgplayer.com/fit-in/1000x1000/500102.jpg" });
  });

  it("sends a large backlog in one pass", async () => {
    await db.siteKlaviyoEvent.createMany({ data: Array.from({ length: 600 }, (_, i) => ({ dedupeKey: `bulk:${i}`, customerId: fan.id, metric: METRICS.opened, properties: {}, time: new Date() })) });
    const k = fakeKlaviyo();
    const r = await runKlaviyoSync({ db, env, fetch: k.fetch });
    expect(r).toMatchObject({ sent: 600, failed: 0 });
    expect(await db.siteKlaviyoEvent.count({ where: { status: "PENDING" } })).toBe(0);
  });

  it("records a Not Enough Cardbits event and retries Klaviyo outages", async () => {
    expect(await noteShortfall(db, fan, { action: "open", id: "kl-pack" }, env)).toBe(1);
    expect(await noteShortfall(db, fan, { action: "open", id: "kl-pack" }, env)).toBe(0); // once a day per item
    expect(await noteShortfall(db, quiet, { action: "open", id: "kl-pack" }, env)).toBe(0); // no consent
    const k = fakeKlaviyo("Cardbit", (c) => (c.path === "/events" ? 429 : null));
    const r = await runKlaviyoSync({ db, env, fetch: k.fetch });
    expect(r).toMatchObject({ enabled: true, failed: 1 });
    const row = await db.siteKlaviyoEvent.findFirstOrThrow({ where: { metric: METRICS.shortfall } });
    expect(row.status).toBe("FAILED");
    expect(row.properties).toMatchObject({ item_name: "Gold Pack", needed_cardbits: 3899, topup_url: "https://cardbit.com/cardbits" });
    await db.siteKlaviyoEvent.update({ where: { id: row.id }, data: { nextAt: new Date(0) } });
    const k2 = fakeKlaviyo();
    await runKlaviyoSync({ db, env, fetch: k2.fetch });
    expect((await db.siteKlaviyoEvent.findUniqueOrThrow({ where: { id: row.id } })).status).toBe("SENT");
  });

  it("texts: queues numbers collected before the text list was set, then records confirmations from the list (Dec 10 2026)", async () => {
    const phone = "+12056901234";
    const old = new Date(Date.now() - 10 * 86400_000);
    // Collected before approval and already marked synced (for email), so the plain consent sync would skip it.
    await db.siteMarketing.update({ where: { customerId: fan.id }, data: { smsPhone: phone, smsRequestedAt: old } });
    await db.siteMarketing.updateMany({ data: { syncedAt: old } });
    const smsEnv = { ...env, KLAVIYO_SMS_LIST_ID: "SMS1" } as NodeJS.ProcessEnv;
    let members: string[] = [];
    const calls: Call[] = [];
    const f = (async (input: string, init: RequestInit) => {
      const c = { method: init.method!, path: String(input).replace("https://a.klaviyo.com/api", ""), body: init.body ? JSON.parse(String(init.body)) : null };
      calls.push(c);
      if (c.path === "/accounts") return new Response(JSON.stringify({ data: [{ attributes: { contact_information: { organization_name: "Cardbit" } } }] }), { status: 200 });
      if (c.path.startsWith("/lists/SMS1/profiles")) return new Response(JSON.stringify({ data: members.map((p) => ({ attributes: { phone_number: p } })), links: { next: null } }), { status: 200 });
      return new Response("", { status: 202 });
    }) as unknown as Fetch;

    // Without the list id nothing about texts happens.
    await runKlaviyoSync({ db, env, fetch: f });
    expect(calls.some((c) => c.path.startsWith("/lists/"))).toBe(false);
    expect(await db.siteSharedValue.count({ where: { key: "klaviyo-sms-backfill" } })).toBe(0);

    // First pass with the list: the pending number is subscribed to the text list (Klaviyo sends the confirm text).
    calls.length = 0;
    await runKlaviyoSync({ db, env: smsEnv, fetch: f });
    const sms = calls.find((c) => c.path === "/profile-subscription-bulk-create-jobs" && c.body.data.relationships?.list.data.id === "SMS1")!;
    expect(sms.body.data.attributes.profiles.data.map((p: { attributes: { phone_number: string } }) => p.attributes.phone_number)).toEqual([phone]);
    expect(sms.body.data.attributes.profiles.data[0].attributes.subscriptions.sms.marketing.consented_at).toBeUndefined();
    expect((await db.siteMarketing.findUnique({ where: { customerId: fan.id } }))!.smsConfirmedAt).toBeNull();

    // The backfill runs once: a later pass doesn't re-queue (nothing re-sent while unconfirmed).
    calls.length = 0;
    await runKlaviyoSync({ db, env: smsEnv, fetch: f });
    expect(calls.filter((c) => c.path === "/profile-subscription-bulk-create-jobs")).toHaveLength(0);

    // The customer replies Y: Klaviyo adds the number to the list; the next pass records it, paying 300 once.
    members = [phone, "+12056909999"];
    await runKlaviyoSync({ db, env: smsEnv, fetch: f });
    await runKlaviyoSync({ db, env: smsEnv, fetch: f });
    expect((await db.siteMarketing.findUnique({ where: { customerId: fan.id } }))!.smsConfirmedAt).not.toBeNull();
    expect(await db.siteLedger.count({ where: { idempotencyKey: "welcome:sms:" + fan.id } })).toBeLessThanOrEqual(1);
    const lastList = calls.filter((c) => c.path.startsWith("/lists/SMS1/profiles")).pop()!;
    expect(decodeURIComponent(lastList.path)).toContain("greater-than(joined_group_at,");
  });

  it("texts: a number Klaviyo can't text (outside US/Canada) is dropped, the rest still subscribe (Dec 10 2026)", async () => {
    await db.siteMarketing.update({ where: { customerId: fan.id }, data: { smsPhone: "+12056901234", smsRequestedAt: new Date() } });
    await db.siteMarketing.create({ data: { customerId: quiet.id, smsPhone: "+12125557788", smsRequestedAt: new Date() } });
    const smsEnv = { ...env, KLAVIYO_SMS_LIST_ID: "SMS1" } as NodeJS.ProcessEnv;
    const k = fakeKlaviyo("Cardbit", (c) => {
      const list: { attributes: { phone_number?: string } }[] = c.body?.data?.attributes?.profiles?.data ?? [];
      const i = list.findIndex((p) => p.attributes.phone_number === "+12125557788");
      return c.path === "/profile-subscription-bulk-create-jobs" && i >= 0 ? 400 : null;
    });
    // fakeKlaviyo's 400 body has no pointer, so give it one the way Klaviyo does.
    const f = (async (input: string, init: RequestInit) => {
      const res = await (k.fetch as unknown as (a: string, b: RequestInit) => Promise<Response>)(input, init);
      if (res.status !== 400) return res;
      const list: { attributes: { phone_number?: string } }[] = JSON.parse(String(init.body)).data.attributes.profiles.data;
      const i = list.findIndex((p) => p.attributes.phone_number === "+12125557788");
      return new Response(JSON.stringify({ errors: [{ status: 400, detail: "not in a supported region", source: { pointer: `/data/attributes/profiles/data/${i}` } }] }), { status: 400 });
    }) as unknown as Fetch;
    const r = await runKlaviyoSync({ db, env: smsEnv, fetch: f });
    expect(r.enabled).toBe(true);
    const ok = k.calls.filter((c) => c.path === "/profile-subscription-bulk-create-jobs" && c.body.data.relationships?.list.data.id === "SMS1").pop()!;
    expect(ok.body.data.attributes.profiles.data.map((p: { attributes: { phone_number: string } }) => p.attributes.phone_number)).toEqual(["+12056901234"]);
    expect(await db.siteMarketing.count({ where: { syncedAt: null } })).toBe(0);
  });

  it("texts: Caribbean/territory +1 numbers are never sent to Klaviyo (Dec 10 2026)", async () => {
    await db.siteMarketing.update({ where: { customerId: fan.id }, data: { smsPhone: "+12056901234", smsRequestedAt: new Date() } });
    await db.siteMarketing.create({ data: { customerId: quiet.id, smsPhone: "+18095551234", smsRequestedAt: new Date() } });
    const k = fakeKlaviyo();
    await runKlaviyoSync({ db, env: { ...env, KLAVIYO_SMS_LIST_ID: "SMS1" } as NodeJS.ProcessEnv, fetch: k.fetch });
    const sms = k.calls.find((c) => c.path === "/profile-subscription-bulk-create-jobs" && c.body.data.relationships?.list.data.id === "SMS1")!;
    expect(sms.body.data.attributes.profiles.data.map((p: { attributes: { phone_number: string } }) => p.attributes.phone_number)).toEqual(["+12056901234"]);
  });

  it("texts: an opted-out number Klaviyo calls invalid doesn't stop the sync (Dec 10 2026)", async () => {
    const t = new Date(Date.now() - 60_000);
    await db.siteMarketing.update({ where: { customerId: fan.id }, data: { smsPhone: "+12056901234", smsRequestedAt: t, smsOptOutAt: new Date() } });
    await db.siteMarketing.create({ data: { customerId: quiet.id, smsPhone: "+14535551234", smsRequestedAt: t, smsOptOutAt: new Date() } });
    const calls: Call[] = [];
    const f = (async (input: string, init: RequestInit) => {
      const c = { method: init.method!, path: String(input).replace("https://a.klaviyo.com/api", ""), body: init.body ? JSON.parse(String(init.body)) : null };
      calls.push(c);
      if (c.path === "/accounts") return new Response(JSON.stringify({ data: [{ attributes: { contact_information: { organization_name: "Cardbit" } } }] }), { status: 200 });
      const list: { attributes: { phone_number?: string } }[] = c.body?.data?.attributes?.profiles?.data ?? [];
      const i = list.findIndex((p) => p.attributes.phone_number === "+14535551234");
      if (c.path === "/profile-subscription-bulk-delete-jobs" && i >= 0)
        return new Response(JSON.stringify({ errors: [{ status: 400, detail: "does not exist", source: { pointer: `/data/attributes/profiles/data/${i}/attributes/phone_number` } }] }), { status: 400 });
      return new Response("", { status: 202 });
    }) as unknown as Fetch;
    const r = await runKlaviyoSync({ db, env: { ...env, KLAVIYO_SMS_LIST_ID: "SMS1" } as NodeJS.ProcessEnv, fetch: f });
    expect(r.enabled).toBe(true);
    const del = calls.filter((c) => c.path === "/profile-subscription-bulk-delete-jobs").pop()!;
    expect(del.body.data.attributes.profiles.data.map((p: { attributes: { phone_number?: string } }) => p.attributes.phone_number).filter(Boolean)).toEqual(["+12056901234"]);
    expect(await db.siteMarketing.count({ where: { syncedAt: null } })).toBe(0);
  });
});
