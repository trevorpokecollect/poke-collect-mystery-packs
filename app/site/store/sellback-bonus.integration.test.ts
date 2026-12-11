// Sell Back Bonus event (Trevor, Dec 6 2026): cheap held cards sell back for up to 100% while the event runs.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { balanceOf, postLedger } from "../core/ledger.server";
import { priceKey, receiveSiteIntake } from "../core/stock.server";
import { confirmAge } from "../../lib/cardbit-age.server";
import { clearEventCache, createEvent, EventError } from "../engage/events.server";
import { storeAction, storeState } from "./store.server";
import { ensureSellBackNotice, promoExtra, type SellBackPromo } from "./sellback-bonus";

const promo = (pct: number, capBits: number): SellBackPromo => ({ id: "e", title: "Sell Back Bonus", pct, capBits, endsAt: new Date(Date.now() + 3600e3).toISOString() });

describe("promoExtra", () => {
  it("lifts cards at or under the cap to the promo share, rounded half up, never above the price", () => {
    expect(promoExtra(225, 250, promo(100, 300))).toBe(25);
    expect(promoExtra(270, 300, promo(100, 300))).toBe(30); // exactly at the cap qualifies
    expect(promoExtra(271, 301, promo(100, 300))).toBe(0); // over the cap
    expect(promoExtra(113, 125, promo(95, 300))).toBe(6); // 118.75 -> 119
    expect(promoExtra(232, 250, promo(92, 300))).toBe(0); // Ultimate offer already higher: no stacking
    expect(promoExtra(225, 250, null)).toBe(0);
    expect(promoExtra(null, 250, promo(100, 300))).toBe(0); // no offer, no bonus
    expect(promoExtra(0, 250, promo(100, 300))).toBe(0);
    expect(promoExtra(225, null, promo(100, 300))).toBe(0);
    expect(promoExtra(288, 320, promo(100, 399), "sealed")).toBe(0); // sealed packs never (Dec 9 2026)
    expect(promoExtra(288, 320, promo(100, 399), "slab")).toBe(0);
    expect(promoExtra(288, 320, promo(100, 399), "card")).toBe(32);
  });

  // Dec 10 2026: 120% for 24h on cards the Booster, Wildcard and Bit pools need.
  it("goes above the price up to 120%, but never for cards that reached the vault during the offer", () => {
    expect(promoExtra(225, 250, promo(120, 1000))).toBe(75); // 300 - 225
    expect(promoExtra(113, 125, promo(120, 1000))).toBe(37); // 150 - 113
    expect(promoExtra(225, 250, promo(120, 1000), "card", { fresh: true })).toBe(0);
    expect(promoExtra(225, 250, promo(100, 1000), "card", { fresh: true })).toBe(25); // 100% and below: no held-before rule
  });
  it("with listed packs, only cards a listed pool would take", () => {
    const nm = { language: "English", era: "Modern", setName: "S", condition: "Near Mint", kind: "card" };
    const pack = (id: string, minValueBits: number | null, maxValueBits: number | null, conditions: string[] | null = null) =>
      ({ id, title: id, languages: null, eras: null, conditions, itemKinds: null, minValueBits, maxValueBits, typeCaps: null });
    const p = { ...promo(120, 1000), packs: [pack("bit", 100, 400, ["Near Mint"]), pack("amethyst", 300, 900, null)] };
    expect(promoExtra(225, 250, p, "card", { card: nm })).toBe(75); // fits Bit
    expect(promoExtra(450, 500, p, "card", { card: { ...nm, condition: "Heavily Played" } })).toBe(150); // Wildcard takes any condition
    expect(promoExtra(225, 250, p, "card", { card: { ...nm, condition: "Heavily Played" } })).toBe(0); // Bit is NM only, Wildcard starts at 300
    expect(promoExtra(855, 950, p, "card", { card: nm })).toBe(0); // above every listed pack
    expect(promoExtra(225, 250, p, "card")).toBe(0); // no card details: no bonus
    expect(promoExtra(225, 250, { ...p, packs: [] }, "card", { card: nm })).toBe(0);
  });
});

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const card = (eventKey: string, quantity: number, name: string) => ({
  eventKey, quantity, title: `${name} - 1/100`, game: "pokemon", setName: "SBB Set", number: "1/100",
  name, finish: "Holofoil", language: "English", condition: "Near Mint",
});
const wipe = async () => {
  await db.siteEvent.deleteMany({ where: { kind: "sellback_bonus" } });
  await db.siteNotice.deleteMany({ where: { kind: "offer" } });
  await db.siteRequest.deleteMany();
  await db.siteStaffAction.deleteMany();
  await db.siteOpeningFair.deleteMany();
  await db.siteFairSeed.deleteMany();
  await db.siteOpening.deleteMany();
  await db.sitePrice.deleteMany();
  await db.siteCopyEvent.deleteMany();
  await db.siteRestock.deleteMany();
  await db.siteCopy.deleteMany();
  await db.siteIntakeReceipt.deleteMany();
  await db.siteLockedBits.deleteMany();
  await db.siteLedger.deleteMany();
  await db.siteWallet.deleteMany();
  await db.siteTopup.deleteMany({ where: { billingZip: "99998" } });
  await db.cardbitAgeConfirmation.deleteMany({ where: { shop: "cardbit-site" } });
  await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@sbb.test" } } });
  clearEventCache();
};

