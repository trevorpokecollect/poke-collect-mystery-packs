// A first top-up code from an email (Dec 24 2026, POKE50): saved on the account, paid as the First Top-Up Bonus at another size.
// What the tour quotes for the account is what the payment credits, and it never adds to the One-Hour Bonus or Double Cardbits.
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { balanceOf } from "../core/ledger.server";
import { clearEventCache } from "../engage/events.server";
import { handleCoinflowEvent, topupPackage } from "../payments/coinflow.server";
import { FIRST_CODES, _resetFirstCodes, asFirstCode, firstCodeFact, withFirstCodeCopy } from "./first-code.server";
import { FIRST_DOUBLE_CODE, _resetDouble } from "./first-double.server";
import { claimFirstCode, firstTopupOffer } from "./first-topup.server";
import { quotePromo, savePromo } from "./promo-codes.server";
import { topupEventBonus } from "./topup-event.server";
import { notNow, tourData } from "./tour.server";
import { TOUR_REWARD_BITS } from "./buyer-offers";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const H = 3600_000, CODE = FIRST_CODES[0];

it("only the codes on the list, however they are typed", () => {
  expect([asFirstCode(` ${CODE.toLowerCase()} `), asFirstCode("COMEBACK10"), asFirstCode(""), asFirstCode(null)]).toEqual([CODE, null, null, null]);
});
it("page copy shows only while a code runs, says midnight as the end of the day, and never names the code", () => {
  const html = "a<!--first-code:start--> [CODE_PCT]% up to [CODE_CAP] before [CODE_ENDS]<!--first-code:end-->b";
  const c = { code: CODE, pct: 50, capBits: 2500, startsAt: new Date("2026-12-24T18:00:00Z"), endsAt: new Date("2026-12-25T06:00:00Z") };
  expect(withFirstCodeCopy(html, null)).toBe("ab");
  expect(withFirstCodeCopy(html, c)).toBe("a 50% up to 2,500 before the end of Thursday, December 24, Central Timeb");
  expect(firstCodeFact(null)).toEqual([]);
  expect(firstCodeFact(c).join()).toContain("+50%");
  expect(firstCodeFact(c).join()).not.toContain(CODE);
});

