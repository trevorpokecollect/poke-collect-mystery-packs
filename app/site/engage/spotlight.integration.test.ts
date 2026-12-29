import { execFileSync } from "node:child_process";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { spotlightTick, spotlightView, spotlightViews, spotlightEvents, endSpotlightNow, startSpotlight, boxHuntEvents, pickAutoHold, type SpotlightEvent } from "./spotlight.server";
import { waitingSlabs } from "./slab-invasion.server";
import { chaseEvPts, evBand, exactPoolEv, poolStates, refreshEvBoost, reshufflePack, unpooledFree } from "../core/restock.server";

// These suites build tiny fixture pools with extreme EVs to test each feature on its own; the pool safety check
// (pool-guard) has its own suite, pool-guard.integration.test.ts.
process.env.SITE_POOL_GUARD ??= "off";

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
    await db.siteRestock.deleteMany({ where: { packId: { in: ["grail", "booster-box"] } } });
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
    expect((await poolStates(db)).get("grail")!.cards).toBe(21); // planners count the spotlight card in EV (Dec 15 2026)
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

  it("built-in list: Umbreon VMAX in Grail + Gym Heroes in the Booster Mystery Box, same 12 hours", () => {
    const list = spotlightEvents({});
    expect(list.map((e) => e.packId)).toEqual(["grail", "booster-box"]);
    expect(list[1]).toMatchObject({ fromDraft: true, swapOut: [], startsAt: list[0].startsAt, endsAt: list[0].endsAt });
    expect(spotlightEvents({ SITE_SPOTLIGHT: "off" })).toEqual([]);
  });

  it("runs a second event in another pack from a Draft copy (falls back to the other copy), and puts it back in Draft", async () => {
    await db.sitePack.update({ where: { id: "booster-box" }, data: { targetEvPct: 98 } });
    const fill = []; for (let i = 0; i < 10; i++) fill.push(await copy("POOLED", 700, { packId: "booster-box", kind: "sealed" }));
    const gone = await copy("DRAFT", 42_000, { kind: "sealed", restockId: "staged:x" }); // not free: skipped
    const gym = await copy("DRAFT", 42_000, { kind: "sealed" });
    const box: SpotlightEvent = { id: "tb-" + n, packId: "booster-box", copyId: gone.id, altCopyIds: [gym.id], fromDraft: true, swapOut: [], hold: [fill[0].id, fill[1].id], startsAt: ev.startsAt, endsAt: ev.endsAt, label: "12-Hour Mythic" };
    const both = { ...process.env, SITE_SPOTLIGHT: JSON.stringify([ev, box]) };
    expect(await spotlightTick(db, START, both)).toMatchObject({ status: "LIVE", copyId: ev.copyId });
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: gym.id } }))).toMatchObject({ status: "POOLED", packId: "booster-box" });
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: fill[0].id } })).status).toBe("DRAFT");
    expect((await db.sitePack.findUniqueOrThrow({ where: { id: "booster-box" } })).targetEvPct).toBeNull();
    expect((await spotlightViews(db, START, both)).map((v) => v.packSlug)).toEqual(["grail", "booster-box"]);
    await spotlightTick(db, new Date("2026-12-14T12:00:10Z"), both);
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: gym.id } }))).toMatchObject({ status: "DRAFT", packId: null, restockId: null });
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: fill[0].id } })).status).toBe("POOLED");
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: ev.copyId } })).status).toBe("FOR_SALE");
    expect((await db.sitePack.findUniqueOrThrow({ where: { id: "booster-box" } })).targetEvPct).toBe(98);
    expect(await spotlightView(db, new Date("2026-12-14T12:01:00Z"), both)).toBeNull();
  });

  it("holds cards added to the list after it started, and returns them at the end", async () => {
    await spotlightTick(db, START, env);
    const late = await copy("POOLED", 9_000, { packId: "grail" });
    const env2 = { ...process.env, SITE_SPOTLIGHT: JSON.stringify({ ...ev, hold: [...ev.hold, late.id] }) };
    const s = await spotlightTick(db, new Date("2026-12-14T01:00:00Z"), env2);
    expect(s?.heldIds).toContain(late.id);
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: late.id } })).status).toBe("DRAFT");
    await spotlightTick(db, new Date("2026-12-14T12:00:10Z"), env2);
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: late.id } })).status).toBe("POOLED");
  });

  it("Box Hunt: one spotlight per box, Target EV kept (restocks run), sold-back box rejoins only inside the band", async () => {
    await db.sitePack.update({ where: { id: "booster-box" }, data: { targetEvPct: 102, evBandPct: 2 } });
    const h = "bh-" + n;
    for (let i = 0; i < 30; i++) await copy("POOLED", 820, { packId: "booster-box", kind: "sealed", sealedType: "Booster Pack" });
    const box1 = await copy("DRAFT", 3_000, { kind: "sealed", sealedType: "Booster Box", name: "Surging Sparks Booster Box", number: "" });
    const box2 = await copy("DRAFT", 2_000, { kind: "sealed", sealedType: "Booster Box", name: "Stellar Crown Booster Box", number: "" });
    const hunt = { SITE_SPOTLIGHT: "[]", SITE_BOX_HUNT: JSON.stringify({ id: h, copyIds: [box1.id, box2.id], startsAt: ev.startsAt, endsAt: ev.endsAt, rounds: 2 }) };
    const envH = { ...process.env, ...hunt };
    const events = spotlightEvents(envH);
    expect(events.map((e) => [e.id, e.copyId, e.keepTargetEv, e.after ?? null, e.autoHold ?? null])).toEqual([
      [`${h}-1`, box1.id, true, null, null], [`${h}-1-r2`, box1.id, true, `${h}-1`, null],
      [`${h}-2`, box2.id, true, null, null], [`${h}-2-r2`, box2.id, true, `${h}-2`, null],
    ]);
    expect(boxHuntEvents({ SITE_BOX_HUNT: "off" })).toEqual([]);
    expect(boxHuntEvents({ SITE_BOX_HUNT: "{bad" })).toEqual([]);
    await spotlightTick(db, START, envH);
    const live = async () => (await db.appValue.findMany({ where: { key: { startsWith: "cardbit-site:spotlight:" + h } } })).map((r) => JSON.parse(r.value)).sort((a, b) => a.id.localeCompare(b.id));
    const st = await live();
    expect(st.map((s) => [s.id, s.status, s.heldIds.length, s.prevTargetEvPct])).toEqual([[`${h}-1`, "LIVE", 0, null], [`${h}-2`, "LIVE", 0, null]]);
    expect((await db.sitePack.findUniqueOrThrow({ where: { id: "booster-box" } })).targetEvPct).toBe(102); // restocks keep running
    // Pool planners count both boxes (32 items) in the EV.
    expect((await poolStates(db)).get("booster-box")!.cards).toBe(32);
    const views = await spotlightViews(db, START, envH);
    expect(views.map((v) => v.card.kind)).toEqual(["sealed", "sealed"]);
    // Box 1 pulled, then sold back to Drafts: round 2 waits while the pack can't absorb it inside the band (EV top 104)...
    const op = await db.siteOpening.create({ data: { customerId: "bh-c-" + h, packId: "booster-box", priceBits: 3750 } });
    await db.siteCopy.update({ where: { id: box1.id }, data: { status: "VAULTED", packId: null, restockId: null, openingId: op.id } });
    await spotlightTick(db, new Date("2026-12-14T03:00:00Z"), envH);
    expect((await live()).map((s) => s.status)).toEqual(["FOUND", "LIVE"]);
    await db.siteCopy.update({ where: { id: box1.id }, data: { status: "DRAFT", ownerId: null } });
    await spotlightTick(db, new Date("2026-12-14T03:10:00Z"), envH);
    expect((await live()).length).toBe(2);
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: box1.id } })).status).toBe("DRAFT");
    // ...and joins once the pool can (more low packs in).
    for (let i = 0; i < 60; i++) await copy("POOLED", 500, { packId: "booster-box", kind: "sealed", sealedType: "Booster Pack" });
    await spotlightTick(db, new Date("2026-12-14T03:20:00Z"), envH);
    expect((await live()).map((s) => [s.id, s.status])).toEqual([[`${h}-1`, "FOUND"], [`${h}-1-r2`, "LIVE"], [`${h}-2`, "LIVE"]]);
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: box1.id } })).status).toBe("POOLED");
    // Time's up: boxes back to Drafts, Target EV untouched.
    await spotlightTick(db, new Date("2026-12-14T12:00:10Z"), envH);
    expect(await db.siteCopy.findUniqueOrThrow({ where: { id: box2.id } })).toMatchObject({ status: "DRAFT", packId: null, restockId: null });
    expect((await db.sitePack.findUniqueOrThrow({ where: { id: "booster-box" } })).targetEvPct).toBe(102);
  });

  it("Box Hunt live at once: never two of a kind, even when runs overlap or a pulled box is sold back (Trevor, Dec 25 2026)", async () => {
    await db.sitePack.update({ where: { id: "booster-box" }, data: { targetEvPct: 102, evBandPct: 2 } });
    const h = "bo-" + n;
    for (let i = 0; i < 30; i++) await copy("POOLED", 820, { packId: "booster-box", kind: "sealed", sealedType: "Booster Pack" });
    const box = (name: string) => copy("DRAFT", 3_000, { kind: "sealed", sealedType: "Booster Box", name: name + " Booster Box", number: "" });
    const boxes = [await box("Delta Reign"), await box("Delta Reign"), await box("Delta Reign"), await box("Aura Seeker"), await box("Aura Seeker"), await box("Destined Rivals")];
    const ids = boxes.map((b) => b.id);
    const envH = { ...process.env, SITE_SPOTLIGHT: "[]", SITE_BOX_HUNT: JSON.stringify({ id: h, copyIds: ids, startsAt: ev.startsAt, endsAt: ev.endsAt, rounds: 1, liveAtOnce: 3 }) };
    const inPack = async () => (await db.siteCopy.findMany({ where: { id: { in: ids }, status: "POOLED" }, select: { id: true, name: true } })).sort((a, b) => a.name.localeCompare(b.name));
    // Two boxes of one kind started at the same moment (a slow run and the next one): only one goes in, the other waits
    // without being used up.
    const evs = spotlightEvents(envH);
    const both = await Promise.all([startSpotlight(db, evs[0], START), startSpotlight(db, evs[1], START)]);
    expect(both.filter((s) => s?.status === "LIVE")).toHaveLength(1);
    expect(await db.appValue.count({ where: { key: { startsWith: "cardbit-site:spotlight:" + h } } })).toBe(1);
    await Promise.all([spotlightTick(db, START, envH), spotlightTick(db, START, envH), spotlightTick(db, START, envH)]);
    const kinds = ["Aura Seeker Booster Box", "Delta Reign Booster Box", "Destined Rivals Booster Box"];
    expect((await inPack()).map((c) => c.name)).toEqual(kinds);
    // Delta Reign pulled and sold straight back to Drafts: the next Delta Reign goes in, the sold-back one stays out.
    const op = await db.siteOpening.create({ data: { customerId: "bo-c-" + h, packId: "booster-box", priceBits: 3750 } });
    const seen = new Set<string>();
    for (let k = 0; k < 3; k++) {
      const out = (await inPack()).find((c) => c.name.startsWith("Delta"))!;
      expect(seen.has(out.id)).toBe(false);
      seen.add(out.id);
      await db.siteCopy.update({ where: { id: out.id }, data: { status: "DRAFT", packId: null, restockId: null, openingId: op.id, ownerId: null } });
      const at = new Date(START.getTime() + (k + 1) * 60_000);
      await Promise.all([spotlightTick(db, at, envH), spotlightTick(db, at, envH), spotlightTick(db, at, envH)]);
      await spotlightTick(db, new Date(at.getTime() + 20_000), envH);
      expect((await inPack()).map((c) => c.name)).toEqual(k < 2 ? kinds : kinds.filter((x) => !x.startsWith("Delta")));
    }
  });

  it("Box Hunt timed drops: a list of entries, each big item waits in Drafts until its own time (Friday Jan 1 2027)", async () => {
    await db.sitePack.update({ where: { id: "booster-box" }, data: { targetEvPct: 98, evBandPct: 2 } });
    const h = "bd-" + n;
    for (let i = 0; i < 60; i++) await copy("POOLED", i % 3 ? 820 : 1_500, { packId: "booster-box", kind: "sealed", sealedType: "Booster Pack" });
    const box = (name: string, v = 8_000) => copy("DRAFT", v, { kind: "sealed", sealedType: "Booster Box", name: name + " Booster Box", number: "" });
    const small = [await box("Delta Reign", 3_000), await box("Delta Reign", 3_000), await box("Aura Seeker", 3_000)], big = [await box("A"), await box("B"), await box("C"), await box("D")];
    const hour = (k: number) => new Date(Date.parse(ev.startsAt) + k * 3600_000).toISOString(), all = [...small, ...big].map((c) => c.id);
    const one = (k: number, copyIds: string[]) => ({ id: `${h}-${4 + 2 * k}pm`, copyIds, startsAt: hour(2 * k), endsAt: hour(8), rounds: 1, holdValue: true, liveAtOnce: 4 });
    const envD = { ...process.env, SITE_SPOTLIGHT: "[]", SITE_BOX_HUNT: JSON.stringify([one(0, [big[0].id, ...small.map((c) => c.id)]), one(1, [big[1].id]), one(2, [big[2].id]), one(3, [big[3].id])]) };
    const inPack = async () => (await db.siteCopy.findMany({ where: { id: { in: all }, status: "POOLED" }, select: { name: true } })).map((c) => c.name.replace(" Booster Box", "")).sort();
    const at = (k: number, s = 30) => new Date(Date.parse(hour(k)) + s * 1000);
    await spotlightTick(db, at(0), envD);
    expect(await inPack()).toEqual(["A", "Aura Seeker", "Delta Reign"]);
    await spotlightTick(db, at(2, -5), envD);
    expect(await inPack()).toEqual(["A", "Aura Seeker", "Delta Reign"]);
    for (const [k, want] of [[2, ["A", "Aura Seeker", "B", "Delta Reign"]], [4, ["A", "Aura Seeker", "B", "C", "Delta Reign"]], [6, ["A", "Aura Seeker", "B", "C", "D", "Delta Reign"]]] as const) {
      await spotlightTick(db, at(k), envD);
      expect(await inPack()).toEqual(want);
    }
    await spotlightTick(db, at(8), envD);
    expect(await inPack()).toEqual([]);
    expect(await db.siteCopy.count({ where: { id: { in: all }, status: "DRAFT", restockId: null } })).toBe(all.length);
    expect(await db.siteCopy.count({ where: { receiptKey: { startsWith: "sp:" }, restockId: { startsWith: "grail-escape:spotlight-hold:" } } })).toBe(0);
  });

  it("Box Hunt started under the old pause gets its Target EV back on the next tick", async () => {
    const h = "old-" + n;
    const box = await copy("DRAFT", 2_000, { kind: "sealed", sealedType: "Booster Box", name: "Old Box", number: "" });
    for (let i = 0; i < 20; i++) await copy("POOLED", 700, { packId: "booster-box", kind: "sealed", sealedType: "Booster Pack" });
    await db.sitePack.update({ where: { id: "booster-box" }, data: { targetEvPct: 101 } });
    const old = { SITE_SPOTLIGHT: "[]", SITE_BOX_HUNT: JSON.stringify({ id: h, copyIds: [box.id], startsAt: ev.startsAt, endsAt: ev.endsAt, keepTargetEv: false }) };
    await spotlightTick(db, START, { ...process.env, ...old });
    expect((await db.sitePack.findUniqueOrThrow({ where: { id: "booster-box" } })).targetEvPct).toBeNull();
    const now = { SITE_SPOTLIGHT: "[]", SITE_BOX_HUNT: JSON.stringify({ id: h, copyIds: [box.id], startsAt: ev.startsAt, endsAt: ev.endsAt }) };
    await spotlightTick(db, new Date("2026-12-14T01:00:00Z"), { ...process.env, ...now });
    expect((await db.sitePack.findUniqueOrThrow({ where: { id: "booster-box" } })).targetEvPct).toBe(101);
  });

  it("Pack Chase (Dec 18 2026): one sealed pack, restocks keep running, mid-value packs held out, all back at the end", async () => {
    await db.sitePack.update({ where: { id: "booster-box" }, data: { targetEvPct: 102, evBandPct: 1 } });
    const h = "chase-" + n;
    const mids = []; for (let i = 0; i < 20; i++) mids.push(await copy("POOLED", 2_000, { packId: "booster-box", kind: "sealed", sealedType: "Booster Pack", printingKey: "mid-" + (i % 4) + "-" + h }));
    for (let i = 0; i < 40; i++) await copy("POOLED", 500, { packId: "booster-box", kind: "sealed", sealedType: "Booster Pack" });
    const base = await copy("DRAFT", 9_000, { kind: "sealed", name: "Base Set Booster Pack [Revised Unlimited Edition]", number: "Sealed" });
    const envC = { ...process.env, SITE_SPOTLIGHT: "[]", SITE_BOX_HUNT: JSON.stringify({ id: h, copyIds: [base.id], startsAt: ev.startsAt, endsAt: "2026-12-14T02:00:00.000Z", label: "Base Set Chase", rounds: 1, holdValue: true }) };
    expect(spotlightEvents(envC)).toHaveLength(1);
    const s = await spotlightTick(db, START, envC);
    expect(s).toMatchObject({ status: "LIVE", copyId: base.id, prevTargetEvPct: null });
    // ~1.15x the pack's value held out (2,000 each, at most half of any product): 6 packs = 12,000 >= 10,350.
    expect(s!.heldIds.length).toBe(6);
    expect((await db.sitePack.findUniqueOrThrow({ where: { id: "booster-box" } })).targetEvPct).toBe(102); // restocks run
    expect(await db.siteCopy.findUniqueOrThrow({ where: { id: base.id } })).toMatchObject({ status: "POOLED", packId: "booster-box" });
    expect((await spotlightViews(db, START, envC))[0]).toMatchObject({ label: "Base Set Chase", card: { kind: "sealed" } });
    await spotlightTick(db, new Date("2026-12-14T02:00:10Z"), envC);
    expect(await db.siteCopy.findUniqueOrThrow({ where: { id: base.id } })).toMatchObject({ status: "DRAFT", packId: null, restockId: null });
    for (const id of s!.heldIds) expect((await db.siteCopy.findUniqueOrThrow({ where: { id } })).status).toBe("POOLED");
    expect((await db.sitePack.findUniqueOrThrow({ where: { id: "booster-box" } })).targetEvPct).toBe(102);
  });

  it("Limited Chase keeps its EV boost through a Reshuffle, and the room goes when it ends or is pulled (Dec 22 2026)", async () => {
    await db.siteCopy.updateMany({ where: { packId: "gold", status: "POOLED" }, data: { status: "DRAFT", packId: null } });
    const gold = await db.sitePack.update({ where: { id: "gold" }, data: { active: true, limitedUntil: null, targetEvPct: 98, evBandPct: 3, minValueBits: null, maxValueBits: null, tierMix: Prisma.DbNull, topTierMin: null } });
    const price = gold.priceBits;
    const pool = 200;
    for (let i = 0; i < pool; i++) await copy("POOLED", Math.round(price * (i % 10 ? 0.9 : 1.7)), { packId: "gold" });
    const run = async (id: string, mode: "time" | "pulled") => {
      const star = await copy("DRAFT", price * 6);
      const envG = { ...process.env, SITE_SPOTLIGHT: "[]", SITE_BOX_HUNT: JSON.stringify([{ id, packId: "gold", copyIds: [star.id], startsAt: ev.startsAt, endsAt: "2026-12-14T02:00:00.000Z", label: "Chase", rounds: 1, bar: false }]) };
      await refreshEvBoost(db, true);
      expect(chaseEvPts(gold)).toBe(0);
      const before = (await exactPoolEv(db, gold))!;
      expect(await spotlightTick(db, START, envG)).toMatchObject({ status: "LIVE" });
      const during = (await exactPoolEv(db, gold))!;
      expect(during).toBeGreaterThan(98.89); // the normal ceiling: the old code cut cards here
      expect(chaseEvPts(gold)).toBeCloseTo(during - before, 1);
      expect(during).toBeLessThanOrEqual(evBand(gold)!.hi);
      const plan = await reshufflePack(db, "auto-rebalance", "gold", false);
      expect(plan.inBand).toBe(true);
      expect(plan.removes).toHaveLength(0);
      if (mode === "pulled") await db.siteCopy.update({ where: { id: star.id }, data: { status: "VAULTED", packId: null, restockId: null } });
      await spotlightTick(db, new Date(mode === "time" ? "2026-12-14T02:00:10Z" : "2026-12-14T01:00:00Z"), envG);
      expect(chaseEvPts(gold)).toBe(0);
      expect(evBand(gold)!.hi).toBeLessThan(98.9);
      expect((await exactPoolEv(db, gold))!).toBeCloseTo(before, 1);
    };
    await run("chase-time-" + n, "time");
    await run("chase-pulled-" + n, "pulled");
  });

  it("a copy saved for a later chase stays out of every automatic fill and the Slab Invasion until its window is over", async () => {
    const slab = await copy("DRAFT", 81_250, { kind: "slab", videoReadyAt: new Date() });
    const free = async () => [
      await db.siteCopy.count({ where: { id: slab.id, ...unpooledFree() } }),
      (await waitingSlabs(db)).filter((x) => x.c.id === slab.id).length,
    ];
    const was = process.env.SITE_BOX_HUNT;
    const at = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
    try {
      expect(await free()).toEqual([1, 1]);
      process.env.SITE_BOX_HUNT = JSON.stringify([{ id: "chase-later", packId: "grail", copyIds: [slab.id], startsAt: at(24), endsAt: at(25), rounds: 1, bar: false }]);
      expect(await free()).toEqual([0, 0]);
      process.env.SITE_BOX_HUNT = JSON.stringify([{ id: "chase-over", packId: "grail", copyIds: [slab.id], startsAt: at(-3), endsAt: at(-1), rounds: 1, bar: false }]);
      expect(await free()).toEqual([1, 1]);
    } finally {
      if (was == null) delete process.env.SITE_BOX_HUNT; else process.env.SITE_BOX_HUNT = was;
    }
  });

  it("pickAutoHold spreads across products, respects the share cap and the value range", () => {
    const pool = [
      ...Array.from({ length: 4 }, (_, i) => ({ id: "x" + i, key: "x", v: 1_500 })),
      ...Array.from({ length: 2 }, (_, i) => ({ id: "y" + i, key: "y", v: 3_000 })),
      { id: "z", key: "z", v: 900 }, { id: "big", key: "big", v: 9_000 },
    ];
    expect(pickAutoHold(pool, 4_000, { minBits: 1_000, maxBits: 4_999 })).toEqual({ ids: ["x0", "y0"], bits: 4_500 });
    expect(pickAutoHold(pool, 99_000, { minBits: 1_000, maxBits: 4_999 }).ids.sort()).toEqual(["x0", "x1", "y0"]);
  });
});
