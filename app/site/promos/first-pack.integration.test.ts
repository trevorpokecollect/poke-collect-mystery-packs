// First Pack Guarantee + free Welcome Pack (Dec 5 2026).
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { balanceOf, postLedger } from "../core/ledger.server";
import { priceKey, receiveSiteIntake } from "../core/stock.server";
import { confirmAge } from "../../lib/cardbit-age.server";
import { storeAction, storeState } from "../store/store.server";
import { firstPackStatus, guaranteeAmount } from "./first-pack.server";
import { reversePack } from "../core/admin-desk.server";
import { welcomeWeights } from "./welcome-pack.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const card = (eventKey: string, quantity: number, name: string) => ({
  eventKey, quantity, title: `${name} - 1/100`, game: "pokemon", setName: "Test Set", number: "1/100",
  name, finish: "Holofoil", language: "English", condition: "Near Mint",
});
const wipe = async () => {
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
  await db.siteLedger.deleteMany();
  await db.siteWallet.deleteMany();
  await db.siteTopup.deleteMany({ where: { billingZip: "99999" } });
  await db.siteSession.deleteMany({ where: { ip: { startsWith: "203.0.113." } } });
  await db.cardbitAgeConfirmation.deleteMany({ where: { shop: "cardbit-site" } });
  await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@fpg.test" } } });
};

describe("guaranteeAmount", () => {
  it("pays the gap, capped, never below zero", () => {
    expect(guaranteeAmount(1000, 400)).toBe(600);
    expect(guaranteeAmount(1000, 1200)).toBe(0);
    expect(guaranteeAmount(3500, 500)).toBe(1200);
    expect(guaranteeAmount(3500, 500, 2000)).toBe(2000);
    expect(guaranteeAmount(0, 0)).toBe(0);
  });
});

