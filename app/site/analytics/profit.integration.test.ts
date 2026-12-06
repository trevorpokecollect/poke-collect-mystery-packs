import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { profit } from "./profit.server";
import { pullFates } from "./pull-fates.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const env = { SITE_STAFF_EMAILS: "staff@cardbit.com" } as unknown as NodeJS.ProcessEnv;
const now = new Date("2026-12-02T18:00:00Z");
const at = (iso: string) => new Date(iso);

describe.skipIf(!url)("profit feed", () => {
  beforeAll(async () => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
    await db.$executeRawUnsafe(`TRUNCATE "SiteCopyEvent", "SiteCopy", "SiteOpening", "SiteTopup", "SiteSubscriptionPayment", "SiteSubscription", "SiteShipment", "SiteLedger", "SiteWallet", "SiteCustomer", "SitePack" CASCADE`);
    await db.siteCustomer.createMany({ data: [{ id: "cust", email: "a@example.com" }, { id: "staff", email: "staff@cardbit.com" }] });
    await db.sitePack.create({ data: { id: "cobalt", title: "Mystery Pack", priceBits: 1000 } });
    await db.siteTopup.createMany({
      data: [
        { customerId: "cust", baseBits: 5000, bonusBits: 0, cents: 5000, status: "CREDITED", billingState: "TX", billingZip: "75001", createdAt: at("2026-12-01T18:00:00Z") },
        { customerId: "staff", baseBits: 5000, bonusBits: 0, cents: 5000, status: "CREDITED", billingState: "TX", billingZip: "75001", createdAt: at("2026-12-01T18:00:00Z") },
        { customerId: "cust", baseBits: 1000, bonusBits: 0, cents: 1000, status: "REFUNDED", billingState: "TX", billingZip: "75001", createdAt: at("2026-12-01T18:00:00Z"), updatedAt: at("2026-12-02T15:00:00Z") },
      ],
    });
    await db.siteLedger.createMany({
      data: [
        { customerId: "cust", delta: 3000, balanceAfter: 3000, kind: "TOPUP", idempotencyKey: "old", createdAt: at("2026-11-20T18:00:00Z") },
        { customerId: "cust", delta: 5000, balanceAfter: 8000, kind: "TOPUP", idempotencyKey: "t1", createdAt: at("2026-12-01T18:00:00Z") },
        { customerId: "cust", delta: 500, balanceAfter: 8500, kind: "BONUS", idempotencyKey: "welcome:1", createdAt: at("2026-12-01T18:00:00Z") },
        { customerId: "cust", delta: -1000, balanceAfter: 7500, kind: "PACK", idempotencyKey: "p1", createdAt: at("2026-12-01T19:00:00Z") },
        { customerId: "staff", delta: 9999, balanceAfter: 9999, kind: "ADJUST", idempotencyKey: "s1", createdAt: at("2026-12-01T19:00:00Z") },
      ],
    });
    await db.siteWallet.createMany({ data: [{ customerId: "cust", balance: 7500 }, { customerId: "staff", balance: 9999 }] });
    await db.siteOpening.createMany({
      data: [
        { id: "o1", customerId: "cust", packId: "cobalt", priceBits: 1000, createdAt: at("2026-12-01T19:00:00Z") },
        { id: "o2", customerId: "staff", packId: "cobalt", priceBits: 1000, createdAt: at("2026-12-01T19:00:00Z") },
        { id: "o3", customerId: "cust", packId: "cobalt", priceBits: 0, demo: true, createdAt: at("2026-12-01T19:00:00Z") },
        // Free Welcome Pack: its own "welcome" source, never the pack's pulls (Trevor 2026-12-05).
        { id: "o4", customerId: "cust", packId: "cobalt", priceBits: 0, createdAt: at("2026-12-01T20:00:00Z") },
      ],
    });
    const copy = (id: string, demo = false) => ({ id, receiptKey: "r:" + id, printingKey: "pk", title: id, game: "pokemon", setName: "s", number: "1", name: id, finish: "Normal", language: "English", condition: "Near Mint", lookKey: "l" + id, faceKey: "f" + id, retailBits: 1200, demo });
    await db.siteCopy.createMany({ data: [copy("c1"), copy("c2"), copy("c3", true), copy("c4"), copy("c5")] });
    await db.siteCopyEvent.createMany({
      data: [
        { copyId: "c1", fromStatus: "POOLED", toStatus: "VAULTED", actor: "customer:cust", reason: "pack opening o1", createdAt: at("2026-12-01T19:00:00Z") },
        { copyId: "c1", fromStatus: "VAULTED", toStatus: "DRAFT", actor: "customer:cust", reason: "buyback 960 Cardbits", createdAt: at("2026-12-02T16:00:00Z") },
        { copyId: "c2", fromStatus: "POOLED", toStatus: "VAULTED", actor: "customer:staff", reason: "pack opening o2", createdAt: at("2026-12-01T19:00:00Z") },
        { copyId: "c3", fromStatus: "POOLED", toStatus: "VAULTED", actor: "customer:cust", reason: "pack opening o1", createdAt: at("2026-12-01T19:00:00Z") },
        { copyId: "c4", fromStatus: "POOLED", toStatus: "VAULTED", actor: "staff:x", reason: "demo pack o3", createdAt: at("2026-12-01T19:00:00Z") },
        { copyId: "c5", fromStatus: "POOLED", toStatus: "VAULTED", actor: "customer:cust", reason: "pack opening o4", createdAt: at("2026-12-01T20:00:00Z") },
        { copyId: "c5", fromStatus: "VAULTED", toStatus: "DRAFT", actor: "customer:cust", reason: "buyback 1020 Cardbits", createdAt: at("2026-12-02T16:30:00Z") },
      ],
    });
    await db.siteShipment.create({
      data: { customerId: "cust", status: "LABEL_PURCHASED", toName: "A", toAddress: {}, cardCount: 1, feeKind: "USD", feeCents: 600, idempotencyKey: "sh1", postageCents: 450, processBy: now, createdAt: at("2026-12-02T15:00:00Z") },
    });
  });
  afterAll(() => db.$disconnect());

  it("reports cash, card moves and unspent Cardbits without staff or demo", async () => {
    const r = (await profit(db, { from: "2026-12-01", to: "2026-12-02" }, { now, env }))!;
    const before = (await profit(db, { from: "2026-12-01", to: "2026-12-02", side: "compare" }, { now, env }))!;
    expect(before.range).toMatchObject({ from: "2026-11-01", to: "2026-11-02" }); // starts on the 1st: same days a month earlier
    expect(r.days.map((d) => d.day)).toEqual(["2026-12-01", "2026-12-02"]);
    expect(r.days[0]).toMatchObject({ topups: 2, topupCents: 6000, bonusBits: 500, adjustBits: 0 });
    expect(r.days[1]).toMatchObject({ refundCents: 1000, shipUsd: 1, shipCents: 600, postageCents: 450, labels: 1 });
    expect(r.moves).toEqual([
      { copyId: "c1", day: "2026-12-01", dir: 1, kind: "pack", source: "cobalt", bits: 0, retailBits: 1200 },
      { copyId: "c5", day: "2026-12-01", dir: 1, kind: "pack", source: "welcome", bits: 0, retailBits: 1200 },
      { copyId: "c1", day: "2026-12-02", dir: -1, kind: "sellback", source: "cobalt", bits: 960, retailBits: 1200 },
      { copyId: "c5", day: "2026-12-02", dir: -1, kind: "sellback", source: "welcome", bits: 1020, retailBits: 1200 },
    ]);
    expect([...r.openings].sort((a, b) => a.id.localeCompare(b.id))).toEqual([
      { id: "cobalt", title: "Mystery Pack", n: 1, bits: 1000 },
      { id: "welcome", title: "Welcome Packs (Free)", n: 1, bits: 0 },
    ]);
    expect(r.unspent).toEqual({ startBits: 3000, endBits: 7500, nowBits: 7500, holders: 1 });
    expect(r.shipping).toEqual([]); // both moved copies went back to stock
  });

  it("follows pulled cards by value band without staff, demo or spins", async () => {
    const r = await pullFates(db, { from: "2026-12-01", to: "2026-12-02" }, { now, env });
    const band = r.rows.find((x) => x.band === "10-25")!;
    expect(band.paid).toMatchObject({ pulls: 1, soldBack: 1, held: 0, soldBackBits: 960, valueBits: 1200 });
    expect(band.free).toMatchObject({ pulls: 1, soldBack: 1, soldBackBits: 1020 });
    expect(r.rows.reduce((s, x) => s + x.paid.pulls + x.free.pulls, 0)).toBe(2);
  });
});
