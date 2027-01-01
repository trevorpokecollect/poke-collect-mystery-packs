// Santa Hat (Dec 2026 holiday event): 25 paid packs in the window earn the badge and the hat. Runs against TEST_DATABASE_URL.
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { claimMission, missionsView, BADGE_CASE, LIMITED_BADGES } from "./missions.server";
import { SANTA_HAT, hatEarners, hatHolders, hatIcon, scarfField } from "./santa-hat.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const IN = new Date(Date.UTC(2026, 11, 10, 18));
const wipe = async () => {
  await db.siteNotice.deleteMany();
  await db.siteMissionClaim.deleteMany();
  await db.cardbitProfile.deleteMany({ where: { shop: "cardbit-site", customerId: { in: (await db.siteCustomer.findMany({ where: { email: { endsWith: "@hat.test" } }, select: { id: true } })).map((c) => c.id) } } });
  await db.siteOpeningFair.deleteMany();
  await db.siteOpening.deleteMany({ where: { packId: "cobalt", customerId: { in: (await db.siteCustomer.findMany({ where: { email: { endsWith: "@hat.test" } }, select: { id: true } })).map((c) => c.id) } } });
  await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@hat.test" } } });
};

describe.skipIf(!url)("Santa Hat", () => {
  let me: { id: string };
  beforeAll(() => { execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" }); });
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: IN.getTime() + 86_400_000 }); // the event ended Jan 1 2027
    await wipe(); me = await db.siteCustomer.create({ data: { email: "me@hat.test" } });
  });
  afterAll(async () => { vi.useRealTimers(); await wipe(); await db.$disconnect(); });

  const open = (n: number, data: Partial<{ priceBits: number; demo: boolean; reversedAt: Date; createdAt: Date }> = {}) =>
    db.siteOpening.createMany({ data: Array.from({ length: n }, () => ({ customerId: me.id, packId: "cobalt", priceBits: 1000, createdAt: IN, ...data })) });

  it("counts only paid, unreversed, non-demo openings inside the window", async () => {
    await open(24);
    await open(3, { demo: true });
    await open(3, { priceBits: 0 });
    await open(3, { reversedAt: IN });
    await open(3, { createdAt: new Date(SANTA_HAT.startUtc - 1000) });
    await open(3, { createdAt: new Date(SANTA_HAT.endUtc) });
    let m = (await missionsView(db, me.id)).missions.find((x) => x.id === SANTA_HAT.id);
    expect(m).toMatchObject({ progress: 24, state: "open", limited: true });
    await expect(claimMission(db, me.id, SANTA_HAT.id)).rejects.toMatchObject({ code: "not_done" });
    expect((await hatHolders(db, [me.id])).size).toBe(0);

    await open(1);
    m = (await missionsView(db, me.id)).missions.find((x) => x.id === SANTA_HAT.id);
    expect(m).toMatchObject({ progress: 25, state: "ready" });
    await claimMission(db, me.id, SANTA_HAT.id);
    const hats = await hatHolders(db, [me.id, "nobody"]);
    expect([...hats]).toEqual([me.id]);
    expect(hatIcon(hats, me.id, "latch~aura")).toBe("latch~aura^hat");
    expect(hatIcon(hats, me.id, "latch")).toBe("latch^hat");
    expect(hatIcon(hats, me.id, null)).toBeNull();
    expect(hatIcon(hats, "nobody", "latch~aura")).toBe("latch~aura");
    await claimMission(db, me.id, SANTA_HAT.id).catch(() => null); // a repeat claim never pays twice
    expect(await db.siteMissionClaim.count({ where: { customerId: me.id, missionId: SANTA_HAT.id } })).toBe(1);
  });

  it("goes on automatically once claimed, and the member can hide it or the Winter Scarf", async () => {
    await open(25);
    await claimMission(db, me.id, SANTA_HAT.id);
    expect((await hatHolders(db, [me.id])).has(me.id)).toBe(true);
    await db.cardbitProfile.create({ data: { shop: "cardbit-site", customerId: me.id, hideLooks: ["santa-hat", "winter-scarf"] } });
    const h = await hatHolders(db, [me.id]);
    expect(h.has(me.id)).toBe(false);
    expect(h.noScarf.has(me.id)).toBe(true);
    expect((await hatEarners(db, [me.id])).has(me.id)).toBe(true); // still earned; it comes back when shown again
    expect(scarfField(h, me.id)).toEqual({ noScarf: true });
    await db.cardbitProfile.update({ where: { shop_customerId: { shop: "cardbit-site", customerId: me.id } }, data: { hideLooks: [] } });
    expect((await hatHolders(db, [me.id])).has(me.id)).toBe(true);
  });

  it("is a Limited badge outside the regular Badge Case count", () => {
    expect(LIMITED_BADGES.map((b) => b.id)).toContain(SANTA_HAT.id);
    expect(BADGE_CASE.map((b) => b.id)).not.toContain(SANTA_HAT.id);
    expect(LIMITED_BADGES.find((b) => b.id === SANTA_HAT.id)?.art).toMatch(/winter-santa-hat-2026\.(svg|webp)/);
  });
});
