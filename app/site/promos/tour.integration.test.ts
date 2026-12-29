// New-collector tour (Dec 23 2026): the last step's totals must be what the payment credits, to the Cardbit. Each case reads
// the tour, then pays that amount through the same function that credits a live payment, and compares.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { balanceOf } from "../core/ledger.server";
import { clearEventCache } from "../engage/events.server";
import { REFERRAL_TERMS } from "../engage/referrals.server";
import { handleCoinflowEvent, topupPackage } from "../payments/coinflow.server";
import { topupBonuses, topupCreditedBits } from "../payments/topup-credit.server";
import { FIRST_DOUBLE_CODE, _resetDouble } from "./first-double.server";
import { firstTopupOffer } from "./first-topup.server";
import { savePromo } from "./promo-codes.server";
import { invalidateMailDayHits } from "./mailday-auto.server";
import { confirmSms, joinEmail, requestSms } from "./promos.server";
import { TOUR_REWARD_BITS, inOfferHalf } from "./buyer-offers";
import { TOUR_AMOUNTS, TOUR_HITS, TOUR_PHOTOS, TOUR_STEPS, grantTourReward, notNow, quoteFirstTopup, recordTour, remindTour, tourChases, tourData, tourPrompt, tourState } from "./tour.server";
import { doubleStats, doubleStatsHtml, quickStats, quickStatsHtml, tourStats, tourStatsHtml } from "./tour-stats.server";
import { topupEventBonus } from "./topup-event.server";
import { FREE_CHAT_GAP_MS, clawUnlocks, communityAccess, communityLock } from "./unlock.server";
import { heldView, unlockedWindowView } from "./unlocked-window.server";
import { CARDBIT_TP_BUSINESS_UNIT } from "../engage/tp-rating.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const H = 3600_000;

describe("adding up a first top-up", () => {
  const none = { offer: null, event: null, twoPack: 0, friend: null, held: [] };
  it("nothing but the top-up", () => expect(quoteFirstTopup(1000, none)).toEqual({ cents: 1000, bits: 1000, lines: [{ key: "topup", label: "Your Top-Up", bits: 1000 }], total: 1000 }));
  it("a 20% event and the +20% first top-up bonus never add up", () => {
    const q = quoteFirstTopup(5000, { ...none, offer: { pct: 20, capBits: null, endsAt: null }, event: { pct: 20, capBits: null, minDollars: null } }, { SITE_FIRST_TOPUP_BONUS: "on" });
    expect([q.total, q.lines.map((l) => l.key)]).toEqual([6000, ["topup", "event"]]);
  });
  it("Double Cardbits counts an event, shown as one line at its full size", () => {
    const q = quoteFirstTopup(1000, { ...none, offer: { pct: 100, capBits: 5000, endsAt: null, boost: true, basePct: 20 }, event: { pct: 10, capBits: null, minDollars: null } }, { SITE_FIRST_TOPUP_BONUS: "on" });
    expect([q.total, q.lines.slice(1)]).toEqual([2000, [{ key: "first", label: "Double Cardbits", bits: 1000 }]]);
  });
});

