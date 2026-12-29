// Weekly Leaderboard prizes paid automatically when the Week closes (Dec 14 2026). Runs against TEST_DATABASE_URL.
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { applyLedger } from "../core/ledger.server";
import { payWeeklyPrizes, prizeKey, weekLabel } from "./leaderboard-prizes.server";

const url = process.env.TEST_DATABASE_URL;
process.env.SITE_CACHE = "off"; // read each Week's board fresh
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
// Monday Dec 14 2026, 12:05 AM CT: the Week of Dec 7-13 just closed.
const NOW = new Date("2026-12-14T06:05:00Z");
const IN_WEEK = new Date("2026-12-10T18:00:00Z");
const sent: { to: string; subject: string }[] = [];
const mailer = { send: async (m: { to: string; subject: string }) => { sent.push({ to: m.to, subject: m.subject }); return { id: "m" + sent.length }; } };
const deps = () => ({ db, mailer: mailer as never, env: { CARDBIT_SITE_URL: "https://site.test" } as NodeJS.ProcessEnv });

async function spend(customerId: string, bits: number, at = IN_WEEK) {
  await db.siteCustomer.upsert({ where: { id: customerId }, update: {}, create: { id: customerId, email: customerId + "@example.com" } });
  await db.$transaction((tx) => applyLedger(tx, { customerId, delta: bits, kind: "TOPUP", idempotencyKey: "t-" + customerId + bits + at.getTime() }));
  const o = await db.siteOpening.create({ data: { customerId, packId: "mystery", priceBits: bits, demo: false, createdAt: at } });
  await db.$transaction((tx) => applyLedger(tx, { customerId, delta: -bits, kind: "PACK", idempotencyKey: "p-" + o.id, ref: o.id }));
  await db.siteLedger.updateMany({ where: { ref: o.id }, data: { createdAt: at } });
}

