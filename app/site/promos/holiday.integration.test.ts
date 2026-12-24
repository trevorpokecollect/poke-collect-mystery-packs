import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  ADVENT_EVENT, CATCH_UP_DOOR, HolidayError, LEVELS, MEGA_CLOSES, MEGA_DAY, MEGA_SHOP, adventMax, adventView, doorReward, doorRewardText, ensureAdventNotice, holidayForOpening,
  notifyMegaWinners, joinMega, megaView, openAdventDoor, reverseHolidayForOpening, setHolidaySettings, settleMega,
} from "./holiday.server";
import { TWELVE_DAYS, TWELVE_DAYS_PLAN, clearEventCache, dealText, liveEvent, loadTwelveDays } from "../engage/events.server";
import { logMailIn } from "./mail-in.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const at = (iso: string) => new Date(iso);

describe("holiday tables", () => {
  it("pays the Standard door schedule Trevor chose", () => {
    expect(doorReward("standard", 7)).toEqual({ bits: 25, entries: 10 }); // Mon
    expect(doorReward("standard", 8)).toEqual({ sparks: 75, xp: 20, entries: 10 }); // Tue
    expect(doorReward("standard", 12)).toEqual({ bits: 75, sparks: 100, entries: 10 }); // Sat
    expect(doorReward("standard", 24)).toEqual({ bits: 150, entries: 20 });
    expect(doorReward("standard", 25)).toEqual({ card: true });
    expect(doorReward("standard", CATCH_UP_DOOR)).toEqual({ sparks: 100, xp: 50, entries: 10 });
    expect(adventMax("standard")).toEqual({ bits: 650, sparks: 875, xp: 150, entries: 200 });
    expect(LEVELS.standard.mega.reduce((a, b) => a + b, 0)).toBe(50_000);
    expect(doorRewardText(doorReward("standard", 12))).toBe("75 Bonus Cardbits + 100 Sparks + 10 Mega Giveaway entries");
    expect(doorRewardText(doorReward("standard", 25))).toMatch(/A Pokémon card if/);
  });
  it("plans 12 deals Dec 14-25 with no top-up bonuses", () => {
    expect(TWELVE_DAYS_PLAN.map((p) => p.day)).toEqual([14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25]);
    expect(TWELVE_DAYS_PLAN.every((p) => p.kind !== ("topup_bonus" as never))).toBe(true);
    expect(dealText({ kind: "bits_back", multiplier: 5, capBits: 500 }, "Booster Pack")).toBe("5% Back in Bonus Cardbits on Booster Packs (Up to 500)");
  });
});