describe.skipIf(!url)("against payments", () => {
  let n = 0;
  const prev = { ...process.env };
  const wipe = async () => {
    await db.siteWebhookEvent.deleteMany(); await db.siteLockedBits.deleteMany(); await db.siteTopup.deleteMany(); await db.siteLedger.deleteMany(); await db.siteWallet.deleteMany(); await db.siteMarketing.deleteMany();
    await db.siteEvent.deleteMany({ where: { kind: "topup_bonus" } });
    await db.siteOpening.deleteMany({ where: { packId: "code-pack" } });
    await db.appValue.deleteMany({ where: { OR: ["site-tour:", "hour-offer:", "first-code:"].map((p) => ({ key: { startsWith: p } })) } });
    await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@code.test" } } });
    await db.sitePromoCode.deleteMany({ where: { code: { in: [FIRST_DOUBLE_CODE, CODE] } } });
    _resetDouble(); _resetFirstCodes(); clearEventCache();
  };
  const person = async (opened = true) => {
    const c = await db.siteCustomer.create({ data: { email: `p${++n}-${Date.now()}@code.test` } });
    if (opened) await db.siteOpening.create({ data: { customerId: c.id, packId: "code-pack", priceBits: 0, createdAt: new Date(Date.now() - 48 * H) } });
    return c;
  };
  const row = async (code: string, pct: number, cap: number, over: Record<string, unknown> = {}) => {
    await savePromo(db, { code, kind: "PERCENT", value: pct, maxBonusBits: cap, firstTopupOnly: true, startsAt: new Date(Date.now() - H).toISOString(), endsAt: new Date(Date.now() + 8 * H).toISOString(), ...over }, "test");
    _resetDouble(); _resetFirstCodes();
  };
  const event = async (pct: number) => {
    await db.siteEvent.deleteMany({ where: { kind: "topup_bonus" } });
    if (pct) await db.siteEvent.create({ data: { id: `evt_code_${++n}`, kind: "topup_bonus", title: "Top-Up Bonus", multiplier: pct, startsAt: new Date(Date.now() - H), endsAt: new Date(Date.now() + H) } });
    clearEventCache();
  };
  const checkout = async (customerId: string, bits: number, over: Record<string, unknown> = {}) => {
    const p = topupPackage(bits)!, ev = await topupEventBonus(db, bits);
    return db.siteTopup.create({ data: { customerId, ...p, bonusBits: p.bonusBits + (ev?.bits ?? 0), eventBits: ev?.bits ?? 0, eventId: ev?.id ?? null, billingState: "TX", billingZip: "75001", ...over } });
  };
  const hook = (t: { id: string; customerId: string; cents: number }, eventType: string) =>
    handleCoinflowEvent({ db }, { eventType, data: { id: `pay_${t.id}`, subtotal: { cents: t.cents, currency: "USD" }, webhookInfo: { topupId: t.id, customerId: t.customerId } } });
  const pay = async (customerId: string, bits: number, over: Record<string, unknown> = {}) => {
    const before = await balanceOf(db, customerId), t = await checkout(customerId, bits, over);
    await hook(t, "Settled");
    return (await balanceOf(db, customerId)) - before;
  };
  /** Quoted by the tour = credited, for a new account per amount. */
  const paid = async (setup: (id: string, c: { id: string; email: string; createdAt: Date }) => Promise<unknown>, amounts = [1000, 2500, 5000]) => {
    const out: number[] = [];
    for (const bits of amounts) {
      const c = await person(); await setup(c.id, c);
      const q = (await tourData(db, c)).quotes.find((x) => x.bits === bits), got = await pay(c.id, bits);
      if (q) expect(q.total - TOUR_REWARD_BITS).toBe(got);
      out.push(got);
    }
    return out;
  };
  const claim = (id: string) => claimFirstCode(db, id, CODE);
  beforeAll(async () => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
    await db.sitePack.upsert({ where: { id: "code-pack" }, create: { id: "code-pack", title: "Code", priceBits: 1000, cardsPerPack: 1, active: false }, update: {} });
  });
  beforeEach(async () => {
    process.env = { ...prev, SITE_FIRST_TOPUP_BONUS: "on", SITE_TOPUP_LOCK: "on", SITE_SIGNUP_LOCK: "on", CARDBIT_SITE_WELCOME: "on", SITE_WELCOME_PACK: "on", SITE_TOUR: "on", SITE_TWO_PACK_OFFER: "off" };
    for (const k of ["SITE_FIRST_TOPUP_CAP", "SITE_FIRST_TOPUP_HOURS", "SITE_FIRST_TOPUP_FROM", "SITE_FIRST_TOPUP_PCT", "SITE_ROUND_TWO", "SITE_TOUR_REWARD", "SITE_HOUR_OFFER", "SITE_TOUR_TEN"]) delete process.env[k];
    await wipe();
  });
  afterAll(async () => { process.env = prev; await wipe(); await db.sitePack.deleteMany({ where: { id: "code-pack" } }); await db.$disconnect(); });

  it("+50% up to 2,500 in place of the +20%, and a Top-Up Bonus event adds to it", async () => {
    await row(CODE, 50, 2500);
    for (const [pct, want] of [[0, [1500, 3750, 7500]], [10, [1600, 4000, 8000]], [20, [1700, 4250, 8500]]] as const) {
      await event(pct); expect([pct, await paid(claim)]).toEqual([pct, want]);
    }
  });
  it("over $50 it stops at 2,500, and a purchase where +20% is more gets that instead", async () => {
    await row(CODE, 50, 2500); await event(10);
    expect(await paid(claim, [10000, 40000])).toEqual([10000 + 2500 + 1000, 40000 + 8000 + 4000]);
  });
  it("an account that didn't use it keeps the normal bonus", async () => {
    await row(CODE, 50, 2500); await event(10);
    expect(await paid(async () => null)).toEqual([1300, 3250, 6500]);
  });
  it("a new account that hasn't opened a pack can use it too", async () => {
    await row(CODE, 50, 2500);
    const c = await person(false); expect((await claim(c.id))?.pct).toBe(50);
    expect(await pay(c.id, 1000)).toBe(1500);
  });
  it("never adds to the One-Hour Bonus: one +50%, until the later end", async () => {
    await row(CODE, 50, 2500); await event(10);
    expect(await paid(async (id, c) => { await notNow(db, c); await claim(id); })).toEqual([1600, 4000, 8000]);
    expect(await paid(async (id, c) => { await claim(id); await notNow(db, c); })).toEqual([1600, 4000, 8000]);
    const c = await person(); await claim(c.id);
    expect((await notNow(db, c))?.pct).toBe(50); // Not Now shows what is already running and doesn't use the hour up
    expect(await db.appValue.findUnique({ where: { key: `hour-offer:${c.id}` } })).toBeNull();
    const d = await person(); await notNow(db, d); const hour = await firstTopupOffer(db, d.id); await claim(d.id);
    expect((await firstTopupOffer(db, d.id))!.endsAt! > hour!.endsAt!).toBe(true);
  });
  it("Double Cardbits comes first while it runs; the code counts from its end", async () => {
    const dbl = new Date(Date.now() + H);
    await row(CODE, 50, 2500); await row(FIRST_DOUBLE_CODE, 100, 5000, { endsAt: dbl.toISOString() }); await event(10);
    expect(await paid(claim)).toEqual([2000, 5000, 10000]);
    const c = await person(); expect((await claim(c.id))?.pct).toBe(100);
    expect((await firstTopupOffer(db, c.id, { now: new Date(dbl.getTime() + 1000) }))).toMatchObject({ pct: 50, capBits: 2500, boost: true, stacks: true });
    const fresh = await person(false); expect((await claim(fresh.id))?.pct).toBe(50); // not in Double Cardbits (no pack opened)
  });
  it("counts by when the checkout started, and only while the row is on", async () => {
    await row(CODE, 50, 2500, { startsAt: new Date(Date.now() - 3 * H).toISOString(), endsAt: new Date(Date.now() + 1500).toISOString() });
    const inTime = await person(), late = await person(), off = await person();
    for (const c of [inTime, late, off]) await claim(c.id);
    const t = await checkout(inTime.id, 1000);
    await new Promise((r) => setTimeout(r, 1700)); _resetFirstCodes();
    await hook(t, "Settled"); expect(await balanceOf(db, inTime.id)).toBe(1500); // paid after the end
    expect(await pay(late.id, 1000)).toBe(1200);
    await expect(claimFirstCode(db, (await person()).id, CODE)).rejects.toThrow("expired");
    await row(CODE, 50, 2500, { active: false });
    expect((await firstTopupOffer(db, off.id))?.pct).toBe(20);
    await expect(claimFirstCode(db, off.id, CODE)).rejects.toThrow("isn't valid");
  });
  it("never after a purchase, once per person, card and device, and a refund takes it back", async () => {
    await row(CODE, 50, 2500);
    const buyer = await person(); await pay(buyer.id, 1000);
    await expect(claim(buyer.id)).rejects.toThrow("first top-up only");
    const a = await person(); await claim(a.id); const t = await checkout(a.id, 1000, { deviceId: "dev-1", cardFingerprint: "card-1" });
    await hook(t, "Settled"); await hook(t, "Settled"); expect(await balanceOf(db, a.id)).toBe(1500);
    expect(await pay(a.id, 1000)).toBe(1000); // the second one is an ordinary top-up
    const sameDevice = await person(); await claim(sameDevice.id); expect(await pay(sameDevice.id, 1000, { deviceId: "dev-1" })).toBe(1000);
    const sameCard = await person(); await claim(sameCard.id); expect(await pay(sameCard.id, 1000, { cardFingerprint: "card-1" })).toBe(1000);
    const r = await person(); await claim(r.id); const rt = await checkout(r.id, 1000);
    await hook(rt, "Settled"); await hook(rt, "Refund"); expect(await balanceOf(db, r.id)).toBe(0);
    await expect(claim(r.id)).rejects.toThrow("first top-up only");
  });
  it("is never added to a checkout as a promo code", async () => {
    await row(CODE, 50, 2500);
    await expect(quotePromo(db, { code: CODE, customerId: (await person()).id, cents: 1000, baseBits: 1000 })).rejects.toThrow("first top-up only");
    expect(await claimFirstCode(db, (await person()).id, "SOMETHING")).toBeNull();
  });
});
