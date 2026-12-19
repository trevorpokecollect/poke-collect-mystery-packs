import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { balanceOf } from "../core/ledger.server";
import { topupCreditedBits } from "../payments/topup-credit.server";
import {
  applyMilestoneBoost,
  claimMilestoneShip,
  claimMilestones,
  clawMilestones,
  collectorRings,
  milestoneAt,
  milestoneBoostOffer,
  milestoneIndex,
  milestoneShipCount,
  milestoneShipReady,
  milestoneView,
  milestonesThrough,
} from "./milestones.server";

describe("Collector Milestones schedule", () => {
  it("follows the approved schedule", () => {
    const steps = milestonesThrough(100_000).map((m) => [m.cents / 100, m.reward, m.ring]);
    expect(steps.slice(0, 9)).toEqual([
      [25, "ring", "collector-bronze"],
      [50, "bits", null],
      [75, "boost", null],
      [100, "bits", "collector-silver"],
      [150, "ship", null],
      [200, "bits", null],
      [250, "boost", "collector-gold"],
      [300, "bits", null],
      [350, "ship", null],
    ]);
    expect(milestoneAt(milestoneIndex(50_000))).toMatchObject({ reward: "bits", ring: "collector-cobalt" });
    expect(milestoneAt(milestoneIndex(100_000))).toMatchObject({ reward: "bits", ring: "collector-prism" });
    expect(milestoneIndex(12_500)).toBe(-1);
    for (let i = 0; i < 60; i++) expect(milestoneIndex(milestoneAt(i).cents)).toBe(i);
  });

  it("stays near 5% of lifetime paid at face value when every reward is used", () => {
    // Bonus Cardbits at face value, a boost at its 150 cap, a Free Shipment at the 600 Cardbits fee.
    const cost = (paid: number) => milestonesThrough(paid).reduce((n, m) => n + m.bits + (m.reward === "boost" ? 150 : m.reward === "ship" ? 600 : 0), 0);
    // At face value with every reward fully used this is about 5%; real cost is lower (boosts below the cap, label cost
    // under the fee, bonus Cardbits spent at the loop margin), which is the ~2.9% estimate Trevor approved.
    for (const paid of [20_000, 50_000, 100_000]) expect(cost(paid) / paid).toBeLessThan(0.055);
  });
});

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });

