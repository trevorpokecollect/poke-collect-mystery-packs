import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { enterOrBonus } from "../../giveaway/entries.server";
import { boostView, clearBoostCache, paidBoost, periodBoost } from "./giveaway-boost.server";
import { logMailIn } from "./mail-in.server";
import { doubleAll, freeBoost, mewBoost } from "./mew-mode";
import { MEW_SHOP, claimMew, claimMewOnce, claimMewWhatnot, doubleAllCatchUp, mewBar, mewDoubleCatchUp, mewFriendEntries, mewFundEntries } from "./mew.server";
import { SITE_GIVEAWAY_SHOP as DAILY, setSiteGiveaway, siteFundEntries } from "./promos.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const t = (s: string) => new Date(s);
const BEFORE = t("2026-12-30T17:59:00Z"), IN = t("2026-12-30T18:00:00Z"), NIGHT = t("2026-12-31T02:30:00Z"), LAST = t("2026-12-31T05:59:59Z"), OVER = t("2026-12-31T06:00:00Z");

describe("double entries on every action (Dec 30 2026, noon to midnight CT)", () => {
  it("runs exactly those hours", () => {
    expect([BEFORE, IN, NIGHT, LAST, OVER].map((d) => freeBoost(d.getTime()))).toEqual([1, 2, 2, 2, 1]);
    expect([mewBoost("2026-12-30", BEFORE.getTime()), mewBoost("2026-12-30", IN.getTime())]).toEqual([1, 2]);
    expect(doubleAll(t("2026-12-29T23:00:00Z").getTime())).toBeUndefined(); // Tuesday's hours were top-ups only
  });
});

