import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { balanceOf } from "../core/ledger.server";
import { activeRound } from "../../giveaway/entries.server";
import { dayOffset, drawWindow } from "../../giveaway/rules";
import { SITE_RATES, siteRates } from "../../giveaway/site-rates.server";
import { SITE_GIVEAWAY_SHOP as shop, setSiteGiveaway, settleDueSiteRounds, siteFundEntries } from "./promos.server";
import { logMailIn, MAIL_IN_SHOP } from "./mail-in.server";
import {
  addBitsPrize, addPrizeCopies, ensureSitePrize, notifySiteWinners, PRIZE_STATUS, prizeDesk, PrizeError, removePrize, roundPrize, updatePrize,
} from "./giveaway-prizes.server";
import { cardbitDay } from "../../lib/cardbit-levels";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const EMAIL = "@gwprize.test";
const wipe = async () => {
  await db.siteGiveawayPrize.deleteMany();
  await db.siteCopyEvent.deleteMany({ where: { copyId: { in: (await db.siteCopy.findMany({ where: { receiptKey: { startsWith: "gwprize:" } }, select: { id: true } })).map((c) => c.id) } } });
  await db.siteCopy.deleteMany({ where: { receiptKey: { startsWith: "gwprize:" } } });
  await db.cardbitMailIn.deleteMany({ where: { shop: MAIL_IN_SHOP } });
  await db.siteNotice.deleteMany();
  await db.siteLedger.deleteMany();
  await db.siteWallet.deleteMany();
  for (const t of [db.cardbitGiveawayEvent, db.cardbitGiveawayRound, db.cardbitGiveawayPerson, db.cardbitGiveawayAudit, db.cardbitGiveawayConfig] as unknown as { deleteMany: (a: unknown) => Promise<unknown> }[])
    await t.deleteMany({ where: { shop } });
  await db.siteCustomer.deleteMany({ where: { email: { endsWith: EMAIL } } });
};
let n = 0;
const copy = (retailBits: number | null, extra: Record<string, unknown> = {}) =>
  db.siteCopy.create({
    data: {
      receiptKey: "gwprize:" + ++n, printingKey: "pk-" + n, title: "Charizard ex " + n, game: "pokemon", setName: "Obsidian Flames",
      number: "125", name: "Charizard ex", finish: "Holofoil", language: "English", condition: "Near Mint", lookKey: "l" + n, faceKey: "f" + n,
      status: "FOR_SALE", retailBits, ...extra,
    },
  });
const postcard = (account: string) => ({
  ref: "MI-20261208-" + String(++n).padStart(3, "0"), receivedOn: cardbitDay(new Date()), promo: "giveaway", account, region: "TX", adult: true,
});
const closeToday = async () => {
  const { day } = drawWindow(new Date());
  await db.cardbitGiveawayRound.update({ where: { shop_day: { shop, day } }, data: { closesAt: new Date(Date.now() - 1000) } });
  return day;
};

