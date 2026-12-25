// Limited Chases in the list packs (Collector, Chase). Trevor, Dec 25 2026: "Let's do a chase every 2 hours all day,
// focusing mostly on collector pack".
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { postLedger } from "../core/ledger.server";
import { receiveSiteIntake } from "../core/stock.server";
import { confirmAge } from "../../lib/cardbit-age.server";
import { forget } from "../core/memo.server";
import { moneyLines } from "../core/money-watch.server";
import { chaseRoomPts, refreshList } from "../core/pick-list.server";
import { LIST_CHASE_LOCK, retailOf } from "../core/restock.server";
import { listedCopies, readList } from "../store/list-read.server";
import { LIST_RULES, listEvPct } from "../store/pick-list";
import { CATALOG_KEY, storeAction, storeState } from "../store/store.server";
import { LIST_CHASE_MAX_PTS, spotlightTick } from "./spotlight.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const PACKS = ["collector", "prism", "gold", "cobalt"];
const wipe = async () => {
  for (const t of ["siteRequest", "siteOpeningFair", "siteFairSeed", "siteOpening", "sitePrice", "siteCopyEvent", "siteRestock", "siteCopy", "siteIntakeReceipt", "siteLedger", "siteWallet"] as const) await (db[t] as { deleteMany: () => Promise<unknown> }).deleteMany();
  await db.appValue.deleteMany({ where: { OR: [{ key: { startsWith: "cardbit-site:li" } }, { key: { startsWith: "cardbit-site:spotlight:" } }] } });
  await db.cardbitAgeConfirmation.deleteMany({ where: { shop: "cardbit-site" } });
  await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@chase.test" } } });
  await db.sitePack.deleteMany({ where: { id: { in: PACKS } } });
};
let seq = 0;
async function add(values: number[], data: object) {
  for (const v of values) {
    const n = ++seq;
    await receiveSiteIntake(db, { eventKey: `lc:${n}`, quantity: 1, title: `Card ${n} - ${n}/9999`, game: "pokemon", setName: "List Set", number: `${n}/9999`, name: `Card ${n}`, finish: "Holofoil", language: "English", condition: "Near Mint" } as never);
    await db.siteCopy.updateMany({ where: { retailBits: null, ownerId: null }, data: { retailBits: v, ...data } });
  }
}
const spread = (n: number, lo: number, hi: number) => Array.from({ length: n }, (_, i) => Math.round(lo + ((hi - lo) * i) / n));
const START = new Date("2026-12-26T16:00:05Z"), END = new Date("2026-12-26T18:00:05Z");

describe("chase room", () => {
  it("keeps list plus chase within 3 points over the aim, and gives nothing up without one", () => {
    const rule = { size: 300, aimPct: 97 };
    expect(chaseRoomPts(rule, 1500, [])).toBe(0);
    expect(chaseRoomPts(rule, 1500, [5_000])).toBe(0); // under 3 points by itself
    const give = chaseRoomPts(rule, 1500, [35_000]);
    const total = ((97 - give) * 300 + (100 * 35_000) / 1500) / 301;
    expect(give).toBeGreaterThan(4);
    expect(total).toBeCloseTo(100, 6);
  });
});

