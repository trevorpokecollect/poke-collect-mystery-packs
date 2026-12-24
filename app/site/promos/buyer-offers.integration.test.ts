// Two-Pack Offer and Round Two Bonus (Dec 23 2026): who gets them, what they pay, and that customers see nothing in the
// staff preview.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { balanceOf } from "../core/ledger.server";
import { withSeasonCopy } from "../core/season.server";
import { siteFacts } from "../help/facts.server";
import { knowledge } from "../help/knowledge.server";
import { handleCoinflowEvent, topupPackage } from "../payments/coinflow.server";
import { topupCreditedBits } from "../payments/topup-credit.server";
import { hasOffer, inOfferHalf, offerCopyOn, offerMode, offerPreview, previewOffers, roundTwoBackDates, roundTwoBackWindow, twoPackBits, withOfferCopy } from "./buyer-offers";
import { selfExclude, setLimit, startCoolOff } from "../play/limits.server";
import { ROUND_TWO_KEY, roundTwoOffer } from "./round-two.server";
import { TWO_PACK_KEY } from "./two-pack.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const H = 3600_000;
const read = (name: string) => readFileSync(new URL(`../partials/${name}.html`, import.meta.url), "utf8");

describe("switches", () => {
  const staff = { id: "s", email: "someone@cardbit.com" }, customer = { id: "c", email: "someone@shopper.test" };
  it("defaults to staff accounts only; off is off for staff too", () => {
    for (const offer of ["two-pack", "round-two"] as const) {
      expect([offerMode(offer, {}), hasOffer(offer, staff, {}), hasOffer(offer, customer, {}), hasOffer(offer, null, {})]).toEqual(["staff", true, false, false]);
    }
    const env = { SITE_TWO_PACK_OFFER: "off", SITE_ROUND_TWO: "on" };
    expect([hasOffer("two-pack", staff, env), hasOffer("round-two", customer, env), offerMode("two-pack", { SITE_TWO_PACK_OFFER: "yes" })]).toEqual([false, true, "staff"]);
  });
  it("half: a fixed, even split that differs between the two offers, staff always in", () => {
    const env = { SITE_TWO_PACK_OFFER: "half", SITE_ROUND_TWO: "half" };
    const ids = Array.from({ length: 4000 }, (_, i) => `cust_${i}`);
    const a = ids.map((id) => inOfferHalf("two-pack", id)), b = ids.map((id) => inOfferHalf("round-two", id));
    const share = (x: boolean[]) => x.filter(Boolean).length / x.length;
    expect(Math.abs(share(a) - 0.5)).toBeLessThan(0.04);
    expect(Math.abs(share(b) - 0.5)).toBeLessThan(0.04);
    expect(Math.abs(share(a.map((v, i) => v === b[i])) - 0.5)).toBeLessThan(0.04);
    expect(ids.map((id) => hasOffer("two-pack", { id, email: "x@shopper.test" }, env))).toEqual(a);
    expect(hasOffer("two-pack", staff, env) && hasOffer("round-two", staff, env)).toBe(true);
  });
  it("help copy: hidden in the staff preview, shown from half on", () => {
    for (const f of ["how-it-works", "policies"]) {
      expect(withOfferCopy(read(f), () => false)).not.toMatch(/two-pack|Round Two|Opens Two Packs/i);
      const shown = withOfferCopy(read(f), () => true);
      expect(shown).toMatch(/Opens Two Packs/);
      expect(shown).toMatch(/Round Two Bonus/);
      expect(shown).not.toMatch(/<!--(two-pack|round-two)|\[OFFER_/);
    }
    expect([withSeasonCopy(read("policies"), true), siteFacts(true), knowledge()].filter((t) => /New Collector Bonus|Round Two Bonus/.test(t))).toEqual([]);
    const prev = { ...process.env };
    process.env.SITE_TWO_PACK_OFFER = "half"; process.env.SITE_ROUND_TWO = "on";
    try {
      for (const t of [withSeasonCopy(read("policies"), true), siteFacts(true), knowledge()]) { expect(t).toMatch(/New Collector Bonus/); expect(t).toMatch(/Round Two Bonus/); }
    } finally { process.env = prev; }
  });
  it("tour copy: hidden until customers can get the tour, then the same amount everywhere", () => {
    expect([withSeasonCopy(read("how-it-works"), true), withSeasonCopy(read("policies"), true), siteFacts(true), knowledge()].filter((t) => /Tour Reward|Take the Tour|\[TOUR_BITS\]/.test(t))).toEqual([]);
    const prev = { ...process.env };
    process.env.SITE_TOUR = "on";
    try {
      expect(withSeasonCopy(read("how-it-works"), true)).toMatch(/Take the Tour.*500 bonus Cardbits/);
      expect(withSeasonCopy(read("policies"), true)).toMatch(/Tour Reward.*500 bonus Cardbits/);
      expect(siteFacts(true)).toMatch(/New-collector tour.*500 bonus Cardbits/);
      expect(knowledge()).toMatch(/Tour Reward/);
      process.env.SITE_TOUR_REWARD = "250";
      expect(withSeasonCopy(read("policies"), true)).toMatch(/earn 250 bonus Cardbits/);
    } finally { process.env = prev; }
  });
  it("pay-to-ship copy: hidden during the staff preview, then in How It Works, the Policies and Ask Latch", () => {
    const texts = () => [withSeasonCopy(read("how-it-works"), true), withSeasonCopy(read("policies"), true), siteFacts(true), knowledge()];
    for (const t of texts()) expect(t).not.toMatch(/Pay Postage|Or pay postage|carrier’s postage|<!--pay-ship/);
    const prev = { ...process.env };
    process.env.SITE_PAY_SHIP = "on";
    try {
      for (const t of texts()) { expect(t).toMatch(/postage/i); expect(t).toMatch(/adds? no fee/); expect(t).not.toMatch(/<!--pay-ship/); }
    } finally { process.env = prev; }
  });
  it("staff preview: only its own cookie, and it only changes the account as drawn", () => {
    expect([twoPackBits({}), twoPackBits({ SITE_TWO_PACK_BITS: "1300" }), twoPackBits({ SITE_TWO_PACK_BITS: "99999" })]).toEqual([300, 1300, 300]);
    // The first $10 line in the Buy window (SITE_BUY_LOOP): its own preview, gone when switched off, never in the others.
    expect(offerPreview("cb_offer=loop")).toBe("loop");
    expect(previewOffers({}, "loop", 0, {})).toMatchObject({ firstTopup: { pct: 20, loop: { cents: 1000, packs: 10 } } });
    for (const v of ["first", "tour", "double"] as const) expect(previewOffers({}, v, 0, {}).firstTopup).not.toHaveProperty("loop");
    expect(previewOffers({}, "loop", 0, { SITE_BUY_LOOP: "off" }).firstTopup).not.toHaveProperty("loop");
    expect(previewOffers({}, "first3", 0, {})).toMatchObject({ offerPreview: "first", firstTopup: { twoPackBits: 1300 } });
    expect([offerPreview("a=1; cb_offer=first"), offerPreview("cb_offer=second; b=2"), offerPreview("cb_offer=x"), offerPreview(null)]).toEqual(["first", "second", null, null]);
    const real = { id: "s", email: "a@cardbit.com", bits: 5000 };
    expect(previewOffers(real, "first", 0, {})).toMatchObject({ id: "s", bits: 0, offerPreview: "first", roundTwo: null, firstTopup: { pct: 20, lockedBits: 500, twoPackBits: 300 } });
    expect(previewOffers(real, "second", 0, {})).toMatchObject({ bits: 60, firstTopup: null, roundTwo: { bits: 1000, minDollars: 25, endsAt: new Date(69 * H).toISOString() } });
    expect(previewOffers(real, "second", 0, { SITE_ROUND_TWO: "off" }).roundTwo).toBeNull();
  });
  it("Round Two for past buyers: no start (or one without a time zone) means nobody has it and no copy shows", () => {
    for (const v of [undefined, "", "soon", "2026-12-28", "2026-12-28T17:00:00"]) expect(roundTwoBackWindow({ SITE_ROUND_TWO_BACK_FROM: v })).toBeNull();
    const env = { SITE_ROUND_TWO_BACK: "on", SITE_ROUND_TWO_BACK_FROM: "2026-12-28T17:00:00-06:00" };
    expect(roundTwoBackWindow(env)).toEqual({ startsAt: new Date("2026-12-28T23:00:00Z"), endsAt: new Date("2027-01-04T23:00:00Z") });
    expect(roundTwoBackDates(env)).toEqual({ from: "December 28, 2026, 5 PM CT", to: "January 4, 2027, 5 PM CT" });
    expect([offerMode("round-two-back", {}), offerCopyOn("round-two-back", env), offerCopyOn("round-two-back", { ...env, SITE_ROUND_TWO_BACK_FROM: "" }), offerCopyOn("round-two-back", { ...env, SITE_ROUND_TWO_BACK: "staff" })]).toEqual(["staff", true, false, false]);
    const texts = () => [withSeasonCopy(read("how-it-works"), true), withSeasonCopy(read("policies"), true), siteFacts(true), knowledge()];
    for (const t of texts()) expect(t).not.toMatch(/past buyers|\[BACK_/i);
    const prev = { ...process.env };
    Object.assign(process.env, env);
    try {
      for (const t of texts()) { expect(t).toMatch(/for past buyers/i); expect(t).toMatch(/January 4, 2027, 5 PM CT/); expect(t).not.toMatch(/\[BACK_|<!--round-two/); }
    } finally { process.env = prev; }
  });
  it("Round Two for past buyers: its own staff preview, with 7 days and the $25 button", () => {
    expect(offerPreview("a=1; cb_offer=back")).toBe("back");
    const p = previewOffers({ id: "s", bits: 5000 }, "back", 0, {});
    expect(p).toMatchObject({ offerPreview: "second", bits: 60, buy25: true, firstTopup: null, firstPack: null, roundTwo: { bits: 1000, minDollars: 25, endsAt: new Date(165 * H).toISOString() } });
    expect(previewOffers({}, "back", 0, { SITE_ROUND_TWO: "off" }).roundTwo).not.toBeNull();
    expect(previewOffers({}, "back", 0, { SITE_ROUND_TWO_BACK: "off" })).toMatchObject({ roundTwo: null, buy25: false });
  });
  it("free card message and Mail Day Hits first: staff only until switched on, and the preview shows no Two-Pack Offer", () => {
    const staff = { id: "s", email: "a@cardbit.com" }, buyer = { id: "c1", email: "someone@example.com" };
    for (const [offer, key] of [["keep-card", "SITE_KEEP_CARD"], ["hits-first", "SITE_HITS_FIRST"]] as const) {
      expect([hasOffer(offer, staff, {}), hasOffer(offer, buyer, {})]).toEqual([true, false]);
      expect([hasOffer(offer, buyer, { [key]: "on" }), hasOffer(offer, staff, { [key]: "off" })]).toEqual([true, false]);
    }
    expect([offerPreview("cb_offer=card"), offerPreview("cb_offer=cardlast"), offerPreview("cb_offer=cards")]).toEqual(["card", "cardlast", null]);
    const p = previewOffers({ id: "s", bits: 5000 }, "card", 0, {}) as { firstTopup: object };
    expect(p).toMatchObject({ bits: 0, offerPreview: "card", welcomeBuyback: { at: new Date(144 * H).toISOString(), cards: 1, keep: true } });
    expect(p.firstTopup).not.toHaveProperty("twoPackBits");
    expect(previewOffers({ id: "s" }, "cardlast", 0, {})).toMatchObject({ offerPreview: "card", welcomeBuyback: { at: new Date(36 * H).toISOString() } });
  });
});

describe.skipIf(!url)("payments", () => {
  let id = "", n = 0;
  const prev = { ...process.env };
  const wipe = async () => {
    await db.siteWebhookEvent.deleteMany();
    await db.siteTopup.deleteMany();
    await db.siteLedger.deleteMany();
    await db.siteWallet.deleteMany();
    await db.sitePlayControl.deleteMany();
    await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@offers.test" } } });
  };
  const person = async () => (await db.siteCustomer.create({ data: { email: `p${++n}-${Date.now()}@offers.test` } })).id;
  const topup = (customerId: string, bits: number, extra: Record<string, unknown> = {}) =>
    db.siteTopup.create({ data: { customerId, ...topupPackage(bits)!, billingState: "TX", billingZip: "75001", ...extra } });
  const send = (eventType: string, t: { id: string; customerId: string; cents: number }, pay: string) =>
    handleCoinflowEvent({ db }, { eventType, data: { id: pay, subtotal: { cents: t.cents, currency: "USD" }, webhookInfo: { topupId: t.id, customerId: t.customerId } } });
  const pay = async (customerId: string, bits: number, extra: Record<string, unknown> = {}) => {
    const t = await topup(customerId, bits, extra), before = await balanceOf(db, customerId);
    await send("Settled", t, `pay_${t.id}`);
    return { t, got: (await balanceOf(db, customerId)) - before };
  };
  const round = async (customerId: string, now?: Date) => roundTwoOffer(db, (await db.siteCustomer.findUniqueOrThrow({ where: { id: customerId } })), { now });
  beforeAll(() => { execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" }); });
  beforeEach(async () => {
    process.env = { ...prev, SITE_FIRST_TOPUP_BONUS: "on", SITE_TWO_PACK_OFFER: "on", SITE_ROUND_TWO: "on" };
    for (const k of ["SITE_FIRST_TOPUP_CAP", "SITE_FIRST_TOPUP_HOURS", "SITE_FIRST_TOPUP_FROM"]) delete process.env[k];
    await wipe();
    id = await person();
  });
  afterAll(async () => { process.env = prev; await wipe(); await db.$disconnect(); });

  it("staff mode pays customers nothing extra", async () => {
    delete process.env.SITE_TWO_PACK_OFFER; delete process.env.SITE_ROUND_TWO;
    expect((await pay(id, 1000)).got).toBe(1200);
    expect(await round(id)).toBeNull();
    expect((await pay(id, 5000)).got).toBe(5000);
  });

  it("first $10 = 1,000 + 200 + 300, once, never again on a replay; the receipt lists it", async () => {
    const { t, got } = await pay(id, 1000);
    expect(got).toBe(1500);
    expect(await send("Settled", t, `pay_${t.id}`)).toBe("replay");
    expect(await balanceOf(db, id)).toBe(1500);
    const credited = await topupCreditedBits(db, (await db.siteTopup.findUniqueOrThrow({ where: { id: t.id } })));
    expect([credited.bits, credited.extras.map((x) => [x.label, x.bits])]).toEqual([1500, [["First Top-Up Bonus", 200], ["New Collector Bonus", 300]]]);
    expect((await pay(id, 1000)).got).toBe(1000);
    expect(await db.siteLedger.count({ where: { idempotencyKey: { startsWith: TWO_PACK_KEY } } })).toBe(1);
  });

  it("still pays 300 when a 20% event replaces the first top-up bonus, so $10 still opens two packs", async () => {
    expect((await pay(id, 1000, { bonusBits: 200, eventBits: 200 })).got).toBe(1500);
  });

  it("a second account on the same card or device gets neither bonus", async () => {
    await pay(id, 1000, { cardFingerprint: "fp_1", deviceId: "dev_1" });
    const b = await person(), c = await person();
    expect((await pay(b, 1000, { cardFingerprint: "fp_1" })).got).toBe(1000);
    expect((await pay(c, 1000, { deviceId: "dev_1" })).got).toBe(1000);
  });

  it("a refund or chargeback of the first purchase takes the 300 back", async () => {
    for (const kind of ["Refund", "Card Payment Chargeback Opened"]) {
      const who = await person(), { t } = await pay(who, 1000);
      await send(kind, t, `pay_${t.id}`);
      expect([kind, await balanceOf(db, who)]).toEqual([kind, 0]);
      expect(await round(who)).toBeNull();
    }
  });

  it("Round Two: +1,000 on the first $25+ top-up within 72 hours; smaller ones don't use it up", async () => {
    const start = new Date(Date.now() - 10 * H);
    expect(await round(id)).toBeNull(); // nothing before the first purchase
    await pay(id, 1000, { createdAt: start });
    expect(await round(id)).toEqual({ bits: 1000, minDollars: 25, endsAt: new Date(start.getTime() + 72 * H).toISOString() });
    expect((await pay(id, 1000)).got).toBe(1000);
    expect((await pay(id, 2400)).got).toBe(2400);
    expect(await round(id)).not.toBeNull();
    expect((await pay(id, 2500)).got).toBe(3500);
    expect(await round(id)).toBeNull();
    expect((await pay(id, 5000)).got).toBe(5000);
    expect(await db.siteLedger.count({ where: { idempotencyKey: { startsWith: ROUND_TWO_KEY } } })).toBe(1);
  });

  it("the first purchase itself never earns Round Two, however large", async () => {
    expect((await pay(id, 5000)).got).toBe(5000 + 1000 + 300);
  });

  it("the 72 hours count to when the checkout started", async () => {
    await pay(id, 1000, { createdAt: new Date(Date.now() - 80 * H) });
    expect(await round(id)).toBeNull();
    expect((await pay(id, 2500)).got).toBe(2500);
    expect((await pay(id, 2500, { createdAt: new Date(Date.now() - 20 * H) })).got).toBe(3500);
  });

  it("adds to an event bonus; with a promo code the buyer gets the bigger of the two", async () => {
    await pay(id, 1000);
    expect((await pay(id, 2500, { bonusBits: 250, eventBits: 250 })).got).toBe(3750);
    const b = await person(), c = await person();
    await pay(b, 1000); await pay(c, 1000);
    expect((await pay(b, 2500, { bonusBits: 375, promoBits: 375 })).got).toBe(3500);
    expect((await pay(c, 10000, { bonusBits: 1500, promoBits: 1500 })).got).toBe(11500);
  });

  it("Round Two: one per card or device, and taken back with its payment", async () => {
    await pay(id, 1000, { cardFingerprint: "fp_a" });
    const { t, got } = await pay(id, 2500, { cardFingerprint: "fp_a" });
    expect(got).toBe(3500);
    const b = await person();
    await pay(b, 1000, { cardFingerprint: "fp_a" });
    expect(await round(b)).toBeNull();
    expect((await pay(b, 2500, { cardFingerprint: "fp_b", deviceId: null })).got).toBe(2500);
    const before = await balanceOf(db, id);
    await send("Refund", t, `pay_${t.id}`);
    expect(before - (await balanceOf(db, id))).toBe(3500);
    expect((await pay(id, 2500)).got).toBe(2500);
  });

  it("frozen accounts, gift cards and settling twice at once", async () => {
    await pay(id, 1000);
    await pay(id, 2500, { kind: "GIFT", giftToEmail: "x@offers.test" }).catch(() => null);
    expect(await round(id)).not.toBeNull();
    await db.siteCustomer.update({ where: { id }, data: { frozenAt: new Date() } });
    expect(await round(id)).toBeNull();
    await db.siteCustomer.update({ where: { id }, data: { frozenAt: null } });
    const [a, b] = [await topup(id, 2500), await topup(id, 2500)], before = await balanceOf(db, id);
    await Promise.allSettled([send("Settled", a, "pay_a"), send("Settled", b, "pay_b")]);
    for (const [t, p] of [[a, "pay_a"], [b, "pay_b"]] as const) await send("Settled", t, p).catch(() => null); // the processor retries a failed webhook
    expect((await balanceOf(db, id)) - before).toBe(2500 + 2500 + 1000);
  });

  // Past one-time buyers (Dec 24 2026): the 7 days started a day ago; everyone here first bought ten days ago unless stated.
  describe("Round Two for past one-time buyers", () => {
    const start = new Date(Math.floor(Date.now() / 1000) * 1000 - 24 * H), ends = new Date(start.getTime() + 7 * 24 * H), ago = (h: number) => ({ createdAt: new Date(Date.now() - h * H) });
    const offered = { bits: 1000, minDollars: 25, endsAt: ends.toISOString(), back: true };
    const open = (over: Record<string, string> = {}) => Object.assign(process.env, { SITE_ROUND_TWO: "staff", SITE_ROUND_TWO_BACK: "on", SITE_ROUND_TWO_BACK_FROM: start.toISOString(), ...over });
    const past = async (h = 240, extra: Record<string, unknown> = {}) => { const who = await person(); await pay(who, 1000, { ...ago(h), ...extra }); return who; };
    beforeEach(() => open());

    it("pays 1,000 once on a $25+ top-up; a smaller one doesn't use it up", async () => {
      const who = await past();
      expect(await round(who)).toEqual(offered);
      expect((await pay(who, 1000)).got).toBe(1000);
      expect(await round(who)).toEqual(offered);
      const { t, got } = await pay(who, 2500);
      expect(got).toBe(3500);
      expect((await topupCreditedBits(db, await db.siteTopup.findUniqueOrThrow({ where: { id: t.id } }))).extras.map((x) => [x.label, x.bits])).toEqual([["Round Two Bonus", 1000]]);
      expect(await send("Settled", t, `pay_${t.id}`)).toBe("replay");
      expect(await round(who)).toBeNull();
      expect((await pay(who, 5000)).got).toBe(5000);
    });

    it("customers get nothing in the staff preview, when off, or without a start", async () => {
      const who = await past();
      for (const over of [{ SITE_ROUND_TWO_BACK: "staff" }, { SITE_ROUND_TWO_BACK: "off" }, { SITE_ROUND_TWO_BACK_FROM: "" }] as Record<string, string>[]) {
        open(over);
        expect(await round(who)).toBeNull();
      }
      expect((await pay(who, 2500)).got).toBe(2500);
    });

    it("only accounts with exactly one purchase, over 72 hours old when it began", async () => {
      expect(await round(id)).toBeNull(); // never bought
      expect((await pay(id, 2500)).got).toBe(2500 + 500 + 300); // a first purchase now gets the first top-up offers, not this
      expect(await round(id)).toBeNull();
      const twice = await past(); await pay(twice, 1000, ago(200));
      expect(await round(twice)).toBeNull();
      expect([await round(await past(24 + 73)), await round(await past(24 + 71)), await round(await past(2))]).toEqual([offered, null, null]);
    });

    it("runs its 7 days: the checkout has to start in that time", async () => {
      const who = await past(), at = (d: Date) => round(who, d);
      expect([await at(new Date(start.getTime() - 1)), await at(start), await at(new Date(ends.getTime() - 1)), await at(ends)]).toEqual([null, offered, offered, null]);
      expect((await pay(who, 2500, { createdAt: new Date(start.getTime() - H) })).got).toBe(2500);
      const late = await past();
      open({ SITE_ROUND_TWO_BACK_FROM: new Date(Date.now() - 7 * 24 * H - H).toISOString() }); // ended an hour ago
      expect(await round(late)).toBeNull();
      expect((await pay(late, 2500)).got).toBe(2500);
      const paying = await past(300);
      expect((await pay(paying, 2500, ago(2))).got).toBe(3500); // started before the end, confirmed after it
    });

    it("leaves out anyone who ever set a limit, a cool-off or a self-exclusion, in both Round Two offers", async () => {
      const set: ((who: string) => Promise<unknown>)[] = [
        (who) => setLimit(db, who, "topup:week", 5000),
        (who) => setLimit(db, who, "spend:day", 1000),
        (who) => startCoolOff(db, who, 24, new Date(Date.now() - 90 * H)), // over by now
        (who) => selfExclude(db, who, 6, new Date(Date.now() - 400 * 24 * H)), // over by now
      ];
      for (const control of set) {
        const who = await past();
        expect(await round(who)).toEqual(offered);
        await control(who);
        expect(await round(who)).toBeNull();
        expect((await pay(who, 2500, { createdAt: new Date(Date.now() + 1000) })).got).toBe(2500);
        open({ SITE_ROUND_TWO: "on" });
        const recent = await person(); await pay(recent, 1000);
        expect(await round(recent)).not.toBeNull();
        await control(recent);
        expect(await round(recent)).toBeNull();
        open();
      }
    });

    it("a limit set after the checkout started doesn't take away the bonus that checkout showed", async () => {
      const who = await past(), t = await topup(who, 2500, ago(0.2)), before = await balanceOf(db, who);
      await setLimit(db, who, "topup:week", 5000);
      await send("Settled", t, "pay_late");
      expect((await balanceOf(db, who)) - before).toBe(3500);
    });

    it("once per person across both offers, cards and devices; a refund or chargeback takes it back for good", async () => {
      for (const kind of ["Refund", "Card Payment Chargeback Opened"]) {
        const who = await past(240, { cardFingerprint: `fp_${kind}` }), twin = await past(240, { deviceId: `dev_${kind}` });
        const { t, got } = await pay(who, 2500, { cardFingerprint: `fp_${kind}`, deviceId: `dev_${kind}` });
        expect(got).toBe(3500);
        expect(await round(twin)).toBeNull();
        expect((await pay(twin, 2500)).got).toBe(2500);
        const before = await balanceOf(db, who);
        await send(kind, t, `pay_${t.id}`);
        expect(before - (await balanceOf(db, who))).toBe(3500);
        expect(await round(who)).toBeNull();
      }
      open({ SITE_ROUND_TWO: "on" });
      const early = await past(); // earned the 72-hour bonus back then: never a second one
      await pay(early, 2500, ago(200));
      expect(await db.siteLedger.count({ where: { idempotencyKey: ROUND_TWO_KEY + early } })).toBe(1);
      expect(await round(early)).toBeNull();
    });

    it("an earlier refund, a frozen account and a promo code follow the Round Two rules", async () => {
      const refunded = await past(); const { t } = await pay(refunded, 1000, ago(230));
      await send("Refund", t, `pay_${t.id}`);
      expect(await round(refunded)).toBeNull();
      const frozen = await past();
      await db.siteCustomer.update({ where: { id: frozen }, data: { frozenAt: new Date() } });
      expect(await round(frozen)).toBeNull();
      expect((await pay(await past(), 2500, { bonusBits: 375, promoBits: 375 })).got).toBe(3500);
      expect((await pay(await past(), 2500, { bonusBits: 250, eventBits: 250 })).got).toBe(3750);
    });

    it("two $25 payments settling at once pay one bonus", async () => {
      const who = await past(), [a, b] = [await topup(who, 2500), await topup(who, 2500)], before = await balanceOf(db, who);
      await Promise.allSettled([send("Settled", a, "pay_x"), send("Settled", b, "pay_y")]);
      for (const [t, p] of [[a, "pay_x"], [b, "pay_y"]] as const) await send("Settled", t, p).catch(() => null);
      expect((await balanceOf(db, who)) - before).toBe(2500 + 2500 + 1000);
    });
  });
});
