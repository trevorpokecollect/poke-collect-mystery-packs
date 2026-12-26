// Top-Up Bonus event (Dec 15 2026): +N% on every top-up whose checkout starts while it runs, its own ledger row.
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { clearEventCache } from "../engage/events.server";
import { balanceOf } from "../core/ledger.server";
import { handleCoinflowEvent, topupPackage } from "../payments/coinflow.server";
import { topupEventBonus, topupEventView } from "./topup-event.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });

describe.skipIf(!url)("top-up bonus event", () => {
  let customerId = "";
  const H = 3600_000;
  const wipe = async () => {
    await db.siteWebhookEvent.deleteMany();
    await db.siteTopup.deleteMany();
    await db.siteLedger.deleteMany();
    await db.siteWallet.deleteMany();
    await db.siteEvent.deleteMany({ where: { OR: [{ kind: "topup_bonus" }, { id: { startsWith: "evt_also_" } }] } });
    await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@tev.test" } } });
    clearEventCache();
  };
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await wipe();
    customerId = (await db.siteCustomer.create({ data: { email: `a${Date.now()}@tev.test` } })).id;
  });
  afterAll(async () => {
    await wipe();
    await db.$disconnect();
  });
  const event = (startsAt: Date, endsAt: Date, pct = 10, capBits: number | null = null) =>
    db.siteEvent.create({ data: { id: `evt_test_${startsAt.getTime()}`, kind: "topup_bonus", title: "+10% Top-Up Bonus", multiplier: pct, capBits, startsAt, endsAt } });

  it("only while it runs; 10% rounded down, no cap unless set", async () => {
    const now = Date.now();
    await event(new Date(now - H), new Date(now + H));
    expect(await topupEventBonus(db, 50000)).toMatchObject({ pct: 10, bits: 5000 });
    expect(await topupEventBonus(db, 1234)).toMatchObject({ bits: 123 });
    expect(await topupEventBonus(db, 1000, new Date(now + 2 * H))).toBeNull(); // after it
    expect(await topupEventBonus(db, 1000, new Date(now - 2 * H))).toBeNull(); // before it
    expect(await topupEventView(db)).toMatchObject({ pct: 10, capBits: null });
    await db.siteEvent.deleteMany({ where: { kind: "topup_bonus" } });
    await event(new Date(now - H), new Date(now + H), 10, 1500);
    expect(await topupEventBonus(db, 200000)).toMatchObject({ bits: 1500 });
  });

  it("names Double XP and Double Sparks for the bar only when they cover every paid pack until the bonus ends", async () => {
    const now = Date.now(), start = new Date(now - H), end = new Date(now + H);
    const add = (id: string, kind: string, more = {}) => db.siteEvent.create({ data: { id: `evt_also_${id}`, kind, title: "x", multiplier: 2, startsAt: start, endsAt: end, ...more } });
    await event(start, end);
    await add("pack", "double_xp", { packId: "gold", multiplier: 3 });
    await add("short", "double_sparks", { endsAt: new Date(now + H / 2) });
    clearEventCache();
    expect((await topupEventView(db))?.also).toEqual([]);
    await add("xp", "double_xp");
    await db.siteEvent.update({ where: { id: "evt_also_short" }, data: { endsAt: end } });
    clearEventCache();
    expect((await topupEventView(db))?.also).toEqual(["Double XP", "Double Sparks"]);
  });

  it("credits its own BONUS row on top of the $500 bonus; a refund takes it all back", async () => {
    const pkg = topupPackage(50000)!;
    const t = await db.siteTopup.create({
      data: { customerId, ...pkg, bonusBits: pkg.bonusBits + 5000, eventBits: 5000, eventId: "evt_x", billingState: "TX", billingZip: "75001" },
    });
    const settled = { eventType: "Settled", data: { id: "pay_tev", subtotal: { cents: t.cents, currency: "USD" }, webhookInfo: { topupId: t.id, customerId } } };
    await handleCoinflowEvent({ db }, settled);
    await handleCoinflowEvent({ db }, settled); // replay pays nothing more
    expect(await balanceOf(db, customerId)).toBe(50000 + 2500 + 5000);
    const rows = await db.siteLedger.findMany({ where: { customerId, kind: "BONUS" }, orderBy: { idempotencyKey: "asc" } });
    expect(rows.map((r) => [r.idempotencyKey, r.delta])).toEqual([[`topup:${t.id}:bonus`, 2500], [`topup:${t.id}:event`, 5000]]);
    expect(rows[1].note).toBe("Top-Up Bonus Event (+10%)");
    await handleCoinflowEvent({ db }, { eventType: "Refund", data: { paymentId: "pay_tev", refundId: "re_1" } });
    expect(await balanceOf(db, customerId)).toBe(0);
  });
});
