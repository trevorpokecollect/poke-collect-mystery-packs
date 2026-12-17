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
  addBitsPrize, addPrizeCopies, changeOpenPrize, ensureSitePrize, notifySiteWinners, PRIZE_STATUS, prizeCandidates, prizeDesk, PrizeError, removePrize, roundPrize, updatePrize,
} from "./giveaway-prizes.server";
import { cardbitDay } from "../../lib/cardbit-levels";
import { action as giveawayRoute } from "../../routes/internal.site-giveaway";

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

  it("searches prizes by a Cardbits range and kind, and shows slabs and sealed with their own picture (Dec 17 2026)", async () => {
    const card = await copy(8000), cheap = await copy(900);
    const slab = await copy(42000, { status: "DRAFT", kind: "slab", grader: "PSA", grade: "10", renderFront: "/media/slab/x/still.png", title: "Umbreon ex PSA 10" });
    const box = await copy(30000, { status: "DRAFT", kind: "sealed", sealedType: "Elite Trainer Box", title: "Prismatic Evolutions Elite Trainer Box", photos: ["https://img.test/etb.jpg"] });
    const ranged = await prizeCandidates(db, { minBits: 5000, maxBits: 50000 });
    expect(ranged.map((c) => c.id)).toEqual([slab.id, box.id, card.id]); // most valuable first, 900 left out
    expect(ranged.find((c) => c.id === cheap.id)).toBeUndefined();
    expect(ranged[0]).toMatchObject({ item: "slab", grader: "PSA", grade: "10", image: "/media/slab/x/still.webp", eligible: true });
    expect(ranged[1]).toMatchObject({ item: "sealed", sealedType: "Elite Trainer Box", image: "https://img.test/etb.jpg", eligible: true });
    expect((await prizeCandidates(db, { kind: "sealed" })).map((c) => c.id)).toEqual([box.id]);
    expect((await prizeCandidates(db, { q: "PSA" })).map((c) => c.id)).toEqual([slab.id]);
    expect((await prizeCandidates(db, { minBits: 50000, maxBits: 40000 })).map((c) => c.id)).toEqual([slab.id]); // swapped ends
    // 50,000 Cardbits is the new maximum; a slab prize freezes onto the drawing as a slab.
    await addPrizeCopies(db, "staff", { copyIds: [slab.id] });
    expect((await prizeDesk(db)).upNext[0]).toMatchObject({ item: "slab", image: "/media/slab/x/still.webp" });
    await addBitsPrize(db, "staff", { bits: 50000 });
    await expect(addBitsPrize(db, "staff", { bits: 50100 })).rejects.toBeInstanceOf(PrizeError);
    await ensureSitePrize(db);
    const { day } = drawWindow(new Date());
    expect(await roundPrize(db, day)).toMatchObject({ kind: "card", item: "slab", bits: 42000 });
    expect((await prizeDesk(db)).open).toMatchObject({ item: "slab" });
  });

  it("holds a prize card out of sale and only accepts unowned, priced, loose copies", async () => {
    const ok = await copy(6000), owned = await copy(6000, { status: "VAULTED", ownerId: a.id }), pricey = await copy(60000), pooled = await copy(5000, { packId: "booster" });
    await expect(addPrizeCopies(db, "staff", { copyIds: [owned.id] })).rejects.toBeInstanceOf(PrizeError);
    await expect(addPrizeCopies(db, "staff", { copyIds: [pricey.id] })).rejects.toBeInstanceOf(PrizeError);
    await expect(addPrizeCopies(db, "staff", { copyIds: [pooled.id] })).rejects.toBeInstanceOf(PrizeError);
    await addPrizeCopies(db, "staff", { copyIds: [ok.id] });
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: ok.id } })).status).toBe(PRIZE_STATUS);
    await expect(addPrizeCopies(db, "staff", { copyIds: [ok.id] })).rejects.toBeInstanceOf(PrizeError); // already a prize
    const [prize] = (await prizeDesk(db)).upNext;
    await removePrize(db, "staff", { id: prize.id });
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: ok.id } })).status).toBe("FOR_SALE");
    // A slab prize taken out goes back to Drafts: slabs and sealed are never Card Shop singles.
    const slab = await copy(6000, { status: "DRAFT", kind: "slab", grader: "PSA", grade: "10" });
    await addPrizeCopies(db, "staff", { copyIds: [slab.id] });
    const [slabPrize] = (await prizeDesk(db)).upNext;
    await removePrize(db, "staff", { id: slabPrize.id });
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: slab.id } })).status).toBe("DRAFT");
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
    expect((await prizeDesk(db)).open).toMatchObject({ people: 1 });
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
  it("serves the Card Broker Prizes tab: search, add, photo, reorder", async () => {
    const secret = "s".repeat(40);
    vi.stubEnv("CARDBIT_SITE", "on");
    vi.stubEnv("CARDBIT_SITE_INTAKE_SECRET", secret);
    const post = async (body: Record<string, unknown>) => {
      const r = (await giveawayRoute({
        request: new Request("http://x/internal/site-giveaway", {
          method: "POST",
          headers: { "x-cardbit-shop": "hhuuev-81.myshopify.com", authorization: "Bearer " + secret, "content-type": "application/json", "x-cardbit-actor": "staff@test" },
          body: JSON.stringify(body),
        }),
      } as never)) as Response;
      return { status: r.status, json: (await r.json()) as Record<string, any> };
    };
    const c = await copy(4200, { title: "Pikachu Illustrator Test" }), c2 = await copy(3000);
    const found = await post({ action: "giveaway-prize-candidates", q: "illustrator" });
    expect(found.json.candidates.map((x: { id: string }) => x.id)).toEqual([c.id]);
    let desk = await post({ action: "giveaway-prize-add", copyIds: [c.id, c2.id], theme: "Feature Day" });
    expect(desk.json.upNext.map((p: { title: string }) => p.title)).toEqual([c.title, c2.title]);
    const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4c50000000049454e44ae426082", "hex");
    desk = await post({ action: "giveaway-prize-photo", id: desk.json.upNext[0].id, data: png.toString("base64"), type: "image/png" });
    expect(desk.json.upNext[0].hasPhoto).toBe(true);
    desk = await post({ action: "giveaway-prize-update", order: [desk.json.upNext[1].id, desk.json.upNext[0].id] });
    expect(desk.json.upNext[0].title).toBe(c2.title);
    expect((await post({ action: "giveaway-prize-add", copyIds: [c.id] })).status).toBe(409);
    desk = await post({ action: "giveaway-prize-desk" });
    expect(desk.json.calendar[0]).toMatchObject({ source: "drawing", title: c2.title });
  });
  it("changes tonight's open prize: any prize before entries, equal or greater after, old prize back to Up Next (Dec 17 2026)", async () => {
    const first = await copy(8000), cheaper = await copy(5000), better = await copy(9000);
    await addPrizeCopies(db, "staff", { copyIds: [first.id] });
    const day = (await ensureSitePrize(db))!;
    await addPrizeCopies(db, "staff", { copyIds: [cheaper.id, better.id] });
    const up = (await prizeDesk(db)).upNext;
    const idOf = (cid: string) => up.find((p) => p.copyId === cid)!.id;
    expect((await prizeDesk(db)).open).toMatchObject({ title: first.title, entries: 0, people: 0 });

    // A reason is required for a swap.
    await expect(changeOpenPrize(db, "staff", { prizeId: idOf(cheaper.id) })).rejects.toBeInstanceOf(PrizeError);
    // No entries yet: a lower prize is allowed.
    await changeOpenPrize(db, "staff", { prizeId: idOf(cheaper.id), reason: "wrong card" });
    expect(await roundPrize(db, day)).toMatchObject({ kind: "card", title: cheaper.title, bits: 5000 });
    let desk = await prizeDesk(db);
    expect(desk.upNext[0].copyId).toBe(first.id); // old prize goes to the front of Up Next
    expect(desk.upNext.some((p) => p.copyId === cheaper.id)).toBe(false);

    // Someone enters: now only equal or greater.
    await logMailIn(db, "staff", postcard("a" + EMAIL), new Date());
    await expect(changeOpenPrize(db, "staff", { bits: 4000, reason: "x" })).rejects.toThrow(/same or more/);
    await changeOpenPrize(db, "staff", { prizeId: idOf(better.id), reason: "upgrade" });
    expect(await roundPrize(db, day)).toMatchObject({ title: better.title, bits: 9000 });
    await changeOpenPrize(db, "staff", { bits: 12000, reason: "Cardbits day" });
    expect(await roundPrize(db, day)).toMatchObject({ kind: "bits", bits: 12000 });
    // Name only, no reason needed.
    await changeOpenPrize(db, "staff", { title: "12,000 Cardbits Holiday Bonus" });
    expect((await roundPrize(db, day)).title).toBe("12,000 Cardbits Holiday Bonus");
    expect(await db.cardbitGiveawayAudit.count({ where: { shop, action: { in: ["prize-change", "prize-rename"] } } })).toBe(4);

    // All three cards are back in Up Next and still held as prizes.
    desk = await prizeDesk(db);
    expect(desk.upNext.map((p) => p.copyId).sort()).toEqual([first.id, cheaper.id, better.id].sort());
    expect(await db.siteCopy.count({ where: { id: { in: [first.id, cheaper.id, better.id] }, status: PRIZE_STATUS } })).toBe(3);

    // The winner gets the prize as changed.
    await closeToday();
    await expect(changeOpenPrize(db, "staff", { bits: 20000, reason: "late" })).rejects.toThrow(/closed/);
    await settleDueSiteRounds(db);
    expect(await balanceOf(db, a.id)).toBe(12000);
  });
});
