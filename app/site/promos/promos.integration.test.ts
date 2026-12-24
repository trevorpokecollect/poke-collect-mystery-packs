import { siteRates } from "../../giveaway/site-rates.server";
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { balanceOf } from "../core/ledger.server";
import { activeRound, enterOrBonus } from "../../giveaway/entries.server";
import { customerView } from "../../giveaway/service.server";
import {
  giveawaySignedUp,
  SITE_GIVEAWAY_SHOP as shop, confirmSms, joinEmail, leave, PromoError, requestSms, setSiteGiveaway,
  settleDueSiteRounds, settleWelcome, siteFundEntries, subscribedToEmail, usPhone, voidSiteFundEntries, welcomeView,
} from "./promos.server";
import { promoIneligibleEmail } from "../shipping/staff.server";
import { signupLockedBits } from "./signup-lock.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const wipe = async () => {
  await db.siteMarketing.deleteMany();
  await db.siteLedger.deleteMany();
  await db.siteWallet.deleteMany();
  for (const t of [db.cardbitGiveawayEvent, db.cardbitGiveawayRound, db.cardbitGiveawayPerson, db.cardbitGiveawayAudit, db.cardbitGiveawayConfig] as unknown as { deleteMany: (a: unknown) => Promise<unknown> }[])
    await t.deleteMany({ where: { shop } });
  await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@promo.test" } } });
};

describe("promoIneligibleEmail", () => {
  it("treats SITE_STAFF_EMAILS and company domains as staff", () => {
    const env = { SITE_STAFF_EMAILS: "Helper@Gmail.com" } as NodeJS.ProcessEnv;
    expect(promoIneligibleEmail("helper@gmail.com", env)).toBe(true);
    expect(promoIneligibleEmail("trevor+test@poke-collect.com", env)).toBe(true);
    expect(promoIneligibleEmail("Support@Cardbit.com", env)).toBe(true);
    expect(promoIneligibleEmail("fan@notcardbit.com", env)).toBe(false);
    expect(promoIneligibleEmail("fan@gmail.com", env)).toBe(false);
    expect(promoIneligibleEmail(null, env)).toBe(false);
  });
});

describe("usPhone", () => {
  it("accepts 10-digit US mobiles only", () => {
    expect(usPhone("(256) 555-0123")).toBe("+12565550123");
    expect(usPhone("1-256-555-0123")).toBe("+12565550123");
    expect(usPhone("123")).toBeNull();
    expect(usPhone("056-555-0123")).toBeNull();
  });
});

