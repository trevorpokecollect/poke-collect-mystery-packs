import { execFileSync } from "node:child_process";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { spotlightTick, spotlightView, spotlightViews, spotlightEvents, endSpotlightNow, boxHuntEvents, pickAutoHold, type SpotlightEvent } from "./spotlight.server";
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

  it("Box Hunt: one spotlight per sealed box, auto holds match each box's value, Target EV comes back after the last one", async () => {
    await db.sitePack.update({ where: { id: "booster-box" }, data: { targetEvPct: 104 } });
    // Pool: 3 products x 10 copies at 2,000 (mid value) + cheap filler + a 30,000 Mythic pack (never held: above range).
    const mid: Record<string, string[]> = {};
    for (const p of ["a", "b", "c"]) { mid[p] = []; for (let i = 0; i < 10; i++) mid[p].push((await copy("POOLED", 2_000, { packId: "booster-box", kind: "sealed", sealedType: "Booster Pack", printingKey: `bh-${p}-${n}` })).id); }
    // same product key per group
    for (const p of ["a", "b", "c"]) await db.siteCopy.updateMany({ where: { id: { in: mid[p] } }, data: { printingKey: "bh-" + p } });
    for (let i = 0; i < 10; i++) await copy("POOLED", 400, { packId: "booster-box", kind: "sealed", sealedType: "Booster Pack" });
    const mythic = await copy("POOLED", 30_000, { packId: "booster-box", kind: "sealed", sealedType: "Booster Pack" });
    const box1 = await copy("DRAFT", 9_000, { kind: "sealed", sealedType: "Booster Box", name: "Surging Sparks Booster Box", number: "" });
    const box2 = await copy("DRAFT", 7_000, { kind: "sealed", sealedType: "Booster Box", name: "Stellar Crown Booster Box", number: "" });
    const hunt = { SITE_SPOTLIGHT: "[]", SITE_BOX_HUNT: JSON.stringify({ id: "bh-" + n, copyIds: [box1.id, box2.id], startsAt: ev.startsAt, endsAt: ev.endsAt }) };
    const envH = { ...process.env, ...hunt };
    const events = spotlightEvents(envH);
    expect(events.map((e) => [e.copyId, e.packId, e.label, e.fromDraft])).toEqual([[box1.id, "booster-box", "Box Hunt", true], [box2.id, "booster-box", "Box Hunt", true]]);
    expect(boxHuntEvents({ SITE_BOX_HUNT: "off" })).toEqual([]);
    expect(boxHuntEvents({ SITE_BOX_HUNT: "{bad" })).toEqual([]);
    await spotlightTick(db, START, envH);
    const states = await db.appValue.findMany({ where: { key: { startsWith: "cardbit-site:spotlight:bh-" } } });
    const st = states.map((r) => JSON.parse(r.value)).sort((a, b) => a.id.localeCompare(b.id));
    expect(st.map((s) => s.status)).toEqual(["LIVE", "LIVE"]);
    expect(st.map((s) => s.prevTargetEvPct)).toEqual([104, 104]); // second one keeps the first one's saved Target EV
    // Holds: at least each box's value, 2,000-value packs only, at most half of any product (5 of 10).
    const held = [...st[0].heldIds, ...st[1].heldIds];
    expect(st[0].heldIds.length * 2_000).toBeGreaterThanOrEqual(9_000 * 1.15);
    expect(st[1].heldIds.length * 2_000).toBeGreaterThanOrEqual(7_000 * 1.15);
    expect(new Set(held).size).toBe(held.length);
    expect(held).not.toContain(mythic.id);
    for (const p of ["a", "b", "c"]) expect(mid[p].filter((id) => held.includes(id)).length).toBeLessThanOrEqual(5);
    const views = await spotlightViews(db, START, envH);
    expect(views.map((v) => v.card.kind)).toEqual(["sealed", "sealed"]);
    expect(views[0].card).toMatchObject({ sealedType: "Booster Box", name: "Surging Sparks Booster Box" });
    // Box 1 is pulled: its holds come back, Target EV stays paused while box 2 is still in.
    await db.siteCopy.update({ where: { id: box1.id }, data: { status: "VAULTED", packId: null, restockId: null } });
    await spotlightTick(db, new Date("2026-12-14T03:00:00Z"), envH);
    for (const id of st[0].heldIds) expect((await db.siteCopy.findUniqueOrThrow({ where: { id } })).status).toBe("POOLED");
    for (const id of st[1].heldIds) expect((await db.siteCopy.findUniqueOrThrow({ where: { id } })).status).toBe("DRAFT");
    expect((await db.sitePack.findUniqueOrThrow({ where: { id: "booster-box" } })).targetEvPct).toBeNull();
    // Time's up: box 2 back to Drafts, its holds back, Target EV restored.
    await spotlightTick(db, new Date("2026-12-14T12:00:10Z"), envH);
    expect(await db.siteCopy.findUniqueOrThrow({ where: { id: box2.id } })).toMatchObject({ status: "DRAFT", packId: null, restockId: null });
    for (const id of st[1].heldIds) expect((await db.siteCopy.findUniqueOrThrow({ where: { id } })).status).toBe("POOLED");
    expect((await db.sitePack.findUniqueOrThrow({ where: { id: "booster-box" } })).targetEvPct).toBe(104);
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
