import { execFileSync } from "node:child_process";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { envOverride, escapeCap, escapeRange, centralAt, centralDay, checkEscape, endEscapeNow, escapeCandidates, grailEscapeView, needCardAlert, setEscapeOverride, startEscape, escapeTick, ESCAPE_LOCK } from "./grail-escape.server";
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
    await db.siteEmail.deleteMany({ where: { to: { endsWith: "@grail-escape.test" } } });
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

  // Trevor, Dec 20 2026: real chases only. Gold + Crown, at least 15,000 and 25% above the pack's top chase, +3% EV at
  // most, Card Shop singles or Draft slabs with their 360° video ready; nothing fits = skip + a 5 PM staff email.
  async function bigPack(id: "gold" | "crown", active = true) {
    await db.sitePack.update({ where: { id }, data: { active, limitedUntil: null, limitedEnds: false, cardsPerPack: 1, priceBits: 20_000, languages: Prisma.DbNull, eras: Prisma.DbNull, conditions: Prisma.DbNull, targetEvPct: 98, evBandPct: 3, autoDrafts: false } });
    if (active) for (let i = 0; i < 100; i++) await copy("POOLED", 19_600, { packId: id });
  }
  async function resetBig() {
    await db.siteRestock.deleteMany({ where: { packId: { in: ["gold", "crown"] } } });
    await db.sitePack.updateMany({ where: { id: { in: ["gold", "crown"] } }, data: { active: false } });
  }

  it("picks a real chase: the biggest card or ready slab 25% above the top chase within +3% EV, then lets it escape", async () => {
    try {
      await bigPack("gold");
      await bigPack("crown", false);
      const gold = await db.sitePack.findUniqueOrThrow({ where: { id: "gold" } });
      // 100 x 19,600 at 20,000 = 98% EV. 101% x 101 packs x 20,000 - 1,960,000 = 80,200 at most; 1.25 x 19,600 = 24,500 at least.
      expect(await escapeRange(db, gold)).toMatchObject({ min: 24_500, max: 80_200, top: 19_600 });
      expect(await escapeCap(db, gold)).toBe(80_200);
      const slab = await copy("DRAFT", 70_000, { kind: "slab", condition: "PSA 10", videoReadyAt: new Date() });
      await copy("DRAFT", 75_000, { kind: "slab", condition: "PSA 10", videoReadyAt: null }); // no 360° video yet
      await copy("DRAFT", 72_000); // a Draft single isn't offered
      await copy("FOR_SALE", 60_000); // fits, smaller
      await copy("FOR_SALE", 90_000); // over +3% EV
      await copy("FOR_SALE", 20_000); // not 25% above the top chase
      await copy("FOR_SALE", 4_000); // the Dec 20 Lugia V
      expect((await escapeCandidates(db, gold)).map((x) => x.value).sort()).toEqual([60_000, 70_000]);

      const s = await startEscape(db, { now: NIGHT });
      expect(s).toMatchObject({ id: "2026-12-11", status: "LIVE", packId: "gold", copyId: slab.id, card: { valueBits: 70_000 }, endsAt: "2026-12-12T04:00:00.000Z" });
      expect(await db.siteCopy.findUniqueOrThrow({ where: { id: slab.id } })).toMatchObject({ status: "POOLED", packId: "gold", restockId: ESCAPE_LOCK + "2026-12-11" });
      expect((await db.siteRestock.findFirstOrThrow({ where: { packId: "gold", note: "Grail Escape" } })).addIds).toEqual([slab.id]);
      await expect(startEscape(db, { now: NIGHT })).rejects.toThrow("already ran");
      // Planners see the pool without it; Reshuffle / Pool Reset can't take it out.
      expect((await poolStates(db)).get("gold")!.cards).toBe(100);
      await reshufflePack(db, "staff:test", "gold", true).catch(() => null);
      await emptyPool(db, "staff:test", "gold");
      expect((await db.siteCopy.findUniqueOrThrow({ where: { id: slab.id } })).status).toBe("POOLED");
      const view = await grailEscapeView(db, new Date(NIGHT.getTime() + 60_000), ON);
      expect(view).toMatchObject({ state: "live", pack: { id: "gold" }, card: { valueBits: 70_000 }, odds: { oneIn: 1 } });
      expect(await grailEscapeView(db, NIGHT, process.env)).toBeNull(); // off unless SITE_GRAIL_ESCAPE=on

      // The hour runs out: a slab goes back to Drafts (only singles are sold in the Card Shop), one version, ESCAPED.
      const [end, end2] = await Promise.all([checkEscape(db, new Date("2026-12-12T04:00:30Z")), checkEscape(db, new Date("2026-12-12T04:00:30Z"))]);
      expect(end).toMatchObject({ status: "ESCAPED" });
      expect(end2).toMatchObject({ status: "ESCAPED" });
      expect(await db.siteRestock.count({ where: { packId: "gold", note: "Grail Escape Ended" } })).toBe(1);
      expect(await db.siteCopy.findUniqueOrThrow({ where: { id: slab.id } })).toMatchObject({ status: "DRAFT", packId: null, restockId: null });
      expect(await grailEscapeView(db, new Date("2026-12-12T04:01:00Z"), ON)).toMatchObject({ state: "escaped", foundBy: null });
    } finally {
      await resetBig();
    }
  });

  it("tries the other rotation pack, and when nothing fits skips the night and emails staff once at 5 PM CT", async () => {
    try {
      await bigPack("gold");
      await bigPack("crown");
      // Crown's top chase is 40,000 (needs 50,000+, cap 80,800); Gold's is 60,000 (needs 75,000+, cap 81,200).
      await copy("POOLED", 40_000, { packId: "crown" });
      await db.sitePack.update({ where: { id: "crown" }, data: { tierMix: Prisma.DbNull } }); // live Crown is a shared pool: no per-pack Mythic rule
      await copy("POOLED", 60_000, { packId: "gold" });
      const sent: string[] = [];
      const mailer = { send: async (m: { to: string; subject: string }) => { sent.push(m.to + " " + m.subject); return { id: "m1" }; } };
      const env = { ...ON, SITE_MONEY_ALERT_TO: "staff@grail-escape.test" } as NodeJS.ProcessEnv;
      const fivePm = new Date(NIGHT.getTime() - 4 * 3_600_000);
      // Nothing fits either pack: 5 PM email names both ranges, once; 9 PM skips (no weak card).
      await copy("FOR_SALE", 4_000);
      const alert = await needCardAlert(db, "2026-12-11", fivePm, NIGHT, env, mailer as never);
      expect(alert?.packs.map((p) => p.title).length).toBe(2);
      expect(sent).toEqual(["staff@grail-escape.test Cardbit Staff Alert: No Card For Tonight's Grail Escape"]);
      expect(await needCardAlert(db, "2026-12-11", new Date(fivePm.getTime() + 60_000), NIGHT, env, mailer as never)).toBeNull();
      expect(sent.length).toBe(1);
      expect(await needCardAlert(db, "2026-12-11", new Date(fivePm.getTime() - 60_000), NIGHT, env, mailer as never)).toBeNull(); // before 5 PM
      await expect(startEscape(db, { now: NIGHT })).rejects.toThrow("No card fits Grail Escape tonight");
      // A card that only fits Crown: tonight's pack (either one) falls through to Crown.
      const c = await copy("FOR_SALE", 55_000);
      expect(await startEscape(db, { now: NIGHT })).toMatchObject({ packId: "crown", copyId: c.id });
    } finally {
      await resetBig();
    }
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