describe.skipIf(!url)("Collector Milestones", () => {
  const ids: string[] = [];
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  afterAll(async () => {
    await db.sitePlayEvent.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteShipment.deleteMany({ where: { customerId: { in: ids } } }).catch(() => {});
    await db.siteLedger.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteWallet.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteTopup.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteCustomer.deleteMany({ where: { id: { in: ids } } });
    await db.$disconnect();
  });
  const mk = async () => {
    const c = await db.siteCustomer.create({ data: { email: `ms-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com` } });
    ids.push(c.id);
    return c.id;
  };
  let n = 0;
  const topup = (customerId: string, cents: number, status = "CREDITED") =>
    db.siteTopup.create({ data: { customerId, baseBits: cents, bonusBits: 0, cents, status, paymentId: `ms:${Date.now()}:${n++}`, billingState: "TX", billingZip: "75001" } });

  it("shows nothing claimable for free players and the $25 step as next", async () => {
    const c = await mk();
    const v = await milestoneView(db, c);
    expect(v).toMatchObject({ paidCents: 0, ready: [], claimed: 0, next: { cents: 2_500, needCents: 2_500 } });
    await expect(claimMilestones(db, c, 2_500)).rejects.toThrow("Isn't Unlocked Yet");
    expect((await claimMilestones(db, c, null)).claimed).toEqual([]);
  });

  it("claims reached steps once, pays Bonus Cardbits and rings, and takes them back on refund", async () => {
    const c = await mk();
    const t = await topup(c, 10_000);
    const v = await milestoneView(db, c);
    expect(v!.ready.map((m) => m.cents)).toEqual([2_500, 5_000, 7_500, 10_000]);
    expect(v!.next).toMatchObject({ cents: 15_000, reward: "ship", needCents: 5_000 });

    const one = await claimMilestones(db, c, 5_000);
    expect(one.bits).toBe(100);
    await expect(claimMilestones(db, c, 5_000)).rejects.toThrow("Already Claimed");
    const all = await claimMilestones(db, c, null);
    expect(all.claimed.map((m) => m.cents)).toEqual([2_500, 7_500, 10_000]);
    expect(all.bits).toBe(100);
    expect(await balanceOf(db, c)).toBe(200);
    expect([...(await collectorRings(db, c))].sort()).toEqual(["collector-bronze", "collector-silver"]);
    expect((await milestoneView(db, c))!.boostReady).toEqual({ pct: 10, maxBits: 150 });

    // Refund: lifetime paid drops to $0, so both Bonus Cardbits steps go back. Rings stay.
    await db.siteTopup.update({ where: { id: t.id }, data: { status: "REFUNDED" } });
    const taken = await db.$transaction((tx) => clawMilestones(tx, c, t.id, "REFUND"));
    expect(taken).toBe(200);
    expect(await balanceOf(db, c)).toBe(0);
    expect(await db.$transaction((tx) => clawMilestones(tx, c, t.id, "REFUND"))).toBe(0); // replay
    expect((await collectorRings(db, c)).has("collector-silver")).toBe(true);

    // Paying past them again makes the Bonus Cardbits steps claimable again (rings and the boost stay claimed).
    await topup(c, 10_000);
    const again = await milestoneView(db, c);
    expect(again!.ready.map((m) => m.cents)).toEqual([5_000, 10_000]);
    expect((await claimMilestones(db, c, null)).bits).toBe(200);
  });

  it("pays the Top-Up Boost once on the next top-up, capped at 150", async () => {
    const c = await mk();
    await topup(c, 7_500);
    await claimMilestones(db, c, null);
    const next = await topup(c, 5_000);
    const paid = await db.$transaction((tx) => applyMilestoneBoost(tx, { id: next.id, customerId: c, baseBits: 5_000 }));
    expect(paid).toBe(150); // 10% of 5,000 = 500, capped at 150
    expect(await db.$transaction((tx) => applyMilestoneBoost(tx, { id: next.id, customerId: c, baseBits: 5_000 }))).toBe(0);
    expect((await milestoneView(db, c))!.boostReady).toBeNull();
    // Refunding the boosted top-up takes the boost back.
    await db.siteTopup.update({ where: { id: next.id }, data: { status: "REFUNDED" } });
    const before = await balanceOf(db, c);
    await db.$transaction((tx) => clawMilestones(tx, c, next.id, "REFUND"));
    expect(before - (await balanceOf(db, c))).toBe(150);
  });

  it("applies a reached but unclaimed Top-Up Boost to the next top-up, shows it while buying, and counts it as added", async () => {
    const c = await mk();
    await topup(c, 7_500); // reaches $75 (boost), never presses Claim
    expect(await milestoneBoostOffer(db, c)).toEqual({ pct: 10, maxBits: 150, claimed: false });
    const next = await topup(c, 1_000);
    const paid = await db.$transaction((tx) => applyMilestoneBoost(tx, { id: next.id, customerId: c, baseBits: 1_000, cents: 1_000 }));
    expect(paid).toBe(100); // 10% of 1,000
    expect(await db.$transaction((tx) => applyMilestoneBoost(tx, { id: next.id, customerId: c, baseBits: 1_000, cents: 1_000 }))).toBe(0); // replay
    expect(await milestoneBoostOffer(db, c)).toBeNull();
    const v = await milestoneView(db, c);
    expect(v!.ready.map((m) => m.cents)).not.toContain(7_500); // the boost step now counts as claimed
    expect(await topupCreditedBits(db, { ...next, bonusBits: 0 })).toEqual({ bits: 1_100, extras: [{ key: "boost", label: "Top-Up Boost", bits: 100 }] });
  });

  it("never boosts the top-up that itself reaches the boost step", async () => {
    const c = await mk();
    await topup(c, 5_000);
    const crossing = await topup(c, 2_500); // lifetime paid $50 -> $75
    expect(await db.$transaction((tx) => applyMilestoneBoost(tx, { id: crossing.id, customerId: c, baseBits: 2_500, cents: 2_500 }))).toBe(0);
    expect(await milestoneBoostOffer(db, c)).toEqual({ pct: 10, maxBits: 150, claimed: false });
    await claimMilestones(db, c, 7_500);
    expect(await milestoneBoostOffer(db, c)).toEqual({ pct: 10, maxBits: 150, claimed: true });
  });

  it("uses a Free Shipment credit once, and gives it back when that shipment is canceled", async () => {
    const c = await mk();
    await topup(c, 15_000);
    await claimMilestones(db, c, 15_000);
    expect(await milestoneShipReady(db, c)).toBe(true);
    const ship = await db.siteShipment.create({ data: { customerId: c, toName: "Test", toAddress: {}, cardCount: 1, feeKind: "FREE", idempotencyKey: `ms-ship:${c}`, processBy: new Date() } });
    expect(await db.$transaction((tx) => claimMilestoneShip(tx, c, ship.id))).toBe(true);
    expect(await milestoneShipReady(db, c)).toBe(false);
    expect(await db.$transaction((tx) => claimMilestoneShip(tx, c, "other"))).toBe(false);
    await db.siteShipment.update({ where: { id: ship.id }, data: { status: "CANCELED" } });
    expect(await milestoneShipReady(db, c)).toBe(true);
  });

  it("uses reached Free Shipments that were never claimed (Dec 18 2026), one per shipment", async () => {
    const c = await mk();
    await topup(c, 50_100); // $501: the $150 and $350 Free Shipments reached, neither claimed
    expect(await milestoneShipCount(db, c)).toBe(2);
    expect(await milestoneShipReady(db, c)).toBe(true);
    const mkShip = (k: string) => db.siteShipment.create({ data: { customerId: c, toName: "Test", toAddress: {}, cardCount: 1, feeKind: "FREE", idempotencyKey: `ms-ship2:${c}:${k}`, processBy: new Date() } });
    const a = await mkShip("a");
    expect(await db.$transaction((tx) => claimMilestoneShip(tx, c, a.id))).toBe(true);
    expect(await milestoneShipCount(db, c)).toBe(1);
    const view = await milestoneView(db, c);
    expect(view!.ready.some((m) => m.cents === 15_000)).toBe(false); // auto-claimed, no longer on the Claim list
    expect(view!.ready.some((m) => m.cents === 35_000)).toBe(true);
    const b = await mkShip("b");
    expect(await db.$transaction((tx) => claimMilestoneShip(tx, c, b.id))).toBe(true);
    expect(await milestoneShipCount(db, c)).toBe(0);
    expect(await db.$transaction((tx) => claimMilestoneShip(tx, c, "other2"))).toBe(false);
    // Claiming everything later pays the Bonus Cardbits steps but no extra shipment.
    await claimMilestones(db, c, null);
    expect(await milestoneShipCount(db, c)).toBe(0);
    await db.siteShipment.update({ where: { id: a.id }, data: { status: "CANCELED" } });
    expect(await milestoneShipCount(db, c)).toBe(1);
  });
});
