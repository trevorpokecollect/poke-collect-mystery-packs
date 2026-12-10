import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { balanceOf } from "../core/ledger.server";
import { handleCoinflowEvent, topupPackage } from "../payments/coinflow.server";
import { confirmSms, joinEmail, requestSms } from "../promos/promos.server";
import { upsertCustomer } from "../core/auth.server";
import { FOUNDING_TAG, backfillFounding, backfillFoundingStarter, foundingView, joinWaitlist, waitlistList, WaitlistError } from "./waitlist.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const wipe = async () => {
  await db.siteWaitlist.deleteMany();
  await db.siteMarketing.deleteMany();
  await db.siteLedger.deleteMany();
  await db.siteWallet.deleteMany();
  await db.cardbitGiveawayEvent.deleteMany({ where: { shop: "cardbit-site" } });
  await db.siteTopup.deleteMany();
  await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@wl.test" } } });
  await db.siteCustomer.deleteMany({ where: { email: { contains: "founder" } } });
};
const consent = { emailConsent: true };

describe.skipIf(!url)("waitlist signups", () => {
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(wipe);
  afterAll(async () => {
    await wipe();
    await db.$disconnect();
  });

  it("needs email consent and a real inbox", async () => {
    await expect(joinWaitlist(db, { email: "a@wl.test" })).rejects.toBeInstanceOf(WaitlistError);
    await expect(joinWaitlist(db, { email: "a@mailinator.com", ...consent })).rejects.toThrow(/Permanent/);
    await expect(joinWaitlist(db, { email: "a@wl.test", phone: "2565550100", ...consent })).rejects.toThrow(/Text Alerts Box/);
    expect((await joinWaitlist(db, { email: "a@wl.test", ...consent })).status).toBe("joined");
  });

  it("one spot per Gmail address, however it's written", async () => {
    expect((await joinWaitlist(db, { email: "ash.ketchum@gmail.com", ...consent })).status).toBe("joined");
    expect((await joinWaitlist(db, { email: "AshKetchum+2@gmail.com", ...consent })).status).toBe("already");
    expect(await db.siteWaitlist.count()).toBe(1);
  });

  it("adds a phone later; a phone already on the list saves the email only", async () => {
    await joinWaitlist(db, { email: "a@wl.test", ...consent });
    expect(await joinWaitlist(db, { email: "a@wl.test", phone: "(256) 555-0100", smsConsent: true, ...consent })).toMatchObject({ status: "updated", phoneSaved: true });
    const r = await joinWaitlist(db, { email: "b@wl.test", phone: "2565550100", smsConsent: true, ...consent });
    expect(r).toMatchObject({ status: "joined", phoneSaved: false, phoneTaken: true });
  });

  it("drops honeypot bots silently and caps signups per network", async () => {
    expect((await joinWaitlist(db, { email: "bot@wl.test", company: "Acme", ...consent })).status).toBe("joined");
    expect(await db.siteWaitlist.count()).toBe(0);
    for (let i = 0; i < 5; i++) await joinWaitlist(db, { email: `p${i}@wl.test`, ...consent }, { ip: "9.9.9.9" });
    await expect(joinWaitlist(db, { email: "p6@wl.test", ...consent }, { ip: "9.9.9.9" })).rejects.toMatchObject({ status: 429 });
  });

  it("handles a double tap without a second row", async () => {
    const both = await Promise.all([joinWaitlist(db, { email: "tap@wl.test", ...consent }), joinWaitlist(db, { email: "tap@wl.test", ...consent })]);
    expect(both.map((r) => r.status).sort()).toEqual(["already", "joined"]);
    expect(await db.siteWaitlist.count()).toBe(1);
  });
});