describe.skipIf(!url)("site promos", () => {
  let a: Awaited<ReturnType<typeof db.siteCustomer.create>>, b: typeof a;
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
    process.env.CARDBIT_SITE_WELCOME = "on";
  });
  beforeEach(async () => {
    await wipe();
    a = await db.siteCustomer.create({ data: { email: "a@promo.test", name: "Ann A" } });
    b = await db.siteCustomer.create({ data: { email: "b@promo.test", name: "Bo B" } });
  });
  afterAll(async () => {
    await wipe();
    await db.$disconnect();
  });

  it("credits 200 for email once, even after leaving and rejoining", async () => {
    await expect(joinEmail(db, a, false)).rejects.toBeInstanceOf(PromoError);
    expect((await joinEmail(db, a, true)).credited).toBe(200);
    await leave(db, a, "email");
    expect(await subscribedToEmail(db, a.id)).toBe(false);
    expect((await joinEmail(db, a, true)).credited).toBe(0);
    expect(await subscribedToEmail(db, a.id)).toBe(true);
    expect(await balanceOf(db, a.id)).toBe(200);
    const view = await welcomeView(db, a);
    expect(view).toMatchObject({ email: { status: "subscribed" }, sms: { status: null } });
  });

  it("pays the 300 for texts once the number is confirmed (Dec 10 2026), once, one account per number", async () => {
    expect(await requestSms(db, a, "256-555-0123", true)).toMatchObject({ credited: 0, confirmToEarn: 300 });
    expect(await balanceOf(db, a.id)).toBe(0);
    expect((await welcomeView(db, a)).sms).toMatchObject({ status: "pending", last4: "0123", awardedAt: null, confirmToEarn: true });
    expect((await requestSms(db, a, "2565550123", true)).credited).toBe(0); // asking again pays nothing
    await expect(requestSms(db, b, "2565550123", true)).rejects.toThrow(/Another Cardbit Account/);
    expect((await confirmSms(db, a.id, "+12565550199")).credited).toBe(0); // wrong number
    expect((await confirmSms(db, a.id, "+12565550123")).credited).toBe(300); // replied Y
    expect((await confirmSms(db, a.id, "+12565550123")).credited).toBe(0); // only once
    expect(await balanceOf(db, a.id)).toBe(300);
    await expect(requestSms(db, a, "2565550177", true)).rejects.toThrow(/Already Has a Text Alerts Number/);
    await leave(db, a, "sms");
    expect((await requestSms(db, a, "2565550123", true)).credited).toBe(0); // rejoining pays nothing
    expect((await welcomeView(db, a)).sms).toMatchObject({ awardedAt: expect.any(String), confirmToEarn: false });
  });

  it("a number entered in the last 10 minutes counts toward the first top-up, shown and paid alike, and never twice (Dec 24 2026)", async () => {
    const lock = process.env.SITE_SIGNUP_LOCK;
    process.env.SITE_SIGNUP_LOCK = "on";
    try {
      await requestSms(db, a, "256-555-0125", true);
      expect(await signupLockedBits(db, a)).toBe(300);
      await db.siteMarketing.update({ where: { customerId: a.id }, data: { smsRequestedAt: new Date(Date.now() - 11 * 60_000) } });
      expect(await signupLockedBits(db, a)).toBe(0); // the number never reached the text list
      expect((await db.$transaction((tx) => settleWelcome(tx, a.id, "t0"))).credited).toBe(0);
      await db.siteMarketing.update({ where: { customerId: a.id }, data: { smsRequestedAt: new Date() } });
      expect((await db.$transaction((tx) => settleWelcome(tx, a.id, "t1"))).credited).toBe(300);
      expect((await confirmSms(db, a.id, "+12565550125")).credited).toBe(0);
      expect(await balanceOf(db, a.id)).toBe(300);
      expect(await signupLockedBits(db, a)).toBe(0);
    } finally {
      if (lock === undefined) delete process.env.SITE_SIGNUP_LOCK;
      else process.env.SITE_SIGNUP_LOCK = lock;
    }
  });

  it("SITE_SMS_PAY_ON=consent pays the 300 when the number is entered (Dec 3 2026 rule)", async () => {
    process.env.SITE_SMS_PAY_ON = "consent";
    try {
      expect((await requestSms(db, a, "256-555-0124", true)).credited).toBe(300);
      expect((await confirmSms(db, a.id, "+12565550124")).credited).toBe(0); // already paid on consent
      expect(await balanceOf(db, a.id)).toBe(300);
    } finally {
      delete process.env.SITE_SMS_PAY_ON;
    }
  });

  it("online giveaway entry needs email news AND text alerts (Dec 6 2026); an opt-out ends it", async () => {
    expect(await giveawaySignedUp(db, a.id)).toBe(false);
    await joinEmail(db, a, true);
    expect(await giveawaySignedUp(db, a.id)).toBe(false);
    await requestSms(db, a, "(205) 555-0181", true);
    expect(await giveawaySignedUp(db, a.id)).toBe(true);
    await db.siteMarketing.update({ where: { customerId: a.id }, data: { smsOptOutAt: new Date(Date.now() + 1000) } });
    expect(await giveawaySignedUp(db, a.id)).toBe(false);
  });

  it("runs its own drawing: requires email + Whatnot, pays the winner's site wallet", async () => {
    await expect(enterOrBonus(db, a.id, { intent: "whatnot", adult: true, region: "TX", username: "wn_" + a.id.slice(-12) }, shop)).rejects.toThrow(/paused/);
    await setSiteGiveaway(db, "test", { enabled: true, rulesUrl: "https://cardbit.com/official-rules", freeInstructions: "Mail a postcard." });
    for (const c of [a, b]) {
      await enterOrBonus(db, c.id, { intent: "whatnot", adult: true, region: "TX", username: "wn_" + c.id.slice(-12) }, shop);
      await enterOrBonus(db, c.id, { intent: "enter" }, shop);
    }
    await joinEmail(db, a, true); // b never subscribes, so only a is eligible
    const view = await customerView(db, a.id, true, shop);
    expect(view).toMatchObject({ enabled: true, entered: true, whatnotDone: true });
    expect(await db.cardbitGiveawayEvent.count({ where: { shop: "hhuuev-81.myshopify.com", customerId: a.id } })).toBe(0);
    const round = await activeRound(db as never, new Date(), shop);
    await db.cardbitGiveawayRound.update({ where: { shop_day: { shop, day: round.day } }, data: { closesAt: new Date(Date.now() - 1000) } });
    expect(await settleDueSiteRounds(db)).toBe(1);
    const closed = await db.cardbitGiveawayRound.findUniqueOrThrow({ where: { shop_day: { shop, day: round.day } } });
    expect(closed.winnerId).toBe(a.id);
    expect(closed.participantCount).toBe(1);
    expect(await balanceOf(db, a.id)).toBe(200 + 10000);
    expect(await settleDueSiteRounds(db)).toBe(0);
  });

  it("lets staff enter to test but never draws them (Official Rules A3)", async () => {
    process.env.SITE_STAFF_EMAILS = "a@promo.test";
    try {
      await setSiteGiveaway(db, "test", { enabled: true, rulesUrl: "https://cardbit.com/official-rules", freeInstructions: "Mail a postcard." });
      for (const c of [a, b]) {
        await enterOrBonus(db, c.id, { intent: "whatnot", adult: true, region: "TX", username: "wn_" + c.id.slice(-12) }, shop);
        await enterOrBonus(db, c.id, { intent: "enter" }, shop);
        await joinEmail(db, c, true);
      }
      expect(await customerView(db, a.id, true, shop)).toMatchObject({ entered: true }); // staff entry is recorded
      const round = await activeRound(db as never, new Date(), shop);
      await db.cardbitGiveawayRound.update({ where: { shop_day: { shop, day: round.day } }, data: { closesAt: new Date(Date.now() - 1000) } });
      expect(await settleDueSiteRounds(db)).toBe(1);
      const closed = await db.cardbitGiveawayRound.findUniqueOrThrow({ where: { shop_day: { shop, day: round.day } } });
      expect(closed.winnerId).toBe(b.id);
      expect(closed.participantCount).toBe(1);
      expect(await balanceOf(db, a.id)).toBe(200);
    } finally {
      delete process.env.SITE_STAFF_EMAILS;
    }
  });

  it("adds the period's entries per 100 paid Cardbits only while entries are open, and voids them on refund", async () => {
    await db.$transaction((tx) => siteFundEntries(tx, a.id, "t-closed", 1000));
    expect(await db.cardbitGiveawayEvent.count({ where: { shop } })).toBe(0);
    await setSiteGiveaway(db, "test", { enabled: true, rulesUrl: "https://cardbit.com/official-rules", freeInstructions: "Mail a postcard." });
    await db.$transaction((tx) => siteFundEntries(tx, a.id, "t1", 1050));
    await db.$transaction((tx) => siteFundEntries(tx, a.id, "t1", 1050));
    const e = await db.cardbitGiveawayEvent.findUniqueOrThrow({ where: { shop_key: { shop, key: "fund:t1" } } });
    expect(e).toMatchObject({ kind: "purchase", entries: 10 * siteRates(e.day).paidPer100, voided: false });
    await db.$transaction((tx) => voidSiteFundEntries(tx, "t1"));
    expect((await db.cardbitGiveawayEvent.findUniqueOrThrow({ where: { id: e.id } })).voided).toBe(true);
  });
});
