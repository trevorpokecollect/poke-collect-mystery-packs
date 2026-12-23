import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { missionsView } from "../engage/missions.server";
import { siteFacts } from "../help/facts.server";
import { LINEUP, joinedLineup, leftLineup, lineupStage, returningPacks } from "./lineup";
import { runLineup } from "./lineup.server";
import { blendState, retiredSources } from "../store/blend";

const url = process.env.TEST_DATABASE_URL;
const ON = { SITE_LINEUP: "on" } as unknown as NodeJS.ProcessEnv;
const at = (s: string) => new Date(s);

describe("lineup dates", () => {
  it("does nothing unless SITE_LINEUP is on", () => {
    const off = {} as NodeJS.ProcessEnv;
    expect(leftLineup("amethyst", at("2026-12-27T00:00:00Z"), off)).toBe(false);
    expect(joinedLineup("collector", at("2026-12-27T00:00:00Z"), off)).toBe(false);
    expect(returningPacks(at("2026-12-24T00:00:00Z"), off).size).toBe(0);
  });
  it("switches at midnight CT on Dec 26 and 4 PM CT on Dec 28", () => {
    expect(leftLineup("amethyst", at("2026-12-26T05:59:59Z"), ON)).toBe(false);
    expect(leftLineup("amethyst", at("2026-12-26T06:00:00Z"), ON)).toBe(true);
    expect(joinedLineup("collector", at("2026-12-26T06:00:00Z"), ON)).toBe(true);
    expect(joinedLineup("grail", at("2026-12-28T21:59:59Z"), ON)).toBe(false);
    expect(joinedLineup("grail", at("2026-12-28T22:00:00Z"), ON)).toBe(true);
    expect([...returningPacks(at("2026-12-26T11:00:00Z"), ON)]).toEqual(["grail"]);
    expect([0, 1, 2]).toEqual(["2026-12-25T00:00:00Z", "2026-12-27T00:00:00Z", "2026-12-29T00:00:00Z"].map((t) => lineupStage(at(t), ON)));
  });
});

describe("shared-pool packs", () => {
  afterEach(() => { vi.useRealTimers(); });
  it("keep drawing Wildcard's cards after it leaves the shop", () => {
    const env = { SITE_LINEUP: "on", SITE_BLEND_PACKS: "pixel=bit*,amethyst,prism" };
    const cards = ["amethyst", "prism"].flatMap((packId) => Array.from({ length: 150 }, (_, i) => ({ id: `${packId}${i}`, packId, printingKey: `${packId}${i}` })));
    const state = (e: Record<string, string>, active: boolean) =>
      blendState({ id: "pixel", priceBits: 400, cardsPerPack: 1 }, [{ id: "bit", cardsPerPack: 1, active: false }, { id: "amethyst", cardsPerPack: 1, active }, { id: "prism", cardsPerPack: 5, active: true }], cards, () => 390, (p, k) => Math.floor(p.length / k.cardsPerPack), e);
    vi.useFakeTimers({ toFake: ["Date"], now: at("2026-12-26T05:59:00Z") });
    expect(retiredSources(env)).toEqual(new Set(["bit"]));
    vi.setSystemTime(at("2026-12-26T06:00:30Z"));
    expect(retiredSources(env)).toEqual(new Set(["bit", "amethyst"]));
    expect(state(env, false)).toMatchObject({ lending: ["amethyst", "prism"] });
    expect(state(env, false).pool).toHaveLength(300);
    expect(state({ SITE_BLEND_PACKS: env.SITE_BLEND_PACKS }, false).lending).toEqual(["prism"]); // the switch is what does it
  });
});

describe("Ask Latch wording", () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
  const on = (t: string) => { vi.useRealTimers(); vi.stubEnv("SITE_LINEUP", "on"); vi.useFakeTimers({ toFake: ["Date"], now: at(t) }); return siteFacts(true); };
  it("follows each step and never mentions one early", () => {
    const before = on("2026-12-25T18:00:00Z");
    expect(before).toContain("stops selling at the end of Dec 25 2026");
    expect(before).not.toMatch(/Collector Pack is back|Wildcard Pack left|Grail Pack is back/);
    const sat = on("2026-12-26T18:00:00Z");
    expect(sat).toMatch(/Collector Pack is back since Dec 26 2026/);
    expect(sat).toMatch(/Wildcard Pack left the Packs page on Dec 26 2026/);
    expect(sat).toMatch(/first run ended/);
    expect(on("2026-12-28T22:00:01Z")).toContain("The Grail Pack is back since Monday Dec 28 2026");
  });
});

