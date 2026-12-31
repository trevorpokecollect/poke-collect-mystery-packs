// First-Hour Double Cardbits (Dec 30 2026): starts with the free Welcome Pack, for the accounts that have it, once ever, and what the
// tour quotes is what a payment credits.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { confirmAge } from "../../lib/cardbit-age.server";
import { balanceOf } from "../core/ledger.server";
import { priceKey, receiveSiteIntake } from "../core/stock.server";
import { clearEventCache } from "../engage/events.server";
import { handleCoinflowEvent, topupPackage } from "../payments/coinflow.server";
import { topupBonuses } from "../payments/topup-credit.server";
import { storeAction, storeState } from "../store/store.server";
import { hasOffer, inOfferHalf, offerPreview, previewHourEnds, previewOffers, withOfferCopy } from "./buyer-offers";
import { FIRST_DOUBLE_CODE, _resetDouble } from "./first-double.server";
import { firstTopupOffer } from "./first-topup.server";
import { FIRST_HOUR, startFirstHour, startHour } from "./hour-offer.server";
import { savePromo } from "./promo-codes.server";
import { firstHourStats, firstHourStatsHtml } from "./tour-stats.server";
import { TOUR_AMOUNTS, notNow, tourData } from "./tour.server";
import { topupEventBonus } from "./topup-event.server";

describe("who has it, and the staff preview", () => {
  const who = { id: "c1", email: "a@buyer.test" }, staff = { id: "s1", email: "x@cardbit.com" };
  it("is staff only until the switch is set", () => {
    expect([hasOffer("first-hour", who, {}), hasOffer("first-hour", staff, {}), hasOffer("first-hour", staff, { SITE_FIRST_HOUR: "off" }), hasOffer("first-hour", who, { SITE_FIRST_HOUR: "on" })]).toEqual([false, true, false, true]);
    const ids = Array.from({ length: 2000 }, (_, i) => ({ id: `half-${i}`, email: `h${i}@buyer.test` })), n = ids.filter((c) => hasOffer("first-hour", c, { SITE_FIRST_HOUR: "half" })).length;
    expect(n).toBeGreaterThan(900); expect(n).toBeLessThan(1100);
  });
  it("the preview cookie carries its clock, next to the One-Hour Bonus's", () => {
    const now = Date.parse("2027-01-05T18:00:00Z"), s = now / 1000 + 1800, ends = new Date(s * 1000).toISOString();
    expect([offerPreview(`a=1; cb_offer=firsthour.${s}`), previewHourEnds(`cb_offer=firsthour.${s}`, now), offerPreview(`cb_offer=hour.${s}`), offerPreview("cb_offer=firsthour"), offerPreview("cb_offer=first")]).toEqual(["firsthour", ends, "hour", null, "first"]);
    const a = previewOffers({}, "firsthour", now, {}, ends) as { firstTopup: object; buy25?: boolean };
    expect(a.firstTopup).toMatchObject({ pct: 100, capBits: 5000, basePct: 20, boost: true, endsAt: ends }); expect(a.firstTopup).not.toHaveProperty("stacks"); expect(a.buy25).toBe(true);
    expect((previewOffers({}, "firsthour", now, {}, null) as { firstTopup: object }).firstTopup).not.toHaveProperty("boost"); // its hour is over
  });
  it("How It Works and Policies say nothing about it until customers have it", () => {
    const html = "a<!--first-hour:start-->b<!--first-hour:end--><!--hour:start-->c<!--hour:end-->";
    expect([withOfferCopy(html, (o) => o === "hour"), withOfferCopy(html, (o) => o === "first-hour")]).toEqual(["ac", "ab"]);
  });
});

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const MIN = 60_000, H = 60 * MIN;