describe.skipIf(!url)("holiday events", () => {
  let a = "", b = "", staff = "";
  const cust = async (email: string) => (await db.siteCustomer.upsert({ where: { email }, update: { frozenAt: null, closedAt: null }, create: { email } }));
  const bal = async (id: string) => (await db.siteWallet.findUnique({ where: { customerId: id } }))?.balance ?? 0;

  beforeAll(async () => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    a = (await cust("hol-a@example.com")).id;
    b = (await cust("hol-b@example.com")).id;
    staff = (await cust("hol-staff@cardbit.com")).id;
    await db.siteAdventClaim.deleteMany({});
    await db.cardbitGiveawayEvent.deleteMany({ where: { shop: MEGA_SHOP } });
    await db.cardbitGiveawayPerson.deleteMany({ where: { shop: MEGA_SHOP } });
    await db.cardbitGiveawayRound.deleteMany({ where: { shop: MEGA_SHOP } });
    await db.cardbitMailIn.deleteMany({ where: { promo: { in: ["mega", "advent"] } } });
    await db.siteEvent.deleteMany({});
    clearEventCache();
    await db.siteLedger.deleteMany({ where: { customerId: { in: [a, b, staff] } } });
    await db.siteWallet.deleteMany({ where: { customerId: { in: [a, b, staff] } } });
    await db.appValue.deleteMany({ where: { key: "cardbit-site:holiday" } });
    await setHolidaySettings(db, "test", { advent: true, mega: true, level: "standard" });
  });
  afterAll(async () => {
    await db.$disconnect();
  });

  it("opens today's door once, even with simultaneous taps, and locks other days", async () => {
    const now = at("2026-12-07T15:00:00Z"); // Mon Dec 7, 9 AM CT
    const c = await db.siteCustomer.findUniqueOrThrow({ where: { id: a } });
    const [r1, r2] = await Promise.all([openAdventDoor(db, c, 7, { now, ip: "1.2.3.4" }), openAdventDoor(db, c, 7, { now, ip: "1.2.3.4" })]);
    expect([r1.replay, r2.replay].sort()).toEqual([false, true]);
    expect(await bal(a)).toBe(25);
    const led = await db.siteLedger.findMany({ where: { customerId: a } });
    expect(led).toHaveLength(1);
    expect(led[0]).toMatchObject({ kind: "BONUS", ref: "promo:advent" });
    await expect(openAdventDoor(db, c, 8, { now })).rejects.toBeInstanceOf(HolidayError);
    // The Catch-Up Door is open Dec 7-13 only.
    await openAdventDoor(db, c, CATCH_UP_DOOR, { now });
    await expect(openAdventDoor(db, c, CATCH_UP_DOOR, { now: at("2026-12-14T15:00:00Z") })).resolves.toMatchObject({ replay: true });
    const v = await adventView(db, a, at("2026-12-09T15:00:00Z"));
    expect(v.doors.find((d) => d.door === 8)?.state).toBe("missed");
    expect(v.doors.find((d) => d.door === 9)?.state).toBe("open");
    expect(v.doors.find((d) => d.door === 10)?.state).toBe("locked");
    expect(v.opened).toBe(2);
    // Mega entries: 10 per door.
    expect((await megaView(db, a, now)).entries).toBe(20);
  });

  it("rings the bell once per door until it's opened, then clears it", async () => {
    await db.siteNotice.deleteMany({ where: { customerId: { in: [a, b] } } });
    const now = at("2026-12-08T15:00:00Z"); // Tue Dec 8, 9 AM CT
    await ensureAdventNotice(db, a, now);
    await ensureAdventNotice(db, a, now); // reload: no duplicate
    const rows = await db.siteNotice.findMany({ where: { customerId: a } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "advent", title: "Door 8 Is Open", href: "/holiday", readAt: null });
    expect(rows[0].body).toContain("75 Sparks + 20 XP + 10 Mega Giveaway entries");
    const c = await db.siteCustomer.findUniqueOrThrow({ where: { id: a } });
    await openAdventDoor(db, c, 8, { now });
    await ensureAdventNotice(db, a, now);
    expect((await db.siteNotice.findFirstOrThrow({ where: { customerId: a } })).readAt).not.toBeNull();
    // Opened before the bell ever loaded: no notice at all. Calendar off or outside Dec 7-25: none.
    const cb = await db.siteCustomer.findUniqueOrThrow({ where: { id: b } });
    await openAdventDoor(db, cb, 8, { now });
    await ensureAdventNotice(db, b, now);
    await ensureAdventNotice(db, b, at("2026-12-26T15:00:00Z"));
    expect(await db.siteNotice.count({ where: { customerId: b } })).toBe(0);
  });

  it("allows 3 accounts per connection per door", async () => {
    const now = at("2026-12-07T15:00:00Z");
    const ids = [a, b, staff, (await cust("hol-d@example.com")).id];
    for (const [i, id] of ids.entries()) {
      const c = await db.siteCustomer.findUniqueOrThrow({ where: { id } });
      const p = openAdventDoor(db, c, 7, { now, ip: "9.9.9.9" });
      if (i < 3) await p;
      else await expect(p).rejects.toThrow(/3 Accounts per Connection/);
    }
  });

  it("refuses doors while the calendar is off", async () => {
    await setHolidaySettings(db, "test", { advent: false });
    const c = await db.siteCustomer.findUniqueOrThrow({ where: { id: a } });
    await expect(openAdventDoor(db, c, 7, { now: at("2026-12-07T15:00:00Z") })).rejects.toThrow(/isn't open/);
    // Level locks once anyone has claimed.
    await setHolidaySettings(db, "test", { advent: true });
    await openAdventDoor(db, c, 7, { now: at("2026-12-07T15:00:00Z") });
    await expect(setHolidaySettings(db, "test", { level: "lean" })).rejects.toThrow(/locked/);
  });

  it("Door 25 pays fallback Cardbits without 10 doors, and a mail-in postcard qualifies", async () => {
    const c = await db.siteCustomer.findUniqueOrThrow({ where: { id: a } });
    const r = await openAdventDoor(db, c, 25, { now: at("2026-12-25T15:00:00Z") });
    expect(r.claim).toMatchObject({ bits: LEVELS.standard.card.fallbackBits, copyId: null });
    const mail = await logMailIn(db, "staff", { promo: "advent", ref: "MI-20261210-001", receivedOn: "2026-12-10", account: "hol-b@example.com", region: "AL", adult: true }, at("2026-12-10T18:00:00Z"));
    expect(mail.status).toBe("accepted");
    expect((await adventView(db, b, at("2026-12-25T15:00:00Z"))).cardQualified).toBe(true);
  });

  it("Door 25 card needs a Cardbits purchase online (Dec 10 2026): 10 doors alone pay the fallback; gift cards don't count", async () => {
    await db.siteTopup.deleteMany({ where: { customerId: a } });
    await db.siteSubscriptionPayment.deleteMany({ where: { customerId: a } });
    for (let d = 7; d <= 16; d++) await db.siteAdventClaim.create({ data: { event: "advent-2026", customerId: a, door: d, day: `2026-12-${String(d).padStart(2, "0")}`, ipKey: "t" } });
    const v = await adventView(db, a, at("2026-12-25T15:00:00Z"));
    expect(v).toMatchObject({ opened: 10, cardQualified: false, cardNeedsPurchase: true });
    await db.siteTopup.create({ data: { customerId: a, baseBits: 2000, bonusBits: 0, cents: 2000, status: "CREDITED", kind: "GIFT", billingState: "TX", billingZip: "75001" } });
    expect((await adventView(db, a, at("2026-12-25T15:00:00Z"))).cardNeedsPurchase).toBe(true);
    const c = await db.siteCustomer.findUniqueOrThrow({ where: { id: a } });
    const r = await openAdventDoor(db, c, 25, { now: at("2026-12-25T15:00:00Z") });
    expect(r.claim).toMatchObject({ bits: LEVELS.standard.card.fallbackBits, copyId: null });
    // With a credited Cardbits top-up, 10 doors qualify.
    await db.siteTopup.create({ data: { customerId: a, baseBits: 1000, bonusBits: 0, cents: 1000, status: "CREDITED", kind: "CARDBITS", billingState: "TX", billingZip: "75001" } });
    expect((await adventView(db, a, at("2026-12-25T15:00:00Z")))).toMatchObject({ cardQualified: true, cardNeedsPurchase: false });
    await db.siteTopup.deleteMany({ where: { customerId: a } });
  });

  it("12 Days: bits back is capped per customer, reversal takes it back, mega entries post", async () => {
    await loadTwelveDays(db, "test");
    await expect(loadTwelveDays(db, "test")).rejects.toThrow(/already loaded/);
    expect(await db.siteEvent.count({ where: { series: TWELVE_DAYS } })).toBe(14);
    const day5 = at("2026-12-18T18:00:00Z");
    expect((await liveEvent(db, "bits_back", day5, { fresh: true }))?.multiplier).toBe(5);
    let got = 0;
    for (let i = 0; i < 6; i++) got += (await db.$transaction((tx) => holidayForOpening(tx, a, "op-" + i, { id: "gold", priceBits: 3500 }, day5))).bitsBack;
    expect(got).toBe(500); // 175 + 175 + 150, then capped
    await db.$transaction((tx) => reverseHolidayForOpening(tx, "op-0", "test"));
    expect(await bal(a)).toBe(325);
    // Day 8 is Booster only.
    const day8 = at("2026-12-21T18:00:00Z");
    expect((await db.$transaction((tx) => holidayForOpening(tx, a, "op-x", { id: "gold", priceBits: 3500 }, day8))).bitsBack).toBe(0);
    expect((await db.$transaction((tx) => holidayForOpening(tx, a, "op-y", { id: "prism", priceBits: 1200 }, day8))).bitsBack).toBe(60);
    const day9 = at("2026-12-22T18:00:00Z");
    expect((await db.$transaction((tx) => holidayForOpening(tx, a, "op-z", { id: "prism", priceBits: 1200 }, day9))).megaEntries).toBe(10);
  });

  it("draws the Mega Giveaway once, never staff, only joined entrants", async () => {
    const now = at("2026-12-10T18:00:00Z");
    for (const id of [a, b, staff]) {
      const c = await db.siteCustomer.findUniqueOrThrow({ where: { id } });
      await openAdventDoor(db, c, 10, { now });
      if (id !== b) await joinMega(db, c, { region: "TX", adult: true }, now);
    }
    expect(await settleMega(db, () => now)).toBe(false); // not closed yet
    const after = () => new Date(MEGA_CLOSES.getTime() + 1000);
    const [d1, d2] = await Promise.all([settleMega(db, after), settleMega(db, after)]);
    expect([d1, d2].filter(Boolean)).toHaveLength(1);
    const round = await db.cardbitGiveawayRound.findUniqueOrThrow({ where: { shop_day: { shop: MEGA_SHOP, day: MEGA_DAY } } });
    expect(round.winnerIds).toEqual([expect.objectContaining({ customerId: a, place: 1, prize: 25_000 })]);
    expect(await bal(a)).toBe(25_000 + 0); // Thu Dec 10 door pays Sparks + XP, no Cardbits
    expect(await bal(staff)).toBe(0);
    // Every winner gets one email (Official Rules A7), and later passes send nothing.
    const sent: unknown[] = [];
    const send = async (...x: unknown[]) => { sent.push(x); };
    expect(await notifyMegaWinners(db, send)).toBe(1);
    expect(await notifyMegaWinners(db, send)).toBe(0);
    expect(sent).toEqual([["hol-a@example.com", { day: MEGA_DAY, kind: "bits", title: "25,000 Cardbits", bits: 25_000, mega: true }, "mega-won:2026:1"]]);
    expect((await db.siteAdventClaim.count({ where: { event: ADVENT_EVENT } }))).toBe(3);
  });

  it("from the drawing on, Door 24 shows and pays no Mega entries", async () => {
    const before = new Date(MEGA_CLOSES.getTime() - 60_000), after = new Date(MEGA_CLOSES.getTime() + 60_000);
    const door = async (now: Date) => (await adventView(db, a, now)).doors.find((d) => d.door === 24)!;
    expect((await door(before)).reward).toEqual({ bits: 150, entries: 20 });
    expect((await door(after)).reward).toEqual({ bits: 150 });
    await db.siteNotice.deleteMany({ where: { customerId: a } });
    await ensureAdventNotice(db, a, after);
    expect((await db.siteNotice.findFirstOrThrow({ where: { customerId: a, kind: "advent" } })).body).toContain("gift: 150 Bonus Cardbits. Open it");
    const c = await db.siteCustomer.findUniqueOrThrow({ where: { id: a } });
    await openAdventDoor(db, c, 24, { now: after });
    expect((await door(after)).got).toMatchObject({ bits: 150, entries: 0 });
    expect((await megaView(db, a, after)).open).toBe(false);
  });
});
