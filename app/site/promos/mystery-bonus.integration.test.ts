// Mystery Bonus (Jan 3 2027): a random 10% to 50% on every $25+ top-up, rolled once when the payment is credited.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { clearEventCache, createEvent } from "../engage/events.server";
import { balanceOf } from "../core/ledger.server";
import { handleCoinflowEvent, topupPackage } from "../payments/coinflow.server";
import { topupCreditedBits } from "../payments/topup-credit.server";
import { MYSTERY_ODDS, mysteryBonusView, mysteryPct, rollMysteryBonus } from "./mystery-bonus.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const H = 3600_000;

describe("mystery bonus odds", () => {
  it("every roll lands on its listed chance, about 15% on average", () => {
    const all = Array.from({ length: 100 }, (_, i) => mysteryPct(i));
    for (const [pct, chance] of MYSTERY_ODDS) expect(all.filter((p) => p === pct)).toHaveLength(chance);
    expect(all.reduce((s, p) => s + p, 0) / 100).toBeCloseTo(14.6);
  });
});

describe.skipIf(!url)("mystery bonus", () => {
  const wipe = async () => {
    await db.siteWebhookEvent.deleteMany();
    await db.siteTopup.deleteMany();
    await db.siteLedger.deleteMany();
    await db.siteWallet.deleteMany();
    await db.siteEvent.deleteMany({ where: { kind: { in: ["topup_mystery", "topup_bonus"] } } });
    await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@mys.test" } } });
    clearEventCache();
  };
  beforeAll(() => { execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" }); });
  beforeEach(wipe);
  afterEach(() => vi.unstubAllEnvs());
  afterAll(async () => { await wipe(); await db.$disconnect(); });

  const event = (from = -H) => createEvent(db, "t", { kind: "topup_mystery", multiplier: 25, startsAt: new Date(Date.now() + from).toISOString(), endsAt: new Date(Date.now() + from + 2 * H).toISOString() });
  const person = async () => (await db.siteCustomer.create({ data: { email: `${randomUUID()}@mys.test` } })).id;
  const start = async (customerId: string, bits: number, more = {}) => db.siteTopup.create({ data: { customerId, ...topupPackage(bits)!, billingState: "TX", billingZip: "75001", ...more } });
  const settle = (id: string, cents: number) => handleCoinflowEvent({ db }, { eventType: "Settled", data: { id: `pay_${id}`, subtotal: { cents, currency: "USD" }, webhookInfo: { topupId: id } } } as never);
  const eventRow = (id: string) => db.siteLedger.findUnique({ where: { idempotencyKey: `topup:${id}:event` } });

  it("credits once with its own ledger row and line, and a refund takes it back", async () => {
    await event();
    const c = await person(), t = await start(c, 5000);
    expect(t.eventBits).toBe(0); // nothing about the roll exists before the payment
    await settle(t.id, 5000);
    const row = (await eventRow(t.id))!, saved = await db.siteTopup.findUniqueOrThrow({ where: { id: t.id } });
    const pct = (row.delta * 100) / 5000;
    expect(MYSTERY_ODDS.map(([p]) => p as number)).toContain(pct);
    expect(row.note).toBe(`Mystery Bonus (+${pct}%)`);
    expect(saved).toMatchObject({ eventBits: row.delta, bonusBits: row.delta });
    expect(await topupCreditedBits(db, saved)).toEqual({ bits: 5000 + row.delta, extras: [{ key: "mystery", label: "Mystery Bonus", bits: row.delta }] });
    expect(await settle(t.id, 5000)).toBe("replay");
    expect(await balanceOf(db, c)).toBe(5000 + row.delta);
    await handleCoinflowEvent({ db }, { eventType: "Refund", data: { id: `pay_${t.id}`, refundId: "r1" } } as never);
    expect(await balanceOf(db, c)).toBe(0);
  }, 60_000);

  it("only $25 and up, only checkouts started while it runs, never gift cards or beside a Top-Up Bonus event", async () => {
    await event();
    const c = await person();
    const roll = (t: Awaited<ReturnType<typeof start>>) => db.$transaction((tx) => rollMysteryBonus(tx, t, () => 99));
    expect(await roll(await start(c, 2400))).toBeNull();
    expect(await roll(await start(c, 2500))).toEqual({ pct: 50, bits: 1250 });
    expect(await roll(await start(c, 5000, { createdAt: new Date(Date.now() - 3 * H) }))).toBeNull();
    expect(await roll(await start(c, 5000, { kind: "GIFT" }))).toBeNull();
    expect(await roll(await start(c, 5000, { eventBits: 500, bonusBits: 500 }))).toBeNull();
  }, 60_000);

  it("adds to the First Top-Up Bonus whatever it rolled", async () => {
    vi.stubEnv("SITE_FIRST_TOPUP_BONUS", "on");
    vi.stubEnv("SITE_FIRST_TOPUP_HOURS", "0");
    await event();
    for (let i = 0; i < 6; i++) {
      const c = await person(), t = await start(c, 5000);
      await settle(t.id, 5000);
      expect(await balanceOf(db, c)).toBe(5000 + 1000 + (await eventRow(t.id))!.delta);
    }
  }, 60_000);

  it("shows the real odds while it runs", async () => {
    await expect(createEvent(db, "t", { kind: "topup_mystery", multiplier: 25.5, startsAt: new Date().toISOString(), endsAt: new Date(Date.now() + H).toISOString() })).rejects.toThrow(/whole number/);
    expect(await mysteryBonusView(db)).toBeNull();
    await event();
    expect(await mysteryBonusView(db)).toMatchObject({ title: "Mystery Bonus", minDollars: 25, odds: MYSTERY_ODDS.map(([pct, chance]) => ({ pct, chance })) });
  });
});
