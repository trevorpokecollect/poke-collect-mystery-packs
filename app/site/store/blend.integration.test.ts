import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { balanceOf, postLedger } from "../core/ledger.server";
import { receiveSiteIntake } from "../core/stock.server";
import { confirmAge } from "../../lib/cardbit-age.server";
import { forget } from "../core/memo.server";
import { CATALOG_KEY, storeAction, storeState } from "./store.server";
import { reshufflePack, stagedRestocks } from "../core/restock.server";
import { BLEND_MIN_SOURCE_PACKS } from "./blend";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const PACKS = ["bt-bit", "bt-wild", "bt-boost", "bt-mega", "bt-mid", "bt-eng"];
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
async function pool(packId: string, count: number, retailBits: number, language = "English") {
  for (let i = 0; i < count; i++) {
    const n = ++seq;
    await receiveSiteIntake(db, { eventKey: `bl:${n}`, quantity: 1, title: `Card ${n} - ${n}/999`, game: "pokemon", setName: "Blend Set", number: `${n}/999`, name: `Card ${n}`, finish: "Holofoil", language, condition: "Near Mint" });
  }
  await db.siteCopy.updateMany({ where: { status: { not: "POOLED" }, ownerId: null }, data: { status: "POOLED", packId, retailBits, language } });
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
    expect(mega.blend).toEqual({ sources: ["bt-bit", "bt-wild", "bt-boost"], paused: false, lending: 3, englishOnly: false, maxJapanesePct: null });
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
    // Bit + Wild exactly at the lending minimum; Booster one pack short of it lends nothing.
    await pool("bt-bit", BLEND_MIN_SOURCE_PACKS, 390);
    await pool("bt-wild", BLEND_MIN_SOURCE_PACKS, 390);
    await pool("bt-boost", 5 * (BLEND_MIN_SOURCE_PACKS - 1), 390);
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
    expect(await db.siteCopy.count({ where: { packId: "bt-boost", status: "POOLED" } })).toBe(5 * (BLEND_MIN_SOURCE_PACKS - 1)); // Booster untouched
    const megaOpenings = await db.siteOpening.findMany({ where: { packId: "bt-mega" } });
    const fromMega = await db.siteCopy.findMany({ where: { openingId: { in: megaOpenings.map((o) => o.id) } } });
    expect(fromMega.length).toBe(megaOpenings.length);
    // Every copy has exactly one ledger debit's opening.
    expect((await db.siteOpening.count())).toBe(ok);
  });

  it("keeps selling when the live EV leaves the band (no pause); staff view flags it; thin sources rest", async () => {
    await pool("bt-bit", 50, 500); // 125% at 400
    await pool("bt-wild", 50, 500);
    const c = await buyer("p@blend.test");
    const state = await storeState(db, c);
    const mega = state.packs.find((p) => p.id === "bt-mega")!;
    expect(mega.remaining).toBe(100);
    expect(mega.blend?.paused).toBe(false);
    await storeAction(db, c, { action: "open", requestId: randomUUID(), id: "bt-mega" });
    expect(await balanceOf(db, c.id)).toBe(100000 - 400);
    // Staff view reports the union and flags the band.
    const view = (await stagedRestocks(db)).find((p) => p.packId === "bt-mega")!;
    expect(view.blend).toMatchObject({ lending: ["bt-bit", "bt-wild"], resting: ["bt-boost"], cards: 99, evPct: 125, outOfBand: true, paused: false });
    expect(view.now.cards).toBe(99);
    expect(view.ev.needsRestock).toBe(true);
  });

  it("Reshuffle brings a low union EV back into the band by adding chases to its own pool only", async () => {
    await db.sitePack.update({ where: { id: "bt-mega" }, data: { minValueBits: 1000 } });
    await pool("bt-bit", 100, 300); // 75% at 400
    await pool("bt-wild", 100, 300);
    // Drafts: cheap ones (below the pack's minimum) and chases.
    for (const v of [200, 200, 2000, 2000, 2000, 2000, 2000, 2000, 2000, 2000, 2000, 2000, 2000, 2000]) {
      const n = ++seq;
      await receiveSiteIntake(db, { eventKey: `bl:${n}`, quantity: 1, title: `Card ${n} - ${n}/999`, game: "pokemon", setName: "Blend Set", number: `${n}/999`, name: `Card ${n}`, finish: "Holofoil", language: "English", condition: "Near Mint" });
      await db.siteCopy.updateMany({ where: { status: { not: "POOLED" }, ownerId: null, retailBits: null }, data: { status: "DRAFT", retailBits: v } });
    }
    const r = (await reshufflePack(db, "test", "bt-mega", true)) as { adds: { retailBits: number }[]; removes: unknown[]; evAfter: number | null; inBand: boolean };
    expect(r.removes).toHaveLength(0);
    expect(r.adds.length).toBeGreaterThan(0);
    expect(r.adds.every((a) => a.retailBits === 2000)).toBe(true);
    expect(r.inBand).toBe(true);
    expect(await db.siteCopy.count({ where: { packId: "bt-mega", status: "POOLED" } })).toBe(r.adds.length);
    expect(await db.siteCopy.count({ where: { packId: "bt-bit", status: "POOLED" } })).toBe(100);
    expect(await db.siteCopy.count({ where: { packId: "bt-wild", status: "POOLED" } })).toBe(100);
  });

  it("Reshuffle brings a high union EV back down by taking out its own chases, never a source card", async () => {
    await pool("bt-mega", 10, 2000);
    await pool("bt-bit", 100, 390);
    await pool("bt-wild", 100, 390); // (200*390 + 20000) / (210*400) = 116.7%
    const r = (await reshufflePack(db, "test", "bt-mega", true)) as { adds: unknown[]; removes: { id: string }[]; inBand: boolean };
    expect(r.removes.length).toBeGreaterThan(0);
    expect(r.inBand).toBe(true);
    const gone = await db.siteCopy.findMany({ where: { id: { in: r.removes.map((x) => x.id) } } });
    expect(gone.every((c) => c.packId !== "bt-bit" && c.packId !== "bt-wild")).toBe(true);
    expect(await db.siteCopy.count({ where: { packId: "bt-bit", status: "POOLED" } })).toBe(100);
    expect(await db.siteCopy.count({ where: { packId: "bt-wild", status: "POOLED" } })).toBe(100);
  });

  it("Dec 27 2026: value fillers (fill700avg390) count the same in the store, the draw, the odds and the staff view, and top up as cards are pulled", async () => {
    const was = process.env.SITE_BLEND_PACKS;
    process.env.SITE_BLEND_PACKS = "bt-mega=bt-wild|en|lendmax350|fill700avg390";
    try {
      await pool("bt-mega", 60, 200);
      await pool("bt-wild", 100, 600);
      await pool("bt-wild", 10, 600, "Japanese");
      const c = await buyer("f@blend.test");
      const mega = (await storeState(db, c)).packs.find((p) => p.id === "bt-mega")!;
      // (60 x 200 + 54 x 600) / 114 = 389.5; a 55th would pass 390.
      expect(mega.remaining).toBe(114);
      expect(mega.cards.reduce((t, x) => t + x.chanceInPack, 0)).toBeCloseTo(1, 6);
      expect((await stagedRestocks(db)).find((p) => p.packId === "bt-mega")!.blend).toMatchObject({ cards: 114, outOfBand: false });
      for (let i = 0; i < 25; i++) {
        const res = await storeAction(db, c, { action: "open", requestId: randomUUID(), id: "bt-mega" });
        const fair = await db.siteOpeningFair.findUniqueOrThrow({ where: { openingId: (res as { openingId: string }).openingId } });
        const ids = fair.poolIds as string[];
        const cheap = 60 - (await db.siteCopy.count({ where: { ownerId: c.id, retailBits: 200, NOT: { openingId: (res as { openingId: string }).openingId } } }));
        const drawn = await db.siteCopy.findMany({ where: { id: { in: ids } }, select: { retailBits: true, language: true } });
        expect(drawn.every((d) => d.language === "English")).toBe(true);
        expect(drawn.reduce((t, d) => t + d.retailBits!, 0) / drawn.length).toBeLessThanOrEqual(390);
        expect(ids.length).toBe(cheap + Math.floor((cheap * 190) / 210));
      }
    } finally {
      process.env.SITE_BLEND_PACKS = was;
    }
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
  it("Dec 15 2026: Japanese cap, English only, and an ended retired pool keeps lending", async () => {
    process.env.SITE_BLEND_PACKS = "bt-mega=bt-bit,bt-wild,bt-boost;bt-mid=bt-wild,bt-bit*|jp40;bt-eng=bt-bit*,bt-wild|en";
    try {
      await db.sitePack.createMany({
        data: [
          { id: "bt-mid", title: "Test Mid", priceBits: 400, cardsPerPack: 1, active: true, kind: "pack" },
          { id: "bt-eng", title: "Test Eng", priceBits: 400, cardsPerPack: 1, active: true, kind: "pack" },
        ],
      });
      // Bit's limited run is over: it leaves the shelf, but bt-mid and bt-eng mark it retired.
      await db.sitePack.update({ where: { id: "bt-bit" }, data: { limitedEnds: true, limitedUntil: new Date(Date.now() - 60_000) } });
      await pool("bt-bit", 30, 390, "English");
      await pool("bt-bit", 30, 390, "Japanese");
      await pool("bt-wild", 30, 390, "English");
      await pool("bt-wild", 30, 390, "Japanese");
      const c = await buyer("cap@blend.test");
      const state = await storeState(db, c);
      expect(state.packs.find((p) => p.id === "bt-bit")).toBeUndefined(); // off the shelf
      const mid = state.packs.find((p) => p.id === "bt-mid")!;
      expect(mid.blend?.sources).toEqual(["bt-wild"]); // the retired Bit pool lends, but the page names only packs on sale
      expect(mid.remaining).toBe(60 + 40); // 60 English + floor(60*40/60) Japanese
      const eng = state.packs.find((p) => p.id === "bt-eng")!;
      expect(eng.remaining).toBe(60);
      expect(state.packs.find((p) => p.id === "bt-mega")!.remaining).toBe(60); // mega: ended Bit rests (not retired there)
      for (let i = 0; i < 5; i++) {
        const res = await storeAction(db, c, { action: "open", requestId: randomUUID(), id: "bt-eng" });
        const pulled = await db.siteCopy.findMany({ where: { openingId: (res as { openingId: string }).openingId } });
        expect(pulled[0].language).toBe("English");
        const fair = await db.siteOpeningFair.findUniqueOrThrow({ where: { openingId: (res as { openingId: string }).openingId } });
        const ids = fair.poolIds as string[];
        expect(await db.siteCopy.count({ where: { id: { in: ids }, language: "Japanese" } })).toBe(0);
      }
      const res = await storeAction(db, c, { action: "open", requestId: randomUUID(), id: "bt-mid" });
      const fair = await db.siteOpeningFair.findUniqueOrThrow({ where: { openingId: (res as { openingId: string }).openingId } });
      const ids = fair.poolIds as string[];
      const jp = await db.siteCopy.count({ where: { id: { in: ids }, language: "Japanese" } });
      expect(jp / ids.length).toBeLessThanOrEqual(0.4);
      expect(ids.length).toBe(55 + Math.floor((55 * 40) / 60));
      // Staff view: union with the cap applied.
      const view = (await stagedRestocks(db)).find((p) => p.packId === "bt-mid")!;
      const enLeft = await db.siteCopy.count({ where: { status: "POOLED", packId: { in: ["bt-bit", "bt-wild"] }, language: "English" } });
      expect(view.blend).toMatchObject({ lending: ["bt-wild", "bt-bit"], cards: enLeft + Math.floor((enLeft * 40) / 60) });
    } finally {
      process.env.SITE_BLEND_PACKS = "bt-mega=bt-bit,bt-wild,bt-boost";
    }
  });
  it("Dec 25 2026: a retired pool whose pack is switched off lends the same cards to the page and to the opening", async () => {
    process.env.SITE_BLEND_PACKS = "bt-mega=bt-wild*,bt-boost";
    try {
      await db.sitePack.update({ where: { id: "bt-wild" }, data: { active: false } });
      await pool("bt-wild", 45, 390);
      await pool("bt-boost", 5 * 41, 390);
      const c = await buyer("off@blend.test");
      const state = await storeState(db, c);
      const mega = state.packs.find((p) => p.id === "bt-mega")!;
      expect(mega.cardIds).toHaveLength(45 + 5 * 41);
      expect(mega.remaining).toBe(45 + 5 * 41);
      // The page still doesn't sell or name the pack that left.
      expect(state.packs.some((p) => p.id === "bt-wild")).toBe(false);
      expect(mega.blend?.sources).toEqual(["bt-boost"]);
      expect(mega.blend?.lending).toBe(2);
      // Unmarked, a switched-off pack lends nothing in either place.
      process.env.SITE_BLEND_PACKS = "bt-mega=bt-wild,bt-boost";
      forget(CATALOG_KEY);
      expect((await storeState(db, c)).packs.find((p) => p.id === "bt-mega")!.cardIds).toHaveLength(5 * 41);
    } finally {
      process.env.SITE_BLEND_PACKS = "bt-mega=bt-bit,bt-wild,bt-boost";
    }
  });
});
