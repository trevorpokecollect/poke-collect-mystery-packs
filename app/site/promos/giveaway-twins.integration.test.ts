import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SITE_GIVEAWAY_SHOP as shop } from "../../giveaway/site-rates.server";
import { giveawayTwin, nameKey, noteTwin } from "./giveaway-twins.server";

describe("nameKey", () => {
  it("ignores order, case, accents and punctuation; needs two words", () => {
    expect(nameKey("Tony Jones")).toBe("jones tony");
    expect(nameKey("JONES, Tony")).toBe("jones tony");
    expect(nameKey("José  Núñez")).toBe("jose nunez");
    expect(nameKey("Kait")).toBeNull();
    expect(nameKey("")).toBeNull();
    expect(nameKey(null)).toBeNull();
  });
});

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const env = { NODE_ENV: "test" } as NodeJS.ProcessEnv;
const day = (h: number) => new Date(Date.UTC(2026, 11, 14, h));

describe.skipIf(!url)("giveaway duplicate accounts", () => {
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  const wipe = async () => {
    const ids = (await db.siteCustomer.findMany({ where: { email: { endsWith: "@twins.test" } }, select: { id: true } })).map((c) => c.id);
    await db.siteTopup.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteSession.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteVisit.deleteMany({ where: { customerId: { in: ids } } });
    await db.cardbitGiveawayPerson.deleteMany({ where: { shop } });
    await db.cardbitGiveawayEvent.deleteMany({ where: { shop } });
    await db.cardbitGiveawayAudit.deleteMany({ where: { shop } });
    await db.siteCustomer.deleteMany({ where: { id: { in: ids } } });
  };
  beforeEach(wipe);
  afterAll(async () => { await wipe(); await db.$disconnect(); });

  const enteredOn = (customerId: string, when: Date) => {
    const d = when.toISOString().slice(0, 10);
    return db.cardbitGiveawayEvent.create({ data: { shop, day: d, customerId, key: `daily:${d}:${customerId}`, kind: "daily", entries: 1 } });
  };
  const account = async (email: string, name: string, at: Date, ip: string | null, visitor: string, entered = true) => {
    const c = await db.siteCustomer.create({ data: { email: email + "@twins.test", name, createdAt: at } });
    if (ip) await db.siteSession.create({ data: { id: "s-" + email, customerId: c.id, ip, userAgent: "ua", createdAt: at, expiresAt: new Date(at.getTime() + 864e5) } });
    await db.siteVisit.create({ data: { visitorId: visitor, customerId: c.id, landingPath: "/", exitPath: "/", source: "direct", device: "mobile", startedAt: at } });
    if (entered) await db.cardbitGiveawayPerson.create({ data: { shop, customerId: c.id, region: "MI", ageConfirmedAt: at, whatnotAt: at } });
    if (entered) await enteredOn(c.id, new Date());
    return c;
  };

  it("blocks the newer account on the same connection with the same name (any word order)", async () => {
    const old = await account("old", "Jones Tony", day(15), "10.0.0.1", "v-mac");
    const dup = await account("dup", "Tony Jones", day(18), "10.0.0.1", "v-phone", false);
    expect(await giveawayTwin(db, dup.id, env)).toEqual({ otherId: old.id, via: "connection+name" });
    expect(await giveawayTwin(db, old.id, env)).toBeNull(); // the older account keeps entering
  });

  it("does not block a household member with a different name on the same connection", async () => {
    await account("mom", "Sara Jones", day(15), "10.0.0.2", "v-a");
    const kid = await account("kid", "Tony Jones", day(18), "10.0.0.2", "v-b");
    expect(await giveawayTwin(db, kid.id, env)).toBeNull();
  });

  it("blocks the same browser when the names match or the new account has no full name", async () => {
    const old = await account("b1", "Alex Smith", day(15), "10.0.0.3", "v-same");
    const dup = await account("b2", "Smith Alex", day(18), "10.9.9.9", "v-same");
    expect(await giveawayTwin(db, dup.id, env)).toEqual({ otherId: old.id, via: "browser" });
    const anon = await account("b3", "", day(19), "10.9.9.8", "v-same");
    expect(await giveawayTwin(db, anon.id, env)).toEqual({ otherId: old.id, via: "browser" });
  });

  it("does not block a family member with a different full name on a shared browser", async () => {
    await account("f1", "Charlie Gonzalez", day(15), "10.0.0.7", "v-family");
    const kid = await account("f2", "Carlos Gonzalez", day(18), "10.0.0.8", "v-family");
    expect(await giveawayTwin(db, kid.id, env)).toBeNull();
  });

  it("ignores linked accounts that never entered, and honors the off switch and staff allow list", async () => {
    await account("n1", "Chris Ray", day(15), "10.0.0.4", "v-x", false);
    const b = await account("n2", "Chris Ray", day(18), "10.0.0.4", "v-y");
    expect(await giveawayTwin(db, b.id, env)).toBeNull();
    const o = await account("o1", "Pat Kim", day(15), "10.0.0.5", "v-z");
    const d = await account("o2", "Pat Kim", day(18), "10.0.0.5", "v-w");
    expect(await giveawayTwin(db, d.id, { ...env, SITE_GIVEAWAY_TWIN_CHECK: "off" })).toBeNull();
    expect(await giveawayTwin(db, d.id, { ...env, SITE_GIVEAWAY_TWIN_ALLOW: d.id })).toBeNull();
    expect(await giveawayTwin(db, d.id, env)).toEqual({ otherId: o.id, via: "connection+name" });
  });

  it("does not count an older account that stopped entering more than 7 days ago (the account in use keeps entering)", async () => {
    const old = await account("q1", "Rob Lane", day(1), "10.0.0.6", "v-shared", false);
    await db.cardbitGiveawayPerson.create({ data: { shop, customerId: old.id, region: "MI", ageConfirmedAt: day(1), whatnotAt: day(1) } });
    await enteredOn(old.id, new Date(Date.now() - 10 * 864e5));
    const main = await account("q2", "Rob Lane", day(2), "10.0.0.6", "v-shared");
    expect(await giveawayTwin(db, main.id, env)).toBeNull();
    await enteredOn(old.id, new Date(Date.now() - 2 * 864e5)); // both in use again -> the newer one is refused
    expect(await giveawayTwin(db, main.id, env)).toEqual({ otherId: old.id, via: "browser" });
  });

  it("never blocks an account that has paid", async () => {
    const old = await account("p1", "Dana Fox", day(15), "10.0.0.9", "v-paid");
    const payer = await account("p2", "Dana Fox", day(18), "10.0.0.9", "v-paid");
    expect(await giveawayTwin(db, payer.id, env)).toEqual({ otherId: old.id, via: "browser" });
    await db.siteTopup.create({ data: { customerId: payer.id, baseBits: 1000, bonusBits: 0, cents: 1000, billingState: "MI", billingZip: "48201", status: "CREDITED" } });
    expect(await giveawayTwin(db, payer.id, env)).toBeNull();
  });

  it("writes one audit note per account per day", async () => {
    const twin = { otherId: "other", via: "browser" as const };
    await noteTwin(db, "me", twin, day(20));
    await noteTwin(db, "me", twin, day(21));
    expect(await db.cardbitGiveawayAudit.count({ where: { shop, action: "duplicate-blocked" } })).toBe(1);
  });
});
