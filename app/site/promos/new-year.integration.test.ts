import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { selfExclude } from "../play/limits.server";
import { siteFacts } from "../help/facts.server";
import { knowledge } from "../help/knowledge.server";
import { homePromos } from "./strip";
import { NEW_YEAR_EVENT, NewYearError, ensureNewYearNotice, launchRocket, newYearView } from "./new-year.server";
import { withPartyCopy } from "./party-mode";
import { NEW_YEAR_END_UTC, NEW_YEAR_START_UTC, daysTo2027, newYearLive, newYearMode, previewDay, withNewYearCopy } from "./new-year-mode";
import { ROCKETS, countdownHtml, previewRockets, rewardText } from "./new-year-page";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const at = (iso: string) => new Date(iso);
/** 9 AM CT on the day of the rocket with this many days left. */
const day = (left: number) => at(ROCKETS.find((r) => r.left === left)!.day + "T15:00:00Z");
const ON = { SITE_NEW_YEAR: "on" } as NodeJS.ProcessEnv;
/** Bonus Cardbits these rockets pay together. */
const pays = (...lefts: number[]) => lefts.reduce((t, left) => t + (ROCKETS.find((r) => r.left === left)!.reward.bits ?? 0), 0);

describe("New Year Countdown switch, dates and copy", () => {
  it("is staff-only until SITE_NEW_YEAR=on, then runs Dec 26 to Jan 1 Central", () => {
    expect([{}, { SITE_NEW_YEAR: "nope" }, { SITE_NEW_YEAR: "OFF" }, ON].map((e) => newYearMode(e as NodeJS.ProcessEnv))).toEqual(["staff", "staff", "off", "on"]);
    expect(newYearLive(NEW_YEAR_START_UTC, {} as NodeJS.ProcessEnv)).toBe(false);
    expect([NEW_YEAR_START_UTC - 1, NEW_YEAR_START_UTC, NEW_YEAR_END_UTC - 1, NEW_YEAR_END_UTC].map((t) => newYearLive(t, ON))).toEqual([false, true, true, false]);
    expect(ROCKETS.map((r) => daysTo2027(at(r.day + "T06:00:00Z").getTime()))).toEqual([6, 5, 4, 3, 2, 1, 0]); // midnight CT
    expect(ROCKETS.map((r) => daysTo2027(at(r.day + "T06:00:00Z").getTime() + 86_399_000))).toEqual([6, 5, 4, 3, 2, 1, 0]); // 11:59 PM CT
  });
  it("reads the staff preview cookie strictly", () => {
    expect(["cb_ny=3", "a=1; cb_ny=0; b=2", "cb_ny=7", "xcb_ny=3", "cb_ny=33", "", null].map(previewDay)).toEqual([3, 0, null, null, null, null, null]);
  });
  it("keeps every mention off customer pages, the promo strip and Ask Latch until it starts", () => {
    for (const f of ["how-it-works", "policies"]) {
      const html = readFileSync(new URL(`../partials/${f}.html`, import.meta.url), "utf8");
      expect(withPartyCopy(withNewYearCopy(html, false), false)).not.toMatch(/new.?year|2027 rocket/i);
      expect(withPartyCopy(html, true)).toContain('id="party-poppers"'); // the New Year\'s Eve party has its own switch (SITE_NYE)
      expect(withNewYearCopy(html, true)).toMatch(/New Year Countdown/);
      expect(withNewYearCopy(html, true)).not.toContain("newyear:");
    }
    expect(homePromos({}, "/holiday", day(3)).map((p) => p.kind)).not.toContain("newyear");
    const tiles = homePromos(ON, "/holiday", day(3));
    expect(tiles.map((p) => p.kind)).toContain("newyear");
    expect(tiles.map((p) => p.kind)).not.toContain("holiday");
    expect(tiles.every((p) => p.text.length <= 42)).toBe(true);
    expect(siteFacts(true)).not.toMatch(/New Year Countdown/);
    // Switched on ahead of time: still nothing on Christmas Day, then all of it from midnight Central on Dec 26.
    vi.stubEnv("SITE_NEW_YEAR", "on");
    const hiw = readFileSync(new URL("../partials/how-it-works.html", import.meta.url), "utf8");
    vi.useFakeTimers({ now: NEW_YEAR_START_UTC - 1, toFake: ["Date"] });
    expect([siteFacts(true), withNewYearCopy(hiw), knowledge()].filter((t) => /New Year Countdown/.test(t))).toEqual([]);
    vi.setSystemTime(NEW_YEAR_START_UTC);
    expect(siteFacts(true)).toContain(`2027 rocket gives ${rewardText(ROCKETS[6].reward)}`);
    expect([withNewYearCopy(hiw), knowledge()].filter((t) => /New Year Countdown/.test(t))).toHaveLength(2);
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });
  it("states the same rewards in How It Works and the page", () => {
    const hiw = withNewYearCopy(readFileSync(new URL("../partials/how-it-works.html", import.meta.url), "utf8"), true);
    expect(withNewYearCopy(readFileSync(new URL("../partials/policies.html", import.meta.url), "utf8"), true)).toContain(`Day rocket gives ${rewardText(ROCKETS[6].reward)}`);
    expect(readFileSync(new URL("../play/chat-tips.server.ts", import.meta.url), "utf8")).toContain(`New Year's Day gives you ${rewardText(ROCKETS[6].reward)}`);
    for (const r of ROCKETS) expect(hiw).toContain(r.left ? `<strong>${rewardText(r.reward)}</strong> on Dec ${r.day.slice(8)}` : `<strong>${rewardText(r.reward)}</strong>`);
  });
  it("draws every staff preview day with one Launch button, or none once launched", () => {
    const base = { signedIn: true, bought: true, path: "/new-year", art: (n: string) => n, sheets: ["a"], bits: "b", sparks: "s", rig: "r" };
    for (const { left } of ROCKETS) {
      const html = (done: boolean) => countdownHtml({ ...base, rockets: previewRockets(left, done), now: day(left).getTime() });
      expect(html(false).match(/name="left" value="(\d)"/g)?.every((m) => m.includes(`"${left}"`))).toBe(true);
      expect(html(true)).not.toContain('name="left"');
    }
  });
  it("says the countdown has ended from Jan 2 on, and points to the event that took its place while it runs", () => {
    const base = { signedIn: true, bought: true, path: "/new-year", art: (n: string) => n, sheets: ["a"], bits: "b", sparks: "s", rig: "r", rockets: previewRockets(0, true) };
    expect(countdownHtml({ ...base, now: NEW_YEAR_END_UTC - 1 })).toContain("A new rocket is ready at midnight Central");
    vi.stubEnv("SITE_BUILD_BOT", "on");
    const over = countdownHtml({ ...base, now: NEW_YEAR_END_UTC });
    expect(over).toContain("The countdown has ended");
    expect(over).not.toContain("A new rocket is ready");
    expect(over).toContain('href="/build-a-bitbot"');
    expect(countdownHtml({ ...base, now: Date.UTC(2027, 0, 29, 6) })).not.toContain("/build-a-bitbot");
    vi.unstubAllEnvs();
  });
  it("shows a Buy button instead of Launch to anyone signed in who hasn't bought Cardbits", () => {
    const base = { path: "/new-year", art: (n: string) => n, sheets: ["a"], bits: "b", sparks: "s", rig: "r", now: day(3).getTime(), rockets: previewRockets(3, false, false) };
    const locked = countdownHtml({ ...base, signedIn: true, bought: false });
    expect(locked).not.toContain('name="left"');
    expect(locked.match(/data-cb-buy-cardbits/g)).toHaveLength(2); // the banner and today's rocket
    expect(locked).toContain("for collectors who've bought Cardbits");
    expect(countdownHtml({ ...base, signedIn: false, bought: false })).toContain("Sign In to Launch");
    // Three rockets missed: buying now can't reach New Year's Day, so the page doesn't say it can. Two days in, it can.
    expect(locked).not.toContain("Launch 5 of");
    expect(locked).toContain("Needs 5 of 6 Launches");
    expect(countdownHtml({ ...base, rockets: previewRockets(5, false, false), signedIn: true, bought: false })).toContain("Launch 5 of the first 6");
  });
});

