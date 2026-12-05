import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { balanceOf } from "../core/ledger.server";
import { handleSiteStripeEvent } from "../payments/stripe-site.server";
import { shipHoldFor } from "../shipping/hold.server";
import {
  GiftError,
  changeRecipient,
  createGiftCard,
  deliverDueGiftCards,
  deliveryTime,
  isGiftCode,
  maskCode,
  newGiftCode,
  parseGiftForm,
  previewGift,
  redeemGiftCard,
  staffGiftAction,
  staffListGiftCards,
  type GiftInput,
} from "./gift-cards.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const config = { secretKey: "sk_test_x", webhookSecret: "whsec_x", live: false };
const form = (o: Record<string, string | undefined>) => ({ get: (k: string) => o[k] ?? null });

describe("gift card rules", () => {
  it("makes GIFT-XXXX-XXXX-XXXX codes and masks them", () => {
    const c = newGiftCode();
    expect(c).toMatch(/^GIFT-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    expect(isGiftCode(c.toLowerCase().replace(/-/g, " "))).toBe(true);
    expect(isGiftCode("PCBF-ABCDEFGH")).toBe(false);
    expect(maskCode("GIFT-ABCD-EFGH-JK23")).toBe("GIFT-••••-••••-JK23");
  });

  it("checks the form: $10 to $500 whole dollars, an email, a From name, a design and a date up to 60 days out", () => {
    const now = new Date("2026-12-05T18:00:00Z");
    const ok = parseGiftForm(form({ amount: "25", recipient_email: "Ash@Example.com", from_name: " Sam ", design: "gold", message: "hi <script>", deliver_on: "2026-12-25" }), "me@x.com", now);
    expect(ok).toMatchObject({ cents: 2500, recipientEmail: "ash@example.com", fromName: "Sam", design: "gold", message: "hi script" });
    expect(ok.deliverAt?.toISOString()).toBe("2026-12-25T15:00:00.000Z"); // 9 AM CST
    expect(parseGiftForm(form({ amount: "10", to_self: "yes", from_name: "Me", design: "winter", deliver_on: "2026-12-05" }), "me@x.com", now)).toMatchObject({ recipientEmail: "me@x.com", deliverAt: null });
    for (const bad of [{ amount: "9" }, { amount: "501" }, { amount: "12.50" }, { amount: "20", recipient_email: "nope" }, { amount: "20", recipient_email: "a@b.co", from_name: "" }, { amount: "20", recipient_email: "a@b.co", from_name: "x", design: "nope" }, { amount: "20", recipient_email: "a@b.co", from_name: "x", design: "gift", deliver_on: "2027-03-01" }, { amount: "20", recipient_email: "a@b.co", from_name: "x", design: "gift", deliver_on: "2026-12-01" }])
      expect(() => parseGiftForm(form(bad), "me@x.com", now)).toThrow(GiftError);
  });

  it("delivery at 9 AM Central in daylight time too", () => {
    expect(deliveryTime("2027-01-15")?.toISOString()).toBe("2027-01-15T15:00:00.000Z");
    expect(deliveryTime("2027-07-04")?.toISOString()).toBe("2027-07-04T14:00:00.000Z");
    expect(deliveryTime("2027-02-30")).toBeNull();
  });
});

describe.skipIf(!url)("gift cards", () => {
  let buyer = "";
  let friend = "";
  let other = "";
  const cust = (id: string) => ({ id, frozenAt: null, closedAt: null });
  const gift = (o: Partial<GiftInput> = {}): GiftInput => ({ cents: 5000, recipientEmail: "friend@gift.test", recipientName: "Pal", fromName: "Buyer", message: "Merry!", design: "winter", deliverAt: null, ...o });
  let n = 0;
  async function buy(o: Partial<GiftInput> = {}) {
    const g = gift(o);
    const t = await db.siteTopup.create({ data: { customerId: buyer, kind: "GIFT", baseBits: g.cents, bonusBits: 0, cents: g.cents, provider: "stripe", billingState: "TX", billingZip: "75001" } });
    const card = await db.$transaction((tx) => createGiftCard(tx, t, g));
    return { t, card, pi: `pi_gift_${++n}_${Date.now()}` };
  }
  async function pay(t: { id: string; cents: number }, pi: string, risk?: string) {
    const session = { id: "cs_g", status: "complete", payment_status: "paid", mode: "payment", currency: "usd", amount_total: t.cents, payment_intent: pi, metadata: { topupId: t.id, customerId: buyer, site: "cardbit-site" } };
    const stripe = {
      checkout: { sessions: { retrieve: async () => session } },
      paymentIntents: { retrieve: async () => ({ latest_charge: { outcome: risk ? { risk_level: risk, risk_score: 90 } : { risk_level: "normal", risk_score: 5 } } }) },
    } as never;
    return handleSiteStripeEvent({ db }, stripe, config, { livemode: false, type: "checkout.session.completed", data: { object: { id: "cs_g" } } } as never);
  }
  const stripeEvent = (type: string, object: Record<string, unknown>, previous?: Record<string, unknown>) =>
    handleSiteStripeEvent({ db }, { checkout: { sessions: { retrieve: async () => ({}) } } } as never, config, { livemode: false, type, data: { object, previous_attributes: previous } } as never);

  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await db.siteGiftCard.deleteMany();
    await db.siteStaffAction.deleteMany({ where: { action: { startsWith: "gift" } } });
    await db.siteTopup.deleteMany();
    await db.siteLedger.deleteMany();
    await db.siteWallet.deleteMany();
    await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@gift.test" } } });
    buyer = (await db.siteCustomer.create({ data: { email: "buyer@gift.test" } })).id;
    friend = (await db.siteCustomer.create({ data: { email: "friend@gift.test" } })).id;
    other = (await db.siteCustomer.create({ data: { email: "other@gift.test" } })).id;
  });
  afterAll(() => db.$disconnect());

  it("paying activates the card, credits nothing to the buyer, and the recipient redeems it once as paid Cardbits", async () => {
    const { t, card, pi } = await buy();
    await expect(redeemGiftCard(db, cust(friend), card.code)).rejects.toThrow("Isn't Valid"); // unpaid
    expect(await previewGift(db, card.code)).toBeNull();
    expect(await pay(t, pi)).toBe("credited:gift");
    expect(await pay(t, pi)).toBe("replay");
    expect(await balanceOf(db, buyer)).toBe(0);
    expect((await db.siteTopup.findUniqueOrThrow({ where: { id: t.id } })).status).toBe("CREDITED");
    expect((await db.siteGiftCard.findUniqueOrThrow({ where: { id: card.id } })).status).toBe("ACTIVE");
    expect(await previewGift(db, card.code)).toMatchObject({ bits: 5000, fromName: "Buyer" });

    const r = await redeemGiftCard(db, cust(friend), card.code.toLowerCase());
    expect(r).toMatchObject({ bits: 5000, already: false, balance: 5000 });
    const led = await db.siteLedger.findFirstOrThrow({ where: { customerId: friend } });
    expect(led).toMatchObject({ kind: "GIFT", delta: 5000, ref: card.id });
    expect((await redeemGiftCard(db, cust(friend), card.code)).already).toBe(true);
    await expect(redeemGiftCard(db, cust(other), card.code)).rejects.toThrow("Already Been Redeemed");
    expect(await balanceOf(db, friend)).toBe(5000);
  });

  it("two people redeeming the same card at once: exactly one gets it", async () => {
    const { t, card, pi } = await buy();
    await pay(t, pi);
    const results = await Promise.allSettled([redeemGiftCard(db, cust(friend), card.code), redeemGiftCard(db, cust(other), card.code)]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect((await balanceOf(db, friend)) + (await balanceOf(db, other))).toBe(5000);
  });

  it("a risky payment holds the card until staff release it", async () => {
    const { t, card, pi } = await buy();
    await pay(t, pi, "elevated");
    expect((await db.siteGiftCard.findUniqueOrThrow({ where: { id: card.id } })).status).toBe("HELD");
    await expect(redeemGiftCard(db, cust(friend), card.code)).rejects.toThrow("Being Verified");
    const sent: string[] = [];
    expect((await deliverDueGiftCards(db, async (g) => void sent.push(g.id))).sent).toBe(0);
    await staffGiftAction(db, { id: card.id, action: "release" }, "staff@x");
    expect((await deliverDueGiftCards(db, async (g) => void sent.push(g.id))).sent).toBe(1);
    expect((await redeemGiftCard(db, cust(friend), card.code)).bits).toBe(5000);
  });

  it("emails now, or on the chosen day, once; a failed send is retried", async () => {
    const now = await buy();
    const later = await buy({ deliverAt: new Date(Date.now() + 3 * 86_400_000) });
    await pay(now.t, now.pi);
    await pay(later.t, later.pi);
    const sent: string[] = [];
    let fail = true;
    const send = async (g: { id: string }) => {
      if (fail) { fail = false; throw new Error("smtp down"); }
      sent.push(g.id);
    };
    expect((await deliverDueGiftCards(db, send)).sent).toBe(0);
    expect((await db.siteGiftCard.findUniqueOrThrow({ where: { id: now.card.id } })).sendError).toBe("smtp down");
    await db.siteGiftCard.update({ where: { id: now.card.id }, data: { updatedAt: new Date(Date.now() - 3_600_000) } });
    expect((await deliverDueGiftCards(db, send)).sent).toBe(1);
    expect((await deliverDueGiftCards(db, send)).sent).toBe(0);
    expect((await deliverDueGiftCards(db, send, new Date(Date.now() + 4 * 86_400_000))).sent).toBe(1);
    expect(sent).toEqual([now.card.id, later.card.id]);
  });

  it("the buyer can fix the email (sent again) only on their own unredeemed card", async () => {
    const { t, card, pi } = await buy();
    await pay(t, pi);
    await db.siteGiftCard.update({ where: { id: card.id }, data: { sentAt: new Date() } });
    await expect(changeRecipient(db, other, card.id, "x@y.co")).rejects.toThrow(GiftError);
    await changeRecipient(db, buyer, card.id, "Right@Gift.test");
    expect(await db.siteGiftCard.findUniqueOrThrow({ where: { id: card.id } })).toMatchObject({ recipientEmail: "right@gift.test", sentAt: null });
    await redeemGiftCard(db, cust(friend), card.code);
    await expect(changeRecipient(db, buyer, card.id, "late@gift.test")).rejects.toThrow("Can't Be Changed");
  });

  it("refund of an unredeemed card: a partial refund lowers it, a full refund voids it", async () => {
    const { t, card, pi } = await buy();
    await pay(t, pi);
    expect(await stripeEvent("charge.refunded", { payment_intent: pi, amount_refunded: 2000 }, { amount_refunded: 0 })).toBe("refunded:gift");
    expect((await db.siteGiftCard.findUniqueOrThrow({ where: { id: card.id } })).bits).toBe(3000);
    expect(await stripeEvent("charge.refunded", { payment_intent: pi, amount_refunded: 5000 }, { amount_refunded: 2000 })).toBe("refunded:gift_voided");
    expect(await db.siteGiftCard.findUniqueOrThrow({ where: { id: card.id } })).toMatchObject({ status: "VOIDED", voidReason: "Payment refunded" });
    await expect(redeemGiftCard(db, cust(friend), card.code)).rejects.toThrow("No Longer Valid");
    expect(await balanceOf(db, buyer)).toBe(0);
  });

  it("refund after redemption takes the Cardbits back from the redeemer; what's spent is owed", async () => {
    const { t, card, pi } = await buy();
    await pay(t, pi);
    await redeemGiftCard(db, cust(friend), card.code);
    await db.$transaction((tx) => tx.siteWallet.update({ where: { customerId: friend }, data: { balance: 1500 } })); // spent 3,500
    expect(await stripeEvent("charge.refunded", { payment_intent: pi, amount_refunded: 5000 }, { amount_refunded: 0 })).toBe("refunded:gift:owed_3500");
    expect(await balanceOf(db, friend)).toBe(0);
    expect(await db.siteGiftCard.findUniqueOrThrow({ where: { id: card.id } })).toMatchObject({ clawedBits: 1500, owedBits: 3500 });
    expect(await db.siteTopup.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ status: "REFUNDED", owedBits: 3500 });
  });

  it("chargeback freezes the buyer, takes the Cardbits back and flags the redeemer; a won dispute gives them back", async () => {
    const { t, card, pi } = await buy();
    await pay(t, pi);
    await redeemGiftCard(db, cust(friend), card.code);
    expect(await stripeEvent("charge.dispute.created", { payment_intent: pi })).toBe("chargeback:gift");
    expect(await stripeEvent("charge.dispute.created", { payment_intent: pi })).toBe("replay");
    expect(await balanceOf(db, friend)).toBe(0);
    expect((await db.siteCustomer.findUniqueOrThrow({ where: { id: buyer } })).frozenAt).not.toBeNull();
    expect(await db.siteCustomer.findUniqueOrThrow({ where: { id: friend } })).toMatchObject({ riskStatus: "review", frozenAt: null });
    expect(await stripeEvent("charge.dispute.closed", { payment_intent: pi, status: "won" })).toBe("chargeback_won:gift");
    expect(await balanceOf(db, friend)).toBe(5000);
  });

  it("chargeback on an unredeemed card voids it; won brings it back", async () => {
    const { t, card, pi } = await buy();
    await pay(t, pi);
    await stripeEvent("charge.dispute.created", { payment_intent: pi });
    expect((await db.siteGiftCard.findUniqueOrThrow({ where: { id: card.id } })).status).toBe("VOIDED");
    await stripeEvent("charge.dispute.closed", { payment_intent: pi, status: "won" });
    expect((await db.siteGiftCard.findUniqueOrThrow({ where: { id: card.id } })).status).toBe("ACTIVE");
  });

  it("a redeemed gift card is new money for the redeemer's shipping hold, not the buyer's", async () => {
    const { t, card, pi } = await buy();
    await pay(t, pi);
    expect((await shipHoldFor(db, { customerId: buyer, valueBits: 1000 })).reasons).not.toContain("new_money");
    await redeemGiftCard(db, cust(friend), card.code);
    expect((await shipHoldFor(db, { customerId: friend, valueBits: 1000 })).reasons).toContain("new_money");
  });

  it("staff list shows masked codes and outstanding value; void needs a reason and only unredeemed cards", async () => {
    const a = await buy();
    const b = await buy({ cents: 1000 });
    await pay(a.t, a.pi);
    await pay(b.t, b.pi);
    await redeemGiftCard(db, cust(friend), b.card.code);
    const list = await staffListGiftCards(db, {});
    expect(list.total).toBe(2);
    expect(list.summary.outstandingBits).toBe(5000);
    expect(JSON.stringify(list)).not.toContain(a.card.code);
    expect((await staffListGiftCards(db, { q: "buyer@gift.test" })).total).toBe(2);
    expect((await staffListGiftCards(db, { status: "redeemed" })).cards[0].redeemedEmail).toBe("friend@gift.test");
    await expect(staffGiftAction(db, { id: a.card.id, action: "void", reason: "" }, "s")).rejects.toThrow("reason");
    await expect(staffGiftAction(db, { id: b.card.id, action: "void", reason: "nope" }, "s")).rejects.toThrow("unredeemed");
    expect((await staffGiftAction(db, { id: a.card.id, action: "void", reason: "Sent to wrong person" }, "s")).status).toBe("VOIDED");
  });
});
