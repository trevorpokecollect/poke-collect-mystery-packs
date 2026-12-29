import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { giveMidnight, lockParty, oneIn, partyConfig, partyTick, partyView, popperForOpening, poppersFor, reversePopperForOpening, TABLE, type Rand } from "./party-poppers.server";
import { stockingFreeReady } from "./stocking.server";
import { addPrizeCopies } from "./giveaway-prizes.server";
import { priceKey } from "../core/stock.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const MIN = 60_000, HR = 60 * MIN;

describe("party popper settings", () => {
  it("adds up to 100 and shows the real odds", () => {
    expect(TABLE.reduce((n, [, w]) => n + w, 0)).toBe(100);
    expect([oneIn(200_000, 1000), oneIn(200_000, 6500)]).toEqual([200, 31]);
  });
  it("turns off on a bad setting", () => {
    const ok = { id: "nye-1", startsAt: "2026-12-31T22:00:00Z", endsAt: "2027-01-01T06:00:00Z", big: { bitsPer: 200000, prizes: [{ at: "2027-01-01T00:00:00Z", copyId: "aaaaaaaa" }] }, sealed: { bitsPer: 100000, copyIds: ["bbbbbbbb"] } };
    const read = (o: object | string) => partyConfig({ SITE_NYE: typeof o === "string" ? o : JSON.stringify(o) } as unknown as NodeJS.ProcessEnv);
    expect(read(ok)?.big.prizes.length).toBe(1);
    expect(read({ ...ok, big: { bitsPer: 200000, prizes: [{ ...ok.big.prizes[0], name: " Mew ex, PSA 10 " }] } })?.big.prizes[0].name).toBe("Mew ex, PSA 10");
    expect(read("{bad")).toBeNull();
    expect(read({ ...ok, endsAt: ok.startsAt })).toBeNull();
    expect(read({ ...ok, big: { bitsPer: 200000, prizes: [{ at: "2027-01-01T07:00:00Z", copyId: "aaaaaaaa" }] } })).toBeNull(); // after the end
    expect(read({ ...ok, sealed: { bitsPer: 100000, copyIds: ["aaaaaaaa"] } })).toBeNull(); // the same copy twice
  });
});

