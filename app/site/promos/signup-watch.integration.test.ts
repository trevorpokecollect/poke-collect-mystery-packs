// Free pack check (Dec 28 2026). The numbers here are made up for the test; the live ones are a private setting.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { confirmAge } from "../../lib/cardbit-age.server";
import { priceKey, receiveSiteIntake } from "../core/stock.server";
import { storeAction, storeState } from "../store/store.server";
import { browserLabel, decideFreePacks, freePackCheckState, freePackChecks, previewFreePackCheck, signupWatchMode, watchRules } from "./signup-watch.server";
import { withWelcomeCopy } from "./welcome-pack.server";

const RULES = JSON.stringify({ same: { count: 3, minutes: 30, methods: ["email"] }, pairs: [{ method: "email", browser: "PlayStation", domains: ["odd.example"] }] });

describe("settings", () => {
  it("is off, with no rules, unless set", () => {
    expect(signupWatchMode({})).toBe("off");
    expect(signupWatchMode({ SITE_SIGNUP_WATCH: "yes" })).toBe("off");
    expect(watchRules({})).toEqual({ same: null, pairs: [] });
  });
  it("ignores broken rules instead of holding everyone", () => {
    for (const bad of ["{", "[]", '{"same":{"count":1,"minutes":60,"methods":["email"]}}', '{"same":{"count":4,"minutes":60}}', '{"pairs":[{"method":"email","browser":"","domains":["x.com"]},{"method":"email","browser":"Windows"},null]}'])
      expect(watchRules({ SITE_SIGNUP_WATCH_RULES: bad }), bad).toEqual({ same: null, pairs: [] });
  });
  it("names browsers for staff", () => {
    expect(browserLabel("Mozilla/5.0 (X11; Linux x86_64; rv:150.0) Gecko/20100101 Firefox/150.0")).toBe("Firefox 150 on Linux");
    expect(browserLabel("Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36")).toBe("Chrome 150 on Android");
    expect(browserLabel("")).toBe("Unknown Browser on Unknown Device");
  });
  it("shows the customer wording only while the check is on", () => {
    const was = process.env.SITE_SIGNUP_WATCH, html = "a<!--fpcheck:start-->b<!--fpcheck:end-->c";
    for (const [mode, want] of [["on", "abc"], ["staff", "ac"], ["off", "ac"]]) { process.env.SITE_SIGNUP_WATCH = mode; expect(withWelcomeCopy(html, true)).toBe(want); }
    if (was === undefined) delete process.env.SITE_SIGNUP_WATCH; else process.env.SITE_SIGNUP_WATCH = was;
  });
});

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const KEYS = ["SITE_SIGNUP_WATCH", "SITE_SIGNUP_WATCH_RULES", "SITE_WELCOME_PACK", "SITE_WELCOME_SIGNUP", "SITE_STAFF_EMAILS"];