describe.skipIf(!url)("rotating Daily Giveaway prizes", () => {
  let a: Awaited<ReturnType<typeof db.siteCustomer.create>>, b: typeof a;
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await wipe();
    vi.unstubAllEnvs();
    vi.stubEnv("SITE_GIVEAWAY_PRIZES_FROM", "2026-01-01"); // rotation on for every test drawing
    a = await db.siteCustomer.create({ data: { email: "a" + EMAIL, name: "Ann A" } });
    b = await db.siteCustomer.create({ data: { email: "b" + EMAIL, name: "Bo B" } });
    await setSiteGiveaway(db, "test", { enabled: true, rulesUrl: "https://cardbit.com/official-rules", freeInstructions: "Mail a postcard." });
  });
  afterAll(async () => {
    await wipe();
    await db.$disconnect();
  });

  it("holds a prize card out of sale and only accepts unowned, priced, loose copies", async () => {
    const ok = await copy(6000), owned = await copy(6000, { status: "VAULTED", ownerId: a.id }), pricey = await copy(30000), pooled = await copy(5000, { packId: "booster" });
    await expect(addPrizeCopies(db, "staff", { copyIds: [owned.id] })).rejects.toBeInstanceOf(PrizeError);
    await expect(addPrizeCopies(db, "staff", { copyIds: [pricey.id] })).rejects.toBeInstanceOf(PrizeError);
    await expect(addPrizeCopies(db, "staff", { copyIds: [pooled.id] })).rejects.toBeInstanceOf(PrizeError);
    await addPrizeCopies(db, "staff", { copyIds: [ok.id] });
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: ok.id } })).status).toBe(PRIZE_STATUS);
    await expect(addPrizeCopies(db, "staff", { copyIds: [ok.id] })).rejects.toBeInstanceOf(PrizeError); // already a prize
    const [prize] = (await prizeDesk(db)).upNext;
    await removePrize(db, "staff", { id: prize.id });
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: ok.id } })).status).toBe("FOR_SALE");
  });

  it("freezes today's prize, moves the card to the winner's Vault once, and emails only rotating winners", async () => {
    const c = await copy(8000);
    await addPrizeCopies(db, "staff", { copyIds: [c.id] });
    const day = await ensureSitePrize(db);
    expect(await roundPrize(db, day!)).toMatchObject({ kind: "card", title: c.title });
    // A later prize doesn't replace the frozen one.
    await addBitsPrize(db, "staff", { bits: 20000 });
    await ensureSitePrize(db);
    expect((await roundPrize(db, day!)).kind).toBe("card");

    await logMailIn(db, "staff", postcard("a" + EMAIL), new Date());
    await closeToday();
    const [x, y] = await Promise.all([settleDueSiteRounds(db), settleDueSiteRounds(db)]); // concurrent settles
    expect(x + y).toBe(1);
    expect(await settleDueSiteRounds(db)).toBe(0);
    const won = await db.siteCopy.findUniqueOrThrow({ where: { id: c.id } });
    expect(won).toMatchObject({ status: "VAULTED", ownerId: a.id, acquiredVia: "giveaway" });
    expect(await balanceOf(db, a.id)).toBe(0); // a card, not Cardbits
    expect(await db.siteNotice.count({ where: { customerId: a.id, kind: "giveaway" } })).toBe(1);

    const sent: string[] = [];
    await notifySiteWinners(db, async (to) => { sent.push(to); });
    await notifySiteWinners(db, async (to) => { sent.push(to); });
    expect(sent).toEqual(["a" + EMAIL]);
  });

  it("puts the card back in Up Next when nobody is eligible", async () => {
    const c = await copy(5000);
    await addPrizeCopies(db, "staff", { copyIds: [c.id] });
    await ensureSitePrize(db);
    await closeToday();
    expect(await settleDueSiteRounds(db)).toBe(1);
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: c.id } })).status).toBe(PRIZE_STATUS);
    expect((await db.siteGiveawayPrize.findFirstOrThrow({ where: { copyId: c.id } })).usedDay).toBeNull();
  });

  it("pays Cardbits equal to the ARV when the card went missing before the drawing", async () => {
    const c = await copy(7500);
    await addPrizeCopies(db, "staff", { copyIds: [c.id] });
    await ensureSitePrize(db);
    await db.siteCopy.update({ where: { id: c.id }, data: { status: "REMOVED" } });
    await logMailIn(db, "staff", postcard("a" + EMAIL), new Date());
    await closeToday();
    await settleDueSiteRounds(db);
    expect(await balanceOf(db, a.id)).toBe(7500);
  });

  it("skips anyone who won in the last 30 days", async () => {
    const { day } = drawWindow(new Date());
    await db.cardbitGiveawayRound.create({
      data: { shop, day: dayOffset(day, -10), opensAt: new Date(0), closesAt: new Date(1), closedAt: new Date(2), seed: "s", commitment: "c", winnerId: a.id },
    });
    await addBitsPrize(db, "staff", {});
    await ensureSitePrize(db);
    await logMailIn(db, "staff", postcard("a" + EMAIL), new Date());
    await logMailIn(db, "staff", postcard("b" + EMAIL), new Date());
    await closeToday();
    await settleDueSiteRounds(db);
    expect((await db.cardbitGiveawayRound.findUniqueOrThrow({ where: { shop_day: { shop, day } } })).winnerId).toBe(b.id);
    expect(await balanceOf(db, b.id)).toBe(10000);
  });

  it("allows one pin per day and only after the open drawing", async () => {
    const { day } = drawWindow(new Date());
    await addBitsPrize(db, "staff", { pinnedDay: dayOffset(day, 2) });
    await expect(addBitsPrize(db, "staff", { pinnedDay: dayOffset(day, 2) })).rejects.toBeInstanceOf(PrizeError);
    const [p] = (await prizeDesk(db)).upNext;
    await expect(updatePrize(db, "staff", { id: p.id, pinnedDay: dayOffset(day, -1) })).rejects.toBeInstanceOf(PrizeError);
  });

  it("uses the new entry rates from the rotation start: 10 per 100 paid Cardbits and 100 per postcard", async () => {
    expect(siteRates("2026-01-02")).toEqual(SITE_RATES.after);
    vi.stubEnv("SITE_GIVEAWAY_PRIZES_FROM", "2099-01-01");
    expect(siteRates(drawWindow(new Date()).day)).toEqual(SITE_RATES.before);
    vi.stubEnv("SITE_GIVEAWAY_PRIZES_FROM", "2026-01-01");
    await db.$transaction((tx) => siteFundEntries(tx as never, a.id, "topup-1", 1000));
    await logMailIn(db, "staff", postcard("b" + EMAIL), new Date());
    const round = await activeRound(db as never, new Date(), shop);
    const ev = await db.cardbitGiveawayEvent.findMany({ where: { shop, day: round.day } });
    expect(ev.find((e) => e.kind === "purchase")?.entries).toBe(100);
    expect(ev.find((e) => e.kind === "mail-in")?.entries).toBe(100);
  });
});
