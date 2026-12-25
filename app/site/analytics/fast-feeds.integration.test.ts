// The profit and pull-fates feeds read only what a range needs (Trevor 2026-12-24: Profit loaded slower every day). These
// checks replay a random card history the long way, event by event from the start, and expect the same answers.
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { priceKey } from "../core/stock.server";
import { cardMoves, profit } from "./profit.server";
import { fateRows } from "./pull-fates.reference";
import { pullFates } from "./pull-fates.server";
import { parseRange } from "./report.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const env = { SITE_STAFF_EMAILS: "staff@cardbit.com" } as unknown as NodeJS.ProcessEnv;
const now = new Date("2026-12-20T18:00:00Z");
const START = Date.parse("2026-12-03T06:00:00Z");

let seed = 7;
const rand = () => ((seed = (Math.imul(seed, 48271) >>> 0) % 2147483647) / 2147483647);
const pick = <T,>(a: readonly T[]) => a[Math.floor(rand() * a.length)];

type Ev = { id: string; copyId: string; fromStatus: string | null; toStatus: string; actor: string; reason: string; createdAt: Date };
const events: Ev[] = [];
const openings: { id: string; customerId: string; packId: string; priceBits: number; demo: boolean; reversedAt: Date | null; createdAt: Date }[] = [];
const copies = Array.from({ length: 600 }, (_, i) => ({
  id: `c${i}`, receiptKey: `r${i}`, printingKey: `pk${i % 40}`, title: "t", game: "pokemon", setName: "s", number: "1", name: "n", finish: "Normal", language: "English",
  condition: pick(["Near Mint", " Lightly  Played ", "Moderately Played"]), lookKey: "l", faceKey: "f", status: "POOLED", demo: i % 31 === 0, retailBits: i % 3 ? null : Math.floor(rand() * 15000),
}));

/** One copy's life: out by a pack, a buy, a spin, a gift or a demo; then sold back, traded, shipped, swapped, returned or reversed. */
function live(c: (typeof copies)[number]) {
  let at = START - 5 * 864e5 + rand() * 6 * 864e5;
  const add = (from: string | null, to: string, actor: string, reason: string) => {
    at += 1000 + Math.floor(rand() * 9 * 36e5);
    if (at < now.getTime()) events.push({ id: `e${String(events.length).padStart(6, "0")}`, copyId: c.id, fromStatus: from, toStatus: to, actor, reason, createdAt: new Date(at) }), (c.status = to);
  };
  while (at < now.getTime()) {
    const who = pick(["a", "b", "c", "staff"]), actor = `customer:${who}`, how = rand();
    if (how < 0.75) {
      const o = { id: `o${openings.length}`, customerId: who, packId: pick(["cobalt", "prism", "sparks-shop", "spin-gold"]), priceBits: rand() < 0.2 ? 0 : 1000, demo: false, reversedAt: rand() < 0.04 ? now : null, createdAt: new Date(at) };
      openings.push(o);
      add("POOLED", "VAULTED", actor, `pack opening ${o.id}`);
    } else if (how < 0.85) add("FOR_SALE", "VAULTED", actor, `bought for ${Math.floor(rand() * 900)} Cardbits`);
    else if (how < 0.9) add("POOLED", "VAULTED", actor, "daily spin gold x");
    else if (how < 0.95) add(null, "VAULTED", "staff:x", "gift");
    else add("POOLED", "VAULTED", actor, "demo pack o1");
    if (rand() < 0.15) add("VAULTED", "VAULTED", "customer:b", "trade t1");
    const end = rand();
    if (end < 0.55) add("VAULTED", "DRAFT", actor, `buyback ${Math.floor(rand() * 900)} Cardbits (incl. 5 Sell Back Bonus)`);
    else if (end < 0.65) add("VAULTED", "DRAFT", "staff", "pack o1 reversed: oops");
    else if (end < 0.68) add("VAULTED", "REMOVED", "staff", "deleted: lost");
    else if (end < 0.95) {
      add("VAULTED", "SHIP_LOCKED", actor, "shipment s1");
      const next = rand();
      if (next < 0.3) add("SHIP_LOCKED", "DRAFT", "staff", "swapped out of shipment s1");
      else if (next < 0.6) add("SHIP_LOCKED", "VAULTED", "staff", "released"), add("VAULTED", "DRAFT", actor, "buyback 77 Cardbits");
      else if (next < 0.7) add("SHIP_LOCKED", "VAULTED", "staff", "released"), add("VAULTED", "DRAFT", "staff", "pack o1 reversed: oops");
      else if (next < 0.8) return;
      else {
        add("SHIP_LOCKED", "SHIPPED", "staff", "shipment s1");
        if (rand() < 0.5) return;
        add("SHIPPED", "DRAFT", "staff", "returned package");
      }
    } else return;
    add("DRAFT", "POOLED", "auto-restock", "restock v1: added to cobalt pool");
  }
}

