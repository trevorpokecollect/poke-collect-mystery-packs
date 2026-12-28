// Dec 28 2026: a run of one-sided trades with many different people waits for staff.
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { confirmAge } from "../../../lib/cardbit-age.server";
import { SITE_SHOP } from "../../rewards/rewards.server";
import { aheadIn, tradeCheck, tradeCheckRule } from "./trade-check.server";
import { acceptTrade, closeTrade, staffDecideTrade, staffTrades, tradesView } from "./trades.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const RULE = "3|2|10"; // test numbers, not the live ones
const env = (mode: string, extra = {}) => ({ SITE_TRADE_CHECK: mode, SITE_TRADE_CHECK_RULE: RULE, ...extra }) as NodeJS.ProcessEnv;
const sides = (from: number, to: number) => ({ fromId: "a", toId: "b", fromCopyIds: Array(from).fill("x"), toCopyIds: Array(to).fill("y") });

describe("trade check rule", () => {
  it("reads the setting and stays off without a good one", () => {
    expect(tradeCheckRule(env("on"))).toEqual({ ratio: 3, people: 2, days: 10 });
    for (const bad of ["", "3|2", "1|2|10", "3|0|10", "x|2|10"]) expect(tradeCheckRule({ SITE_TRADE_CHECK_RULE: bad } as NodeJS.ProcessEnv)).toBeNull();
  });
  it("sees who comes out ahead, whoever sent the offer", () => {
    expect(aheadIn(sides(1, 3), 3)).toMatchObject({ gains: "a", from: "b" });
    expect(aheadIn(sides(3, 1), 3)).toMatchObject({ gains: "b", from: "a" });
    expect(aheadIn(sides(2, 3), 3)).toBeNull();
  });
});

