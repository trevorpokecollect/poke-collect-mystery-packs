import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { balanceOf, postLedger } from "../core/ledger.server";
import { receiveSiteIntake } from "../core/stock.server";
import { confirmAge } from "../../lib/cardbit-age.server";
import { forget } from "../core/memo.server";
import { CATALOG_KEY, storeAction, storeState } from "./store.server";
import { stagedRestocks } from "../core/restock.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const PACKS = ["bt-bit", "bt-wild", "bt-boost", "bt-mega"];
const wipe = async () => {
  await db.siteRequest.deleteMany();
  await db.siteOpeningFair.deleteMany();
  await db.siteFairSeed.deleteMany();
  await db.siteOpening.deleteMany();
  await db.sitePrice.deleteMany();
  await db.siteCopyEvent.deleteMany();
  await db.siteRestock.deleteMany();
  await db.siteCopy.deleteMany();
  await db.siteIntakeReceipt.deleteMany();
  await db.siteLedger.deleteMany();
  await db.siteWallet.deleteMany();
  await db.cardbitAgeConfirmation.deleteMany({ where: { shop: "cardbit-site" } });
  await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@blend.test" } } });
  await db.sitePack.deleteMany({ where: { id: { in: PACKS } } });
};
// One card per printing, priced on the copy itself (retailBits), pooled straight into `packId`.
let seq = 0;
async function pool(packId: string, count: number, retailBits: number) {
  for (let i = 0; i < count; i++) {
    const n = ++seq;
    await receiveSiteIntake(db, { eventKey: `bl:${n}`, quantity: 1, title: `Card ${n} - ${n}/999`, game: "pokemon", setName: "Blend Set", number: `${n}/999`, name: `Card ${n}`, finish: "Holofoil", language: "English", condition: "Near Mint" });
  }
  await db.siteCopy.updateMany({ where: { status: { not: "POOLED" }, ownerId: null }, data: { status: "POOLED", packId, retailBits } });
}

