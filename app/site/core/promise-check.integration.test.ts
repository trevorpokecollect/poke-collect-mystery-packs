import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cardbitDay, previousDay } from "../../lib/cardbit-levels";
import { SITE_REWARDS_SHOP } from "../../lib/cardbit-flags.server";
import { listKey } from "../store/list-read.server";
import { listVersionId } from "../store/pick-list";
import { checkPromises, offOdds, runPromiseCheck } from "./promise-check.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const now = new Date("2027-01-06T09:30:00Z"); // Wednesday 3:30 AM Central
const wipe = async () => {
  await db.cardbitSpin.deleteMany();
  await db.siteRestock.deleteMany();
  await db.siteCopyEvent.deleteMany();
  await db.siteCopy.deleteMany();
  await db.siteWant.deleteMany();
  await db.sitePlayEvent.deleteMany();
  await db.siteOpening.deleteMany();
  await db.siteSubscription.deleteMany();
  await db.siteCustomer.deleteMany();
  await db.appValue.deleteMany({ where: { OR: [{ key: { startsWith: "site:" } }, { key: listKey("chase") }] } });
  await db.sitePack.deleteMany({ where: { id: "chase" } });
};
const bad = async () => (await checkPromises(db, now)).filter((r) => !r.ok);
const spins = (n: number, cards: number) => db.cardbitSpin.createMany({ data: Array.from({ length: n }, (_, i) => ({ shop: SITE_REWARDS_SHOP, customerId: "c" + i, day: previousDay(cardbitDay(now)), tier: "holo", prizeKind: i < cards ? "card" : "sparks", amount: i < cards ? null : 150 })) });
const copy = (id: string, retailBits: number, status = "POOLED") => db.siteCopy.create({ data: { id, receiptKey: id, game: "pokemon", number: "1", lookKey: id, faceKey: id, status, retailBits, title: id, name: id, setName: "Set", printingKey: id, condition: "NM", language: "English", finish: "Holo", ownerId: null } as never });

it("offOdds: luck passes, a dead prize pool doesn't", () => {
  expect(offOdds(140, 160)).toBe(false);
  expect(offOdds(0, 160)).toBe(true);
  expect(offOdds(0, 3)).toBe(false);
  expect(offOdds(400, 160)).toBe(true);
});

describe.skipIf(!url)("promises against results", () => {
  beforeAll(() => { execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" }); });
  beforeEach(async () => { await wipe(); vi.stubEnv("SITE_LIST_PACKS", "chase:on"); });
  afterAll(async () => { vi.unstubAllEnvs(); await wipe(); await db.$disconnect(); });

  it("reports spins that never pay a card (Dec 10 2026 to Jan 1 2027), and passes when they pay what the odds say", async () => {
    await spins(500, 1);
    expect((await bad()).find((r) => r.check === "spin-odds")?.text).toContain("500 spins paid 1 cards, the odds say about 110");
    await db.cardbitSpin.deleteMany();
    await spins(500, 105);
    expect((await bad()).some((r) => r.check === "spin-odds")).toBe(false);
  });

  it("names a used-up spin prize limit as the limit, not as bad odds", async () => {
    await spins(500, 1);
    await db.cardbitSpin.updateMany({ where: { prizeKind: "card" }, data: { valueBits: 489_900 } });
    const checks = (await bad()).map((r) => r.check);
    expect(checks).toContain("spin-limit");
    expect(checks).not.toContain("spin-odds");
  });

  it("reports a list pack with no Legendary, and top cards that left without being pulled (Chase, Jan 1 2027)", async () => {
    const rules = [{ name: "Common", min: 0 }, { name: "Legendary", min: 10_000 }, { name: "Mythic", min: 50_000 }];
    await db.sitePack.create({ data: { id: "chase", title: "Chase Pack", priceBits: 6000, cardsPerPack: 1, active: true, kind: "pack", tierRules: rules } });
    await copy("low", 3_000);
    for (const id of ["a", "b", "c", "pulled"]) await copy(id, 20_000, id === "pulled" ? "VAULTED" : "POOLED");
    await db.siteCopyEvent.create({ data: { copyId: "pulled", fromStatus: "POOLED", toStatus: "VAULTED", actor: "customer:x", reason: "pack opening o1", createdAt: new Date(now.getTime() - 3_600_000) } });
    await db.appValue.create({ data: { key: listKey("chase"), value: JSON.stringify({ ids: ["low"], version: 2, at: now.toISOString() }) } });
    const row = await db.siteRestock.create({ data: { packId: listVersionId("chase"), status: "LIVE", version: 2, poolIds: ["low"], poolHash: "x", poolSize: 1, removeIds: ["a", "b", "c", "pulled"], liveAt: new Date(now.getTime() - 3_600_000) } });
    const r = await bad();
    expect(r.find((x) => x.check === "top-tier")?.text).toContain("0 Legendary");
    expect(r.find((x) => x.check === "top-left")?.text).toContain("3 Legendary or Mythic cards left without being pulled");
    // The morning list changes cards on purpose.
    await db.siteRestock.update({ where: { id: row.id }, data: { note: "New Cards" } });
    expect((await bad()).some((x) => x.check === "top-left")).toBe(false);
  });

  it("reports an empty Pull of the Week vote, stalled Want List alerts and a late Pack Pass renewal; a clean site only logs ok", async () => {
    const c = await db.siteCustomer.create({ data: { email: "promise@example.com" } });
    await db.siteOpening.create({ data: { customerId: c.id, packId: "gold", priceBits: 3500, createdAt: new Date("2026-12-30T18:00:00Z") } as never });
    await db.siteWant.create({ data: { customerId: c.id, cardKey: '["English","Set","1","Mew","Holo"]' } });
    await db.siteSubscription.create({ data: { customerId: c.id, tier: "plus", provider: "stripe", providerRef: "s1", status: "ACTIVE", currentPeriodEnd: new Date(now.getTime() - 4 * 86_400_000) } });
    expect((await bad()).map((r) => r.check)).toEqual(expect.arrayContaining(["pull-of-week", "want-alerts", "pack-pass"]));
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await runPromiseCheck(db, now);
    expect(err.mock.calls.some(([m]) => String(m).startsWith("[promise-check] PROBLEM pull-of-week"))).toBe(true);
    err.mockRestore();
  });
});
