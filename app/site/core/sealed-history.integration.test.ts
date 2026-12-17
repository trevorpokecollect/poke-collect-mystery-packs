// Sealed inventory adjustment history (Trevor, Dec 17 2026).
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { postLedger } from "./ledger.server";
import { receiveSiteIntake } from "./stock.server";
import { publishRestock, stageRestock } from "./restock.server";
import { listSealedProducts, removeCopies } from "./stock-desk.server";
import { describeEvent, sealedHistory } from "./sealed-history.server";
import { confirmAge } from "../../lib/cardbit-age.server";
import { storeAction } from "../store/store.server";

describe("describeEvent", () => {
  const pack = (id: string) => ({ "booster-box": "Booster Mystery Box" })[id] ?? id;
  const d = (f: string | null, t: string, reason: string) => describeEvent({ f, t, reason }, pack, () => "Booster Mystery Box");
  it("names every common sealed change in staff words", () => {
    expect(d(null, "DRAFT", "intake site:abc")).toMatchObject({ activity: "Listed", kind: "add" });
    expect(d("DRAFT", "REMOVED", "deleted: Sealed Inventory: removed units")).toMatchObject({ activity: "Removed", detail: "Sealed Inventory: removed units" });
    expect(d("POOLED", "VAULTED", "pack opening op1")).toMatchObject({ activity: "Opened In A Pack", detail: "Booster Mystery Box", kind: "remove" });
    expect(d("VAULTED", "DRAFT", "buyback 1350 Cardbits")).toMatchObject({ activity: "Sold Back", detail: "For 1,350 Cardbits" });
    expect(d("DRAFT", "POOLED", "restock v12: added to booster-box pool")).toMatchObject({ activity: "Into Box Pool", detail: "Booster Mystery Box", kind: "move" });
    expect(d("POOLED", "DRAFT", "restock v13: removed from booster-box pool")).toMatchObject({ activity: "Out Of Box Pool", detail: "Booster Mystery Box" });
    expect(d("SHIP_LOCKED", "SHIPPED", "label printed")).toMatchObject({ activity: "Shipped To Customer", kind: "ship" });
    expect(d("DRAFT", "PRIZE", "daily giveaway prize")).toMatchObject({ activity: "Held For Daily Giveaway", kind: "hold" });
    expect(d("VAULTED", "DRAFT", "pack op9 reversed: chargeback")).toMatchObject({ activity: "Pack Reversed", detail: "chargeback" });
    expect(d("FOR_SALE", "VAULTED", "something new")).toMatchObject({ activity: "Card Shop → Customer Vault", kind: "remove", detail: "something new" });
  });
});

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const booster = (i: number, name: string, qty = 1) => ({
  eventKey: `site:sh${i}`, quantity: qty, title: `${name} Booster Pack`, game: "pokemon", setName: name, number: "Sealed",
  name: `${name} Booster Pack`, finish: "Sealed", language: "English", condition: "Sealed", tcgplayerId: 8000 + i,
  kind: "sealed", sealedType: "Booster Pack", weightOz: 1, priceBits: 600 + i * 50, buybackBits: 540,
});

