// The Monday Madness box from Drafts to a customer's Vault and back (Trevor, Dec 27 2026).
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { confirmAge } from "../../lib/cardbit-age.server";
import { listedCopies, readList } from "../store/list-read.server";
import { CATALOG_KEY, recentPulls, storeAction, storeState } from "../store/store.server";
import { postLedger } from "./ledger.server";
import { MADNESS_ID, madnessAnnounced } from "./madness";
import { runMadness } from "./madness.server";
import { forget } from "./memo.server";
import { refreshList } from "./pick-list.server";
import { priceKey } from "./stock.server";
import { floorDraw } from "../play/fair.server";
import { LIST_RULES } from "../store/pick-list";
import { addPrizeCopies } from "../promos/giveaway-prizes.server";
import { exactEvPct, planListReturn, retailOf, stagedRestocks, stageRestock } from "./restock.server";
import { reservedCopyIds } from "../engage/spotlight.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const MONDAY = new Date("2026-12-28T22:00:30Z"); // 4:00:30 PM CT
const PREP = new Date("2026-12-28T12:00:00Z");
const TUESDAY = new Date("2026-12-29T06:00:30Z");
let n = 0;
const row = (retail: number, extra: Partial<Prisma.SiteCopyUncheckedCreateInput> = {}): Prisma.SiteCopyUncheckedCreateInput => {
  const k = extra.printingKey ?? `mad-${++n}`, id = `mad-copy-${String(++n).padStart(6, "0")}`;
  return { id, receiptKey: id, printingKey: k, title: `Item ${k}`, game: "pokemon", setName: "Test Set", number: `${n}/200`, name: `Item ${k}`, finish: "Holofoil", language: "English", condition: "Near Mint", lookKey: k, faceKey: k, status: "POOLED", retailBits: retail, image: "https://example.test/c.jpg", ...extra };
};
const many = (count: number, products: number, lo: number, hi: number, key: string, extra: Partial<Prisma.SiteCopyUncheckedCreateInput>) =>
  Array.from({ length: count }, (_, i) => { const p = i % products; return row(Math.round(lo + ((hi - lo) * p) / products), { ...extra, printingKey: `${key}-${p}` }); });
const booster = { kind: "sealed", sealedType: "Booster Pack", condition: "Unopened", packId: "booster-box" };
const wipe = async () => {
  await db.siteRequest.deleteMany(); await db.siteOpeningFair.deleteMany(); await db.siteFairSeed.deleteMany(); await db.siteOpening.deleteMany(); await db.sitePrice.deleteMany();
  await db.siteCopyEvent.deleteMany(); await db.siteRestock.deleteMany(); await db.siteCopy.deleteMany(); await db.siteLedger.deleteMany(); await db.siteWallet.deleteMany();
  await db.siteEvent.deleteMany({ where: { kind: "slab_invasion" } });
  await db.appValue.deleteMany({ where: { key: { startsWith: "cardbit-site:" } } });
  await db.cardbitAgeConfirmation.deleteMany({ where: { shop: "cardbit-site" } });
  await db.siteCustomer.deleteMany({ where: { OR: [{ email: { endsWith: "@madness.test" } }, { email: { endsWith: "@cardbit.com" } }] } });
  await db.sitePack.updateMany({ data: { active: false, limitedUntil: null, limitedEnds: false } });
};
const buyer = async (email: string, bits = 1_000_000) => {
  const c = await db.siteCustomer.create({ data: { email } });
  await postLedger(db, { customerId: c.id, delta: bits, kind: "ADJUST", idempotencyKey: `seed:${c.id}` });
  await confirmAge(db, "cardbit-site", c.id, "signup");
  return c;
};
const pack = () => db.sitePack.findUniqueOrThrow({ where: { id: MADNESS_ID } });

