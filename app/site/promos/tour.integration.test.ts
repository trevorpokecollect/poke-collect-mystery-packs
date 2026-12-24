// New-collector tour (Dec 23 2026): the last step's totals must be what the payment credits, to the Cardbit. Each case reads
// the tour, then pays that amount through the same function that credits a live payment, and compares.
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { balanceOf } from "../core/ledger.server";
import { clearEventCache } from "../engage/events.server";
import { REFERRAL_TERMS } from "../engage/referrals.server";
import { handleCoinflowEvent, topupPackage } from "../payments/coinflow.server";
import { FIRST_DOUBLE_CODE, _resetDouble } from "./first-double.server";
import { savePromo } from "./promo-codes.server";
import { confirmSms, joinEmail, requestSms } from "./promos.server";
import { TOUR_REWARD_BITS } from "./buyer-offers";
import { TOUR_AMOUNTS, TOUR_STEPS, grantTourReward, opensWith, quoteFirstTopup, recordTour, remindTour, tourData, tourPrompt, tourState } from "./tour.server";
import { topupEventBonus } from "./topup-event.server";
import { FREE_CHAT_GAP_MS, clawUnlocks, communityAccess, communityLock } from "./unlock.server";
import { heldView, unlockedWindowView } from "./unlocked-window.server";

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
});

describe("what a total opens", () => {
  const packs = [["pixel", 400], ["mystery", 1000], ["gold", 3500]].map(([id, bits]) => ({ id: String(id), bits: Number(bits), left: 100 }));
  it("Mystery Packs whenever it covers two", () => expect([2000, 5750, 11250].map((t) => opensWith(t, packs))).toEqual([{ id: "mystery", count: 2 }, { id: "mystery", count: 5 }, { id: "mystery", count: 11 }]));
  it("smaller packs, or a pack with enough left", () => {
    expect(opensWith(1450, packs)).toEqual({ id: "pixel", count: 3 });
    expect(opensWith(11250, packs.map((p) => ({ ...p, left: p.id === "mystery" ? 5 : 100 })))).toEqual({ id: "gold", count: 3 });
    expect(opensWith(100, packs)).toBeNull();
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
    await db.appValue.deleteMany({ where: { key: { startsWith: "site-tour:" } } });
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
    for (const k of ["SITE_FIRST_TOPUP_CAP", "SITE_FIRST_TOPUP_HOURS", "SITE_FIRST_TOPUP_FROM", "SITE_FIRST_TOPUP_PCT", "SITE_ROUND_TWO", "SITE_TOUR_REWARD"]) delete process.env[k];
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
