import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { missionsView } from "../engage/missions.server";
import { siteFacts } from "../help/facts.server";
import { joinedLineup, leftLineup, lineupStage, returningPacks } from "./lineup";
import { runLineup } from "./lineup.server";
import { listMode } from "../store/pick-list";
import { blendState, retiredSources } from "../store/blend";
import { freshPacks } from "../engage/new-packs";
import { listKey } from "../store/list-read.server";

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
  it("opens Collector and Chase for 7 days from midnight CT on Dec 26, with Grail back when they end", () => {
    for (const id of ["collector", "chase"]) {
      expect(joinedLineup(id, at("2026-12-26T05:59:59Z"), ON)).toBe(false);
      expect(joinedLineup(id, at("2026-12-26T06:00:00Z"), ON)).toBe(true);
      expect(joinedLineup(id, at("2027-01-02T05:59:59Z"), ON)).toBe(true);
      expect(joinedLineup(id, at("2027-01-02T06:00:00Z"), ON)).toBe(false);
      expect(leftLineup(id, at("2027-01-02T06:00:00Z"), ON)).toBe(true);
    }
    expect(leftLineup("amethyst", at("2026-12-26T05:59:59Z"), ON)).toBe(false);
    expect(leftLineup("amethyst", at("2026-12-26T06:00:00Z"), ON)).toBe(true);
    expect(leftLineup("grail", at("2026-12-28T22:00:00Z"), ON)).toBe(true);
    expect(joinedLineup("grail", at("2027-01-02T06:00:00Z"), ON)).toBe(true);
    expect([...returningPacks(at("2026-12-26T11:00:00Z"), ON)]).toEqual(["grail"]);
    expect([0, 3, 4]).toEqual(["2026-12-25T00:00:00Z", "2026-12-27T00:00:00Z", "2027-01-02T06:00:00Z"].map((t) => lineupStage(at(t), ON)));
  });
  it("counts a returning pack as on sale only in its last two days away", () => {
    const soon = (t: string) => [...returningPacks(at(t), ON, undefined, 48 * 3600_000)];
    expect(soon("2026-12-24T05:00:00Z")).toEqual([]);
    expect(soon("2026-12-24T07:00:00Z")).toEqual(["collector", "chase"]);
    expect(soon("2026-12-28T07:00:00Z")).toEqual([]);
    expect(soon("2026-12-31T07:00:00Z")).toEqual(["grail"]);
  });
  it("counts Emerald's step only once its list is on for everyone", () => {
    const env = (v: string) => ({ ...ON, SITE_LIST_PACKS: v }) as unknown as NodeJS.ProcessEnv;
    const sat = at("2027-01-02T06:00:00Z"), fri = at("2027-01-01T20:00:00Z");
    for (const v of ["", "emerald:staff", "collector:on"]) {
      expect(joinedLineup("emerald", sat, env(v))).toBe(false);
      expect(returningPacks(fri, env(v)).has("emerald")).toBe(false);
    }
    expect(listMode("emerald", env("emerald:staff"), sat)).toBe("staff");
    expect(listMode("emerald", env("collector:on, emerald:on"), fri)).toBe("staff"); // approved, waiting for midnight
    expect(listMode("emerald", env("collector:on, emerald:on"), sat)).toBe("on");
    expect(listMode("collector", env("collector:on, emerald:on"), sat)).toBe("off");
    expect(joinedLineup("emerald", sat, env("emerald:on"))).toBe(true);
  });
  it("gives the New tag to Collector and Chase only, until they end", () => {
    const rows = ["collector", "chase", "crown", "sapphire", "gold", "emerald"].map((id) => ({ id }));
    expect(freshPacks(rows.filter((p) => p.id !== "emerald"), at("2026-12-26T06:00:00Z")).map((p) => p.id).sort()).toEqual(["chase", "collector"]);
    expect(freshPacks(rows, at("2027-01-02T06:00:00Z")).map((p) => p.id)).toEqual(["emerald"]);
    expect(freshPacks(rows, at("2027-01-09T06:00:00Z"))).toEqual([]);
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
    expect(before).not.toMatch(/Collector Pack is back|Chase Pack is back|Wildcard Pack left|Grail Pack is back/);
    const sat = on("2026-12-26T18:00:00Z");
    expect(sat).toMatch(/Collector Pack is back for 7 days/);
    expect(sat).toMatch(/Chase Pack is back for 7 days/);
    expect(sat).toMatch(/Wildcard Pack left the Packs page on Dec 26 2026/);
    expect(sat).toMatch(/It isn't on sale right now/);
    const after = on("2027-01-02T06:00:01Z");
    expect(after).toContain("The Grail Pack is back since Saturday Jan 2 2027");
    expect(after).toContain("The Collector Pack and the Chase Pack ended at the end of Jan 1 2027");
    expect(after).not.toMatch(/back for 7 days/);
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
    await pack("chase", { active: false, priceBits: 6000, limitedUntil: at("2026-12-12T06:00:00Z"), limitedLabel: "Limited", limitedEnds: true, autoDrafts: true, targetEvPct: 97 });
    await db.appValue.deleteMany({ where: { key: { in: ["collector", "chase"].map(listKey) } } });
    await fill("collector", 60);
  });
  const LISTS = { ...ON, SITE_LIST_PACKS: "collector:on,chase:on" } as unknown as NodeJS.ProcessEnv;
  const WEEK = { active: true, limitedUntil: at("2027-01-02T06:00:00Z"), limitedLabel: "Limited", limitedEnds: true };
  /** Publish a list of the first `n` test cards (they stay in their home pool). */
  const list = async (packId: string, n: number) => {
    const ids = (await db.siteCopy.findMany({ where: { id: { startsWith: "lineup-" } }, select: { id: true }, take: n })).map((c) => c.id);
    const value = JSON.stringify({ ids, version: 1, at: DAY.toISOString() });
    await db.appValue.upsert({ where: { key: listKey(packId) }, create: { key: listKey(packId), value }, update: { value } });
  };

  it("puts Collector on sale at 1,500 for 7 days and takes Wildcard off, once", async () => {
    expect(await runLineup(db, at("2026-12-26T05:59:50Z"), ON)).toEqual([]);
    const both = await Promise.all([runLineup(db, DAY, ON), runLineup(db, DAY, ON)]);
    expect(both.flat().filter((r) => r.state === "done").map((r) => r.id)).toEqual(["2026-12-26-collector-back"]); // two copies of the site, one change
    expect(await read("collector")).toEqual({ ...WEEK, priceBits: 1500 });
    expect(await read("amethyst")).toMatchObject({ active: false, priceBits: 500 });
    // Chase has no list yet: it waits by itself, and Grail stays as it was.
    expect(await read("chase")).toMatchObject({ active: false });
    expect(await read("grail")).toMatchObject({ active: true, limitedEnds: true });
    // Staff can still change a pack afterwards: the step never runs a second time.
    await db.sitePack.update({ where: { id: "amethyst" }, data: { active: true } });
    expect(await runLineup(db, at("2026-12-26T07:00:00Z"), ON)).toMatchObject([{ id: "2026-12-26-chase-back", state: "short" }]);
    expect(await read("amethyst")).toMatchObject({ active: true });
  });
  it("puts Chase on sale at 6,000 for 7 days from its list, with Grail off sale but still restocking", async () => {
    await list("chase", 60);
    await list("collector", 60);
    expect((await runLineup(db, DAY, LISTS)).map((r) => [r.id, r.state])).toEqual([["2026-12-26-collector-back", "done"], ["2026-12-26-chase-back", "done"]]);
    expect(await read("chase")).toEqual({ ...WEEK, priceBits: 6000 });
    expect(await db.sitePack.findUniqueOrThrow({ where: { id: "chase" }, select: { autoDrafts: true, targetEvPct: true } })).toEqual({ autoDrafts: false, targetEvPct: null });
    expect(await read("grail")).toEqual({ active: false, priceBits: 6500, limitedUntil: null, limitedLabel: null, limitedEnds: false });
  });
  it("counts a list pack's list, not its own pool", async () => {
    await list("collector", 20); // 60 cards in its own pool, 20 on its list
    expect((await runLineup(db, DAY, LISTS))[0]).toMatchObject({ state: "short", short: [{ packId: "collector", packs: 20 }] });
  });
  it("changes nothing while the returning pack is short of cards, then goes ahead", async () => {
    await fill("collector", 20);
    expect((await runLineup(db, DAY, ON))[0]).toMatchObject({ state: "short", short: [{ packId: "collector", packs: 20 }] });
    expect(await read("amethyst")).toMatchObject({ active: true });
    await fill("collector", 60);
    expect((await runLineup(db, DAY, ON))[0]).toMatchObject({ state: "done" });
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
    expect((await runLineup(db, at("2026-12-26T19:00:00Z"), ON)).map((r) => r.id)).toEqual(["2026-12-26-grail-to-chase"]); // 3h45 late: still runs
    expect(await read("amethyst")).toMatchObject({ active: true });
  });
  const GRAIL_OUT = at("2026-12-26T15:15:10Z");
  const where = async () => Object.fromEntries((await db.siteCopy.groupBy({ by: ["packId", "status"], where: { id: { startsWith: "lineup-" } }, _count: true })).map((g) => [`${g.packId}:${g.status}`, g._count]));
  it("empties Grail into Chase's pool at 9:15 AM CT Dec 26, keeping list ids and leaving held cards", async () => {
    await list("chase", 60);
    await list("collector", 60);
    await runLineup(db, DAY, LISTS);
    await fill("grail", 70);
    await db.siteCopy.update({ where: { id: "lineup-grail-69" }, data: { restockId: "grail-escape:x" } }); // held by an event
    await db.sitePack.update({ where: { id: "grail" }, data: { autoDrafts: true, targetEvPct: 97 } });
    expect(await runLineup(db, at("2026-12-26T15:14:50Z"), LISTS)).toEqual([]);
    const since = new Date();
    const both = await Promise.all([runLineup(db, GRAIL_OUT, LISTS), runLineup(db, GRAIL_OUT, LISTS)]); // two copies of the site
    const done = both.flat().concat(await runLineup(db, GRAIL_OUT, LISTS));
    expect(done.filter((x) => x.state === "done")).toHaveLength(1);
    expect(await where()).toEqual({ "chase:POOLED": 69, "grail:POOLED": 1 });
    expect(await db.sitePack.findUniqueOrThrow({ where: { id: "grail" }, select: { autoDrafts: true, active: true } })).toEqual({ autoDrafts: false, active: false });
    // Both pools got a numbered version, and every card has its move on record.
    const v = await db.siteRestock.findMany({ where: { packId: { in: ["grail", "chase"] }, note: { startsWith: "Moved" } }, select: { packId: true, note: true, poolSize: true } });
    expect(v).toEqual(expect.arrayContaining([{ packId: "grail", note: "Moved To chase", poolSize: 1 }, { packId: "chase", note: "Moved From grail", poolSize: 69 }]));
    expect(await db.siteCopyEvent.count({ where: { copyId: { startsWith: "lineup-grail-" }, actor: "lineup", createdAt: { gte: since } } })).toBe(69 * 2);
  });
  it("moves Chase's cards back into Grail on Jan 2 and turns Grail's restocks back on", async () => {
    await list("chase", 60);
    await list("collector", 60);
    await runLineup(db, DAY, LISTS);
    await fill("grail", 70);
    await runLineup(db, GRAIL_OUT, LISTS);
    expect(await runLineup(db, at("2027-01-02T06:00:10Z"), LISTS)).toMatchObject([{ id: "2027-01-02-grail-back", state: "done", moved: { chase: 70 } }]);
    expect(await where()).toEqual({ "grail:POOLED": 70 });
    expect(await db.sitePack.findUniqueOrThrow({ where: { id: "grail" }, select: { autoDrafts: true, active: true } })).toEqual({ autoDrafts: true, active: true });
  });
  it("puts every card back if the returning pack is still short after the move", async () => {
    await list("chase", 60);
    await list("collector", 60);
    await runLineup(db, DAY, LISTS);
    await fill("grail", 30);
    await runLineup(db, GRAIL_OUT, LISTS);
    expect(await runLineup(db, at("2027-01-02T06:00:10Z"), LISTS)).toMatchObject([{ state: "short", short: [{ packId: "grail", packs: 30 }] }]);
    expect(await where()).toEqual({ "chase:POOLED": 30 });
    expect(await read("chase")).toMatchObject({ active: true });
  });
  it("ends Collector and Chase and brings Grail back when Jan 2 starts", async () => {
    await list("chase", 60);
    await list("collector", 60);
    await runLineup(db, DAY, LISTS);
    await db.siteCopy.updateMany({ where: { id: { startsWith: "lineup-" } }, data: { packId: "grail" } });
    expect(await runLineup(db, at("2027-01-02T05:59:59Z"), LISTS)).toEqual([]);
    expect(await runLineup(db, at("2027-01-02T06:00:10Z"), LISTS)).toMatchObject([{ id: "2027-01-02-grail-back", state: "done" }]);
    // Their timers stay, so nothing restocks an ended pack.
    expect(await read("collector")).toEqual({ ...WEEK, active: false, priceBits: 1500 });
    expect(await read("chase")).toEqual({ ...WEEK, active: false, priceBits: 6000 });
    expect(await read("grail")).toEqual({ active: true, priceBits: 6500, limitedUntil: null, limitedLabel: null, limitedEnds: false });
  });
  it("hands Collector's price, cards and restocks to Emerald when Jan 2 starts, without holding up Grail", async () => {
    const SAT = at("2027-01-02T06:00:10Z"), OPEN = { ...LISTS, SITE_LIST_PACKS: "collector:on,chase:on,emerald:on" } as unknown as NodeJS.ProcessEnv;
    await pack("emerald", { active: false, priceBits: 1500 });
    await db.sitePack.update({ where: { id: "emerald" }, data: { autoDrafts: false, targetEvPct: null, staffTest: true } });
    await db.appValue.deleteMany({ where: { key: listKey("emerald") } });
    await list("collector", 60);
    // Still a staff preview: Emerald's step never comes up (Grail waits here only because it has no cards).
    expect((await runLineup(db, SAT, { ...LISTS, SITE_LIST_PACKS: "collector:on,chase:on,emerald:staff" } as never)).map((r) => r.id)).toEqual(["2027-01-02-grail-back"]);
    // No list yet: nothing moves.
    expect((await runLineup(db, SAT, OPEN)).find((r) => r.id === "2027-01-02-emerald")).toMatchObject({ state: "short" });
    expect(await where()).toEqual({ "collector:POOLED": 60 });
    await list("emerald", 55);
    expect((await runLineup(db, SAT, OPEN)).find((r) => r.id === "2027-01-02-emerald")).toMatchObject({ state: "done", moved: { collector: 60 } });
    expect(await where()).toEqual({ "emerald:POOLED": 60 });
    expect(await read("emerald")).toEqual({ active: true, priceBits: 1500, limitedUntil: null, limitedLabel: null, limitedEnds: false });
    expect(await db.sitePack.findUniqueOrThrow({ where: { id: "emerald" }, select: { autoDrafts: true, targetEvPct: true } })).toEqual({ autoDrafts: true, targetEvPct: 97 });
    expect(await read("collector")).toMatchObject({ active: false });
  });
});