describe.skipIf(!url)("New Year Countdown rockets", () => {
  const ids: string[] = [];
  let a = "", b = "";
  const cust = (id: string) => db.siteCustomer.findUniqueOrThrow({ where: { id } });
  const make = async (name: string) => {
    const c = await db.siteCustomer.upsert({ where: { email: `${name}@newyear.test` }, update: { frozenAt: null, closedAt: null }, create: { email: `${name}@newyear.test` } });
    ids.push(c.id);
    return c.id;
  };
  const bal = async (id: string) => (await db.siteWallet.findUnique({ where: { customerId: id } }))?.balance ?? 0;
  const sparks = async (id: string) => (await db.cardbitSparkWallet.findFirst({ where: { customerId: id } }))?.balance ?? 0;
  const launch = async (id: string, left: number, now = day(left), ip = "1.2.3.4") => launchRocket(db, await cust(id), left, { now, ip });
  const buy = (id: string) => db.siteTopup.create({ data: { customerId: id, baseBits: 1000, bonusBits: 0, cents: 1000, status: "CREDITED", billingState: "TX", billingZip: "75001" } });
  const wipe = async () => {
    const mine = { customerId: { in: ids } };
    await db.siteAdventClaim.deleteMany({ where: { event: NEW_YEAR_EVENT } });
    for (const t of [db.siteNotice, db.siteTopup, db.siteLedger, db.siteWallet, db.cardbitSparkTxn, db.cardbitSparkWallet] as unknown as { deleteMany: (a: unknown) => Promise<unknown> }[]) await t.deleteMany({ where: mine });
  };

  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    vi.stubEnv("SITE_NEW_YEAR", "on");
    vi.stubEnv("CARDBIT_SITE", "on");
    vi.stubEnv("CARDBIT_SPARKS", "on");
    a = await make("a");
    b = await make("b");
    await wipe();
    await buy(a);
    await buy(b);
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await wipe();
    await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@newyear.test" } } });
    await db.$disconnect();
  });

  it("pays today's rocket once, even with simultaneous taps", async () => {
    const r = await Promise.all([launch(a, 6), launch(a, 6), launch(a, 6)]);
    expect(r.filter((x) => !x.replay)).toHaveLength(1);
    expect(await bal(a)).toBe(pays(6));
    const led = await db.siteLedger.findMany({ where: { customerId: a } });
    expect(led).toHaveLength(1);
    expect(led[0]).toMatchObject({ kind: "BONUS", ref: "promo:new-year", delta: pays(6) });
    expect((await launch(a, 6, day(5))).replay).toBe(true); // a refresh the next day still pays nothing
    expect(await bal(a)).toBe(pays(6));
    const v = await newYearView(db, a, day(5));
    expect(v.rockets.map((x) => x.state)).toEqual(["launched", "open", "locked", "locked", "locked", "locked", "locked"]);
  });

  it("only launches on its own day, while it's on, for a real rocket", async () => {
    await expect(launch(a, 5, day(6))).rejects.toThrow(/isn't ready yet/);
    await expect(launch(a, 6, day(5))).rejects.toThrow(/only be launched on its own day/);
    for (const bad of ["x", "", "9", "-1", "1.5", null]) await expect(launchRocket(db, await cust(a), bad, { now: day(1) })).rejects.toBeInstanceOf(NewYearError);
    await expect(launch(a, 6, new Date(NEW_YEAR_START_UTC - 1))).rejects.toThrow(/isn't open/);
    vi.stubEnv("SITE_NEW_YEAR", "staff");
    await expect(launch(a, 6)).rejects.toThrow(/isn't open/);
    expect(await db.siteAdventClaim.count({ where: { event: NEW_YEAR_EVENT } })).toBe(0);
  });

  it("only launches for an account that has bought Cardbits", async () => {
    const free = await make("free");
    const refused = { status: 403, message: expect.stringMatching(/bought Cardbits/) };
    for (const left of [6, 0]) await expect(launch(free, left)).rejects.toMatchObject(refused);
    const t = await db.siteTopup.create({ data: { customerId: free, baseBits: 1000, bonusBits: 0, cents: 1000, status: "CREDITED", kind: "GIFT", billingState: "TX", billingZip: "75001" } });
    await expect(launch(free, 6)).rejects.toMatchObject(refused); // a gift card for someone else doesn't count
    expect((await newYearView(db, free, day(6))).bought).toBe(false);
    expect(await ensureNewYearNotice(db, free, day(6))).toBeNull();
    expect([await bal(free), await db.siteAdventClaim.count({ where: { event: NEW_YEAR_EVENT } })]).toEqual([0, 0]);
    await db.siteTopup.update({ where: { id: t.id }, data: { kind: "CARDBITS" } });
    expect((await newYearView(db, free, day(6))).bought).toBe(true);
    await launch(free, 6); // the first top-up unlocks today's rocket right away
    expect(await bal(free)).toBe(pays(6));
    await db.siteTopup.update({ where: { id: t.id }, data: { status: "REFUNDED" } });
    await expect(launch(free, 5)).rejects.toMatchObject(refused);
  });

  it("pays the New Year's Day gift once, for 5 launches", async () => {
    for (const left of [6, 5, 4, 3]) await launch(a, left);
    await expect(launch(a, 0)).rejects.toThrow("needs 5 launches. You launched 4.");
    expect((await newYearView(db, a, day(0))).rockets[6]).toMatchObject({ state: "locked", launched: 4 });
    await launch(a, 1);
    expect(await bal(a)).toBe(pays(6, 5, 4, 3, 1));
    expect(await sparks(a)).toBe(0); // every gift is Bonus Cardbits since Dec 25 2026
    expect((await newYearView(db, a, day(0))).rockets[6].state).toBe("open");
    const both = await Promise.all([launch(a, 0), launch(a, 0)]);
    expect(both.filter((x) => !x.replay)).toHaveLength(1);
    expect(await bal(a)).toBe(pays(6, 5, 4, 3, 1, 0));
  });

  it("allows three accounts per connection per rocket, and pauses for self-exclusion", async () => {
    for (const n of ["c1", "c2", "c3"]) { const c = await make(n); await buy(c); await launch(c, 4); }
    await expect(launch(a, 4)).rejects.toMatchObject({ status: 429 });
    await launch(a, 4, day(4), "9.9.9.9");
    expect(await bal(a)).toBe(pays(4));
    await selfExclude(db, b, 6, day(4));
    await expect(launch(b, 3, day(3), "8.8.8.8")).rejects.toThrow();
    expect(await bal(b)).toBe(0);
  });

  it("rings the bell once a day until the rocket is launched", async () => {
    await ensureNewYearNotice(db, a, day(6));
    await ensureNewYearNotice(db, a, day(6));
    const rows = () => db.siteNotice.findMany({ where: { customerId: a } });
    expect(await rows()).toHaveLength(1);
    expect((await rows())[0]).toMatchObject({ kind: "newyear", title: "6 Days to 2027", href: "/new-year", readAt: null });
    await launch(a, 6);
    await ensureNewYearNotice(db, a, day(6));
    expect((await rows())[0].readAt).not.toBeNull();
    expect(await ensureNewYearNotice(db, b, day(0))).toBeNull(); // not qualified: no New Year's Day ring
    vi.stubEnv("SITE_NEW_YEAR", "staff");
    expect(await ensureNewYearNotice(db, b, day(4))).toBeNull();
  });
});