describe.skipIf(!url)("party poppers", () => {
  let a = "", b = "", staff = "", n = 0, start = new Date(), end = new Date(), env = {} as NodeJS.ProcessEnv;
  const LOSE: Rand = { big: 999_999, sealed: 999_999, free: 999_999 };
  const copy = async (kind: string, extra: Record<string, unknown> = {}) => {
    n++;
    const k = priceKey("nye-pk-" + n, "PSA 10");
    await db.sitePrice.upsert({ where: { printingKey: k }, create: { printingKey: k, retailBits: 9000, buybackBits: 7000 }, update: {} });
    return db.siteCopy.create({ data: { receiptKey: "nye-t:" + n, printingKey: "nye-pk-" + n, title: `${kind} ${n}`, game: "pokemon", setName: "Set", number: "1", name: `${kind} ${n}`, finish: "Holofoil", language: "English", condition: "PSA 10", lookKey: "nye" + n, faceKey: "nye" + n, kind, status: "DRAFT", ...extra } as never });
  };
  const set = (big: { id: string }[], sealed: { id: string }[] = [], hours = [0, 1, 2]) => {
    env = { ...process.env, SITE_NYE: JSON.stringify({ id: "nye-test", startsAt: start.toISOString(), endsAt: end.toISOString(), big: { bitsPer: 200_000, prizes: big.map((c, i) => ({ at: new Date(start.getTime() + hours[i] * HR).toISOString(), copyId: c.id })) }, sealed: { bitsPer: 100_000, copyIds: sealed.map((c) => c.id) } }) } as NodeJS.ProcessEnv;
    return partyConfig(env)!;
  };
  const opening = (customerId = a, at = new Date(start.getTime() + MIN), extra = {}) => db.siteOpening.create({ data: { customerId, packId: "nye-pack", priceBits: 1000, sealed: false, createdAt: at, ...extra } });
  const roll = (customerId: string, openingId: string, rand: Rand = LOSE, at = new Date(start.getTime() + MIN)) => db.$transaction((tx) => popperForOpening(tx, customerId, openingId, { priceBits: 1000 }, at, env, rand));
  const pay = (customerId: string) => db.siteTopup.create({ data: { customerId, status: "CREDITED", kind: "TOPUP", cents: 1000, baseBits: 1000, bonusBits: 0, billingState: "AL", billingZip: "35758" } as never });

  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    process.env.CARDBIT_SITE = process.env.CARDBIT_SPARKS = "on";
    start = new Date(Date.now() - 2 * HR); end = new Date(Date.now() + 2 * HR);
    const mk = async (email: string) => (await db.siteCustomer.upsert({ where: { email }, update: { frozenAt: null, closedAt: null }, create: { email } })).id;
    [a, b, staff] = [await mk("nye-a@example.com"), await mk("nye-b@example.com"), await mk("nye-staff@cardbit.com")];
    const who = { in: [a, b, staff] };
    await db.appValue.deleteMany({ where: { OR: [{ key: { startsWith: "nye:" } }, { key: { startsWith: "stocking" } }] } });
    const ids = (await db.siteCopy.findMany({ where: { receiptKey: { startsWith: "nye-t:" } }, select: { id: true } })).map((c) => c.id);
    await db.siteGiveawayPrize.deleteMany({ where: { theme: "nye-test" } });
    await db.siteCopyEvent.deleteMany({ where: { copyId: { in: ids } } });
    await db.siteCopy.deleteMany({ where: { id: { in: ids } } });
    await db.siteOpening.deleteMany({ where: { customerId: who } });
    await db.siteTopup.deleteMany({ where: { customerId: who } });
    await db.sitePack.upsert({ where: { id: "nye-pack" }, update: {}, create: { id: "nye-pack", title: "Test", priceBits: 1000, cardsPerPack: 1 } as never });
  });
  afterAll(() => db.$disconnect());

  it("holds free copies only, and takes a prize off the giveaway desk's list", async () => {
    const free = await copy("slab"), aside = await copy("slab"), pooled = await copy("slab", { status: "POOLED" }), s1 = await copy("sealed"), sold = await copy("sealed", { status: "VAULTED", ownerId: b });
    await addPrizeCopies(db, "test", { copyIds: [aside.id], theme: "nye-test", pinnedDay: "2030-01-01" });
    const c = set([free, aside, pooled], [s1, sold]);
    const s = await lockParty(db, c);
    expect([s.locked.sort(), s.sealed]).toEqual([[free.id, aside.id].sort(), 1]);
    expect(await db.siteCopy.count({ where: { id: { in: [free.id, aside.id] }, status: "DRAFT", restockId: "nye:nye-test:big" } })).toBe(2);
    expect(await db.siteGiveawayPrize.count({ where: { theme: "nye-test", removedAt: null } })).toBe(0);
    expect(await lockParty(db, c)).toEqual(s); // again changes nothing
    expect((await partyView(db, new Date(), false, env))?.prizes.map((p) => p.state)).toEqual(["in", "in"]); // the pooled one is never shown
  });

  it("gives each big prize once, oldest first, never before its hour, and keeps an unfound one in", async () => {
    const [p1, p2, p3] = [await copy("slab"), await copy("slab"), await copy("slab")];
    await lockParty(db, set([p1, p2, p3], [], [0, 1, 3]));
    const at = new Date(start.getTime() + 1.5 * HR), got: string[] = [];
    for (const who of [a, b, a]) {
      const o = await opening(who), r = await roll(who, o.id, { ...LOSE, big: 0, table: 0 }, at);
      expect(await roll(who, o.id, { ...LOSE, table: 99 }, at)).toEqual(r); // a replay never rolls again
      expect((await poppersFor(db, [o.id], env)).get(o.id)).toEqual(r);
      got.push(r!.kind + ":" + (r!.title ?? ""));
    }
    expect(got).toEqual(["big:" + p1.title + ", PSA 10", "big:" + p2.title + ", PSA 10", "sparks:"]); // the third prize's hour hasn't come
    expect((await db.siteCopy.findUnique({ where: { id: p1.id } }))).toMatchObject({ status: "VAULTED", ownerId: a, restockId: null });
    const v = await partyView(db, at, false, env);
    expect(v?.prizes.map((p) => p.state)).toEqual(["found", "found", "next"]);
    expect(v?.prizes[0].by).toBeTruthy();
  });

  it("two openings at the same moment can't win the same prize", async () => {
    const p = await copy("slab");
    await lockParty(db, set([p]));
    const os = await Promise.all([a, b].map((x) => opening(x)));
    const r = await Promise.all(os.map((o, i) => roll([a, b][i], o.id, { ...LOSE, big: 0, table: 0 })));
    expect(r.map((x) => x!.kind).sort()).toEqual(["big", "sparks"]);
  });

  it("pays the smaller prizes, and a sealed pack only while there are some", async () => {
    const s1 = await copy("sealed");
    await lockParty(db, set([], [s1]));
    const kinds: string[] = [];
    for (const rand of [{ ...LOSE, sealed: 0 }, { ...LOSE, sealed: 0, table: 70 }, { ...LOSE, table: 95 }, { ...LOSE, free: 0 }]) {
      const o = await opening();
      const r = await roll(a, o.id, rand);
      kinds.push(r!.kind + ":" + r!.amount);
    }
    expect(kinds).toEqual(["sealed:1", "bits:50", "bits_big:200", "free_pack:1"]);
    expect(await stockingFreeReady(db, a)).toMatchObject({ source: "popper", left: 1 });
    expect(await roll(a, (await opening()).id, LOSE, new Date(end.getTime() + 1))).toBeNull(); // over
  });

  it("never gives staff a real prize", async () => {
    const p = await copy("slab"), s1 = await copy("sealed");
    await lockParty(db, set([p], [s1]));
    expect(await roll(staff, (await opening(staff)).id, { big: 0 })).toMatchObject({ kind: "big", preview: true });
    expect(await roll(staff, (await opening(staff)).id, { ...LOSE, sealed: 0 })).toMatchObject({ kind: "sealed", preview: true });
    expect(await db.siteCopy.count({ where: { id: { in: [p.id, s1.id] }, ownerId: null } })).toBe(2);
  });

  it("a reversed pack gives its big prize back, and it goes in again", async () => {
    const p = await copy("slab");
    await lockParty(db, set([p]));
    const o = await opening();
    await roll(a, o.id, { big: 0 });
    await db.$transaction((tx) => reversePopperForOpening(tx, o.id, a, "test", new Date(), env));
    expect((await partyView(db, new Date(), false, env))?.prizes[0].state).toBe("in");
    expect(await roll(b, (await opening(b)).id, { big: 0 })).toMatchObject({ kind: "big" });
  });

  it("midnight: only accounts that have paid and opened a paid pack tonight, once each", async () => {
    const left = await copy("slab"), s1 = await copy("sealed"), c = set([left], [s1]);
    await lockParty(db, c);
    const after = new Date(end.getTime() + 1000);
    for (const who of [a, b]) await roll(who, (await opening(who)).id, { ...LOSE, table: 0 });
    await opening(staff); // opened without a popper, like a Gift Pack from a friend
    await pay(a); await pay(staff);
    expect(await giveMidnight(db, a, new Date(), env)).toBe("closed"); // before midnight
    expect(await giveMidnight(db, b, after, env)).toBe("not_paid");
    expect(await giveMidnight(db, staff, after, env)).toBe("no_pack");
    expect(await Promise.all([giveMidnight(db, a, after, env), giveMidnight(db, a, after, env)])).toEqual(["given", "given"]);
    await partyTick(db, after, env); // the clock changes nothing for a, and still gives b nothing
    expect(await stockingFreeReady(db, a)).toMatchObject({ source: "midnight", left: 1 });
    expect(await stockingFreeReady(db, b)).toBeNull();
    // What wasn't found is back in Drafts.
    expect(await db.siteCopy.count({ where: { id: { in: [left.id, s1.id] }, status: "DRAFT", restockId: null } })).toBe(2);
    await pay(b); // bought after midnight: the clock's next run includes them
    await partyTick(db, after, env);
    expect(await stockingFreeReady(db, b)).toMatchObject({ source: "midnight" });
  });
});