describe.skipIf(!url)("against payments", () => {
  let n = 0;
  const prev = { ...process.env };
  const wipe = async () => {
    await db.siteWebhookEvent.deleteMany(); await db.siteLockedBits.deleteMany(); await db.siteTopup.deleteMany(); await db.siteLedger.deleteMany(); await db.siteWallet.deleteMany(); await db.siteMarketing.deleteMany();
    await db.siteReferral.deleteMany();
    await db.siteEvent.deleteMany({ where: { kind: "topup_bonus" } });
    await db.siteOpening.deleteMany({ where: { packId: "tour-pack" } });
    await db.appValue.deleteMany({ where: { OR: [{ key: { startsWith: "site-tour:" } }, { key: { startsWith: "hour-offer:" } }] } });
    await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@tour.test" } } });
    await db.sitePromoCode.deleteMany({ where: { code: FIRST_DOUBLE_CODE } });
    _resetDouble(); clearEventCache();
  };
  /** Opened the free Welcome Pack two days ago and never paid. */
  const person = async (opened = true) => {
    const c = await db.siteCustomer.create({ data: { email: `p${++n}-${Date.now()}@tour.test` } });
    if (opened) await db.siteOpening.create({ data: { customerId: c.id, packId: "tour-pack", priceBits: 0, createdAt: new Date(Date.now() - 48 * H) } });
    return c;
  };
  const event = async (pct: number, extra: Record<string, unknown> = {}) => {
    await db.siteEvent.create({ data: { id: `evt_tour_${++n}`, kind: "topup_bonus", title: "Top-Up Bonus", multiplier: pct, startsAt: new Date(Date.now() - H), endsAt: new Date(Date.now() + H), ...extra } });
    clearEventCache();
  };
  const double = async () => {
    await savePromo(db, { code: FIRST_DOUBLE_CODE, kind: "PERCENT", value: 100, maxBonusBits: 5000, firstTopupOnly: true, startsAt: new Date(Date.now() - H).toISOString(), endsAt: new Date(Date.now() + 23 * H).toISOString() }, "test");
    _resetDouble();
  };
  // What checkout writes on the row (the event's part rides inside bonusBits), then the settled payment.
  const pay = async (customerId: string, bits: number) => {
    const p = topupPackage(bits)!, ev = await topupEventBonus(db, bits), before = await balanceOf(db, customerId);
    const t = await db.siteTopup.create({ data: { customerId, ...p, bonusBits: p.bonusBits + (ev?.bits ?? 0), eventBits: ev?.bits ?? 0, eventId: ev?.id ?? null, billingState: "TX", billingZip: "75001" } });
    await handleCoinflowEvent({ db }, { eventType: "Settled", data: { id: `pay_${t.id}`, subtotal: { cents: t.cents, currency: "USD" }, webhookInfo: { topupId: t.id, customerId } } });
    return (await balanceOf(db, customerId)) - before;
  };
  /** Every amount the tour offers, each paid by its own new account that finished the tour: quoted = credited. Returns the
   *  totals without the Tour Reward, which every one of them includes. */
  const agrees = async (setup: (c: { id: string; email: string; createdAt: Date }) => Promise<unknown> = async () => null) => {
    const totals: number[] = [];
    for (const bits of TOUR_AMOUNTS) {
      const c = await person();
      await setup(c);
      const early = (await tourData(db, c)).quotes.find((x) => x.bits === bits)!;
      expect(await grantTourReward(db, c)).toBe(TOUR_REWARD_BITS);
      const q = (await tourData(db, c)).quotes.find((x) => x.bits === bits)!;
      expect(q.total).toBe(early.total); // the last step says the same before and after the reward is saved
      expect(q.lines).toContainEqual({ key: "tour", label: "Tour Reward", bits: TOUR_REWARD_BITS });
      expect(q.lines.reduce((s, l) => s + l.bits, 0)).toBe(q.total);
      expect(await pay(c.id, bits)).toBe(q.total);
      expect((await tourData(db, c)).quotes).toEqual([]); // paid: nothing left to sell
      totals.push(q.total - TOUR_REWARD_BITS);
    }
    return totals;
  };
  beforeAll(async () => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
    await db.sitePack.upsert({ where: { id: "tour-pack" }, create: { id: "tour-pack", title: "Tour", priceBits: 1000, cardsPerPack: 1, active: false }, update: {} });
  });
  beforeEach(async () => {
    process.env = { ...prev, SITE_FIRST_TOPUP_BONUS: "on", SITE_TOPUP_LOCK: "on", SITE_SIGNUP_LOCK: "on", CARDBIT_SITE_WELCOME: "on", SITE_WELCOME_PACK: "on", SITE_TOUR: "on", SITE_FREE_CHAT: "on", SITE_TWO_PACK_OFFER: "off" };
    for (const k of ["SITE_FIRST_TOPUP_CAP", "SITE_FIRST_TOPUP_HOURS", "SITE_FIRST_TOPUP_FROM", "SITE_FIRST_TOPUP_PCT", "SITE_ROUND_TWO", "SITE_TOUR_REWARD", "SITE_HOUR_OFFER", "SITE_TOUR_TEN"]) delete process.env[k];
    await wipe();
  });
  afterAll(async () => { process.env = prev; await wipe(); await db.sitePack.deleteMany({ where: { id: "tour-pack" } }); await db.$disconnect(); });

  it("the normal +20%", async () => expect(await agrees()).toEqual([1200, 3000, 6000]));
  it("Double Cardbits, up to 5,000 extra", async () => { await double(); expect(await agrees()).toEqual([2000, 5000, 10000]); });
  it("Double Cardbits during a 20% event: the event counts toward it", async () => { await double(); await event(20); expect(await agrees()).toEqual([2000, 5000, 10000]); });
  it("a 20% event doesn't stack, a 10% one does", async () => {
    await event(20); expect(await agrees()).toEqual([1200, 3000, 6000]);
    await db.siteEvent.deleteMany({ where: { kind: "topup_bonus" } }); await event(10); expect(await agrees()).toEqual([1300, 3250, 6500]);
  });
  it("an event for $50 and up, with a cap", async () => { await event(10, { title: "10% on $50+", capBits: 300 }); expect(await agrees()).toEqual([1200, 3000, 6300]); });
  it("a Free Pack for every $35: its button stands in for $25 while it runs, and $25 comes back after", async () => {
    const c = await person(), cents = async () => (await tourData(db, c)).quotes.map((q) => q.cents);
    const e = await db.siteEvent.create({ data: { id: "evt_tour_35", kind: "topup_spin", title: "Free Pack for Every $35 Topped Up", multiplier: 35, capBits: 500, startsAt: new Date(Date.now() - H), endsAt: new Date(Date.now() + H) } });
    try {
      expect(await cents()).toEqual([1000, 3500, 5000]);
      const d = await tourData(db, c);
      expect([d.startCents, d.freePack?.minDollars]).toEqual([3500, 35]);
      expect(await grantTourReward(db, c)).toBe(TOUR_REWARD_BITS);
      expect(await pay(c.id, 3500)).toBe(d.quotes[1].total); // quoted = credited
      const other = await person();
      await db.siteEvent.update({ where: { id: e.id }, data: { endsAt: new Date(Date.now() - 1000) } });
      expect((await tourData(db, other)).quotes.map((q) => q.cents)).toEqual([1000, 2500, 5000]);
    } finally {
      await db.siteEvent.deleteMany({ where: { id: e.id } });
    }
  });
  it("New Collector Bonus", async () => { process.env.SITE_TWO_PACK_OFFER = "on"; expect(await agrees()).toEqual([1500, 3300, 6300]); });
  it("sign-up rewards and Locked Cardbits from Sell Back", async () => {
    const totals = await agrees(async (c) => {
      const row = (await db.siteCustomer.findUnique({ where: { id: c.id } }))!, phone = String(2565550100 + n);
      await joinEmail(db, row, true); await requestSms(db, row, phone, true); await confirmSms(db, c.id, "+1" + phone);
      await db.siteLockedBits.create({ data: { customerId: c.id, bits: 45, source: "buyback", idempotencyKey: `tour-lock:${c.id}` } });
    });
    expect(totals).toEqual([1745, 3545, 6545]);
  });
  it("an invited friend's bonus", async () => {
    const totals = await agrees(async (c) => { const by = await person(false); await db.siteReferral.create({ data: { referrerId: by.id, refereeId: c.id, status: "PENDING", terms: 2 } }); });
    const friend = (b: number) => (b >= REFERRAL_TERMS[2].minTopupBits ? Math.min(REFERRAL_TERMS[2].friendCapBits, Math.floor((b * REFERRAL_TERMS[2].friendPct) / 100)) : 0);
    expect(totals).toEqual([1200 + friend(1000), 3000 + friend(2500), 6000 + friend(5000)]);
  });

  it("One-Hour Bonus after Not Now: +50%, up to 2,500, in place of the +20%", async () => {
    expect(await agrees(async (c) => { expect((await notNow(db, c))?.pct).toBe(50); })).toEqual([1500, 3750, 7500]);
  });
  it("One-Hour Bonus: a Top-Up Bonus event of any size adds to it (Trevor, Dec 24 2026)", async () => {
    await event(10); expect(await agrees(async (c) => { await notNow(db, c); })).toEqual([1600, 4000, 8000]);
    await db.siteEvent.deleteMany({ where: { kind: "topup_bonus" } }); await event(20); expect(await agrees(async (c) => { await notNow(db, c); })).toEqual([1700, 4250, 8500]);
    const c = await person(); await notNow(db, c);
    expect((await tourData(db, c)).quotes[0].lines).toEqual([{ key: "topup", label: "Your Top-Up", bits: 1000 }, { key: "first", label: "First Top-Up Bonus +50%", bits: 500 }, { key: "event", label: "Today’s Top-Up Bonus +20%", bits: 200 }, { key: "tour", label: "Tour Reward", bits: TOUR_REWARD_BITS }]);
  });
  it("One-Hour Bonus over $50: 2,500 at most plus the event, never less than without it", async () => {
    for (const [pct, want] of [[0, [12500, 40000 + 8000]], [10, [13500, 40000 + 8000 + 4000]], [20, [14500, 40000 + 2500 + 8000]]] as const) {
      await db.siteEvent.deleteMany({ where: { kind: "topup_bonus" } }); clearEventCache(); if (pct) await event(pct);
      const got: number[] = [];
      for (const bits of [10000, 40000]) { const c = await person(); await notNow(db, c); got.push(await pay(c.id, bits)); }
      expect([pct, got]).toEqual([pct, want]);
    }
  });
  it("after paying, every screen lists the bonuses at the size that was promised, and a refund takes all of it back", async () => {
    const after = async (pct: number, setup: (c: { id: string; email: string; createdAt: Date }) => Promise<unknown>) => {
      await db.siteEvent.deleteMany({ where: { kind: "topup_bonus" } }); clearEventCache(); if (pct) await event(pct);
      const c = await person(); await setup(c); const got = await pay(c.id, 1000), t = (await db.siteTopup.findFirst({ where: { customerId: c.id } }))!;
      const added = await topupCreditedBits(db, t), receipt = await topupBonuses(db, t), w = await unlockedWindowView(db, c);
      expect([added.bits, t.baseBits + receipt.bonusBits + receipt.extras.reduce((s, x) => s + x.bits, 0), w.show && w.total]).toEqual([got, got, got]);
      const lines = w.show ? w.lines.map((l) => [l.label, l.bits]) : [];
      await handleCoinflowEvent({ db }, { eventType: "Refund", data: { id: `pay_${t.id}`, subtotal: { cents: t.cents, currency: "USD" }, webhookInfo: { topupId: t.id, customerId: c.id } } });
      expect(await balanceOf(db, c.id)).toBe(0);
      return { got, receipt: [receipt.bonusBits, ...receipt.extras.map((x) => `${x.label} ${x.bits}`)], lines };
    };
    const hour = (c: { id: string; email: string; createdAt: Date }) => notNow(db, c), top = ["Your Top-Up", 1000];
    expect(await after(0, hour)).toEqual({ got: 1500, receipt: [0, "First Top-Up Bonus 500"], lines: [top, ["First Top-Up Bonus", 500]] });
    expect(await after(10, hour)).toEqual({ got: 1600, receipt: [100, "First Top-Up Bonus 500"], lines: [top, ["Top-Up Bonus Event", 100], ["First Top-Up Bonus", 500]] });
    expect(await after(20, hour)).toEqual({ got: 1700, receipt: [200, "First Top-Up Bonus 500"], lines: [top, ["Top-Up Bonus Event", 200], ["First Top-Up Bonus", 500]] });
    expect(await after(10, async () => null)).toEqual({ got: 1300, receipt: [100, "First Top-Up Bonus 200"], lines: [top, ["Top-Up Bonus Event", 100], ["First Top-Up Bonus", 200]] });
    expect(await after(20, async () => null)).toEqual({ got: 1200, receipt: [200], lines: [top, ["Top-Up Bonus Event", 200]] });
    await double(); // counts the event, so it is one line
    for (const pct of [0, 10, 20]) expect(await after(pct, async () => null)).toEqual({ got: 2000, receipt: [0, "Double Cardbits Bonus 1000"], lines: [top, ["Double Cardbits Bonus", 1000]] });
  });
  it("the last step opens on $10 only where SITE_TOUR_TEN says so, and never changes what a top-up pays", async () => {
    const c = await person(), at25 = await tourData(db, c);
    expect(at25).not.toHaveProperty("startCents"); // not set = staff only
    process.env.SITE_TOUR_TEN = "on"; const at10 = await tourData(db, c);
    expect([at10.startCents, at10.quotes]).toEqual([1000, at25.quotes]);
    await pay(c.id, 1000); expect(await tourData(db, c)).not.toHaveProperty("startCents");
  });
  it("today's top chases: the biggest hit still in each pack, biggest first, each with its own Cardbits price", async () => {
    const card = (id: string, name: string, priceBits: number, extra = {}) => ({ id, name, kind: "card", image: `https://product-images.tcgplayer.com/fit-in/400x400/${priceBits}.jpg`, appeal: 1, remaining: 1, priceBits, buybackBits: 1, retailBits: priceBits, sameCard: `k-${name}`, ...extra });
    const pack = (id: string, priceBits: number, cards: object[], extra = {}) => ({ id, title: `${id} Pack`, priceBits, remaining: cards.length, staffTest: false, style: "pack", blend: null, cards, ...extra });
    const packs = [pack("gold", 3500, [card("a", "Mew - 151/165", 9000), card("b", "Eevee", 20000, { remaining: 0 })]), pack("japanese", 1000, [card("c", "Lugia (Secret)", 30000, { kind: "slab", image: "/media/slab/c/v1/still.webp" })]), pack("mystery", 1000, [card("d", "Box", 50000, { kind: "sealed" }), card("f", "Snorlax", 8000)]), pack("pixel", 400, [card("e", "Pikachu", 99999)], { staffTest: true }), pack("booster", 1200, [], {})];
    const shown = tourChases(packs as never);
    expect(shown.map((c) => [c.name, c.price, c.pack, c.slab])).toEqual([["Lugia", 30000, "japanese Pack", true], ["Mew", 9000, "gold Pack", false], ["Snorlax", 8000, "mystery Pack", false]]);
    expect(shown[1].image).toContain("/api/card-image?w=400&u="); expect(Object.keys(shown[0]).sort()).toEqual(["art", "bits", "image", "name", "pack", "price", "slab"]);
    expect((await tourData(db, await person())).chases).toEqual([]); // nothing in packs here: the step shows plain packs
  });
  it("an earned Tour Reward says it is earned, so nothing offers it again", async () => {
    const c = await person();
    expect(await tourData(db, c)).not.toHaveProperty("earned");
    await grantTourReward(db, c);
    expect(await tourData(db, c)).toMatchObject({ earned: true, rewardBits: 500 });
  });
  it("One-Hour Bonus: once ever, by when the checkout started, never over Double Cardbits, never after a purchase", async () => {
    const c = await person(), t0 = new Date("2027-02-01T18:00:00Z"), at = (m: number) => new Date(t0.getTime() + m * 60_000);
    expect(await notNow(db, await person(false), { now: t0 })).toBeNull(); // no free pack yet
    expect(await notNow(db, c, { now: t0 })).toEqual({ pct: 50, capBits: 2500, endsAt: at(60).toISOString(), boost: true, stacks: true, basePct: 20 });
    expect((await notNow(db, c, { now: at(30) }))?.endsAt).toBe(at(60).toISOString()); // asking again doesn't start it over
    expect((await firstTopupOffer(db, c.id, { now: at(59) }))?.pct).toBe(50);
    expect(await firstTopupOffer(db, c.id, { now: at(60) })).toEqual({ pct: 20, capBits: null, endsAt: null });
    expect(await notNow(db, c, { now: at(61) })).toBeNull(); // had its hour
    // A checkout opened before "Not Now" and paid after it counts too; one started after the hour doesn't.
    expect((await firstTopupOffer(db, c.id, { now: at(-5) }))?.pct).toBe(50);
    expect((await firstTopupOffer(db, c.id, { now: at(5), env: { ...process.env, SITE_HOUR_OFFER: "off" } }))?.pct).toBe(20);
    // Switches: whoever has the tour, unless it has its own value.
    const d = await person();
    expect(await notNow(db, d, { now: t0, env: { ...process.env, SITE_HOUR_OFFER: "staff" } })).toBeNull();
    expect(await notNow(db, d, { now: t0, env: { ...process.env, SITE_TOUR: "staff" } })).toBeNull();
    expect((await notNow(db, d, { now: t0 }))?.pct).toBe(50);
    // Double Cardbits: shown with its own end, and the hour isn't used up.
    const e = await person();
    await db.siteOpening.updateMany({ where: { customerId: e.id }, data: { createdAt: at(-600) } });
    await db.sitePromoCode.create({ data: { code: "FIRST100", kind: "PERCENT", value: 100, maxBonusBits: 5000, firstTopupOnly: true, active: true, startsAt: at(-60), endsAt: at(600) } });
    _resetDouble();
    expect(await notNow(db, e, { now: t0 })).toMatchObject({ pct: 100, endsAt: at(600).toISOString(), boost: true });
    expect(await db.appValue.findUnique({ where: { key: `hour-offer:${e.id}` } })).toBeNull();
    await db.sitePromoCode.deleteMany({ where: { code: "FIRST100" } }); _resetDouble();
  });

  it("One-Hour Bonus: never for someone who set a limit or a break for themselves", async () => {
    const c = await person(), paused = await person();
    await db.sitePlayControl.create({ data: { customerId: c.id, limits: { spendDay: 2000 } } });
    await db.sitePlayControl.create({ data: { customerId: paused.id, coolOffUntil: new Date(Date.now() - 86_400_000) } });
    expect([await notNow(db, c), await notNow(db, paused)]).toEqual([null, null]);
    expect(await db.appValue.count({ where: { key: { in: [c.id, paused.id].map((id) => `hour-offer:${id}`) } } })).toBe(0);
    await db.sitePlayControl.deleteMany({ where: { customerId: { in: [c.id, paused.id] } } });
  });

  it("opens once after the free pack, comes back as a button, and stops for good", async () => {
    const before = await person(false), c = await person();
    expect(await tourPrompt(db, before)).toBeNull();
    expect(await tourPrompt(db, c)).toBe("open");
    await recordTour(db, c.id, "start", 0); await recordTour(db, c.id, "step", 3); // step 4 of 5
    expect([await tourPrompt(db, c), (await tourData(db, c)).step]).toEqual(["resume", 3]);
    await recordTour(db, c.id, "step", 99); // nonsense from a browser keeps the last place
    expect((await tourState(db, c.id)).step).toBe(3);
    await recordTour(db, c.id, "hide", 3); await recordTour(db, c.id, "start", 0);
    expect(await tourPrompt(db, c)).toBeNull();
    const d = await person(); await recordTour(db, d.id, "buy", TOUR_STEPS - 1);
    expect(await tourPrompt(db, d)).toBeNull();
    process.env.SITE_TOUR = "staff"; expect(await tourPrompt(db, await person())).toBeNull();
  });

  it("the Tour Reward: once, only after the free pack, locked until the first top-up, and locked again by a refund", async () => {
    const before = await person(false), c = await person();
    expect([await grantTourReward(db, before), (await tourData(db, before)).rewardBits]).toEqual([0, null]);
    expect(await Promise.all([1, 2, 3].map(() => grantTourReward(db, c)))).toContain(TOUR_REWARD_BITS);
    expect(await grantTourReward(db, c)).toBe(0);
    expect([await db.siteLockedBits.count({ where: { customerId: c.id } }), await balanceOf(db, c.id)]).toEqual([1, 0]);
    expect((await heldView(db, c)).lines).toEqual([{ key: "tour", label: "Tour Reward", bits: TOUR_REWARD_BITS }]);
    await pay(c.id, 1000);
    expect(await db.siteLedger.findMany({ where: { customerId: c.id, note: { startsWith: "Tour Reward" } }, select: { kind: true, delta: true } })).toEqual([{ kind: "BONUS", delta: TOUR_REWARD_BITS }]);
    const w = await unlockedWindowView(db, c);
    expect(w.show && w.lines.find((l) => l.key === "tour")?.bits).toBe(TOUR_REWARD_BITS);
    expect(await grantTourReward(db, c)).toBe(0); // already paid
    const t = (await db.siteTopup.findFirst({ where: { customerId: c.id } }))!;
    await db.$transaction((tx) => clawUnlocks(tx, t, "REFUND"));
    expect(await db.siteLockedBits.findMany({ where: { customerId: c.id, releasedAt: null }, select: { bits: true, source: true } })).toEqual([{ bits: TOUR_REWARD_BITS, source: "tour" }]);
    process.env.SITE_TOUR_REWARD = "0"; const d = await person();
    expect([await grantTourReward(db, d), (await tourData(db, d)).rewardBits]).toEqual([0, null]);
  });
  it("skipping it leaves a way back until the reward is earned: a button, and one notice in the bell", async () => {
    const c = await person(), notices = (id: string) => db.siteNotice.findMany({ where: { customerId: id }, select: { title: true, href: true } });
    await recordTour(db, c.id, "start", 0); await recordTour(db, c.id, "skip", 1);
    await remindTour(db, c); await remindTour(db, c);
    expect([await tourPrompt(db, c), await notices(c.id)]).toEqual(["earn", [{ title: "Earn 500 Cardbits: Finish the Tour", href: "/?tour=1" }]]);
    expect(await tourData(db, c)).toMatchObject({ step: 1, ended: false }); // it goes on where they left
    await recordTour(db, c.id, "step", TOUR_STEPS - 1); await grantTourReward(db, c);
    expect([await tourPrompt(db, c), await notices(c.id), (await tourData(db, c)).ended]).toEqual([null, [], true]);
    await remindTour(db, c); expect(await notices(c.id)).toEqual([]);
    const paid = await person(); await recordTour(db, paid.id, "skip", 0); await pay(paid.id, 1000); await remindTour(db, paid);
    expect([await tourPrompt(db, paid), await notices(paid.id)]).toEqual([null, []]);
    const off = await person(); await recordTour(db, off.id, "skip", 0);
    process.env.SITE_TOUR_REWARD = "0"; expect([await tourPrompt(db, off), await remindTour(db, off)]).toEqual([null, null]);
  });
  it("the staff page counts who opened, finished, skipped and paid, and leaves staff out", async () => {
    const last = TOUR_STEPS - 1;
    const done = await person(); await recordTour(db, done.id, "start", 0); await recordTour(db, done.id, "step", last); await grantTourReward(db, done); await recordTour(db, done.id, "buy", last); await pay(done.id, 2500);
    const later = await person(); await recordTour(db, later.id, "start", 0); await recordTour(db, later.id, "step", last); await grantTourReward(db, later); await recordTour(db, later.id, "later", last);
    const left = await person(); await recordTour(db, left.id, "start", 0); await recordTour(db, left.id, "skip", 2);
    const staff = await db.siteCustomer.create({ data: { email: `tour-${Date.now()}@cardbit.com` } }); await recordTour(db, staff.id, "start", 0);
    const s = await tourStats(db);
    await db.appValue.deleteMany({ where: { key: `site-tour:${staff.id}` } }); await db.siteCustomer.delete({ where: { id: staff.id } });
    expect(s).toMatchObject({ opened: 3, finished: 2, skipped: 1, topUp: 1, notNow: 1, paid: 1, paidCents: 2500 });
    expect(s.stopped.filter((x) => x.count)).toEqual([{ step: "Packs", count: 1 }]);
    expect(tourStatsHtml(s)).toContain("3 opened it, 2 (67%) finished, 1 (33%) skipped. Not finished, by step: Packs 1. On the last step, 1 tapped Top Up and 1 tapped Not Now. Of the ones who tapped Top Up, 1 paid. Last amount in the window: $25 (1). 1 (33%) bought Cardbits after opening it, $25 in total.");
  });
  it("the staff page counts who was asked back after closing the Buy window", async () => {
    const last = TOUR_STEPS - 1, t0 = new Date(Date.now() - 60_000), at = (s: number) => new Date(t0.getTime() + s * 1000);
    const closed = async () => { const c = await person(); await recordTour(db, c.id, "start", 0, t0); await recordTour(db, c.id, "buy", last, at(20)); await recordTour(db, c.id, "later", last, at(30)); return c; };
    await closed(); await pay((await closed()).id, 1000);
    const first = await person(); await recordTour(db, first.id, "start", 0, t0); await recordTour(db, first.id, "later", last, at(20)); await recordTour(db, first.id, "buy", last, at(30)); // Not Now, then Top Up on the bonus screen
    const s = await tourStats(db);
    expect([s.topUp, s.askedBack, s.askedBackPaid]).toEqual([3, 2, 1]);
    expect(tourStatsHtml(s)).toContain("2 closed it without paying and were asked back with the One-Hour Bonus (since December 25), 1 of them paid after that.");
  });
  it("the staff page says how far each one got in the Buy window after tapping Top Up", async () => {
    const at = (s: number) => new Date(Date.now() + s * 1000);
    const open = async (id: string, cents: number, steps: object | null, from = 1) => db.siteTopup.create({ data: { customerId: id, cents, baseBits: cents, bonusBits: 0, billingState: "TX", billingZip: "75001", createdAt: at(from), ...(steps ? { checkoutSteps: steps } : {}) } });
    const tapped = async (...windows: [number, object | null, number?][]) => {
      const c = await person(); await recordTour(db, c.id, "start", 0); await recordTour(db, c.id, "buy", TOUR_STEPS - 1);
      for (const w of windows) await open(c.id, ...w);
      return c;
    };
    const earlier = await tapped(); await open(earlier.id, 5000, { tap: "x" }, -3600); // a window from before the tour doesn't count
    await tapped([2500, { wallets: "none", closed: at(9).toISOString() }]);
    await tapped([1000, { closed: at(31).toISOString() }]);
    await tapped([2500, { wallets: "applePay", card: "x" }]);
    await tapped([2500, { card: "x", tap: "x", taps: 1, cancel: "x" }], [1000, { closed: at(40).toISOString() }, 20]); // the furthest point counts
    await tapped([1000, { tap: "x", error: { at: "x", msg: "Card <declined>" } }]);
    const s = await tourStats(db);
    expect(s.buy).toEqual({ none: 1, left: 2, card: 1, tried: 1, failed: 1, paid: 0, leftSeconds: 8, amounts: [{ cents: 1000, count: 3 }, { cents: 2500, count: 2 }], errors: [{ msg: "Card <declined>", count: 1 }] });
    expect([s.topUp, s.paid]).toEqual([6, 0]);
    expect(tourStatsHtml(s)).toContain("Of the ones who tapped Top Up, 2 closed the Buy window without trying to pay (half within 8 seconds), 1 opened the card form and stopped, 1 tapped Pay or a wallet and didn’t finish, 1 saw a payment error (Card &#60;declined&#62;), 1 never got a Buy window. Last amount in the window: $10 (3), $25 (2).");
  });
  it("the staff page compares the short Buy window with the usual one, half by half, from the first customer who got it", async () => {
    const prevQuick = process.env.SITE_QUICK_BUY;
    const open = (id: string, cents: number, steps: object | null, minutesAgo: number, status = "PENDING") => db.siteTopup.create({ data: { customerId: id, cents, baseBits: cents, bonusBits: 0, billingState: "TX", billingZip: "75001", status, createdAt: new Date(Date.now() - minutesAgo * 60_000), ...(steps ? { checkoutSteps: steps } : {}) } });
    const inHalf = async (short: boolean) => { for (;;) { const c = await person(); if (inOfferHalf("quick-buy", c.id) === short) return c; } };
    try {
      process.env.SITE_QUICK_BUY = "half";
      const early = await inHalf(false); await open(early.id, 1000, {}, 90); // before the test began
      expect(await quickStats(db)).toBeNull();
      const staff = await db.siteCustomer.create({ data: { email: `quick-${Date.now()}@cardbit.com` } }); await open(staff.id, 1000, { short: "x" }, 80); // a staff look doesn't start it
      expect(await quickStats(db)).toBeNull();
      const a = await inHalf(true), b = await inHalf(true), c = await inHalf(false), old = await inHalf(true);
      await open(old.id, 1000, {}, 200, "CREDITED"); await open(old.id, 1000, {}, 20); // bought before: never in it
      await open(a.id, 1000, { short: "x", card: "x", tap: "x" }, 60, "CREDITED"); await open(a.id, 2500, {}, 10); // the window after the first purchase doesn't count
      await open(b.id, 1000, { short: "x", closed: "x" }, 50);
      await open(c.id, 1000, { closed: "x" }, 40);
      const s = await quickStats(db);
      await db.siteTopup.deleteMany({ where: { customerId: staff.id } }); await db.siteCustomer.delete({ where: { id: staff.id } });
      expect(s).toMatchObject({ short: { left: 1, paid: 1, card: 0 }, usual: { left: 1, paid: 0 } });
      expect(quickStatsHtml(s)).toContain("<b>Short Window:</b> 2 people opened it, 1 (50%) closed it without trying to pay, 1 (50%) paid.");
      // On for everyone: since the first short window, against the three days before it.
      process.env.SITE_QUICK_BUY = "on";
      const all = await quickStats(db);
      expect(all).toMatchObject({ mode: "on", short: { left: 2, paid: 1 }, usual: { left: 1, paid: 1 } });
      expect(quickStatsHtml(all)).toContain("<b>Usual Window, the 3 Days Before:</b> 2 people opened it, 1 (50%) closed it without trying to pay, 1 (50%) paid.");
      process.env.SITE_QUICK_BUY = "staff";
      expect(await quickStats(db)).toBeNull();
    } finally { if (prevQuick === undefined) delete process.env.SITE_QUICK_BUY; else process.env.SITE_QUICK_BUY = prevQuick; }
  });
  it("the staff page keeps what Double Cardbits sold apart from the rest of the site", async () => {
    expect(await doubleStats(db)).toBeNull();
    const back = await person(), newer = await person(false);
    await db.siteTopup.create({ data: { customerId: back.id, ...topupPackage(1000)!, status: "CREDITED", billingState: "TX", billingZip: "75001", createdAt: new Date(Date.now() - 90 * H) } });
    await double(); await event(10);
    const a = await person(), b = await person();
    await pay(a.id, 1000); await pay(a.id, 2500); await pay(b.id, 1000); await pay(back.id, 10000); await pay(newer.id, 5000);
    const staff = await db.siteCustomer.create({ data: { email: `double-${Date.now()}@cardbit.com` } }); await pay(staff.id, 5000);
    const s = await doubleStats(db);
    await db.siteCustomer.delete({ where: { id: staff.id } });
    // Both got 2,000 for $10, the event's 100 included; the rest is not the offer's.
    expect(s).toEqual({ buyers: 2, cents: 2000, bonusBits: 2000, usualBits: 400, amounts: [{ cents: 1000, count: 2 }], laterCents: 2500, otherFirst: 1, allCents: 19500 });
    expect(doubleStatsHtml(s)).toContain("2 first-time buyers paid $20 with it: $10 (2). They got 2,000 Bonus Cardbits (400 at the usual +20%) and have topped up $25 more since. 1 other first-time buyer in the same time. The whole site sold $195, returning buyers included.");
    expect(await doubleStats(db, new Date(Date.now() - 2 * H))).toBeNull(); // not started yet
  });
  it("the shipping picture shows only photos still public on Mail Day Hits, in their own order", async () => {
    const c = await person(), px = Buffer.from([0]);
    const add = (id: string, status: string) => db.siteMailDayHit.create({ data: { id, shipmentId: `ship-${id}`, customerId: c.id, status, alt: "A card", img480: px, img1080: px, v480: "small", v1080: "big", fromEmail: c.email } });
    await db.siteMailDayHit.deleteMany({ where: { id: { in: [...TOUR_PHOTOS] } } });
    invalidateMailDayHits();
    expect((await tourData(db, c)).ship.photos).toEqual([]);
    await add(TOUR_PHOTOS[2], "LIVE"); await add(TOUR_PHOTOS[1], "HIDDEN"); await add(TOUR_PHOTOS[0], "LIVE");
    invalidateMailDayHits();
    expect((await tourData(db, c)).ship.photos).toEqual([0, 2].map((i) => `/hits/photo/${TOUR_PHOTOS[i]}-360.webp?v=big`));
    await db.siteMailDayHit.deleteMany({ where: { id: { in: [...TOUR_PHOTOS] } } });
    invalidateMailDayHits();
  });
  it("big hits and the reviews link: staff first, and only photos still public on Mail Day Hits", async () => {
    const c = await person(), px = Buffer.from([0]), ids = TOUR_HITS.flatMap((t) => t.hit ?? []), staff = await db.siteCustomer.create({ data: { email: `photos-${Date.now()}@cardbit.com` } });
    const files = async (who: { id: string; email: string }) => (await tourData(db, who)).ship.hits?.map((src) => src.split("/").pop());
    const add = (id: string, status: string) => db.siteMailDayHit.create({ data: { id, shipmentId: `ship-${id}`, customerId: c.id, status, alt: "A card", img480: px, img1080: px, v480: "small", v1080: "big", fromEmail: c.email } });
    await db.siteMailDayHit.deleteMany({ where: { id: { in: ids } } });
    await add(ids[0], "LIVE"); await add(ids[1], "HIDDEN"); invalidateMailDayHits();
    delete process.env.SITE_TOUR_PHOTOS;
    const ship = (await tourData(db, c)).ship;
    expect([ship.hits, ship.reviewsUrl]).toEqual([undefined, undefined]);
    expect([await files(staff), (await tourData(db, staff)).ship.reviewsUrl]).toEqual([["hit-charizard.webp", "hit-umbreon-darkrai.webp"], "https://www.trustpilot.com/review/cardbit.com"]);
    // The live Trustpilot rating takes the link's place for whoever may see it (SITE_TP_RATING, staff by default).
    process.env.SITE_TOUR_PHOTOS = "on"; delete process.env.SITE_TP_RATING;
    expect([(await tourData(db, c)).ship.rating, (await tourData(db, staff)).ship.rating]).toEqual([undefined, CARDBIT_TP_BUSINESS_UNIT]);
    process.env.SITE_TP_RATING = "on"; expect((await tourData(db, c)).ship.rating).toBe(CARDBIT_TP_BUSINESS_UNIT); delete process.env.SITE_TP_RATING;
    process.env.SITE_TOUR_PHOTOS = "on"; expect(await files(c)).toHaveLength(2);
    process.env.SITE_TOUR_PHOTOS = "off"; expect(await files(staff)).toBeUndefined();
    delete process.env.SITE_TOUR_PHOTOS;
    await db.siteMailDayHit.deleteMany({ where: { id: { in: ids } } }); await db.siteCustomer.delete({ where: { id: staff.id } });
    invalidateMailDayHits();
  });
  it("every big hit has its file", () => expect(TOUR_HITS.filter((t) => !existsSync(`public/site/img/tour/${t.file}.webp`))).toEqual([]));
  it("the First Pack Guarantee shows only before the first purchase", async () => {
    const c = await person();
    expect((await tourData(db, c)).guaranteeBits).toBe(1200);
    await pay(c.id, 1000);
    expect((await tourData(db, c)).guaranteeBits).toBeNull();
  });

  it("chat opens with the free pack, slower; what pays out stays locked", async () => {
    const before = await person(false), c = await person();
    expect([await communityAccess(db, before), await communityAccess(db, c)]).toEqual(["locked", "free"]);
    expect((await communityLock(db, before, "Chat")).lock?.body.code).toBe("free_pack_required");
    expect(await communityLock(db, c, "Chat")).toEqual({ lock: null, gapMs: FREE_CHAT_GAP_MS });
    process.env.SITE_FREE_CHAT = "staff"; expect(await communityAccess(db, c)).toBe("locked");
    expect((await communityLock(db, c, "Chat")).lock?.body.code).toBe("topup_required");
    process.env.SITE_FREE_CHAT = "on"; await pay(c.id, 1000);
    expect(await communityAccess(db, c)).toBe("full");
    expect((await communityLock(db, c, "Chat")).gapMs).toBeUndefined();
  });
});