describe.skipIf(!url)("sealed adjustment history", () => {
  let customer: Awaited<ReturnType<typeof db.siteCustomer.create>>;
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    for (const t of ["siteRequest", "siteOpeningFair", "siteFairSeed", "sitePlayEvent", "siteOpening", "sitePrice", "siteCopyEvent", "siteRestock", "siteCopy", "siteIntakeReceipt", "siteLedger", "siteWallet"] as const)
      await (db[t] as unknown as { deleteMany: () => Promise<unknown> }).deleteMany();
    await db.cardbitAgeConfirmation.deleteMany({ where: { shop: "cardbit-site" } });
    await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@history.test" } } });
    customer = await db.siteCustomer.create({ data: { email: "c@history.test", username: "Ripper" } });
    await postLedger(db, { customerId: customer.id, delta: 20000, kind: "ADJUST", idempotencyKey: `seed:${customer.id}` });
    await confirmAge(db, "cardbit-site", customer.id, "signup");
  });
  afterAll(async () => {
    await db.sitePack.update({ where: { id: "booster-box" }, data: { active: false } });
    await db.$disconnect();
  });

  it("lists every stock change with who, how many and the counts right after", async () => {
    const names = ["Surging Sparks", "Prismatic Evolutions", "Stellar Crown", "Twilight Masquerade", "Paldean Fates"];
    for (const [i, n] of names.entries()) await receiveSiteIntake(db, booster(i, n, i === 0 ? 6 : 1));
    // Pool 1 Surging Sparks + one of each other product through a real staged restock.
    const pick: string[] = [];
    for (const n of names) pick.push((await db.siteCopy.findFirstOrThrow({ where: { setName: n }, select: { id: true } })).id);
    await db.sitePack.update({ where: { id: "booster-box" }, data: { active: true, staffTest: false } });
    const st = await stageRestock(db, "cardbroker:trevor@cardbit.test", "booster-box", pick, "add");
    expect(st.staged).toBe(5);
    await publishRestock(db, "cardbroker:trevor@cardbit.test", "booster-box");
    // Open the box (5 different packs leave the pool), sell one Surging Sparks back, remove 2 Surging Sparks drafts.
    await storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "booster-box" });
    const won = await db.siteCopy.findFirstOrThrow({ where: { setName: "Surging Sparks", status: "VAULTED" } });
    await db.siteCopy.update({ where: { id: won.id }, data: { status: "DRAFT", ownerId: null, orderId: null } });
    await db.siteCopyEvent.create({ data: { copyId: won.id, fromStatus: "VAULTED", toStatus: "DRAFT", actor: `customer:${customer.id}`, reason: "buyback 540 Cardbits" } });
    const drafts = await db.siteCopy.findMany({ where: { setName: "Surging Sparks", status: "DRAFT", id: { not: won.id } }, select: { id: true }, take: 2 });
    await removeCopies(db, "cardbroker:emily@cardbit.test", drafts.map((d) => d.id), "Sealed Inventory: removed units");

    const product = (await listSealedProducts(db)).products.find((p) => p.setName === "Surging Sparks")!;
    const h = await sealedHistory(db, { key: product.key });
    // Newest first: Removed 2, Sold Back 1, Opened 1, Listed 6 (box pool moves are hidden by default).
    expect(h.rows.map((r) => [r.activity, r.units, r.available])).toEqual([
      ["Removed", 2, -2],
      ["Sold Back", 1, 1],
      ["Opened In A Pack", 1, -1],
      ["Listed", 6, 6],
    ]);
    const [removed, sold, opened, listed] = h.rows;
    // Top row matches the live count; each older row is the count right after that change.
    expect(removed.availableAfter).toBe(product.draftIds.length + Object.values(product.pooled).flat().length);
    expect(removed.availableAfter).toBe(4);
    expect([sold.availableAfter, opened.availableAfter, listed.availableAfter]).toEqual([6, 5, 6]);
    expect([removed.onHandAfter, sold.onHandAfter, opened.onHandAfter, listed.onHandAfter]).toEqual([4, 6, 6, 6]);
    expect(removed.who).toEqual({ kind: "staff", email: "emily@cardbit.test" });
    expect(sold.who).toEqual({ kind: "customer", id: customer.id, name: "Ripper" });
    expect(opened.detail).toBe("Booster Mystery Box");
    expect(listed).toMatchObject({ who: { kind: "staff", email: null }, intake: "sh0", detail: "Added to Drafts" });

    // All activity also shows the box pool move (no count change).
    const all = await sealedHistory(db, { key: product.key, changes: false });
    const into = all.rows.find((r) => r.activity === "Into Box Pool")!;
    expect(into).toMatchObject({ units: 1, available: 0, onHand: 0, detail: "Booster Mystery Box", who: { kind: "staff", email: "trevor@cardbit.test" } });

    // Activity filter: only that kind of row, with the same true counts as the full list.
    const sold2 = await sealedHistory(db, { key: product.key, activity: "soldback" });
    expect(sold2.rows.map((r) => [r.activity, r.availableAfter, r.onHandAfter])).toEqual([["Sold Back", 6, 6]]);
    const listed2 = await sealedHistory(db, { key: product.key, activity: "listed" });
    expect(listed2.rows.map((r) => [r.activity, r.units, r.availableAfter])).toEqual([["Listed", 6, 6]]);
    const pooled2 = await sealedHistory(db, { key: product.key, activity: "pool" });
    expect(pooled2.rows.map((r) => r.activity)).toEqual(["Into Box Pool"]);
    expect((await sealedHistory(db, { activity: "opened" })).rows.map((r) => r.activity)).toEqual(Array(5).fill("Opened In A Pack"));
    expect((await sealedHistory(db, { activity: "removed" })).rows.map((r) => [r.activity, r.units, r.availableAfter])).toEqual([["Removed", 2, 4]]);
    expect((await sealedHistory(db, { activity: "nonsense" })).activity).toBeNull();

    // Every sealed product: 5 products opened, 5 listings, and paging keeps the running counts.
    const every = await sealedHistory(db, {});
    expect(every.rows.filter((r) => r.activity === "Listed")).toHaveLength(5);
    expect(every.rows.filter((r) => r.activity === "Opened In A Pack")).toHaveLength(5);
    const page2 = await sealedHistory(db, { offset: 2, limit: 2 });
    expect(page2.rows.map((r) => [r.key, r.activity, r.availableAfter])).toEqual(every.rows.slice(2, 4).map((r) => [r.key, r.activity, r.availableAfter]));
    expect(page2.more).toBe(true);
    // Search narrows to matching products.
    expect((await sealedHistory(db, { q: "stellar" })).rows.every((r) => r.title.startsWith("Stellar Crown"))).toBe(true);
  });

  it("refuses a malformed product key", async () => {
    await expect(sealedHistory(db, { key: "nobar" })).rejects.toThrow("Unknown product.");
  });
});
