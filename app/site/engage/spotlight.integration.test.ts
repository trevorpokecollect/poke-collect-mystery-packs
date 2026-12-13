import { execFileSync } from "node:child_process";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { spotlightTick, spotlightView, endSpotlightNow, type SpotlightEvent } from "./spotlight.server";
import { poolStates } from "../core/restock.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
let n = 0;
async function copy(status: string, retail: number, extra: Partial<Prisma.SiteCopyUncheckedCreateInput> = {}) {
  const k = `sp-${++n}`;
  return db.siteCopy.create({ data: {
    receiptKey: "sp:" + k, printingKey: k, title: `Card ${k}`, game: "pokemon", setName: "Test Set", number: `${n}/200`, name: `Card ${k}`,
    finish: "Holofoil", language: "English", condition: "Near Mint", lookKey: k, faceKey: k, status, retailBits: retail, image: "https://example.test/c.jpg", ...extra,
  } });
}
const START = new Date("2026-12-14T00:00:30Z");

describe.skipIf(!url)("Spotlight Mythic (Dec 13 2026)", () => {
  let ev: SpotlightEvent; let env: NodeJS.ProcessEnv;
  beforeAll(() => { execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" }); });
  afterAll(async () => { await db.$disconnect(); });
  beforeEach(async () => {
    const ids = (await db.siteCopy.findMany({ where: { receiptKey: { startsWith: "sp:" } }, select: { id: true } })).map((c) => c.id);
    await db.siteCopyEvent.deleteMany({ where: { copyId: { in: ids } } });
    await db.siteCopy.deleteMany({ where: { id: { in: ids } } });
    await db.siteRestock.deleteMany({ where: { packId: "grail" } });
    await db.appValue.deleteMany({ where: { key: { startsWith: "cardbit-site:spotlight:" } } });
    await db.sitePack.update({ where: { id: "grail" }, data: { active: true, limitedUntil: null, targetEvPct: 98, evBandPct: 3 } });
    for (let i = 0; i < 20; i++) await copy("POOLED", 5_000, { packId: "grail" });
    const mythic = await copy("POOLED", 100_000, { packId: "grail" });
    const h1 = await copy("POOLED", 28_000, { packId: "grail" });
    const star = await copy("FOR_SALE", 220_000);
    ev = { id: "t-" + n, packId: "grail", copyId: star.id, swapOut: [mythic.id], hold: [h1.id], startsAt: "2026-12-14T00:00:00.000Z", endsAt: "2026-12-14T12:00:00.000Z", label: "12-Hour Mythic" };
    env = { ...process.env, SITE_SPOTLIGHT: JSON.stringify(ev) };
  });

  it("swaps the card in for 12 hours, holds the Mythic + holds out, pauses Target EV, then puts everything back", async () => {
    expect(await spotlightTick(db, new Date("2026-12-13T23:59:00Z"), env)).toBeNull(); // not yet
    const s = await spotlightTick(db, START, env);
    expect(s).toMatchObject({ status: "LIVE", copyId: ev.copyId, prevTargetEvPct: 98 });
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: ev.copyId } })).status).toBe("POOLED");
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: ev.swapOut[0] } })).status).toBe("DRAFT");
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: ev.hold[0] } })).status).toBe("DRAFT");
    expect((await db.sitePack.findUniqueOrThrow({ where: { id: "grail" } })).targetEvPct).toBeNull();
    expect((await poolStates(db)).get("grail")!.cards).toBe(20); // planners don't see the spotlight card
    expect(await spotlightTick(db, START, env)).toMatchObject({ status: "LIVE" }); // idempotent
    expect(await spotlightView(db, START, env)).toMatchObject({ state: "live", packSlug: "grail", label: "12-Hour Mythic", endsAt: ev.endsAt });
    const end = await spotlightTick(db, new Date("2026-12-14T12:00:10Z"), env);
    expect(end).toMatchObject({ status: "ENDED" });
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: ev.copyId } })).status).toBe("FOR_SALE");
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: ev.swapOut[0] } })).status).toBe("POOLED");
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: ev.hold[0] } })).status).toBe("POOLED");
    expect((await db.sitePack.findUniqueOrThrow({ where: { id: "grail" } })).targetEvPct).toBe(98);
    expect(await spotlightView(db, new Date("2026-12-14T12:01:00Z"), env)).toBeNull();
  });

  it("puts the held cards back as soon as the card leaves the pool early", async () => {
    await spotlightTick(db, START, env);
    await db.siteCopy.update({ where: { id: ev.copyId }, data: { status: "VAULTED", packId: null, restockId: null } });
    const s = await spotlightTick(db, new Date("2026-12-14T03:00:00Z"), env);
    expect(s?.status).toBe("CANCELED"); // no opening attached in this test
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: ev.swapOut[0] } })).status).toBe("POOLED");
    expect((await db.sitePack.findUniqueOrThrow({ where: { id: "grail" } })).targetEvPct).toBe(98);
  });

  it("staff can end it early", async () => {
    await spotlightTick(db, START, env);
    expect(await endSpotlightNow(db, new Date("2026-12-14T01:00:00Z"), env)).toMatchObject({ status: "ENDED" });
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: ev.copyId } })).status).toBe("FOR_SALE");
  });
});
