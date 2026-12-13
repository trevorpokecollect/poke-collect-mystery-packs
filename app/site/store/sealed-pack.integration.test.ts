// Sealed Pack Mystery (Trevor, Dec 13 2026: "a single booster pack mystery product that uses the same pool as the
// mystery box ... 750 cardbits for one pack"). The pack has no pool of its own: it draws one sealed booster pack from
// the Booster Mystery Box pool, so both products share one stock and each physical copy sells once.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { postLedger } from "../core/ledger.server";
import { receiveSiteIntake } from "../core/stock.server";
import { poolStates, stageRestock } from "../core/restock.server";
import { confirmAge } from "../../lib/cardbit-age.server";
import { drawable, drawWhere, poolIdOf } from "../core/shared-pool";
import { forget } from "../core/memo.server";
import { CATALOG_KEY, storeAction, storeState } from "./store.server";

describe("shared pool helpers", () => {
  it("points a sharing pack at its pool and narrows by its languages", () => {
    expect(poolIdOf({ id: "sealed-pack", poolOf: "booster-box" })).toBe("booster-box");
    expect(poolIdOf({ id: "booster-box", poolOf: null })).toBe("booster-box");
    expect(drawWhere({ id: "sealed-pack", poolOf: "booster-box", languages: null })).toEqual({ packId: "booster-box", status: "POOLED" });
    expect(drawWhere({ id: "en", poolOf: "booster-box", languages: ["English"] })).toEqual({ packId: "booster-box", status: "POOLED", language: { in: ["English"] } });
    // a pack with its own pool filters languages at restock time, never at the draw
    expect(drawWhere({ id: "booster-box", poolOf: null, languages: ["English"] })).toEqual({ packId: "booster-box", status: "POOLED" });
    const rows = [{ packId: "booster-box", language: "English" }, { packId: "booster-box", language: "Japanese" }, { packId: "prism", language: "English" }];
    expect(drawable({ id: "en", poolOf: "booster-box", languages: ["English"] }, rows)).toEqual([rows[0]]);
    expect(drawable({ id: "sealed-pack", poolOf: "booster-box" }, rows)).toHaveLength(2);
  });
});

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const booster = (i: number, name: string, qty = 1, language = "English") => ({
  eventKey: `sp:${i}`, quantity: qty, title: `${name} Booster Pack`, game: "pokemon", setName: name, number: "Sealed",
  name: `${name} Booster Pack`, finish: "Sealed", language, condition: "Sealed", tcgplayerId: 8000 + i,
  kind: "sealed", sealedType: "Booster Pack", weightOz: 1, priceBits: 600 + i * 50, buybackBits: 540,
});
const open = (customer: { id: string } & Record<string, unknown>, id: string, extra: Record<string, unknown> = {}) =>
  storeAction(db, customer as never, { action: "open", requestId: randomUUID(), id, ...extra });