describe.skipIf(!url)("first pack guarantee + welcome pack", () => {
  let n = 0;
  const newCustomer = async () => {
    const c = await db.siteCustomer.create({ data: { email: `c${++n}-${randomUUID().slice(0, 6)}@fpg.test` } });
    await confirmAge(db, "cardbit-site", c.id, "signup");
    return c;
  };
  // A credited Cardbits purchase, the way the payment webhook records it.
  const topUp = async (customerId: string, bits: number, extra: { cardFingerprint?: string } = {}) => {
    const t = await db.siteTopup.create({ data: { customerId, baseBits: bits, bonusBits: 0, cents: bits, provider: "stripe", status: "CREDITED", billingState: "TX", billingZip: "99999", ...extra } });
    await postLedger(db, { customerId, delta: bits, kind: "TOPUP", idempotencyKey: `topup:${t.id}:base`, ref: t.id });
    return t;
  };
  const stockPack = async (price: number, copies = 6, retail = 300) => {
    await receiveSiteIntake(db, card("fpg:" + randomUUID(), copies, "Snorlax"));
    await db.siteCopy.updateMany({ where: { status: { in: ["DRAFT", "FOR_SALE"] } }, data: { status: "POOLED", packId: "cobalt" } });
    const c = await db.siteCopy.findFirstOrThrow();
    await db.sitePrice.upsert({ where: { printingKey: priceKey(c.printingKey, c.condition) }, create: { printingKey: priceKey(c.printingKey, c.condition), retailBits: retail, buybackBits: Math.round(retail * 0.85) }, update: { retailBits: retail, buybackBits: Math.round(retail * 0.85) } });
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true, priceBits: price, cardsPerPack: 1, limitedUntil: null, limitedEnds: false } });
  };

  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await wipe();
    delete process.env.SITE_FIRST_PACK_GUARANTEE;
    delete process.env.SITE_WELCOME_PACK;
  });
  afterAll(async () => {
    await wipe();
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: false } });
    await db.$disconnect();
  });

  it("pays the gap once on the first pack after the first purchase, shows it on results, and never again", async () => {
    await stockPack(1000); // each card's Sell Back offer = 255
    const c = await newCustomer();
    expect(await firstPackStatus(db, c.id)).toBe("on_buy");
    await topUp(c.id, 2000);
    expect(await firstPackStatus(db, c.id)).toBe("ready");
    const req = randomUUID();
    const r = await storeAction(db, c, { action: "open", requestId: req, id: "cobalt" });
    expect((r.rewards as { guarantee?: number }).guarantee).toBe(745);
    expect(await balanceOf(db, c.id)).toBe(2000 - 1000 + 745);
    // Replay of the same request: same saved result, no second bonus.
    await storeAction(db, c, { action: "open", requestId: req, id: "cobalt" });
    expect(await balanceOf(db, c.id)).toBe(1745);
    const state = await storeState(db, c);
    expect(state.account?.firstPack).toBeNull();
    expect(state.openings[0].rewards).toMatchObject({ guarantee: 745 });
    // Second pack: no guarantee.
    const r2 = await storeAction(db, c, { action: "open", requestId: randomUUID(), id: "cobalt" });
    expect((r2.rewards as { guarantee?: number }).guarantee).toBeUndefined();
    expect(await balanceOf(db, c.id)).toBe(745);
    // Staff reversal of the protected pack takes the bonus back.
    await reversePack(db, "staff:test", { openingId: r.openingId, reason: "test", requestId: randomUUID() });
    expect(await db.siteLedger.count({ where: { customerId: c.id, kind: "ADJUST", note: { startsWith: "First Pack Guarantee reversed" } } })).toBe(1);
  });

  it("no guarantee for packs opened with free Cardbits before any purchase, and the first pack after paying is covered", async () => {
    await stockPack(500);
    const c = await newCustomer();
    await postLedger(db, { customerId: c.id, delta: 500, kind: "BONUS", idempotencyKey: `welcome:${c.id}` });
    const free = await storeAction(db, c, { action: "open", requestId: randomUUID(), id: "cobalt" });
    expect((free.rewards as { guarantee?: number }).guarantee).toBeUndefined();
    await topUp(c.id, 1000);
    const paid = await storeAction(db, c, { action: "open", requestId: randomUUID(), id: "cobalt" });
    expect((paid.rewards as { guarantee?: number }).guarantee).toBe(245);
  });

  it("covers only the first pack of a multi-pack order, skips a pull that covered its price, and respects the switch", async () => {
    await stockPack(200); // Sell Back 255 > price: nothing due
    const a = await newCustomer();
    await topUp(a.id, 2000);
    const many = await storeAction(db, a, { action: "open-many", requestId: randomUUID(), id: "cobalt", quantity: 3, amount: 600 });
    expect((many.openings as { rewards: { guarantee?: number } }[]).every((o) => !o.rewards.guarantee)).toBe(true);
    expect(await firstPackStatus(db, a.id)).toBe("used");

    process.env.SITE_FIRST_PACK_GUARANTEE = "off";
    const b = await newCustomer();
    await topUp(b.id, 2000);
    expect(await firstPackStatus(db, b.id)).toBe("used");
  });

  it("one per person: a second account paying with the same card gets no guarantee; none after a refund", async () => {
    await stockPack(1000);
    const a = await newCustomer();
    await topUp(a.id, 2000, { cardFingerprint: "fp_same" });
    await storeAction(db, a, { action: "open", requestId: randomUUID(), id: "cobalt" });
    const b = await newCustomer();
    await topUp(b.id, 2000, { cardFingerprint: "fp_same" });
    expect(await firstPackStatus(db, b.id)).toBe("used");
    const c = await newCustomer();
    const t = await topUp(c.id, 2000);
    await db.siteTopup.update({ where: { id: t.id }, data: { status: "REFUNDED" } });
    expect(await firstPackStatus(db, c.id)).toBe("used");
  });

  it("Welcome Pack: one free random pack, sell back allowed, one per connection, doesn't use up the guarantee", async () => {
    await stockPack(500);
    process.env.SITE_WELCOME_PACK = "on";
    const a = await newCustomer();
    await db.siteSession.create({ data: { customerId: a.id, id: "fpg-a-" + randomUUID(), expiresAt: new Date(Date.now() + 864e5), ip: "203.0.113.7" } });
    let state = await storeState(db, a);
    expect(state.account?.welcomePack).toEqual({ ready: true });
    const r = await storeAction(db, a, { action: "welcome-open", requestId: randomUUID() });
    expect(r.packId).toBe("cobalt");
    expect(await balanceOf(db, a.id)).toBe(0);
    state = await storeState(db, a);
    expect(state.account?.welcomePack).toBeNull();
    const open = state.openings.find((o) => o.id === r.openingId)!;
    expect(open.welcome).toBe(true);
    expect(open.rewards).toMatchObject({ welcome: true });
    const copyId = open.cards[0].id as string;
    await storeAction(db, a, { action: "buyback", requestId: randomUUID(), id: copyId, amount: 255 });
    expect(await balanceOf(db, a.id)).toBe(255);
    await expect(storeAction(db, a, { action: "welcome-open", requestId: randomUUID() })).rejects.toMatchObject({ code: "welcome_used" });
    // Same connection, second account: refused.
    const b = await newCustomer();
    await db.siteSession.create({ data: { customerId: b.id, id: "fpg-b-" + randomUUID(), expiresAt: new Date(Date.now() + 864e5), ip: "203.0.113.7" } });
    await expect(storeAction(db, b, { action: "welcome-open", requestId: randomUUID() })).rejects.toMatchObject({ code: "welcome_used" });
    // The welcome pack doesn't count as the protected pack.
    await topUp(a.id, 1000);
    expect(await firstPackStatus(db, a.id)).toBe("ready");
    // Off without the switch.
    delete process.env.SITE_WELCOME_PACK;
    const c = await newCustomer();
    await expect(storeAction(db, c, { action: "welcome-open", requestId: randomUUID() })).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("welcomeWeights", () => {
  it("hits the target average with the most even mix, and clamps outside the range", () => {
    const values = [525, 1050, 1050, 1260, 3675, 1575];
    const w = welcomeWeights(values, 1000);
    expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    expect(w.reduce((s, x, i) => s + x * values[i], 0)).toBeCloseTo(1000, 0);
    expect(w[0]).toBeGreaterThan(w[4]);
    expect(w[4]).toBeGreaterThan(0);
    expect(welcomeWeights([500, 900], 300)).toEqual([1, 0]);
    expect(welcomeWeights([500, 900], 2000)).toEqual([0, 1]);
  });
});

describe("withWelcomeCopy", () => {
  it("shows the Welcome Pack terms only while the switch is on", async () => {
    const { withWelcomeCopy } = await import("./welcome-pack.server");
    const { readFileSync } = await import("node:fs");
    for (const f of ["how-it-works.html", "policies.html"]) {
      const html = readFileSync("app/site/partials/" + f, "utf8");
      expect(withWelcomeCopy(html, false)).not.toMatch(/welcome-pack|Welcome Pack/);
      expect(withWelcomeCopy(html, true)).toMatch(/id="welcome-pack"/);
      expect(withWelcomeCopy(html, true)).not.toMatch(/<!--welcome/);
    }
  });
});

