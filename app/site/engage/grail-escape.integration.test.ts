import { execFileSync } from "node:child_process";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { envOverride, escapeCap, centralAt, centralDay, checkEscape, endEscapeNow, escapeCandidates, grailEscapeView, setEscapeOverride, startEscape, escapeTick, ESCAPE_LOCK } from "./grail-escape.server";
import { emptyPool, poolStates, reshufflePack } from "../core/restock.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const ON = { ...process.env, SITE_GRAIL_ESCAPE: "on" } as NodeJS.ProcessEnv;
const NIGHT = new Date("2026-12-12T03:00:00Z"); // Dec 11, 9:00 PM CT
let n = 0;

async function copy(status: string, retail: number, extra: Partial<Prisma.SiteCopyUncheckedCreateInput> = {}) {
  const k = `ge-${++n}`;
  return db.siteCopy.create({ data: {
    receiptKey: "ge:" + k, printingKey: k, title: `Card ${k}`, game: "pokemon", setName: "Test Set", number: `${n}/200`, name: `Card ${k}`,
    finish: "Holofoil", language: "English", condition: "Near Mint", lookKey: k, faceKey: k, status, retailBits: retail, image: "https://example.test/c.jpg", ...extra,
  } });
}

describe.skipIf(!url)("Grail Escape (Dec 11 2026)", () => {
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  afterAll(async () => { await db.$disconnect(); });

  beforeEach(async () => {
    await db.siteOpening.deleteMany({ where: { priceBits: 4242 } });
    const ids = (await db.siteCopy.findMany({ where: { receiptKey: { startsWith: "ge:" } }, select: { id: true } })).map((c) => c.id);
    await db.siteCopyEvent.deleteMany({ where: { copyId: { in: ids } } });
    await db.siteCopy.deleteMany({ where: { id: { in: ids } } });
    await db.siteRestock.deleteMany({ where: { packId: "pixel" } });
    await db.siteRestock.deleteMany({ where: { packId: "bit" } });
    await db.appValue.deleteMany({ where: { key: { startsWith: "cardbit-site:grail-escape:" } } });
    await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@grail-escape.test" } } });
    const pins = (await db.siteChatAnnouncement.findMany({ where: { createdBy: "system:grail-escape" }, select: { id: true } })).map((a) => a.id);
    await db.siteChatMessage.deleteMany({ where: { customerId: { in: pins.map((id) => "staff:announce:" + id) } } });
    await db.siteChatAnnouncement.deleteMany({ where: { id: { in: pins } } });
    await db.sitePack.update({ where: { id: "bit" }, data: { active: true, limitedUntil: null, cardsPerPack: 1, languages: Prisma.DbNull, eras: Prisma.DbNull, conditions: Prisma.DbNull, targetEvPct: 98, evBandPct: 3, autoDrafts: false } });
    for (let i = 0; i < 100; i++) await copy("POOLED", 245, { packId: "bit" });
  });

  it("works out 9 PM Central on both sides of daylight saving", () => {
    expect(centralAt("2026-12-11", 21).toISOString()).toBe("2026-12-12T03:00:00.000Z");
    expect(centralAt("2026-07-04", 21).toISOString()).toBe("2026-07-05T02:00:00.000Z");
    expect(centralDay(NIGHT)).toBe("2026-12-11");
  });

  it("adds the biggest Card Shop single that lifts the pack's EV by at most 5 points, for an hour, out of reach of restock planning, then lets it escape", async () => {
    // Pool: 100 x 245 at 250 a pack = 98% EV. 103% x 101 packs x 250 - 24,500 = 1,507 Cardbits at most.
    expect(await escapeCap(db, await db.sitePack.findUniqueOrThrow({ where: { id: "bit" } }))).toBe(1_507);
    const pick = await copy("FOR_SALE", 1_450);
    await copy("FOR_SALE", 1_200); // fits, but smaller
    await copy("FOR_SALE", 2_000); // would lift EV more than 5 points
    await copy("FOR_SALE", 900); // under 4 pack prices
    expect((await escapeCandidates(db, await db.sitePack.findUniqueOrThrow({ where: { id: "bit" } }), { min: 1_000, max: 1_507 })).map((x) => x.value).sort()).toEqual([1_200, 1_450]);

    const s = await startEscape(db, { now: NIGHT, packId: "bit" });
    expect(s).toMatchObject({ id: "2026-12-11", status: "LIVE", packId: "bit", copyId: pick.id, endsAt: "2026-12-12T04:00:00.000Z" });
    const c = await db.siteCopy.findUniqueOrThrow({ where: { id: pick.id } });
    expect(c).toMatchObject({ status: "POOLED", packId: "bit", restockId: ESCAPE_LOCK + "2026-12-11" });
    const v = await db.siteRestock.findFirstOrThrow({ where: { packId: "bit", note: "Grail Escape" } });
    expect(v.addIds).toEqual([pick.id]);
    expect(v.poolSize).toBe(101);
    await expect(startEscape(db, { now: NIGHT, packId: "bit" })).rejects.toThrow("already ran");

    // Planners see the pool without it; Reshuffle / Pool Reset can't take it out.
    expect((await poolStates(db)).get("bit")!.cards).toBe(100);
    await reshufflePack(db, "staff:test", "bit", true).catch(() => null);
    await emptyPool(db, "staff:test", "bit");
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: pick.id } })).status).toBe("POOLED");

    // Public view: exact odds = 1 in the pool size (here only it is left after the reset).
    const view = await grailEscapeView(db, new Date(NIGHT.getTime() + 60_000), ON);
    expect(view).toMatchObject({ state: "live", pack: { id: "bit", slug: "bit", art: "/site/fast/pack-bit.webp" }, card: { valueBits: 1_450 }, odds: { oneIn: 1 } });
    expect(await grailEscapeView(db, NIGHT, process.env)).toBeNull(); // off unless SITE_GRAIL_ESCAPE=on

    // The hour runs out: back to the Card Shop as a published version.
    // Two runners at the exact end (the end timer and the 30 s clock): one removal, one version, and it stays ESCAPED.
    const [end, end2] = await Promise.all([checkEscape(db, new Date("2026-12-12T04:00:30Z")), checkEscape(db, new Date("2026-12-12T04:00:30Z"))]);
    expect(end).toMatchObject({ status: "ESCAPED" });
    expect(end2).toMatchObject({ status: "ESCAPED" });
    expect(await db.siteRestock.count({ where: { packId: "bit", note: "Grail Escape Ended" } })).toBe(1);
    expect(await db.siteCopy.findUniqueOrThrow({ where: { id: pick.id } })).toMatchObject({ status: "FOR_SALE", packId: null, restockId: null });
    expect((await db.siteRestock.findFirstOrThrow({ where: { packId: "bit", note: "Grail Escape Ended" } })).removeIds).toEqual([pick.id]);
    expect(await grailEscapeView(db, new Date("2026-12-12T04:01:00Z"), ON)).toMatchObject({ state: "escaped", foundBy: null });
  });

  it("marks it found when a paid opening pulls it, and staff can pick the card or end early", async () => {
    const a = await copy("FOR_SALE", 9_000);
    const b = await copy("FOR_SALE", 12_000);
    await setEscapeOverride(db, "staff:test", { packId: "bit", copyId: b.id }, NIGHT);
    const s = await escapeTick(db, NIGHT, ON, (async () => new Response("{}")) as unknown as typeof fetch);
    expect(s).toMatchObject({ status: "LIVE", copyId: b.id });
    const pin = await db.siteChatAnnouncement.findFirstOrThrow({ where: { createdBy: "system:grail-escape" } });
    expect(pin).toMatchObject({ rooms: ["main"], link: "/packs/bit" });
    expect(pin.body).toContain("Grail Escape!");
    const fan = await db.siteCustomer.create({ data: { email: "fan@grail-escape.test" } });
    const o = await db.siteOpening.create({ data: { customerId: fan.id, packId: "bit", priceBits: 4242 } });
    await db.siteCopy.update({ where: { id: b.id }, data: { status: "VAULTED", ownerId: fan.id, packId: null, restockId: null, openingId: o.id } });
    expect(await checkEscape(db, new Date(NIGHT.getTime() + 5 * 60_000))).toMatchObject({ status: "FOUND", foundBy: fan.id, openingId: o.id });
    expect((await grailEscapeView(db, new Date(NIGHT.getTime() + 6 * 60_000), ON))?.state).toBe("found");
    await expect(endEscapeNow(db, new Date(NIGHT.getTime() + 7 * 60_000))).rejects.toThrow("No Grail Escape is running");
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("FOR_SALE");
  });
  it("runs in a shared-pool pack (Pixel) with a card pulled out of another pool into Drafts (Dec 15 2026)", async () => {
    const prev = process.env.SITE_BLEND_PACKS;
    process.env.SITE_BLEND_PACKS = "pixel=bit";
    try {
      await db.sitePack.update({ where: { id: "pixel" }, data: { active: true, limitedUntil: null, cardsPerPack: 1, languages: Prisma.DbNull, eras: Prisma.DbNull, conditions: Prisma.DbNull } });
      for (let i = 0; i < 2; i++) await copy("POOLED", 2_600, { packId: "pixel" });
      const ray = await copy("DRAFT", 26_775);
      const env = { ...ON, SITE_BLEND_PACKS: "pixel=bit", SITE_GRAIL_ESCAPE_OVERRIDE: `2026-12-11 pixel ${ray.id}` } as NodeJS.ProcessEnv;
      // Before 9 PM the Draft card is held so no restock can pool it.
      await escapeTick(db, new Date(NIGHT.getTime() - 60 * 60_000), env, async () => new Response("{}"));
      expect((await db.siteCopy.findUniqueOrThrow({ where: { id: ray.id } })).restockId).toBe(ESCAPE_LOCK + "hold:2026-12-11");
      const s = await escapeTick(db, NIGHT, env, async () => new Response("{}"));
      expect(s).toMatchObject({ status: "LIVE", packId: "pixel", copyId: ray.id });
      expect(await db.siteCopy.findUniqueOrThrow({ where: { id: ray.id } })).toMatchObject({ status: "POOLED", packId: "pixel", restockId: ESCAPE_LOCK + "2026-12-11" });
      // Odds count the union one opening draws from: 100 Bit + 2 Pixel chases + the escape card.
      expect(await grailEscapeView(db, new Date(NIGHT.getTime() + 60_000), env)).toMatchObject({ state: "live", pack: { id: "pixel", slug: "pixel" }, odds: { oneIn: 103 } });
    } finally {
      if (prev === undefined) delete process.env.SITE_BLEND_PACKS; else process.env.SITE_BLEND_PACKS = prev;
      await db.sitePack.update({ where: { id: "pixel" }, data: { active: false } });
      await db.siteRestock.deleteMany({ where: { packId: "pixel" } });
    }
  });

  it("reads a one-night Railway override", () => {
    const env = { SITE_GRAIL_ESCAPE_OVERRIDE: "2026-12-13 collector abc" } as NodeJS.ProcessEnv;
    expect(envOverride(env, "2026-12-13")).toMatchObject({ packId: "collector", copyId: "abc" });
    expect(envOverride(env, "2026-12-14")).toBeNull();
    expect(envOverride({} as NodeJS.ProcessEnv, "2026-12-13")).toBeNull();
  });
});