describe.skipIf(!url)("Sealed Pack Mystery (shared Booster Mystery Box pool)", () => {
  let customer: Awaited<ReturnType<typeof db.siteCustomer.create>>;
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    for (const t of ["siteRequest", "siteOpeningFair", "siteFairSeed", "sitePlayEvent", "siteOpening", "sitePrice", "siteCopyEvent", "siteRestock", "siteCopy", "siteIntakeReceipt", "siteLedger", "siteWallet"] as const)
      await (db[t] as unknown as { deleteMany: () => Promise<unknown> }).deleteMany();
    await db.cardbitAgeConfirmation.deleteMany({ where: { shop: "cardbit-site" } });
    await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@spack.test" } } });
    customer = await db.siteCustomer.create({ data: { email: "c@spack.test" } });
    await postLedger(db, { customerId: customer.id, delta: 20000, kind: "ADJUST", idempotencyKey: `seed:${customer.id}` });
    await confirmAge(db, "cardbit-site", customer.id, "signup");
    await db.sitePack.update({ where: { id: "booster-box" }, data: { active: true } });
    await db.sitePack.update({ where: { id: "sealed-pack" }, data: { active: true, languages: undefined } });
    forget(CATALOG_KEY);
  });
  afterAll(async () => {
    await db.sitePack.updateMany({ where: { id: { in: ["booster-box", "sealed-pack"] } }, data: { active: false } });
    await db.$disconnect();
  });

  it("is seeded off for customers: 750 Cardbits, one sealed booster pack, drawing from the box pool", async () => {
    await db.sitePack.update({ where: { id: "sealed-pack" }, data: { active: false } });
    const p = await db.sitePack.findUniqueOrThrow({ where: { id: "sealed-pack" } });
    expect(p).toMatchObject({ title: "Sealed Pack Mystery", priceBits: 750, cardsPerPack: 1, style: "pack", staffTest: true, poolOf: "booster-box", targetEvPct: null, autoDrafts: false });
    expect(p.itemKinds).toEqual(["booster"]);
    // a regular customer never sees or opens it; test accounts do
    forget(CATALOG_KEY);
    expect((await storeState(db, customer)).packs.find((x) => x.id === "sealed-pack")).toBeUndefined();
    await expect(open(customer, "sealed-pack")).rejects.toMatchObject({ code: "not_found" });
  });

  it("shows the box pool on its pack page and opens one copy from it", async () => {
    for (const [i, n] of ["Surging Sparks", "Prismatic Evolutions", "Stellar Crown"].entries()) await receiveSiteIntake(db, booster(i, n, 2));
    await db.siteCopy.updateMany({ data: { status: "POOLED", packId: "booster-box" } });
    const before = (await storeState(db, customer)).packs.find((p) => p.id === "sealed-pack")!;
    expect(before).toMatchObject({ poolOf: "booster-box", boosterOnly: true, cardsPerPack: 1, remaining: 6, remainingCards: 6 });
    expect(before.cards).toHaveLength(6);
    const o = await open(customer, "sealed-pack");
    const got = await db.siteCopy.findMany({ where: { openingId: String(o.openingId) } });
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ kind: "sealed", status: "VAULTED", ownerId: customer.id, packId: null });
    expect(got[0].pulledTier).toBeTruthy();
    const opening = await db.siteOpening.findUniqueOrThrow({ where: { id: String(o.openingId) } });
    expect(opening).toMatchObject({ packId: "sealed-pack", priceBits: 750 });
    expect(await db.siteCopy.count({ where: { packId: "booster-box", status: "POOLED" } })).toBe(5);
    // the box sees the same, smaller pool
    forget(CATALOG_KEY);
    const st = await storeState(db, customer);
    expect(st.packs.find((p) => p.id === "booster-box")!.remainingCards).toBe(5);
    expect(st.packs.find((p) => p.id === "sealed-pack")!.remaining).toBe(5);
    // the draw is recorded against the box pool's ids, so Verified Shuffle can recheck it
    const fair = await db.siteOpeningFair.findUniqueOrThrow({ where: { openingId: String(o.openingId) } });
    expect((fair.poolIds as string[]).length).toBe(6);
    expect(await db.siteLedger.findFirst({ where: { customerId: customer.id, kind: "PACK" } })).toMatchObject({ delta: -750 });
  });

  it("never sells one copy twice: singles and a box drain the same pool", async () => {
    for (const [i, n] of ["Surging Sparks", "Prismatic Evolutions", "Stellar Crown", "Twilight Masquerade", "Paldean Fates", "Obsidian Flames"].entries())
      await receiveSiteIntake(db, booster(i, n));
    await db.siteCopy.updateMany({ data: { status: "POOLED", packId: "booster-box" } });
    await open(customer, "sealed-pack");
    // 5 different products left: exactly one box, then the box is sold out
    await open(customer, "booster-box");
    forget(CATALOG_KEY);
    const st = await storeState(db, customer);
    expect(st.packs.find((p) => p.id === "booster-box")!.remaining).toBe(0);
    expect(st.packs.find((p) => p.id === "sealed-pack")!.remaining).toBe(0);
    await expect(open(customer, "sealed-pack")).rejects.toMatchObject({ code: "sold_out" });
    const owned = await db.siteCopy.findMany({ where: { ownerId: customer.id } });
    expect(owned).toHaveLength(6);
    expect(new Set(owned.map((c) => c.openingId)).size).toBe(2);
  });

  it("serializes a box and singles racing for the last copies", async () => {
    for (const [i, n] of ["Surging Sparks", "Prismatic Evolutions", "Stellar Crown", "Twilight Masquerade", "Paldean Fates"].entries())
      await receiveSiteIntake(db, booster(i, n));
    await db.siteCopy.updateMany({ data: { status: "POOLED", packId: "booster-box" } });
    const other = await db.siteCustomer.create({ data: { email: "d@spack.test" } });
    await postLedger(db, { customerId: other.id, delta: 20000, kind: "ADJUST", idempotencyKey: `seed:${other.id}` });
    await confirmAge(db, "cardbit-site", other.id, "signup");
    const results = await Promise.allSettled([open(customer, "booster-box"), open(other, "sealed-pack"), open(other, "sealed-pack")]);
    const won = await db.siteCopy.findMany({ where: { status: "VAULTED" } });
    // 5 copies total, each owned once, whatever order the three buys ran in
    expect(new Set(won.map((c) => c.id)).size).toBe(won.length);
    expect(won.length).toBeLessThanOrEqual(5);
    const paid = await db.siteLedger.aggregate({ where: { kind: "PACK" }, _sum: { delta: true } });
    const ok = results.filter((r) => r.status === "fulfilled").length;
    expect(ok).toBeGreaterThanOrEqual(1);
    const openings = await db.siteOpening.findMany();
    expect(openings).toHaveLength(ok);
    expect(-(paid._sum.delta ?? 0)).toBe(openings.reduce((s, o) => s + o.priceBits, 0));
  });

  it("draws only English packs when its languages say so", async () => {
    await receiveSiteIntake(db, booster(0, "Surging Sparks", 3));
    await receiveSiteIntake(db, booster(1, "Terastal Festival", 3, "Japanese"));
    await db.siteCopy.updateMany({ data: { status: "POOLED", packId: "booster-box" } });
    await db.sitePack.update({ where: { id: "sealed-pack" }, data: { languages: ["English"] } });
    forget(CATALOG_KEY);
    const pack = (await storeState(db, customer)).packs.find((p) => p.id === "sealed-pack")!;
    expect(pack.cards.every((c) => c.language === "English")).toBe(true);
    expect(pack.remaining).toBe(3);
    for (let i = 0; i < 3; i++) await open(customer, "sealed-pack");
    const got = await db.siteCopy.findMany({ where: { ownerId: customer.id } });
    expect(got.map((c) => c.language)).toEqual(["English", "English", "English"]);
    await expect(open(customer, "sealed-pack")).rejects.toMatchObject({ code: "sold_out" });
  });

  it("buys several at once from the shared pool", async () => {
    for (const [i, n] of ["Surging Sparks", "Prismatic Evolutions"].entries()) await receiveSiteIntake(db, booster(i, n, 2));
    await db.siteCopy.updateMany({ data: { status: "POOLED", packId: "booster-box" } });
    const r = await storeAction(db, customer, { action: "open-many", requestId: randomUUID(), id: "sealed-pack", quantity: 3, amount: 2250 });
    expect(r.openingIds).toHaveLength(3);
    expect(await db.siteCopy.count({ where: { packId: "booster-box", status: "POOLED" } })).toBe(1);
    await expect(storeAction(db, customer, { action: "open-many", requestId: randomUUID(), id: "sealed-pack", quantity: 2, amount: 1500 })).rejects.toMatchObject({ code: "short_stock" });
  });

  it("can't be restocked itself and stays out of pool upkeep", async () => {
    await receiveSiteIntake(db, booster(0, "Surging Sparks"));
    const copy = await db.siteCopy.findFirstOrThrow();
    await expect(stageRestock(db, "staff:test", "sealed-pack", [copy.id], "add")).rejects.toThrow(/another pack's pool/);
    expect([...(await poolStates(db)).keys()]).not.toContain("sealed-pack");
    expect([...(await poolStates(db)).keys()]).toContain("booster-box");
  });
});
