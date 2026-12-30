// Dec 13 2026 (Trevor): tap a Live Pulls / Biggest Hits card -> "Ask to Trade" -> anonymous notice to the owner.
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ASK_DAILY, askToTrade, pullCard } from "./trade-interest.server";
import { wantKeyParts } from "../wants.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });

describe.skipIf(!url)("Ask to Trade (pulled cards)", () => {
  type V = { id: string; closedAt: Date | null; frozenAt: Date | null };
  let owner: V, fan: V, other: V;
  const PACK = "ti-pack";
  const wipe = async () => {
    const ids = (await db.siteCustomer.findMany({ where: { email: { endsWith: "@interest.test" } }, select: { id: true } })).map((x) => x.id);
    await db.siteTradeInterest.deleteMany({ where: { OR: [{ customerId: { in: ids } }, { ownerId: { in: ids } }] } });
    await db.siteWant.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteNotice.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteBlock.deleteMany({ where: { blockerId: { in: ids } } });
    await db.siteCopy.deleteMany({ where: { receiptKey: { startsWith: "ti-" } } });
    await db.siteOpening.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteCustomer.deleteMany({ where: { id: { in: ids } } });
  };
  const make = async (email: string) => {
    const x = await db.siteCustomer.create({ data: { email } });
    return { id: x.id, closedAt: null, frozenAt: null };
  };
  let n = 0;
  const pulled = async (who: string, name: string, extra: Record<string, unknown> = {}) => {
    const o = await db.siteOpening.create({ data: { customerId: who, packId: PACK, priceBits: 1000, revealedAt: new Date() } });
    const id = `ti-${++n}-${Date.now()}`;
    await db.siteCopy.create({
      data: { id, receiptKey: id, printingKey: "p" + id, title: name, game: "pokemon", setName: "Interest Set", number: String(n), name, finish: "Holofoil", language: "English", condition: "NM", lookKey: "l" + id, faceKey: "f" + id, status: "VAULTED", ownerId: who, pulledTier: "Epic", openingId: o.id, ...extra },
    });
    return id;
  };
  const notices = (who: string) => db.siteNotice.findMany({ where: { customerId: who } });

  beforeAll(async () => {
    await db.sitePack.upsert({ where: { id: PACK }, create: { id: PACK, title: "Interest Pack", priceBits: 1000 }, update: {} });
  });
  beforeEach(async () => {
    await wipe();
    owner = await make("owner@interest.test");
    fan = await make("fan@interest.test");
    other = await make("other@interest.test");
  });
  afterAll(async () => {
    await wipe();
    await db.sitePack.deleteMany({ where: { id: PACK } });
    await db.$disconnect();
  });

  it("asks anonymously: owner gets one notice, asker gets the card on their Want List, never the owner's name", async () => {
    const id = await pulled(owner.id, "Dark Raichu");
    const before = await pullCard(db, id, fan.id);
    expect(before).toMatchObject({ status: "vault", mine: false, asked: false, canAsk: true });
    expect(JSON.stringify(before)).not.toContain(owner.id);
    const r = await askToTrade(db, id, fan);
    expect(r).toMatchObject({ asked: true, already: false, wantSaved: true });
    const w = await db.siteWant.findMany({ where: { customerId: fan.id } });
    expect(w.map((x) => x.cardKey)).toEqual([JSON.stringify(wantKeyParts({ language: "English", setName: "Interest Set", number: "1", name: "Dark Raichu", finish: "Holofoil" }))]);
    const ns = await notices(owner.id);
    expect(ns).toHaveLength(1);
    expect(ns[0].title).toBe("A Collector Wants to Trade for Your Dark Raichu");
    expect(ns[0].body).not.toContain("fan");
    // Asking again is a no-op; a second collector the same day doesn't add another notice.
    expect(await askToTrade(db, id, fan)).toMatchObject({ already: true });
    await askToTrade(db, id, other);
    expect(await notices(owner.id)).toHaveLength(1);
    expect(await pullCard(db, id, fan.id)).toMatchObject({ asked: true });
    expect(await pullCard(db, id, owner.id)).toMatchObject({ mine: true, canAsk: false, asks: 2 });
  });

  it("refuses own, sold-back, shipped, demo and on-hold; blocked looks sent but notifies nobody", async () => {
    const mine = await pulled(fan.id, "Pikachu");
    await expect(askToTrade(db, mine, fan)).rejects.toMatchObject({ code: "mine" });
    const sold = await pulled(owner.id, "Machamp", { status: "FOR_SALE", ownerId: null });
    expect(await pullCard(db, sold, fan.id)).toMatchObject({ status: "sold", canAsk: false, shopHref: "/trade#buy-from-cardbit" });
    await expect(askToTrade(db, sold, fan)).rejects.toMatchObject({ code: "sold" });
    const shipped = await pulled(owner.id, "Charizard", { status: "SHIPPED" });
    expect(await pullCard(db, shipped, fan.id)).toMatchObject({ status: "shipped", canAsk: false });
    await expect(askToTrade(db, shipped, fan)).rejects.toMatchObject({ code: "gone" });
    const demo = await pulled(owner.id, "Mew", { demo: true });
    expect(await pullCard(db, demo, fan.id)).toBeNull();
    const id = await pulled(owner.id, "Umbreon");
    await expect(askToTrade(db, id, { ...fan, frozenAt: new Date() })).rejects.toMatchObject({ code: "on_hold" });
    await db.siteBlock.create({ data: { blockerId: owner.id, blockedId: fan.id } });
    expect(await askToTrade(db, id, fan)).toMatchObject({ asked: true });
    expect(await notices(owner.id)).toHaveLength(0);
  });

  it("caps asks per day", async () => {
    for (let i = 0; i < ASK_DAILY; i++) await askToTrade(db, await pulled(owner.id, "Card " + i), fan);
    await expect(askToTrade(db, await pulled(owner.id, "One More"), fan)).rejects.toMatchObject({ code: "limit" });
  });
});
