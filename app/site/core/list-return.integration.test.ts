// Sold-back cards back into a list-only pool (Trevor, Dec 26 2026: "Yes, now + lasting fix at 11 PM"). Chase has no
// Target EV, so its sold-back cards sat in Drafts while its list shrank (246 of 250).
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { receiveSiteIntake } from "./stock.server";
import { listOnlyPool, runAutoRestock } from "./restock.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const PACKS = ["chase", "lr-blend"];
let seq = 0;
async function put(name: string, n: number, priceBits: number, opts: { packId?: string; sold?: boolean; kind?: string } = {}) {
  const k = ++seq;
  await receiveSiteIntake(db, {
    eventKey: `lr:${k}`, quantity: n, title: `${name} - ${k}/999`, game: "pokemon", setName: "List Return Set", number: `${k}/999`,
    name, finish: "Holofoil", language: "English", condition: "Near Mint", priceBits, buybackBits: Math.round(priceBits * 0.8),
  } as never);
  const data: Record<string, unknown> = {};
  if (opts.kind) data.kind = opts.kind;
  if (opts.packId) Object.assign(data, { status: "POOLED", packId: opts.packId });
  else if (opts.sold) data.autoRestock = true;
  await db.siteCopy.updateMany({ where: { name }, data });
}
const wipe = async () => {
  await db.siteCopyEvent.deleteMany();
  await db.siteRestock.deleteMany();
  await db.siteCopy.deleteMany();
  await db.sitePrice.deleteMany();
  await db.siteIntakeReceipt.deleteMany();
  await db.appValue.deleteMany({ where: { key: { startsWith: "cardbit-site:" } } });
  await db.sitePack.deleteMany({ where: { id: { in: PACKS } } });
};
const inChase = async () => (await db.siteCopy.findMany({ where: { packId: "chase", status: "POOLED" } })).map((c) => c.name).sort();

describe.skipIf(!url)("Sold-back cards return to a list-only pool (Dec 26 2026)", () => {
  const keys = ["SITE_LIST_PACKS", "SITE_BLEND_PACKS", "SITE_LIST_RETURN", "SITE_POOL_GUARD"] as const;
  const prev = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    process.env.SITE_LIST_PACKS = "chase:on";
    process.env.SITE_BLEND_PACKS = "";
    process.env.SITE_POOL_GUARD = "on";
    delete process.env.SITE_LIST_RETURN;
    await wipe();
    await db.sitePack.create({ data: { id: "chase", title: "Chase", priceBits: 6000, cardsPerPack: 1, active: true, kind: "pack" } });
    // A backing pool far over a normal pack's range (about 500% of the price): the pool guard would refuse every add.
    for (let i = 0; i < 4; i++) await put(`Pool${i}`, 5, 30_000, { packId: "chase" });
    for (let i = 0; i < 5; i++) await put(`Fits${i}`, 1, 5000, { sold: true });
    await put("TooCheap", 1, 1000, { sold: true });
    await put("MythicSize", 1, 60_000, { sold: true });
    await put("SlabBack", 1, 8000, { sold: true, kind: "slab" });
    await put("SealedBack", 1, 8000, { sold: true, kind: "sealed" });
    await put("NewListing", 1, 5000);
  });
  afterAll(async () => {
    await wipe();
    for (const k of keys) {
      if (prev[k] == null) delete process.env[k];
      else process.env[k] = prev[k];
    }
    await db.$disconnect();
  });

  it("only sold-back single cards inside the list's range go back, past the pool guard; slabs, sealed, Mythics and new listings stay out", async () => {
    expect(listOnlyPool("chase")).toBe(true);
    await runAutoRestock(db, { force: true });
    const names = await inChase();
    expect(names.filter((n) => n.startsWith("Fits"))).toHaveLength(5);
    for (const n of ["TooCheap", "MythicSize", "SlabBack", "SealedBack", "NewListing"]) expect(names).not.toContain(n);
    expect(await db.siteCopy.count({ where: { name: "SlabBack", packId: null } })).toBe(1);
  });

  it("SITE_LIST_RETURN=off leaves them in Drafts", async () => {
    process.env.SITE_LIST_RETURN = "off";
    await runAutoRestock(db, { force: true });
    expect((await inChase()).filter((n) => n.startsWith("Fits"))).toHaveLength(0);
  });

  it("a pool a shared-pool pack borrows from is judged as a normal pack, and gets nothing", async () => {
    process.env.SITE_BLEND_PACKS = "lr-blend=chase";
    expect(listOnlyPool("chase")).toBe(false);
    await runAutoRestock(db, { force: true });
    expect((await inChase()).filter((n) => n.startsWith("Fits"))).toHaveLength(0);
  });

  it("with the list switched off the pool is a normal pack again", async () => {
    process.env.SITE_LIST_PACKS = "";
    expect(listOnlyPool("chase")).toBe(false);
    await runAutoRestock(db, { force: true });
    expect((await inChase()).filter((n) => n.startsWith("Fits"))).toHaveLength(0);
  });
});