describe.skipIf(!url)("shared-pool pack", () => {
  const prev = process.env.SITE_BLEND_PACKS;
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
    process.env.SITE_BLEND_PACKS = "bt-mega=bt-bit,bt-wild,bt-boost";
  });
  beforeEach(async () => {
    await wipe();
    forget(CATALOG_KEY);
    await db.sitePack.createMany({
      data: [
        { id: "bt-bit", title: "Test Bit", priceBits: 250, cardsPerPack: 1, active: true, kind: "pack" },
        { id: "bt-wild", title: "Test Wild", priceBits: 500, cardsPerPack: 1, active: true, kind: "pack" },
        { id: "bt-boost", title: "Test Boost", priceBits: 1200, cardsPerPack: 5, active: true, kind: "pack" },
        { id: "bt-mega", title: "Test Mega", priceBits: 400, cardsPerPack: 1, active: true, kind: "pack" },
      ],
    });
  });
  afterAll(async () => {
    await wipe();
    process.env.SITE_BLEND_PACKS = prev;
    await db.$disconnect();
  });
  const buyer = async (email: string, bits = 100000) => {
    const c = await db.siteCustomer.create({ data: { email } });
    await postLedger(db, { customerId: c.id, delta: bits, kind: "ADJUST", idempotencyKey: `seed:${c.id}` });
    await confirmAge(db, "cardbit-site", c.id, "signup");
    return c;
  };

  it("draws one card from the union; the copy leaves its own pack's pool; odds and packs left cover the union", async () => {
    await pool("bt-bit", 45, 390);
    await pool("bt-wild", 45, 390);
    await pool("bt-boost", 5 * 41, 390);
    await pool("bt-mega", 1, 390);
    const c = await buyer("a@blend.test");
    const state = await storeState(db, c);
    const mega = state.packs.find((p) => p.id === "bt-mega")!;
    expect(mega.remaining).toBe(45 + 45 + 205 + 1);
    expect(mega.blend).toEqual({ sources: ["bt-bit", "bt-wild", "bt-boost"], paused: false });
    expect(mega.cards.reduce((s, x) => s + x.chanceInPack, 0)).toBeCloseTo(1, 6);
    // Sources still show only their own pools.
    expect(state.packs.find((p) => p.id === "bt-bit")!.remaining).toBe(45);

    const res = await storeAction(db, c, { action: "open", requestId: randomUUID(), id: "bt-mega" });
    const opening = await db.siteOpening.findUniqueOrThrow({ where: { id: (res as { openingId: string }).openingId } });
    expect(opening.packId).toBe("bt-mega");
    const pulled = await db.siteCopy.findMany({ where: { openingId: opening.id } });
    expect(pulled).toHaveLength(1);
    expect(pulled[0]).toMatchObject({ status: "VAULTED", ownerId: c.id, packId: null });
    const fair = await db.siteOpeningFair.findUniqueOrThrow({ where: { openingId: opening.id } });
    expect((fair.poolIds as string[]).length).toBe(296);
    expect(fair.poolVersion).toBeNull();
    expect((fair.poolVersions as { packId: string }[]).map((v) => v.packId)).toEqual(["bt-mega", "bt-bit", "bt-boost", "bt-wild"]);
    // Every drawn-from card is in one of the recorded published versions (what the Verified Shuffle page checks).
    const versions = await db.siteRestock.findMany({ where: { status: "LIVE", OR: (fair.poolVersions as { packId: string; version: number }[]).map((v) => ({ packId: v.packId, version: v.version })) } });
    const published = new Set(versions.flatMap((r) => r.poolIds as string[]));
    expect((fair.poolIds as string[]).every((id) => published.has(id))).toBe(true);
    expect(await balanceOf(db, c.id)).toBe(100000 - 400);
    expect(await db.siteCopy.count({ where: { status: "POOLED", packId: { in: PACKS } } })).toBe(295);
  });

  it("never sells a copy twice when many buyers race for the last cards", async () => {
    // Bit + Wild exactly at the lending minimum: 40 each; Booster too thin (39 packs) lends nothing.
    await pool("bt-bit", 40, 390);
    await pool("bt-wild", 40, 390);
    await pool("bt-boost", 5 * 39, 390);
    const buyers = await Promise.all(Array.from({ length: 6 }, (_, i) => buyer(`r${i}@blend.test`)));
    // Bit and Wild buyers race the Mega buyers for the same cards.
    const runs = buyers.flatMap((b, i) =>
      Array.from({ length: 4 }, () => storeAction(db, b, { action: "open", requestId: randomUUID(), id: i % 3 === 0 ? "bt-bit" : i % 3 === 1 ? "bt-wild" : "bt-mega" }).then(() => "ok", (e) => e.code as string)),
    );
    const out = await Promise.all(runs);
    const ok = out.filter((x) => x === "ok").length;
    const vaulted = await db.siteCopy.findMany({ where: { status: "VAULTED" } });
    expect(vaulted).toHaveLength(ok);
    expect(new Set(vaulted.map((v) => v.id)).size).toBe(ok);
    expect(await db.siteCopy.count({ where: { packId: "bt-boost", status: "POOLED" } })).toBe(195); // Booster untouched
    const megaOpenings = await db.siteOpening.findMany({ where: { packId: "bt-mega" } });
    const fromMega = await db.siteCopy.findMany({ where: { openingId: { in: megaOpenings.map((o) => o.id) } } });
    expect(fromMega.length).toBe(megaOpenings.length);
    // Every copy has exactly one ledger debit's opening.
    expect((await db.siteOpening.count())).toBe(ok);
  });

  it("pauses (sold out) when the live EV leaves the band; thin sources rest", async () => {
    await pool("bt-bit", 50, 500); // 125% at 400
    await pool("bt-wild", 50, 500);
    const c = await buyer("p@blend.test");
    const state = await storeState(db, c);
    const mega = state.packs.find((p) => p.id === "bt-mega")!;
    expect(mega.remaining).toBe(0);
    expect(mega.blend?.paused).toBe(true);
    await expect(storeAction(db, c, { action: "open", requestId: randomUUID(), id: "bt-mega" })).rejects.toMatchObject({ code: "sold_out" });
    expect(await balanceOf(db, c.id)).toBe(100000);
    // Staff view reports the union.
    const view = (await stagedRestocks(db)).find((p) => p.packId === "bt-mega")!;
    expect(view.blend).toMatchObject({ lending: ["bt-bit", "bt-wild"], resting: ["bt-boost"], cards: 100, evPct: 125, paused: true });
  });

  it("multi-buy draws distinct copies across sources", async () => {
    await pool("bt-bit", 60, 392);
    await pool("bt-wild", 60, 392);
    const c = await buyer("m@blend.test");
    await storeAction(db, c, { action: "open-many", requestId: randomUUID(), id: "bt-mega", quantity: 10, amount: 4000 });
    const v = await db.siteCopy.findMany({ where: { ownerId: c.id } });
    expect(v).toHaveLength(10);
    expect(await db.siteCopy.count({ where: { status: "POOLED", packId: { in: ["bt-bit", "bt-wild"] } } })).toBe(110);
  });
});
