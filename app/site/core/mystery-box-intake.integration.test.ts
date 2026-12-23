// Mystery Box stock (Trevor, Dec 6 2026): slabs file on the slab shelf (40 per row, 2 rows per box, 6 boxes per shelf),
// sealed product isn't filed, both wait in Drafts, never reach card packs or the Card Shop.
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { IntakeRejected, receiveSiteIntake, shelfLabel } from "./stock.server";
import { DeskError, listStock, moveToSlot, regradeSlabs, setListing, slabBoxSummary } from "./stock-desk.server";
import { SLAB_FIRST_SLOT, slabBoxSlots, slabLabel } from "./slab-shelf";
import { kindOk, ruleBreak } from "./restock.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const base = { game: "pokemon", setName: "Box Set", number: "4/102", name: "Charizard", finish: "Holofoil", language: "English", tcgplayerId: 4242 };
const slab = (eventKey: string, cert: string, extra: Record<string, unknown> = {}) => ({
  ...base, eventKey, quantity: 1, title: "Charizard 4/102 PSA 10", condition: "PSA 10",
  kind: "slab", grader: "PSA", grade: "10", certNumber: cert, weightOz: 4, ...extra,
});
const sealed = (eventKey: string, quantity: number) => ({
  ...base, eventKey, quantity, title: "Box Set Elite Trainer Box", number: "Sealed", name: "Box Set Elite Trainer Box",
  finish: "Sealed", condition: "Sealed", tcgplayerId: 9999, kind: "sealed", sealedType: "Elite Trainer Box", weightOz: 32,
});

describe.skipIf(!url)("mystery box intake", () => {
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await db.sitePrice.deleteMany();
    await db.siteCopyEvent.deleteMany();
    await db.siteRestock.deleteMany();
    await db.siteCopy.deleteMany();
    await db.siteIntakeReceipt.deleteMany();
  });
  afterAll(() => db.$disconnect());

  it("files slabs on the slab shelf, 40 per row, and refuses a cert twice", async () => {
    const r = await receiveSiteIntake(db, { ...slab("slab:1", "111"), priceBits: 50000, buybackBits: 45000 });
    expect(r.copies[0]).toMatchObject({ slot: SLAB_FIRST_SLOT, pocket: 1 });
    expect(slabLabel(SLAB_FIRST_SLOT, 1)).toBe("Slab Shelf 1 · Box 1 · Row 1 · Slab 1");
    expect(shelfLabel(slabBoxSlots(7).first, 3)).toBe("Slab Shelf 2 · Box 7 · Row 1 · Slab 3");
    const c = await db.siteCopy.findFirstOrThrow({ where: { id: r.copies[0].id } });
    expect(c).toMatchObject({ kind: "slab", grader: "PSA", grade: "10", certNumber: "111", status: "DRAFT", weightOz: 4 });
    await expect(receiveSiteIntake(db, slab("slab:2", "111"))).rejects.toThrow(/already listed/);
    // a claimed slab row fills to 40, then refuses
    const row = slabBoxSlots(1);
    for (let i = 2; i <= 40; i++) await receiveSiteIntake(db, slab(`slab:r${i}`, `c${i}`, { firstSlot: row.first, lastSlot: row.first, area: "Slab Box 1 · Row 1" }));
    await expect(receiveSiteIntake(db, slab("slab:r41", "c41", { firstSlot: row.first, lastSlot: row.first, area: "Slab Box 1 · Row 1" }))).rejects.toThrow(/no room/);
    expect(await slabBoxSummary(db)).toEqual([{ box: 1, row: 1, slabs: 40, here: 40, last: 40, empty: [] }]);
    // slabs never land in the singles range, and a card can't be sent to the slab shelf
    await expect(receiveSiteIntake(db, { ...base, eventKey: "card:x", quantity: 1, title: "x", condition: "Near Mint", firstSlot: row.first, lastSlot: row.first })).rejects.toThrow(IntakeRejected);
    await expect(receiveSiteIntake(db, slab("slab:q", "q1", { quantity: 2 }))).rejects.toThrow(/one slab/);
  });

  it("keeps sealed unfiled, in Drafts, and out of the Card Shop", async () => {
    const r = await receiveSiteIntake(db, sealed("sealed:1", 3));
    expect(r.copies.map((c) => c.slot)).toEqual([null, null, null]);
    const page = await listStock(db, { limit: 10 });
    expect(page.copies[0]).toMatchObject({ kind: "sealed", sealedType: "Elite Trainer Box", place: "Sealed Shelf", status: "DRAFT" });
    await expect(setListing(db, "t", r.copies.map((c) => c.id), true)).rejects.toThrow(DeskError);
    await expect(moveToSlot(db, "t", r.copies[0].id, 10001, null)).rejects.toThrow(/Sealed/);
  });

  it("keeps slabs and sealed out of card packs", () => {
    const card = { language: "English", era: null, setName: "Box Set" };
    const cardPack = { languages: null, eras: null, minValueBits: null, maxValueBits: null, typeCaps: null, itemKinds: null as unknown };
    const boxPack = { ...cardPack, itemKinds: ["card", "slab", "sealed"] };
    expect(kindOk(cardPack, { kind: "slab" })).toBe(false);
    expect(ruleBreak(cardPack, { ...card, kind: "sealed" }, 1000)).toMatch(/sealed/);
    expect(ruleBreak(cardPack, { ...card, kind: "card" }, 1000)).toBeNull();
    expect(ruleBreak(boxPack, { ...card, kind: "slab", condition: "PSA 10" }, 1000)).toBeNull();
    expect(ruleBreak({ ...boxPack, conditions: ["Near Mint"] }, { ...card, kind: "sealed", condition: "Sealed" }, 1000)).toBeNull();
  });

  it("regrades a listed TAG 10 to 10 Pristine by cert (Dec 9 2026)", async () => {
    const t = { title: "Charizard 4/102 TAG 10", condition: "TAG 10", grader: "TAG" };
    const r = await receiveSiteIntake(db, slab("slab:t1", "T123", t));
    await receiveSiteIntake(db, slab("slab:t2", "T124", t));
    const out = await regradeSlabs(db, "staff", [{ grader: "TAG", cert: "T123", grade: "10 Pristine" }, { grader: "TAG", cert: "nope", grade: "10 Pristine" }, { grader: "TAG", cert: "T124", grade: "11" }]);
    expect(out.changed).toHaveLength(1);
    expect(out.changed[0]).toMatchObject({ grader: "TAG", cert: "T123", copyId: r.copies[0].id, condition: "TAG 10 Pristine", pooled: false });
    expect(out.skipped.map((s) => s.error)).toEqual(["Not on cardbit.com.", "Bad grader, cert or grade."]);
    const c = await db.siteCopy.findFirstOrThrow({ where: { id: r.copies[0].id } });
    expect(c).toMatchObject({ grade: "10 Pristine", condition: "TAG 10 Pristine", status: "DRAFT" });
    expect(await db.siteCopyEvent.count({ where: { copyId: c.id, reason: { contains: "TAG 10 Pristine" } } })).toBe(1);
    // running it again changes nothing
    expect((await regradeSlabs(db, "staff", [{ grader: "TAG", cert: "T123", grade: "10 Pristine" }])).changed).toHaveLength(0);
  });
});
