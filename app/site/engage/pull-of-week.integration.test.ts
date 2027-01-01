// Pull of the Week nominees (Trevor, Dec 7 2026): last week's paid pulls worth 5,000+ Cardbits, one per collector,
// frozen once voting opens; open vote shown in the shoutout. Runs against TEST_DATABASE_URL.
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { priceKey } from "../core/stock.server";
import { POTW_SLATE, potwShoutout, potwView, potwWinnerOwner, votePotw, votedThisWeek } from "./pull-of-week.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
// Monday Dec 7 2026, 6 PM CT: the vote is on pulls from Mon Nov 30 – Sun Dec 6.
const NOW = new Date("2026-12-08T00:00:00Z");
const IN_WEEK = new Date("2026-12-03T18:00:00Z");
let n = 0;
async function pull(customerId: string, name: string, retailBits: number, opts: { tier?: string; at?: Date; priceBits?: number; demo?: boolean } = {}) {
  n++;
  await db.siteCustomer.upsert({ where: { id: customerId }, update: {}, create: { id: customerId, email: customerId + "@example.com" } });
  const o = await db.siteOpening.create({ data: { customerId, packId: "mystery", priceBits: opts.priceBits ?? 1000, demo: opts.demo ?? false, createdAt: opts.at ?? IN_WEEK } });
  const c = await db.siteCopy.create({
    data: { receiptKey: "r" + n, printingKey: "p" + n, title: name, game: "pokemon", setName: "Set", number: "1", name, finish: "Holofoil", language: "English", condition: "Near Mint",
      lookKey: "l" + n, faceKey: "f" + n, status: "VAULTED", retailBits, ownerId: customerId, openingId: o.id, pulledTier: opts.tier ?? "Legendary", createdAt: opts.at ?? IN_WEEK },
  });
  return { copy: c, opening: o };
}

