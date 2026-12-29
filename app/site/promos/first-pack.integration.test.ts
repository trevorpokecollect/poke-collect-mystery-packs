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
import { sameBrowserClaimed, welcomeBlock, welcomeWeights } from "./welcome-pack.server";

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
    await db.sitePrice.upsert({ where: { printingKey: priceKey(c.printingKey, c.condition) }, create: { printingKey: priceKey(c.printingKey, c.condition), retailBits: retail, buybackBits: Math.round(retail * 0.9) }, update: { retailBits: retail, buybackBits: Math.round(retail * 0.9) } });
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true, priceBits: price, cardsPerPack: 1, limitedUntil: null, limitedEnds: false } });
  };

  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await wipe();
    delete process.env.SITE_FIRST_PACK_GUARANTEE;
    delete process.env.SITE_WELCOME_PACK;
    process.env.SITE_WELCOME_SIGNUP = "off"; // the email + text sign-up lock has its own tests (welcome-signup.test.ts)
    delete process.env.SITE_TEST_EMAILS;
  });
  afterAll(async () => {
    await wipe();
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: false } });
    await db.$disconnect();
  });

  it("pays the gap once on the first pack after the first purchase, shows it on results, and never again", async () => {
    await stockPack(1000); // each card's Sell Back offer = 270
    const c = await newCustomer();
    expect(await firstPackStatus(db, c.id)).toBe("on_buy");
    await topUp(c.id, 2000);
    expect(await firstPackStatus(db, c.id)).toBe("ready");
    const req = randomUUID();
    const r = await storeAction(db, c, { action: "open", requestId: req, id: "cobalt" });
    expect((r.rewards as { guarantee?: number }).guarantee).toBe(730);
    expect(await balanceOf(db, c.id)).toBe(2000 - 1000 + 730);
    // Replay of the same request: same saved result, no second bonus.
    await storeAction(db, c, { action: "open", requestId: req, id: "cobalt" });
    expect(await balanceOf(db, c.id)).toBe(1730);
    const state = await storeState(db, c);
    expect(state.account?.firstPack).toBeNull();
    expect(state.openings[0].rewards).toMatchObject({ guarantee: 730 });
    // Second pack: no guarantee.
    const r2 = await storeAction(db, c, { action: "open", requestId: randomUUID(), id: "cobalt" });
    expect((r2.rewards as { guarantee?: number }).guarantee).toBeUndefined();
    expect(await balanceOf(db, c.id)).toBe(730);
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
    expect((paid.rewards as { guarantee?: number }).guarantee).toBe(230);
  });

  it("covers only the first pack of a multi-pack order, skips a pull that covered its price, and respects the switch", async () => {
    await stockPack(200); // Sell Back 270 > price: nothing due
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

  it("Welcome Pack: one free random pack, sell back allowed, one per browser, doesn't use up the guarantee", async () => {
    await stockPack(500);
    process.env.SITE_WELCOME_PACK = "on";
    const a = await newCustomer();
    await db.siteSession.create({ data: { customerId: a.id, id: "fpg-a-" + randomUUID(), expiresAt: new Date(Date.now() + 864e5), ip: "203.0.113.7", userAgent: "UA-1" } });
    let state = await storeState(db, a);
    expect(state.account?.welcomePack).toMatchObject({ ready: true, needs: { email: false, sms: false } });
    const r = await storeAction(db, a, { action: "welcome-open", requestId: randomUUID(), browser: "browserAAAA1" });
    expect(r.packId).toBe("cobalt");
    expect(await balanceOf(db, a.id)).toBe(0);
    state = await storeState(db, a);
    expect(state.account?.welcomePack).toBeNull();
    const open = state.openings.find((o) => o.id === r.openingId)!;
    expect(open.welcome).toBe(true);
    expect(open.rewards).toMatchObject({ welcome: true });
    const copyId = open.cards[0].id as string;
    await storeAction(db, a, { action: "buyback", requestId: randomUUID(), id: copyId, amount: 270 });
    expect(await balanceOf(db, a.id)).toBe(270);
    await expect(storeAction(db, a, { action: "welcome-open", requestId: randomUUID() })).rejects.toMatchObject({ code: "welcome_used" });
    // Same internet connection, another browser: allowed now (Trevor, Dec 6 2026: only block the same browser).
    const b = await newCustomer();
    await db.siteSession.create({ data: { customerId: b.id, id: "fpg-b-" + randomUUID(), expiresAt: new Date(Date.now() + 864e5), ip: "203.0.113.7", userAgent: "UA-1" } });
    expect(await sameBrowserClaimed(db, b.id, "browserBBBB2")).toBe(false);
    // Same browser, second account: refused.
    await expect(storeAction(db, b, { action: "welcome-open", requestId: randomUUID(), browser: "browserAAAA1" })).rejects.toMatchObject({ code: "welcome_used" });
    expect(await sameBrowserClaimed(db, b.id, "browserAAAA1")).toBe(true);
    // Openings from before browser ids: same IP + exact same browser string within a day counts as the same browser.
    const old = await newCustomer();
    await db.siteSession.create({ data: { customerId: old.id, id: "fpg-o-" + randomUUID(), expiresAt: new Date(Date.now() + 864e5), ip: "203.0.113.9", userAgent: "UA-2" } });
    await db.siteOpening.create({ data: { customerId: old.id, packId: "cobalt", priceBits: 0, demo: false } });
    const g = await newCustomer();
    await db.siteSession.create({ data: { customerId: g.id, id: "fpg-g-" + randomUUID(), expiresAt: new Date(Date.now() + 864e5), ip: "203.0.113.9", userAgent: "UA-2" } });
    expect(await sameBrowserClaimed(db, g.id, null)).toBe(true);
    const h = await newCustomer();
    await db.siteSession.create({ data: { customerId: h.id, id: "fpg-h-" + randomUUID(), expiresAt: new Date(Date.now() + 864e5), ip: "203.0.113.9", userAgent: "UA-3" } });
    expect(await sameBrowserClaimed(db, h.id, null)).toBe(false);
    // Test accounts (SITE_TEST_EMAILS / staff / company emails) skip the rule and never use a browser up.
    const tester = await newCustomer();
    process.env.SITE_TEST_EMAILS = tester.email!;
    expect(await welcomeBlock(db, tester.id, process.env, "browserAAAA1")).toBeNull();
    const rt = await storeAction(db, tester, { action: "welcome-open", requestId: randomUUID(), browser: "browserTTTT1" });
    expect(rt.openingId).toBeTruthy();
    const f = await newCustomer();
    expect(await sameBrowserClaimed(db, f.id, "browserTTTT1")).toBe(false);
    delete process.env.SITE_TEST_EMAILS;
    // The welcome pack doesn't count as the protected pack.
    await topUp(a.id, 1000);
    expect(await firstPackStatus(db, a.id)).toBe("ready");
    // Off without the switch.
    delete process.env.SITE_WELCOME_PACK;
    const c = await newCustomer();
    await expect(storeAction(db, c, { action: "welcome-open", requestId: randomUUID() })).rejects.toMatchObject({ code: "not_found" });
  });
});

