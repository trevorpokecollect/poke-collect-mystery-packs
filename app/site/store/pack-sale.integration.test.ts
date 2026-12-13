// Pack Sale (Trevor, Dec 13 2026): Booster Mystery Box 5% off + 2× XP for 12 hours. The server charges the sale price,
// it ends on its own, a pack-only Double XP counts only for that pack, and pulls from a sale-price pack sell back at
// the normal offer (no Ultimate +3%, no Sell Back Bonus).
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { balanceOf, postLedger } from "../core/ledger.server";
import { priceKey, receiveSiteIntake } from "../core/stock.server";
import { confirmAge } from "../../lib/cardbit-age.server";
import { clearEventCache, createEvent, EventError, salePrice } from "../engage/events.server";
import { storeAction, storeState } from "./store.server";

describe("salePrice", () => {
  it("rounds half up once", () => {
    expect(salePrice(3750, 5)).toBe(3563);
    expect(salePrice(3750, 4)).toBe(3600);
    expect(salePrice(100, 5)).toBe(95);
    expect(salePrice(1000, 50)).toBe(500);
  });
});

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const card = (eventKey: string, quantity: number, name: string) => ({
  eventKey, quantity, title: `${name} - 1/100`, game: "pokemon", setName: "Sale Set", number: "1/100",
  name, finish: "Holofoil", language: "English", condition: "Near Mint",
});
const wipe = async () => {
  await db.siteEvent.deleteMany({ where: { kind: { in: ["sellback_bonus", "pack_sale", "double_xp"] }, createdBy: "staff:test" } });
  await db.siteSubscription.deleteMany({ where: { providerRef: { startsWith: "sale-test:" } } });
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
  await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@sale.test" } } });
  clearEventCache();
};