describe.skipIf(!url)("free pack check", () => {
  const before = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  let n = 0;
  const T0 = Date.now() - 60 * 60_000;
  /** An account made `min` minutes after T0, signed in from its own address. */
  const join = async (min: number, o: { ua?: string; method?: string; domain?: string } = {}) => {
    const at = new Date(T0 + min * 60_000);
    const c = await db.siteCustomer.create({ data: { email: `sw${++n}-${randomUUID().slice(0, 6)}@${o.domain ?? "sw.example"}`, signupMethod: o.method ?? "email", createdAt: at } });
    await db.siteSession.create({ data: { id: randomUUID(), customerId: c.id, ip: `198.51.100.${n % 250}`, userAgent: o.ua ?? "Test/1 (X11; Linux) Firefox/150.0", createdAt: at, expiresAt: new Date(Date.now() + 864e5) } });
    await confirmAge(db, "cardbit-site", c.id, "signup");
    return c;
  };
  const spin = (c: Parameters<typeof storeAction>[1], requestId = randomUUID()) => storeAction(db, c, { action: "welcome-open", requestId } as never);
  const refusal = (c: Parameters<typeof storeAction>[1]) => spin(c).then(() => null, (e) => e.code as string);
  const held = async (id: string) => (await db.siteFreePackHold.findUnique({ where: { customerId: id } }))?.status ?? null;

  beforeAll(() => { execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" }); });
  beforeEach(async () => {
    for (const t of ["SiteFreePackHold", "SiteNotice", "SiteRequest", "SiteOpeningFair", "SiteOpening", "SiteCopyEvent", "SiteCopy", "SitePrice", "SiteIntakeReceipt", "SiteLedger", "SiteTopup", "SiteSession", "SiteCustomer"]) await db.$executeRawUnsafe(`TRUNCATE "${t}" CASCADE`);
    process.env.SITE_SIGNUP_WATCH = "on"; process.env.SITE_SIGNUP_WATCH_RULES = RULES;
    process.env.SITE_WELCOME_PACK = "on"; process.env.SITE_WELCOME_SIGNUP = "off"; process.env.SITE_STAFF_EMAILS = "";
    await receiveSiteIntake(db, { eventKey: "sw:" + randomUUID(), quantity: 20, title: "Snorlax - 1/100", game: "pokemon", setName: "Test Set", number: "1/100", name: "Snorlax", finish: "Holofoil", language: "English", condition: "Near Mint" });
    await db.siteCopy.updateMany({ data: { status: "POOLED", packId: "cobalt" } });
    const c = await db.siteCopy.findFirstOrThrow(), printingKey = priceKey(c.printingKey, c.condition);
    await db.sitePrice.create({ data: { printingKey, retailBits: 800, buybackBits: 720 } });
    await db.sitePack.updateMany({ data: { active: false } });
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true, priceBits: 1000, cardsPerPack: 1, limitedUntil: null, limitedEnds: false } });
  });
  afterEach(() => { for (const k of KEYS) if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k]; });
  afterAll(() => db.$disconnect());

  it("holds the pack once enough look-alikes joined in the window, and nothing before that", async () => {
    const a = await join(0), b = await join(5), c = await join(10), late = await join(45);
    expect(await refusal(a)).toBeNull();
    expect(await refusal(b)).toBeNull();
    expect(await refusal(c)).toBe("welcome_check");
    expect(await held(c.id)).toBe("waiting"); // the row outlives the refused transaction
    expect(await db.siteOpening.count({ where: { customerId: c.id } })).toBe(0);
    expect(await refusal(late)).toBeNull(); // 35 minutes after the last one
    expect((await storeState(db, c)).account?.welcomePack).toMatchObject({ ready: false, check: true });
  });

  it("leaves other browsers and other sign-up methods alone", async () => {
    await join(0); await join(1);
    expect(await refusal(await join(2, { ua: "Test/2 (X11; Linux) Firefox/151.0" }))).toBeNull();
    expect(await refusal(await join(3, { method: "google" }))).toBeNull();
  });

  it("holds an unusual mix by itself, but only when all three parts match", async () => {
    const ps = "Test/3 (PlayStation 5)";
    expect(await refusal(await join(0, { ua: ps, domain: "odd.example" }))).toBe("welcome_check");
    expect(await refusal(await join(1, { ua: ps }))).toBeNull();
    expect(await refusal(await join(2, { ua: "Test/4", domain: "odd.example" }))).toBeNull();
    expect(await refusal(await join(3, { ua: ps, domain: "odd.example", method: "apple" }))).toBeNull();
  });

  const odd = () => join(0, { ua: "PlayStation", domain: "odd.example" });

  it("never holds someone who has paid, and paying ends the wait", async () => {
    const pay = (id: string) => db.siteTopup.create({ data: { customerId: id, baseBits: 1000, bonusBits: 0, cents: 1000, provider: "stripe", status: "CREDITED", billingState: "TX", billingZip: "99999" } });
    const paid = await odd(); await pay(paid.id);
    expect(await refusal(paid)).toBeNull();
    const later = await odd();
    expect(await refusal(later)).toBe("welcome_check");
    await pay(later.id);
    expect((await storeState(db, later)).account?.welcomePack).toMatchObject({ ready: true });
    expect(await refusal(later)).toBeNull();
  });

  it("never holds trusted or staff accounts", async () => {
    const t = await odd();
    const trusted = await db.siteCustomer.update({ where: { id: t.id }, data: { riskStatus: "trusted" } });
    expect(await refusal(trusted)).toBeNull();
    const s = await odd(); process.env.SITE_STAFF_EMAILS = s.email;
    expect(await refusal(s)).toBeNull();
  });

  it("release lets one pack open once, with one notice, however often staff click", async () => {
    const c = await odd(); await refusal(c);
    const hits = await Promise.all([1, 2, 3].map(() => decideFreePacks(db, [c.id, c.id], "released", "staff@x")));
    expect(hits.reduce((a, b) => a + b)).toBe(1);
    expect(await decideFreePacks(db, [c.id], "declined", "staff@x")).toBe(0);
    expect(await db.siteNotice.count({ where: { customerId: c.id } })).toBe(1);
    const got = await Promise.all([refusal(c), refusal(c)]);
    expect(got.sort()).toEqual([null, "welcome_used"].sort());
    expect(await db.siteOpening.count({ where: { customerId: c.id } })).toBe(1);
  });

  it("turning a pack down keeps it closed and tells the customer", async () => {
    const c = await odd(); await refusal(c);
    expect(await decideFreePacks(db, [c.id], "declined", "staff@x")).toBe(1);
    expect(await refusal(c)).toBe("welcome_declined");
    expect((await storeState(db, c)).account?.welcomePack).toBeNull();
    expect((await db.siteNotice.findFirstOrThrow({ where: { customerId: c.id } })).title).toContain("Couldn’t Approve");
  });

  it("staff mode only lists the match; the pack opens and staff can preview the screen", async () => {
    process.env.SITE_SIGNUP_WATCH = "staff";
    const c = await odd(), staff = await join(1, { ua: "Staff" });
    expect(await refusal(c)).toBeNull();
    expect(await held(c.id)).toBe("watch");
    expect((await freePackChecks(db)).groups[0][0]).toMatchObject({ email: c.email, status: "watch" });
    expect(await decideFreePacks(db, [c.id], "declined", "staff@x")).toBe(0);
    await previewFreePackCheck(db, staff.id, true);
    expect((await storeState(db, staff)).account?.welcomePack).toMatchObject({ check: true });
    await previewFreePackCheck(db, staff.id, false);
    expect(await freePackCheckState(db, staff.id)).toBeNull();
  });

  it("off records nothing", async () => {
    process.env.SITE_SIGNUP_WATCH = "off";
    const c = await odd();
    expect(await refusal(c)).toBeNull();
    expect(await db.siteFreePackHold.count()).toBe(0);
  });
});