describe.skipIf(!url)("Sell Back Bonus", () => {
  let n = 0;
  const newCustomer = async () => {
    const c = await db.siteCustomer.create({ data: { email: `c${++n}-${randomUUID().slice(0, 6)}@sbb.test` } });
    await confirmAge(db, "cardbit-site", c.id, "signup");
    return c;
  };
  const topUp = async (customerId: string, bits: number) => {
    const t = await db.siteTopup.create({ data: { customerId, baseBits: bits, bonusBits: 0, cents: bits, provider: "stripe", status: "CREDITED", billingState: "TX", billingZip: "99998" } });
    await postLedger(db, { customerId, delta: bits, kind: "TOPUP", idempotencyKey: `topup:${t.id}:base`, ref: t.id });
  };
  const stockPack = async (retail: number, copies = 4) => {
    await receiveSiteIntake(db, card("sbb:" + randomUUID(), copies, "Pidgey"));
    await db.siteCopy.updateMany({ where: { status: { in: ["DRAFT", "FOR_SALE"] } }, data: { status: "POOLED", packId: "cobalt" } });
    const c = await db.siteCopy.findFirstOrThrow();
    const key = priceKey(c.printingKey, c.condition);
    await db.sitePrice.upsert({ where: { printingKey: key }, create: { printingKey: key, retailBits: retail, buybackBits: Math.round(retail * 0.9) }, update: { retailBits: retail, buybackBits: Math.round(retail * 0.9) } });
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true, priceBits: 100, cardsPerPack: 1, limitedUntil: null, limitedEnds: false } });
  };
  const startBonus = (pct = 100, capBits = 300) =>
    createEvent(db, "staff:test", { kind: "sellback_bonus", multiplier: pct, capBits, startsAt: new Date(Date.now() - 60e3).toISOString(), endsAt: new Date(Date.now() + 3600e3).toISOString() });
  const openOne = async (c: { id: string; email: string }) => {
    const r = await storeAction(db, c as never, { action: "open", requestId: randomUUID(), id: "cobalt" });
    return (await db.siteCopy.findFirstOrThrow({ where: { openingId: r.openingId as string } })).id;
  };

  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await wipe();
    process.env.SITE_FIRST_PACK_GUARANTEE = "off";
    process.env.SITE_TOPUP_LOCK = "off";
  });
  afterAll(async () => {
    await wipe();
    delete process.env.SITE_FIRST_PACK_GUARANTEE;
    process.env.SITE_TOPUP_LOCK = "off";
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: false } });
    await db.$disconnect();
  });

  it("refuses a bad event setup", async () => {
    const base = { kind: "sellback_bonus", startsAt: new Date().toISOString(), endsAt: new Date(Date.now() + 3600e3).toISOString() };
    await expect(createEvent(db, "staff:test", { ...base, multiplier: 100 })).rejects.toBeInstanceOf(EventError); // no cap
    await expect(createEvent(db, "staff:test", { ...base, multiplier: 121, capBits: 300 })).rejects.toBeInstanceOf(EventError);
    await expect(createEvent(db, "staff:test", { ...base, multiplier: 90, capBits: 300 })).rejects.toBeInstanceOf(EventError);
    await expect(createEvent(db, "staff:test", { ...base, multiplier: 100, capBits: 300, packId: "cobalt,nope" })).rejects.toBeInstanceOf(EventError);
    const listed = await createEvent(db, "staff:test", { ...base, multiplier: 120, capBits: 1000, packId: "cobalt, prism" });
    expect(listed.packId).toBe("cobalt,prism");
    await db.siteEvent.delete({ where: { id: listed.id } });
    const ok = await createEvent(db, "staff:test", { ...base, multiplier: 100, capBits: 300 });
    expect(ok.title).toBe("Sell Back Bonus");
    expect(ok.capBits).toBe(300);
  });

  it("shows the higher offer, pays the extra as its own BONUS row, once, and stops when the event ends", async () => {
    await stockPack(250);
    const c = await newCustomer();
    await topUp(c.id, 1000);
    const copyId = await openOne(c);
    // Before the event: normal 90%.
    let state = await storeState(db, c);
    let held = state.binder.find((x) => x.physicalCopyId === copyId || x.id === copyId) as Record<string, unknown>;
    expect(held.buybackBits).toBe(225);
    expect(held.promoBonusBits).toBeUndefined();
    expect(state.account?.sellBackBonus).toBeNull();

    const ev = await startBonus();
    clearEventCache();
    state = await storeState(db, c);
    held = state.binder.find((x) => x.physicalCopyId === copyId || x.id === copyId) as Record<string, unknown>;
    expect(held.buybackBits).toBe(250);
    expect(held.promoBonusBits).toBe(25);
    expect(state.account?.sellBackBonus).toMatchObject({ pct: 100, capBits: 300 });

    // The old 90% amount is refused: the collector reviews the new offer first.
    await expect(storeAction(db, c, { action: "buyback", requestId: randomUUID(), id: copyId, amount: 225 })).rejects.toMatchObject({ code: "catalog_changed" });
    const before = await balanceOf(db, c.id);
    const req = randomUUID();
    await storeAction(db, c, { action: "buyback", requestId: req, id: copyId, amount: 250 });
    await storeAction(db, c, { action: "buyback", requestId: req, id: copyId, amount: 250 }); // replay
    expect(await balanceOf(db, c.id)).toBe(before + 250);
    const rows = await db.siteLedger.findMany({ where: { customerId: c.id, ref: copyId }, orderBy: { kind: "asc" } });
    expect(rows.map((r) => [r.kind, r.delta])).toEqual([["BONUS", 25], ["BUYBACK", 225]]);

    // Event over: a second card gets the normal offer again.
    const copy2 = await openOne(c);
    await db.siteEvent.update({ where: { id: ev.id }, data: { endsAt: new Date(Date.now() - 1000) } });
    clearEventCache();
    await expect(storeAction(db, c, { action: "buyback", requestId: randomUUID(), id: copy2, amount: 250 })).rejects.toMatchObject({ code: "catalog_changed" });
    await storeAction(db, c, { action: "buyback", requestId: randomUUID(), id: copy2, amount: 225 });
    expect(await db.siteLedger.count({ where: { customerId: c.id, ref: copy2, kind: "BONUS" } })).toBe(0);
  });

  it("leaves cards over the cap alone and covers Sell All", async () => {
    await stockPack(400);
    const c = await newCustomer();
    await topUp(c.id, 1000);
    const a = await openOne(c);
    const b = await openOne(c);
    await startBonus();
    clearEventCache();
    await storeAction(db, c, { action: "buyback-many", requestId: randomUUID(), copyIds: [a, b], amount: 720 });
    expect(await db.siteLedger.count({ where: { customerId: c.id, kind: "BONUS" } })).toBe(0);
  });

  it("before the first top-up, the locked half comes from the whole offer and the bonus is paid now", async () => {
    process.env.SITE_TOPUP_LOCK = "on";
    await stockPack(250);
    const c = await newCustomer();
    // A free credit (not a top-up) to open with, so the account stays locked.
    await postLedger(db, { customerId: c.id, delta: 500, kind: "ADJUST", idempotencyKey: `adj:${c.id}`, ref: "test" });
    const copyId = await openOne(c);
    await startBonus();
    clearEventCache();
    const r = await storeAction(db, c, { action: "buyback", requestId: randomUUID(), id: copyId, amount: 250 });
    expect(r).toMatchObject({ credited: 125, locked: 125 });
    const rows = await db.siteLedger.findMany({ where: { customerId: c.id, ref: copyId }, orderBy: { kind: "asc" } });
    expect(rows.map((x) => [x.kind, x.delta])).toEqual([["BONUS", 25], ["BUYBACK", 100]]);
    expect((await db.siteLockedBits.aggregate({ where: { customerId: c.id }, _sum: { bits: true } }))._sum.bits).toBe(125);
  });

  it("at 120%, pays above the price only for cards held before it started, and only ones a listed pack takes", async () => {
    await stockPack(250);
    const c = await newCustomer();
    await topUp(c.id, 1000);
    const held = await openOne(c);
    // The card reached the vault before the offer (back-date the move so it sits before startsAt).
    await db.siteCopyEvent.updateMany({ where: { copyId: held }, data: { createdAt: new Date(Date.now() - 3600e3) } });
    const saved = await db.sitePack.findMany({ where: { id: { in: ["prism", "ember"] } }, select: { id: true, minValueBits: true, maxValueBits: true } });
    await db.sitePack.update({ where: { id: "prism" }, data: { minValueBits: 200, maxValueBits: 400 } });
    await db.sitePack.update({ where: { id: "ember" }, data: { minValueBits: 2000, maxValueBits: null } });
    const ev = await createEvent(db, "staff:test", { kind: "sellback_bonus", multiplier: 120, capBits: 1000, packId: "prism", startsAt: new Date(Date.now() - 60e3).toISOString(), endsAt: new Date(Date.now() + 3600e3).toISOString() });
    clearEventCache();
    const pulled = await openOne(c); // pulled during the offer
    const state = await storeState(db, c);
    const view = (id: string) => state.binder.find((x) => x.physicalCopyId === id || x.id === id) as Record<string, unknown>;
    expect(view(held).buybackBits).toBe(300);
    expect(view(held).promoBonusBits).toBe(75);
    expect(view(pulled).buybackBits).toBe(225);
    expect(state.account?.sellBackBonus).toMatchObject({ pct: 120, packs: [expect.any(String)] });
    await expect(storeAction(db, c, { action: "buyback", requestId: randomUUID(), id: pulled, amount: 300 })).rejects.toMatchObject({ code: "catalog_changed" });
    await storeAction(db, c, { action: "buyback-many", requestId: randomUUID(), copyIds: [held, pulled], amount: 525 });
    const rows = await db.siteLedger.findMany({ where: { customerId: c.id, ref: held }, orderBy: { kind: "asc" } });
    expect(rows.map((r) => [r.kind, r.delta])).toEqual([["BONUS", 75], ["BUYBACK", 225]]);
    expect(await db.siteLedger.count({ where: { customerId: c.id, ref: pulled, kind: "BONUS" } })).toBe(0);

    // Same card, but the only listed pack doesn't take it: no bonus.
    await db.siteEvent.update({ where: { id: ev.id }, data: { packId: "ember" } });
    clearEventCache();
    const c2 = await newCustomer();
    await topUp(c2.id, 1000);
    const other = await openOne(c2);
    await db.siteCopyEvent.updateMany({ where: { copyId: other }, data: { createdAt: new Date(Date.now() - 3600e3) } });
    const s2 = await storeState(db, c2);
    expect((s2.binder.find((x) => x.physicalCopyId === other || x.id === other) as Record<string, unknown>).buybackBits).toBe(225);
    for (const p of saved) await db.sitePack.update({ where: { id: p.id }, data: { minValueBits: p.minValueBits, maxValueBits: p.maxValueBits } });
  });

  it("adds one bell notice per offer for holders of a covered card, linking to My Vault", async () => {
    await stockPack(250);
    const holder = await newCustomer();
    const other = await newCustomer();
    await topUp(holder.id, 1000);
    await openOne(holder);
    expect(await ensureSellBackNotice(db, holder.id)).toBeNull(); // no offer live
    await startBonus(100, 1000);
    clearEventCache();
    const n = await ensureSellBackNotice(db, holder.id);
    expect(n).toMatchObject({ kind: "offer", title: "You Have a Special Offer", href: "/vault?bonus=1" });
    expect(n?.body).toContain("1 card in your vault sell back for 100% of its price (+25 Cardbits)");
    expect(await ensureSellBackNotice(db, holder.id)).toBeNull(); // once per offer
    expect(await ensureSellBackNotice(db, other.id)).toBeNull(); // holds nothing
    expect(await db.siteNotice.count({ where: { kind: "offer" } })).toBe(1);
  });
});