describe.skipIf(!url)("double entries on every action, stored", () => {
  let a: Awaited<ReturnType<typeof db.siteCustomer.create>>, b: typeof a;
  const wipe = async () => {
    for (const s of [db.cardbitGiveawayEvent, db.cardbitGiveawayRound, db.cardbitGiveawayPerson, db.cardbitGiveawayAudit, db.cardbitGiveawayConfig, db.cardbitMailIn] as unknown as { deleteMany: (x: unknown) => Promise<unknown> }[]) await s.deleteMany({ where: { shop: { in: [DAILY, MEW_SHOP] } } });
    await db.siteEvent.deleteMany({ where: { kind: "giveaway_entries" } });
    await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@dbl.test" } } });
    clearBoostCache();
  };
  const at = (d: Date) => vi.setSystemTime(d);
  const rows = async (shop: string, customerId = a.id) => Object.fromEntries((await db.cardbitGiveawayEvent.findMany({ where: { shop, customerId } })).map((e) => [`${e.kind}@${e.day}`, e.entries]));
  beforeAll(() => { execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" }); }, 60_000);
  beforeEach(async () => {
    await wipe();
    vi.stubEnv("SITE_MEW", "on"); vi.stubEnv("SITE_MEW_WHATNOT", "on");
    vi.useFakeTimers({ toFake: ["Date"], now: BEFORE });
    [a, b] = await Promise.all(["a", "b"].map((n) => db.siteCustomer.create({ data: { email: `${n}@dbl.test` } })));
    await setSiteGiveaway(db, "test", { enabled: true, rulesUrl: "https://cardbit.com/official-rules", freeInstructions: "Mail a postcard." });
  });
  afterAll(async () => { vi.useRealTimers(); vi.unstubAllEnvs(); await wipe(); await db.$disconnect(); });

  const dailyAll = async (name: string) => {
    await enterOrBonus(db, a.id, { intent: "whatnot", adult: true, region: "TX", username: name }, DAILY);
    await enterOrBonus(db, a.id, { intent: "enter" }, DAILY);
    for (const network of ["facebook", "instagram", "discord"]) await enterOrBonus(db, a.id, { intent: "social", network }, DAILY);
    await enterOrBonus(db, a.id, { intent: "share" }, DAILY);
    await db.$transaction((tx) => siteFundEntries(tx, a.id, "dbl-1", 1000));
  };
  it("Daily Giveaway: usual amounts before noon, twice in the hours, also after the 8 PM drawing", async () => {
    await dailyAll("dbl.fan");
    const d = "@2026-12-30";
    expect(await rows(DAILY)).toEqual({ ["whatnot" + d]: 100, ["daily" + d]: 1, ["facebook" + d]: 50, ["instagram" + d]: 50, ["discord" + d]: 100, ["share" + d]: 25, ["purchase" + d]: 100 });
    await db.cardbitGiveawayEvent.deleteMany({ where: { shop: DAILY } });
    at(IN);
    await dailyAll("dbl.fan");
    await dailyAll("dbl.fan"); // a repeat adds nothing
    expect(await rows(DAILY)).toEqual({ ["whatnot" + d]: 200, ["daily" + d]: 2, ["facebook" + d]: 100, ["instagram" + d]: 100, ["discord" + d]: 200, ["share" + d]: 50, ["purchase" + d]: 200 });
    at(NIGHT);
    await enterOrBonus(db, a.id, { intent: "enter" }, DAILY);
    expect((await rows(DAILY))["daily@2026-12-31"]).toBe(2);
    expect([await periodBoost(db, "2026-12-29"), await periodBoost(db, "2026-12-30"), await periodBoost(db, "2026-12-31"), await periodBoost(db, "2027-01-01")]).toEqual([1, 2, 2, 1]);
    expect([await paidBoost(db, LAST), await paidBoost(db, OVER)]).toEqual([2, 1]);
  });
  it("Mew: every way counts twice, a postcard keeps its equal amount, and it all stops at midnight", async () => {
    at(IN);
    await db.siteMarketing.create({ data: { customerId: a.id, smsPhone: "+12055550163", smsRequestedAt: IN } });
    await db.siteDiscordLink.create({ data: { customerId: a.id, discordUserId: "dbl-d1" } });
    await db.siteReferral.create({ data: { referrerId: a.id, refereeId: b.id } as never });
    expect(await claimMew(db, a, { region: "TX", adult: true }, { now: IN })).toEqual({ entries: 100, replay: false });
    expect(await claimMew(db, a, {}, { now: NIGHT })).toEqual({ entries: 100, replay: true });
    for (const w of ["texts", "discord"] as const) expect((await claimMewOnce(db, a, w, IN)).entries).toBe(200);
    expect((await claimMewWhatnot(db, a, "dbl.fan", IN)).entries).toBe(2000);
    await db.$transaction((tx) => mewFundEntries(tx, a.id, "dbl-m", 1000, IN));
    await db.$transaction((tx) => mewFriendEntries(tx, { id: "dbl-f", customerId: b.id, baseBits: 2000 }, IN));
    const d = "@2027-01-29";
    expect(await rows(MEW_SHOP)).toEqual({ ["daily" + d]: 100, ["texts" + d]: 200, ["discord" + d]: 200, ["whatnot" + d]: 2000, ["purchase" + d]: 200, ["friend" + d]: 1000 });
    at(OVER);
    expect((await claimMew(db, a, {}, { now: OVER })).entries).toBe(50);
    await db.$transaction((tx) => mewFundEntries(tx, a.id, "dbl-n", 1000, OVER));
    expect((await db.cardbitGiveawayEvent.findFirstOrThrow({ where: { shop: MEW_SHOP, key: "fund:dbl-n" } })).entries).toBe(100);
    expect(typeof logMailIn).toBe("function");
  });
  it("tells the bar, and tops up rows an older copy saved, once", async () => {
    expect(await boostView(db, "a@dbl.test")).toBeNull();
    at(IN);
    expect(await boostView(db, null)).toMatchObject({ all: true, live: true, multiplier: 2, endsAt: OVER.toISOString() });
    expect(await mewBar(db, null, null, IN)).toMatchObject({ all: true, boost: 2, daily: 100, boostEndsAt: OVER.toISOString() });
    const row = (shop: string, key: string, note: string | null, postedAt: Date, entries = 10) => db.cardbitGiveawayEvent.create({ data: { shop, day: shop === DAILY ? "2026-12-30" : "2027-01-29", customerId: a.id, key, kind: "purchase", entries, note, postedAt } });
    await db.$transaction((tx) => siteFundEntries(tx, a.id, "dbl-r1", 100)); // makes the rounds, already doubled
    await db.$transaction((tx) => mewFundEntries(tx, a.id, "dbl-r2", 100, IN));
    await row(DAILY, "dbl:old", null, IN); await row(MEW_SHOP, "dbl:old", null, IN); await row(MEW_SHOP, "dbl:early", null, BEFORE); await row(MEW_SHOP, "dbl:done", "Double Entries x2", IN, 20);
    expect(await doubleAllCatchUp(db, NIGHT)).toBe(2);
    expect(await doubleAllCatchUp(db, NIGHT)).toBe(0);
    expect(await mewDoubleCatchUp(db, NIGHT)).toBe(0);
    const got = await db.cardbitGiveawayEvent.findMany({ where: { customerId: a.id, key: { startsWith: "dbl:" } }, orderBy: [{ shop: "asc" }, { key: "asc" }], select: { key: true, entries: true } });
    expect(got.map((g) => g.entries).sort((x, y) => x - y)).toEqual([10, 20, 20, 20]);
  });
});