describe.skipIf(!url)("lineup steps", () => {
  const db = new PrismaClient({ datasources: { db: { url: url! } } });
  afterAll(() => db.$disconnect());
  const DAY = at("2026-12-26T06:00:10Z");
  const pack = (id: string, data: Record<string, unknown>) => {
    const row = { title: id, priceBits: 1000, cardsPerPack: 1, kind: "pack", active: true, limitedUntil: null, limitedLabel: null, limitedEnds: false, ...data };
    return db.sitePack.upsert({ where: { id }, create: { id, ...row } as never, update: row as never });
  };
  const fill = async (packId: string, count: number) => {
    await db.siteCopy.deleteMany({ where: { id: { startsWith: "lineup-" } } });
    await db.siteCopy.createMany({
      data: Array.from({ length: count }, (_, i) => ({ id: `lineup-${packId}-${i}`, packId, status: "POOLED", title: "Card", name: "Card", setName: "Set", number: String(i), finish: "Normal", language: "English", condition: "Near Mint", game: "Pokemon", printingKey: `lineup-${i}`, receiptKey: `lineup-${packId}-${i}`, lookKey: `lineup-${i}`, faceKey: `lineup-${i}`, retailBits: 1500 })) as never,
    });
  };
  const read = (id: string) => db.sitePack.findUniqueOrThrow({ where: { id }, select: { active: true, priceBits: true, limitedUntil: true, limitedLabel: true, limitedEnds: true } });
  beforeEach(async () => {
    await db.appValue.deleteMany({ where: { key: { startsWith: "cardbit-site:lineup:" } } });
    await pack("collector", { active: false, priceBits: 1400, limitedUntil: at("2026-12-19T06:00:00Z"), limitedLabel: "Limited", limitedEnds: true });
    await pack("amethyst", { priceBits: 500 });
    await pack("grail", { priceBits: 6500, limitedUntil: at("2026-12-26T06:00:00Z"), limitedLabel: "Limited", limitedEnds: true });
    await fill("collector", 60);
  });

  it("puts Collector on sale at 1,500 with no end date and takes Wildcard off, once", async () => {
    expect(await runLineup(db, at("2026-12-26T05:59:50Z"), ON)).toEqual([]);
    const both = await Promise.all([runLineup(db, DAY, ON), runLineup(db, DAY, ON)]);
    expect(both.flat().map((r) => r.state)).toEqual(["done"]); // two copies of the site, one change
    expect(await read("collector")).toEqual({ active: true, priceBits: 1500, limitedUntil: null, limitedLabel: null, limitedEnds: false });
    expect(await read("amethyst")).toMatchObject({ active: false, priceBits: 500 });
    expect(await read("grail")).toMatchObject({ limitedEnds: true }); // not its turn yet
    // Staff can still change a pack afterwards: the step never runs a second time.
    await db.sitePack.update({ where: { id: "amethyst" }, data: { active: true } });
    expect(await runLineup(db, at("2026-12-26T07:00:00Z"), ON)).toEqual([]);
    expect(await read("amethyst")).toMatchObject({ active: true });
  });
  it("changes nothing while the returning pack is short of cards, then goes ahead", async () => {
    await fill("collector", 20);
    expect(await runLineup(db, DAY, ON)).toMatchObject([{ state: "short", short: [{ packId: "collector", packs: 20 }] }]);
    expect(await read("amethyst")).toMatchObject({ active: true });
    await fill("collector", 60);
    expect(await runLineup(db, DAY, ON)).toMatchObject([{ state: "done" }]);
  });
  it("Pack Sampler counts any five kinds of pack once Wildcard is gone; Wildcard Opener stays only if finished", async () => {
    const c = await db.siteCustomer.create({ data: { email: `lineup-${Date.now()}@example.com` } });
    for (const id of ["lu-a", "lu-b", "lu-c", "lu-d", "lu-e"]) {
      await pack(id, {});
      await db.siteOpening.create({ data: { customerId: c.id, packId: id, priceBits: 100 } });
    }
    const see = async () => (await missionsView(db, c.id)).missions;
    try {
      vi.stubEnv("SITE_LINEUP", "on");
      vi.useFakeTimers({ toFake: ["Date"], now: at("2026-12-25T18:00:00Z") });
      expect((await see()).find((m) => m.id === "pack-sampler")).toMatchObject({ progress: 0, detail: expect.stringContaining("Wildcard") });
      expect((await see()).some((m) => m.id === "open-amethyst")).toBe(true);
      vi.setSystemTime(at("2026-12-26T06:00:05Z"));
      expect((await see()).find((m) => m.id === "pack-sampler")).toMatchObject({ progress: 5, state: "ready", detail: "Open 5 different kinds of paid packs." });
      expect((await see()).some((m) => m.id === "open-amethyst")).toBe(false);
      await db.siteOpening.create({ data: { customerId: c.id, packId: "amethyst", priceBits: 500 } });
      expect((await see()).find((m) => m.id === "open-amethyst")).toMatchObject({ state: "ready" });
    } finally { vi.useRealTimers(); vi.unstubAllEnvs(); }
  });
  it("never runs a step more than 12 hours late", async () => {
    expect(await runLineup(db, at("2026-12-26T19:00:00Z"), ON)).toEqual([]);
    expect(await read("amethyst")).toMatchObject({ active: true });
  });
  it("brings Grail back on Monday with its end date cleared", async () => {
    await db.siteCopy.updateMany({ where: { id: { startsWith: "lineup-" } }, data: { packId: "grail" } });
    expect(await runLineup(db, at(LINEUP[1].at), ON)).toMatchObject([{ id: LINEUP[1].id, state: "done" }]);
    expect(await read("grail")).toEqual({ active: true, priceBits: 6500, limitedUntil: null, limitedLabel: null, limitedEnds: false });
  });
});