describe.skipIf(!url)("against payments", () => {
  const prev = { ...process.env };
  let n = 0;
  const person = async (email = `fh${++n}-${randomUUID().slice(0, 6)}@fh.test`) => {
    const c = await db.siteCustomer.create({ data: { email } });
    await confirmAge(db, "cardbit-site", c.id, "signup");
    return c;
  };
  const inHalf = async (want: boolean) => { for (;;) { const c = await person(); if (inOfferHalf("first-hour", c.id) === want) return c; } };
  const spin = (c: Awaited<ReturnType<typeof person>>) => storeAction(db, c, { action: "welcome-open", requestId: randomUUID() } as never);
  const event = async (pct: number) => { await db.siteEvent.create({ data: { id: `evt_fh_${++n}`, kind: "topup_bonus", title: "Top-Up Bonus", multiplier: pct, startsAt: new Date(Date.now() - H), endsAt: new Date(Date.now() + H) } }); clearEventCache(); };
  /** What checkout saves, `startedMinutesAgo` ago, then the payment settles now. */
  const pay = async (customerId: string, bits: number, startedMinutesAgo = 0, extra: object = {}) => {
    const p = topupPackage(bits)!, ev = await topupEventBonus(db, bits), before = await balanceOf(db, customerId);
    const t = await db.siteTopup.create({ data: { customerId, ...p, bonusBits: p.bonusBits + (ev?.bits ?? 0), eventBits: ev?.bits ?? 0, eventId: ev?.id ?? null, billingState: "TX", billingZip: "75001", createdAt: new Date(Date.now() - startedMinutesAgo * MIN), ...extra } });
    await handleCoinflowEvent({ db }, { eventType: "Settled", data: { id: `pay_${t.id}`, subtotal: { cents: t.cents, currency: "USD" }, webhookInfo: { topupId: t.id, customerId } } });
    return { got: (await balanceOf(db, customerId)) - before, t: (await db.siteTopup.findUniqueOrThrow({ where: { id: t.id } })) };
  };
  /** Moves the account's hour (and its free pack) back in time. */
  const ago = async (id: string, minutes: number) => {
    const key = `hour-offer:${id}`, row = await db.appValue.findUnique({ where: { key } });
    if (row) { const v = JSON.parse(row.value); for (const k of ["startsAt", "endsAt"]) v[k] = new Date(Date.parse(v[k]) - minutes * MIN).toISOString(); await db.appValue.update({ where: { key }, data: { value: JSON.stringify(v) } }); }
    await db.siteOpening.updateMany({ where: { customerId: id }, data: { createdAt: new Date(Date.now() - minutes * MIN) } });
  };

  beforeAll(() => { execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" }); });
  beforeEach(async () => {
    process.env = { ...prev, SITE_FIRST_HOUR: "on", SITE_FIRST_TOPUP_BONUS: "on", SITE_TOPUP_LOCK: "on", SITE_SIGNUP_LOCK: "on", CARDBIT_SITE_WELCOME: "on", SITE_WELCOME_PACK: "on", SITE_WELCOME_SIGNUP: "off", SITE_SIGNUP_WATCH: "off", SITE_TOUR: "on", SITE_TOUR_REWARD: "0", SITE_TWO_PACK_OFFER: "off", SITE_STAFF_EMAILS: "" };
    for (const k of ["SITE_FIRST_TOPUP_CAP", "SITE_FIRST_TOPUP_HOURS", "SITE_FIRST_TOPUP_FROM", "SITE_FIRST_TOPUP_PCT", "SITE_ROUND_TWO", "SITE_HOUR_OFFER", "SITE_TOUR_TEN", "SITE_FIRST_HOUR_FROM"]) delete process.env[k];
    for (const t of ["SitePlayControl", "SiteWebhookEvent", "SiteLockedBits", "SiteFreePackHold", "SiteNotice", "SiteRequest", "SiteOpeningFair", "SiteOpening", "SiteCopyEvent", "SiteCopy", "SitePrice", "SiteIntakeReceipt", "SiteLedger", "SiteTopup", "SiteSession", "SiteCustomer"]) await db.$executeRawUnsafe(`TRUNCATE "${t}" CASCADE`);
    await db.appValue.deleteMany({ where: { OR: [{ key: { startsWith: "hour-offer:" } }, { key: { startsWith: "site-tour:" } }] } });
    await db.siteEvent.deleteMany({ where: { kind: "topup_bonus" } }); clearEventCache();
    await db.sitePromoCode.deleteMany({ where: { code: FIRST_DOUBLE_CODE } }); _resetDouble();
    await receiveSiteIntake(db, { eventKey: "fh:" + randomUUID(), quantity: 20, title: "Snorlax - 1/100", game: "pokemon", setName: "Test Set", number: "1/100", name: "Snorlax", finish: "Holofoil", language: "English", condition: "Near Mint" } as never);
    await db.siteCopy.updateMany({ data: { status: "POOLED", packId: "cobalt" } });
    const c = await db.siteCopy.findFirstOrThrow(), printingKey = priceKey(c.printingKey, c.condition);
    await db.sitePrice.create({ data: { printingKey, retailBits: 800, buybackBits: 720 } });
    await db.sitePack.updateMany({ data: { active: false } });
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true, priceBits: 1000, cardsPerPack: 1, limitedUntil: null, limitedEnds: false } });
  });
  afterAll(async () => { process.env = prev; await db.$disconnect(); });

  it("starts when the free pack opens, for 60 minutes, and every screen reads the same offer", async () => {
    const c = await person();
    expect(await db.appValue.count({ where: { key: `hour-offer:${c.id}` } })).toBe(0);
    const t0 = Date.now(); await spin(c);
    const o = (await firstTopupOffer(db, c.id))!;
    expect(o).toEqual({ pct: 100, capBits: 5000, endsAt: o.endsAt, boost: true, basePct: 20 });
    const left = Date.parse(o.endsAt!) - t0;
    expect(left).toBeGreaterThanOrEqual(60 * MIN); expect(left).toBeLessThan(61 * MIN);
    expect((await storeState(db, c)).account?.firstTopup).toMatchObject({ pct: 100, capBits: 5000, endsAt: o.endsAt, boost: true, basePct: 20 });
    expect((await storeState(db, c)).account?.firstTopup).not.toHaveProperty("stacks");
    expect((await tourData(db, c)).offer).toMatchObject({ pct: 100, endsAt: o.endsAt, boost: true });
  });

  it("quoted is what a payment credits at $10, $25 and $50, with no event, 10% and 20%, and a refund takes it back", async () => {
    for (const pct of [0, 10, 20]) {
      await db.siteEvent.deleteMany({ where: { kind: "topup_bonus" } }); clearEventCache(); if (pct) await event(pct);
      const totals: number[] = [];
      for (const bits of TOUR_AMOUNTS) {
        const c = await person(); await spin(c);
        const q = (await tourData(db, c)).quotes.find((x) => x.bits === bits)!, { got, t } = await pay(c.id, bits);
        expect([pct, got]).toEqual([pct, q.total]); totals.push(got);
        const r = await topupBonuses(db, t); expect(t.baseBits + r.bonusBits + r.extras.reduce((s, x) => s + x.bits, 0)).toBe(got);
        expect(r.extras).toEqual([{ label: "Double Cardbits Bonus", bits }].map((x) => expect.objectContaining(x)));
        expect((await tourData(db, c)).quotes).toEqual([]);
        await handleCoinflowEvent({ db }, { eventType: "Refund", data: { id: `pay_${t.id}`, subtotal: { cents: t.cents, currency: "USD" }, webhookInfo: { topupId: t.id, customerId: c.id } } });
        expect(await balanceOf(db, c.id)).toBe(0);
        expect(await firstTopupOffer(db, c.id)).toBeNull(); // used, refunded or not
      }
      expect(totals).toEqual([2000, 5000, 10000]);
    }
  });

  it("over $50: 5,000 at most, and never less than the usual bonuses", async () => {
    const got: number[][] = [];
    for (const pct of [0, 10, 20]) {
      await db.siteEvent.deleteMany({ where: { kind: "topup_bonus" } }); clearEventCache(); if (pct) await event(pct);
      const row: number[] = [];
      for (const bits of [10000, 40000]) {
        process.env.SITE_FIRST_HOUR = "on"; const c = await person(); await spin(c); row.push((await pay(c.id, bits)).got);
        process.env.SITE_FIRST_HOUR = "off"; const plain = await person(); await spin(plain); expect(row.at(-1)).toBeGreaterThanOrEqual((await pay(plain.id, bits)).got);
      }
      got.push(row);
    }
    expect(got.map((r) => r[0])).toEqual([15000, 15000, 15000]);
  });

  it("goes by when the checkout started, and after the hour a first top-up gets the usual +20%", async () => {
    const early = await person(), late = await person(), after = await person();
    for (const c of [early, late, after]) await spin(c);
    await ago(early.id, 65); await ago(late.id, 65); await ago(after.id, 65);
    expect((await pay(early.id, 1000, 10)).got).toBe(2000); // started at minute 55, paid at minute 65
    expect((await pay(late.id, 1000, 2)).got).toBe(1200); // started at minute 63
    expect(await firstTopupOffer(db, after.id)).toEqual({ pct: 20, capBits: null, endsAt: null });
    expect(await notNow(db, after)).toBeNull(); // its one hour is used up: no One-Hour Bonus after it
    expect(await startFirstHour(db, after)).toBe(false);
  });

  it("Not Now in the tour comes back with the same clock, not a new one", async () => {
    const c = await person(); await spin(c); const o = await firstTopupOffer(db, c.id);
    expect(await notNow(db, c)).toEqual(o);
    expect(await startHour(db, c.id)).toBe(false);
  });

  it("the other half keeps today's offers: +20%, then the One-Hour Bonus after Not Now", async () => {
    process.env.SITE_FIRST_HOUR = "half";
    const yes = await inHalf(true), no = await inHalf(false); await spin(yes); await spin(no);
    expect((await firstTopupOffer(db, yes.id))?.pct).toBe(100);
    expect(await firstTopupOffer(db, no.id)).toEqual({ pct: 20, capBits: null, endsAt: null });
    expect(await notNow(db, no)).toMatchObject({ pct: 50, capBits: 2500, stacks: true });
    expect((await pay(no.id, 1000)).got).toBe(1500);
  });

  it("customers get nothing while it is staff only, staff do, and off ends the ones running", async () => {
    process.env.SITE_FIRST_HOUR = ""; const c = await person(), staff = await person(`fh-${randomUUID().slice(0, 6)}@cardbit.com`);
    await spin(c); expect((await firstTopupOffer(db, c.id))?.pct).toBe(20);
    expect([await startFirstHour(db, c), await startFirstHour(db, staff)]).toEqual([false, true]);
    expect((await firstTopupOffer(db, staff.id))?.pct).toBe(100);
    process.env.SITE_FIRST_HOUR = "off"; expect((await firstTopupOffer(db, staff.id))?.pct).toBe(20);
    process.env.SITE_FIRST_HOUR = "on"; process.env.SITE_HOUR_OFFER = "off"; expect((await firstTopupOffer(db, staff.id))?.pct).toBe(100); // each has its own switch
  });

  it("never for someone who already bought, or who set a limit or a break; a gift doesn't count as buying", async () => {
    const paid = await person(), limit = await person(), gift = await person();
    await pay(paid.id, 1000); await spin(paid); expect(await db.appValue.count({ where: { key: `hour-offer:${paid.id}` } })).toBe(0);
    await db.sitePlayControl.create({ data: { customerId: limit.id, limits: { spendDay: 2000 } } }); await spin(limit); expect((await firstTopupOffer(db, limit.id))?.pct).toBe(20);
    await db.siteTopup.create({ data: { customerId: gift.id, ...topupPackage(1000)!, kind: "GIFT", status: "CREDITED", billingState: "TX", billingZip: "75001" } }); await spin(gift); expect((await firstTopupOffer(db, gift.id))?.pct).toBe(100);
  });

  it("once per person: a second account paying with the same card or device gets no first top-up bonus", async () => {
    const a = await person(), b = await person(), d = await person(); for (const c of [a, b, d]) await spin(c);
    expect((await pay(a.id, 1000, 0, { cardFingerprint: "fp-1", deviceId: "dev-1" })).got).toBe(2000);
    expect((await pay(b.id, 1000, 0, { cardFingerprint: "fp-1", deviceId: "dev-2" })).got).toBe(1000);
    expect((await pay(d.id, 1000, 0, { cardFingerprint: "fp-2", deviceId: "dev-1" })).got).toBe(1000);
  });

  it("Double Cardbits days win over it, at the same size, never both", async () => {
    const c = await person(); await spin(c);
    await savePromo(db, { code: FIRST_DOUBLE_CODE, kind: "PERCENT", value: 100, maxBonusBits: 5000, firstTopupOnly: true, startsAt: new Date(Date.now() - H).toISOString(), endsAt: new Date(Date.now() + 23 * H).toISOString() }, "test"); _resetDouble();
    expect((await pay(c.id, 1000)).got).toBe(2000);
  });

  it("the staff page compares the two halves since the start, staff left out", async () => {
    process.env.SITE_FIRST_HOUR = "half"; expect(await firstHourStats(db)).toBeNull(); // no start saved
    const old = await inHalf(true); await spin(old); await ago(old.id, 300);
    process.env.SITE_FIRST_HOUR_FROM = new Date(Date.now() - 2 * H).toISOString();
    const a = await inHalf(true), b = await inHalf(true), x = await inHalf(false), y = await inHalf(false); for (const c of [a, b, x, y]) await spin(c);
    await pay(a.id, 1000); await pay(a.id, 2500);
    await ago(y.id, 90); await pay(y.id, 1000);
    const staff = await person(`fhs-${randomUUID().slice(0, 6)}@cardbit.com`); await spin(staff); await pay(staff.id, 5000);
    const s = await firstHourStats(db);
    expect(s).toEqual({ with: { people: 2, inHour: 1, bought: 1, cents: 3500, bonusBits: 1000 }, without: { people: 2, inHour: 0, bought: 1, cents: 1000, bonusBits: 200 } });
    expect(firstHourStatsHtml(s)).toContain("<b>With Double Cardbits:</b> 2 opened their free pack, 1 (50.0%) bought within the hour, 1 (50.0%) bought so far, $35 in total, 1,000 Bonus Cardbits on their first top-ups.");
    process.env.SITE_FIRST_HOUR = "on"; expect(await firstHourStats(db)).toBeNull();
  });
  it("the size the site promises", () => expect(FIRST_HOUR).toEqual({ pct: 100, capBits: 5000, minutes: 60, stacks: false }));
});
