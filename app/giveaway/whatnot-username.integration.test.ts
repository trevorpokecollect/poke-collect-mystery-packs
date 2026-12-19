// Giveaway Whatnot username unlock (Trevor, Dec 18 2026): a tap on the invite no longer counts on cardbit.com; the
// collector types the Whatnot username they signed up with. One Cardbit account per username; earlier unlocks stay.
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { enterOrBonus, whatnotNameFor } from "./entries.server";
import { customerView } from "./service.server";
import { SITE_GIVEAWAY_SHOP as shop, setSiteGiveaway } from "../site/promos/promos.server";

describe("whatnotNameFor", () => {
  it("cleans @names and profile links, rejects junk and our own names", () => {
    expect(whatnotNameFor(" @Poke_Fan.22 ")).toEqual({ name: "Poke_Fan.22", key: "poke_fan.22" });
    expect(whatnotNameFor("https://www.whatnot.com/user/Poke_Fan.22?ref=x")).toEqual({ name: "Poke_Fan.22", key: "poke_fan.22" });
    for (const bad of ["", "ab", "has space!", "pokecollectcards", "@PokeCollectCards", "_edge", "x".repeat(41), null, 42])
      expect(whatnotNameFor(bad)).toBeNull();
  });
});

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const wipe = async () => {
  for (const t of [db.cardbitGiveawayEvent, db.cardbitGiveawayRound, db.cardbitGiveawayPerson, db.cardbitGiveawayConfig] as unknown as { deleteMany: (a: unknown) => Promise<unknown> }[])
    await t.deleteMany({ where: { shop } });
  await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@wnname.test" } } });
};

describe.skipIf(!url)("giveaway Whatnot username", () => {
  let a: { id: string }, b: { id: string };
  const tap = (id: string, extra: Record<string, unknown> = {}) =>
    enterOrBonus(db, id, { intent: "whatnot", adult: true, region: "TX", ...extra }, shop);
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await wipe();
    a = await db.siteCustomer.create({ data: { email: "a@wnname.test", name: "Ann" } });
    b = await db.siteCustomer.create({ data: { email: "b@wnname.test", name: "Bo" } });
    await setSiteGiveaway(db, "test", { enabled: true, rulesUrl: "https://cardbit.com/official-rules", freeInstructions: "Mail a postcard." });
  });
  afterAll(async () => {
    await wipe();
    await db.$disconnect();
  });

  it("needs a valid username, saves it, and blocks the same name on a second account", async () => {
    await expect(tap(a.id)).rejects.toThrow(/Whatnot username/);
    await expect(tap(a.id, { username: "pokecollectcards" })).rejects.toThrow(/Whatnot username/);
    expect(await db.cardbitGiveawayPerson.count({ where: { shop } })).toBe(0);
    await tap(a.id, { username: "@Rip_King" });
    expect(await customerView(db, a.id, true, shop)).toMatchObject({ whatnotDone: true, total: 100 });
    const person = await db.cardbitGiveawayPerson.findUniqueOrThrow({ where: { shop_customerId: { shop, customerId: a.id } } });
    expect(person).toMatchObject({ whatnotUsername: "Rip_King", whatnotUsernameKey: "rip_king" });
    await expect(tap(b.id, { username: "RIP_KING" })).rejects.toThrow(/another Cardbit account/);
    await tap(a.id, { username: "rip_king" }); // same account again: no error, no second bonus
    expect((await customerView(db, a.id, true, shop)).total).toBe(100);
    await Promise.allSettled([tap(b.id, { username: "same_name" }), tap(a.id, { username: "other" })]);
    expect(await db.cardbitGiveawayPerson.count({ where: { shop, whatnotUsernameKey: "same_name" } })).toBe(1);
  });

  it("keeps people who unlocked before Dec 19 without a username, and saves one if they add it", async () => {
    await db.cardbitGiveawayPerson.create({ data: { shop, customerId: a.id, region: "TX", ageConfirmedAt: new Date(), whatnotAt: new Date() } });
    await tap(a.id);
    expect(await customerView(db, a.id, true, shop)).toMatchObject({ whatnotDone: true });
    await tap(a.id, { username: "late_add" });
    expect((await db.cardbitGiveawayPerson.findUniqueOrThrow({ where: { shop_customerId: { shop, customerId: a.id } } })).whatnotUsernameKey).toBe("late_add");
  });

  it("SITE_GIVEAWAY_WHATNOT_USERNAME=off goes back to tap-only", async () => {
    process.env.SITE_GIVEAWAY_WHATNOT_USERNAME = "off";
    try {
      await tap(a.id);
      expect(await customerView(db, a.id, true, shop)).toMatchObject({ whatnotDone: true });
    } finally {
      delete process.env.SITE_GIVEAWAY_WHATNOT_USERNAME;
    }
  });
});