describe.skipIf(!url)("Pack Sale", () => {
  let n = 0;
  const newCustomer = async () => {
    const c = await db.siteCustomer.create({ data: { email: `c${++n}-${randomUUID().slice(0, 6)}@sale.test` } });
    await confirmAge(db, "cardbit-site", c.id, "signup");
    return c;
  };
  const topUp = async (customerId: string, bits: number) => {
    const t = await db.siteTopup.create({ data: { customerId, baseBits: bits, bonusBits: 0, cents: bits, provider: "stripe", status: "CREDITED", billingState: "TX", billingZip: "99998" } });
    await postLedger(db, { customerId, delta: bits, kind: "TOPUP", idempotencyKey: `topup:${t.id}:base`, ref: t.id });
  };
  const ultimate = (customerId: string) =>
    db.siteSubscription.create({ data: { customerId, tier: "ultimate", provider: "comp", providerRef: "sale-test:" + randomUUID(), status: "ACTIVE", currentPeriodEnd: new Date(Date.now() + 86400e3) } });
  const stockPack = async (retail: number, copies = 6) => {
    await receiveSiteIntake(db, card("sale:" + randomUUID(), copies, "Pidgey"));
    await db.siteCopy.updateMany({ where: { status: { in: ["DRAFT", "FOR_SALE"] } }, data: { status: "POOLED", packId: "cobalt" } });
    const c = await db.siteCopy.findFirstOrThrow();
    const key = priceKey(c.printingKey, c.condition);
    await db.sitePrice.upsert({ where: { printingKey: key }, create: { printingKey: key, retailBits: retail, buybackBits: Math.round(retail * 0.9) }, update: { retailBits: retail, buybackBits: Math.round(retail * 0.9) } });
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true, priceBits: 1000, cardsPerPack: 1, limitedUntil: null, limitedEnds: false } });
  };
  const live = (kind: string, multiplier: number, packId: string | undefined, extra: Record<string, unknown> = {}) =>
    createEvent(db, "staff:test", { kind, multiplier, packId, startsAt: new Date(Date.now() - 60e3).toISOString(), endsAt: new Date(Date.now() + 3600e3).toISOString(), ...extra });
  const open = async (c: { id: string; email: string }, amount?: number) => {
    const r = await storeAction(db, c as never, { action: "open", requestId: randomUUID(), id: "cobalt", ...(amount !== undefined ? { amount } : {}) });
    const copy = await db.siteCopy.findFirstOrThrow({ where: { openingId: r.openingId as string } });
    return { openingId: r.openingId as string, copyId: copy.id, xp: (r.rewards as { xp: number }).xp };
  };
  const heldOffer = async (c: { id: string; email: string }, copyId: string) => {
    const state = await storeState(db, c as never);
    return state.binder.find((x) => x.physicalCopyId === copyId || x.id === copyId) as Record<string, unknown>;
  };

  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await wipe();
    process.env.SITE_FIRST_PACK_GUARANTEE = "off";
    process.env.SITE_TOPUP_LOCK = "off";
    process.env.CARDBIT_LEVELS = "on";
    process.env.CARDBIT_SITE = "on";
  });
  afterAll(async () => {
    await wipe();
    delete process.env.SITE_FIRST_PACK_GUARANTEE;
    delete process.env.CARDBIT_LEVELS;
    delete process.env.CARDBIT_SITE;
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: false } });
    await db.$disconnect();
  });

  it("needs one pack and a percent from 1 to 50", async () => {
    const base = { kind: "pack_sale", startsAt: new Date().toISOString(), endsAt: new Date(Date.now() + 3600e3).toISOString() };
    await expect(createEvent(db, "staff:test", { ...base, multiplier: 5 })).rejects.toBeInstanceOf(EventError);
    await expect(createEvent(db, "staff:test", { ...base, multiplier: 51, packId: "cobalt" })).rejects.toBeInstanceOf(EventError);
    await expect(createEvent(db, "staff:test", { ...base, multiplier: 5, packId: "cobalt,prism" })).rejects.toBeInstanceOf(EventError);
    const ok = await createEvent(db, "staff:test", { ...base, multiplier: 5, packId: "cobalt", title: "Mystery Pack Sale" });
    expect(ok.packId).toBe("cobalt");
  });

  it("charges and shows the sale price while it runs, then the normal price, and refuses a stale price", async () => {
    await stockPack(300);
    const c = await newCustomer();
    await topUp(c.id, 5000);
    const sale = await live("pack_sale", 5, "cobalt", { title: "Mystery Pack Sale" });
    clearEventCache();
    const view = (await storeState(db, c)).packs.find((p) => p.id === "cobalt") as Record<string, unknown>;
    expect(view).toMatchObject({ priceBits: 950, listPriceBits: 1000, salePct: 5 });
    expect(view.saleEndsAt).toBe(sale.endsAt.toISOString());
    // The old price is refused (the collector sees the new one first).
    await expect(storeAction(db, c, { action: "open", requestId: randomUUID(), id: "cobalt", amount: 1000 })).rejects.toMatchObject({ code: "catalog_changed" });
    let before = await balanceOf(db, c.id);
    const one = await open(c, 950);
    expect(await balanceOf(db, c.id)).toBe(before - 950);
    expect((await db.siteOpening.findUniqueOrThrow({ where: { id: one.openingId } })).priceBits).toBe(950);
    // Multi-buy uses the sale price too.
    before = await balanceOf(db, c.id);
    await storeAction(db, c, { action: "open-many", requestId: randomUUID(), id: "cobalt", quantity: 2, amount: 1900 });
    expect(await balanceOf(db, c.id)).toBe(before - 1900);
    // Ended: back to normal by itself, and the sale price is refused.
    await db.siteEvent.update({ where: { id: sale.id }, data: { endsAt: new Date(Date.now() - 1000) } });
    clearEventCache();
    const after = (await storeState(db, c)).packs.find((p) => p.id === "cobalt") as Record<string, unknown>;
    expect(after).toMatchObject({ priceBits: 1000, salePct: 0, saleEndsAt: null });
    await expect(storeAction(db, c, { action: "open", requestId: randomUUID(), id: "cobalt", amount: 950 })).rejects.toMatchObject({ code: "catalog_changed" });
    before = await balanceOf(db, c.id);
    await open(c);
    expect(await balanceOf(db, c.id)).toBe(before - 1000);
  });

  it("a pack-only Double XP doubles that pack only and shows on the sale", async () => {
    await stockPack(300);
    const c = await newCustomer();
    await topUp(c.id, 5000);
    const normal = await open(c);
    await live("double_xp", 2, "prism");
    clearEventCache();
    expect((await open(c)).xp).toBe(normal.xp); // another pack's Double XP doesn't count here
    await live("double_xp", 2, "cobalt");
    await live("pack_sale", 5, "cobalt");
    clearEventCache();
    const view = (await storeState(db, c)).packs.find((p) => p.id === "cobalt") as Record<string, unknown>;
    expect(view.saleXp).toBe(2);
    const doubled = await open(c, 950);
    expect(normal.xp).toBe(10); // 1 XP per 100 Cardbits paid
    expect(doubled.xp).toBe(20); // 950 paid -> 10 XP (rounded), doubled
  });

  it("sale pulls sell back at the normal offer: no Ultimate +3% and no Sell Back Bonus", async () => {
    await stockPack(250);
    const c = await newCustomer();
    await topUp(c.id, 5000);
    await ultimate(c.id);
    const before = await open(c); // bought before the sale: keeps Ultimate +3%
    await new Promise((r) => setTimeout(r, 20));
    await live("pack_sale", 5, "cobalt", { startsAt: new Date().toISOString() });
    clearEventCache();
    const onSale = await open(c, 950);
    await live("sellback_bonus", 100, undefined, { capBits: 300 });
    clearEventCache();
    const normalHeld = await heldOffer(c, before.copyId);
    const saleHeld = await heldOffer(c, onSale.copyId);
    expect(normalHeld.buybackBits).toBe(250); // Ultimate 225 -> 231, then Sell Back Bonus lifts it to 100%
    expect(saleHeld.buybackBits).toBe(225); // plain 90%
    expect(saleHeld.passBonusBits).toBeUndefined();
    expect(saleHeld.promoBonusBits).toBeUndefined();
    await expect(storeAction(db, c, { action: "buyback", requestId: randomUUID(), id: onSale.copyId, amount: 250 })).rejects.toMatchObject({ code: "catalog_changed" });
    const bal = await balanceOf(db, c.id);
    await storeAction(db, c, { action: "buyback", requestId: randomUUID(), id: onSale.copyId, amount: 225 });
    expect(await balanceOf(db, c.id)).toBe(bal + 225);
    expect(await db.siteLedger.count({ where: { customerId: c.id, ref: onSale.copyId, kind: "BONUS" } })).toBe(0);
    // The sale has ended, but the rule follows the pull.
    await db.siteEvent.updateMany({ where: { kind: "pack_sale" }, data: { endsAt: new Date(Date.now() - 1000) } });
    clearEventCache();
    const later = await open(c);
    const third = await heldOffer(c, later.copyId);
    expect(third.buybackBits).toBe(250);
  });
});
