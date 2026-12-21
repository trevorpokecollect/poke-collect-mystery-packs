import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crossStore, personCode } from "./cross-store.server";
import { outboundTarget, recordPulse } from "./track.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });

describe("outboundTarget", () => {
  it("knows the two stores and names the link", () => {
    expect(outboundTarget("https://poke-collect.com/apps/buylist?utm_source=cardbit&utm_campaign=account-menu", "/")).toEqual({ dest: "buylist", place: "account-menu" });
    expect(outboundTarget("https://poke-collect.com/collections/x", "/partners")).toEqual({ dest: "store", place: "/partners" });
    expect(outboundTarget("https://www.whatnot.com/user/pokecollectcards", "/whatnot-bonus")).toEqual({ dest: "whatnot-shop", place: "/whatnot-bonus" });
    expect(outboundTarget("https://whatnot.com/invite/pokecollectcards", "/giveaway")).toEqual({ dest: "whatnot-invite", place: "/giveaway" });
  });
  it("ignores everything else", () => {
    for (const u of ["https://evilpoke-collect.com/", "https://poke-collect.com.evil.test/", "http://poke-collect.com/", "javascript:alert(1)", "", null, 5]) expect(outboundTarget(u, "/")).toBeNull();
  });
});

describe.skipIf(!url)("Poke-Collect report feed", () => {
  // Far future, so rows other test files leave behind never fall in the range.
  const now = new Date("2038-03-10T18:00:00Z");
  const at = (iso: string) => new Date(iso);
  const env = { SITE_STAFF_EMAILS: "staff@cross.test" } as unknown as NodeJS.ProcessEnv;
  const key = "ab".repeat(32);
  const range = { from: "2038-03-10", to: "2038-03-10" };
  const wipe = async () => {
    const ids = (await db.siteCustomer.findMany({ where: { email: { endsWith: "@cross.test" } }, select: { id: true } })).map((c) => c.id);
    await db.siteVisit.deleteMany({ where: { visitorId: { startsWith: "crossvisitor" } } });
    await db.siteOutboundClick.deleteMany({ where: { createdAt: { gte: at("2038-01-01T00:00:00Z") } } });
    await db.cardbitGiveawayEvent.deleteMany({ where: { shop: "cross-test" } });
    await db.cardbitGiveawayPerson.deleteMany({ where: { shop: "cross-test" } });
    await db.siteTopup.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteCustomer.deleteMany({ where: { id: { in: ids } } });
  };
  beforeAll(async () => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
    await wipe();
  });
  afterAll(async () => {
    await wipe();
    await db.$disconnect();
  });

  it("counts taps through the beacon without adding a page view", async () => {
    const tap = (visitor: string, u: string, when: Date) =>
      recordPulse(
        new Request("https://cardbit.com/api/pulse", { method: "POST", headers: { "user-agent": "Mozilla/5.0 (iPhone) AppleWebKit Safari/604", cookie: `cb_vid=${visitor}` } }),
        { k: "out", p: "/", u },
        { db, geo: null, now: () => when, env },
      );
    const buylist = "https://poke-collect.com/apps/buylist?utm_campaign=account-menu";
    expect((await tap("crossvisitor0000001", buylist, now)).recorded).toBe(true);
    await tap("crossvisitor0000001", buylist, now);
    await tap("crossvisitor0000002", "https://whatnot.com/invite/pokecollectcards", now);
    await tap("crossvisitor0000002", buylist, at("2038-03-09T15:00:00Z")); // yesterday, before this time of day
    expect((await tap("crossvisitor0000003", "https://example.com/", now)).recorded).toBe(false);
    expect(await db.siteVisit.count({ where: { visitorId: { startsWith: "crossvisitor" } } })).toBe(0);

    const r = await crossStore(db, { ...range, key }, { now: at("2038-03-10T19:00:00Z"), env });
    expect(r.current.outTotals.find((x) => x.dest === "buylist")).toEqual({ dest: "buylist", taps: 2, people: 1 });
    expect(r.current.out).toContainEqual({ dest: "whatnot-invite", place: "/", taps: 1, people: 1 });
    expect(r.previous?.outTotals).toEqual([{ dest: "buylist", taps: 1, people: 1 }]);
  });

  it("counts visits from Poke-Collect that paid, and returns people only as codes", async () => {
    const c = await db.siteCustomer.create({ data: { email: "buyer@cross.test", createdAt: at("2038-03-01T12:00:00Z") } });
    const staff = await db.siteCustomer.create({ data: { email: "staff@cross.test", createdAt: at("2038-03-01T12:00:00Z") } });
    const visit = (n: number, extra: object) =>
      db.siteVisit.create({ data: { visitorId: `crossvisitor-v${n}`, landingPath: "/", exitPath: "/", device: "mobile", source: "campaign", startedAt: now, lastSeenAt: now, ...extra } });
    await visit(1, { customerId: c.id, utmSource: "poke-collect", utmCampaign: "welcome_pack" });
    await visit(2, { utmSource: "pokecollect", utmCampaign: "sms" });
    await visit(3, { referrerHost: "poke-collect.com", source: "referral" });
    await visit(4, { utmSource: "facebook" });
    await visit(5, { customerId: staff.id, utmSource: "poke-collect", staff: true });
    const topup = (cents: number, createdAt: Date) => db.siteTopup.create({ data: { customerId: c.id, cents, baseBits: cents, bonusBits: 0, status: "CREDITED", billingState: "TX", billingZip: "75001", createdAt } });
    await topup(2000, at("2038-03-10T18:05:00Z"));
    await topup(1000, at("2038-03-09T10:00:00Z"));
    await db.cardbitGiveawayPerson.create({ data: { shop: "cross-test", customerId: c.id, region: "TX", ageConfirmedAt: now, whatnotAt: now, whatnotUsername: "Poke_Fan", whatnotUsernameKey: "poke_fan" } });
    await db.cardbitGiveawayEvent.create({ data: { shop: "cross-test", day: "2038-03-10", customerId: c.id, key: "whatnot:x", kind: "whatnot", entries: 100, postedAt: now } });

    const r = await crossStore(db, { ...range, key }, { now: at("2038-03-10T19:00:00Z"), env });
    expect(r.current.visitTotals).toEqual({ sessions: 3, people: 3, converted: 1 });
    expect(r.current.visits).toContainEqual({ key: "untagged link", sessions: 1, people: 1, converted: 0 });
    expect(r.current.unlocks).toEqual({ n: 1, people: 1 });
    expect(r.members).toContainEqual([personCode(key, " Buyer@Cross.test"), Date.parse("2038-03-01T12:00:00Z") / 1000, 2000, 1000, 3000]);
    expect(r.members.some((m) => m[0] === personCode(key, "staff@cross.test"))).toBe(false);
    expect(r.whatnot).toContain(personCode(key, "poke_fan"));
    expect(JSON.stringify(r)).not.toMatch(/@cross\.test|poke_fan/i);
  });

  it("refuses to run without a key", async () => {
    await expect(crossStore(db, { ...range }, { now, env })).rejects.toThrow("matching key");
  });
});