describe.skipIf(!url)("pull of the week", () => {
  beforeAll(() => { execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" }); });
  beforeEach(async () => {
    await db.sitePlayEvent.deleteMany();
    await db.sitePull.deleteMany();
    await db.siteCopy.deleteMany();
    await db.siteOpening.deleteMany();
    await db.sitePrice.deleteMany();
  });
  afterAll(async () => { await db.$disconnect(); });

  it("nominates only last week's paid pulls worth 5,000+, one per collector, most valuable first, and freezes the list", async () => {
    await pull("a", "Lapras", 400, { tier: "Legendary" }); // cheap Legendary: out
    const a2 = await pull("a", "Charizard", 12_000, { tier: "Epic" }); // any tier counts once worth 5,000+
    await pull("a", "Mew", 8_000); // same collector: only their best
    const b = await pull("b", "Umbreon", 5_000);
    await pull("c", "Rayquaza", 9_000, { at: new Date("2026-11-29T18:00:00Z") }); // the week before: out
    await pull("d", "Lugia", 20_000, { demo: true }); // demo: out
    await pull("e", "Ho-Oh", 20_000, { priceBits: 0 }); // free opening: out
    await pull("f", "Gengar", 30_000, { at: new Date("2026-12-07T15:00:00Z") }); // this week: next week's vote
    const v = await potwView(db, null, NOW);
    expect(v.nominees.map((x) => x.name)).toEqual(["Charizard", "Umbreon"]);
    expect(await db.sitePlayEvent.count({ where: { kind: POTW_SLATE, detail: { path: ["week"], equals: "2026-11-30" } } })).toBe(1);

    // A later price drop below 5,000 doesn't drop a nominee (or its votes); a reversal does.
    await db.siteCopy.update({ where: { id: b.copy.id }, data: { retailBits: 100 } });
    expect(await votedThisWeek(db, "z", NOW)).toBeNull();
    await votePotw(db, "z", b.copy.id, NOW);
    expect(await votedThisWeek(db, "z", NOW)).toBe("2026-11-30");
    expect((await potwView(db, null, NOW)).nominees.map((x) => x.name)).toEqual(["Charizard", "Umbreon"]);
    await db.siteOpening.update({ where: { id: a2.opening.id }, data: { reversedAt: NOW } });
    expect((await potwView(db, null, NOW)).nominees.map((x) => x.name)).toEqual(["Umbreon"]);
  });

  it("falls back to the printing price and shows the open vote in the shoutout", async () => {
    const p = await pull("a", "Pikachu", 0);
    await db.siteCopy.update({ where: { id: p.copy.id }, data: { retailBits: null } });
    await db.sitePrice.create({ data: { printingKey: priceKey(p.copy.printingKey, "Near Mint"), retailBits: 6_000 } });
    const s = await potwShoutout(db, NOW);
    expect(s).toMatchObject({ vote: "2026-11-30", open: { week: "2026-11-30", count: 1 } });
    expect(s && "name" in s).toBe(false);
  });

  it("returns nothing when no pull qualifies", async () => {
    await pull("a", "Lapras", 4_999);
    expect(await potwShoutout(db, NOW)).toBeNull();
    expect((await potwView(db, null, NOW)).nominees).toEqual([]);
  });

  // Jan 1 2027: the week of Dec 21 2026 had 36,605 paid openings, more values than Postgres takes in one query, so its vote never opened.
  it("opens the vote after a week of more than 32,767 paid openings", async () => {
    await db.siteCustomer.upsert({ where: { id: "busy" }, update: {}, create: { id: "busy", email: "busy@example.com" } });
    const ids = Array.from({ length: 33_000 }, (_, i) => `busy${i}`);
    for (let i = 0; i < ids.length; i += 5_000) await db.siteOpening.createMany({ data: ids.slice(i, i + 5_000).map((id) => ({ id, customerId: "busy", packId: "mystery", priceBits: 1000, createdAt: IN_WEEK })) });
    await pull("a", "Charizard", 12_000);
    expect((await potwView(db, null, NOW)).nominees.map((x) => x.name)).toEqual(["Charizard"]);
    await db.siteOpening.deleteMany({ where: { customerId: "busy" } });
  }, 60_000);

  it("a hit sold back and pulled again stays with the collector who pulled it that week, on new and older lists", async () => {
    const a = await pull("a", "Charizard", 12_000, { tier: "Mythic" });
    await db.sitePull.create({ data: { openingId: a.opening.id, copyId: a.copy.id, customerId: "a", tier: "Mythic", language: "English", era: "Modern" } });
    const again = async (who: string) => {
      await db.siteCustomer.upsert({ where: { id: who }, update: {}, create: { id: who, email: who + "@example.com" } });
      const o = await db.siteOpening.create({ data: { customerId: who, packId: "gold", priceBits: 1000, createdAt: new Date("2026-12-07T15:00:00Z") } });
      await db.sitePull.create({ data: { openingId: o.id, copyId: a.copy.id, customerId: who, tier: "Legendary", language: "English", era: "Modern" } });
      await db.siteCopy.update({ where: { id: a.copy.id }, data: { openingId: o.id, pulledTier: "Legendary", ownerId: who } });
    };
    await again("b"); // pulled again before the list was made
    expect((await potwView(db, "a", NOW)).nominees).toMatchObject([{ name: "Charizard", packId: "mystery", tier: "Mythic", mine: true }]);
    await votePotw(db, "z", a.copy.id, NOW);
    await again("c"); // and again during the vote
    const slate = await db.sitePlayEvent.findFirstOrThrow({ where: { kind: POTW_SLATE } });
    await db.sitePlayEvent.update({ where: { id: slate.id }, data: { detail: { week: "2026-11-30", ids: [a.copy.id] } } }); // as saved before Jan 2 2027
    expect((await potwView(db, "a", NOW)).nominees).toMatchObject([{ mine: true, votes: 1 }]);
    expect(await potwWinnerOwner(db, new Date(NOW.getTime() + 7 * 86_400_000))).toMatchObject({ ownerId: "a" });
  });
});