describe.skipIf(!url)("feeds that read only the range", () => {
  const prices = new Map<string, number>();
  const value = new Map<string, number>();
  const wipe = () => db.$executeRawUnsafe(`TRUNCATE "SiteCopyEvent", "SiteCopy", "SiteOpening", "SiteCustomer", "SitePack", "SitePrice" CASCADE`);
  beforeAll(async () => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
    await wipe();
    copies.forEach(live);
    events.sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime());
    for (let i = 0; i < 40; i++) for (const c of ["Near Mint", "Lightly Played"]) prices.set(priceKey(`pk${i}`, c), Math.floor(rand() * 15000));
    for (const c of copies) value.set(c.id, c.retailBits ?? prices.get(priceKey(c.printingKey, c.condition)) ?? 0);
    await db.siteCustomer.createMany({ data: ["a", "b", "c", "staff"].map((id) => ({ id, email: `${id}@${id === "staff" ? "cardbit" : "example"}.com` })) });
    await db.sitePack.createMany({ data: ["cobalt", "prism"].map((id) => ({ id, title: id, priceBits: 1000 })) });
    await db.sitePrice.createMany({ data: [...prices].map(([printingKey, retailBits]) => ({ printingKey, retailBits })) });
    await db.siteCopy.createMany({ data: copies });
    await db.siteOpening.createMany({ data: openings });
    await db.siteCopyEvent.createMany({ data: events });
  }, 60_000);
  afterAll(async () => {
    await wipe();
    await db.$disconnect();
  });

  const ranges = [["2026-12-20", "2026-12-20"], ["2026-12-12", "2026-12-12"], ["2026-12-08", "2026-12-14"], ["2026-12-03", "2026-12-20"]] as const;

  it.each(ranges)("profit moves %s to %s", async (from, to) => {
    const r = parseRange(from, to, now);
    const walked = cardMoves(events.map((e) => ({ ...e, at: e.createdAt })), {
      start: r.start, end: r.end, staff: new Set(["staff"]), demo: new Set(copies.filter((c) => c.demo).map((c) => c.id)),
      openingPack: new Map(openings.map((o) => [o.id, o.priceBits === 0 ? "welcome" : o.packId])), retail: value,
    });
    const feed = (await profit(db, { from, to }, { now, env }))!;
    expect(walked.length).toBeGreaterThan(20);
    expect(feed.moves).toEqual(walked);
    const moved = new Set(walked.map((m) => m.copyId));
    expect([...feed.shipping].sort()).toEqual(copies.filter((c) => moved.has(c.id) && ["SHIP_LOCKED", "SHIPPED"].includes(c.status)).map((c) => c.id).sort());
  });

  it.each(ranges)("pull fates %s to %s", async (from, to) => {
    const r = parseRange(from, to, now);
    const pulls = events.flatMap((e) => {
      const o = openings.find((x) => e.reason === `pack opening ${x.id}`);
      const counts = o && !o.reversedAt && o.createdAt >= r.start && o.createdAt < r.end && ["cobalt", "prism"].includes(o.packId) && o.customerId !== "staff";
      return counts && !copies.find((c) => c.id === e.copyId)!.demo ? [{ copyId: e.copyId, at: e.createdAt, free: o.priceBits === 0 }] : [];
    });
    const walked = fateRows(pulls, events.map((e) => ({ ...e, at: e.createdAt })), value);
    expect(pulls.length).toBeGreaterThan(2);
    expect((await pullFates(db, { from, to }, { now, env })).rows).toEqual(walked);
  });

  it("covers every way a pull can end", async () => {
    const { rows } = await pullFates(db, { from: "2026-12-03", to: "2026-12-20" }, { now, env });
    for (const fate of ["soldBack", "shipped", "shipping", "held"] as const) expect(rows.reduce((n, x) => n + x.paid[fate], 0)).toBeGreaterThan(0);
  });
});
