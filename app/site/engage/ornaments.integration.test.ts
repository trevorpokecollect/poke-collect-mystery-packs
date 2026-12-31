// Holiday Tree (Dec 2026): each paid pack hangs an ornament; 12 finish Full Tree and unlock Baublebit. Runs against TEST_DATABASE_URL.
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { claimMission, missionsView } from "./missions.server";
import { HOLIDAY_TREE, ORNAMENTS, ornamentsHung, treeView } from "./ornaments.server";
import { openingRewards } from "../rewards/rewards.server";
import { LevelError, rewardsView, setAvatar } from "../../lib/cardbit-levels.server";
import { passPicker } from "../play/pass-icons";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const IN = new Date(Date.UTC(2026, 11, 10, 18));
const ids = async () => (await db.siteCustomer.findMany({ where: { email: { endsWith: "@tree.test" } }, select: { id: true } })).map((c) => c.id);
const wipe = async () => {
  const list = await ids();
  await db.siteNotice.deleteMany({ where: { customerId: { in: list } } });
  await db.siteMissionClaim.deleteMany({ where: { customerId: { in: list } } });
  await db.cardbitXpEvent.deleteMany({ where: { customerId: { in: list } } });
  await db.cardbitProfile.deleteMany({ where: { shop: "cardbit-site", customerId: { in: list } } });
  await db.siteOpening.deleteMany({ where: { customerId: { in: list } } });
  await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@tree.test" } } });
};

describe("ornamentsHung", () => {
  it("names the ornaments a batch of openings hung, stopping at a full tree", () => {
    expect(ornamentsHung(0, 1)).toEqual(["Frost Bauble"]);
    expect(ornamentsHung(10, 5)).toEqual(["Holly Sprig", "Top Star"]);
    expect(ornamentsHung(12, 3)).toEqual([]);
    expect(ORNAMENTS).toHaveLength(HOLIDAY_TREE.goal);
  });
});

describe.skipIf(!url)("Holiday Tree", () => {
  let me: { id: string };
  beforeAll(() => { execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" }); });
  beforeEach(async () => { await wipe(); me = await db.siteCustomer.create({ data: { email: "me@tree.test" } }); });
  afterAll(async () => { await wipe(); await db.$disconnect(); });

  const open = (n: number, data: Partial<{ priceBits: number; demo: boolean; reversedAt: Date; createdAt: Date }> = {}) =>
    db.siteOpening.createManyAndReturn({ data: Array.from({ length: n }, (_, i) => ({ customerId: me.id, packId: "cobalt", priceBits: 1000, createdAt: new Date(IN.getTime() + i * 1000), ...data })), select: { id: true } });

  it("hangs one ornament per paid opening, in order, and shows it on the pack results", async () => {
    const paid = await open(3);
    await open(2, { demo: true });
    await open(2, { priceBits: 0 });
    await open(1, { reversedAt: IN });
    const t = await treeView(db, me.id, IN);
    expect(t).toMatchObject({ open: true, hung: 3, goal: 12, next: "Snowflake", full: false, claimed: false });
    expect(t!.ornaments.filter((o) => o.on).map((o) => o.name)).toEqual(["Frost Bauble", "Peppermint", "Gold Bell"]);
    const r = await openingRewards(db, me.id, paid.map((o) => o.id));
    expect(paid.map((o) => r.get(o.id)?.ornament?.name)).toEqual(["Frost Bauble", "Peppermint", "Gold Bell"]);
    expect(r.get(paid[2].id)?.ornament).toMatchObject({ n: 3, goal: 12 });
  });

  it("a full tree finishes Full Tree; claiming unlocks Baublebit, which stays locked before", async () => {
    await open(11);
    await expect(setAvatar(db, "cardbit-site", me.id, { iconId: "baublebit" })).rejects.toBeInstanceOf(LevelError);
    expect((await rewardsView(db, "cardbit-site", me.id)).icons.find((i) => i.id === "baublebit")?.unlocked).toBe(false);
    expect(passPicker(null, true, 1).characters.find((c) => c.id === "baublebit")?.levelUnlocked).toBe(false);
    const more = await open(3, { createdAt: new Date(IN.getTime() + 60_000) });
    expect((await openingRewards(db, me.id, more.map((o) => o.id))).get(more[0].id)?.ornament?.name).toBe("Top Star");
    expect((await openingRewards(db, me.id, more.map((o) => o.id))).get(more[1].id)?.ornament).toBeUndefined();
    const m = (await missionsView(db, me.id)).missions.find((x) => x.id === HOLIDAY_TREE.id);
    expect(m).toMatchObject({ progress: 12, state: "ready", limited: true });
    await claimMission(db, me.id, HOLIDAY_TREE.id);
    expect(await treeView(db, me.id, IN)).toMatchObject({ hung: 12, full: true, claimed: true, next: null });
    expect((await rewardsView(db, "cardbit-site", me.id)).icons.find((i) => i.id === "baublebit")?.unlocked).toBe(true);
    await setAvatar(db, "cardbit-site", me.id, { iconId: "baublebit" });
    expect((await db.cardbitProfile.findUnique({ where: { shop_customerId: { shop: "cardbit-site", customerId: me.id } } }))?.iconId).toBe("baublebit");
  });

  it("leaves Rewards at midnight CT on January 1, except for a full tree that isn't claimed yet", async () => {
    const lastMs = new Date(HOLIDAY_TREE.endUtc - 1), midnight = new Date(HOLIDAY_TREE.endUtc);
    expect(midnight.toISOString()).toBe("2027-01-01T06:00:00.000Z"); // 12:00 AM CT
    expect(await treeView(db, me.id, lastMs)).toMatchObject({ open: true, hung: 0 });
    expect(await treeView(db, me.id, midnight)).toBeNull(); // no ornaments
    await open(11);
    expect(await treeView(db, me.id, lastMs)).toMatchObject({ open: true, hung: 11, full: false });
    expect(await treeView(db, me.id, midnight)).toBeNull(); // unfinished
    await open(1, { createdAt: midnight }); // a January pack doesn't finish the tree
    expect(await treeView(db, me.id, midnight)).toBeNull();
    await open(1, { createdAt: lastMs });
    expect(await treeView(db, me.id, midnight)).toMatchObject({ open: false, hung: 12, full: true, claimed: false });
    // The site clock past midnight: the mission is still listed, and the claim still pays out.
    vi.useFakeTimers({ now: HOLIDAY_TREE.endUtc + 3_600_000, toFake: ["Date"] });
    try {
      expect((await missionsView(db, me.id)).missions.find((x) => x.id === HOLIDAY_TREE.id)).toMatchObject({ state: "ready" });
      expect(await claimMission(db, me.id, HOLIDAY_TREE.id)).toMatchObject({ already: false });
      expect(await treeView(db, me.id)).toBeNull(); // claimed: nothing left
      expect((await rewardsView(db, "cardbit-site", me.id)).icons.find((i) => i.id === "baublebit")?.unlocked).toBe(true);
    } finally { vi.useRealTimers(); }
  });
});
