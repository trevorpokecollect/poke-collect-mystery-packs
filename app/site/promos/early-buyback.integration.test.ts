import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { owedBells, runEarlyBuyback } from "./early-buyback.server";
import { priceKey } from "../core/stock.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const EMAIL = "@early-buyback.test";
const NOW = new Date("2026-12-11T20:00:00Z");
const OLD = new Date("2026-12-01T20:00:00Z"); // 10 days before NOW: inactive

describe.skipIf(!url)("Early Buyback (Dec 11 2026)", () => {
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  afterAll(async () => { await db.$disconnect(); });

  let n = 0;
  async function welcomeAccount(cards: number[]) {
    const c = await db.siteCustomer.create({ data: { email: "fan" + ++n + EMAIL, createdAt: OLD } });
    const o = await db.siteOpening.create({ data: { customerId: c.id, packId: "eb-wildcard", priceBits: 0, createdAt: OLD } });
    const ids: string[] = [];
    for (const retail of cards) {
      const k = `eb-pk-${n}-${ids.length}`;
      const copy = await db.siteCopy.create({ data: {
        receiptKey: "eb:" + k, printingKey: k, title: `Eevee ${retail}`, game: "pokemon", setName: "Test", number: "1", name: "Eevee",
        finish: "Normal", language: "English", condition: "Near Mint", lookKey: k, faceKey: k, status: "VAULTED", ownerId: c.id, openingId: o.id, retailBits: retail,
      } });
      await db.sitePrice.create({ data: { printingKey: priceKey(copy.printingKey, copy.condition), retailBits: retail, buybackBits: Math.round(retail * 0.8) } });
      ids.push(copy.id);
    }
    return { customer: c, ids };
  }
  const balance = async (id: string) => (await db.siteLedger.findMany({ where: { customerId: id } })).reduce((s, r) => s + r.delta, 0);

  beforeEach(async () => {
    const cs = (await db.siteCustomer.findMany({ where: { email: { endsWith: EMAIL } }, select: { id: true } })).map((c) => c.id);
    await db.siteNotice.deleteMany({ where: { customerId: { in: cs } } });
    await db.siteSession.deleteMany({ where: { customerId: { in: cs } } });
    await db.siteLedger.deleteMany({ where: { customerId: { in: cs } } });
    const copyIds = (await db.siteCopy.findMany({ where: { receiptKey: { startsWith: "eb:" } }, select: { id: true } })).map((c) => c.id);
    await db.siteCopyEvent.deleteMany({ where: { copyId: { in: copyIds } } });
    await db.siteCopy.deleteMany({ where: { receiptKey: { startsWith: "eb:" } } });
    await db.sitePrice.deleteMany({ where: { printingKey: { startsWith: "eb-pk-" } } });
    await db.siteOpening.deleteMany({ where: { customerId: { in: cs } } });
    await db.siteCustomer.deleteMany({ where: { id: { in: cs } } });
  });

  it("pays 100% once per card, under $4 only, with one bell per account; a second run pays and bells nothing", async () => {
    const { customer, ids } = await welcomeAccount([150, 399, 400]);
    const r = await runEarlyBuyback(db, "t1", NOW);
    expect(r).toMatchObject({ accounts: 1, cards: 2, paid: 549 });
    expect(await balance(customer.id)).toBe(549);
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: ids[2] } })).status).toBe("VAULTED"); // $4.00 is not under $4
    const bells = await db.siteNotice.findMany({ where: { customerId: customer.id } });
    expect(bells).toHaveLength(1);
    expect(bells[0].body).toContain("549 Cardbits");
    // Run again (a redeploy, or the same pass resumed): nothing new.
    expect(await runEarlyBuyback(db, "t1", NOW)).toMatchObject({ accounts: 0, cards: 0, paid: 0 });
    expect(await owedBells(db, "t1", NOW)).toBe(0);
    expect(await balance(customer.id)).toBe(549);
    expect(await db.siteNotice.count({ where: { customerId: customer.id } })).toBe(1);
  });

  it("an interrupted pass that paid without a bell gets its bell on the next run, once", async () => {
    const { customer } = await welcomeAccount([200]);
    await runEarlyBuyback(db, "t2", NOW);
    await db.siteNotice.deleteMany({ where: { customerId: customer.id } }); // as if the old code stopped before the bell
    expect(await owedBells(db, "t2", NOW)).toBe(1);
    expect(await owedBells(db, "t2", NOW)).toBe(0);
    const bells = await db.siteNotice.findMany({ where: { customerId: customer.id } });
    expect(bells).toHaveLength(1);
    expect(bells[0].body).toContain("Eevee 200");
    expect(await balance(customer.id)).toBe(200);
  });

  it("leaves an account that signed in within 3 days alone", async () => {
    const active = await welcomeAccount([100]);
    await db.siteSession.create({ data: { id: "eb-session-" + active.customer.id, customerId: active.customer.id, createdAt: new Date(NOW.getTime() - 864e5), expiresAt: new Date(NOW.getTime() + 864e5) } });
    const r = await runEarlyBuyback(db, "t3", NOW);
    expect(r.cards).toBe(0);
    expect(await balance(active.customer.id)).toBe(0);
  });
});
