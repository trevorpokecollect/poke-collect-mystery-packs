import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { selfExclude } from "../play/limits.server";
import { siteFacts } from "../help/facts.server";
import { homePromos } from "./strip";
import { BOT_MISSION, BUILD_BOT_EVENT, addPart, buildBotView, ensureBuildBotNotice } from "./build-bot.server";
import { BUILD_BOT_DAYS, BUILD_BOT_END_UTC, BUILD_BOT_START_UTC, buildBotDay, buildBotLive, buildBotMode, previewParts, withBuildBotCopy } from "./build-bot-mode";
import { PARTS, kitbashFile } from "./build-bot-art";
import { buildHtml, claimBits } from "./build-bot-page";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const ON = { SITE_BUILD_BOT: "on" } as NodeJS.ProcessEnv;
/** 9 AM CT on this event day. */
const at = (day: number) => new Date(BUILD_BOT_START_UTC + (day - 1) * 86_400_000 + 9 * 3_600_000);
const file = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");

describe("Build-A-BitBot switch, dates and copy", () => {
  it("is staff-only until switched on, then runs Jan 2 to Jan 28 Central", () => {
    expect([{}, { SITE_BUILD_BOT: "x" }, { SITE_BUILD_BOT: "OFF" }, ON].map((e) => buildBotMode(e as NodeJS.ProcessEnv))).toEqual(["staff", "staff", "off", "on"]);
    expect([BUILD_BOT_START_UTC - 1, BUILD_BOT_START_UTC, BUILD_BOT_END_UTC - 1, BUILD_BOT_END_UTC].map((t) => buildBotLive(t, ON))).toEqual([false, true, true, false]);
    expect(buildBotLive(BUILD_BOT_START_UTC, {} as NodeJS.ProcessEnv)).toBe(false);
    expect([BUILD_BOT_START_UTC - 1, BUILD_BOT_START_UTC, BUILD_BOT_END_UTC - 1, BUILD_BOT_END_UTC].map(buildBotDay)).toEqual([0, 1, 27, 28]);
    const ct = (t: number) => new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", dateStyle: "short", timeStyle: "short" }).format(t);
    expect([ct(BUILD_BOT_START_UTC), ct(BUILD_BOT_END_UTC - 60_000)]).toEqual(["1/2/27, 12:00 AM", "1/28/27, 11:59 PM"]);
    expect(["cb_bot=3", "a=1; cb_bot=20", "cb_bot=21", "xcb_bot=3", "", null].map(previewParts)).toEqual([3, 20, null, null, null, null]);
  });
  it("keeps the event off customer pages until it starts", () => {
    for (const f of ["how-it-works", "policies"]) {
      const html = file(`../partials/${f}.html`);
      expect(withBuildBotCopy(html, false)).not.toMatch(/bitbot (part|\(jan)|kitbash/i);
      expect(withBuildBotCopy(html, true)).toMatch(/Kitbash/);
      expect(withBuildBotCopy(html, true)).not.toContain("buildbot:");
    }
    expect(homePromos({}, "/holiday", at(1)).map((p) => p.kind)).not.toContain("buildbot");
    expect(homePromos(ON, "/holiday", new Date(BUILD_BOT_START_UTC - 1)).map((p) => p.kind)).not.toContain("buildbot");
    expect(homePromos(ON, "/holiday", at(1)).map((p) => p.kind)).toContain("buildbot");
    vi.stubEnv("SITE_BUILD_BOT", "on");
    vi.useFakeTimers({ now: BUILD_BOT_START_UTC - 1, toFake: ["Date"] });
    expect(siteFacts(true)).not.toMatch(/Build-A-BitBot/);
    vi.setSystemTime(BUILD_BOT_START_UTC);
    expect(siteFacts(true)).toMatch(/Build-A-BitBot/);
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });
  it("has 20 parts, pays 2,350 at most, and its picture file is up to date", () => {
    expect(PARTS.map((p) => p.n)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    const all = Array.from({ length: BUILD_BOT_DAYS }, (_, i) => claimBits(i + 1));
    expect(all.reduce((a, b) => a + b, 0)).toBe(2350);
    expect([1, 5, 20, 25].map(claimBits)).toEqual([50, 300, 300, 50]);
    expect(file("../../../public/site/img/build-bot/kitbash.svg")).toBe(kitbashFile() + "\n");
  });
  it("draws the right button and an honest pace line", () => {
    const base = { claims: 0, claimedToday: false, signedIn: true, bought: true, day: 1, now: at(1).getTime(), path: "/build-a-bitbot", bits: "b" };
    expect(buildHtml(base)).toContain("Add Today's Part");
    expect(buildHtml(base)).toContain("miss 7 more days");
    expect(buildHtml({ ...base, claims: 1, claimedToday: true })).not.toContain("<form");
    expect(buildHtml({ ...base, claims: 1, claimedToday: true })).toContain("miss 7 more days");
    expect(buildHtml({ ...base, day: 8 })).toContain("Add a part every day from here");
    expect(buildHtml({ ...base, day: 9 })).toContain("aren't enough days left");
    expect(buildHtml({ ...base, bought: false })).toContain("data-cb-buy-cardbits");
    expect(buildHtml({ ...base, bought: false })).not.toContain("<form");
    expect(buildHtml({ ...base, signedIn: false, bought: false })).toContain("Sign In to Build");
    expect(buildHtml({ ...base, claims: 20, day: 21 })).toContain("Get Today's Cardbits");
    expect(buildHtml({ ...base, day: 28 })).not.toContain("<form");
  });
});

describe.skipIf(!url)("Build-A-BitBot claims", () => {
  const ids: string[] = [];
  let a = "";
  const make = async (name: string, paid = true) => {
    const c = await db.siteCustomer.upsert({ where: { email: `${name}@buildbot.test` }, update: {}, create: { email: `${name}@buildbot.test` } });
    ids.push(c.id);
    if (paid) await db.siteTopup.create({ data: { customerId: c.id, baseBits: 1000, bonusBits: 0, cents: 1000, status: "CREDITED", billingState: "TX", billingZip: "75001" } });
    return c.id;
  };
  const add = async (id: string, day: number, ip = "1.2.3.4") => addPart(db, await db.siteCustomer.findUniqueOrThrow({ where: { id } }), { now: at(day), ip });
  const bal = async (id: string) => (await db.siteWallet.findUnique({ where: { customerId: id } }))?.balance ?? 0;
  const wipe = async () => {
    await db.siteAdventClaim.deleteMany({ where: { event: BUILD_BOT_EVENT } });
    for (const t of [db.siteMissionClaim, db.siteNotice, db.siteTopup, db.siteLedger, db.siteWallet] as unknown as { deleteMany: (a: unknown) => Promise<unknown> }[]) await t.deleteMany({ where: { customerId: { in: ids } } });
  };
  beforeAll(() => { execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" }); }, 300_000);
  beforeEach(async () => { vi.stubEnv("SITE_BUILD_BOT", "on"); await wipe(); a = await make("a"); });
  afterEach(async () => { await wipe(); vi.unstubAllEnvs(); });
  afterAll(() => db.$disconnect());

  it("pays once a day, even for ten taps at once", async () => {
    const r = await Promise.all(Array.from({ length: 10 }, () => add(a, 1)));
    expect(r.filter((x) => !x.replay)).toEqual([{ replay: false, part: 1, bits: 50 }]);
    expect(await bal(a)).toBe(50);
    expect(await buildBotView(db, a, at(1))).toEqual({ claims: 1, claimedToday: true, bought: true, day: 1 });
    expect(await buildBotView(db, a, at(2))).toMatchObject({ claims: 1, claimedToday: false });
  });
  it("counts parts, not days: skipped days don't lose parts, and 20 parts unlock Kitbash", async () => {
    const days = Array.from({ length: BUILD_BOT_DAYS }, (_, i) => i + 1).filter((d) => ![2, 3, 10, 11, 12].includes(d)); // 22 days
    for (const [i, d] of days.entries()) {
      expect((await add(a, d)).part).toBe(i < 20 ? i + 1 : 0);
      expect(await db.siteMissionClaim.count({ where: { customerId: a, missionId: BOT_MISSION } })).toBe(i < 19 ? 0 : 1);
    }
    expect(await bal(a)).toBe(22 * 50 + 4 * 250);
    const rows = await db.siteLedger.findMany({ where: { customerId: a } });
    expect(rows.every((r) => r.kind === "BONUS" && r.ref === "promo:build-bot")).toBe(true);
    expect(await db.siteNotice.count({ where: { customerId: a, title: "You Built Kitbash!" } })).toBe(1);
  }, 60_000);
  it("refuses accounts that never bought, frozen or self-excluded ones, and days outside the event", async () => {
    const free = await make("free", false);
    await expect(add(free, 1)).rejects.toMatchObject({ status: 403 });
    await expect(add(a, 0)).rejects.toThrow("isn't open");
    await expect(add(a, 28)).rejects.toThrow("isn't open");
    await expect(addPart(db, { id: a, frozenAt: new Date(), closedAt: null }, { now: at(1) })).rejects.toMatchObject({ status: 403 });
    vi.stubEnv("SITE_BUILD_BOT", "staff");
    await expect(add(a, 1)).rejects.toThrow("isn't open");
    vi.stubEnv("SITE_BUILD_BOT", "on");
    const out = await make("out");
    await selfExclude(db, out, 6, at(1));
    await expect(add(out, 2)).rejects.toThrow();
    expect(await bal(out) + await bal(free) + await bal(a)).toBe(0);
  });
  it("allows 3 accounts per connection a day", async () => {
    for (const n of ["b", "c", "d"]) await add(await make(n), 1, "9.9.9.9");
    await expect(add(a, 1, "9.9.9.9")).rejects.toMatchObject({ status: 429 });
    expect((await add(a, 2, "9.9.9.9")).part).toBe(1);
  });
  it("rings the bell once a day for buyers and clears it after the part is added", async () => {
    expect((await ensureBuildBotNotice(db, a, at(1)))?.body).toContain("part 1 of 20 (Left Sneaker)");
    expect(await ensureBuildBotNotice(db, a, at(1))).toBeNull();
    await add(a, 1);
    await ensureBuildBotNotice(db, a, at(1));
    expect(await db.siteNotice.count({ where: { customerId: a, readAt: null } })).toBe(0);
    expect(await ensureBuildBotNotice(db, await make("free2", false), at(1))).toBeNull();
  });
});