describe.skipIf(!url)("Monday Madness box", () => {
  beforeAll(async () => { execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" }); packs = await db.sitePack.findMany(); }, 120_000);
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: PREP });
    vi.stubEnv("SITE_MADNESS", "on"); vi.stubEnv("SITE_MADNESS_FROM", "2026-12-28T16:00:00-06:00"); vi.stubEnv("SITE_MADNESS_PREP_H", "16");
    vi.stubEnv("SITE_LIST_PACKS", ""); vi.stubEnv("SITE_BLEND_PACKS", "");
    await wipe();
    forget(CATALOG_KEY);
    // Other suites on the same database remove some packs, so these are made again when missing.
    const home = async (id: string, create: { title: string; cardsPerPack: number; style?: string; itemKinds?: string[]; maxJapanese?: number }, data: { priceBits: number; topTierMin: number; targetEvPct?: number; autoDrafts?: boolean }) =>
      db.sitePack.upsert({ where: { id }, create: { id, ...create, ...data, active: true }, update: { ...data, active: true, staffTest: false } });
    await home("cobalt", { title: "Mystery Pack", cardsPerPack: 1 }, { priceBits: 1000, targetEvPct: 97, autoDrafts: true, topTierMin: 8000 });
    await home("booster-box", { title: "Booster Mystery Box", cardsPerPack: 5, style: "box", itemKinds: ["booster"], maxJapanese: 3 }, { priceBits: 4000, topTierMin: 4500 });
    await db.siteCopy.createMany({ data: [
      ...many(500, 8, 312, 390, "jp-pack", { ...booster, language: "Japanese" }), ...many(300, 5, 695, 1200, "en-pack", booster), ...many(8, 8, 4600, 9000, "big-pack", booster),
      ...many(180, 150, 300, 499, "cheap", { packId: "cobalt" }), ...many(200, 190, 500, 1249, "mid", { packId: "cobalt" }), ...many(40, 40, 1300, 7900, "hit", { packId: "cobalt" }),
      row(9000, { packId: "cobalt" }), ...many(100, 90, 40, 290, "low", { packId: "cobalt" }),
      ...many(40, 40, 1260, 1990, "slab-s", { kind: "slab", status: "DRAFT", condition: "PSA 9", videoReadyAt: new Date() }), ...many(6, 6, 2100, 4900, "slab-m", { kind: "slab", status: "DRAFT", condition: "PSA 10", videoReadyAt: new Date() }),
      row(12_000, { kind: "slab", status: "DRAFT", condition: "PSA 10", videoReadyAt: new Date() }), row(30_000, { kind: "slab", status: "DRAFT", condition: "PSA 10", videoReadyAt: new Date() }), row(28_000, { name: "Lugia Legend (Top)", kind: "slab", status: "DRAFT", condition: "PSA 10", videoReadyAt: new Date() }), row(60_000, { kind: "slab", status: "DRAFT", condition: "PSA 10", videoReadyAt: new Date() }),
    ] });
  }, 60_000);
  // Leaves the packs as it found them: other suites share the database.
  let packs: Awaited<ReturnType<typeof db.sitePack.findMany>> = [];
  afterAll(async () => {
    vi.useRealTimers(); vi.unstubAllEnvs();
    if (url) {
      await wipe();
      await db.sitePack.deleteMany({ where: { id: { notIn: packs.map((p) => p.id) } } });
      for (const { id, ...p } of packs) await db.sitePack.update({ where: { id }, data: p as Prisma.SitePackUncheckedUpdateInput });
    }
    await db.$disconnect();
  });

  it("fills before it opens, for staff only; opens by itself on Monday; ends by itself with the slabs back in Drafts", async () => {
    const r = await runMadness(db, PREP);
    expect(r).toMatchObject({ mode: "staff" });
    expect(r.itemsIn).toBeGreaterThan(15);
    const run = await refreshList(db, MADNESS_ID, { now: PREP });
    expect(run!.evPct!).toBeGreaterThan(100); expect(run!.evPct!).toBeLessThan(104);
    const list = await listedCopies(db, MADNESS_ID), p = await pack();
    expect(new Set(list.map((c) => c.kind))).toEqual(new Set(["card", "slab", "sealed"]));
    expect(exactEvPct(p, list, (await retailOf(db, list)).map((v) => v ?? 0))!).toBeCloseTo(run!.evPct!, 1);
    // Every item is worth at least $1; no home pack's own Mythic, nothing over the top limits.
    expect(Math.min(...list.map((c) => c.retailBits!))).toBeGreaterThanOrEqual(100);
    expect(p.minBoxBits).toBe(LIST_RULES[MADNESS_ID].mix!.minBox);
    expect(list.some((c) => c.packId === "cobalt" && c.retailBits! >= 8000)).toBe(false);
    expect(list.some((c) => c.kind === "sealed" && c.retailBits! >= 4500)).toBe(false);
    expect(await db.siteCopy.count({ where: { kind: "slab", retailBits: 60_000, status: "DRAFT" } })).toBe(1);
    // Half of a two-card LEGEND is never a Mythic, slabbed or not.
    expect(await db.siteCopy.count({ where: { name: "Lugia Legend (Top)", status: "DRAFT" } })).toBe(1);
    // Singles and booster packs never leave their own packs.
    expect(list.filter((c) => c.kind !== "slab").every((c) => c.packId === "cobalt" || c.packId === "booster-box")).toBe(true);

    const staff = await buyer("trevor@cardbit.com"), customer = await buyer("a@madness.test");
    expect((await storeState(db, customer)).packs.some((x) => x.id === MADNESS_ID)).toBe(false);
    const seen = (await storeState(db, staff)).packs.find((x) => x.id === MADNESS_ID)!;
    expect(seen).toMatchObject({ staffTest: true, style: "box", boosterOnly: false, cardsPerPack: 5, maxJapanese: 3, minBoxBits: 1225, itemKinds: ["card", "slab", "sealed"], limited: { label: "Mystery Box" } });
    await expect(storeAction(db, customer, { action: "open", requestId: randomUUID(), id: MADNESS_ID })).rejects.toMatchObject({ code: "not_found" });

    vi.setSystemTime(MONDAY); forget(CATALOG_KEY);
    expect(await runMadness(db, MONDAY)).toMatchObject({ mode: "on", opened: "2026-12-28" });
    expect(await runMadness(db, MONDAY)).toEqual({ mode: "on" });
    const view = (await storeState(db, customer)).packs.find((x) => x.id === MADNESS_ID)!;
    expect(view).toMatchObject({ staffTest: false, priceBits: 3500, limited: { label: "Mystery Box", until: "2026-12-29T06:00:00.000Z" } });
    expect(view.kindChance.slab).toBeGreaterThan(0.12); expect(view.kindChance.slab).toBeLessThan(0.45);
    expect(view.cards.reduce((s, c) => s + c.chanceInPack, 0)).toBeCloseTo(5, 5);

    // Boxes: five different items, at most three Japanese, the list's version on the record.
    const version = (await readList(db, MADNESS_ID))!.version;
    const res = (await storeAction(db, customer, { action: "open-many", requestId: randomUUID(), id: MADNESS_ID, quantity: 10, amount: 35_000 })) as { openingIds: string[] };
    for (const id of res.openingIds) {
      const got = await db.siteCopy.findMany({ where: { openingId: id } });
      expect(got).toHaveLength(5);
      expect(new Set(got.map((c) => c.printingKey)).size).toBe(5);
      expect(got.filter((c) => c.language === "Japanese").length).toBeLessThanOrEqual(3);
      expect(got.every((c) => c.ownerId === customer.id && c.status === "VAULTED" && c.packId === null && c.pulledTier && c.retailBits! >= 100)).toBe(true);
      expect(got.reduce((t, c) => t + c.retailBits!, 0)).toBeGreaterThanOrEqual(1225);
      const fair = await db.siteOpeningFair.findUniqueOrThrow({ where: { openingId: id } });
      expect(fair.drawRule).toBe(4);
      expect(fair.poolVersions).toContainEqual({ packId: `list:${MADNESS_ID}`, version });
    }
    const again = await refreshList(db, MADNESS_ID, { now: new Date(MONDAY.getTime() + 60_000) });
    expect(again).toMatchObject({ version: version + 1, why: "pulled" });
    // Card Broker's Pools shows its value against its own range.
    const poolsRow = (await stagedRestocks(db)).find((x) => x.packId === MADNESS_ID)!;
    expect(poolsRow.now.evPct!).toBeCloseTo(again!.evPct!, 1);
    expect(poolsRow.loop!.band).toEqual({ lo: 100, hi: 104, aim: 102, capped: false }); expect(poolsRow.ev.needsRestock).toBe(false);

    // Giveaway prizes (Dec 28 2026) picked while the box is on sale: one of its own slabs and a borrowed booster pack.
    const listedNow = await listedCopies(db, MADNESS_ID);
    const fair = async (c: { printingKey: string; condition: string; retailBits: number | null }) => (await retailOf(db, [c]))[0]! <= 50_000;
    let slabPrize = "", packPrize = "";
    for (const c of listedNow) if (await fair(c)) { if (!slabPrize && c.kind === "slab" && c.packId === MADNESS_ID) slabPrize = c.id; if (!packPrize && c.kind === "sealed") packPrize = c.id; }
    expect(slabPrize && packPrize).toBeTruthy();
    await addPrizeCopies(db, "t", { copyIds: [slabPrize, packPrize] });
    // Off the box at once, before its list is refreshed.
    expect((await listedCopies(db, MADNESS_ID)).filter((c) => c.id === slabPrize || c.id === packPrize)).toEqual([]);

    vi.setSystemTime(TUESDAY); forget(CATALOG_KEY);
    await expect(storeAction(db, customer, { action: "open", requestId: randomUUID(), id: MADNESS_ID })).rejects.toBeTruthy();
    const end = await runMadness(db, TUESDAY);
    expect(end).toMatchObject({ mode: "off", closed: true });
    expect(end.itemsBack).toBeGreaterThan(10);
    expect(await db.siteCopy.count({ where: { packId: MADNESS_ID } })).toBe(0);
    // The midnight return leaves the prizes alone.
    expect((await db.siteCopy.findMany({ where: { id: { in: [slabPrize, packPrize] } } })).map((c) => [c.status, c.packId])).toEqual([["PRIZE", null], ["PRIZE", null]]);
    await db.siteGiveawayPrize.deleteMany();
    expect(await db.siteCopy.count({ where: { kind: "slab", id: { not: slabPrize }, status: { notIn: ["DRAFT", "VAULTED"] } } })).toBe(0);
    expect(await runMadness(db, TUESDAY)).toEqual({ mode: "off" });
    expect((await storeState(db, customer)).packs.some((x) => x.id === MADNESS_ID)).toBe(false);
  }, 60_000);

  it("sells several boxes at once when items take their price from the price list", async () => {
    await runMadness(db, PREP); await refreshList(db, MADNESS_ID, { now: PREP });
    vi.setSystemTime(MONDAY); await runMadness(db, MONDAY);
    // As on the live site: most copies carry no price of their own.
    const pooled = await db.siteCopy.findMany({ where: { status: "POOLED" } });
    await db.sitePrice.createMany({ skipDuplicates: true, data: pooled.map((c) => ({ printingKey: priceKey(c.printingKey, c.condition), retailBits: c.retailBits })) });
    await db.siteCopy.updateMany({ where: { status: "POOLED" }, data: { retailBits: null } });
    forget(CATALOG_KEY);
    const c = await buyer("prices@madness.test");
    const { openingIds } = (await storeAction(db, c, { action: "open-many", requestId: randomUUID(), id: MADNESS_ID, quantity: 3, amount: 10_500 })) as { openingIds: string[] };
    expect(openingIds).toHaveLength(3);
    for (const id of openingIds) expect((await retailOf(db, await db.siteCopy.findMany({ where: { openingId: id } }))).reduce<number>((t, v) => t + (v ?? 0), 0)).toBeGreaterThanOrEqual(1225);
    expect((await db.siteWallet.findUniqueOrThrow({ where: { customerId: c.id } })).balance).toBe(1_000_000 - 10_500);
  }, 60_000);

  it("stays off when staff switched it off, waits when there are too few items, and stops over its value limit", async () => {
    await runMadness(db, PREP);
    await refreshList(db, MADNESS_ID, { now: PREP });
    const key = "cardbit-site:list:madness-box", full = (await db.appValue.findUniqueOrThrow({ where: { key } })).value;
    vi.setSystemTime(MONDAY);
    await db.appValue.update({ where: { key }, data: { value: JSON.stringify({ ...JSON.parse(full), ids: JSON.parse(full).ids.slice(0, 100) }) } });
    expect(await runMadness(db, MONDAY)).toMatchObject({ mode: "on", short: 20 });
    expect((await pack()).active).toBe(false);
    await db.appValue.update({ where: { key }, data: { value: full } });
    expect(await runMadness(db, MONDAY)).toMatchObject({ opened: "2026-12-28" });
    await db.sitePack.update({ where: { id: MADNESS_ID }, data: { active: false } });
    expect(await runMadness(db, MONDAY)).toEqual({ mode: "on" });
    expect((await pack()).active).toBe(false);
    await db.sitePack.update({ where: { id: MADNESS_ID }, data: { active: true } });
    // Only dear items left on the list: opening pauses before anything is charged.
    const dear = (await listedCopies(db, MADNESS_ID)).filter((c) => c.retailBits! >= 690).map((c) => c.id);
    await db.appValue.update({ where: { key }, data: { value: JSON.stringify({ ...JSON.parse(full), ids: dear }) } });
    const c = await buyer("b@madness.test"), before = await db.siteLedger.count({ where: { customerId: c.id } });
    await expect(storeAction(db, c, { action: "open", requestId: randomUUID(), id: MADNESS_ID })).rejects.toMatchObject({ code: "restocking" });
    expect(await db.siteLedger.count({ where: { customerId: c.id } })).toBe(before);
  }, 60_000);

  // Trevor, Dec 27 2026: "we would need a failsafe to where it would have to pull a minimum $11 value overall", then "no
  // less than a 35% floor": $12.25.
  it("never gives a box under $12.25: scarce stock, two buyers at once, and nothing charged when none is left", async () => {
    vi.setSystemTime(MONDAY);
    const key = "cardbit-site:list:madness-box";
    await db.sitePack.update({ where: { id: MADNESS_ID }, data: { active: true } });
    // Nearly every five of these are worth about $5; a box needs one of the four $9 cards (or the slab) to reach $12.25.
    const cheap = await Promise.all(Array.from({ length: 60 }, () => db.siteCopy.create({ data: row(105, { packId: "cobalt" }) })));
    const good = await Promise.all(Array.from({ length: 4 }, () => db.siteCopy.create({ data: row(900, { packId: "cobalt" }) })));
    await db.appValue.upsert({ where: { key }, create: { key, value: "" }, update: {} });
    const put = (ids: string[], version: number) => db.appValue.update({ where: { key }, data: { value: JSON.stringify({ version, at: MONDAY.toISOString(), hash: "x", ids: [...ids].sort() }) } });
    await put([...cheap, ...good].map((c) => c.id), 1);
    const [a, b, c] = await Promise.all([buyer("c@madness.test"), buyer("d@madness.test"), buyer("e@madness.test")]);
    forget(CATALOG_KEY);
    const view = (await storeState(db, a)).packs.find((x) => x.id === MADNESS_ID)!;
    // The odds count only boxes over the minimum: every one holds a $9 card.
    expect(view.cards.filter((x) => x.retailBits === 900).reduce((t, x) => t + x.chanceInPack, 0)).toBeGreaterThanOrEqual(1);
    expect(view.cards.reduce((t, x) => t + x.chanceInPack, 0)).toBeCloseTo(5, 5);
    const buy = (who: typeof a) => storeAction(db, who, { action: "open", requestId: randomUUID(), id: MADNESS_ID });
    // Six tries for at most four boxes, three buyers at the same time.
    const tries = await Promise.allSettled([buy(a), buy(b), buy(c), buy(a), buy(b), buy(c)]);
    const done = tries.filter((x) => x.status === "fulfilled").length, openings = await db.siteOpening.findMany({ where: { packId: MADNESS_ID } });
    expect(openings).toHaveLength(done);
    expect(done).toBeGreaterThan(0); expect(done).toBeLessThanOrEqual(4);
    for (const o of openings) {
      const got = await db.siteCopy.findMany({ where: { openingId: o.id } });
      expect(got).toHaveLength(5);
      expect(got.reduce((t, x) => t + x.retailBits!, 0)).toBeGreaterThanOrEqual(1225);
      // The record: the minimum, the values and how many picks it took; the picks really are the first box over the minimum.
      const f = await db.siteOpeningFair.findUniqueOrThrow({ where: { openingId: o.id }, include: { seed: true } }), floor = f.drawFloor as { min: number; values: number[]; redraws: number }, cap = f.drawCap as { max: number; groups: number[] } | null, groups = f.poolGroups as number[];
      const again = floorDraw(groups, 5, f.seed.serverSeed, f.clientSeed, f.nonce, cap ? { max: cap.max, flags: groups.map((g) => cap.groups.includes(g)) } : null, floor)!;
      expect(again.idx.map((i) => (f.poolIds as string[])[i])).toEqual(f.pickIds);
      expect(again.redraws).toBe(floor.redraws);
    }
    for (const r of tries) if (r.status === "rejected") expect((r.reason as { code: string }).code).toBe("sold_out");
    // Charged once per box that came out, never for a refused one.
    for (const who of [a, b, c]) {
      const mine = await db.siteOpening.count({ where: { packId: MADNESS_ID, customerId: who.id } });
      expect((await db.siteWallet.findUniqueOrThrow({ where: { customerId: who.id } })).balance).toBe(1_000_000 - 3500 * mine);
    }
    // Only cheap items left: no box can reach $12.25, so it shows sold out and charges nothing, one box or ten.
    await put(cheap.map((x) => x.id), 2);
    forget(CATALOG_KEY);
    expect((await storeState(db, a)).packs.find((x) => x.id === MADNESS_ID)!.remaining).toBe(0);
    const ledger = await db.siteLedger.count({ where: { customerId: a.id } });
    await expect(buy(a)).rejects.toMatchObject({ code: "sold_out" });
    await expect(storeAction(db, a, { action: "open-many", requestId: randomUUID(), id: MADNESS_ID, quantity: 2, amount: 7000 })).rejects.toMatchObject({ code: "sold_out" });
    expect(await db.siteLedger.count({ where: { customerId: a.id } })).toBe(ledger);
    // The next check fills the list again and boxes are back.
    const back = await refreshList(db, MADNESS_ID, { now: new Date(MONDAY.getTime() + 30_000), force: true });
    expect(back!.evPct!).toBeGreaterThan(100); expect(back!.evPct!).toBeLessThan(104);
    // The same request again (a refresh or a double tap) gives the same box and charges once.
    const requestId = randomUUID(), one = await storeAction(db, a, { action: "open", requestId, id: MADNESS_ID }), two = await storeAction(db, a, { action: "open", requestId, id: MADNESS_ID });
    expect((two as { openingId: string }).openingId).toBe((one as { openingId: string }).openingId);
  }, 60_000);

  it("puts slabs that come in after the first list on it right away, before it opens", async () => {
    const first = await refreshList(db, MADNESS_ID, { now: PREP });
    expect(first!.version).toBe(1);
    expect((await listedCopies(db, MADNESS_ID)).some((c) => c.kind === "slab")).toBe(false);
    expect((await runMadness(db, PREP)).itemsIn).toBeGreaterThan(15);
    const list = await listedCopies(db, MADNESS_ID), value = exactEvPct(await pack(), list, (await retailOf(db, list)).map((v) => v ?? 0))!;
    expect((await readList(db, MADNESS_ID))!.version).toBe(2);
    expect(value).toBeGreaterThan(100); expect(value).toBeLessThan(104);
    expect(list.filter((c) => c.kind === "slab").length).toBeGreaterThan(5);
  }, 60_000);

  // Trevor, Dec 27 2026: "Put it on the staff site now and I'll test before midnight", while the Slab Invasion was on.
  it("on staff preview during a Slab Invasion: no slab leaves Drafts until the invasion has sent its own back, and nothing is public", async () => {
    const now = new Date("2026-12-27T21:00:00Z"), over = new Date("2026-12-28T06:00:30Z"), key = "site:slab-invasion";
    vi.stubEnv("SITE_MADNESS_PREP_H", "30");
    vi.setSystemTime(now);
    const ev = await db.siteEvent.create({ data: { kind: "slab_invasion", title: "Slab Invasion", packId: "cobalt", multiplier: 1, startsAt: new Date("2026-12-27T18:00:00Z"), endsAt: new Date("2026-12-28T06:00:00Z") } });
    await db.appValue.upsert({ where: { key }, create: { key, value: "" }, update: {} });
    await db.appValue.update({ where: { key }, data: { value: JSON.stringify({ eventId: ev.id, packs: { cobalt: ["card"] } }) } });
    try {
      expect(await runMadness(db, now)).toEqual({ mode: "staff" });
      const run = await refreshList(db, MADNESS_ID, { now });
      expect(run!.evPct!).toBeGreaterThan(100); expect(run!.evPct!).toBeLessThan(104);
      expect((await listedCopies(db, MADNESS_ID)).some((c) => c.kind === "slab")).toBe(false);
      expect(madnessAnnounced(now)).toBe(false);
      // Staff open a paid box: not in Live Pulls, and customers still can't see or buy it.
      const staff = await buyer("trevor@cardbit.com"), customer = await buyer("f@madness.test");
      forget(CATALOG_KEY);
      const { openingId } = (await storeAction(db, staff, { action: "open", requestId: randomUUID(), id: MADNESS_ID })) as { openingId: string };
      await db.siteOpening.update({ where: { id: openingId }, data: { sealed: false, revealedAt: now } });
      expect(await recentPulls(db, 24)).toEqual([]);
      expect((await storeState(db, customer)).packs.some((x) => x.id === MADNESS_ID)).toBe(false);
      await expect(storeAction(db, customer, { action: "open", requestId: randomUUID(), id: MADNESS_ID })).rejects.toMatchObject({ code: "not_found" });
      // Just after midnight the invasion is over but hasn't sent its slabs back yet.
      vi.setSystemTime(over);
      expect(await runMadness(db, over)).toEqual({ mode: "staff" });
      await db.appValue.update({ where: { key }, data: { value: JSON.stringify({ eventId: ev.id, packs: { cobalt: ["card"] }, ended: true }) } });
      expect((await runMadness(db, over)).itemsIn).toBeGreaterThan(15);
      expect((await listedCopies(db, MADNESS_ID)).filter((c) => c.kind === "slab").length).toBeGreaterThan(5);
    } finally { await db.appValue.deleteMany({ where: { key } }); }
  }, 60_000);

  it("SITE_MADNESS_PACKS_EACH lets it borrow more of each cheap booster pack, at its next check", async () => {
    await runMadness(db, PREP); await refreshList(db, MADNESS_ID, { now: PREP });
    const most = async () => { const m = new Map<string, number>(); for (const c of await listedCopies(db, MADNESS_ID)) if (c.kind === "sealed") m.set(c.printingKey, (m.get(c.printingKey) ?? 0) + 1); return Math.max(...m.values()); };
    const before = await listedCopies(db, MADNESS_ID);
    expect(await most()).toBe(40);
    vi.stubEnv("SITE_MADNESS_PACKS_EACH", "48");
    const run = await refreshList(db, MADNESS_ID, { now: new Date(PREP.getTime() + 10 * 60_000) });
    expect(run!.why).not.toBe("rules");
    expect(run!.evPct!).toBeGreaterThan(100); expect(run!.evPct!).toBeLessThan(104);
    expect(await most()).toBe(48);
    expect((await listedCopies(db, MADNESS_ID)).length).toBeGreaterThan(before.length);
    vi.stubEnv("SITE_MADNESS_PACKS_EACH", "lots");
    await refreshList(db, MADNESS_ID, { now: new Date(PREP.getTime() + 20 * 60_000), force: true });
    expect(await most()).toBe(40);
  }, 60_000);

  // Trevor, Dec 27 2026, taking the Booster Pack off sale: "make madness box draw from the other packs".
  it("borrows a small part of a shared-pool pack's own singles, never its Mythic, and nothing from a pack that is off sale", async () => {
    vi.stubEnv("SITE_BLEND_PACKS", "pixel=cobalt|lendmax450");
    for (const [id, title, active, priceBits, topTierMin] of [["pixel", "Pixel Pack", true, 400, 4000], ["prism", "Booster Pack", false, 1200, 3000]] as const)
      await db.sitePack.upsert({ where: { id }, create: { id, title, cardsPerPack: 1, priceBits, topTierMin, active }, update: { priceBits, topTierMin, active, staffTest: false } });
    await db.siteCopy.createMany({ data: [...many(100, 90, 100, 299, "px", { packId: "pixel" }), ...many(20, 20, 400, 2200, "px-hit", { packId: "pixel" }), row(5000, { packId: "pixel" }), ...many(100, 90, 100, 299, "bo", { packId: "prism" })] });
    const run = await refreshList(db, MADNESS_ID, { now: PREP }), list = await listedCopies(db, MADNESS_ID), lent = list.filter((c) => c.packId === "pixel");
    expect(Math.abs(run!.evPct! - 102)).toBeLessThan(1);
    expect(lent.length).toBeGreaterThan(5); expect(lent.length).toBeLessThanOrEqual(18); // 15% of 120
    expect(lent.some((c) => c.retailBits === 5000)).toBe(false);
    expect(list.some((c) => c.packId === "prism")).toBe(false);
    // A card pulled from the box is gone from the pack that lent it, and the others are still there.
    vi.setSystemTime(MONDAY); await runMadness(db, MONDAY); forget(CATALOG_KEY);
    const c = await buyer("g@madness.test");
    const { openingIds } = (await storeAction(db, c, { action: "open-many", requestId: randomUUID(), id: MADNESS_ID, quantity: 10, amount: 35_000 })) as { openingIds: string[] };
    const got = await db.siteCopy.findMany({ where: { openingId: { in: openingIds } } });
    expect(got).toHaveLength(50);
    expect(await db.siteCopy.count({ where: { packId: "pixel", status: "POOLED" } })).toBe(121 - got.filter((x) => lent.some((l) => l.id === x.id)).length);
  }, 60_000);

  // Trevor, Dec 27 2026, after his test: "I don't know if it's pulling from everything. There's not that many slabs."
  it("also lists the slabs the other packs keep, never a Mythic one or one held for an event, and leaves a few in Drafts for those packs", async () => {
    const slab = { kind: "slab", packId: "cobalt", condition: "PSA 9", videoReadyAt: new Date() }, day = { itemKinds: ["card", "slab-always"] };
    await db.sitePack.update({ where: { id: "cobalt" }, data: day });
    const [a, b, mythic, held] = await Promise.all([row(1600, slab), row(2700, slab), row(9500, slab), row(2400, { ...slab, restockId: "event:test" })].map((data) => db.siteCopy.create({ data })));
    const more = await Promise.all(Array.from({ length: 10 }, (_, i) => db.siteCopy.create({ data: row(1700 + i * 100, slab) })));
    await runMadness(db, PREP);
    await refreshList(db, MADNESS_ID, { now: PREP });
    const ids = new Set((await readList(db, MADNESS_ID))!.ids);
    // Slabs share the wins with higher singles since Dec 28 2026, so not every one is on the list at once.
    expect([a, b, ...more].filter((c) => ids.has(c.id)).length).toBeGreaterThan(3);
    expect([mythic, held].map((c) => ids.has(c.id))).toEqual([false, false]);
    expect(await db.siteCopy.count({ where: { id: { in: [a.id, b.id] }, packId: "cobalt", status: "POOLED" } })).toBe(2);
    expect(await db.siteCopy.count({ where: { kind: "slab", status: "DRAFT", retailBits: { gte: 1500, lt: 4000 } } })).toBe(3);
    // A sold-back slab waits until there are a few, then they all join together.
    const back = (k: number) => db.siteCopy.createMany({ data: Array.from({ length: k }, (_, i) => row(3000 + i, { ...slab, packId: null, status: "DRAFT", autoRestock: true })) });
    await back(2);
    expect((await runMadness(db, PREP)).itemsIn).toBeUndefined();
    await back(3);
    expect((await runMadness(db, PREP)).itemsIn).toBe(5);
  }, 60_000);

  // Trevor, Dec 28 2026: "is there anything else we can add to the Monday madness box ... other sealed products etc?"
  it("takes tins, bundles and Elite Trainer Boxes from Drafts, never a booster box or a saved prize, and sends what is left back", async () => {
    const box = await pack();
    expect(box.itemKinds).toEqual(["card", "slab", "booster", "product"]);
    const draft = (retail: number, sealedType: string, name: string, extra: Partial<Prisma.SiteCopyUncheckedCreateInput> = {}) => row(retail, { kind: "sealed", sealedType, name, title: name, condition: "Unopened", status: "DRAFT", printingKey: `sealed-${name}`, ...extra });
    const of = (k: number, ...a: Parameters<typeof draft>) => Array.from({ length: k }, () => draft(...a));
    const prize = draft(6000, "Elite Trainer Box", "Saved Elite Trainer Box");
    vi.stubEnv("SITE_SPOTLIGHT", JSON.stringify({ id: "hunt-test", packId: "cobalt", copyId: prize.id, swapOut: [], hold: [], startsAt: "2027-01-05T22:00:00Z", endsAt: "2027-01-06T06:00:00Z" }));
    expect(reservedCopyIds(PREP).has(prize.id!)).toBe(true);
    await db.siteCopy.createMany({ data: [
      ...of(8, 4595, "Booster Bundle", "Delta Reign Booster Bundle"), ...of(3, 5495, "Elite Trainer Box", "Surging Sparks Elite Trainer Box"), ...of(4, 995, "Mini Tin", "Hisui Mini Tin"),
      ...of(3, 2295, "Tin", "Charizard ex Tin"), ...of(3, 1395, "Blister", "151 Blister"), ...of(2, 9995, "Elite Trainer Box", "151 Elite Trainer Box"),
      ...of(5, 7395, "Booster Box", "Aura Seeker Booster Box"), ...of(2, 9995, "Mini Tin Display", "Hisui Mini Tin Display"), ...of(4, 33_795, "Ultra-Premium Collection", "30th Celebration Ultra-Premium Collection"),
      ...of(5, 500, "Booster Pack", "Loose Booster Pack"), prize,
    ] });
    await runMadness(db, PREP);
    const own = async () => (await db.siteCopy.findMany({ where: { packId: MADNESS_ID, kind: "sealed" } })).map((c) => c.name);
    const first = await own(), count = (name: string) => first.filter((x) => x === name).length;
    expect([count("Delta Reign Booster Bundle"), count("Surging Sparks Elite Trainer Box"), count("Hisui Mini Tin"), count("151 Elite Trainer Box")]).toEqual([5, 3, 4, 2]);
    expect(first.some((x) => /booster box|display|ultra|loose/i.test(x!))).toBe(false);
    expect(first).not.toContain("Saved Elite Trainer Box");
    // On its list, at the same value, and staff can't put a booster box in by hand.
    await refreshList(db, MADNESS_ID, { now: PREP, force: true });
    const list = await listedCopies(db, MADNESS_ID);
    expect(list.filter((c) => c.packId === MADNESS_ID && c.kind === "sealed").length).toBeGreaterThan(8);
    const value = exactEvPct(box, list, (await retailOf(db, list)).map((v) => v ?? 0))!;
    expect(value).toBeGreaterThan(100); expect(value).toBeLessThan(104);
    const big = await db.siteCopy.findFirstOrThrow({ where: { name: "Aura Seeker Booster Box" } });
    expect(await stageRestock(db, "t", MADNESS_ID, [big.id], "add")).toMatchObject({ staged: 0, blocked: [{ reason: "This pool doesn't take booster boxes, displays, cases or lots." }] });
    // Boxes can hold one, and it is a normal Vault item after that.
    vi.setSystemTime(MONDAY); await runMadness(db, MONDAY); forget(CATALOG_KEY);
    const c = await buyer("h@madness.test"), got: string[] = [];
    for (let i = 0; i < 6 && !got.length; i++) {
      const { openingIds } = (await storeAction(db, c, { action: "open-many", requestId: randomUUID(), id: MADNESS_ID, quantity: 10, amount: 35_000 })) as { openingIds: string[] };
      got.push(...(await db.siteCopy.findMany({ where: { openingId: { in: openingIds }, kind: "sealed", name: { in: [...new Set(first)] as string[] } } })).map((x) => x.id));
      await refreshList(db, MADNESS_ID, { now: MONDAY, force: true });
    }
    expect(got.length).toBeGreaterThan(0);
    // After midnight everything it did not give away is in Drafts again.
    vi.setSystemTime(TUESDAY);
    expect((await runMadness(db, TUESDAY)).itemsBack).toBeGreaterThan(10);
    expect(await db.siteCopy.count({ where: { packId: MADNESS_ID } })).toBe(0);
    expect(await db.siteCopy.count({ where: { name: "Delta Reign Booster Bundle", status: { notIn: ["DRAFT", "VAULTED"] } } })).toBe(0);
  }, 90_000);

  it("never takes sold-back singles into its own pool", async () => {
    vi.setSystemTime(MONDAY);
    await db.sitePack.update({ where: { id: MADNESS_ID }, data: { active: true } });
    const c = await db.siteCopy.create({ data: row(900, { status: "DRAFT", autoRestock: true }) });
    const states = new Map([[MADNESS_ID, { pack: await pack() }]]) as never;
    expect(planListReturn(states, new Map(), [c], new Map([[c.id, 900]])).size).toBe(0);
  });
});
