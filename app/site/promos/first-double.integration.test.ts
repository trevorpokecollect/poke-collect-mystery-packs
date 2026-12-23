// Double Cardbits (Dec 23 2026): +100% up to 5,000 on the first purchase for accounts that opened a pack before it started,
// switched by the FIRST100 promo code row.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { balanceOf } from "../core/ledger.server";
import { withSeasonCopy } from "../core/season.server";
import { siteFacts } from "../help/facts.server";
import { knowledge } from "../help/knowledge.server";
import { handleCoinflowEvent, topupPackage } from "../payments/coinflow.server";
import { FIRST_DOUBLE_CODE, _resetDouble, doubleBits, doubleOffer } from "./first-double.server";
import { firstTopupOffer } from "./first-topup.server";
import { quotePromo, savePromo } from "./promo-codes.server";
import { heldView } from "./unlocked-window.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const H = 3600_000;
const read = (name: string) => readFileSync(new URL(`../partials/${name}.html`, import.meta.url), "utf8");

it("pays the better of +100% up to 5,000 and the normal +20%", () => {
  const o = { pct: 100, capBits: 5000 };
  expect([1000, 2500, 5000, 10000, 25000, 50000].map((b) => doubleBits(b, o, Math.floor(b / 5)))).toEqual([1000, 2500, 5000, 5000, 5000, 10000]);
});

