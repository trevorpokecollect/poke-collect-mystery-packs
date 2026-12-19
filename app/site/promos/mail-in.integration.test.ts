import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { balanceOf } from "../core/ledger.server";
import { activeRound, enterOrBonus } from "../../giveaway/entries.server";
import { SITE_GIVEAWAY_SHOP as shop, joinEmail, setSiteGiveaway, settleDueSiteRounds } from "./promos.server";
import { logMailIn, mailInLog, MAIL_IN_SHOP } from "./mail-in.server";
import { siteWeeklyStandings } from "../rewards/rewards.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const wipe = async () => {
  await db.cardbitMailIn.deleteMany({ where: { shop: MAIL_IN_SHOP } });
  await db.siteMarketing.deleteMany();
  await db.siteLedger.deleteMany();
  await db.siteWallet.deleteMany();
  for (const t of [db.cardbitGiveawayEvent, db.cardbitGiveawayRound, db.cardbitGiveawayPerson, db.cardbitGiveawayAudit, db.cardbitGiveawayConfig] as unknown as { deleteMany: (a: unknown) => Promise<unknown> }[])
    await t.deleteMany({ where: { shop } });
  await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@mailin.test" } } });
};
let n = 0;
const card = (promo: string, account: string, extra: Record<string, unknown> = {}) => ({
  ref: "MI-20261207-" + String(++n).padStart(3, "0"),
  receivedOn: "2026-12-07",
  promo,
  account,
  region: "TX",
  adult: true,
  ...extra,
});
const at = new Date("2026-12-07T18:00:00Z"); // Monday, noon Central

