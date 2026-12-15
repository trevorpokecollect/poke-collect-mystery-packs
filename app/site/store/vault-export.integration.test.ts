import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { exportShipments, vaultExport } from "./vault-export.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const tag = "vx" + Date.now().toString(36);

// Dec 15 2026: a collector whose cards all moved onto a ship request got an empty file. The export now takes My Vault or
// one of the collector's own shipments, and fills a missing TCGplayer ID from the picture or a twin copy.
describe.skipIf(!url)("vault export sources (integration)", () => {
  let me = "", other = "";
  let shipA = "", shipB = "", canceled = "", theirs = "";
  const copy = (n: number, over: Record<string, unknown> = {}) => ({
    receiptKey: `${tag}:${n}`, printingKey: `${tag}-pk${n}`, title: "Card " + n, game: "pokemon", setName: "Test Set", number: String(n),
    name: "Card " + n, finish: "Holofoil", language: "English", condition: "Near Mint", lookKey: `${tag}l${n}`, faceKey: `${tag}f${n}`,
    tcgplayerId: 900000 + n, ...over,
  });
  const ship = (customerId: string, status: string, k: string) =>
    db.siteShipment.create({ data: { customerId, status, toName: "A", toAddress: {}, cardCount: 1, feeKind: "FREE", idempotencyKey: `${tag}:${k}`, processBy: new Date() } }).then((s) => s.id);

  beforeAll(async () => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
    me = (await db.siteCustomer.create({ data: { email: `${tag}-me@test.dev` } })).id;
    other = (await db.siteCustomer.create({ data: { email: `${tag}-other@test.dev` } })).id;
    shipA = await ship(me, "PAID", "a");
    shipB = await ship(me, "DELIVERED", "b");
    canceled = await ship(me, "CANCELED", "c");
    theirs = await ship(other, "PAID", "d");
    await db.siteCopy.createMany({
      data: [
        copy(1, { ownerId: me, status: "VAULTED" }),
        copy(2, { ownerId: me, status: "SHIP_LOCKED", orderId: shipA }),
        copy(3, { ownerId: me, status: "SHIP_LOCKED", orderId: shipA, tcgplayerId: null, image: "https://product-images.tcgplayer.com/fit-in/1000x1000/777123.jpg" }),
        // No ID and no TCGplayer picture: takes the ID of copy 5, the same printing.
        copy(4, { ownerId: me, status: "SHIP_LOCKED", orderId: shipA, tcgplayerId: null, number: "55", name: "Twin" }),
        copy(5, { ownerId: null, status: "FOR_SALE", number: "55", name: "Twin", tcgplayerId: 555555 }),
        copy(6, { ownerId: me, status: "SHIPPED", orderId: shipB }),
        copy(7, { ownerId: other, status: "SHIP_LOCKED", orderId: theirs }),
        copy(8, { ownerId: me, status: "SHIP_LOCKED", orderId: shipA, tcgplayerId: null, number: "88" }),
      ],
    });
  });
  afterAll(async () => {
    await db.siteCopy.deleteMany({ where: { receiptKey: { startsWith: tag } } });
    await db.siteShipment.deleteMany({ where: { idempotencyKey: { startsWith: tag } } });
    await db.siteCustomer.deleteMany({ where: { email: { startsWith: tag } } });
    await db.$disconnect();
  });

  it("exports only vaulted cards by default", async () => {
    const out = await vaultExport(db, me);
    expect(out.included).toBe(1);
    expect(out.rows[0][10]).toBe("900001");
  });

  it("exports one shipment's cards, filling IDs from the picture or a twin copy, and counts the rest", async () => {
    const out = await vaultExport(db, me, { shipmentId: shipA });
    expect(out.included).toBe(3);
    expect(out.rows.map((r) => r[10]).sort()).toEqual(["555555", "777123", "900002"]);
    expect(out.skipped).toEqual({ slabs: 0, noId: 1 });
    expect((await vaultExport(db, me, { shipmentId: shipB })).rows.map((r) => r[10])).toEqual(["900006"]);
  });

  it("refuses canceled shipments and other collectors' shipments", async () => {
    await expect(vaultExport(db, me, { shipmentId: canceled })).rejects.toThrow("isn't on your account");
    await expect(vaultExport(db, me, { shipmentId: theirs })).rejects.toThrow("isn't on your account");
  });

  it("lists the collector's own shipments that hold cards, newest first", async () => {
    const list = await exportShipments(db, me);
    expect(list.map((s) => s.id).sort()).toEqual([shipA, shipB].sort());
    expect(list.find((s) => s.id === shipA)).toMatchObject({ cards: 3 + 0 + 1, status: "Waiting to Ship" });
    expect(list.find((s) => s.id === shipB)).toMatchObject({ cards: 1, status: "Delivered" });
    expect(list[0].name).toMatch(/^Parcel · [A-Z0-9]{6}$/);
  });
});