describe.skipIf(!url)("limited chase in a list pack", () => {
  const size = LIST_RULES.collector.size;
  let slab: string;
  let seeded: Awaited<ReturnType<typeof db.sitePack.findMany>> = []; // the packs the migrations made, put back at the end
  const env = () => ({ ...process.env, SITE_BOX_HUNT: JSON.stringify([{ id: "chase-2026-12-26-test", packId: "collector", copyIds: [slab], startsAt: "2026-12-26T16:00:00.000Z", endsAt: "2026-12-26T18:00:00.000Z", label: "Test Chase", rounds: 1, bar: false }]) });
  /** Runs the clock and returns this chase's own state (built-in events of other days come first in the tick). */
  const tick = async (at: Date) => {
    await spotlightTick(db, at, env());
    const row = await db.appValue.findUnique({ where: { key: "cardbit-site:spotlight:chase-2026-12-26-test-1" } });
    return row ? JSON.parse(row.value) : null;
  };
  const totalEv = async () => listEvPct((await retailOf(db, await listedCopies(db, "collector"))).map((v) => ({ v: v ?? 0 })), 1500)!;
  beforeAll(async () => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
    LIST_RULES.collector.size = 100;
    seeded = await db.sitePack.findMany({ where: { id: { in: PACKS } } });
  });
  beforeEach(async () => {
    await wipe();
    vi.stubEnv("SITE_LIST_PACKS", "collector:on");
    forget(CATALOG_KEY);
    await db.sitePack.createMany({
      data: [
        { id: "collector", title: "Collector Pack", priceBits: 1500, cardsPerPack: 1, active: true, kind: "pack", sortOrder: 1, targetEvPct: 97 },
        { id: "gold", title: "Gold Pack", priceBits: 3500, cardsPerPack: 1, active: true, kind: "pack", sortOrder: 2 },
        { id: "cobalt", title: "Mystery Pack", priceBits: 1000, cardsPerPack: 1, active: true, kind: "pack", sortOrder: 3 },
      ],
    });
    await add([...spread(40, 620, 1100), ...spread(30, 1150, 1690)], { status: "POOLED", packId: "collector" });
    await add([...spread(50, 610, 1140), ...spread(16, 1700, 2290), ...spread(20, 2300, 3900)], { status: "POOLED", packId: "cobalt" });
    await add([...spread(50, 1500, 7900), 9000, 12000, 15000, 21000], { status: "POOLED", packId: "gold" });
    await add([12_000], { status: "DRAFT", kind: "slab", name: "Test Slab" }); // 8 points of a 100-card list
    slab = (await db.siteCopy.findFirstOrThrow({ where: { kind: "slab" } })).id;
    await refreshList(db, "collector", { now: new Date("2026-12-26T15:50:00Z") });
  }, 60_000);
  afterAll(async () => {
    LIST_RULES.collector.size = size;
    vi.unstubAllEnvs();
    await wipe();
    for (const p of seeded) await db.sitePack.create({ data: p as never });
    await db.$disconnect();
  });
  const buyer = async (email: string, bits = 1_000_000) => {
    const c = await db.siteCustomer.create({ data: { email } });
    await postLedger(db, { customerId: c.id, delta: bits, kind: "ADJUST", idempotencyKey: `seed:${c.id}` });
    await confirmAge(db, "cardbit-site", c.id, "signup");
    return c;
  };

  it("goes in on time, the list makes room, and everything is back when its time is up", async () => {
    const before = await totalEv();
    expect(await tick(new Date("2026-12-26T15:59:00Z"))).toBeNull();
    const s = await tick(START);
    expect(s).toMatchObject({ status: "LIVE", packId: "collector", fromDraft: true });
    const copy = await db.siteCopy.findUniqueOrThrow({ where: { id: slab } });
    expect(copy).toMatchObject({ status: "POOLED", packId: "collector", restockId: LIST_CHASE_LOCK + "chase-2026-12-26-test-1" });
    const drawn = await listedCopies(db, "collector");
    expect(drawn.map((c) => c.id)).toContain(slab);
    expect(drawn).toHaveLength(101);
    // Only the cards needed to make room change.
    const room = await db.siteRestock.findFirstOrThrow({ where: { packId: "list:collector", version: 2 } });
    expect((room.addIds as string[]).length).toBeGreaterThan(0);
    expect((room.addIds as string[]).length).toBeLessThan(30);
    // Without room this would be about 8 points over the list's EV.
    const during = await totalEv();
    expect(during).toBeGreaterThan(before);
    expect(during).toBeLessThan(97 + 3 + 1.6);

    forget(CATALOG_KEY);
    const view = (await storeState(db, await buyer("view@chase.test"))).packs.find((p) => p.id === "collector")!;
    expect(view.cardIds).toContain(slab);
    expect(view.remaining).toBe(101);
    expect(view.restocking).toBe(false);
    // No money alert while it's in.
    expect((await moneyLines(db, START)).filter((l) => l.key.includes("collector"))).toEqual([]);

    // The automatic runs leave it alone, and the clock has nothing more to do.
    expect(await refreshList(db, "collector", { now: START })).toBeNull();
    expect(await tick(END)).toMatchObject({ status: "ENDED" });
    expect(await db.siteCopy.findUniqueOrThrow({ where: { id: slab } })).toMatchObject({ status: "DRAFT", packId: null, restockId: null });
    expect(await listedCopies(db, "collector")).toHaveLength(100);
    expect(Math.abs((await totalEv()) - 97)).toBeLessThan(1.6);
  }, 60_000);

  it("can be pulled by a paid pack, is marked found, and the list goes back to normal", async () => {
    await tick(START);
    // Leave only a few cards beside it so a few openings are sure to pull it.
    const keep = (await listedCopies(db, "collector")).filter((c) => c.id !== slab).slice(0, 5).map((c) => c.id);
    const list = (await readList(db, "collector"))!;
    await db.siteCopy.updateMany({ where: { id: { in: list.ids.filter((id) => !keep.includes(id)) } }, data: { status: "DRAFT", packId: null } });
    const c = await buyer("pull@chase.test");
    let mine = 0;
    for (let i = 0; i < 6 && !mine; i++) {
      forget(CATALOG_KEY);
      await storeAction(db, c, { action: "open", requestId: randomUUID(), id: "collector" });
      mine = await db.siteCopy.count({ where: { id: slab, ownerId: c.id, status: "VAULTED" } });
    }
    expect(mine).toBe(1);
    expect(await tick(new Date("2026-12-26T17:00:00Z"))).toMatchObject({ status: "FOUND", foundBy: c.id });
    expect((await listedCopies(db, "collector")).some((x) => x.id === slab)).toBe(false);
  }, 60_000);

  it("works in a list pack whose own pool is empty", async () => {
    await db.siteCopy.updateMany({ where: { packId: "collector" }, data: { packId: "cobalt" } });
    expect(await tick(START)).toMatchObject({ status: "LIVE" });
    expect((await listedCopies(db, "collector")).some((x) => x.id === slab)).toBe(true);
    expect(await totalEv()).toBeLessThan(97 + 3 + 1.6);
  }, 60_000);

  it("waits while the pack isn't selling from its list, and refuses one that would strip the list", async () => {
    vi.stubEnv("SITE_LIST_PACKS", "collector:staff");
    expect(await tick(START)).toBeNull();
    expect(await db.siteCopy.findUniqueOrThrow({ where: { id: slab } })).toMatchObject({ status: "DRAFT", restockId: null });
    vi.stubEnv("SITE_LIST_PACKS", "collector:on");
    await db.siteCopy.update({ where: { id: slab }, data: { retailBits: 1500 * (LIST_CHASE_MAX_PTS + 1) } });
    expect(await tick(START)).toMatchObject({ status: "SKIPPED" });
    expect(await db.siteCopy.findUniqueOrThrow({ where: { id: slab } })).toMatchObject({ status: "DRAFT", restockId: null });
  }, 60_000);
});
