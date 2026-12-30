import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { siteRates } from "../../giveaway/site-rates.server";
import { createEvent, EventError } from "../engage/events.server";
import { SITE_GIVEAWAY_SHOP as shop, setSiteGiveaway, siteFundEntries } from "./promos.server";
import { logMailIn, MAIL_IN_SHOP } from "./mail-in.server";
import { boostView, clearBoostCache, paidBoost, periodBoost } from "./giveaway-boost.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const H = 3600_000;
const wipe = async () => {
  await db.cardbitMailIn.deleteMany({ where: { shop: MAIL_IN_SHOP } });
  await db.siteEvent.deleteMany({ where: { kind: "giveaway_entries" } });
  for (const t of [db.cardbitGiveawayEvent, db.cardbitGiveawayRound, db.cardbitGiveawayPerson, db.cardbitGiveawayAudit, db.cardbitGiveawayConfig] as unknown as { deleteMany: (a: unknown) => Promise<unknown> }[])
    await t.deleteMany({ where: { shop } });
  await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@boost.test" } } });
  clearBoostCache();
};
const event = (startsAt: Date, endsAt: Date, multiplier = 2) =>
  db.siteEvent.create({ data: { kind: "giveaway_entries", title: "Double Giveaway Entries", multiplier, startsAt, endsAt } });
const open = () => setSiteGiveaway(db, "test", { enabled: true, rulesUrl: "https://cardbit.com/official-rules", freeInstructions: "Mail a postcard." });

describe.skipIf(!url)("Double Giveaway Entries event", () => {
  let a: Awaited<ReturnType<typeof db.siteCustomer.create>>;
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-05T18:00:00Z") }); // away from Dec 30 2026, when every action counts twice
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await wipe();
    a = await db.siteCustomer.create({ data: { email: "a@boost.test", name: "Ann A" } });
  });
  afterAll(async () => {
    vi.useRealTimers();
    await wipe();
    await db.$disconnect();
  });

  it("doubles paid entries only while the event runs, and notes it on the entry", async () => {
    await open();
    await db.$transaction((tx) => siteFundEntries(tx, a.id, "t-plain", 1000));
    const plain = await db.cardbitGiveawayEvent.findUniqueOrThrow({ where: { shop_key: { shop, key: "fund:t-plain" } } });
    const rate = siteRates(plain.day).paidPer100;
    expect(plain.entries).toBe(10 * rate);
    await event(new Date(Date.now() + H), new Date(Date.now() + 2 * H)); // upcoming: no boost yet
    expect(await paidBoost(db)).toBe(1);
    await event(new Date(Date.now() - H), new Date(Date.now() + H));
    expect(await paidBoost(db)).toBe(2);
    await db.$transaction((tx) => siteFundEntries(tx, a.id, "t-boost", 1000));
    const boosted = await db.cardbitGiveawayEvent.findUniqueOrThrow({ where: { shop_key: { shop, key: "fund:t-boost" } } });
    expect(boosted).toMatchObject({ entries: 20 * rate, note: "Double Giveaway Entries x2" });
  });

  it("gives a postcard the same multiple in any Entry Period the event touches", async () => {
    await open();
    // Dec 7 2026 noon CT -> the Dec 7 drawing (Entry Period Dec 6 8 PM to Dec 7 8 PM CT = Dec 7 02:00Z to Dec 8 02:00Z).
    const at = new Date("2026-12-07T18:00:00Z");
    expect(await periodBoost(db, "2026-12-07")).toBe(1);
    await event(new Date("2026-12-08T01:00:00Z"), new Date("2026-12-09T02:00:00Z")); // starts the last hour of the period
    expect(await periodBoost(db, "2026-12-07")).toBe(2);
    expect(await periodBoost(db, "2026-12-06")).toBe(1);
    const row = await logMailIn(db, "staff", { ref: "MI-20261207-901", receivedOn: "2026-12-07", promo: "giveaway", account: "a@boost.test", region: "TX", adult: true }, at);
    expect(row).toMatchObject({ status: "accepted", value: siteRates("2026-12-07").mailIn * 2 });
  });

  it("shows the live event to everyone and an upcoming one only to staff (36 h preview)", async () => {
    const ev = await event(new Date(Date.now() + 10 * H), new Date(Date.now() + 40 * H));
    expect(await boostView(db, "fan@boost.test")).toBeNull();
    expect(await boostView(db, null)).toBeNull();
    expect(await boostView(db, "trevor@cardbit.com")).toMatchObject({ id: ev.id, multiplier: 2, live: false, preview: true });
    process.env.SITE_STAFF_PREVIEW = "off"; // staff previews off: staff see what customers see
    try {
      expect(await boostView(db, "trevor@cardbit.com")).toBeNull();
    } finally {
      delete process.env.SITE_STAFF_PREVIEW;
    }
    await db.siteEvent.update({ where: { id: ev.id }, data: { startsAt: new Date(Date.now() - H) } });
    clearBoostCache();
    expect(await boostView(db, "fan@boost.test")).toMatchObject({ id: ev.id, live: true, preview: false });
  });

  it("only allows a whole 2x or 3x, site-wide", async () => {
    const base = { kind: "giveaway_entries", startsAt: new Date(Date.now() + H).toISOString(), endsAt: new Date(Date.now() + 5 * H).toISOString() };
    await expect(createEvent(db, "test", { ...base, multiplier: 2.5 })).rejects.toThrow(EventError);
    await expect(createEvent(db, "test", { ...base, multiplier: 4 })).rejects.toThrow(EventError);
    await expect(createEvent(db, "test", { ...base, multiplier: 2, packId: "gold" })).rejects.toThrow(EventError);
    expect((await createEvent(db, "test", { ...base, multiplier: 3 })).title).toBe("Triple Giveaway Entries");
  });
});