describe.skipIf(!url)("weekly leaderboard prizes", () => {
  beforeAll(() => { execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" }); });
  beforeEach(async () => {
    sent.length = 0;
    for (const t of ["sitePlayEvent", "siteNotice", "siteEmail", "siteLedger", "siteWallet", "siteOpening", "siteCustomer", "appValue"] as const)
      await (db[t] as unknown as { deleteMany: () => Promise<unknown> }).deleteMany();
  });
  afterAll(async () => { await db.$disconnect(); });

  it("records the top 10 when the week closes and pays each one once, with a bell notice and an email", async () => {
    for (let i = 1; i <= 12; i++) await spend("c" + String(i).padStart(2, "0"), 1000 * (13 - i));
    const first = await payWeeklyPrizes(deps(), NOW);
    expect(first.paid.map((p) => [p.customerId, p.rank, p.bits])).toEqual([
      ["c01", 1, 5000], ["c02", 2, 3000], ["c03", 3, 2000], ["c04", 4, 1000], ["c05", 5, 1000],
      ["c06", 6, 500], ["c07", 7, 500], ["c08", 8, 500], ["c09", 9, 500], ["c10", 10, 500],
    ]);
    const credits = await db.siteLedger.findMany({ where: { kind: "REWARD" } });
    expect(credits.reduce((s, r) => s + r.delta, 0)).toBe(14_500);
    expect(credits.find((r) => r.customerId === "c01")?.note).toBe("Weekly Leaderboard prize: #1 for Dec 7-13");
    expect(await db.siteNotice.count({ where: { kind: "giveaway" } })).toBe(10);
    expect(sent).toHaveLength(10);
    expect(sent[0]).toEqual({ to: "c01@example.com", subject: "You Finished #1 On The Weekly Leaderboard: +5,000 Cardbits" });

    // Re-runs (every 2 minutes, every copy of the site) never pay or notify twice.
    const again = await payWeeklyPrizes(deps(), new Date(NOW.getTime() + 120_000));
    expect(again.paid).toHaveLength(0);
    expect(await db.siteLedger.count({ where: { kind: "REWARD" } })).toBe(10);
    expect(await db.siteNotice.count()).toBe(10);
    expect(sent).toHaveLength(10);
  });

  it("holds a frozen winner's prize until the review clears, and never pays a closed account", async () => {
    // The Week of Dec 14-20 (each test uses its own Week: winners are recorded once per Week per process).
    const at = new Date("2026-12-17T18:00:00Z");
    const NOW = new Date("2026-12-21T06:05:00Z");
    await spend("a", 9000, at);
    await spend("b", 8000, at);
    await db.siteCustomer.update({ where: { id: "a" }, data: { frozenAt: NOW } });
    await db.siteCustomer.update({ where: { id: "b" }, data: { closedAt: NOW } });
    const r = await payWeeklyPrizes(deps(), NOW);
    expect(r.paid).toHaveLength(0);
    expect(r.held.map((h) => h.customerId)).toEqual(["a"]);
    expect(r.skipped.map((h) => h.customerId)).toEqual(["b"]);

    await db.siteCustomer.update({ where: { id: "a" }, data: { frozenAt: null } });
    const later = await payWeeklyPrizes(deps(), new Date(NOW.getTime() + 86_400_000));
    expect(later.paid.map((p) => [p.customerId, p.bits])).toEqual([["a", 5000]]);
    expect(await db.siteLedger.findUnique({ where: { idempotencyKey: prizeKey("2026-12-14", 1) } })).not.toBeNull();
  });

  it("leaves Week 1 (paid by hand) alone and pays nothing while the switch is off", async () => {
    await spend("w1", 5000, new Date("2026-12-05T18:00:00Z"));
    expect((await payWeeklyPrizes(deps(), new Date("2026-12-07T06:05:00Z"))).paid).toHaveLength(0); // week 2026-11-30
    await spend("w2", 5000);
    const off = await payWeeklyPrizes({ ...deps(), env: { SITE_LEADERBOARD_AUTOPAY: "off" } }, NOW);
    expect(off.paid).toHaveLength(0);
    expect(await db.siteLedger.count({ where: { kind: "REWARD" } })).toBe(0);
  });

  it("labels weeks", () => {
    expect(weekLabel("2026-12-07")).toBe("Dec 7-13");
    expect(weekLabel("2026-12-28")).toBe("Dec 28 - Jan 3");
  });
  it("closes a week with more than 32,767 paid openings (Dec 27 2026: one value per opening broke the board)", async () => {
    // 40,000 openings spread over 50 collectors: c00 spends most. One demo opening and one refunded opening never count.
    // The real case: the Week of Dec 21-27 2026, closed Monday Dec 28 12:05 AM CT.
    const BIG_NOW = new Date("2026-12-28T06:05:00Z");
    const BIG_WEEK = new Date("2026-12-24T18:00:00Z");
    const n = 40_000;
    const ids = Array.from({ length: 50 }, (_, i) => "big" + String(i).padStart(2, "0"));
    await db.siteCustomer.createMany({ data: ids.map((id) => ({ id, email: id + "@example.com" })) });
    const rows = Array.from({ length: n }, (_, k) => ({ id: "op" + k, customerId: ids[k < 2000 ? 0 : k % 50], packId: "mystery", priceBits: 100, demo: k === 1, createdAt: BIG_WEEK }));
    for (let k = 0; k < n; k += 5000) await db.siteOpening.createMany({ data: rows.slice(k, k + 5000) });
    const debits = rows.map((o) => ({ customerId: o.customerId, delta: -100, balanceAfter: 0, kind: "PACK", ref: o.id, idempotencyKey: "p-" + o.id, createdAt: BIG_WEEK }));
    for (let k = 0; k < n; k += 5000) await db.siteLedger.createMany({ data: debits.slice(k, k + 5000) });
    await db.siteLedger.create({ data: { customerId: ids[0], delta: 100, balanceAfter: 0, kind: "REFUND", ref: "op0", idempotencyKey: "r-op0", createdAt: BIG_WEEK } });
    const out = await payWeeklyPrizes(deps(), BIG_NOW);
    expect(out.paid[0]).toMatchObject({ customerId: ids[0], rank: 1, bits: 5000 });
    expect(out.paid).toHaveLength(10);
    // big00: 2,000 own openings + every 50th after (760) = 2,760, minus the demo and the refund.
    const { siteWeeklyStandings } = await import("../rewards/rewards.server");
    const week = await siteWeeklyStandings(db, ids[0], BIG_WEEK);
    expect(week.you).toEqual({ rank: 1, score: (2760 - 2) * 100 });
  }, 120_000);
});