describe.skipIf(!url)("one-sided trades wait for staff", () => {
  type V = { id: string; email: string; frozenAt: Date | null };
  let n = 0, hub: V, others: V[];
  const wipe = async () => {
    const ids = (await db.siteCustomer.findMany({ where: { email: { endsWith: "@tradecheck.test" } }, select: { id: true } })).map((x) => x.id);
    const copies = (await db.siteCopy.findMany({ where: { receiptKey: { startsWith: "tck-" } }, select: { id: true } })).map((x) => x.id);
    await db.siteTrade.deleteMany({ where: { OR: [{ fromId: { in: ids } }, { toId: { in: ids } }] } });
    await db.siteFriend.deleteMany({ where: { OR: [{ aId: { in: ids } }, { bId: { in: ids } }] } });
    await db.siteNotice.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteCopyEvent.deleteMany({ where: { copyId: { in: copies } } });
    await db.siteCopy.deleteMany({ where: { id: { in: copies } } });
    await db.cardbitAgeConfirmation.deleteMany({ where: { shop: SITE_SHOP, customerId: { in: ids } } });
    await db.siteCustomer.deleteMany({ where: { id: { in: ids } } });
  };
  const person = async (): Promise<V> => {
    const email = `p${++n}@tradecheck.test`;
    const c = await db.siteCustomer.create({ data: { email, username: `Tck${n}`, usernameKey: `tck${n}` } });
    await confirmAge(db, SITE_SHOP, c.id, "prompt");
    return { id: c.id, email, frozenAt: null };
  };
  const cards = (ownerId: string, k: number) =>
    Promise.all(Array.from({ length: k }, async () => {
      const id = `tck-${++n}-${Date.now()}`;
      await db.siteCopy.create({ data: { id, receiptKey: id, printingKey: id, title: id, game: "pokemon", setName: "Check Set", number: "1", name: "Eevee", finish: "Holofoil", language: "English", condition: "NM", lookKey: id, faceKey: id, status: "VAULTED", ownerId } });
      return id;
    }));
  /** `from` offers `give` cards for `get` of `to`'s; to accepts. */
  const offer = async (from: V, to: V, give: number, get: number) => {
    const f = (await db.siteFriend.findFirst({ where: { OR: [{ aId: from.id, bId: to.id }, { aId: to.id, bId: from.id }] } })) ??
      (await db.siteFriend.create({ data: { aId: from.id, bId: to.id, status: "accepted", requesterId: from.id } }));
    return db.siteTrade.create({ data: { fromId: from.id, toId: to.id, friendId: f.id, fromCopyIds: await cards(from.id, give), toCopyIds: await cards(to.id, get), requestKey: `tck-${++n}-${Date.now()}`, expiresAt: new Date(Date.now() + 1e7) } });
  };
  const run = async (from: V, to: V, give: number, get: number, e = env("on")) => {
    const t = await offer(from, to, give, get);
    return { t, r: await acceptTrade(db, to, t.id, { env: e }) };
  };
  const owners = async (ids: string[]) => new Set((await db.siteCopy.findMany({ where: { id: { in: ids } } })).map((c) => c.ownerId));

  beforeAll(() => {
    Object.assign(process.env, { CARDBIT_SITE: "on", SITE_FRIEND_TRADE_PAID: "off" });
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await wipe();
    hub = await person();
    others = [await person(), await person(), await person(), await person()];
  });
  afterAll(async () => {
    await wipe();
    await db.$disconnect();
  });

  it("holds the trade past the limit, moves nothing, and staff approval swaps the cards", async () => {
    expect((await run(hub, others[0], 1, 3)).r.status).toBe("completed");
    expect((await run(others[1], hub, 3, 1)).r.status).toBe("completed"); // offered the other way round
    const { t, r } = await run(hub, others[2], 1, 4);
    expect(r).toEqual({ status: "review", replay: false });
    expect(await acceptTrade(db, others[2], t.id, { env: env("on") })).toEqual({ status: "review", replay: true });
    expect(await owners(t.toCopyIds)).toEqual(new Set([others[2].id]));
    for (const v of [hub, others[2]]) {
      const view = await tradesView(db, v);
      expect(view.outgoing).toMatchObject([{ id: t.id, status: "review", label: "Being Checked" }]);
      expect(JSON.stringify(view)).not.toContain("One-sided"); // customers never see why
    }
    expect((await staffTrades(db, { status: "review" })).map((x) => x.id)).toContain(t.id);
    expect(await staffDecideTrade(db, "s@cardbit.test", t.id, "approve")).toEqual({ status: "completed" });
    expect(await owners(t.toCopyIds)).toEqual(new Set([hub.id]));
    expect(await owners(t.fromCopyIds)).toEqual(new Set([others[2].id]));
    await expect(staffDecideTrade(db, "s@cardbit.test", t.id, "decline")).rejects.toThrow(/any more/);
  });

  it("never holds even trades, the giving side's own trades, or repeat trades with the same friends", async () => {
    for (let i = 0; i < 3; i++) for (const o of others.slice(0, 2)) expect((await run(hub, o, 1, 3)).r.status).toBe("completed");
    for (const o of others) expect((await run(hub, o, 2, 3)).r.status).toBe("completed"); // not lopsided enough
    for (const o of others) expect((await run(o, others[0] === o ? others[1] : others[0], 1, 1)).r.status).toBe("completed");
    for (const o of others.slice(2)) expect((await run(hub, o, 3, 1)).r.status).toBe("completed"); // hub is the generous one
    await db.siteTrade.updateMany({ where: { fromId: hub.id }, data: { decidedAt: new Date(Date.now() - 11 * 86_400_000) } });
    expect((await run(hub, others[3], 1, 3)).r.status).toBe("completed"); // older trades drop out
  });

  it("counts trades already waiting, so accepting several at once doesn't slip past", async () => {
    const ts = await Promise.all(others.map((o) => offer(hub, o, 1, 3)));
    const rs = await Promise.all(ts.map((t, i) => acceptTrade(db, others[i], t.id, { env: env("on") })));
    expect(rs.map((r) => r.status).sort()).toEqual(["completed", "completed", "review", "review"]);
  });

  it("either side can cancel, staff can decline, and a card that left the vault can't be approved", async () => {
    for (const o of others.slice(0, 2)) await run(hub, o, 1, 3);
    const a = await run(hub, others[2], 1, 3);
    expect(await closeTrade(db, others[2], a.t.id, "cancel")).toEqual({ status: "cancelled" });
    await expect(staffDecideTrade(db, "s", a.t.id, "approve")).rejects.toThrow();
    const b = await run(hub, others[2], 1, 3);
    expect(await staffDecideTrade(db, "s", b.t.id, "decline", "looks linked")).toEqual({ status: "declined" });
    expect(await owners(b.t.toCopyIds)).toEqual(new Set([others[2].id]));
    const c = await run(hub, others[3], 1, 3);
    await db.siteCopy.update({ where: { id: c.t.toCopyIds[0] }, data: { status: "SHIP_LOCKED" } });
    await expect(staffDecideTrade(db, "s", c.t.id, "approve")).rejects.toThrow(/no longer available/);
    expect(await owners(c.t.fromCopyIds)).toEqual(new Set([hub.id])); // nothing moved
    expect(await db.siteNotice.count({ where: { customerId: hub.id, title: "Trade Not Approved" } })).toBe(1);
  });

  it("is off by default, and the staff preview touches staff accounts only", async () => {
    for (const o of others) expect((await run(hub, o, 1, 3, env("off"))).r.status).toBe("completed");
    const t = await offer(hub, others[0], 1, 3);
    expect(await tradeCheck(db, t, {} as NodeJS.ProcessEnv)).toBeNull();
    expect(await tradeCheck(db, t, env("on", { SITE_TRADE_CHECK_RULE: "" }))).toBeNull();
    expect(await tradeCheck(db, t, env("staff"))).toBeNull();
    expect(await tradeCheck(db, t, env("staff", { SITE_STAFF_EMAILS: hub.email }))).toMatch(/Staff preview/);
    expect(await tradeCheck(db, t, env("staff", { SITE_STAFF_EMAILS: others[0].email }))).toBeNull(); // the giving side
  });
});