describe.skipIf(!url)("payments", () => {
  let n = 0;
  const prev = { ...process.env };
  const wipe = async () => {
    await db.siteTopup.deleteMany(); await db.siteLedger.deleteMany(); await db.siteWallet.deleteMany(); await db.siteWebhookEvent.deleteMany();
    await db.siteOpening.deleteMany({ where: { packId: "double-pack" } });
    await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@double.test" } } });
    await db.sitePromoCode.deleteMany({ where: { code: FIRST_DOUBLE_CODE } });
    _resetDouble();
  };
  const person = async (openedHoursAgo: number | null = 48) => {
    const c = await db.siteCustomer.create({ data: { email: `p${++n}-${Date.now()}@double.test` } });
    if (openedHoursAgo != null) await db.siteOpening.create({ data: { customerId: c.id, packId: "double-pack", priceBits: 0, createdAt: new Date(Date.now() - openedHoursAgo * H) } });
    return c.id;
  };
  const start = (extra: Record<string, unknown> = {}) => savePromo(db, { code: FIRST_DOUBLE_CODE, kind: "PERCENT", value: 100, maxBonusBits: 5000, firstTopupOnly: true, startsAt: new Date(Date.now() - H).toISOString(), endsAt: new Date(Date.now() + 23 * H).toISOString(), ...extra }, "test").then(() => _resetDouble());
  const pay = async (customerId: string, bits: number, extra: Record<string, unknown> = {}) => {
    const t = await db.siteTopup.create({ data: { customerId, ...topupPackage(bits)!, billingState: "TX", billingZip: "75001", ...extra } }), before = await balanceOf(db, customerId);
    await handleCoinflowEvent({ db }, { eventType: "Settled", data: { id: `pay_${t.id}`, subtotal: { cents: t.cents, currency: "USD" }, webhookInfo: { topupId: t.id, customerId } } });
    return { t, got: (await balanceOf(db, customerId)) - before };
  };
  beforeAll(async () => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
    await db.sitePack.upsert({ where: { id: "double-pack" }, create: { id: "double-pack", title: "Double", priceBits: 1000, cardsPerPack: 1, active: false }, update: {} });
  });
  beforeEach(async () => {
    process.env = { ...prev, SITE_FIRST_TOPUP_BONUS: "on", SITE_TWO_PACK_OFFER: "on" };
    for (const k of ["SITE_FIRST_TOPUP_CAP", "SITE_FIRST_TOPUP_HOURS", "SITE_FIRST_TOPUP_FROM", "SITE_ROUND_TWO"]) delete process.env[k];
    await wipe();
  });
  afterAll(async () => { process.env = prev; await wipe(); await db.sitePack.deleteMany({ where: { id: "double-pack" } }); await db.$disconnect(); });

  it("no row: nothing changes", async () => {
    const id = await person();
    expect(await firstTopupOffer(db, id)).toEqual({ pct: 20, capBits: null, endsAt: null });
    expect((await pay(id, 1000)).got).toBe(1500); // the two-pack offer is on in this test
  });

  it("$10 = 2,000 and $50 = 10,000, once; the New Collector Bonus isn't added", async () => {
    await start();
    const a = await person(), b = await person(), c = await person();
    expect(await firstTopupOffer(db, a)).toMatchObject({ pct: 100, capBits: 5000, boost: true, basePct: 20 });
    expect((await heldView(db, { id: a, email: "a@double.test" })).bonusPct).toBe(100);
    expect([(await pay(a, 1000)).got, (await pay(b, 5000)).got, (await pay(c, 10000)).got]).toEqual([2000, 10000, 15000]);
    expect([await firstTopupOffer(db, a), (await pay(a, 1000)).got]).toEqual([null, 1000]);
  });

  it("only for accounts that opened a pack before it started", async () => {
    await start();
    for (const id of [await person(null), await person(0.5)]) { expect((await firstTopupOffer(db, id))?.boost).toBeUndefined(); expect((await pay(id, 1000)).got).toBe(1500); }
  });

  it("a top-up bonus event counts toward it, 10% or 20%", async () => {
    await start();
    expect((await pay(await person(), 1000, { bonusBits: 100, eventBits: 100 })).got).toBe(2000);
    expect((await pay(await person(), 5000, { bonusBits: 1000, eventBits: 1000 })).got).toBe(10000);
  });

  it("judged by when the checkout started; off, ended or incomplete rows pay the normal bonus", async () => {
    await start();
    expect((await pay(await person(), 1000, { createdAt: new Date(Date.now() - 2 * H) })).got).toBe(1500);
    await start({ startsAt: new Date(Date.now() - 30 * H).toISOString(), endsAt: new Date(Date.now() - 6 * H).toISOString() });
    expect((await pay(await person(), 1000)).got).toBe(1500);
    expect((await pay(await person(), 1000, { createdAt: new Date(Date.now() - 7 * H) })).got).toBe(2000); // started in time, paid later
    await start({ active: false });
    expect(await doubleOffer(db, { fresh: true })).toBeNull();
    await start({ maxBonusBits: null });
    expect(await doubleOffer(db, { fresh: true })).toBeNull();
  });

  it("one per card and device, and a refund takes it back", async () => {
    await start();
    const { t } = await pay(await person(), 5000, { cardFingerprint: "fp_d", deviceId: "dev_d" });
    expect((await pay(await person(), 5000, { cardFingerprint: "fp_d" })).got).toBe(5000);
    await handleCoinflowEvent({ db }, { eventType: "Refund", data: { id: `pay_${t.id}`, subtotal: { cents: t.cents, currency: "USD" }, webhookInfo: { topupId: t.id, customerId: t.customerId } } });
    expect(await balanceOf(db, t.customerId)).toBe(0);
  });

  it("the code can't be typed at checkout, and the page copy shows only while it runs", async () => {
    await start();
    await expect(quotePromo(db, { code: "first100", customerId: await person(), cents: 1000, baseBits: 1000 })).rejects.toThrow(/No code needed/);
    await doubleOffer(db);
    for (const t of [withSeasonCopy(read("how-it-works"), true), withSeasonCopy(read("policies"), true), siteFacts(true), knowledge()]) { expect(t).toMatch(/Double Cardbits/); expect(t).not.toMatch(/\[DOUBLE_|first-double:/); }
    _resetDouble();
    for (const t of [withSeasonCopy(read("how-it-works"), true), withSeasonCopy(read("policies"), true), siteFacts(true), knowledge()]) expect(t).not.toMatch(/Double Cardbits|first-double:/);
  });
});
