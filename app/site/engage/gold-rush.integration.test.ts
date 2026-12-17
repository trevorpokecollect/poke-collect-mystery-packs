// Gold Rush night (Trevor, Dec 16 2026): 5 paid Gold Packs from 6 PM to midnight CT earn the badge and the Prospix BitBot.
// Runs against TEST_DATABASE_URL.
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ICONS, iconUnlocked } from "../../lib/cardbit-levels";
import { claimMission, missionsView, GOLD_RUSH, LIMITED_BADGES } from "./missions.server";
import { goldRushProgress, goldRushView } from "./gold-rush-view.server";
import { staffPreviewAt } from "./staff-preview.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const IN = new Date(GOLD_RUSH.startUtc + 60 * 60 * 1000);
const mine = async () => (await db.siteCustomer.findMany({ where: { email: { endsWith: "@goldrush.test" } }, select: { id: true } })).map((c) => c.id);
const wipe = async () => {
  const ids = await mine();
  await db.siteNotice.deleteMany({ where: { customerId: { in: ids } } });
  await db.siteMissionClaim.deleteMany({ where: { customerId: { in: ids } } });
  await db.siteOpening.deleteMany({ where: { customerId: { in: ids } } });
  await db.siteCustomer.deleteMany({ where: { id: { in: ids } } });
};

describe.skipIf(!url)("Gold Rush", () => {
  let me: { id: string };
  beforeAll(() => { execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" }); });
  beforeEach(async () => { await wipe(); me = await db.siteCustomer.create({ data: { email: "me@goldrush.test" } }); });
  afterAll(async () => { await wipe(); await db.$disconnect(); });

  const open = (n: number, data: Partial<{ packId: string; priceBits: number; demo: boolean; reversedAt: Date; createdAt: Date }> = {}) =>
    db.siteOpening.createMany({ data: Array.from({ length: n }, () => ({ customerId: me.id, packId: "gold", priceBits: 3325, createdAt: IN, ...data })) });

  it("window is 6 PM to midnight CT Dec 16 (00:00-06:00Z Dec 17)", () => {
    expect(new Date(GOLD_RUSH.startUtc).toISOString()).toBe("2026-12-17T00:00:00.000Z");
    expect(new Date(GOLD_RUSH.endUtc).toISOString()).toBe("2026-12-17T06:00:00.000Z");
  });

  it("counts only paid, unreversed, non-demo Gold openings inside the window, then unlocks Prospix", async () => {
    await open(4);
    await open(2, { packId: "booster" });
    await open(2, { demo: true });
    await open(2, { priceBits: 0 });
    await open(2, { reversedAt: IN });
    await open(2, { createdAt: new Date(GOLD_RUSH.startUtc - 1000) });
    await open(2, { createdAt: new Date(GOLD_RUSH.endUtc) });
    const view = async () => (await missionsView(db, me.id)).missions.find((x) => x.id === GOLD_RUSH.id);
    // Hidden before the window (nothing finished), visible during it.
    expect(await view()).toBeUndefined();
    const realNow = Date.now;
    Date.now = () => IN.getTime();
    try {
      expect(await view()).toMatchObject({ progress: 4, state: "open", limited: true, art: "/site/assets/cardbit-icon-prospix.svg" });
      await expect(claimMission(db, me.id, GOLD_RUSH.id)).rejects.toMatchObject({ code: "not_done" });
      await open(1);
      expect(await view()).toMatchObject({ progress: 5, state: "ready" });
    } finally { Date.now = realNow; }
    // Finished but unclaimed still shows after the window, and can be claimed.
    expect(await view()).toMatchObject({ progress: 5, state: "ready" });
    await claimMission(db, me.id, GOLD_RUSH.id);
    await claimMission(db, me.id, GOLD_RUSH.id).catch(() => null);
    expect(await db.siteMissionClaim.count({ where: { customerId: me.id, missionId: GOLD_RUSH.id } })).toBe(1);
    const nugget = ICONS.find((i) => i.id === "prospix")!;
    expect(nugget.mission).toBe(GOLD_RUSH.id);
    expect(iconUnlocked(nugget, 1, new Set([GOLD_RUSH.id]))).toBe(true);
    expect(iconUnlocked(nugget, 99, new Set())).toBe(false);
    expect(LIMITED_BADGES.find((b) => b.id === GOLD_RUSH.id)?.art).toBe("/site/assets/cardbit-icon-prospix.svg");
  });

  it("Gold Rush bar: only inside the window, deals from the Gold pack view, progress counts paid Gold openings", async () => {
    expect(await goldRushView(db, { id: "gold", salePct: 5, saleXp: 2 }, new Date(GOLD_RUSH.startUtc - 1000))).toBeNull();
    expect(await goldRushView(db, { id: "gold", salePct: 5, saleXp: 2 }, new Date(GOLD_RUSH.endUtc))).toBeNull();
    // Staff preview: test accounts see it from 6 hours before the start (noon CT), never after the end.
    expect(await goldRushView(db, { id: "gold" }, new Date(GOLD_RUSH.startUtc - 3600_000), true)).not.toBeNull();
    expect(await goldRushView(db, { id: "gold" }, new Date(GOLD_RUSH.startUtc - 7 * 3600_000), true)).toBeNull();
    expect(await goldRushView(db, { id: "gold" }, new Date(GOLD_RUSH.endUtc), true)).toBeNull();
    const v = await goldRushView(db, { id: "gold", salePct: 5, saleXp: 2 }, IN);
    expect(v).toMatchObject({ packId: "gold", goal: 5, endsAt: "2026-12-17T06:00:00.000Z", bitbot: { name: "Prospix" }, deals: { salePct: 5, xp: 2 } });
    const base = { packId: "gold", priceBits: 3325, demo: false, reversedAt: null, createdAt: IN };
    expect(goldRushProgress([base, base, { ...base, priceBits: 0 }, { ...base, demo: true }, { ...base, packId: "bit" }, { ...base, reversedAt: IN }, { ...base, createdAt: new Date(GOLD_RUSH.startUtc - 1) }])).toBe(2);
  });

  it("staff preview: company accounts only, noon CT to 6 PM CT, shows 6:01 PM", () => {
    const one = new Date(GOLD_RUSH.startUtc - 5 * 3600_000);
    expect(staffPreviewAt("trevor@cardbit.com", one)?.toISOString()).toBe("2026-12-17T00:01:00.000Z");
    expect(staffPreviewAt("someone@gmail.com", one)).toBeNull();
    expect(staffPreviewAt("trevor@cardbit.com", new Date(GOLD_RUSH.startUtc - 9 * 3600_000))).toBeNull();
    expect(staffPreviewAt("trevor@cardbit.com", new Date(GOLD_RUSH.startUtc))).toBeNull();
    // Japanese Pack sale night (Dec 17 2026): staff preview from noon CT shows 6:01 PM CT.
    expect(staffPreviewAt("trevor@cardbit.com", new Date("2026-12-17T18:00:00Z"))?.toISOString()).toBe("2026-12-18T00:01:00.000Z");
    // Preview paused Dec 17 12:45-6 PM CT for the Crown/Sapphire rehearsal.
    expect(staffPreviewAt("trevor@cardbit.com", new Date("2026-12-17T19:00:00Z"))).toBeNull();
    expect(staffPreviewAt("someone@gmail.com", new Date("2026-12-17T19:00:00Z"))).toBeNull();
    expect(staffPreviewAt("trevor@cardbit.com", new Date("2026-12-18T00:00:00Z"))).toBeNull();
  });
});