describe.skipIf(!url)("Founding Collector bonus", () => {
  beforeAll(() => {
    process.env.CARDBIT_SITE_WELCOME = "on";
  });
  beforeEach(wipe);

  const topup = async (customerId: string, amount = 1000, pay = "pay_" + Math.random().toString(36).slice(2)) => {
    const t = await db.siteTopup.create({ data: { customerId, ...topupPackage(amount)!, billingState: "TX", billingZip: "75001" } });
    const r = await handleCoinflowEvent({ db }, { eventType: "Settled", data: { id: pay, subtotal: { cents: t.cents, currency: "USD" }, webhookInfo: { topupId: t.id, customerId } } });
    expect(r).toBe("credited");
    return { t, pay };
  };
  const bonusTotal = async (customerId: string) =>
    (await db.siteLedger.findMany({ where: { customerId, kind: "BONUS" } })).reduce((n, r) => n + r.delta, 0);

  it("pays nothing before a top-up, then 1,000 in total with Welcome Rewards counted", async () => {
    await joinWaitlist(db, { email: "Founder.One+wl@gmail.com", phone: "2565550111", smsConsent: true, ...consent });
    const c = await db.siteCustomer.create({ data: { email: "founderone@gmail.com" } });
    await joinEmail(db, c, true); // regular Welcome Rewards: 200
    expect((await requestSms(db, c, "2565550111", true)).credited).toBe(0); // paid once the number confirms (Dec 10 2026)
    expect((await confirmSms(db, c.id, "+12565550111")).credited).toBe(300); // no top-up yet: only the regular 300
    expect(await bonusTotal(c.id)).toBe(500);

    await topup(c.id, 1000);
    expect(await bonusTotal(c.id)).toBe(1000); // founding tops it up to 1,000
    expect(await balanceOf(db, c.id)).toBe(1000 + 1000);
    expect((await db.siteCustomer.findUniqueOrThrow({ where: { id: c.id } })).tags).toContain(FOUNDING_TAG);
    expect(await foundingView(db, c)).toMatchObject({ emailCredited: true, smsCredited: true });

    await topup(c.id, 1000); // a second top-up pays nothing more
    expect(await bonusTotal(c.id)).toBe(1000);
  });

  it("text part arrives when the number confirms after the first top-up", async () => {
    await joinWaitlist(db, { email: "founder2@wl.test", ...consent });
    const c = await db.siteCustomer.create({ data: { email: "founder2@wl.test" } });
    await topup(c.id, 1000);
    expect(await bonusTotal(c.id)).toBe(400);
    expect((await requestSms(db, c, "2565550122", true)).credited).toBe(0); // paid once the number confirms (Dec 10 2026)
    expect((await confirmSms(db, c.id, "+12565550122")).credited).toBe(600); // regular 300 + 300 founding once it confirms
    expect(await bonusTotal(c.id)).toBe(1000);
  });

  it("a waitlist phone earns the 600 with the first top-up, no confirmation needed (Dec 3 2026)", async () => {
    await joinWaitlist(db, { email: "founder6@wl.test", phone: "2565550166", smsConsent: true, ...consent });
    const c = await upsertCustomer(db, { email: "founder6@wl.test", method: "email" });
    await topup(c.id, 1000);
    expect(await bonusTotal(c.id)).toBe(1000);
    expect(await foundingView(db, c)).toMatchObject({ emailCredited: true, smsCredited: true });
    expect((await confirmSms(db, c.id, "+12565550166")).credited).toBe(0); // confirming later adds nothing more
    expect(await bonusTotal(c.id)).toBe(1000);
  });

  it("backfill pays the text bonus once to founders who topped up before the change", async () => {
    await joinWaitlist(db, { email: "founder7@wl.test", phone: "2565550177", smsConsent: true, ...consent });
    const c = await upsertCustomer(db, { email: "founder7@wl.test", method: "email" });
    // Before the Dec 5 founding starter nothing was paid at sign-up: undo it to recreate that state.
    await db.siteLedger.deleteMany({ where: { customerId: c.id, idempotencyKey: { startsWith: "welcome:" } } });
    await db.siteWallet.update({ where: { customerId: c.id }, data: { balance: 0 } });
    await topup(c.id, 1000);
    // Before the change only the email part was paid: undo the text part to recreate that state.
    await db.siteLedger.deleteMany({ where: { customerId: c.id, idempotencyKey: "founding:sms-phone:+12565550177" } });
    await db.siteWallet.update({ where: { customerId: c.id }, data: { balance: 1400 } });
    await db.siteWaitlist.updateMany({ where: { customerId: c.id }, data: { smsBonusAt: null } });
    const none = await db.siteCustomer.create({ data: { email: "founder8@wl.test" } }); // claimed nothing, no top-up
    await joinWaitlist(db, { email: "founder8@wl.test", phone: "2565550188", smsConsent: true, ...consent });
    expect(await backfillFounding(db)).toEqual({ credited: 600, accounts: 1 });
    expect(await balanceOf(db, c.id)).toBe(2000);
    expect(await backfillFounding(db)).toEqual({ credited: 0, accounts: 0 });
    expect(await bonusTotal(none.id)).toBe(0);
  });

  it("only the first account for a waitlist email can claim", async () => {
    await joinWaitlist(db, { email: "founder.three@gmail.com", ...consent });
    const a = await db.siteCustomer.create({ data: { email: "founder.three@gmail.com" } });
    const b = await db.siteCustomer.create({ data: { email: "founderthree@gmail.com" } });
    await topup(a.id, 1000);
    await topup(b.id, 1000);
    expect(await bonusTotal(a.id)).toBe(400);
    expect(await bonusTotal(b.id)).toBe(0);
    expect(await foundingView(db, b)).toBeNull();
  });

  it("a new account adopts the waitlist spot: badge, email consent, pending phone", async () => {
    await joinWaitlist(db, { email: "founder5@wl.test", phone: "2565550155", smsConsent: true, ...consent });
    const c = await upsertCustomer(db, { email: "founder5@wl.test", method: "email" });
    expect((await db.siteCustomer.findUniqueOrThrow({ where: { id: c.id } })).tags).toContain(FOUNDING_TAG);
    const m = await db.siteMarketing.findUniqueOrThrow({ where: { customerId: c.id } });
    expect(m).toMatchObject({ smsPhone: "+12565550155", smsSource: "waitlist", smsConfirmedAt: null, emailSource: "waitlist" });
    expect(await bonusTotal(c.id)).toBe(500); // founding starter (Dec 5 2026): Welcome Rewards 200 + 300; the rest waits for a top-up
    expect((await confirmSms(db, c.id, "+12565550155")).credited).toBe(0); // the 300 is already paid
    await topup(c.id, 1000);
    expect(await bonusTotal(c.id)).toBe(1000);
    expect((await joinEmail(db, c, true)).credited).toBe(0); // no extra 200 after the founding email bonus
    expect(await bonusTotal(c.id)).toBe(1000);
  });

  it("founding starter: 200 + 300 at sign-up, the rest of the 1,000 with the first top-up", async () => {
    {
      await joinWaitlist(db, { email: "founder6@wl.test", phone: "2565550166", smsConsent: true, ...consent });
      const c = await upsertCustomer(db, { email: "founder6@wl.test", method: "google" });
      expect(await balanceOf(db, c.id)).toBe(500);
      expect(await foundingView(db, c)).toMatchObject({ locked: 500, toppedUp: false });
      expect((await joinEmail(db, c, true)).credited).toBe(0); // same ledger key: never a second 200
      await topup(c.id, 1000);
      expect(await bonusTotal(c.id)).toBe(1000); // 500 starter + 500 founding, never more
      expect(await foundingView(db, c)).toMatchObject({ locked: 0, toppedUp: true });
      // Email-only founder gets 200 now, 200 later.
      await joinWaitlist(db, { email: "founder7@wl.test", ...consent });
      const d = await upsertCustomer(db, { email: "founder7@wl.test", method: "email" });
      expect(await balanceOf(db, d.id)).toBe(200);
      expect(await foundingView(db, d)).toMatchObject({ locked: 200 });
    }
  });

  it("starter backfill pays earlier founders once, only when switched on, never after a top-up", async () => {
    await joinWaitlist(db, { email: "founder8@wl.test", phone: "2565550188", smsConsent: true, ...consent });
    await joinWaitlist(db, { email: "founder9@wl.test", ...consent });
    delete process.env.CARDBIT_SITE_WELCOME; // sign-ups from before the starter existed
    const a = await upsertCustomer(db, { email: "founder8@wl.test", method: "email" }); // welcome off: 0 at sign-up
    const b = await upsertCustomer(db, { email: "founder9@wl.test", method: "email" });
    await topup(b.id, 1000); // b already has the full founding bonus
    expect(await balanceOf(db, a.id)).toBe(0);
    const env = { CARDBIT_SITE_WELCOME: "on", SITE_FOUNDING_STARTER_BACKFILL: "on" } as NodeJS.ProcessEnv;
    expect(await backfillFoundingStarter(db, { CARDBIT_SITE_WELCOME: "on" } as NodeJS.ProcessEnv)).toEqual({ credited: 0, accounts: 0 });
    process.env.CARDBIT_SITE_WELCOME = "on";
    expect(await backfillFoundingStarter(db, env)).toEqual({ credited: 500, accounts: 1 });
    expect(await backfillFoundingStarter(db, env)).toEqual({ credited: 0, accounts: 0 });
    expect(await balanceOf(db, a.id)).toBe(500);
    expect(await bonusTotal(b.id)).toBe(400);
  });

  it("people who never joined the waitlist get nothing extra", async () => {
    const c = await db.siteCustomer.create({ data: { email: "stranger@wl.test" } });
    await topup(c.id, 1000);
    expect(await bonusTotal(c.id)).toBe(0);
  });

  it("a refunded first top-up takes the founding bonus back", async () => {
    await joinWaitlist(db, { email: "founder4@wl.test", ...consent });
    const c = await db.siteCustomer.create({ data: { email: "founder4@wl.test" } });
    const { pay } = await topup(c.id, 1000);
    expect(await balanceOf(db, c.id)).toBe(1400);
    const ev = { eventType: "Refund", data: { refundId: "ref_f4", paymentId: pay, totals: { subtotal: { cents: 1000 } } } };
    expect(await handleCoinflowEvent({ db }, ev)).toBe("refunded");
    expect(await balanceOf(db, c.id)).toBe(0);
    expect(await handleCoinflowEvent({ db }, ev)).toBe("replay");
    expect(await balanceOf(db, c.id)).toBe(0);
  });

  it("lists signups with totals for the Card Broker Waitlist tab", async () => {
    await joinWaitlist(db, { email: "one@wl.test", ...consent, source: { utm_source: "klaviyo" } } as never);
    await joinWaitlist(db, { email: "two@wl.test", phone: "2565550142", smsConsent: true, ...consent } as never);
    const all = await waitlistList(db);
    expect(all.stats).toMatchObject({ total: 2, withPhone: 1, emailOnly: 1, claimed: 0, lastHour: 2, last24h: 2 });
    expect(all.signups[0]).toMatchObject({ email: "two@wl.test", textConsent: true });
    expect(all.signups[1]).toMatchObject({ email: "one@wl.test", source: "klaviyo", textConsent: false });
    expect((await waitlistList(db, { phone: "yes" })).signups.map((r) => r.email)).toEqual(["two@wl.test"]);
    expect((await waitlistList(db, { q: "ONE@" })).matched).toBe(1);
    expect((await waitlistList(db, { q: "0142" })).matched).toBe(1);
  });
});