describe.skipIf(!url)("welcome pack expiry", () => {
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => { process.env.SITE_WELCOME_SIGNUP = "off"; await db.siteEmail.deleteMany({ where: { to: { endsWith: "@fpg.test" } } }); await wipe(); });
  afterAll(async () => { process.env.SITE_WELCOME_PACK = undefined; delete process.env.SITE_WELCOME_SIGNUP; });

  async function setup(tag: string, name: string, offer: number) {
    await receiveSiteIntake(db, card(tag + ":" + randomUUID(), 4, name));
    await db.siteCopy.updateMany({ where: { status: { in: ["DRAFT", "FOR_SALE"] } }, data: { status: "POOLED", packId: "cobalt" } });
    const c0 = (await db.siteCopy.findFirst({ where: { name } }))!;
    await db.sitePrice.upsert({ where: { printingKey: priceKey(c0.printingKey, c0.condition) }, create: { printingKey: priceKey(c0.printingKey, c0.condition), retailBits: 300, buybackBits: offer }, update: { retailBits: 300, buybackBits: offer } });
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true, priceBits: 500, cardsPerPack: 1, limitedUntil: null, limitedEnds: false } });
    process.env.SITE_WELCOME_PACK = "on";
    const c = await db.siteCustomer.create({ data: { email: `${tag}-${randomUUID().slice(0, 6)}@fpg.test` } });
    await confirmAge(db, "cardbit-site", c.id, "signup");
    const r = await storeAction(db, c, { action: "welcome-open", requestId: randomUUID() });
    const t0 = (await db.siteOpening.findUnique({ where: { id: r.openingId as string } }))!.createdAt.getTime();
    return { c, r, t0 };
  }
  const day = 864e5;

  it("legacy claims (before the Dec 6 cutoff): reminder at day 23, sells back only the free cards at day 30 even if active", async () => {
    const { runWelcomeExpiry, welcomeExpiryDays } = await import("./welcome-expiry.server");
    expect(welcomeExpiryDays({} as NodeJS.ProcessEnv, new Date(0))).toBe(7); // Trevor, Dec 11 2026: 7 days for these too unless a setting says otherwise
    const { c, r, t0 } = await setup("fpx", "Snorlax", 255);
    // A paid-for pack opened with bonus Cardbits (not a top-up): never touched.
    await postLedger(db, { customerId: c.id, delta: 500, kind: "BONUS", idempotencyKey: `t:${c.id}` });
    const paid = await storeAction(db, c, { action: "open", requestId: randomUUID(), id: "cobalt" });
    // Signing in no longer resets the clock (Dec 9 2026).
    await db.siteSession.create({ data: { customerId: c.id, id: "fpx-" + randomUUID(), createdAt: new Date(t0 + 20 * day), expiresAt: new Date(t0 + 120 * day), ip: "203.0.113.9" } });
    const sent: string[] = [];
    const deps = { db, mailer: { live: true, send: async (m: { subject: string }) => { sent.push(m.subject); return { id: "m" }; } }, env: { ...process.env, SITE_WELCOME_EXPIRY: "on", SITE_WELCOME_EXPIRY_CUTOFF: "2100-01-01T00:00:00Z", SITE_WELCOME_EXPIRY_LEGACY_DAYS: "30" } } as never; // claimed before the cutoff, with the old 30 days
    expect(await runWelcomeExpiry(deps, new Date(t0 + 10 * day))).toEqual({ reminded: 0, sold: 0 });
    // Day 23: one reminder + bell notice (deduped on the next pass).
    expect((await runWelcomeExpiry(deps, new Date(t0 + 23 * day + 3600e3))).reminded).toBe(1);
    await runWelcomeExpiry(deps, new Date(t0 + 23 * day + 7200e3));
    expect(await db.siteEmail.count({ where: { to: c.email, kind: "welcome_expiring" } })).toBe(1);
    const notice = await db.siteNotice.findFirst({ where: { customerId: c.id, kind: "sellback" } });
    expect(notice?.title).toMatch(/^Your Card Will Be Bought Back @ \w{3}, \w{3} \d+ at \d+:\d\d [AP]M CT$/);
    // Day 30: the free card is sold back at today's offer; the paid card stays. (Locked Cardbits: half waits for a top-up.)
    expect((await runWelcomeExpiry(deps, new Date(t0 + 30 * day + 3600e3))).sold).toBe(1);
    expect(await db.siteCopy.count({ where: { openingId: r.openingId as string, status: "VAULTED" } })).toBe(0);
    expect(await db.siteCopy.count({ where: { openingId: paid.openingId as string, ownerId: c.id, status: "VAULTED" } })).toBe(1);
    const row = await db.siteLedger.findFirst({ where: { customerId: c.id, kind: "BUYBACK" } });
    expect(row?.note).toMatch(/^Auto Sell Back of Welcome Pack card after 30 days/);
    expect(await db.siteNotice.count({ where: { customerId: c.id, kind: "sellback" } })).toBe(2);
    expect((await runWelcomeExpiry(deps, new Date(t0 + 32 * day))).sold).toBe(0);
  });

  it("claims from the Dec 6 cutoff on: reminder at day 5, sell back at day 7 for an active account; state shows the time", async () => {
    const { runWelcomeExpiry, welcomeBuybackFor } = await import("./welcome-expiry.server");
    const { c, t0 } = await setup("fpz", "Pikachu", 270);
    await db.siteSession.create({ data: { customerId: c.id, id: "fpz-" + randomUUID(), createdAt: new Date(t0 + 6 * day), expiresAt: new Date(t0 + 120 * day), ip: "203.0.113.9" } });
    const env = { ...process.env, SITE_WELCOME_EXPIRY: "on", SITE_WELCOME_EXPIRY_CUTOFF: "2000-01-01T00:00:00Z" };
    const deps = { db, mailer: { live: true, send: async () => ({ id: "m" }) }, env } as never;
    const view = await welcomeBuybackFor(db, c, new Date(t0 + day), env);
    expect(view).toMatchObject({ at: new Date(t0 + 7 * day).toISOString(), cards: 1 });
    expect(await runWelcomeExpiry(deps, new Date(t0 + 4 * day))).toEqual({ reminded: 0, sold: 0 });
    expect((await runWelcomeExpiry(deps, new Date(t0 + 5 * day + 3600e3))).reminded).toBe(1);
    const mail = await db.siteEmail.findFirst({ where: { to: c.email, kind: "welcome_expiring" } });
    expect((mail?.payload as { days: number }).days).toBe(7);
    expect((await runWelcomeExpiry(deps, new Date(t0 + 7 * day + 3600e3))).sold).toBe(1);
    const row = await db.siteLedger.findFirst({ where: { customerId: c.id, kind: "BUYBACK" } });
    expect(row?.note).toMatch(/^Auto Sell Back of Welcome Pack card after 7 days/);
    expect(await welcomeBuybackFor(db, c, new Date(t0 + 8 * day), env)).toBeNull();
  });

  it("a late reminder pushes the sell back to 2 days after it", async () => {
    const { runWelcomeExpiry } = await import("./welcome-expiry.server");
    const { c, r, t0 } = await setup("fpl", "Mew", 270);
    const deps = { db, mailer: { live: true, send: async () => ({ id: "m" }) }, env: { ...process.env, SITE_WELCOME_EXPIRY: "on", SITE_WELCOME_EXPIRY_CUTOFF: "2000-01-01T00:00:00Z" } } as never;
    // First pass ever runs on day 9 (e.g. the rule just went live): reminder only.
    expect(await runWelcomeExpiry(deps, new Date(t0 + 9 * day))).toEqual({ reminded: 1, sold: 0 });
    expect((await runWelcomeExpiry(deps, new Date(t0 + 10 * day))).sold).toBe(0);
    expect((await runWelcomeExpiry(deps, new Date(t0 + 11 * day + 60e3))).sold).toBe(1);
    expect(await db.siteCopy.count({ where: { openingId: r.openingId as string, ownerId: c.id, status: "VAULTED" } })).toBe(0);
  });

  it("a card sold back once and won again in another Welcome Pack sells back again, and one failing claim never stops the rest (Dec 21 2026)", async () => {
    // From Dec 20 2026 3:09 PM CT every pass stopped at the first such card (its ledger key was already used).
    const { runWelcomeExpiry } = await import("./welcome-expiry.server");
    const deps = { db, mailer: { live: true, send: async () => ({ id: "m" }) }, env: { ...process.env, SITE_WELCOME_EXPIRY: "on", SITE_WELCOME_EXPIRY_CUTOFF: "2000-01-01T00:00:00Z" } } as never;
    const a = await setup("fpra", "Ditto", 270);
    await runWelcomeExpiry(deps, new Date(a.t0 + 5 * day + 3600e3));
    const won = await db.siteCopy.findFirstOrThrow({ where: { openingId: a.r.openingId as string } });
    expect((await runWelcomeExpiry(deps, new Date(a.t0 + 7 * day + 3600e3))).sold).toBe(1);
    // The same physical card is the only one left in the pool, so the next Welcome Pack holds it. The price moved meanwhile.
    await db.siteCopy.updateMany({ where: { id: { not: won.id }, status: "POOLED" }, data: { status: "DRAFT", packId: null } });
    await db.siteCopy.update({ where: { id: won.id }, data: { status: "POOLED", packId: "cobalt" } });
    const claim = async (tag: string) => {
      const c = await db.siteCustomer.create({ data: { email: `${tag}-${randomUUID().slice(0, 6)}@fpg.test` } });
      await confirmAge(db, "cardbit-site", c.id, "signup");
      const r = await storeAction(db, c, { action: "welcome-open", requestId: randomUUID() });
      return { c, t0: (await db.siteOpening.findUniqueOrThrow({ where: { id: r.openingId as string } })).createdAt.getTime(), openingId: r.openingId as string };
    };
    const b = await claim("fprb");
    expect(await db.siteCopy.findUniqueOrThrow({ where: { id: won.id } })).toMatchObject({ openingId: b.openingId, ownerId: b.c.id, status: "VAULTED" });
    await db.sitePrice.updateMany({ where: { printingKey: priceKey(won.printingKey, won.condition) }, data: { buybackBits: 200 } });
    await runWelcomeExpiry(deps, new Date(b.t0 + 5 * day + 3600e3));
    expect((await runWelcomeExpiry(deps, new Date(b.t0 + 7 * day + 3600e3))).sold).toBe(1);
    const paid = async (id: string) => (await db.siteLedger.findMany({ where: { customerId: id, kind: "BUYBACK" } })).reduce((t, l) => t + l.delta, 0) + (await db.siteLockedBits.findMany({ where: { customerId: id } })).reduce((t, l) => t + l.bits, 0);
    expect(await paid(a.c.id)).toBe(270);
    expect(await paid(b.c.id)).toBe(200);
  });

  it("one claim that keeps failing is logged and skipped; later claims still sell back", async () => {
    const { runWelcomeExpiry } = await import("./welcome-expiry.server");
    const deps = { db, mailer: { live: true, send: async () => ({ id: "m" }) }, env: { ...process.env, SITE_WELCOME_EXPIRY: "on", SITE_WELCOME_EXPIRY_CUTOFF: "2000-01-01T00:00:00Z" } } as never;
    const a = await setup("fpea", "Ditto", 270);
    const b = await setup("fpeb", "Mew", 270);
    await runWelcomeExpiry(deps, new Date(b.t0 + 5 * day + 3600e3));
    // The first claim's ledger key is already taken by an unrelated row.
    const copy = await db.siteCopy.findFirstOrThrow({ where: { openingId: a.r.openingId as string } });
    await postLedger(db, { customerId: b.c.id, delta: 1, kind: "BONUS", idempotencyKey: `welcome-expire:${a.r.openingId}:${copy.id}` });
    expect((await runWelcomeExpiry(deps, new Date(b.t0 + 7 * day + 3600e3))).sold).toBe(1);
    expect(await db.siteCopy.count({ where: { openingId: a.r.openingId as string, status: "VAULTED" } })).toBe(1); // untouched
    expect(await db.siteCopy.count({ where: { openingId: b.r.openingId as string, status: "VAULTED" } })).toBe(0);
  });

  it("an account that topped up keeps the cards, and shipping-locked cards are never touched", async () => {
    const { runWelcomeExpiry, welcomeBuybackFor } = await import("./welcome-expiry.server");
    const { c, r, t0 } = await setup("fpy", "Eevee", 255);
    const env = { ...process.env, SITE_WELCOME_EXPIRY: "on", SITE_WELCOME_EXPIRY_CUTOFF: "2000-01-01T00:00:00Z" };
    const deps = { db, mailer: { live: true, send: async () => ({ id: "m" }) }, env } as never;
    await db.siteTopup.create({ data: { customerId: c.id, status: "CREDITED", baseBits: 1000, bonusBits: 0, cents: 1000, provider: "stripe", billingState: "AL", billingZip: "35758" } });
    expect(await welcomeBuybackFor(db, c, new Date(t0 + day), env)).toBeNull();
    expect(await runWelcomeExpiry(deps, new Date(t0 + 31 * day))).toEqual({ reminded: 0, sold: 0 });
    expect(await db.siteCopy.count({ where: { openingId: r.openingId as string, status: "VAULTED" } })).toBe(1);
    // Never paid, card requested for shipping: skipped.
    const s = await setup("fps", "Ditto", 255);
    await db.siteCopy.updateMany({ where: { openingId: s.r.openingId as string }, data: { status: "SHIP_LOCKED" } });
    expect(await runWelcomeExpiry(deps, new Date(s.t0 + 31 * day))).toEqual({ reminded: 0, sold: 0 });
    expect(await welcomeBuybackFor(db, s.c, new Date(s.t0 + day), env)).toBeNull();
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
      // Other rules still name Welcome Packs (shipping, events); the offer itself is hidden.
      expect(withWelcomeCopy(html, false)).not.toMatch(/id="welcome-pack"|<!--welcome/);
      expect(withWelcomeCopy(html, true)).toMatch(/id="welcome-pack"/);
      expect(withWelcomeCopy(html, true)).not.toMatch(/<!--welcome/);
    }
  });
});

