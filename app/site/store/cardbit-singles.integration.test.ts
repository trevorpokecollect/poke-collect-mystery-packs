import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cardbitSingles } from "./cardbit-singles.server";

// Buy From Cardbit (Dec 30 2026): only Cardbit's own, unsold, priced singles; never a pooled or vaulted copy.
const run = process.env.TEST_DATABASE_URL ? describe : describe.skip;
run("Buy From Cardbit singles", () => {
  const db = new PrismaClient({ datasourceUrl: process.env.TEST_DATABASE_URL });
  const tag = "bfc" + Date.now();
  const copy = (n: string, status: string) => ({ id: tag + n, receiptKey: tag + n, printingKey: tag + n, title: tag + n, name: tag + n, setName: "Test Set", number: "1", finish: "Holofoil", lookKey: tag + n, faceKey: tag + n, language: "English", condition: "Near Mint", game: "pokemon", image: "https://product-images.tcgplayer.com/fit-in/400x400/1.jpg", status, retailBits: n === "dear" ? 900 : 100, kind: "card" });
  beforeAll(async () => {
    const rows = [copy("cheap", "FOR_SALE"), copy("dear", "FOR_SALE"), copy("draft", "DRAFT"), copy("vault", "VAULTED")];
    await db.sitePrice.createMany({ data: rows.map((r) => ({ printingKey: r.printingKey + "|near mint", retailBits: r.id.endsWith("dear") ? 900 : 100, buybackBits: 80 })) });
    await db.siteCopy.createMany({ data: rows });
  });
  afterAll(async () => {
    await db.siteCopy.deleteMany({ where: { id: { startsWith: tag } } });
    await db.sitePrice.deleteMany({ where: { printingKey: { startsWith: tag } } });
    await db.$disconnect();
  });
  it("lists for-sale cards only, dearest first", async () => {
    const mine = (await cardbitSingles(db)).filter((c) => c.name.startsWith(tag));
    expect(mine.map((c) => [c.name.slice(tag.length), c.priceBits])).toEqual([["dear", 900], ["cheap", 100]]);
  });
});