describe.skipIf(!url)("cardbit.com mail-in postcards", () => {
  let a: Awaited<ReturnType<typeof db.siteCustomer.create>>, b: typeof a;
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await wipe();
    vi.unstubAllEnvs();
    a = await db.siteCustomer.create({ data: { email: "a@mailin.test", name: "Ann A" } });
    b = await db.siteCustomer.create({ data: { email: "b@mailin.test", name: "Bo B" } });
  });
  afterAll(async () => {
    await wipe();
    await db.$disconnect();
  });

  it("rejects cards with no account, an excluded state, no age statement or a late postmark, and logs them", async () => {
    await setSiteGiveaway(db, "test", { enabled: true, rulesUrl: "https://cardbit.com/official-rules", freeInstructions: "Mail a postcard." });
    expect((await logMailIn(db, "staff", card("giveaway", "nobody@mailin.test"), at)).reason).toBe("No matching Cardbit account");
    expect((await logMailIn(db, "staff", card("giveaway", "a@mailin.test", { region: "PR" }), at)).reason).toMatch(/excluded state/);
    expect((await logMailIn(db, "staff", card("giveaway", "a@mailin.test", { adult: false }), at)).reason).toMatch(/Under 18/);
    expect((await logMailIn(db, "staff", card("giveaway", "A@MailIn.test", { postmarkedOn: "2026-12-01", reject: "Illegible" }), at)).reason).toBe("Illegible");
    const late = await logMailIn(db, "staff", { ...card("giveaway", "a@mailin.test"), receivedOn: "2027-06-28" }, new Date("2027-06-28T18:00:00Z"));
    expect(late.reason).toBe("Received after the promotion ended");
    expect((await mailInLog(db)).length).toBe(5);
    expect(await db.cardbitGiveawayEvent.count({ where: { shop, kind: "mail-in" } })).toBe(0);
  });

  it("adds 250 giveaway entries once per Entry Period with no email or Whatnot, and a mail-in entrant can win", async () => {
    await expect(logMailIn(db, "staff", card("giveaway", "a@mailin.test"), at)).rejects.toThrow(/paused/);
    await setSiteGiveaway(db, "test", { enabled: true, rulesUrl: "https://cardbit.com/official-rules", freeInstructions: "Mail a postcard." });
    const first = await logMailIn(db, "staff", card("giveaway", "a@mailin.test"), at);
    expect(first).toMatchObject({ status: "accepted", value: 250, customerId: a.id });
    // Same log number again is a safe retry.
    expect((await logMailIn(db, "staff", { ...card("giveaway", "a@mailin.test"), ref: first.ref }, at)).id).toBe(first.id);
    expect((await logMailIn(db, "staff", card("giveaway", "a@mailin.test"), at)).reason).toBe("Over the limit for this period");
    // b enters online but never subscribes to email news, so only a's mail-in entries count.
    await enterOrBonus(db, b.id, { intent: "whatnot", adult: true, region: "TX", username: "wn_" + b.id.slice(-12) }, shop);
    await enterOrBonus(db, b.id, { intent: "enter" }, shop);
    const round = await activeRound(db as never, at, shop);
    await db.cardbitGiveawayRound.update({ where: { shop_day: { shop, day: round.day } }, data: { closesAt: new Date(Date.now() - 1000) } });
    expect(await settleDueSiteRounds(db)).toBe(1);
    const closed = await db.cardbitGiveawayRound.findUniqueOrThrow({ where: { shop_day: { shop, day: round.day } } });
    expect(closed).toMatchObject({ winnerId: a.id, participantCount: 1, totalEntries: 250 });
    expect(await balanceOf(db, a.id)).toBe(10000);
  });

  it("lets Florida enter online and be drawn (Florida reopened Dec 3 2026)", async () => {
    await setSiteGiveaway(db, "test", { enabled: true, rulesUrl: "https://cardbit.com/official-rules", freeInstructions: "Mail a postcard." });
    await enterOrBonus(db, a.id, { intent: "whatnot", adult: true, region: "FL", username: "wn_" + a.id.slice(-12) }, shop);
    await enterOrBonus(db, a.id, { intent: "enter" }, shop);
    await joinEmail(db, a, true);
    const round = await activeRound(db as never, new Date(), shop);
    await db.cardbitGiveawayRound.update({ where: { shop_day: { shop, day: round.day } }, data: { closesAt: new Date(Date.now() - 1000) } });
    await settleDueSiteRounds(db);
    expect((await db.cardbitGiveawayRound.findUniqueOrThrow({ where: { shop_day: { shop, day: round.day } } })).winnerId).toBe(a.id);
  });

  it("adds 1,000 leaderboard points per postcard, up to 7 a week", async () => {
    vi.stubEnv("CARDBIT_SITE", "on");
    vi.stubEnv("CARDBIT_LEADERBOARD", "off");
    await expect(logMailIn(db, "staff", card("leaderboard", "a@mailin.test"), at)).rejects.toThrow(/not open/);
    vi.stubEnv("CARDBIT_LEADERBOARD", "on");
    for (let i = 1; i <= 8; i++) {
      const row = await logMailIn(db, "staff", card("leaderboard", "a@mailin.test"), new Date(at.getTime() + i * 60000));
      expect(row.status).toBe(i <= 7 ? "accepted" : "rejected");
    }
    const week = await siteWeeklyStandings(db, a.id, new Date("2026-12-09T12:00:00Z"));
    expect(week.you).toEqual({ rank: 1, score: 7000 });
    expect((await siteWeeklyStandings(db, a.id, new Date("2026-12-15T12:00:00Z"))).you).toBeNull();
  });
  it("counts only pack spending from launch (Fri Dec 4 2026, 5 PM CT) in the short first Week", async () => {
    const pack = (customerId: string, delta: number, createdAt: string, ref: string) =>
      db.siteLedger.create({ data: { customerId, delta, balanceAfter: 0, kind: "PACK", ref, idempotencyKey: ref, createdAt: new Date(createdAt) } });
    await pack(a.id, -5000, "2026-12-02T20:00:00Z", "pre-launch-test"); // staff test before launch
    await pack(a.id, -1200, "2026-12-04T23:30:00Z", "launch-a");
    await pack(b.id, -3500, "2026-12-05T15:00:00Z", "launch-b");
    const week = await siteWeeklyStandings(db, a.id, new Date("2026-12-06T12:00:00Z"));
    expect(week.you).toEqual({ rank: 2, score: 1200 });
  });
});
