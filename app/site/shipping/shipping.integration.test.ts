import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { LogMailer } from "../email/mailer.server";
import { sendEmail, sendPendingEmails, shipmentNotifier } from "../email/outbox.server";
import {
  buyLabel,
  fixShipmentCard,
  cancelShipment,
  createShipment,
  handleEasyPostWebhook,
  handleTrackingWebhook,
  markShipped,
  releaseShipmentHold,
  shippingQueue,
  voidLabel,
  type ShippingDeps,
} from "./service.server";
import type { Address, Label, Rate, ShippingProvider, Tracking } from "./shippo.server";
import { sqlCopyStore } from "./sql-copy-store";
import { priceKey, receiveSiteIntake } from "../core/stock.server";
import { boxSummary, slabBoxSummary } from "../core/stock-desk.server";
import { deskAction, loadDesk } from "./desk.server";
import { FeePaymentError, type FeePayer, type Tx } from "./types";
import type { Parcel } from "./policy";
import { brokerShippingAction } from "./broker-api.server";
import { SHIP_SETTINGS_KEY } from "./packages.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });

class FakeShippo implements ShippingProvider {
  labels = 0;
  validCalls = 0;
  tracking: Record<string, Tracking> = {};
  invalid = false;
  carrierState: string | null = null;
  async validateAddress(a: Address) {
    this.validCalls++;
    return { valid: !this.invalid, address: { ...a, street1: a.street1.toUpperCase(), ...(this.carrierState ? { state: this.carrierState } : {}) }, residential: true, messages: this.invalid ? ["Address not found"] : [] };
  }
  lastParcel: Parcel | null = null;
  async rates(_from: Address, _to: Address, parcel: Parcel): Promise<Rate[]> {
    this.lastParcel = parcel;
    return [
      { rateId: "r_pri", shipmentId: "s1", carrier: "USPS", service: "Priority Mail", serviceToken: "usps_priority", amountCents: 910, currency: "USD", days: 2, attributes: [] },
      { rateId: "r_ga", shipmentId: "s1", carrier: "USPS", service: "Ground Advantage", serviceToken: "usps_ground_advantage", amountCents: 495, currency: "USD", days: 4, attributes: [] },
    ];
  }
  boughtOn: (string | undefined)[] = [];
  async buyLabel(rateId: string, _meta: string, shipmentId?: string): Promise<Label> {
    this.labels++;
    this.boughtOn.push(shipmentId);
    await new Promise((r) => setTimeout(r, 30));
    return { transactionId: `tx_${this.labels}`, status: "SUCCESS", trackingNumber: `9400${this.labels}`, trackingUrl: "https://track.test", labelUrl: "https://label.test", messages: [rateId] };
  }
  refunds: string[] = [];
  refundAnswer: "QUEUED" | "ERROR" = "QUEUED";
  async refundLabel(transactionId: string) {
    this.refunds.push(transactionId);
    return { ok: this.refundAnswer !== "ERROR", refundId: `rf_${this.refunds.length}`, status: this.refundAnswer, message: this.refundAnswer === "ERROR" ? "Label used" : null };
  }
  async track(carrier: string, n: string): Promise<Tracking> {
    return this.tracking[n] ?? { carrier, trackingNumber: n, status: "UNKNOWN", detail: "", at: null, eta: null };
  }
}

// Wallet stand-in with the same idempotency contract the lead's ledger must honor.
function memoryFees(balances: Map<string, number>): FeePayer & { keys: Set<string> } {
  const keys = new Set<string>();
  return {
    keys,
    async debitBits(_tx: Tx, customer, bits, key) {
      if (keys.has(key)) return { ledgerId: key };
      const bal = balances.get(customer) ?? 0;
      if (bal < bits) throw new FeePaymentError("Not enough Cardbits.", "INSUFFICIENT_BITS");
      balances.set(customer, bal - bits);
      keys.add(key);
      return { ledgerId: key };
    },
    async refundBits(_tx: Tx, customer, bits, key) {
      if (keys.has(key)) return { ledgerId: key };
      balances.set(customer, (balances.get(customer) ?? 0) + bits);
      keys.add(key);
      return { ledgerId: key };
    },
  };
}

const from: Address = { name: "Cardbit", street1: "100 Test Way", city: "Austin", state: "TX", zip: "78701", country: "US" };
const toAddr: Address = { name: "Ash K", street1: "1 Main St", city: "Dallas", state: "TX", zip: "75201", country: "US" };

describe.skipIf(!url)("site shipping (integration)", () => {
  let shippo: FakeShippo;
  let balances: Map<string, number>;
  let mailer: LogMailer;
  let deps: ShippingDeps;

  beforeAll(async () => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  afterAll(async () => {
    await db.$disconnect();
  });
  beforeEach(async () => {
    await db.siteShipment.deleteMany();
    await db.siteShipPackage.deleteMany();
    await db.appValue.deleteMany({ where: { key: SHIP_SETTINGS_KEY } });
    await db.siteEmail.deleteMany();
    await db.siteCopyEvent.deleteMany();
    await db.siteRestock.deleteMany();
    await db.siteCopy.deleteMany();
    const copy = (id: string, status: string, owner: string | null, slot: number | null, pocket: number | null, printing: string) =>
      db.siteCopy.create({
        data: {
          id, receiptKey: `rk-${id}`, printingKey: printing, title: `Card ${id}`, game: "pokemon", setName: "Test",
          number: id, name: `Card ${id}`, finish: "normal", language: "en", condition: "NM",
          image: `https://img.test/${id}.webp`, slot, pocket, lookKey: `look-${id}`, faceKey: `face-${id}`,
          status, ownerId: owner,
        },
      });
    for (let i = 1; i <= 40; i++)
      await copy(`c${i}`, "VAULTED", i <= 35 ? "u1" : "u2", 10000 + Math.ceil(i / 20), ((i - 1) % 20) + 1, `p${i}`);
    // Spares for Fix Card: two filed for-sale copies of c1's printing, one unfiled (not eligible).
    await copy("spare-a", "FOR_SALE", null, 10005, 2, "p1");
    await copy("spare-b", "FOR_SALE", null, 10005, 1, "p1");
    await copy("spare-unfiled", "FOR_SALE", null, null, null, "p1");
    shippo = new FakeShippo();
    balances = new Map([["u1", 1000], ["u2", 100]]);
    mailer = new LogMailer();
    deps = {
      db,
      copies: sqlCopyStore(),
      fees: memoryFees(balances),
      provider: shippo,
      notify: shipmentNotifier({ db, mailer, env: {} }),
      from,
      now: () => new Date("2026-11-25T12:00:00Z"),
    };
  });

  const statusOf = async (id: string) => (await db.siteCopy.findUniqueOrThrow({ where: { id } })).status;
  const base = (over: Partial<Parameters<typeof createShipment>[1]> = {}) => ({
    customerId: "u1",
    customerEmail: "ash@example.com",
    copyIds: ["c1", "c2"],
    address: toAddr,
    billing: { country: "US", state: "TX" },
    ip: null,
    method: "CARDBITS" as const,
    idempotencyKey: "click-1",
    ...over,
  });

  it("locks copies, takes 600 Cardbits, validates the address, emails once, and replays", async () => {
    const { shipment, replay } = await createShipment(deps, base());
    expect(replay).toBe(false);
    expect(shipment).toMatchObject({ status: "PAID", feeKind: "CARDBITS", feeBits: 600, cardCount: 2, addressValidated: true });
    expect((shipment.toAddress as Address).street1).toBe("1 MAIN ST");
    expect(shipment.processBy.toISOString()).toBe("2026-11-27T12:00:00.000Z");
    expect(await statusOf("c1")).toBe("SHIP_LOCKED");
    expect(balances.get("u1")).toBe(400);
    const again = await createShipment(deps, base());
    expect(again).toMatchObject({ replay: true });
    expect(again.shipment.id).toBe(shipment.id);
    expect(balances.get("u1")).toBe(400);
    expect(mailer.sent.map((m) => m.subject)).toEqual(["Shipment Requested: 2 Cards"]);
  });

  it("Welcome Pack cards of a never-paid account pay the fee: no free-shipping rule or perk applies (Dec 11 2026)", async () => {
    const used: string[] = [];
    const wDeps: ShippingDeps = {
      ...deps,
      welcomeFee: async (_c, ids) => ids.filter((id) => id === "c5"),
      passShip: { available: async () => ({ kind: "monthly", tier: "pro", left: 1 }), claim: async (_t, _c, id) => { used.push(id); return true; } },
    };
    // 30 cards incl. the Welcome Pack card c5: would ship free by count, but pays 600 and keeps the Pack Pass perk.
    const ids = Array.from({ length: 30 }, (_, i) => `c${i + 5}`);
    const r = await createShipment(wDeps, base({ idempotencyKey: "welcome-1", copyIds: ids }));
    expect(r.shipment).toMatchObject({ feeKind: "CARDBITS", feeBits: 600, cardCount: 30 });
    expect(balances.get("u1")).toBe(400);
    expect(used).toEqual([]);
    // Without a Welcome Pack card the usual rules apply (Pack Pass perk used).
    const r2 = await createShipment(wDeps, base({ idempotencyKey: "welcome-2", copyIds: ["c1"] }));
    expect(r2.shipment).toMatchObject({ feeKind: "FREE", feeBits: 0 });
    expect(used).toEqual([r2.shipment.id]);
  });

  it("a Daily Giveaway prize ships free even with a never-paid account's Welcome Pack card in the box (Official Rules B4, Dec 11 2026 fix)", async () => {
    await db.siteCopy.update({ where: { id: "c3" }, data: { acquiredVia: "giveaway" } });
    const asked: string[][] = [];
    const wDeps: ShippingDeps = { ...deps, welcomeFee: async (_c, ids) => { asked.push(ids); return ids.filter((id) => id === "c5" || id === "c6"); } };
    const r = await createShipment(wDeps, base({ idempotencyKey: "prize-welcome", copyIds: ["c3", "c5"] }));
    expect(r.shipment).toMatchObject({ feeKind: "FREE", feeBits: 0 });
    expect(balances.get("u1")).toBe(1000);
    // A prize alone never asks for the Welcome fee; without the prize the Welcome card still pays.
    const r2 = await createShipment(wDeps, base({ idempotencyKey: "welcome-only", copyIds: ["c6"] }));
    expect(r2.shipment).toMatchObject({ feeKind: "CARDBITS", feeBits: 600 });
    expect(asked).toEqual([["c6"]]);
  });

  it("Pack Pass: monthly free shipments (Pro 1, Ultimate 2) and the claim is recorded", async () => {
    let perk: "monthly" | null = "monthly";
    const claimed: string[] = [];
    const passDeps: ShippingDeps = {
      ...deps,
      passShip: {
        available: async () => (perk ? { kind: perk, tier: "pro", left: 1 } : null),
        claim: async (_tx, _c, shipmentId) => { claimed.push(shipmentId); return true; },
      },
    };
    const first = await createShipment(passDeps, base({ idempotencyKey: "pass-1" }));
    expect(first.shipment).toMatchObject({ feeKind: "FREE", feeBits: 0 });
    expect(balances.get("u1")).toBe(1000);
    expect(claimed).toEqual([first.shipment.id]);
    perk = null; // used for the month
    const second = await createShipment(passDeps, base({ idempotencyKey: "pass-2", copyIds: ["c3"] }));
    expect(second.shipment).toMatchObject({ feeKind: "CARDBITS", feeBits: 600 });
    // A lost race (claim refused) undoes the whole shipment.
    perk = "monthly";
    const refusing: ShippingDeps = { ...passDeps, passShip: { ...passDeps.passShip!, claim: async () => false } };
    await expect(createShipment(refusing, base({ idempotencyKey: "pass-3", copyIds: ["c4"] }))).rejects.toMatchObject({ code: "PASS_SHIP_USED" });
    expect(await statusOf("c4")).toBe("VAULTED");
  });

  it("Free Shipping Day: buyers only, one free ship request per customer, back on cancel, keeps other perks", async () => {
    const hs = await import("../promos/holiday-ship.server");
    const { clearEventCache } = await import("../engage/events.server");
    for (const id of ["u1", "u2"]) {
      await db.sitePlayEvent.deleteMany({ where: { customerId: id } });
      await db.siteSubscriptionPayment.deleteMany({ where: { customerId: id } });
      await db.siteTopup.deleteMany({ where: { customerId: id } });
    }
    await db.siteEvent.deleteMany({ where: { kind: "free_shipping" } });
    const ev = await db.siteEvent.create({ data: { kind: "free_shipping", title: "Day 1: Free Shipping Day", multiplier: 1, series: "12days-test", startsAt: new Date("2026-11-25T06:00:00Z"), endsAt: new Date("2026-11-26T06:00:00Z"), createdBy: "test" } });
    clearEventCache();
    const holidayDeps: ShippingDeps = {
      ...deps,
      holidayShip: { available: (c, now) => hs.holidayShipFor(db, c, now, { fresh: true }), claim: hs.claimHolidayShip },
      firstShip: { available: async () => ({ status: "ready", spentCents: 5000, needCents: 0 }), claim: async () => { throw new Error("first shipment must be kept"); } },
      passShip: { available: async () => ({ kind: "monthly", tier: "pro", left: 1 }), claim: async () => { throw new Error("pass perk must be kept"); } },
    };
    const freeOnly: ShippingDeps = { ...holidayDeps, firstShip: undefined, passShip: undefined };
    try {
    // Free account (no Cardbits purchase): pays the normal fee.
    balances.set("u2", 1000);
    const free = await createShipment(freeOnly, base({ customerId: "u2", customerEmail: "free@example.com", copyIds: ["c36"], idempotencyKey: "hol-free" }));
    expect(free.shipment).toMatchObject({ feeKind: "CARDBITS", feeBits: 600 });
    expect(balances.get("u2")).toBe(400);
    expect((await hs.holidayShipFor(db, { id: "u2", email: "free@example.com" }, new Date("2026-11-25T12:00:00Z")))?.state).toBe("locked");
    // A gift card purchase doesn't unlock it.
    await db.siteTopup.create({ data: { customerId: "u2", baseBits: 2000, bonusBits: 0, cents: 2000, status: "CREDITED", kind: "GIFT", billingState: "TX", billingZip: "75001" } });
    expect((await hs.holidayShipFor(db, { id: "u2", email: "free@example.com" }, new Date("2026-11-25T12:00:00Z")))?.state).toBe("locked");

    // Buyer: first ship request free, no other perk used; the second pays.
    await db.siteTopup.create({ data: { customerId: "u1", baseBits: 1000, bonusBits: 0, cents: 1000, status: "CREDITED", kind: "CARDBITS", billingState: "TX", billingZip: "75001" } });
    const a = await createShipment(freeOnly, base({ idempotencyKey: "hol-1" }));
    expect(a.shipment).toMatchObject({ feeKind: "FREE", feeBits: 0 });
    expect(balances.get("u1")).toBe(1000);
    expect((await hs.holidayShipFor(db, { id: "u1", email: "ash@example.com" }, new Date("2026-11-25T12:00:00Z")))?.state).toBe("used");
    const b = await createShipment(freeOnly, base({ idempotencyKey: "hol-2", copyIds: ["c3"] }));
    expect(b.shipment).toMatchObject({ feeKind: "CARDBITS", feeBits: 600 });
    // Cancel the free one: it comes back, and it is used before (so it keeps) the first/Pass free shipments.
    await cancelShipment(deps, a.shipment.id, "customer:u1", "test");
    const c = await createShipment(holidayDeps, base({ idempotencyKey: "hol-3", copyIds: ["c4"] }));
    expect(c.shipment).toMatchObject({ feeKind: "FREE", feeBits: 0 });
    // Two at once: only one ships free.
    balances.set("u1", 5000);
    await cancelShipment(deps, c.shipment.id, "customer:u1", "test");
    const both = await Promise.allSettled([
      createShipment(freeOnly, base({ idempotencyKey: "hol-r1", copyIds: ["c5"] })),
      createShipment(freeOnly, base({ idempotencyKey: "hol-r2", copyIds: ["c6"] })),
    ]);
    const kinds = both.map((r) => (r.status === "fulfilled" ? r.value.shipment.feeKind : (r.reason as { code?: string }).code));
    expect(kinds.filter((k) => k === "FREE")).toHaveLength(1);
    expect(kinds.every((k) => k === "FREE" || k === "CARDBITS" || k === "HOLIDAY_SHIP_USED")).toBe(true);
    // Outside the event: normal fee for everyone.
    const later: ShippingDeps = { ...freeOnly, now: () => new Date("2026-11-27T12:00:00Z") };
    expect((await hs.holidayShipFor(db, { id: "u1", email: "ash@example.com" }, new Date("2026-11-27T12:00:00Z")))).toBeNull();
    const d = await createShipment(later, base({ idempotencyKey: "hol-4", copyIds: ["c7"] }));
    expect(d.shipment.feeKind).toBe("CARDBITS");
  } finally {
    await db.siteEvent.delete({ where: { id: ev.id } });
    clearEventCache();
  }
  });

  it("Free First Shipment: unlocks at $25 spent, one per account, never used on an already-free shipment, back on cancel", async () => {
    const fs = await import("../promos/first-ship.server");
    await db.sitePlayEvent.deleteMany({ where: { customerId: "u1" } });
    await db.siteSubscriptionPayment.deleteMany({ where: { customerId: "u1" } });
    await db.siteTopup.deleteMany({ where: { customerId: "u1" } });
    const firstDeps: ShippingDeps = {
      ...deps,
      firstShip: { available: (c) => fs.firstShipFree(db, c, {}), claim: fs.claimFirstShip },
      passShip: { available: async () => ({ kind: "monthly", tier: "pro", left: 1 }), claim: async () => { throw new Error("pass perk must be kept"); } },
    };
    const topup = (cents: number, status: string, kind = "CARDBITS") =>
      db.siteTopup.create({ data: { customerId: "u1", baseBits: cents, bonusBits: 0, cents, status, kind, billingState: "TX", billingZip: "75001" } });
    // $20 credited + $10 refunded + $50 gift card: not enough yet.
    await topup(2000, "CREDITED");
    await topup(1000, "REFUNDED");
    await topup(5000, "CREDITED", "GIFT");
    expect(await fs.firstShipFree(db, "u1", {})).toEqual({ status: "progress", spentCents: 2000, needCents: 500 });
    // Pack Pass payment counts toward it ($5 more = $25).
    const sub = await db.siteSubscription.create({ data: { customerId: "u1", tier: "plus", providerRef: `ref-${Date.now()}`, status: "ACTIVE" } });
    await db.siteSubscriptionPayment.create({ data: { subscriptionId: sub.id, customerId: "u1", paymentId: `pay-${Date.now()}`, cents: 500, paidBits: 0, bonusBits: 0, periodStart: new Date(), periodEnd: new Date() } });
    expect(await fs.firstShipFree(db, "u1", {})).toMatchObject({ status: "ready", spentCents: 2500 });
    expect(await fs.firstShipFree(db, "u1", { SITE_FIRST_SHIP_FREE: "off" })).toBeNull();
    // A 30-card shipment already ships free: the perk stays unused.
    const big = await createShipment(firstDeps, base({ idempotencyKey: "fs-big", copyIds: Array.from({ length: 30 }, (_, i) => `c${i + 1}`) }));
    expect(big.shipment.feeKind).toBe("FREE");
    expect(await fs.firstShipFree(db, "u1", {})).toMatchObject({ status: "ready" });
    // Next shipment that would cost 600 ships free and uses it (Pack Pass perk is not touched).
    const one = await createShipment(firstDeps, base({ idempotencyKey: "fs-1", copyIds: ["c31"] }));
    expect(one.shipment).toMatchObject({ feeKind: "FREE", feeBits: 0 });
    expect(balances.get("u1")).toBe(1000);
    expect(await fs.firstShipFree(db, "u1", {})).toBeNull();
    const ev = await db.siteShipmentEvent.findFirstOrThrow({ where: { shipmentId: one.shipment.id, kind: "created" } });
    expect(ev.detail).toMatchObject({ firstShipFree: true });
    // Canceling it gives the free shipment back.
    await cancelShipment(firstDeps, one.shipment.id, "customer:u1", "test");
    expect(await fs.firstShipFree(db, "u1", {})).toMatchObject({ status: "ready" });
    // Two at once: exactly one ships free; the other is refused and fully undone.
    const results = await Promise.allSettled([
      createShipment(firstDeps, base({ idempotencyKey: "fs-a", copyIds: ["c32"] })),
      createShipment(firstDeps, base({ idempotencyKey: "fs-b", copyIds: ["c33"] })),
    ]);
    const ok = results.filter((r) => r.status === "fulfilled");
    const bad = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(ok).toHaveLength(1);
    expect(bad).toHaveLength(1);
    expect(bad[0].reason).toMatchObject({ code: "FIRST_SHIP_USED" });
    expect(await db.siteCopy.count({ where: { id: { in: ["c32", "c33"] }, status: "VAULTED" } })).toBe(1);
    // After it's used, shipments pay the fee again.
    const after = await createShipment({ ...firstDeps, passShip: undefined }, base({ idempotencyKey: "fs-2", copyIds: ["c34"] }));
    expect(after.shipment).toMatchObject({ feeKind: "CARDBITS", feeBits: 600 });
    await db.siteSubscriptionPayment.deleteMany({ where: { customerId: "u1" } });
    await db.siteSubscription.deleteMany({ where: { customerId: "u1" } });
    await db.siteTopup.deleteMany({ where: { customerId: "u1" } });
    await db.sitePlayEvent.deleteMany({ where: { customerId: "u1" } });
  });

  it("ships 30 or more cards free", async () => {
    const ids = Array.from({ length: 30 }, (_, i) => `c${i + 1}`);
    const { shipment } = await createShipment(deps, base({ copyIds: ids }));
    expect(shipment).toMatchObject({ feeKind: "FREE", feeBits: 0 });
    expect(balances.get("u1")).toBe(1000);
  });

  it("ships free at 10,000 Cardbits of card value (copy retail, else Card Broker retail, else buyback)", async () => {
    await db.sitePrice.deleteMany({ where: { printingKey: { in: [priceKey("p1", "NM"), priceKey("p2", "NM")] } } });
    await db.siteCopy.update({ where: { id: "c1" }, data: { retailBits: 6000 } });
    await db.sitePrice.create({ data: { printingKey: priceKey("p2", "NM"), buybackBits: 3999 } });
    const short = await createShipment(deps, base({ idempotencyKey: "v-1" }));
    expect(short.shipment).toMatchObject({ feeKind: "CARDBITS", feeBits: 600 });
    await cancelShipment(deps, short.shipment.id, "staff:t", "value test");
    await db.sitePrice.update({ where: { printingKey: priceKey("p2", "NM") }, data: { buybackBits: 4000 } });
    const { shipment } = await createShipment(deps, base({ idempotencyKey: "v-2" }));
    expect(shipment).toMatchObject({ feeKind: "FREE", feeBits: 0 });
    await db.sitePrice.deleteMany({ where: { printingKey: priceKey("p2", "NM") } });
  });

  it("rejects the whole selection if one copy isn't the customer's vaulted copy, leaving nothing behind", async () => {
    await expect(createShipment(deps, base({ copyIds: ["c1", "c36"] }))).rejects.toMatchObject({ name: "CopyLockError", unavailable: ["c36"] });
    expect(await statusOf("c1")).toBe("VAULTED");
    expect(await db.siteShipment.count()).toBe(0);
    expect(balances.get("u1")).toBe(1000);
  });

  it("rolls back the lock when the customer can't cover the fee", async () => {
    await expect(createShipment(deps, base({ customerId: "u2", copyIds: ["c36"] }))).rejects.toMatchObject({ code: "INSUFFICIENT_BITS" });
    expect(await statusOf("c36")).toBe("VAULTED");
    expect(await db.siteShipment.count()).toBe(0);
  });

  it("gives the last copy to exactly one of two simultaneous requests", async () => {
    const results = await Promise.allSettled([
      createShipment(deps, base({ copyIds: ["c5"], idempotencyKey: "a" })),
      createShipment(deps, base({ copyIds: ["c5", "c6"], idempotencyKey: "b" })),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.siteShipment.count()).toBe(1);
  });

  it("blocks excluded states and bad carrier addresses before touching copies", async () => {
    await expect(createShipment(deps, base({ address: { ...toAddr, state: "WA" } }))).rejects.toMatchObject({ code: "EXCLUDED_STATE" });
    await expect(createShipment(deps, base({ billing: { country: "US", state: "UT" } }))).rejects.toMatchObject({ code: "EXCLUDED_STATE" });
    shippo.invalid = true;
    await expect(createShipment(deps, base())).rejects.toMatchObject({ code: "ADDRESS_INVALID", details: ["Address not found"] });
    expect(await statusOf("c1")).toBe("VAULTED");
  });

  it("refuses USD fees until card payments are enabled", async () => {
    await expect(createShipment(deps, base({ method: "USD", paymentRef: "pay_1" }))).rejects.toMatchObject({ code: "USD_DISABLED" });
  });

  it("cancels before a label: copies back to the vault, fee refunded once", async () => {
    const { shipment } = await createShipment(deps, base());
    await cancelShipment(deps, shipment.id, "staff:t", "customer asked");
    await cancelShipment(deps, shipment.id, "staff:t", "double click");
    expect(await statusOf("c1")).toBe("VAULTED");
    expect(balances.get("u1")).toBe(1000);
  });

  it("shipping hold: no label until the new-payment hold ends or staff release it; big shipments need an OK", async () => {
    const until = new Date("2026-11-27T00:00:00Z");
    balances.set("u1", 5000); // two paid shipments in this test
    const held = await createShipment({ ...deps, hold: async () => ({ holdUntil: until, approvalNeeded: false, reasons: ["new_money"] }) }, base());
    expect(held.shipment).toMatchObject({ status: "PAID", holdReason: "new_money", approvalNeeded: false });
    // The 48-hour promise starts when the hold ends.
    expect(held.shipment.processBy.toISOString()).toBe("2026-11-29T00:00:00.000Z");
    await expect(buyLabel(deps, held.shipment.id, "staff:a")).rejects.toMatchObject({ code: "ON_HOLD" });
    expect(shippo.labels).toBe(0);
    const q = await shippingQueue(db, new Date("2026-11-25T12:00:00Z"));
    expect(q.find((r) => r.id === held.shipment.id)?.held).toMatch(/new-payment hold/);
    // After the hold passes, the label goes through without a release.
    const later = { ...deps, now: () => new Date("2026-11-27T00:00:01Z") };
    await expect(buyLabel(later, held.shipment.id, "staff:a")).resolves.toMatchObject({ status: "LABEL_PURCHASED" });

    const big = await createShipment({ ...deps, hold: async () => ({ holdUntil: null, approvalNeeded: true, reasons: ["big_shipment"] }) }, base({ copyIds: ["c3"], idempotencyKey: "click-big" }));
    await expect(buyLabel(later, big.shipment.id, "staff:a")).rejects.toMatchObject({ code: "ON_HOLD" });
    const released = await releaseShipmentHold(deps, big.shipment.id, "staff:trevor");
    expect(released).toMatchObject({ approvedBy: "staff:trevor" });
    expect(released.approvedAt).toBeTruthy();
    const ev = await db.siteShipmentEvent.findFirst({ where: { shipmentId: big.shipment.id, kind: "hold_released" } });
    expect(ev).toBeTruthy();
    await expect(buyLabel(deps, big.shipment.id, "staff:a")).resolves.toMatchObject({ status: "LABEL_PURCHASED" });
  });

  it("buys exactly one label when staff double-click, picks Ground Advantage, then can't cancel", async () => {
    const { shipment } = await createShipment(deps, base());
    const results = await Promise.allSettled([buyLabel(deps, shipment.id, "staff:a"), buyLabel(deps, shipment.id, "staff:b")]);
    expect(shippo.labels).toBe(1);
    expect(results.some((r) => r.status === "fulfilled")).toBe(true);
    const s = await db.siteShipment.findUniqueOrThrow({ where: { id: shipment.id } });
    expect(s).toMatchObject({ status: "LABEL_PURCHASED", service: "Ground Advantage", postageCents: 495, trackingNumber: "94001" });
    await expect(cancelShipment(deps, shipment.id, "staff:a", "x")).rejects.toMatchObject({ code: "WRONG_STATE" });
  });

  it("follows tracking webhooks: re-reads Shippo, dedupes, ignores stale events, emails once each", async () => {
    const { shipment } = await createShipment(deps, base());
    await buyLabel(deps, shipment.id, "staff:a");
    const hook = { event: "track_updated", data: { tracking_number: "94001", carrier: "usps", tracking_status: { status: "DELIVERED" } } };

    // Body says DELIVERED, Shippo says PRE_TRANSIT: nothing changes.
    expect(await handleTrackingWebhook(deps, hook)).toMatchObject({ ignored: "pre_transit" });

    shippo.tracking["94001"] = { carrier: "usps", trackingNumber: "94001", status: "TRANSIT", detail: "Accepted", at: "2026-11-26T15:00:00Z", eta: null };
    await handleTrackingWebhook(deps, hook);
    await handleTrackingWebhook(deps, hook); // duplicate delivery
    expect(await statusOf("c1")).toBe("SHIPPED");

    shippo.tracking["94001"] = { carrier: "usps", trackingNumber: "94001", status: "DELIVERED", detail: "Front door", at: "2026-11-28T18:00:00Z", eta: null };
    expect(await handleTrackingWebhook(deps, hook)).toMatchObject({ status: "DELIVERED" });

    shippo.tracking["94001"] = { carrier: "usps", trackingNumber: "94001", status: "TRANSIT", detail: "late scan", at: "2026-11-27T01:00:00Z", eta: null };
    expect(await handleTrackingWebhook(deps, hook)).toMatchObject({ status: "DELIVERED" });

    expect(await handleTrackingWebhook(deps, { event: "track_updated", data: { tracking_number: "nope" } })).toMatchObject({ ignored: "unknown_number" });
    expect(mailer.sent.map((m) => m.subject)).toEqual([
      "Shipment Requested: 2 Cards",
      "Your Cards Have Shipped",
      "Your Cards Were Delivered",
    ]);
  });

  it("EasyPost path: buys on the rate's shipment and follows tracker.updated webhooks", async () => {
    const { shipment } = await createShipment(deps, base());
    await buyLabel(deps, shipment.id, "staff:a");
    expect(shippo.boughtOn).toEqual([expect.any(String)]);
    const ev = await db.siteShipmentEvent.findFirstOrThrow({ where: { shipmentId: shipment.id, kind: "label_purchased" } });
    expect(ev.detail).toMatchObject({ carrier: expect.any(String) });
    const hook = { object: "Event", description: "tracker.updated", result: { object: "Tracker", tracking_code: "94001", carrier: "USPS", status: "delivered" } };
    expect(await handleEasyPostWebhook(deps, { description: "batch.updated", result: {} })).toMatchObject({ ignored: "event" });
    expect(await handleEasyPostWebhook(deps, hook)).toMatchObject({ ignored: "pre_transit" }); // re-read says not moving yet
    shippo.tracking["94001"] = { carrier: "usps", trackingNumber: "94001", status: "DELIVERED", detail: "Mailbox", at: "2026-11-28T18:00:00Z", eta: null };
    expect(await handleEasyPostWebhook(deps, hook)).toMatchObject({ status: "DELIVERED" });
    const last = await db.siteShipmentEvent.findFirstOrThrow({ where: { shipmentId: shipment.id, kind: "status" }, orderBy: { createdAt: "desc" } });
    expect(last.actor).toBe("easypost");
    expect(await statusOf("c1")).toBe("SHIPPED");
  });

  it("Fix Card swap: replacement becomes the customer's locked copy, old copy goes back to stock unfiled", async () => {
    const { shipment } = await createShipment(deps, base());
    const fixed = await fixShipmentCard(deps, shipment.id, { action: "swap", copyId: "c1", revision: shipment.updatedAt.toISOString() }, "staff:a");
    expect(fixed.items.map((i) => i.copyId).sort()).toEqual(["c2", "spare-b"]);
    expect(fixed.items.find((i) => i.copyId === "spare-b")).toMatchObject({ slot: 10005, pocket: 1, image: "https://img.test/spare-b.webp" });
    const old = await db.siteCopy.findUniqueOrThrow({ where: { id: "c1" } });
    expect(old).toMatchObject({ status: "DRAFT", ownerId: null, orderId: null, slot: null, pocket: null });
    expect(await db.siteCopy.findUniqueOrThrow({ where: { id: "spare-b" } })).toMatchObject({ status: "SHIP_LOCKED", ownerId: "u1", orderId: shipment.id });
    expect(await db.siteCopyEvent.count({ where: { copyId: { in: ["c1", "spare-b"] } } })).toBeGreaterThanOrEqual(3);
    // Stale revision from the desk is refused.
    await expect(fixShipmentCard(deps, shipment.id, { action: "swap", copyId: "c2", revision: shipment.updatedAt.toISOString() }, "staff:a")).rejects.toMatchObject({ code: "WRONG_STATE" });
    // Next swap of the same printing takes the other filed spare, never the unfiled one, then runs out.
    await fixShipmentCard(deps, shipment.id, { action: "swap", copyId: "spare-b" }, "staff:a");
    await expect(fixShipmentCard(deps, shipment.id, { action: "swap", copyId: "spare-a" }, "staff:a")).rejects.toMatchObject({ name: "CopyLockError" });
    expect(await db.siteCopy.findUniqueOrThrow({ where: { id: "spare-unfiled" } })).toMatchObject({ status: "FOR_SALE" });
  });

  it("Fix Card remove: card returns to the customer's vault, last card can't be removed, no fixes after label", async () => {
    const { shipment } = await createShipment(deps, base());
    const fixed = await fixShipmentCard(deps, shipment.id, { action: "remove", copyId: "c1" }, "staff:a");
    expect(fixed).toMatchObject({ cardCount: 1, feeBits: 600 });
    expect(await db.siteCopy.findUniqueOrThrow({ where: { id: "c1" } })).toMatchObject({ status: "VAULTED", ownerId: "u1", orderId: null, slot: 10001 });
    await expect(fixShipmentCard(deps, shipment.id, { action: "remove", copyId: "c2" }, "staff:a")).rejects.toMatchObject({ code: "WRONG_STATE" });
    await buyLabel(deps, shipment.id, "staff:a");
    await expect(fixShipmentCard(deps, shipment.id, { action: "swap", copyId: "c2" }, "staff:a")).rejects.toMatchObject({ code: "WRONG_STATE" });
  });

  it("Fix Card and Buy Label at the same moment: one wins cleanly", async () => {
    const { shipment } = await createShipment(deps, base());
    await Promise.allSettled([
      buyLabel(deps, shipment.id, "staff:a"),
      fixShipmentCard(deps, shipment.id, { action: "swap", copyId: "c1" }, "staff:b"),
    ]);
    const s = await db.siteShipment.findUniqueOrThrow({ where: { id: shipment.id }, include: { items: true } });
    const locked = await db.siteCopy.findMany({ where: { orderId: shipment.id, status: "SHIP_LOCKED" } });
    expect(locked.map((c) => c.id).sort()).toEqual(s.items.map((i) => i.copyId).sort());
    expect(shippo.labels).toBeLessThanOrEqual(1);
  });

  it("desk: form posts swap, buy label and report errors back to the page", async () => {
    const { shipment } = await createShipment(deps, base());
    const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
    let to = await deskAction(deps, form({ intent: "swap", shipmentId: shipment.id, copyId: "c1" }), "staff:t");
    expect(to).toContain("msg=");
    to = await deskAction(deps, form({ intent: "remove", shipmentId: shipment.id, copyId: "nope" }), "staff:t");
    expect(new URL(to, "https://x").searchParams.get("err")).toContain("no longer on this shipment");
    to = await deskAction(deps, form({ intent: "label", shipmentId: shipment.id }), "staff:t");
    expect(new URL(to, "https://x").searchParams.get("msg")).toContain("Label bought: USPS 9400");
    const view = await loadDesk(deps, new URL(`https://site.test/staff/shipping?id=${shipment.id}`));
    expect(view.selected?.status).toBe("LABEL_PURCHASED");
  });

  it("says when the ZIP code belongs to another state, and lets staff test from an excluded-state connection", async () => {
    shippo.carrierState = "AL"; // e.g. state changed to FL but ZIP 35758 left in place
    await expect(createShipment(deps, base({ address: { ...toAddr, state: "FL", zip: "35758" } }))).rejects.toThrow("That ZIP code is in AL, not FL.");
    expect(await statusOf("c1")).toBe("VAULTED");
    shippo.carrierState = null;
    const geoDeps = { ...deps, geo: async () => ({ country: "US", region: "WA" }) };
    await expect(createShipment(geoDeps, base({ ip: "8.8.8.8" }))).rejects.toThrow(/internet connection looks like it's in WA/);
    const { shipment } = await createShipment(geoDeps, base({ ip: "8.8.8.8", staffTest: true, idempotencyKey: "staff-1" }));
    expect(shipment.status).not.toBe("FAILED");
  });

  it("ships for an account with a delivered order when the connection looks like an excluded state (SITE_REGION_PROOF)", async () => {
    const c = await db.siteCustomer.create({ data: { email: "ship-proof@cardbit.test" } });
    await db.siteCopy.updateMany({ where: { id: { in: ["c1", "c2"] } }, data: { ownerId: c.id } });
    balances.set(c.id, 1000);
    const geoDeps = { ...deps, geo: async () => ({ country: "US", region: "WA" }) };
    const req = base({ customerId: c.id, ip: "8.8.8.8", idempotencyKey: "proof-1" });
    process.env.SITE_REGION_PROOF = "on";
    try {
      await expect(createShipment(geoDeps, req)).rejects.toThrow(/looks like it's in WA/);
      await db.siteTopup.create({ data: { customerId: c.id, status: "CREDITED", cents: 1000, baseBits: 1000, bonusBits: 0, provider: "stripe", billingState: "TX", billingZip: "" } as never });
      await db.siteShipment.create({ data: { customerId: c.id, status: "DELIVERED", toName: "A", toAddress: toAddr, addressValidated: true, cardCount: 1, feeKind: "FREE", idempotencyKey: "proof-0", processBy: new Date(), deliveredAt: new Date() } });
      const { shipment } = await createShipment(geoDeps, req);
      expect(shipment.status).toBe("PAID");
    } finally {
      delete process.env.SITE_REGION_PROOF;
      await db.siteTopup.deleteMany({ where: { customerId: c.id } });
      await db.siteCustomer.delete({ where: { id: c.id } });
    }
  });

  it("desk system check: ship-from + rates, test email; billing defaults to the delivery address", async () => {
    const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
    let to = await deskAction(deps, form({ intent: "selftest-address" }), "staff:t");
    expect(new URL(to, "https://x").searchParams.get("msg")).toContain("Ground Advantage");
    to = await deskAction(deps, form({ intent: "selftest-email", to: "staff@example.com" }), "staff:t", { db, mailer, env: {} });
    expect(new URL(to, "https://x").searchParams.get("msg")).toContain("Test email sent");
    const { shipment } = await createShipment(deps, base({ billing: null, idempotencyKey: "nobill" }));
    expect(shipment.status).toBe("PAID");
    await expect(createShipment(deps, base({ billing: null, address: { ...toAddr, state: "WA" }, idempotencyKey: "wa" }))).rejects.toMatchObject({ code: "EXCLUDED_STATE" });
  });

  describe("box map and filing (Trevor, Dec 23 2026)", () => {
    // Row 1 of Box 1 holds c1-c20 in slot 1, c21-c40 in slot 2 and two spares in slot 5 (last position 82).
    const row1 = async () => (await boxSummary(db)).find((r) => r.box === 1 && r.row === 1)!;
    const receipt = (key: string, over: Record<string, unknown> = {}) => ({
      eventKey: key, quantity: 1, title: "Pidgey - 1/100", game: "pokemon", setName: "Test", number: "1/100", name: "Pidgey", finish: "Normal",
      language: "English", condition: "Near Mint", firstSlot: 10001, lastSlot: 10030, area: "Box 1 · Row 1", ...over,
    });
    beforeEach(async () => {
      await db.siteIntakeReceipt.deleteMany();
      await db.siteCopy.deleteMany({ where: { id: { in: ["spare-a", "spare-b"] } } });
    });

    it("cards leave the map when the label is made, and come back if it's canceled", async () => {
      expect(await row1()).toMatchObject({ here: 40, last: 40, empty: {} });
      const { shipment } = await createShipment(deps, base({ copyIds: ["c2", "c21"] }));
      expect(await row1()).toMatchObject({ here: 40, empty: {} }); // requested, still in the box
      await buyLabel(deps, shipment.id, "staff:a");
      expect(await row1()).toMatchObject({ here: 38, last: 40, empty: { 1: [2], 2: [1] } });
      await voidLabel(deps, shipment.id, "staff:a", "wrong carrier");
      expect(await row1()).toMatchObject({ here: 40, empty: {} });
      await buyLabel(deps, shipment.id, "staff:a");
      await markShipped(deps, shipment.id, "staff:a");
      expect(await row1()).toMatchObject({ here: 38, last: 40, empty: { 1: [2], 2: [1] } });
    });

    it("end files after the row's last card; gaps files only in empty pockets, then says so", async () => {
      const { shipment } = await createShipment(deps, base({ copyIds: ["c2", "c35"] }));
      await buyLabel(deps, shipment.id, "staff:a");
      const end = await receiveSiteIntake(db, receipt("end:1", { quantity: 2, place: "end" }));
      expect(end.copies.map((c) => [c.slot, c.pocket])).toEqual([[10003, 1], [10003, 2]]);
      const gaps = await receiveSiteIntake(db, receipt("gaps:1", { quantity: 2, place: "gaps" }));
      expect(gaps.copies.map((c) => [c.slot, c.pocket])).toEqual([[10001, 2], [10002, 15]]);
      expect(await receiveSiteIntake(db, receipt("gaps:1", { quantity: 2, place: "gaps" }))).toEqual(gaps); // a retry places nothing new
      expect(await db.siteCopy.findUniqueOrThrow({ where: { id: "c2" } })).toMatchObject({ status: "SHIP_LOCKED", slot: null, pocket: null });
      const items = await db.siteShipmentItem.findMany({ where: { shipmentId: shipment.id }, orderBy: { copyId: "asc" } });
      expect(items.map((i) => [i.slot, i.pocket])).toEqual([[10001, 2], [10002, 15]]); // the packing slip still knows
      expect(await row1()).toMatchObject({ here: 42, last: 42, empty: {} });
      await expect(receiveSiteIntake(db, receipt("gaps:2", { place: "gaps" }))).rejects.toThrow("doesn't have enough empty spots left");
      await expect(receiveSiteIntake(db, receipt("bad:1", { place: "middle" }))).rejects.toThrow("place must be");
      await markShipped(deps, shipment.id, "staff:a"); // still ships normally with its pocket reused
      expect(await statusOf("c2")).toBe("SHIPPED");
      expect(await row1()).toMatchObject({ here: 42, last: 42 });
    });

    it("a finished row with gaps refuses end, and nothing is placed when there aren't enough gaps", async () => {
      await db.siteCopy.update({ where: { id: "c40" }, data: { slot: 10030, pocket: 20 } });
      await db.siteCopy.update({ where: { id: "c3" }, data: { status: "SHIPPED" } });
      await expect(receiveSiteIntake(db, receipt("end:2", { place: "end" }))).rejects.toThrow("Box 1 · Row 1 has no room for this card");
      const before = await db.siteCopy.count();
      await expect(receiveSiteIntake(db, receipt("gaps:3", { quantity: 2, place: "gaps", lastSlot: 10001 }))).rejects.toThrow("enough empty spots");
      expect(await db.siteCopy.count()).toBe(before);
      expect((await db.siteCopy.findUniqueOrThrow({ where: { id: "c3" } })).slot).toBe(10001);
    });

    it("slab rows work the same way", async () => {
      const slab = (key: string, cert: string, place: string) =>
        receipt(key, { kind: "slab", grader: "PSA", grade: "10", certNumber: cert, condition: "PSA 10", firstSlot: 200001, lastSlot: 200001, area: "Slab Box 1 · Row 1", place });
      const placed = [];
      for (const n of [1, 2, 3]) placed.push((await receiveSiteIntake(db, slab(`slab:${n}`, `10${n}`, "end"))).copies[0]);
      expect(placed.map((c) => c.pocket)).toEqual([1, 2, 3]);
      await db.siteCopy.update({ where: { id: placed[1].id }, data: { status: "SHIPPED" } });
      expect(await slabBoxSummary(db)).toEqual([{ box: 1, row: 1, slabs: 3, here: 2, last: 3, empty: [2] }]);
      expect((await receiveSiteIntake(db, slab("slab:4", "104", "end"))).copies[0].pocket).toBe(4);
      expect((await receiveSiteIntake(db, slab("slab:5", "105", "gaps"))).copies[0].pocket).toBe(2);
      expect(await slabBoxSummary(db)).toEqual([{ box: 1, row: 1, slabs: 4, here: 4, last: 4, empty: [] }]);
    });
  });

  it("lists overdue paid shipments for staff", async () => {
    const { shipment } = await createShipment(deps, base());
    const q = await shippingQueue(db, new Date("2026-11-28T00:00:00Z"));
    expect(q.find((r) => r.id === shipment.id)?.overdue).toBe(true);
    await buyLabel(deps, shipment.id, "staff:a");
    await markShipped(deps, shipment.id, "staff:a");
    expect((await shippingQueue(db)).some((r) => r.id === shipment.id)).toBe(false);
  });

  it("outbox: one send per dedupe key, sign-in codes never stored, failures retried", async () => {
    await sendEmail({ db, mailer, env: {} }, "signin_code", "Ash@Example.com", { code: "123456", minutes: 10 }, "otp-1");
    await sendEmail({ db, mailer, env: {} }, "signin_code", "ash@example.com", { code: "123456", minutes: 10 }, "otp-1");
    expect(mailer.sent).toHaveLength(1);
    const row = await db.siteEmail.findFirstOrThrow({ where: { kind: "signin_code" } });
    expect(JSON.stringify(row.payload)).not.toContain("123456");
    expect(row.to).toBe("ash@example.com");

    let fail = true;
    const flaky = { live: true, async send() { if (fail) throw new Error("timeout"); return { id: "em_9" }; } };
    const r1 = await sendEmail({ db, mailer: flaky, env: {} }, "buyback_confirmation", "ash@example.com", { cards: [{ title: "X", bits: 100 }], totalBits: 100, balanceBits: 200 }, "bb-1");
    expect(r1.status).toBe("FAILED");
    fail = false;
    const later = new Date(Date.now() + 5 * 60_000);
    expect(await sendPendingEmails({ db, mailer: flaky, env: {} }, later)).toMatchObject({ sent: 1 });
    expect((await db.siteEmail.findUniqueOrThrow({ where: { id: r1.id } })).status).toBe("SENT");
  });

  it("Card Broker desk: packages, weight, all rates with cheapest pre-selected, label with chosen package", async () => {
    const act = (b: Record<string, unknown>) => brokerShippingAction(deps, b, "cardbroker:emily@poke-collect.com");
    const { shipment } = await createShipment(deps, base({ copyIds: ["c1", "c2", "c3"] }));

    // No saved packages yet: built-in sizes still quote.
    const d0 = await act({ intent: "detail", id: shipment.id, rates: true });
    expect(d0).toMatchObject({ packages: [], plan: { packageId: null, auto: true } });

    const saved = await act({ intent: "package-save", package: { name: "Small Mailer", kind: "mailer", lengthIn: 7.5, widthIn: 5.5, heightIn: 0.5, weightOz: 0.4, maxCards: 8 } });
    expect(saved).toMatchObject({ ok: true, packages: [{ name: "Small Mailer", kind: "MAILER", isDefault: true }] }); // first one is default
    await act({ intent: "package-save", package: { name: "Box", kind: "BOX", lengthIn: 8, widthIn: 6, heightIn: 4, weightOz: 3.2, maxCards: 120 } });
    await act({ intent: "settings-save", ozPerCard: 0.3, packingOz: 0.2 });
    await expect(act({ intent: "package-save", package: { name: "", lengthIn: 1, widthIn: 1, heightIn: 1, weightOz: 1 } })).rejects.toMatchObject({ status: 422 });

    const d1 = (await act({ intent: "detail", id: shipment.id, rates: true })) as Record<string, any>;
    // 3 cards fit the small mailer: 0.4 + 3 × 0.3 + 0.2 = 1.5 oz.
    expect(d1.plan).toMatchObject({ packageName: "Small Mailer", auto: true, weight: { totalOz: 1.5, cardsOz: 0.9 } });
    expect(d1.rates.map((r: { cents: number }) => r.cents)).toEqual([495, 910]); // cheapest first
    expect(d1.suggested).toBe("r_ga");
    expect(shippo.lastParcel).toMatchObject({ length: 7.5, weightOz: 1.5 });

    // Staff choose the box and a scale weight; rates re-quote with that parcel.
    const box = d1.packages.find((p: { name: string }) => p.name === "Box");
    const d2 = (await act({ intent: "detail", id: shipment.id, rates: true, packageId: box.id, weightOz: 4.04 })) as Record<string, any>;
    expect(d2.plan).toMatchObject({ packageId: box.id, auto: false, weight: { calculatedOz: 4.3, overrideOz: 4.04, totalOz: 4.1 } });
    expect(shippo.lastParcel).toMatchObject({ length: 8, height: 4, weightOz: 4.1 });

    const bought = (await act({ intent: "label", id: shipment.id, rateId: "r_pri", service: "usps_priority", packageId: box.id, weightOz: 4.04 })) as Record<string, any>;
    expect(bought.shipment).toMatchObject({ status: "LABEL_PURCHASED", postageCents: 910, canMarkShipped: true });
    const row = await db.siteShipment.findUniqueOrThrow({ where: { id: shipment.id } });
    expect(row).toMatchObject({ packageId: box.id, weightOz: 4.1 });
    const ev = await db.siteShipmentEvent.findFirstOrThrow({ where: { shipmentId: shipment.id, kind: "label_purchased" } });
    expect(ev.actor).toBe("cardbroker:emily@poke-collect.com");
    expect(ev.detail).toMatchObject({ package: "Box", weightOz: 4.1 });

    // Queue, slip, shipped.
    const q = (await act({ intent: "queue" })) as Record<string, any>;
    expect(q.shipments[0]).toMatchObject({ id: shipment.id, email: null, items: [{ location: expect.any(String), image: expect.stringContaining("img.test") }, {}, {}] });
    expect(((await act({ intent: "slip", id: shipment.id })) as { html: string }).html).toContain("Packing Slip");
    expect(await act({ intent: "shipped", id: shipment.id })).toMatchObject({ ok: true, shipment: { status: "IN_TRANSIT" } });
    // A second Buy Label (stale tab) returns the existing label instead of buying another.
    expect(await act({ intent: "label", id: shipment.id })).toMatchObject({ shipment: { trackingNumber: row.trackingNumber } });
    expect(shippo.labels).toBe(1);

    // Removing the default moves it to the remaining package.
    const small = d1.packages.find((p: { name: string }) => p.name === "Small Mailer");
    expect(await act({ intent: "package-delete", packageId: small.id })).toMatchObject({ packages: [{ name: "Box", isDefault: true }] });
    await expect(act({ intent: "detail", id: "nope" })).rejects.toMatchObject({ status: 404 });
  });
  it("Card Broker desk: Cancel Label voids the wrong label, returns to To Ship, and a new label can be bought", async () => {
    const act = (b: Record<string, unknown>) => brokerShippingAction(deps, b, "cardbroker:emily@poke-collect.com");
    shippo.refundAnswer = "QUEUED";
    const { shipment } = await createShipment(deps, base({ copyIds: ["c1", "c2"] }));
    const before = (await act({ intent: "detail", id: shipment.id })) as Record<string, any>;
    expect(before.shipment.canVoidLabel).toBe(false); // nothing to void yet
    await expect(act({ intent: "void", id: shipment.id })).rejects.toMatchObject({ status: 409 });

    const bought = (await act({ intent: "label", id: shipment.id, rateId: "r_pri", service: "usps_priority" })) as Record<string, any>;
    expect(bought.shipment).toMatchObject({ status: "LABEL_PURCHASED", canVoidLabel: true });
    const tx = (await db.siteShipment.findUniqueOrThrow({ where: { id: shipment.id } })).shippoTransactionId!;

    // Provider refuses (used label): stays Label Printed, nothing cleared.
    shippo.refundAnswer = "ERROR";
    await expect(act({ intent: "void", id: shipment.id })).rejects.toMatchObject({ status: 409 });
    expect(await db.siteShipment.findUniqueOrThrow({ where: { id: shipment.id } })).toMatchObject({ status: "LABEL_PURCHASED", shippoTransactionId: tx });

    // Two clicks at once: one void reaches the provider.
    shippo.refundAnswer = "QUEUED";
    shippo.refunds = [];
    const both = await Promise.allSettled([act({ intent: "void", id: shipment.id }), act({ intent: "void", id: shipment.id })]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(shippo.refunds).toEqual([tx]);
    const after = await db.siteShipment.findUniqueOrThrow({ where: { id: shipment.id }, include: { items: true } });
    expect(after).toMatchObject({ status: "PAID", shippoTransactionId: null, trackingNumber: null, labelUrl: null, carrier: null, postageCents: null });
    expect(after.items).toHaveLength(2); // cards stay on the shipment
    const ev = await db.siteShipmentEvent.findFirstOrThrow({ where: { shipmentId: shipment.id, kind: "label_voided" } });
    expect(ev).toMatchObject({ fromStatus: "LABEL_PURCHASED", toStatus: "PAID", actor: "cardbroker:emily@poke-collect.com" });
    expect(ev.detail).toMatchObject({ transactionId: tx, refundStatus: "QUEUED", cents: 910 });

    // Back in To Ship; buy the right label.
    const again = (await act({ intent: "label", id: shipment.id, rateId: "r_ga", service: "usps_ground_advantage" })) as Record<string, any>;
    expect(again.shipment).toMatchObject({ status: "LABEL_PURCHASED", postageCents: 495 });

    // Once the carrier scans it, Cancel Label is gone.
    await db.siteShipment.update({ where: { id: shipment.id }, data: { trackingStatus: "TRANSIT" } });
    expect(((await act({ intent: "detail", id: shipment.id })) as Record<string, any>).shipment.canVoidLabel).toBe(false);
    await expect(act({ intent: "void", id: shipment.id })).rejects.toMatchObject({ status: 409 });
  });
  it("Card Broker desk: Restore Shipment undoes a mistaken cancel with the same cards, only while they're still vaulted", async () => {
    const act = (b: Record<string, unknown>) => brokerShippingAction(deps, b, "cardbroker:momo@poke-collect.com");
    const { shipment } = await createShipment(deps, base({ copyIds: ["c1", "c2"] }));
    await act({ intent: "cancel", id: shipment.id });
    const canceled = (await act({ intent: "detail", id: shipment.id })) as Record<string, any>;
    expect(canceled.shipment).toMatchObject({ status: "CANCELED", canRestore: true, canCancel: false });
    const both = await Promise.allSettled([act({ intent: "restore", id: shipment.id }), act({ intent: "restore", id: shipment.id })]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const back = await db.siteShipment.findUniqueOrThrow({ where: { id: shipment.id }, include: { items: true } });
    expect(back).toMatchObject({ status: "PAID", canceledAt: null });
    expect(await db.siteShipmentEvent.count({ where: { shipmentId: shipment.id, kind: "restored" } })).toBe(1);
    expect(await act({ intent: "label", id: shipment.id, rateId: "r_ga", service: "usps_ground_advantage" })).toMatchObject({ shipment: { status: "LABEL_PURCHASED" } });
    await expect(act({ intent: "restore", id: shipment.id })).rejects.toMatchObject({ status: 409 });
  });
});
